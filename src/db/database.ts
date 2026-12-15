import Dexie, { type Table } from 'dexie';
import type {
  ClassificationCounts,
  GameSource,
  MoveAnalysisItem,
  PlayerProfileCache,
  PvLineSummary,
  StoredAnalysis,
  StoredGame,
  UserEngineSettings,
} from '@/types/chess';

const DEFAULT_DEPTH = 12;
const MIN_DEPTH = 10;
const MAX_DEPTH = 22;
const DEFAULT_MULTIPV = 3;

export function getDefaultEngineSettings(): UserEngineSettings {
  const supportsSab = typeof SharedArrayBuffer !== 'undefined';
  const hwThreads =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? Math.max(1, navigator.hardwareConcurrency)
      : 1;
  const defaultThreads = supportsSab ? Math.min(2, hwThreads) : 1;

  return {
    id: 'default',
    depth: DEFAULT_DEPTH,
    threads: defaultThreads,
    multiPv: DEFAULT_MULTIPV,
    updatedAt: Date.now(),
  };
}

export function clampDepth(depth: number): number {
  if (!Number.isFinite(depth)) return DEFAULT_DEPTH;
  return Math.min(MAX_DEPTH, Math.max(MIN_DEPTH, Math.round(depth)));
}

export function clampThreads(threads: number): number {
  const supportsSab = typeof SharedArrayBuffer !== 'undefined';
  if (!supportsSab) return 1;
  const hwThreads =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? Math.max(1, navigator.hardwareConcurrency)
      : 1;
  if (!Number.isFinite(threads)) return Math.min(2, hwThreads);
  return Math.min(hwThreads, Math.max(1, Math.round(threads)));
}

export class CaturPulseDatabase extends Dexie {
  games!: Table<StoredGame, number>;
  analyses!: Table<StoredAnalysis, number>;
  settings!: Table<UserEngineSettings, string>;
  playerProfiles!: Table<PlayerProfileCache, number>;

  constructor() {
    super('CaturPulseDB');
    this.version(1).stores({
      games: '++id, &gameHash, source, isAnalyzed, datePlayed, createdAt',
      analyses: '++id, &gameId, gameHash, analyzedAt',
      settings: 'id',
    });
    // v2: tambah tabel cache profil pemain (avatar/gelar). Tabel lama tidak diubah
    // sehingga data game & analisis yang sudah ada tetap utuh.
    this.version(2).stores({
      games: '++id, &gameHash, source, isAnalyzed, datePlayed, createdAt',
      analyses: '++id, &gameId, gameHash, analyzedAt',
      settings: 'id',
      playerProfiles: '++id, &username, updatedAt',
    });
  }
}

export const db = new CaturPulseDatabase();

/**
 * Menghitung hash SHA-256 deterministik dari PGN / FEN untuk mencegah duplikasi import.
 */
