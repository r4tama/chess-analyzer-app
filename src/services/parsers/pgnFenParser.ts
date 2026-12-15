import { Chess, DEFAULT_POSITION, validateFen } from 'chess.js';
import type { GameResult, ParsedGameResult, ParsedPly } from '@/types/chess';

export class PgnFenParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PgnFenParseError';
  }
}

function normalizeResult(raw?: string): GameResult {
  if (raw === '1-0' || raw === '0-1' || raw === '1/2-1/2' || raw === '*') {
    return raw;
  }
  return '*';
}

function parseOptionalElo(raw?: string): number | undefined {
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function parsePgnDateToIso(dateStr?: string, timeStr?: string): string {
  if (!dateStr) return new Date().toISOString();
  // Format standar PGN: YYYY.MM.DD (bisa berisi ??)
  const cleanDate = dateStr.replace(/\?/g, '01').replace(/\./g, '-');
  const cleanTime = timeStr && /^\d{2}:\d{2}:\d{2}$/.test(timeStr) ? timeStr : '00:00:00';
  const parsed = new Date(`${cleanDate}T${cleanTime}Z`);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString();
  }
  return parsed.toISOString();
}

/**
 * Memeriksa apakah string input kemungkinan besar adalah string FEN tunggal.
 */
export function looksLikeFen(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed || trimmed.includes('\n') || trimmed.startsWith('[')) {
    return false;
  }
  const fields = trimmed.split(/\s+/);
  if (fields.length < 4 || fields.length > 6) {
    return false;
  }
  const boardPart = fields[0] ?? '';
  return boardPart.split('/').length === 8;
}

/**
 * Memvalidasi dan memparsing string FEN tunggal menjadi ParsedGameResult.
 */
export function parseFenInput(fenInput: string): ParsedGameResult {
  const trimmed = fenInput.trim();
  if (!trimmed) {
    throw new PgnFenParseError('String FEN tidak boleh kosong.');
  }

  const validation = validateFen(trimmed);
  if (!validation.ok) {
    console.warn('[FEN]', validation.error);
    throw new PgnFenParseError(
      'Format FEN tidak valid. Periksa susunan bidak, giliran, dan hak rokade.',
    );
  }

  const chess = new Chess(trimmed);
  const canonicalFen = chess.fen();
  const generatedPgn = `[FEN "${canonicalFen}"]\n[SetUp "1"]\n\n*`;

  return {
    pgn: generatedPgn,
    initialFen: canonicalFen,
    whiteName: 'Putih',
    blackName: 'Hitam',
    result: '*',
    datePlayed: new Date().toISOString(),
    plies: [],
    totalPlies: 0,
  };
}

/**
 * Memparsing satu game PGN menjadi metadata dan daftar langkah per ply.
 */
