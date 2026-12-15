import type { GameResult, PlatformGameSummary } from '@/types/chess';

const DEFAULT_TIMEOUT_MS = 15000;

export class PlatformImportError extends Error {
  readonly code: 'OFFLINE' | 'NOT_FOUND' | 'RATE_LIMIT' | 'TIMEOUT' | 'NETWORK' | 'PARSE';

  constructor(
    message: string,
    code: 'OFFLINE' | 'NOT_FOUND' | 'RATE_LIMIT' | 'TIMEOUT' | 'NETWORK' | 'PARSE',
  ) {
    super(message);
    this.name = 'PlatformImportError';
    this.code = code;
  }
}

interface ChessComArchivesResponse {
  archives?: string[];
}

interface ChessComPlayerSide {
  username?: string;
  rating?: number;
  result?: string;
}

interface ChessComGameRaw {
  url?: string;
  pgn?: string;
  time_control?: string;
  end_time?: number;
  eco?: string;
  white?: ChessComPlayerSide;
  black?: ChessComPlayerSide;
}

interface ChessComMonthlyGamesResponse {
  games?: ChessComGameRaw[];
}

interface LichessPlayerDetail {
  user?: {
    name?: string;
    id?: string;
  };
  rating?: number;
}

interface LichessGameRaw {
  id?: string;
  rated?: boolean;
  speed?: string;
  createdAt?: number;
  status?: string;
  winner?: 'white' | 'black';
  players?: {
    white?: LichessPlayerDetail;
    black?: LichessPlayerDetail;
  };
  opening?: {
    eco?: string;
    name?: string;
  };
  clock?: {
    initial?: number;
    increment?: number;
  };
  pgn?: string;
}

function assertOnline(): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new PlatformImportError(
      'Perangkat sedang offline. Hubungkan ke internet untuk mengimpor pertandingan.',
      'OFFLINE',
    );
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
    });
    return response;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new PlatformImportError(
        'Permintaan ke server habis waktu (timeout). Periksa koneksi internet Anda dan coba lagi.',
        'TIMEOUT',
      );
    }
    throw new PlatformImportError(
      'Gagal menghubungi server. Periksa koneksi internet Anda.',
      'NETWORK',
    );
  } finally {
    clearTimeout(timer);
  }
}

function normalizeUsername(username: string): string {
  const trimmed = username.trim();
  if (!trimmed) {
    throw new PlatformImportError('Username tidak boleh kosong.', 'PARSE');
  }
  return trimmed;
}

export interface ChessComPlayerProfile {
  avatarUrl?: string;
  title?: string;
}

/**
 * Mengambil profil publik Chess.com (avatar + gelar) untuk satu username.
 * Selalu dipanggil satu-per-satu (sequential) untuk menghindari HTTP 429;
 * error/offline/404 dikembalikan sebagai null — TIDAK pernah gagal keras
 * sehingga impor & pemutaran offline tetap berjalan (fallback inisial).
 */
export async function fetchChessComPlayerProfile(
  usernameInput: string,
): Promise<ChessComPlayerProfile | null> {
  let username: string;
  try {
    username = normalizeUsername(usernameInput).toLowerCase();
  } catch {
    return null;
  }

  try {
    const response = await fetchWithTimeout(
      `https://api.chess.com/pub/player/${encodeURIComponent(username)}`,
      { headers: { Accept: 'application/json' } },
    );
    if (response.status === 404 || response.status === 429 || !response.ok) {
      return null;
    }
    const data = (await response.json()) as { avatar?: string; title?: string };
    return {
      avatarUrl: data.avatar,
      title: data.title,
    };
  } catch {
    return null;
  }
}

function mapChessComResult(whiteResult?: string, blackResult?: string): GameResult {
  if (whiteResult === 'win') return '1-0';
  if (blackResult === 'win') return '0-1';
  const drawCodes = new Set([
    'agreed',
    'repetition',
    'stalemate',
    'insufficient',
    '50move',
    'timevsinsufficient',
  ]);
  if (
    (whiteResult && drawCodes.has(whiteResult)) ||
    (blackResult && drawCodes.has(blackResult))
  ) {
    return '1/2-1/2';
  }
  return '*';
}

