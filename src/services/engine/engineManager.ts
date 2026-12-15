import { Chess } from 'chess.js';
import { evalToWhiteWinProbability } from '@/services/analysis/moveClassifier';
import type {
  EngineCapabilities,
  EngineSearchProgress,
  PieceColor,
  PositionEvaluation,
  PvLineSummary,
  UciInfoLine,
} from '@/types/chess';

export class EngineCancelledError extends Error {
  constructor(message = 'Analisis dihentikan oleh pengguna.') {
    super(message);
    this.name = 'EngineCancelledError';
  }
}

/** Batas waktu satu pencarian posisi agar antrean analisis tidak pernah membeku selamanya. */
const SEARCH_TIMEOUT_MS = 180_000;
/** Batas waktu inisialisasi engine. */
const INIT_TIMEOUT_MS = 30_000;
/** Batas waktu keras satu pencarian UCI (ms): engine wajib kirim bestmove sebelum ini. */
const SEARCH_MOVETIME_MS = 12_000;

export function detectEngineCapabilities(requestedThreads?: number): EngineCapabilities {
  // SAB hanya benar-benar bisa dipakai saat cross-origin isolated; tanpa itu
  // (default WebView Android via https://localhost) atomics bisa gagal diam-diam.
  const supportsSharedArrayBuffer =
    typeof SharedArrayBuffer !== 'undefined' &&
    (typeof crossOriginIsolated === 'boolean' ? crossOriginIsolated : true);
  const rawHardware =
    typeof navigator !== 'undefined' && typeof navigator.hardwareConcurrency === 'number'
      ? Math.max(1, navigator.hardwareConcurrency)
      : 1;

  if (!supportsSharedArrayBuffer) {
    return {
      supportsSharedArrayBuffer: false,
      maxThreads: 1,
      effectiveThreads: 1,
      modeLabelId: 'Mode 1 Thread (Kompatibilitas Perangkat)',
      variant: 'single-thread',
    };
  }

  const maxThreads = rawHardware;
  const fallbackDefault = Math.min(2, maxThreads);
  const effectiveThreads = Math.min(
    maxThreads,
    Math.max(1, Math.round(requestedThreads ?? fallbackDefault)),
  );

  return {
    supportsSharedArrayBuffer: true,
    maxThreads,
    effectiveThreads,
    modeLabelId: `Mode Multi-Thread (${effectiveThreads} Thread Aktif)`,
    variant: 'multi-thread',
  };
}

function uciPvToSan(fen: string, pvUci: string[]): string[] {
  const chess = new Chess(fen);
  const sanMoves: string[] = [];

  for (const uci of pvUci) {
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length === 5 ? (uci[4] as 'q' | 'r' | 'b' | 'n') : undefined;
    try {
      const move = chess.move({ from, to, promotion });
      sanMoves.push(move.san);
    } catch {
      break;
    }
  }
  return sanMoves;
}

function normalizeLineToWhitePerspective(
  fen: string,
  line: UciInfoLine,
  sideToMove: PieceColor,
): PvLineSummary {
  const sign = sideToMove === 'w' ? 1 : -1;
  const evalCp = line.scoreCp !== undefined ? line.scoreCp * sign : undefined;
  const mateIn = line.scoreMate !== undefined ? line.scoreMate * sign : undefined;

  return {
    multipv: line.multipv,
    evalCp,
    mateIn,
    winProbability: Number(evalToWhiteWinProbability(evalCp, mateIn).toFixed(2)),
    pvUci: line.pvUci,
    pvSan: uciPvToSan(fen, line.pvUci),
  };
}

interface PendingRequest {
  requestId: string;
  fen: string;
  targetDepth: number;
  sideToMove: PieceColor;
  onProgress?: (progress: EngineSearchProgress) => void;
  resolve: (result: PositionEvaluation) => void;
  reject: (reason: Error) => void;
}

/** Status satu pencarian UCI yang sedang/sempat berjalan langsung di worker engine top-level. */
interface ActiveSearchState {
  requestId: string;
  fen: string;
  targetDepth: number;
  highestDepth: number;
  linesByKey: Map<string, UciInfoLine>;
  bestLinesByMultipv: Map<number, UciInfoLine>;
  cancelled: boolean;
  threads?: number;
  multiPv: number;
}

