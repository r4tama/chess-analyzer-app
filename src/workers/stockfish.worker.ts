import type { UciInfoLine } from '@/types/chess';

export type EngineWorkerInbound =
  | {
      type: 'INIT';
      useMultiThread: boolean;
      threads: number;
      multiPv: number;
      hashMb?: number;
    }
  | {
      type: 'ANALYZE_POSITION';
      requestId: string;
      fen: string;
      depth: number;
      multiPv: number;
      threads?: number;
    }
  | {
      type: 'STOP';
      requestId?: string;
    }
  | {
      type: 'TERMINATE';
    };

export type EngineWorkerOutbound =
  | {
      type: 'READY';
      variant: 'multi-thread' | 'single-thread';
      supportsSharedArrayBuffer: boolean;
    }
  | {
      type: 'PROGRESS';
      requestId: string;
      fen: string;
      depth: number;
      targetDepth: number;
      lines: UciInfoLine[];
    }
  | {
      type: 'RESULT';
      requestId: string;
      fen: string;
      depth: number;
      bestMoveUci: string;
      lines: UciInfoLine[];
    }
  | {
      type: 'STOPPED';
      requestId?: string;
    }
  | {
      type: 'ERROR';
      requestId?: string;
      message: string;
    };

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

/** Batas waktu keras satu pencarian UCI (ms): engine wajib kirim bestmove sebelum ini. */
const SEARCH_MOVETIME_MS = 12_000;

let engineWorker: Worker | null = null;
let isUciOk = false;
let isEngineReady = false;
let activeVariant: 'multi-thread' | 'single-thread' = 'single-thread';
let currentSearch: ActiveSearchState | null = null;
/**
 * Pencarian yang antre dan baru dikirim ke engine setelah barrier isready/readyok selesai.
 * Dipakai saat pencarian lama dibatalkan (stop) dan pencarian baru masuk sebelum
 * engine menyelesaikan pembatalannya.
 */
let pendingSearch: ActiveSearchState | null = null;
/**
 * Barrier UCI: setelah mengirim `stop`, semua baris diabaikan sampai `bestmove`
 * milik pencarian yang dibatalkan tiba. `readyok` TIDAK bisa dipakai sebagai penanda:
 * Stockfish boleh menjawab `isready` sebelum `bestmove` pencarian lama keluar.
 */
let searchBarrierActive = false;
let pendingInitConfig: {
  threads: number;
  multiPv: number;
  hashMb: number;
  supportsSab: boolean;
} | null = null;

function postOutbound(msg: EngineWorkerOutbound): void {
  self.postMessage(msg);
}