export function parseSinglePgn(pgnInput: string): ParsedGameResult {
  const normalized = pgnInput.replace(/\r\n/g, '\n');
  const trimmed = normalized.trim();
  if (!trimmed) {
    throw new PgnFenParseError('Teks PGN tidak boleh kosong.');
  }

  // Sanitasi PGN ala platform: buang komentar kurawal ({[%clk ...]}, {[%eval ...]}, {komentar})
  // dan glif annotasi (!, ?, !!, ?!, ??) pada bagian movetext. chess.js 1.4 melempar error
  // pada dua komentar beruntun atau token ?! / ?? meski dengan strict: false.
  const noComments = trimmed.replace(/\{[^}]*\}/g, ' ');
  const blankMatch = noComments.search(/\n\s*\n/);
  const headerSection = blankMatch === -1 ? noComments : noComments.slice(0, blankMatch);
  const movetextSection = blankMatch === -1 ? '' : noComments.slice(blankMatch);
  const sanitizedPgn = headerSection + movetextSection.replace(/[!?]{1,2}(?=\s|$)/g, '');

  const chess = new Chess();
  try {
    chess.loadPgn(sanitizedPgn, { strict: false });
  } catch (error) {
    console.warn('[PGN]', error);
    throw new PgnFenParseError('Format PGN tidak valid: ada langkah tidak sah atau penulisan yang salah.');
  }

  const headers = chess.getHeaders();
  const verboseMoves = chess.history({ verbose: true });

  const initialFenHeader = headers['FEN'];
  const initialFen =
    initialFenHeader && validateFen(initialFenHeader).ok ? initialFenHeader : DEFAULT_POSITION;

  if (verboseMoves.length === 0 && !initialFenHeader) {
    throw new PgnFenParseError('PGN tidak valid atau tidak memiliki langkah catur yang terbaca.');
  }

  const plies: ParsedPly[] = verboseMoves.map((mv, idx) => {
    const ply = idx + 1;
    const moveNumber = Math.ceil(ply / 2);
    const promotion =
      mv.promotion === 'q' || mv.promotion === 'r' || mv.promotion === 'b' || mv.promotion === 'n'
        ? mv.promotion
        : undefined;

    return {
      ply,
      moveNumber,
      color: mv.color,
      san: mv.san,
      uci: `${mv.from}${mv.to}${promotion ?? ''}`,
      from: mv.from,
      to: mv.to,
      promotion,
      fenBefore: mv.before,
      fenAfter: mv.after,
      piece: mv.piece,
      captured: mv.captured,
    };
  });

  const whiteName = headers['White']?.trim() || 'Putih';
  const blackName = headers['Black']?.trim() || 'Hitam';

  return {
    pgn: trimmed,
    initialFen,
    whiteName,
    whiteElo: parseOptionalElo(headers['WhiteElo']),
    whiteTitle: headers['WhiteTitle']?.trim() || undefined,
    blackName,
    blackElo: parseOptionalElo(headers['BlackElo']),
    blackTitle: headers['BlackTitle']?.trim() || undefined,
    result: normalizeResult(headers['Result']),
    datePlayed: parsePgnDateToIso(headers['UTCDate'] ?? headers['Date'], headers['UTCTime']),
    timeControl: headers['TimeControl']?.trim() || undefined,
    ecoCode: headers['ECO']?.trim() || undefined,
    openingName: headers['Opening']?.trim() || undefined,
    plies,
    totalPlies: plies.length,
  };
}

/**
 * Memecah string PGN multi-game menjadi potongan PGN tunggal.
 */
export function splitMultiPgn(multiPgnText: string): string[] {
  const normalized = multiPgnText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Pisahkan pada tag [Event "..."] yang muncul di awal baris setelah baris kosong
  const chunks = normalized
    .split(/\n(?=\[Event\s+")/g)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0);

  if (chunks.length > 1) {
    return chunks;
  }

  // Fallback jika header Event tidak menjadi pemisah namun ada dua blok header terpisah
  const altChunks = normalized
    .split(/\n{2,}(?=\[[A-Za-z]+\s+")/g)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0);

  // Gabungkan kembali jika potongan hanya berupa header tanpa langkah
  const merged: string[] = [];
  for (const part of altChunks) {
    const prev = merged[merged.length - 1];
    const hasMovesInPrev = prev ? /\n\n|\b1\./.test(prev) : true;
    if (prev && !hasMovesInPrev) {
      merged[merged.length - 1] = `${prev}\n\n${part}`;
    } else {
      merged.push(part);
    }
  }

  return merged.length > 0 ? merged : [normalized];
}

/**
 * Memparsing input bebas (FEN tunggal, PGN tunggal, atau file PGN multi-game).
 */
export function parseChessInput(rawInput: string): {
  sourceType: 'fen' | 'pgn';
  games: ParsedGameResult[];
  skippedCount: number;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new PgnFenParseError('Masukkan teks PGN atau string FEN terlebih dahulu.');
  }

  if (looksLikeFen(trimmed)) {
    return {
      sourceType: 'fen',
      games: [parseFenInput(trimmed)],
      skippedCount: 0,
    };
  }

  // Satu game rusak tidak boleh menggagalkan seluruh file.
  const games: ParsedGameResult[] = [];
  let skippedCount = 0;
  let firstError: unknown;
  for (const block of splitMultiPgn(trimmed)) {
    try {
      games.push(parseSinglePgn(block));
    } catch (error) {
      firstError ??= error;
      skippedCount += 1;
    }
  }
  if (games.length === 0) {
    throw firstError;
  }

  return {
    sourceType: 'pgn',
    games,
    skippedCount,
  };
}