function parseUciInfoLine(rawLine: string): UciInfoLine | null {
  if (!rawLine.startsWith('info ')) return null;
  const tokens = rawLine.trim().split(/\s+/);

  let depth: number | undefined;
  let seldepth: number | undefined;
  let multipv = 1;
  let scoreCp: number | undefined;
  let scoreMate: number | undefined;
  let nodes: number | undefined;
  let nps: number | undefined;
  let isBound = false;
  let pvStartIndex = -1;

  for (let i = 1; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token === 'depth' && tokens[i + 1] !== undefined) {
      depth = Number.parseInt(tokens[i + 1] ?? '', 10);
      i += 1;
    } else if (token === 'seldepth' && tokens[i + 1] !== undefined) {
      seldepth = Number.parseInt(tokens[i + 1] ?? '', 10);
      i += 1;
    } else if (token === 'multipv' && tokens[i + 1] !== undefined) {
      multipv = Number.parseInt(tokens[i + 1] ?? '1', 10) || 1;
      i += 1;
    } else if (token === 'score') {
      const kind = tokens[i + 1];
      const val = Number.parseInt(tokens[i + 2] ?? '', 10);
      if (kind === 'cp' && Number.isFinite(val)) {
        scoreCp = val;
      } else if (kind === 'mate' && Number.isFinite(val)) {
        scoreMate = val;
      }
      const maybeBound = tokens[i + 3];
      if (maybeBound === 'lowerbound' || maybeBound === 'upperbound') {
        isBound = true;
      }
      i += 2;
    } else if (token === 'nodes' && tokens[i + 1] !== undefined) {
      nodes = Number.parseInt(tokens[i + 1] ?? '', 10);
      i += 1;
    } else if (token === 'nps' && tokens[i + 1] !== undefined) {
      nps = Number.parseInt(tokens[i + 1] ?? '', 10);
      i += 1;
    } else if (token === 'pv') {
      pvStartIndex = i + 1;
      break;
    }
  }

  if (depth === undefined || !Number.isFinite(depth) || pvStartIndex === -1) {
    return null;
  }
  if (scoreCp === undefined && scoreMate === undefined) {
    return null;
  }
  if (isBound) {
    return null;
  }

  const pvUci = tokens.slice(pvStartIndex).filter((mv) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(mv));
  if (pvUci.length === 0) {
    return null;
  }

  return {
    depth,
    seldepth,
    multipv,
    scoreCp,
    scoreMate,
    nodes,
    nps,
    pvUci,
  };
}

function getOrderedBestLines(search: ActiveSearchState): UciInfoLine[] {
  return Array.from(search.bestLinesByMultipv.values()).sort((a, b) => a.multipv - b.multipv);
}

export class StockfishEngineManager {
  private worker: Worker | null = null;
  private readyPromise: Promise<EngineCapabilities> | null = null;
  private capabilities: EngineCapabilities = detectEngineCapabilities();
  private activeRequest: PendingRequest | null = null;
  private requestCounter = 0;

  // Status protokol UCI (dulu hidup di worker wrapper perantara `stockfish.worker.ts`,
  // sekarang dipegang langsung di sini karena worker engine dipanggil top-level).
  private isUciOk = false;
  private isEngineReady = false;
  private activeVariant: 'multi-thread' | 'single-thread' = 'single-thread';
  private currentSearch: ActiveSearchState | null = null;
  private pendingSearch: ActiveSearchState | null = null;
  private searchBarrierActive = false;
  private pendingInitConfig: {
    threads: number;
    multiPv: number;
    hashMb: number;
    supportsSab: boolean;
  } | null = null;

  getCapabilities(): EngineCapabilities {
    return this.capabilities;
  }

  isRunning(): boolean {
    return this.activeRequest !== null;
  }

