import { Chess, type Move } from 'chess.js';
import type {
  ClassificationCounts,
  MoveAnalysisItem,
  ParsedPly,
  PvLineSummary,
} from '@/types/chess';
import {
  EngineCancelledError,
  sharedEngineManager,
} from '@/services/engine/engineManager';
import {
  aggregatePlayerAccuracy,
  classifyMove,
  createEmptyClassificationCounts,
} from '@/services/analysis/moveClassifier';
import {
  detectOpeningFromPlies,
  isBookPosition,
} from '@/services/analysis/openingDetector';
import { generateTacticalExplanation } from '@/services/nlg/tacticalNlg';

/** Progres analisis yang dialirkan ke UI per langkah. */
export interface GameAnalysisProgress {
  doneMoves: number;
  totalMoves: number;
  currentPly: number;
}

export interface RunGameAnalysisParams {
  /** FEN posisi awal pertandingan. */
  initialFen: string;
  /** Langkah-langkah hasil parsing PGN/FEN. */
  plies: ParsedPly[];
  /** Kedalaman pencarian Stockfish (diklem oleh engineManager). */
  depth: number;
  /** Jumlah thread Stockfish (diklem oleh engineManager). */
  threads: number;
  /** Jumlah jalur (PV) yang diminta dari engine. */
  multiPv: number;
  /** Sinyal pembatalan dari pemanggil (AbortController). */
  signal: AbortSignal;
  /** Callback progres; dipanggil sekali setelah tiap langkah selesai dianalisis. */
  onProgress: (progress: GameAnalysisProgress) => void;
}

export interface GameAnalysisResult {
  moves: MoveAnalysisItem[];
  whiteAccuracy: number;
  blackAccuracy: number;
  whiteSummary: ClassificationCounts;
  blackSummary: ClassificationCounts;
  ecoCode?: string;
  openingName?: string;
  /** Kedalaman yang benar-benar dipakai (bisa lebih rendah dari pengaturan). */
  depth: number;
  /** Evaluasi posisi tunggal; hanya diisi bila tidak ada langkah (input FEN). */
  positionLines?: PvLineSummary[];
}

/** Batas kedalaman pada mode 1 thread. */
export const SINGLE_THREAD_MAX_DEPTH = 12;

/** Engine dipakai bersama, jadi analisis antre satu per satu agar tidak saling membatalkan. */
let analysisQueue: Promise<unknown> = Promise.resolve();

export function runGameAnalysis(params: RunGameAnalysisParams): Promise<GameAnalysisResult> {
  const run = analysisQueue.then(() => {
    if (params.signal.aborted) throw new EngineCancelledError();
    return analyzeGame(params);
  });
  analysisQueue = run.catch(() => undefined);
  const aborted = new Promise<never>((_, reject) => {
    params.signal.addEventListener('abort', () => reject(new EngineCancelledError()), { once: true });
  });
  return Promise.race([run, aborted]);
}