function sendUci(command: string): void {
  engineWorker?.postMessage(command);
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

function handleEngineLine(line: string): void {
  const trimmed = line.trim();
  if (!trimmed) return;

  if (trimmed === 'uciok') {
    isUciOk = true;
    if (pendingInitConfig) {
      const { threads, multiPv, hashMb } = pendingInitConfig;
      if (activeVariant === 'multi-thread') {
        sendUci(`setoption name Threads value ${threads}`);
      }
      sendUci(`setoption name Hash value ${hashMb}`);
      sendUci(`setoption name MultiPV value ${multiPv}`);
      sendUci('isready');
    }
    return;
  }

  if (trimmed === 'readyok') {
    if (!isEngineReady && pendingInitConfig) {
      isEngineReady = true;
      postOutbound({
        type: 'READY',
        variant: activeVariant,
        supportsSharedArrayBuffer: pendingInitConfig.supportsSab,
      });
    }
    return;
  }

  if (searchBarrierActive) {
    if (trimmed.startsWith('bestmove ')) {
      // Pencarian lama benar-benar selesai: engine idle, luncurkan yang antre.
      searchBarrierActive = false;
      launchPendingSearch();
    }
    return;
  }

  if (!currentSearch) return;

  if (trimmed.startsWith('info ')) {
    const parsed = parseUciInfoLine(trimmed);
    if (!parsed) return;

    const key = `${parsed.depth}:${parsed.multipv}`;
    currentSearch.linesByKey.set(key, parsed);

    const prevForMultipv = currentSearch.bestLinesByMultipv.get(parsed.multipv);
    if (!prevForMultipv || parsed.depth >= prevForMultipv.depth) {
      currentSearch.bestLinesByMultipv.set(parsed.multipv, parsed);
    }

    if (parsed.depth > currentSearch.highestDepth) {
      currentSearch.highestDepth = parsed.depth;
    }

    if (parsed.multipv === 1) {
      postOutbound({
        type: 'PROGRESS',
        requestId: currentSearch.requestId,
        fen: currentSearch.fen,
        depth: parsed.depth,
        targetDepth: currentSearch.targetDepth,
        lines: getOrderedBestLines(currentSearch),
      });
    }
    return;
  }

  if (trimmed.startsWith('bestmove ')) {
    const finished = currentSearch;
    currentSearch = null;

    if (!finished) {
      return;
    }

    if (finished.cancelled) {
      postOutbound({
        type: 'STOPPED',
        requestId: finished.requestId,
      });
      return;
    }

    const parts = trimmed.split(/\s+/);
    const rawBestMove = parts[1] ?? '';
    const bestMoveUci = rawBestMove === '(none)' ? '' : rawBestMove;

    postOutbound({
      type: 'RESULT',
      requestId: finished.requestId,
      fen: finished.fen,
      depth: finished.highestDepth || finished.targetDepth,
      bestMoveUci,
      lines: getOrderedBestLines(finished),
    });
  }
}

function initializeEngine(msg: Extract<EngineWorkerInbound, { type: 'INIT' }>): void {
  // SharedArrayBuffer hanya aman saat cross-origin isolated. Di WebView Android
  // (https://localhost tanpa header COOP/COEP) SAB ada tapi atomics bisa gagal —
  // gate ketat ini memaksa fallback ke varian single-thread.
  const supportsSab =
    typeof SharedArrayBuffer !== 'undefined' &&
    (typeof crossOriginIsolated === 'boolean' ? crossOriginIsolated : true);
  const canMultiThread = supportsSab && msg.useMultiThread;
  activeVariant = canMultiThread ? 'multi-thread' : 'single-thread';

  const effectiveThreads = canMultiThread ? Math.max(1, Math.round(msg.threads)) : 1;
  const effectiveMultiPv = Math.max(1, Math.min(5, Math.round(msg.multiPv)));
  const hashMb = msg.hashMb ?? (canMultiThread ? 32 : 16);

  if (engineWorker) {
    engineWorker.terminate();
    engineWorker = null;
  }

  isUciOk = false;
  isEngineReady = false;
  currentSearch = null;
  pendingSearch = null;
  searchBarrierActive = false;
  pendingInitConfig = {
    threads: effectiveThreads,
    multiPv: effectiveMultiPv,
    hashMb,
    supportsSab,
  };

  if (typeof Worker === 'undefined') {
    postOutbound({
      type: 'ERROR',
      message: 'Web Worker bersarang tidak didukung oleh browser atau WebView perangkat ini.',
    });
    return;
  }

  // URL root-anchored TANPA fragment "#/...wasm": glue stockfish menemukan file .wasm
  // otomatis di samping .js (location.origin + pathname .js→.wasm). Fragment di URL
  // worker terbukti rapuh di WebView Android dan tidak diperlukan sama sekali.
  const basePath =
    activeVariant === 'multi-thread'
      ? new URL('/engine/stockfish-lite.js', self.location.origin).href
      : new URL('/engine/stockfish-lite-single.js', self.location.origin).href;

  try {
    engineWorker = new Worker(basePath);
    engineWorker.onmessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data === 'string') {
        handleEngineLine(event.data);
      }
    };
    engineWorker.onerror = (err: ErrorEvent) => {
      console.error('[StockfishWorker] error:', {
        message: err.message,
        filename: err.filename,
        lineno: err.lineno,
        colno: err.colno,
        error: err.error,
      });
      postOutbound({
        type: 'ERROR',
        requestId: currentSearch?.requestId,
        message: 'Terjadi kesalahan pada mesin Stockfish. Coba ulangi analisis.',
      });
    };
    engineWorker.onmessageerror = (event: MessageEvent) => {
      console.error('[StockfishWorker] onmessageerror:', event.data ?? event);
      postOutbound({
        type: 'ERROR',
        requestId: currentSearch?.requestId ?? pendingSearch?.requestId,
        message: 'Pesan dari worker Stockfish WASM gagal diproses (onmessageerror).',
      });
    };

    sendUci('uci');
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : 'Gagal memuat aset Stockfish WASM.';
    console.error('[StockfishWorker] init throw:', error);
    postOutbound({
      type: 'ERROR',
      message: `Gagal menginisialisasi engine Stockfish: ${errMsg}`,
    });
  }
}