  async init(threads?: number, multiPv = 3): Promise<EngineCapabilities> {
    this.capabilities = detectEngineCapabilities(threads);

    if (this.worker && this.readyPromise) {
      // Kembalikan kapabilitas terbaru agar perubahan jumlah thread langsung berlaku.
      await this.readyPromise;
      return this.capabilities;
    }

    // Worker engine Stockfish dipanggil LANGSUNG dari thread utama (top-level), tanpa
    // wrapper worker perantara: Android WebView tidak meneruskan `new Worker(...)` yang
    // dibuat dari DALAM worker lain ke WebViewLocalServer.shouldInterceptRequest(),
    // sehingga worker bersarang gagal (onerror langsung, nol request ke /engine/*).
    const supportsSab = typeof SharedArrayBuffer !== 'undefined' && crossOriginIsolated === true;
    const canMultiThread = supportsSab && this.capabilities.supportsSharedArrayBuffer;
    this.activeVariant = canMultiThread ? 'multi-thread' : 'single-thread';

    const effectiveThreads = canMultiThread
      ? Math.max(1, Math.round(this.capabilities.effectiveThreads))
      : 1;
    const effectiveMultiPv = Math.max(1, Math.min(5, Math.round(multiPv)));
    const hashMb = canMultiThread ? 32 : 16;

    this.isUciOk = false;
    this.isEngineReady = false;
    this.currentSearch = null;
    this.pendingSearch = null;
    this.searchBarrierActive = false;
    this.pendingInitConfig = {
      threads: effectiveThreads,
      multiPv: effectiveMultiPv,
      hashMb,
      supportsSab,
    };

    // URL root-anchored tanpa fragment "#/...wasm": glue stockfish menemukan file .wasm
    // otomatis di samping .js (location.origin + pathname .js→.wasm).
    const engineUrl =
      this.activeVariant === 'multi-thread'
        ? new URL('/engine/stockfish-lite.js', window.location.origin).href
        : new URL('/engine/stockfish-lite-single.js', window.location.origin).href;

    let worker: Worker;
    try {
      worker = new Worker(engineUrl);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Gagal memuat aset Stockfish WASM.';
      console.error('[StockfishEngine] init throw:', error);
      throw new Error(`Gagal menginisialisasi engine Stockfish: ${errMsg}`);
    }
    this.worker = worker;

    this.readyPromise = new Promise<EngineCapabilities>((resolve, reject) => {
      // Kegagalan engine: buang worker agar percobaan berikutnya memakai worker baru.
      const fail = (message: string) => {
        clearTimeout(initTimer);
        const req = this.activeRequest;
        this.activeRequest = null;
        this.recycle(worker);
        const error = new Error(message);
        req?.reject(error);
        reject(error);
      };
      const initTimer = setTimeout(
        () => fail('Mesin analisis tidak merespons saat disiapkan. Coba lagi.'),
        INIT_TIMEOUT_MS,
      );

      // Parser baris UCI (dulu di stockfish.worker.ts) — sekarang mendengarkan
      // worker.onmessage milik worker engine top-level secara langsung.
      const handleEngineLine = (line: string): void => {
        const trimmed = line.trim();
        if (!trimmed) return;

        if (trimmed === 'uciok') {
          this.isUciOk = true;
          if (this.pendingInitConfig) {
            const { threads: t, multiPv: mp, hashMb: hb } = this.pendingInitConfig;
            if (this.activeVariant === 'multi-thread') {
              this.sendUci(`setoption name Threads value ${t}`);
            }
            this.sendUci(`setoption name Hash value ${hb}`);
            this.sendUci(`setoption name MultiPV value ${mp}`);
            this.sendUci('isready');
          }
          return;
        }

        if (trimmed === 'readyok') {
          if (!this.isEngineReady && this.pendingInitConfig) {
            this.isEngineReady = true;
            this.capabilities = {
              ...this.capabilities,
              supportsSharedArrayBuffer: this.pendingInitConfig.supportsSab,
              variant: this.activeVariant,
              effectiveThreads:
                this.activeVariant === 'multi-thread' ? this.capabilities.effectiveThreads : 1,
              maxThreads: this.activeVariant === 'multi-thread' ? this.capabilities.maxThreads : 1,
              modeLabelId:
                this.activeVariant === 'multi-thread'
                  ? `Mode Multi-Thread (${this.capabilities.effectiveThreads} Thread Aktif)`
                  : 'Mode 1 Thread (Kompatibilitas Perangkat)',
            };
            clearTimeout(initTimer);
            resolve(this.capabilities);
          }
          return;
        }

        if (this.searchBarrierActive) {
          if (trimmed.startsWith('bestmove ')) {
            // Pencarian lama benar-benar selesai: engine idle, luncurkan yang antre.
            this.searchBarrierActive = false;
            this.launchPendingSearch();
          }
          return;
        }

        if (!this.currentSearch) return;
        const search = this.currentSearch;

        if (trimmed.startsWith('info ')) {
          const parsed = parseUciInfoLine(trimmed);
          if (!parsed) return;

          const key = `${parsed.depth}:${parsed.multipv}`;
          search.linesByKey.set(key, parsed);

          const prevForMultipv = search.bestLinesByMultipv.get(parsed.multipv);
          if (!prevForMultipv || parsed.depth >= prevForMultipv.depth) {
            search.bestLinesByMultipv.set(parsed.multipv, parsed);
          }
          if (parsed.depth > search.highestDepth) {
            search.highestDepth = parsed.depth;
          }

          if (
            parsed.multipv === 1 &&
            this.activeRequest &&
            this.activeRequest.requestId === search.requestId
          ) {
            this.activeRequest.onProgress?.({
              fen: search.fen,
              depth: parsed.depth,
              targetDepth: search.targetDepth,
              lines: getOrderedBestLines(search),
            });
          }
          return;
        }

        if (trimmed.startsWith('bestmove ')) {
          const finished = this.currentSearch;
          this.currentSearch = null;
          if (!finished || finished.cancelled) return;

          const parts = trimmed.split(/\s+/);
          const rawBestMove = parts[1] ?? '';
          const bestMoveUci = rawBestMove === '(none)' ? '' : rawBestMove;
          const orderedLines = getOrderedBestLines(finished);

          if (this.activeRequest && this.activeRequest.requestId === finished.requestId) {
            const req = this.activeRequest;
            this.activeRequest = null;
            const normalizedLines = orderedLines.map((l) =>
              normalizeLineToWhitePerspective(req.fen, l, req.sideToMove),
            );
            const fallbackBest = normalizedLines[0]?.pvUci[0] ?? '';
            req.resolve({
              fen: req.fen,
              depth: finished.highestDepth || finished.targetDepth,
              bestMoveUci: bestMoveUci || fallbackBest,
              lines: normalizedLines,
            });
          }
        }
      };

      // Baris UCI biasanya tiba sebagai string mentah, tapi tangani juga bentuk
      // `{ data: string }` dengan aman bila glue Stockfish membungkusnya.
      worker.onmessage = (event: MessageEvent<unknown>) => {
        const raw = event.data;
        if (typeof raw === 'string') {
          handleEngineLine(raw);
          return;
        }
        if (raw && typeof raw === 'object' && typeof (raw as { data?: unknown }).data === 'string') {
          handleEngineLine((raw as { data: string }).data);
        }
      };
      worker.onerror = (err: ErrorEvent) => {
        console.error('[StockfishEngine] error:', {
          message: err.message,
          filename: err.filename,
          lineno: err.lineno,
          colno: err.colno,
          error: err.error,
        });
        fail('Kesalahan fatal pada mesin analisis. Coba ulangi analisis.');
      };
      worker.onmessageerror = (event: MessageEvent) => {
        console.error('[StockfishEngine] onmessageerror:', event.data ?? event);
        fail('Pesan dari worker analisis gagal diproses.');
      };

      this.sendUci('uci');
    });

    return this.readyPromise;
  }

