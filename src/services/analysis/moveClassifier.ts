import { Chess } from 'chess.js';
import type {
  ClassificationCounts,
  ClassificationMeta,
  MoveClassification,
  PieceColor,
  PieceType,
  PvLineSummary,
} from '@/types/chess';

const WIN_PROB_COEFF = -0.00368208;

const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

export const CLASSIFICATION_METADATA: Record<MoveClassification, ClassificationMeta> = {
  book: {
    key: 'book',
    labelId: 'Buku',
    symbol: '📖',
    colorHex: '#A88865',
  },
  brilliant: {
    key: 'brilliant',
    labelId: 'Brilian',
    symbol: '!!',
    colorHex: '#1BADA6',
  },
  great: {
    key: 'great',
    labelId: 'Hebat',
    symbol: '!',
    colorHex: '#5C8BB0',
  },
  best: {
    key: 'best',
    labelId: 'Terbaik',
    symbol: '★',
    colorHex: '#96BC4B',
  },
  excellent: {
    key: 'excellent',
    labelId: 'Bagus',
    symbol: '✓',
    colorHex: '#96BC4B',
  },
  inaccuracy: {
    key: 'inaccuracy',
    labelId: 'Kurang Akurat',
    symbol: '?!',
    colorHex: '#F7C631',
  },
  mistake: {
    key: 'mistake',
    labelId: 'Kesalahan',
    symbol: '?',
    colorHex: '#E6912C',
  },
  blunder: {
    key: 'blunder',
    labelId: 'Blunder',
    symbol: '??',
    colorHex: '#CA3431',
  },
};

/**
 * Mengonversi evaluasi centipawn menjadi Win Probability (0 - 100) menggunakan rumus Lichess:
 * WP(cp) = 50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)
 */
export function centipawnsToWinProbability(cp: number): number {
  const clampedCp = Math.max(-10000, Math.min(10000, cp));
  const raw = 50 + 50 * (2 / (1 + Math.exp(WIN_PROB_COEFF * clampedCp)) - 1);
  return Math.max(0, Math.min(100, raw));
}

/**
 * Menghitung Win Probability (0 - 100) dari sudut pandang Putih berdasarkan cp atau mateIn.
 */
export function evalToWhiteWinProbability(evalCp?: number, mateIn?: number): number {
  if (mateIn !== undefined) {
    if (mateIn > 0) return 100;
    if (mateIn < 0) return 0;
    return 50;
  }
  if (evalCp !== undefined) {
    return centipawnsToWinProbability(evalCp);
  }
  return 50;
}

/**
 * Mengubah Win Probability sudut pandang Putih menjadi sudut pandang pemain yang melangkah.
 */
export function toPlayerWinProbability(whiteWinProb: number, playerColor: PieceColor): number {
  return playerColor === 'w' ? whiteWinProb : 100 - whiteWinProb;
}

/**
 * Menghitung akurasi langkah tunggal (0 - 100%) berdasarkan rumus CAPS-like:
 * Accuracy = 103.1668 * exp(-0.04354 * deltaWP) - 3.1669
 */
export function calculateMoveAccuracy(winProbDelta: number): number {
  const delta = Math.max(0, winProbDelta);
  const raw = 103.1668 * Math.exp(-0.04354 * delta) - 3.1669;
  return Math.max(0, Math.min(100, raw));
}

/**
 * Menghitung skor akurasi rata-rata pemain sepanjang pertandingan (0 - 100%).
 * Menggunakan kombinasi rata-rata terbobot & harmonik ringan agar blunder berdampak proporsional.
 */
export function aggregatePlayerAccuracy(moveAccuracies: number[]): number {
  if (moveAccuracies.length === 0) return 100;

  const arithmeticMean =
    moveAccuracies.reduce((sum, acc) => sum + acc, 0) / moveAccuracies.length;

  const safeFloor = 1;
  const harmonicSum = moveAccuracies.reduce(
    (sum, acc) => sum + 1 / Math.max(safeFloor, acc),
    0,
  );
  const harmonicMean = moveAccuracies.length / harmonicSum;

  const combined = arithmeticMean * 0.65 + harmonicMean * 0.35;
  return Number(Math.max(0, Math.min(100, combined)).toFixed(1));
}

function getMaterialSum(fen: string, color: PieceColor): number {
  const chess = new Chess(fen);
  const board = chess.board();
  let total = 0;

  for (const row of board) {
    for (const square of row) {
      if (square && square.color === color) {
        total += PIECE_VALUES[square.type];
      }
    }
  }
  return total;
}

/**
 * Mengecek apakah langkah melibatkan pengorbanan materi bersih atau taktis (untuk klasifikasi Brilian).
 */
