export type GameSource = 'chesscom' | 'lichess' | 'pgn' | 'fen';

export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export type PieceColor = 'w' | 'b';

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export type MoveClassification =
  | 'book'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export type TacticalMotif =
  | 'hanging_piece'
  | 'fork'
  | 'pin'
  | 'skewer'
  | 'mate_threat'
  | 'missed_mate'
  | 'back_rank'
  | 'king_safety'
  | 'positional';

export interface ClassificationMeta {
  key: MoveClassification;
  labelId: string;
  symbol: string;
  colorHex: string;
}

export interface PvLineSummary {
  multipv: number;
  /** Centipawn score normalized from White's perspective */
  evalCp?: number;
  /** Mate in N moves normalized from White's perspective (+ White mates, - Black mates) */
  mateIn?: number;
  /** Win probability (0 - 100) from White's perspective */
  winProbability: number;
  /** Principal variation moves in UCI notation */
  pvUci: string[];
  /** Principal variation moves in SAN notation */
  pvSan: string[];
}

export interface MoveAnalysisItem {
  ply: number;
  moveNumber: number;
  color: PieceColor;
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  /** Centipawn score after the move, from White's perspective */
  evalCp?: number;
  /** Mate-in-N after the move, from White's perspective (+ White mates, - Black mates) */
  mateIn?: number;
  /** Win probability after the move (0 - 100), from White's perspective */
  winProbability: number;
  /** Win probability before the move (0 - 100), from the moving player's perspective */
  winProbabilityBefore: number;
  /** Win probability loss (delta >= 0) from the moving player's perspective */
  winProbabilityDelta: number;
  /** CAPS-like move accuracy (0 - 100) */
  accuracy: number;
  bestMoveUci: string;
  bestMoveSan: string;
  pvLines: PvLineSummary[];
  classification: MoveClassification;
  tacticalTag?: TacticalMotif;
  coachExplanationId: string;
}

export type ClassificationCounts = Record<MoveClassification, number>;

export interface StoredGame {
  id?: number;
  gameHash: string;
  source: GameSource;
  whiteName: string;
  whiteElo?: number;
  blackName: string;
  blackElo?: number;
  /** URL avatar pemain Putih (hasil fetch/cache profil, opsional). */
  whiteAvatar?: string;
  /** URL avatar pemain Hitam (hasil fetch/cache profil, opsional). */
  blackAvatar?: string;
  /** Gelar FIDE/platform pemain Putih (GM/IM/WCM, dst). */
  whiteTitle?: string;
  /** Gelar FIDE/platform pemain Hitam (GM/IM/WCM, dst). */
  blackTitle?: string;
  result: GameResult;
  datePlayed: string;
  timeControl?: string;
  ecoCode?: string;
  openingName?: string;
  pgn: string;
  initialFen: string;
  isAnalyzed: boolean;
  analysisDepth?: number;
  whiteAccuracy?: number;
  blackAccuracy?: number;
  movesAnalysis?: MoveAnalysisItem[];
  createdAt: number;
}

/** Cache profil pemain (deduplikasi per username huruf kecil) untuk fallback offline-first. */
export interface PlayerProfileCache {
  id?: number;
  username: string;
  avatarUrl?: string;
  title?: string;
  updatedAt: number;
}

export interface StoredAnalysis {
  id?: number;
  gameId: number;
  gameHash: string;
  depth: number;
  threads: number;
  whiteAccuracy: number;
  blackAccuracy: number;
  whiteSummary: ClassificationCounts;
  blackSummary: ClassificationCounts;
  moves: MoveAnalysisItem[];
  /** Evaluasi posisi tunggal (input FEN tanpa langkah). */
  positionLines?: PvLineSummary[];
  analyzedAt: number;
}

export interface UserEngineSettings {
  id: 'default';
  depth: number;
  threads: number;
  multiPv: number;
  updatedAt: number;
}

export interface EcoOpeningEntry {
  eco: string;
  name: string;
  /** Piece placement + turn + castling + en-passant (first 4 FEN fields) */
  epd: string;
  pgn: string;
}

export interface DetectedOpening {
  eco: string;
  name: string;
  matchedPly: number;
  epd: string;
}

export interface ParsedPly {
  ply: number;
  moveNumber: number;
  color: PieceColor;
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
  fenBefore: string;
  fenAfter: string;
  piece: PieceType;
  captured?: PieceType;
}

export interface ParsedGameResult {
  pgn: string;
  initialFen: string;
  whiteName: string;
  whiteElo?: number;
  whiteTitle?: string;
  blackName: string;
  blackElo?: number;
  blackTitle?: string;
  result: GameResult;
  datePlayed: string;
  timeControl?: string;
  ecoCode?: string;
  openingName?: string;
  plies: ParsedPly[];
  totalPlies: number;
}

export interface PlatformGameSummary {
  externalId: string;
  source: 'chesscom' | 'lichess';
  whiteName: string;
  whiteElo?: number;
  blackName: string;
  blackElo?: number;
  result: GameResult;
  datePlayed: string;
  timeControl?: string;
  ecoCode?: string;
  openingName?: string;
  pgn: string;
  url?: string;
}

export interface EngineCapabilities {
  supportsSharedArrayBuffer: boolean;
  maxThreads: number;
  effectiveThreads: number;
  modeLabelId: string;
  variant: 'multi-thread' | 'single-thread';
}

export interface UciInfoLine {
  depth: number;
  seldepth?: number;
  multipv: number;
  /** Raw centipawn score from side-to-move's perspective */
  scoreCp?: number;
  /** Raw mate-in-N from side-to-move's perspective */
  scoreMate?: number;
  nodes?: number;
  nps?: number;
  pvUci: string[];
}

export interface PositionEvaluation {
  fen: string;
  depth: number;
  bestMoveUci: string;
  lines: PvLineSummary[];
}

export interface EngineSearchProgress {
  fen: string;
  depth: number;
  targetDepth: number;
  lines: UciInfoLine[];
}

export interface TacticalAnalysisContext {
  fenBefore: string;
  fenAfter: string;
  playedSan: string;
  playedUci: string;
  bestMoveSan: string;
  bestMoveUci: string;
  bestPvUci: string[];
  classification: MoveClassification;
  evalCpAfter?: number;
  mateInAfter?: number;
  bestEvalCp?: number;
  bestMateIn?: number;
  winProbabilityDelta: number;
  openingName?: string;
}

export interface TacticalNlgResult {
  tacticalTag: TacticalMotif;
  explanationId: string;
}