  async analyzePosition(params: {
    fen: string;
    depth: number;
    multiPv?: number;
    threads?: number;
    onProgress?: (progress: EngineSearchProgress) => void;
    signal?: AbortSignal;
  }): Promise<PositionEvaluation> {
    const clampedDepth = Math.min(22, Math.max(10, Math.round(params.depth)));
    const multiPv = Math.min(5, Math.max(1, Math.round(params.multiPv ?? 3)));
    const caps = await this.init(params.threads, multiPv);

    if (!this.worker) {
      throw new Error('Worker Stockfish tidak tersedia.');
    }

    if (!this.isUciOk) {
      throw new Error('Engine Stockfish belum siap. Jalankan inisialisasi terlebih dahulu.');
    }

    if (params.signal?.aborted) {
      throw new EngineCancelledError();
    }

    // Hentikan pencarian sebelumnya jika masih berjalan
    if (this.activeRequest) {
      this.stop();
    }

    const chess = new Chess(params.fen);
    if (chess.isGameOver()) {
      const mateIn = chess.isCheckmate() ? 0 : undefined;
      return {
        fen: params.fen,
        depth: 0,
        bestMoveUci: '',
        lines: [
          {
            multipv: 1,
            evalCp: chess.isCheckmate() ? undefined : 0,
            mateIn,
            winProbability: chess.isCheckmate() ? (chess.turn() === 'w' ? 0 : 100) : 50,
            pvUci: [],
            pvSan: [],
          },
        ],
      };
    }

    this.requestCounter += 1;
    const requestId = `req-${Date.now()}-${this.requestCounter}`;
    const sideToMove = chess.turn();

    return new Promise<PositionEvaluation>((resolve, reject) => {
      const cleanupAbort = () => {
        if (params.signal) {
          params.signal.removeEventListener('abort', onAbort);
        }
      };

      const onAbort = () => {
        cleanupAbort();
        if (this.activeRequest?.requestId === requestId) {
          this.stop();
        }
      };

      let settled = false;
      const timeoutId = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanupAbort();
        if (this.activeRequest?.requestId === requestId) {
          this.activeRequest = null;
          if (this.worker) this.recycle(this.worker);
        }
        reject(
          new Error(
            `Analisis posisi tidak selesai dalam ${SEARCH_TIMEOUT_MS / 1000} detik. Turunkan kedalaman atau mulai ulang analisis.`,
          ),
        );
      }, SEARCH_TIMEOUT_MS);

      const finishResolve = (res: PositionEvaluation) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        cleanupAbort();
        resolve(res);
      };