function detectsMaterialSacrifice(
  fenBefore: string,
  fenAfter: string,
  playedUci: string,
  playerColor: PieceColor,
  pvLinesBefore: PvLineSummary[],
): boolean {
  const oppColor: PieceColor = playerColor === 'w' ? 'b' : 'w';
  const playerMatBefore = getMaterialSum(fenBefore, playerColor);
  const oppMatBefore = getMaterialSum(fenBefore, oppColor);
  const playerMatAfter = getMaterialSum(fenAfter, playerColor);
  const oppMatAfter = getMaterialSum(fenAfter, oppColor);

  const netDiffBefore = playerMatBefore - oppMatBefore;
  const netDiffAfter = playerMatAfter - oppMatAfter;

  // Langkah memakan buah lawan lebih sedikit nilainya atau meninggalkan perwira berharga terancam
  const destSquare = playedUci.slice(2, 4);
  const chessAfter = new Chess(fenAfter);

  const pieceOnDest = chessAfter.get(destSquare as Parameters<Chess['get']>[0]);
  if (!pieceOnDest || pieceOnDest.color !== playerColor) {
    return false;
  }

  const movedValue = PIECE_VALUES[pieceOnDest.type];
  if (movedValue < 3) {
    return false;
  }

  // Simulasikan respons terbaik lawan pada PV1 untuk melihat apakah materi memang dikorbankan
  const bestPv = pvLinesBefore[0]?.pvUci ?? [];
  if (bestPv.length >= 2) {
    const replyUci = bestPv[1];
    if (replyUci && replyUci.slice(2, 4) === destSquare) {
      // Lawan dapat langsung memakan buah yang baru saja digerakkan (korban sejati)
      return netDiffAfter <= netDiffBefore;
    }
  }

  // Atau buah yang digerakkan berada dalam serangan lawan dengan nilai >= perwira ringan
  const isDestAttacked = chessAfter.isAttacked(
    destSquare as Parameters<Chess['isAttacked']>[0],
    oppColor,
  );
  if (isDestAttacked && movedValue >= 3 && netDiffAfter <= netDiffBefore) {
    return true;
  }

  return false;
}

export interface ClassifyMoveInput {
  isBookMove: boolean;
  playerColor: PieceColor;
  fenBefore: string;
  fenAfter: string;
  playedUci: string;
  pvLinesBefore: PvLineSummary[];
  evalAfterCp?: number;
  mateAfter?: number;
}

export interface ClassifyMoveResult {
  classification: MoveClassification;
  winProbabilityBefore: number;
  winProbabilityAfter: number;
  winProbabilityDelta: number;
  accuracy: number;
  pvGapWp: number;
}

export function classifyMove(input: ClassifyMoveInput): ClassifyMoveResult {
  const pv1 = input.pvLinesBefore[0];
  const pv2 = input.pvLinesBefore[1];

  const whiteWpBefore = pv1 ? pv1.winProbability : 50;
  const whiteWpAfter = evalToWhiteWinProbability(input.evalAfterCp, input.mateAfter);

  const playerWpBefore = toPlayerWinProbability(whiteWpBefore, input.playerColor);
  const playerWpAfter = toPlayerWinProbability(whiteWpAfter, input.playerColor);

  const bestMoveUci = pv1?.pvUci[0] ?? '';
  const isEngineTopChoice = bestMoveUci.length > 0 && input.playedUci === bestMoveUci;

  // Jika langkah sama persis dengan PV1, delta dianggap 0 agar bebas noise antar-kedalaman
  const winProbabilityDelta = isEngineTopChoice
    ? 0
    : Math.max(0, playerWpBefore - playerWpAfter);

  const pv2PlayerWp = pv2
    ? toPlayerWinProbability(pv2.winProbability, input.playerColor)
    : playerWpBefore;
  const pvGapWp = pv2 ? Math.max(0, playerWpBefore - pv2PlayerWp) : 0;

  // Cek apakah langkah membiarkan lawan memaksa skakmat padahal posisi sebelumnya tidak mat
  const oppMateBefore =
    pv1?.mateIn !== undefined &&
    ((input.playerColor === 'w' && pv1.mateIn < 0) ||
      (input.playerColor === 'b' && pv1.mateIn > 0));
  const oppMateAfter =
    input.mateAfter !== undefined &&
    ((input.playerColor === 'w' && input.mateAfter < 0) ||
      (input.playerColor === 'b' && input.mateAfter > 0));
  const allowedForcedMate = !oppMateBefore && oppMateAfter;

  let classification: MoveClassification;

  if (input.isBookMove) {
    classification = 'book';
  } else if (allowedForcedMate || winProbabilityDelta > 20) {
    classification = 'blunder';
  } else if (winProbabilityDelta > 10) {
    classification = 'mistake';
  } else if (winProbabilityDelta > 5) {
    classification = 'inaccuracy';
  } else if (winProbabilityDelta > 2) {
    classification = 'excellent';
  } else {
    // winProbabilityDelta <= 2
    const isSacrifice =
      pvGapWp >= 10 &&
      playerWpAfter >= 20 &&
      detectsMaterialSacrifice(
        input.fenBefore,
        input.fenAfter,
        input.playedUci,
        input.playerColor,
        input.pvLinesBefore,
      );

    if (isSacrifice) {
      classification = 'brilliant';
    } else if (pvGapWp >= 15 && playerWpAfter >= 25) {
      classification = 'great';
    } else {
      classification = 'best';
    }
  }

  const accuracy =
    classification === 'book' ? 100 : calculateMoveAccuracy(winProbabilityDelta);

  return {
    classification,
    winProbabilityBefore: Number(playerWpBefore.toFixed(2)),
    winProbabilityAfter: Number(playerWpAfter.toFixed(2)),
    winProbabilityDelta: Number(winProbabilityDelta.toFixed(2)),
    accuracy: Number(accuracy.toFixed(2)),
    pvGapWp: Number(pvGapWp.toFixed(2)),
  };
}

export function createEmptyClassificationCounts(): ClassificationCounts {
  return {
    book: 0,
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
  };
}