function extractEcoNameFromUrl(ecoUrl?: string): string | undefined {
  if (!ecoUrl) return undefined;
  const parts = ecoUrl.split('/').filter(Boolean);
  const slug = parts[parts.length - 1];
  if (!slug) return undefined;
  return slug.replace(/-/g, ' ');
}

function extractPgnHeader(pgn: string, headerName: string): string | undefined {
  const regex = new RegExp(`\\[${headerName}\\s+"([^"]*)"\\]`, 'i');
  const match = pgn.match(regex);
  return match?.[1]?.trim() || undefined;
}

export async function fetchChessComGames(
  usernameInput: string,
  limit = 50,
): Promise<PlatformGameSummary[]> {
  assertOnline();
  const username = normalizeUsername(usernameInput).toLowerCase();

  const archivesUrl = `https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/archives`;
  const archivesRes = await fetchWithTimeout(archivesUrl, {
    headers: { Accept: 'application/json' },
  });

  if (archivesRes.status === 404) {
    throw new PlatformImportError(
      `Pemain "${usernameInput.trim()}" tidak ditemukan di Chess.com.`,
      'NOT_FOUND',
    );
  }
  if (archivesRes.status === 429) {
    throw new PlatformImportError(
      'Batas permintaan Chess.com tercapai (rate limit). Silakan tunggu sebentar dan coba lagi.',
      'RATE_LIMIT',
    );
  }
  if (!archivesRes.ok) {
    throw new PlatformImportError(
      `Gagal mengambil arsip Chess.com (status HTTP ${archivesRes.status}).`,
      'NETWORK',
    );
  }

  let archivesData: ChessComArchivesResponse;
  try {
    archivesData = (await archivesRes.json()) as ChessComArchivesResponse;
  } catch {
    throw new PlatformImportError('Respons arsip Chess.com tidak valid.', 'PARSE');
  }

  const archives = archivesData.archives ?? [];
  if (archives.length === 0) {
    return [];
  }

  // Ambil arsip bulan terbaru (dan mundur ke bulan sebelumnya jika belum memenuhi limit)
  const collected: PlatformGameSummary[] = [];
  for (let i = archives.length - 1; i >= 0 && collected.length < limit; i -= 1) {
    const monthUrl = archives[i];
    if (!monthUrl) continue;

    const monthRes = await fetchWithTimeout(monthUrl, {
      headers: { Accept: 'application/json' },
    });

    if (monthRes.status === 429) {
      throw new PlatformImportError(
        'Batas permintaan Chess.com tercapai (rate limit). Coba lagi beberapa saat lagi.',
        'RATE_LIMIT',
      );
    }
    if (!monthRes.ok) {
      throw new PlatformImportError(
        `Gagal mengunduh daftar game Chess.com (status HTTP ${monthRes.status}).`,
        'NETWORK',
      );
    }

    let monthData: ChessComMonthlyGamesResponse;
    try {
      monthData = (await monthRes.json()) as ChessComMonthlyGamesResponse;
    } catch {
      throw new PlatformImportError('Format data pertandingan Chess.com tidak valid.', 'PARSE');
    }

    const rawGames = monthData.games ?? [];
    for (let gIdx = rawGames.length - 1; gIdx >= 0 && collected.length < limit; gIdx -= 1) {
      const game = rawGames[gIdx];
      if (!game?.pgn || game.pgn.trim().length === 0) continue;

      const whiteName = game.white?.username ?? extractPgnHeader(game.pgn, 'White') ?? 'Putih';
      const blackName = game.black?.username ?? extractPgnHeader(game.pgn, 'Black') ?? 'Hitam';
      const ecoCode = extractPgnHeader(game.pgn, 'ECO');
      const openingName =
        extractPgnHeader(game.pgn, 'ECOUrl') !== undefined
          ? extractEcoNameFromUrl(extractPgnHeader(game.pgn, 'ECOUrl'))
          : extractEcoNameFromUrl(game.eco);

      const datePlayed =
        typeof game.end_time === 'number'
          ? new Date(game.end_time * 1000).toISOString()
          : new Date().toISOString();

      const externalId = game.url ?? `chesscom-${game.end_time ?? Date.now()}-${gIdx}`;

      collected.push({
        externalId,
        source: 'chesscom',
        whiteName,
        whiteElo: game.white?.rating,
        blackName,
        blackElo: game.black?.rating,
        result: mapChessComResult(game.white?.result, game.black?.result),
        datePlayed,
        timeControl: game.time_control,
        ecoCode,
        openingName,
        pgn: game.pgn,
        url: game.url,
      });
    }

    // Sesuai spesifikasi, hentikan setelah mengambil arsip bulan terbaru jika sudah ada game
    if (collected.length > 0 && i === archives.length - 1) {
      break;
    }
  }

  return collected;
}