function sendSearchConfigAndGo(search: ActiveSearchState): void {
  if (search.threads !== undefined && activeVariant === 'multi-thread') {
    sendUci(`setoption name Threads value ${Math.max(1, Math.round(search.threads))}`);
  }
  sendUci(`setoption name MultiPV value ${Math.max(1, Math.min(5, Math.round(search.multiPv)))}`);
  sendUci(`position fen ${search.fen}`);
  // Batas waktu keras: meski kedalaman target belum tercapai, engine WAJIB mengeluarkan
  // bestmove dalam SEARCH_MOVETIME_MS — satu posisi tidak pernah bisa menggantung antrean.
  sendUci(
    `go depth ${Math.max(1, Math.min(30, Math.round(search.targetDepth)))} movetime ${SEARCH_MOVETIME_MS}`,
  );
}

function beginSearchBarrier(): void {
  if (searchBarrierActive) return;
  searchBarrierActive = true;
  sendUci('stop');
}

function launchPendingSearch(): void {
  const next = pendingSearch;
  pendingSearch = null;
  if (!next) return;
  currentSearch = next;
  sendSearchConfigAndGo(next);
}

function startAnalysis(msg: Extract<EngineWorkerInbound, { type: 'ANALYZE_POSITION' }>): void {
  if (!engineWorker || !isUciOk) {
    postOutbound({
      type: 'ERROR',
      requestId: msg.requestId,
      message: 'Engine Stockfish belum siap. Jalankan inisialisasi terlebih dahulu.',
    });
    return;
  }

  const newSearch: ActiveSearchState = {
    requestId: msg.requestId,
    fen: msg.fen,
    targetDepth: msg.depth,
    highestDepth: 0,
    linesByKey: new Map(),
    bestLinesByMultipv: new Map(),
    cancelled: false,
    threads: msg.threads,
    multiPv: msg.multiPv,
  };

  if (currentSearch) {
    // Pencarian lama masih berjalan: kirim stop, lalu tunggu bestmove-nya
    // sebelum pencarian baru dikirim.
    const cancelledRequestId = currentSearch.requestId;
    currentSearch.cancelled = true;
    currentSearch = null;
    pendingSearch = newSearch;
    beginSearchBarrier();
    postOutbound({
      type: 'STOPPED',
      requestId: cancelledRequestId,
    });
    return;
  }

  if (searchBarrierActive) {
    // Masih menunggu bestmove dari pembatalan sebelumnya: antrekan pencarian ini.
    pendingSearch = newSearch;
    return;
  }

  currentSearch = newSearch;
  sendSearchConfigAndGo(newSearch);
}

self.onmessage = (event: MessageEvent<EngineWorkerInbound>) => {
  const payload = event.data;

  switch (payload.type) {
    case 'INIT':
      initializeEngine(payload);
      break;
    case 'ANALYZE_POSITION':
      startAnalysis(payload);
      break;
    case 'STOP':
      if (currentSearch) {
        const cancelledRequestId = currentSearch.requestId;
        currentSearch.cancelled = true;
        currentSearch = null;
        beginSearchBarrier();
        postOutbound({
          type: 'STOPPED',
          requestId: cancelledRequestId,
        });
      } else if (pendingSearch && pendingSearch.requestId === payload.requestId) {
        // Pencarian yang belum sempat dikirim ke engine — batalkan tanpa barrier.
        pendingSearch = null;
        postOutbound({ type: 'STOPPED', requestId: payload.requestId });
      } else {
        postOutbound({ type: 'STOPPED', requestId: payload.requestId });
      }
      break;
    case 'TERMINATE':
      if (currentSearch) {
        currentSearch.cancelled = true;
      }
      currentSearch = null;
      pendingSearch = null;
      searchBarrierActive = false;
      if (engineWorker) {
        sendUci('quit');
        engineWorker.terminate();
        engineWorker = null;
      }
      isUciOk = false;
      isEngineReady = false;
      self.close();
      break;
  }
};