      const finishReject = (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        cleanupAbort();
        reject(err);
      };

      if (params.signal) {
        params.signal.addEventListener('abort', onAbort, { once: true });
      }

      this.activeRequest = {
        requestId,
        fen: params.fen,
        targetDepth: clampedDepth,
        sideToMove,
        onProgress: params.onProgress,
        resolve: finishResolve,
        reject: finishReject,
      };

      const newSearch: ActiveSearchState = {
        requestId,
        fen: params.fen,
        targetDepth: clampedDepth,
        highestDepth: 0,
        linesByKey: new Map(),
        bestLinesByMultipv: new Map(),
        cancelled: false,
        threads: caps.effectiveThreads,
        multiPv,
      };
      this.startSearch(newSearch);
    });
  }

  stop(): void {
    if (!this.worker) return;
    if (this.activeRequest) {
      const req = this.activeRequest;
      this.activeRequest = null;
      if (this.currentSearch) {
        this.currentSearch.cancelled = true;
        this.currentSearch = null;
        this.beginSearchBarrier();
      } else if (this.pendingSearch && this.pendingSearch.requestId === req.requestId) {
        this.pendingSearch = null;
      }
      req.reject(new EngineCancelledError());
    }
  }

  private startSearch(newSearch: ActiveSearchState): void {
    if (this.currentSearch) {
      // Pencarian lama masih berjalan: kirim stop, lalu tunggu bestmove-nya
      // sebelum pencarian baru dikirim.
      this.currentSearch.cancelled = true;
      this.currentSearch = null;
      this.pendingSearch = newSearch;
      this.beginSearchBarrier();
      return;
    }

    if (this.searchBarrierActive) {
      // Masih menunggu bestmove dari pembatalan sebelumnya: antrekan pencarian ini.
      this.pendingSearch = newSearch;
      return;
    }

    this.currentSearch = newSearch;
    this.sendSearchConfigAndGo(newSearch);
  }

  private sendSearchConfigAndGo(search: ActiveSearchState): void {
    if (search.threads !== undefined && this.activeVariant === 'multi-thread') {
      this.sendUci(`setoption name Threads value ${Math.max(1, Math.round(search.threads))}`);
    }
    this.sendUci(`setoption name MultiPV value ${Math.max(1, Math.min(5, Math.round(search.multiPv)))}`);
    this.sendUci(`position fen ${search.fen}`);
    // Batas waktu keras: meski kedalaman target belum tercapai, engine WAJIB mengeluarkan
    // bestmove dalam SEARCH_MOVETIME_MS — satu posisi tidak pernah bisa menggantung antrean.
    this.sendUci(
      `go depth ${Math.max(1, Math.min(30, Math.round(search.targetDepth)))} movetime ${SEARCH_MOVETIME_MS}`,
    );
  }

  private beginSearchBarrier(): void {
    if (this.searchBarrierActive) return;
    this.searchBarrierActive = true;
    this.sendUci('stop');
  }

  private launchPendingSearch(): void {
    const next = this.pendingSearch;
    this.pendingSearch = null;
    if (!next) return;
    this.currentSearch = next;
    this.sendSearchConfigAndGo(next);
  }

  private sendUci(command: string): void {
    this.worker?.postMessage(command);
  }

  private recycle(worker: Worker): void {
    worker.terminate();
    if (this.worker === worker) {
      this.worker = null;
      this.readyPromise = null;
      this.isUciOk = false;
      this.isEngineReady = false;
      this.currentSearch = null;
      this.pendingSearch = null;
      this.searchBarrierActive = false;
      this.pendingInitConfig = null;
    }
  }

  terminate(): void {
    if (this.activeRequest) {
      const req = this.activeRequest;
      this.activeRequest = null;
      req.reject(new EngineCancelledError('Engine dihentikan.'));
    }
    this.currentSearch = null;
    this.pendingSearch = null;
    this.searchBarrierActive = false;
    if (this.worker) {
      try {
        this.worker.postMessage('quit');
      } catch {
        // Abaikan jika worker sudah tertutup
      }
      this.worker.terminate();
      this.worker = null;
    }
    this.isUciOk = false;
    this.isEngineReady = false;
    this.readyPromise = null;
  }
}

export const sharedEngineManager = new StockfishEngineManager();