function mapLichessResult(raw: LichessGameRaw): GameResult {
  if (raw.winner === 'white') return '1-0';
  if (raw.winner === 'black') return '0-1';
  if (
    raw.status === 'draw' ||
    raw.status === 'stalemate' ||
    raw.status === 'insufficientMaterialClaim'
  ) {
    return '1/2-1/2';
  }
  if (raw.pgn) {
    const headerRes = extractPgnHeader(raw.pgn, 'Result');
    if (headerRes === '1-0' || headerRes === '0-1' || headerRes === '1/2-1/2') {
      return headerRes;
    }
  }
  return '*';
}

export async function fetchLichessGames(
  usernameInput: string,
  maxGames = 50,
): Promise<PlatformGameSummary[]> {
  assertOnline();
  const username = normalizeUsername(usernameInput).toLowerCase();
  const clampedMax = Math.min(100, Math.max(1, Math.round(maxGames)));

  const url = `https://lichess.org/api/games/user/${encodeURIComponent(username)}?max=${clampedMax}&pgnInJson=true&opening=true`;
  const response = await fetchWithTimeout(url, {
    headers: {
      Accept: 'application/x-ndjson',
    },
  });

  if (response.status === 404) {
    throw new PlatformImportError(
      `Pemain "${username}" tidak ditemukan di Lichess.`,
      'NOT_FOUND',
    );
  }
  if (response.status === 429) {
    throw new PlatformImportError(
      'Batas permintaan Lichess tercapai (rate limit). Tunggu 1 menit sebelum mencoba lagi.',
      'RATE_LIMIT',
    );
  }
  if (!response.ok) {
    throw new PlatformImportError(
      `Gagal mengambil pertandingan Lichess (status HTTP ${response.status}).`,
      'NETWORK',
    );
  }

  const ndjsonText = await response.text();
  if (!ndjsonText.trim()) {
    return [];
  }

  const lines = ndjsonText.split('\n');
  const results: PlatformGameSummary[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let raw: LichessGameRaw;
    try {
      raw = JSON.parse(trimmed) as LichessGameRaw;
    } catch {
      continue;
    }

    if (!raw.pgn || raw.pgn.trim().length === 0) continue;

    const whiteName =
      raw.players?.white?.user?.name ??
      extractPgnHeader(raw.pgn, 'White') ??
      'Anonim Putih';
    const blackName =
      raw.players?.black?.user?.name ??
      extractPgnHeader(raw.pgn, 'Black') ??
      'Anonim Hitam';

    const timeControl =
      raw.clock?.initial !== undefined
        ? `${raw.clock.initial}+${raw.clock.increment ?? 0}`
        : raw.speed;

    const datePlayed =
      typeof raw.createdAt === 'number'
        ? new Date(raw.createdAt).toISOString()
        : new Date().toISOString();

    results.push({
      externalId: raw.id ?? `lichess-${datePlayed}-${results.length}`,
      source: 'lichess',
      whiteName,
      whiteElo: raw.players?.white?.rating,
      blackName,
      blackElo: raw.players?.black?.rating,
      result: mapLichessResult(raw),
      datePlayed,
      timeControl,
      ecoCode: raw.opening?.eco,
      openingName: raw.opening?.name,
      pgn: raw.pgn,
      url: raw.id ? `https://lichess.org/${raw.id}` : undefined,
    });
  }

  return results;
}
