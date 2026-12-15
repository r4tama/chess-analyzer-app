import { useRef, useState } from 'react';
import { Download, FileUp, Grid3x3, Loader2, X } from 'lucide-react';
import { useAppStore } from '@/store/appStore';
import { fetchChessComGames, fetchLichessGames, PlatformImportError } from '@/services/importers/platformImporter';
import { parseChessInput, parseFenInput, PgnFenParseError } from '@/services/parsers/pgnFenParser';
import { saveGameIfUnique, saveGamesBatch, getEngineSettings, saveAnalysisForGame } from '@/db/database';
import { runGameAnalysis, type GameAnalysisProgress } from '@/services/analysis/runGameAnalysis';
import type { PlatformGameSummary } from '@/types/chess';

type ImportTab = 'platform' | 'paste' | 'fen';

const SEGMENTS: Array<{ key: ImportTab; label: string }> = [
  { key: 'platform', label: 'Chess.com / Lichess' },
  { key: 'paste', label: 'Tempel / Unggah PGN' },
  { key: 'fen', label: 'Posisi FEN' },
];

export default function HomeImportPage() {
  const openGameInAnalysis = useAppStore((s) => s.openGameInAnalysis);
  const [tab, setTab] = useState<ImportTab>('platform');

  // Platform import state
  const [platform, setPlatform] = useState<'chesscom' | 'lichess'>('chesscom');
  const [username, setUsername] = useState('');
  const [platformGames, setPlatformGames] = useState<PlatformGameSummary[]>([]);
  const [isFetchingList, setIsFetchingList] = useState(false);

  // Paste PGN state
  const [pgnText, setPgnText] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // FEN state
  const [fenText, setFenText] = useState('');

  // Shared analysis-progress state
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<GameAnalysisProgress | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  async function handleFetchList() {
    setErrorMessage(null);
    setPlatformGames([]);
    if (!username.trim()) {
      setErrorMessage('Masukkan username terlebih dahulu.');
      return;
    }
    setIsFetchingList(true);
    try {
      const games = platform === 'chesscom' ? await fetchChessComGames(username, 20) : await fetchLichessGames(username, 20);
      setPlatformGames(games);
      if (games.length === 0) {
        setErrorMessage('Tidak ada pertandingan ditemukan untuk akun ini.');
      }
    } catch (error) {
      setErrorMessage(error instanceof PlatformImportError ? error.message : 'Gagal mengambil daftar pertandingan.');
    } finally {
      setIsFetchingList(false);
    }
  }

  async function importAndAnalyze(pgn: string, initialFen: string, meta: {
    whiteName: string;
    blackName: string;
    result: '1-0' | '0-1' | '1/2-1/2' | '*';
    datePlayed: string;
    source: 'chesscom' | 'lichess' | 'pgn' | 'fen';
    timeControl?: string;
    ecoCode?: string;
    openingName?: string;
    whiteElo?: number;
    blackElo?: number;
    whiteTitle?: string;
    blackTitle?: string;
  }, plies: Parameters<typeof runGameAnalysis>[0]['plies']) {
    setErrorMessage(null);
    setIsAnalyzing(true);
    setProgress({ doneMoves: 0, totalMoves: plies.length, currentPly: 0 });
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const saveResult = await saveGameIfUnique({
        source: meta.source,
        whiteName: meta.whiteName,
        whiteElo: meta.whiteElo,
        whiteTitle: meta.whiteTitle,
        blackName: meta.blackName,
        blackElo: meta.blackElo,
        blackTitle: meta.blackTitle,
        result: meta.result,
        datePlayed: meta.datePlayed,
        timeControl: meta.timeControl,
        ecoCode: meta.ecoCode,
        openingName: meta.openingName,
        pgn,
        initialFen,
        isAnalyzed: false,
      });

      // Sudah pernah dianalisis: langsung buka hasil tersimpan.
      if (saveResult.isDuplicate && saveResult.game.isAnalyzed) {
        openGameInAnalysis(saveResult.id);
        return;
      }

      const settings = await getEngineSettings();
      const analysisResult = await runGameAnalysis({
        initialFen,
        plies,
        depth: settings.depth,
        threads: settings.threads,
        multiPv: 2,
        signal: controller.signal,
        onProgress: setProgress,
      });

      await saveAnalysisForGame({
        gameId: saveResult.id,
        depth: analysisResult.depth,
        threads: settings.threads,
        whiteAccuracy: analysisResult.whiteAccuracy,
        blackAccuracy: analysisResult.blackAccuracy,
        whiteSummary: analysisResult.whiteSummary,
        blackSummary: analysisResult.blackSummary,
        moves: analysisResult.moves,
        positionLines: analysisResult.positionLines,
        ecoCode: analysisResult.ecoCode,
        openingName: analysisResult.openingName,
      });

      openGameInAnalysis(saveResult.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Gagal menganalisis pertandingan.';
      setErrorMessage(message);
    } finally {
      setIsAnalyzing(false);
      setProgress(null);
    }
  }

  async function handleImportPlatformGame(game: PlatformGameSummary) {
    try {
      const parsed = parseChessInput(game.pgn);
      const first = parsed.games[0];
      if (!first) return;
      await importAndAnalyze(
        game.pgn,
        first.initialFen,
        {
          whiteName: game.whiteName,
          blackName: game.blackName,
          result: game.result,
          datePlayed: game.datePlayed,
          source: game.source,
          timeControl: game.timeControl,
          ecoCode: game.ecoCode,
          openingName: game.openingName,
          whiteElo: game.whiteElo,
          blackElo: game.blackElo,
        },
        first.plies,
      );
    } catch (error) {
      setErrorMessage(
        error instanceof PgnFenParseError ? error.message : 'Format PGN dari platform tidak dapat diproses.',
      );
    }
  }

  async function handleParseAndImportPgn(rawText: string) {
    setErrorMessage(null);
    setInfoMessage(null);
    try {
      const parsed = parseChessInput(rawText);
      const first = parsed.games[0];
      if (!first) {
        setErrorMessage('Tidak ada pertandingan valid pada teks PGN.');
        return;
      }
      const skippedNote =
        parsed.skippedCount > 0 ? ` ${parsed.skippedCount} game rusak atau kosong dilewati.` : '';
      // Banyak game: simpan semua, analisis dilakukan saat dibuka dari Riwayat.
      if (parsed.games.length > 1) {
        const batch = await saveGamesBatch(
          parsed.games.map((game) => ({
            source: 'pgn' as const,
            whiteName: game.whiteName,
            whiteElo: game.whiteElo,
            whiteTitle: game.whiteTitle,
            blackName: game.blackName,
            blackElo: game.blackElo,
            blackTitle: game.blackTitle,
            result: game.result,
            datePlayed: game.datePlayed,
            timeControl: game.timeControl,
            ecoCode: game.ecoCode,
            openingName: game.openingName,
            pgn: game.pgn,
            initialFen: game.initialFen,
            isAnalyzed: false,
          })),
        );
        setInfoMessage(
          `${batch.savedCount} game disimpan, ${batch.duplicateCount} sudah ada.${skippedNote} Buka dari Riwayat untuk menganalisis.`,
        );
        return;
      }
      if (skippedNote) setInfoMessage(skippedNote.trim());
      await importAndAnalyze(
        first.pgn,
        first.initialFen,
        {
          whiteName: first.whiteName,
          blackName: first.blackName,
          result: first.result,
          datePlayed: first.datePlayed,
          source: 'pgn',
          timeControl: first.timeControl,
          ecoCode: first.ecoCode,
          openingName: first.openingName,
          whiteElo: first.whiteElo,
          blackElo: first.blackElo,
          whiteTitle: first.whiteTitle,
          blackTitle: first.blackTitle,
        },
        first.plies,
      );
    } catch (error) {
      setErrorMessage(error instanceof PgnFenParseError ? error.message : 'Gagal memparsing PGN.');
    }
  }

  async function handleFileUpload(file: File) {
    const text = await file.text();
    setPgnText(text);
    await handleParseAndImportPgn(text);
  }

  async function handleAnalyzeFen() {
    setErrorMessage(null);
    try {
      const parsed = parseFenInput(fenText);
      await importAndAnalyze(
        parsed.pgn,
        parsed.initialFen,
        {
          whiteName: 'Putih',
          blackName: 'Hitam',
          result: '*',
          datePlayed: parsed.datePlayed,
          source: 'fen',
        },
        [],
      );
    } catch (error) {
      setErrorMessage(error instanceof PgnFenParseError ? error.message : 'FEN tidak valid.');
    }
  }

  function handleCancel() {
    abortRef.current?.abort();
  }

  return (
    <div className="flex flex-col gap-3 px-3 pt-3 pb-4">
      <h1 className="text-lg font-bold text-slate-100">CaturPulse</h1>
      <p className="-mt-2 text-xs text-slate-400">Impor pertandingan untuk mulai dianalisis secara offline.</p>

      <div className="flex rounded-lg bg-surface-900 p-1 text-xs">
        {SEGMENTS.map((seg) => (
          <button
            key={seg.key}
            type="button"
            onClick={() => setTab(seg.key)}
            className={`tap-target flex-1 rounded-md px-1 py-2 font-medium transition-colors ${
              tab === seg.key ? 'bg-surface-700 text-white' : 'text-slate-400'
            }`}
          >
            {seg.label}
          </button>
        ))}
      </div>

      {errorMessage && (
        <div className="rounded-lg border border-classification-blunder/50 bg-classification-blunder/10 px-3 py-2 text-xs text-classification-blunder">
          {errorMessage}
        </div>
      )}

      {infoMessage && (
        <div className="rounded-lg border border-surface-700/60 bg-surface-900/60 px-3 py-2 text-xs text-slate-300">
          {infoMessage}
        </div>
      )}

      {isAnalyzing && progress && (
        <div className="rounded-lg border border-surface-700/60 bg-surface-900/60 px-3 py-2">
          <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Loader2 size={12} className="animate-spin" />
              Menganalisis {progress.doneMoves}/{progress.totalMoves}
            </span>
            <button type="button" onClick={handleCancel} className="flex items-center gap-1 text-classification-blunder">
              <X size={12} /> Batal
            </button>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-800">
            <div
              className="h-full rounded-full bg-classification-best transition-all duration-300"
              style={{ width: `${(progress.doneMoves / Math.max(1, progress.totalMoves)) * 100}%` }}
            />
          </div>
        </div>
      )}

      {tab === 'platform' && (
        <div className="flex flex-col gap-2.5">
          <div className="flex rounded-lg bg-surface-900 p-1 text-xs">
            <button
              type="button"
              onClick={() => setPlatform('chesscom')}
              className={`tap-target flex-1 rounded-md py-2 font-medium ${platform === 'chesscom' ? 'bg-surface-700 text-white' : 'text-slate-400'}`}
            >
              Chess.com
            </button>
            <button
              type="button"
              onClick={() => setPlatform('lichess')}
              className={`tap-target flex-1 rounded-md py-2 font-medium ${platform === 'lichess' ? 'bg-surface-700 text-white' : 'text-slate-400'}`}
            >
              Lichess
            </button>
          </div>
          <div className="flex gap-2">
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              className="tap-target flex-1 rounded-lg border border-surface-700 bg-surface-900 px-3 text-sm text-slate-100 placeholder:text-slate-500"
            />
            <button
              type="button"
              onClick={handleFetchList}
              disabled={isFetchingList}
              className="tap-target flex items-center gap-1.5 rounded-lg bg-classification-best px-3 text-sm font-semibold text-surface-950 disabled:opacity-50"
            >
              {isFetchingList ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
              Ambil
            </button>
          </div>

          <div className="flex flex-col gap-2">
            {platformGames.map((game) => (
              <button
                key={game.externalId}
                type="button"
                onClick={() => handleImportPlatformGame(game)}
                className="rounded-lg border border-surface-700/60 bg-surface-900/60 px-3 py-2 text-left active:bg-surface-800"
              >
                <div className="flex items-center justify-between text-sm font-medium text-slate-100">
                  <span className="truncate">{game.whiteName} vs {game.blackName}</span>
                  <span className="text-xs text-slate-400">{game.result}</span>
                </div>
                <div className="text-xs text-slate-500">
                  {new Date(game.datePlayed).toLocaleDateString('id-ID')} · {game.openingName ?? 'Pembukaan tidak diketahui'}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'paste' && (
        <div className="flex flex-col gap-2.5">
          <textarea
            value={pgnText}
            onChange={(e) => setPgnText(e.target.value)}
            placeholder="Tempel teks PGN di sini..."
            rows={8}
            className="scroll-thin w-full rounded-lg border border-surface-700 bg-surface-900 p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="tap-target flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-surface-700 bg-surface-900 text-sm font-medium text-slate-200"
            >
              <FileUp size={16} /> Unggah File
            </button>
            <button
              type="button"
              onClick={() => handleParseAndImportPgn(pgnText)}
              className="tap-target flex-1 rounded-lg bg-classification-best text-sm font-semibold text-surface-950"
            >
              Analisis
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pgn,text/plain"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFileUpload(file);
            }}
          />
        </div>
      )}

      {tab === 'fen' && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Grid3x3 size={14} /> Masukkan posisi FEN untuk dianalisis langsung.
          </div>
          <input
            value={fenText}
            onChange={(e) => setFenText(e.target.value)}
            placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
            className="w-full rounded-lg border border-surface-700 bg-surface-900 p-3 font-mono text-xs text-slate-100 placeholder:text-slate-500"
          />
          <button
            type="button"
            onClick={handleAnalyzeFen}
            className="tap-target rounded-lg bg-classification-best text-sm font-semibold text-surface-950"
          >
            Analisis Posisi
          </button>
        </div>
      )}
    </div>
  );
}