function toUci(move: Move): string {
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

/**
 * Menjalankan analisis offline penuh sebuah pertandingan:
 * 1. Memutar ulang langkah dengan chess.js untuk memvalidasi urutan permainan.
 * 2. Menganalisis tiap posisi lewat Stockfish WASM (engineManager) dengan kedalaman & thread dari pengaturan Dexie.
 * 3. Mengklasifikasi tiap langkah (moveClassifier), mendeteksi pembukaan ECO (openingDetector),
 *    dan menghasilkan penjelasan Bahasa Indonesia (tacticalNlg).
 * 4. Mengalirkan progres ke UI, mendukung pembatalan lewat AbortSignal,
 *    lalu mengembalikan hasil analisis untuk dipersist ke tabel `games` & `analyses` oleh pemanggil.
 */
async function analyzeGame(
  params: RunGameAnalysisParams,
): Promise<GameAnalysisResult> {
  const { initialFen, plies, threads, multiPv, signal, onProgress } = params;
  const totalMoves = plies.length;

  const opening = detectOpeningFromPlies(plies);
  const ecoCode = opening?.eco;
  const openingName = opening?.name;

  // Mode single-thread (tanpa SharedArrayBuffer — umum di WebView mobile) jauh lebih
  // lambat; batasi kedalaman efektif agar analisis selesai dalam waktu wajar.
  const capabilities = sharedEngineManager.getCapabilities();
  const effectiveDepth =
    capabilities.variant === 'single-thread'
      ? Math.min(params.depth, SINGLE_THREAD_MAX_DEPTH)
      : params.depth;

  if (totalMoves === 0) {
    onProgress({ doneMoves: 0, totalMoves: 0, currentPly: 0 });
    const evaluation = await sharedEngineManager.analyzePosition({
      fen: initialFen,
      depth: effectiveDepth,
      multiPv,
      threads,
      signal,
    });
    return {
      depth: effectiveDepth,
      positionLines: evaluation.lines,
      moves: [],
      whiteAccuracy: 100,
      blackAccuracy: 100,
      whiteSummary: createEmptyClassificationCounts(),
      blackSummary: createEmptyClassificationCounts(),
      ...(ecoCode !== undefined ? { ecoCode } : {}),
      ...(openingName !== undefined ? { openingName } : {}),
    };
  }

  // Umumkan progres awal segera agar UI tidak diam di 0/N selama engine bersiap.
  onProgress({ doneMoves: 0, totalMoves, currentPly: 0 });

  // 1. Replay seluruh langkah dengan chess.js: memvalidasi legalitas & membangun FEN setiap posisi.
  let chess: Chess;
  try {
    chess = initialFen.trim().length > 0 ? new Chess(initialFen) : new Chess();
  } catch {
    throw new Error('FEN awal tidak valid. Periksa kembali posisi awal pertandingan.');
  }

  const positions: string[] = [chess.fen()];
  const replayedMoves: Array<{ san: string; uci: string }> = [];

  for (const ply of plies) {
    let played: Move;
    try {
      played = chess.move({ from: ply.from, to: ply.to, promotion: ply.promotion });
    } catch {
      try {
        played = chess.move(ply.uci);
      } catch {
        throw new Error(
          `Analisis gagal: langkah ${ply.san} (${ply.uci}) tidak sah pada langkah ke-${ply.moveNumber}.`,
        );
      }
    }
    positions.push(chess.fen());
    replayedMoves.push({ san: played.san, uci: toUci(played) });
  }

  if (signal.aborted) {
    throw new EngineCancelledError();
  }

  // 2. Analisis posisi awal (dipakai sebagai eval sebelum langkah pertama & PV terbaik).
  let prevEval = await sharedEngineManager.analyzePosition({
    fen: positions[0] ?? initialFen,
    depth: effectiveDepth,
    multiPv,
    threads,
    signal,
  });

  const moves: MoveAnalysisItem[] = [];
  const whiteAccuracies: number[] = [];
  const blackAccuracies: number[] = [];
  const whiteSummary = createEmptyClassificationCounts();
  const blackSummary = createEmptyClassificationCounts();

  for (let i = 0; i < totalMoves; i += 1) {
    if (signal.aborted) {
      throw new EngineCancelledError();
    }

    const plyItem = plies[i];
    const replayed = replayedMoves[i];
    if (!plyItem || !replayed) {
      throw new Error('Analisis gagal: daftar langkah tidak konsisten.');
    }

    const fenBefore = positions[i] ?? initialFen;
    const fenAfter = positions[i + 1] ?? initialFen;

    // Eval posisi SETELAH langkah = hasil pencarian posisi berikutnya (sudah ternormalisasi ke sudut pandang Putih).
    const curEval = await sharedEngineManager.analyzePosition({
      fen: fenAfter,
      depth: effectiveDepth,
      multiPv,
      threads,
      signal,
    });

    const beforeLine = prevEval.lines[0];
    const afterLine = curEval.lines[0];

    // engineManager menandai posisi skakmat dengan mateIn === 0; konversikan menjadi
    // evaluasi "putih menang / kalah" yang benar karena evalToWhiteWinProbability(0) mengembalikan 50.
    const isCheckmateAfter = afterLine?.mateIn === 0;
    const classified = classifyMove({
      isBookMove: isBookPosition(fenAfter, plyItem.ply),
      playerColor: plyItem.color,
      fenBefore,
      fenAfter,
      playedUci: replayed.uci,
      pvLinesBefore: prevEval.lines,
      evalAfterCp: isCheckmateAfter ? undefined : afterLine?.evalCp,
      mateAfter: isCheckmateAfter
        ? (afterLine && afterLine.winProbability >= 50 ? 1 : -1)
        : afterLine?.mateIn,
    });

    const bestMoveUci = prevEval.bestMoveUci || (beforeLine?.pvUci[0] ?? '');
    const bestMoveSan = beforeLine?.pvSan[0] ?? '';

    const nlg = generateTacticalExplanation({
      fenBefore,
      fenAfter,
      playedSan: replayed.san,
      playedUci: replayed.uci,
      bestMoveSan,
      bestMoveUci,
      bestPvUci: beforeLine?.pvUci ?? [],
      classification: classified.classification,
      evalCpAfter: afterLine?.evalCp,
      mateInAfter: afterLine?.mateIn,
      bestEvalCp: beforeLine?.evalCp,
      bestMateIn: beforeLine?.mateIn,
      winProbabilityDelta: classified.winProbabilityDelta,
      openingName,
    });

    moves.push({
      ply: plyItem.ply,
      moveNumber: plyItem.moveNumber,
      color: plyItem.color,
      san: replayed.san,
      uci: replayed.uci,
      fenBefore,
      fenAfter,
      evalCp: afterLine?.evalCp,
      mateIn: afterLine?.mateIn,
      winProbability: afterLine?.winProbability ?? 50,
      winProbabilityBefore: classified.winProbabilityBefore,
      winProbabilityDelta: classified.winProbabilityDelta,
      accuracy: classified.accuracy,
      bestMoveUci,
      bestMoveSan,
      pvLines: prevEval.lines,
      classification: classified.classification,
      tacticalTag: nlg.tacticalTag,
      coachExplanationId: nlg.explanationId,
    });

    if (plyItem.color === 'w') {
      whiteAccuracies.push(classified.accuracy);
      whiteSummary[classified.classification] += 1;
    } else {
      blackAccuracies.push(classified.accuracy);
      blackSummary[classified.classification] += 1;
    }

    onProgress({ doneMoves: i + 1, totalMoves, currentPly: plyItem.ply });
    prevEval = curEval;
  }

  return {
    depth: effectiveDepth,
    moves,
    whiteAccuracy: aggregatePlayerAccuracy(whiteAccuracies),
    blackAccuracy: aggregatePlayerAccuracy(blackAccuracies),
    whiteSummary,
    blackSummary,
    ...(ecoCode !== undefined ? { ecoCode } : {}),
    ...(openingName !== undefined ? { openingName } : {}),
  };
}