export async function computeGameHash(canonicalInput: string): Promise<string> {
  const normalized = canonicalInput.replace(/\r\n/g, '\n').trim();
  const encoder = new TextEncoder();
  const data = encoder.encode(normalized);

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Fallback FNV-1a 64-bit deterministik untuk lingkungan non-HTTPS
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < data.length; i += 1) {
    const byte = data[i] ?? 0;
    h1 ^= byte;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= byte ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function isGameDuplicate(gameHash: string): Promise<boolean> {
  const existing = await db.games.where('gameHash').equals(gameHash).first();
  return existing !== undefined;
}

export interface SaveGameResult {
  id: number;
  isDuplicate: boolean;
  game: StoredGame;
}

export async function saveGameIfUnique(
  gameInput: Omit<StoredGame, 'id' | 'gameHash' | 'createdAt'> & { gameHash?: string },
): Promise<SaveGameResult> {
  const hashSource = gameInput.pgn.trim().length > 0 ? gameInput.pgn : gameInput.initialFen;
  const gameHash = gameInput.gameHash ?? (await computeGameHash(hashSource));

  const existing = await db.games.where('gameHash').equals(gameHash).first();
  if (existing && existing.id !== undefined) {
    return {
      id: existing.id,
      isDuplicate: true,
      game: existing,
    };
  }

  const record: StoredGame = {
    ...gameInput,
    gameHash,
    createdAt: Date.now(),
  };

  const id = await db.games.add(record);
  return {
    id,
    isDuplicate: false,
    game: { ...record, id },
  };
}

export async function saveGamesBatch(
  gamesInput: Array<Omit<StoredGame, 'id' | 'gameHash' | 'createdAt'>>,
): Promise<{ savedCount: number; duplicateCount: number; savedIds: number[] }> {
  let savedCount = 0;
  let duplicateCount = 0;
  const savedIds: number[] = [];

  for (const item of gamesInput) {
    const result = await saveGameIfUnique(item);
    if (result.isDuplicate) {
      duplicateCount += 1;
    } else {
      savedCount += 1;
      savedIds.push(result.id);
    }
  }

  return { savedCount, duplicateCount, savedIds };
}

export async function getAllGames(filter?: {
  source?: GameSource;
  analyzedOnly?: boolean;
}): Promise<StoredGame[]> {
  let rows = await db.games.orderBy('createdAt').reverse().toArray();
  if (filter?.source) {
    rows = rows.filter((row) => row.source === filter.source);
  }
  if (filter?.analyzedOnly) {
    rows = rows.filter((row) => row.isAnalyzed);
  }
  return rows;
}

export async function getGameById(id: number): Promise<StoredGame | undefined> {
  return db.games.get(id);
}

export async function deleteGameById(id: number): Promise<void> {
  await db.transaction('rw', db.games, db.analyses, async () => {
    await db.analyses.where('gameId').equals(id).delete();
    await db.games.delete(id);
  });
}

export async function saveAnalysisForGame(params: {
  gameId: number;
  depth: number;
  threads: number;
  whiteAccuracy: number;
  blackAccuracy: number;
  whiteSummary: ClassificationCounts;
  blackSummary: ClassificationCounts;
  moves: MoveAnalysisItem[];
  ecoCode?: string;
  openingName?: string;
  positionLines?: PvLineSummary[];
}): Promise<StoredAnalysis> {
  const game = await db.games.get(params.gameId);
  if (!game) {
    throw new Error(`Pertandingan dengan ID ${params.gameId} tidak ditemukan di database lokal.`);
  }

  const now = Date.now();
  const analysisRecord: StoredAnalysis = {
    gameId: params.gameId,
    gameHash: game.gameHash,
    depth: params.depth,
    threads: params.threads,
    whiteAccuracy: params.whiteAccuracy,
    blackAccuracy: params.blackAccuracy,
    whiteSummary: params.whiteSummary,
    blackSummary: params.blackSummary,
    moves: params.moves,
    ...(params.positionLines ? { positionLines: params.positionLines } : {}),
    analyzedAt: now,
  };

  await db.transaction('rw', db.games, db.analyses, async () => {
    const existingAnalysis = await db.analyses.where('gameId').equals(params.gameId).first();
    if (existingAnalysis?.id !== undefined) {
      await db.analyses.put({ ...analysisRecord, id: existingAnalysis.id });
    } else {
      await db.analyses.add(analysisRecord);
    }

    await db.games.update(params.gameId, {
      isAnalyzed: true,
      analysisDepth: params.depth,
      whiteAccuracy: params.whiteAccuracy,
      blackAccuracy: params.blackAccuracy,
      movesAnalysis: params.moves,
      ...(params.ecoCode ? { ecoCode: params.ecoCode } : {}),
      ...(params.openingName ? { openingName: params.openingName } : {}),
    });
  });

  return analysisRecord;
}

export async function getAnalysisByGameId(gameId: number): Promise<StoredAnalysis | undefined> {
  return db.analyses.where('gameId').equals(gameId).first();
}

/**
 * Mengambil profil pemain yang ter-cache (username dinormalisasi huruf kecil).
 */
export async function getPlayerProfile(
  username: string,
): Promise<PlayerProfileCache | undefined> {
  const key = username.trim().toLowerCase();
  if (!key) return undefined;
  return db.playerProfiles.where('username').equals(key).first();
}

/**
 * Menyimpan/memperbarui profil pemain (upsert per username huruf kecil).
 */
export async function savePlayerProfile(profile: {
  username: string;
  avatarUrl?: string;
  title?: string;
}): Promise<void> {
  const key = profile.username.trim().toLowerCase();
  if (!key) return;
  const record: PlayerProfileCache = {
    username: key,
    avatarUrl: profile.avatarUrl,
    title: profile.title,
    updatedAt: Date.now(),
  };
  await db.playerProfiles.put(record);
}

/**
 * Memperbarui field avatar/gelar pada sebuah game (hasil fetch profil lazy).
 */
export async function updateGameProfiles(
  gameId: number,
  patch: Partial<Pick<StoredGame, 'whiteAvatar' | 'blackAvatar' | 'whiteTitle' | 'blackTitle'>>,
): Promise<void> {
  await db.games.update(gameId, patch);
}

export async function getEngineSettings(): Promise<UserEngineSettings> {
  const stored = await db.settings.get('default');
  if (!stored) {
    const defaults = getDefaultEngineSettings();
    await db.settings.put(defaults);
    return defaults;
  }

  const normalized: UserEngineSettings = {
    id: 'default',
    depth: clampDepth(stored.depth),
    threads: clampThreads(stored.threads),
    multiPv: DEFAULT_MULTIPV,
    updatedAt: stored.updatedAt,
  };
  return normalized;
}

export async function updateEngineSettings(
  patch: Partial<Pick<UserEngineSettings, 'depth' | 'threads'>>,
): Promise<UserEngineSettings> {
  const current = await getEngineSettings();
  const next: UserEngineSettings = {
    id: 'default',
    depth: patch.depth !== undefined ? clampDepth(patch.depth) : current.depth,
    threads: patch.threads !== undefined ? clampThreads(patch.threads) : current.threads,
    multiPv: DEFAULT_MULTIPV,
    updatedAt: Date.now(),
  };
  await db.settings.put(next);
  return next;
}
