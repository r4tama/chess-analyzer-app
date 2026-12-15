import { useEffect, useState } from 'react';
import { BookOpen, Loader2 } from 'lucide-react';
import ChessBoardPanel from '@/components/ChessBoardPanel';
import EvalBar from '@/components/EvalBar';
import MoveList from '@/components/MoveList';
import PlaybackControls from '@/components/PlaybackControls';
import CoachCard from '@/components/CoachCard';
import PlayerBar from '@/components/PlayerBar';
import { useAppStore } from '@/store/appStore';
import { parseSinglePgn } from '@/services/parsers/pgnFenParser';
import { detectOpeningFromPlies } from '@/services/analysis/openingDetector';
import { runGameAnalysis, type GameAnalysisProgress } from '@/services/analysis/runGameAnalysis';
import { fetchChessComPlayerProfile } from '@/services/importers/platformImporter';
import {
  getEngineSettings,
  getGameById,
  getAnalysisByGameId,
  saveAnalysisForGame,
  getPlayerProfile,
  savePlayerProfile,
  updateGameProfiles,
} from '@/db/database';
import type { MoveAnalysisItem, ParsedPly, PvLineSummary, StoredGame } from '@/types/chess';

const SAMPLE_PGN = `[Event "Opera Game"]
[White "Paul Morphy"]
[Black "Duke of Brunswick & Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7
14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

export default function AnalysisPage() {
  const selectedGameId = useAppStore((s) => s.selectedGameId);

  const [initialFen, setInitialFen] = useState<string>('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  const [positionLines, setPositionLines] = useState<PvLineSummary[]>([]);
  const [moves, setMoves] = useState<MoveAnalysisItem[]>([]);
  const [currentPly, setCurrentPly] = useState(0);
  const [boardOrientation, setBoardOrientation] = useState<'white' | 'black'>('white');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<GameAnalysisProgress | null>(null);
  const [whiteAccuracy, setWhiteAccuracy] = useState<number | null>(null);
  const [blackAccuracy, setBlackAccuracy] = useState<number | null>(null);
  const [ecoCode, setEcoCode] = useState<string | undefined>();
  const [openingName, setOpeningName] = useState<string | undefined>();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [whiteName, setWhiteName] = useState('Putih');
  const [blackName, setBlackName] = useState('Hitam');
  const [whiteElo, setWhiteElo] = useState<number | undefined>();
  const [blackElo, setBlackElo] = useState<number | undefined>();
  const [whiteTitle, setWhiteTitle] = useState<string | undefined>();
  const [blackTitle, setBlackTitle] = useState<string | undefined>();
  const [whiteAvatar, setWhiteAvatar] = useState<string | undefined>();
  const [blackAvatar, setBlackAvatar] = useState<string | undefined>();

  useEffect(() => {
    // Dibatalkan saat halaman ditutup atau pertandingan berganti.
    const controller = new AbortController();
    const { signal } = controller;

    setErrorMessage(null);
    setCurrentPly(0);
    setMoves([]);
    setPositionLines([]);
    setWhiteAccuracy(null);
    setBlackAccuracy(null);
    setEcoCode(undefined);
    setOpeningName(undefined);
    setIsAnalyzing(false);
    setProgress(null);
    setWhiteName('Putih');
    setBlackName('Hitam');
    setWhiteElo(undefined);
    setBlackElo(undefined);
    setWhiteTitle(undefined);
    setBlackTitle(undefined);
    setWhiteAvatar(undefined);
    setBlackAvatar(undefined);

    async function analyze(targetPlies: ParsedPly[], fen: string, gameId: number | null) {
      setIsAnalyzing(true);
      setProgress({ doneMoves: 0, totalMoves: targetPlies.length, currentPly: 0 });
      const settings = await getEngineSettings();
      const result = await runGameAnalysis({
        initialFen: fen,
        plies: targetPlies,
        depth: settings.depth,
        threads: settings.threads,
        multiPv: 2,
        signal,
        onProgress: (next) => {
          if (!signal.aborted) setProgress(next);
        },
      });

      if (gameId !== null) {
        await saveAnalysisForGame({
          gameId,
          depth: result.depth,
          threads: settings.threads,
          whiteAccuracy: result.whiteAccuracy,
          blackAccuracy: result.blackAccuracy,
          whiteSummary: result.whiteSummary,
          blackSummary: result.blackSummary,
          moves: result.moves,
          positionLines: result.positionLines,
          ecoCode: result.ecoCode,
          openingName: result.openingName,
        });
      }
      if (signal.aborted) return;

      setMoves(result.moves);
      setPositionLines(result.positionLines ?? []);
      setWhiteAccuracy(result.whiteAccuracy);
      setBlackAccuracy(result.blackAccuracy);
      if (result.ecoCode) setEcoCode(result.ecoCode);
      if (result.openingName) setOpeningName(result.openingName);
    }

    async function load() {
      // Tidak ada game dipilih: pakai PGN contoh bawaan agar halaman langsung berfungsi
      if (selectedGameId === null) {
        const parsed = parseSinglePgn(SAMPLE_PGN);
        setInitialFen(parsed.initialFen);
        const opening = detectOpeningFromPlies(parsed.plies);
        setEcoCode(opening?.eco);
        setOpeningName(opening?.name);
        setWhiteName(parsed.whiteName);
        setBlackName(parsed.blackName);
        setWhiteElo(parsed.whiteElo);
        setBlackElo(parsed.blackElo);
        setWhiteTitle(parsed.whiteTitle);
        setBlackTitle(parsed.blackTitle);
        await analyze(parsed.plies, parsed.initialFen, null);
        return;
      }

      const game = await getGameById(selectedGameId);
      if (signal.aborted) return;
      if (!game) {
        setErrorMessage('Pertandingan tidak ditemukan di database lokal.');
        return;
      }
      setInitialFen(game.initialFen);
      setWhiteName(game.whiteName);
      setBlackName(game.blackName);
      setWhiteElo(game.whiteElo);
      setBlackElo(game.blackElo);
      setWhiteTitle(game.whiteTitle);
      setBlackTitle(game.blackTitle);
      setWhiteAvatar(game.whiteAvatar);
      setBlackAvatar(game.blackAvatar);
      // Fetch profil Chess.com lazy (sekuensial, cache Dexie, degradasi diam saat offline).
      void refreshPlayerProfiles(selectedGameId, game, signal);
      const parsed = parseSinglePgn(game.pgn);
      setEcoCode(game.ecoCode);
      setOpeningName(game.openingName);

      const existing = await getAnalysisByGameId(selectedGameId);
      if (signal.aborted) return;
      // Analisis FEN lama tanpa evaluasi posisi dihitung ulang.
      if (existing && (existing.moves.length > 0 || existing.positionLines)) {
        setMoves(existing.moves);
        setPositionLines(existing.positionLines ?? []);
        setWhiteAccuracy(existing.whiteAccuracy);
        setBlackAccuracy(existing.blackAccuracy);
        return;
      }

      await analyze(parsed.plies, game.initialFen, selectedGameId);
    }

    load()
      .catch((error: unknown) => {
        if (signal.aborted) return;
        setErrorMessage(error instanceof Error ? error.message : 'Analisis gagal karena kesalahan tak terduga.');
      })
      .finally(() => {
        if (signal.aborted) return;
        setIsAnalyzing(false);
        setProgress(null);
      });

    return () => controller.abort();
  }, [selectedGameId]);

  /**
   * Melengkapi avatar/gelar pemain secara lazy untuk game Chess.com:
   * fetch profil satu-per-satu (anti 429), cache ke Dexie per username huruf kecil,
   * lalu simpan ke record game. SEMUA error/offline diabaikan diam-diam
   * (fallback inisial) — tidak pernah memblokir tampilan atau analisis.
   */
  async function refreshPlayerProfiles(
    gameId: number,
    game: StoredGame,
    signal: AbortSignal,
  ) {
    if (game.source !== 'chesscom') return;
    try {
      const entries: Array<{
        name: string;
        avatarKey: 'whiteAvatar' | 'blackAvatar';
        titleKey: 'whiteTitle' | 'blackTitle';
      }> = [
        { name: game.whiteName, avatarKey: 'whiteAvatar', titleKey: 'whiteTitle' },
        { name: game.blackName, avatarKey: 'blackAvatar', titleKey: 'blackTitle' },
      ];
      const patch: Partial<
        Pick<StoredGame, 'whiteAvatar' | 'blackAvatar' | 'whiteTitle' | 'blackTitle'>
      > = {};

      for (const entry of entries) {
        if (signal.aborted) return;
        const name = entry.name.trim();
        if (!name || name === 'Putih' || name === 'Hitam') continue;
        const username = name.toLowerCase();

        const cached = await getPlayerProfile(username);
        if (signal.aborted) return;
        const profile = cached ?? (await fetchChessComPlayerProfile(username));
        if (!profile) continue;

        if (profile.avatarUrl) patch[entry.avatarKey] = profile.avatarUrl;
        if (profile.title) patch[entry.titleKey] = profile.title;
        if (!cached && (profile.avatarUrl || profile.title)) {
          await savePlayerProfile({
            username,
            avatarUrl: profile.avatarUrl,
            title: profile.title,
          });
        }
      }

      if (signal.aborted) return;
      if (Object.keys(patch).length > 0) {
        await updateGameProfiles(gameId, patch);
        if (patch.whiteAvatar) setWhiteAvatar(patch.whiteAvatar);
        if (patch.whiteTitle) setWhiteTitle(patch.whiteTitle);
        if (patch.blackAvatar) setBlackAvatar(patch.blackAvatar);
        if (patch.blackTitle) setBlackTitle(patch.blackTitle);
      }
    } catch {
      // Degradasi diam: offline / error jaringan → fallback inisial.
    }
  }

  const activeMove = currentPly > 0 ? moves[currentPly - 1] : undefined;
  const fenAtPly = currentPly === 0 ? initialFen : activeMove?.fenAfter ?? initialFen;
  const evalSource = activeMove ?? moves[0];
  const startLine = moves[0]?.pvLines[0] ?? positionLines[0];
  const evalCp = currentPly === 0 ? startLine?.evalCp : evalSource?.evalCp;
  const mateIn = currentPly === 0 ? startLine?.mateIn : evalSource?.mateIn;
  const winProbability = currentPly === 0 ? startLine?.winProbability : evalSource?.winProbability;
  const positionBest = moves.length === 0 ? positionLines[0]?.pvUci[0] : undefined;

  const showBestArrow = Boolean(
    activeMove && activeMove.classification !== 'best' && activeMove.classification !== 'book',
  );

  return (
    <div className="flex flex-col gap-3 px-3 pt-3">
      {(ecoCode || openingName) && (
        <div className="flex items-center gap-2 rounded-lg border border-surface-700/60 bg-surface-900/60 px-3 py-2 text-xs text-slate-300">
          <BookOpen size={14} className="shrink-0 text-classification-book" />
          <span className="truncate">
            {ecoCode ? `${ecoCode} — ` : ''}
            {openingName ?? 'Pembukaan belum terdeteksi'}
          </span>
        </div>
      )}

      {isAnalyzing && progress && (
        <div className="rounded-lg border border-surface-700/60 bg-surface-900/60 px-3 py-2">
          <div className="mb-1 flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <Loader2 size={12} className="animate-spin" />
              Menganalisis langkah {progress.doneMoves}/{progress.totalMoves}
            </span>
            <span>{Math.round((progress.doneMoves / Math.max(1, progress.totalMoves)) * 100)}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-800">
            <div
              className="h-full rounded-full bg-classification-best transition-all duration-300"
              style={{ width: `${(progress.doneMoves / Math.max(1, progress.totalMoves)) * 100}%` }}
            />
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-lg border border-classification-blunder/50 bg-classification-blunder/10 px-3 py-2 text-xs text-classification-blunder">
          {errorMessage}
        </div>
      )}

      <div className="flex gap-2">
        <div className="h-auto self-stretch">
          <EvalBar
            evalCp={evalCp}
            mateIn={mateIn}
            winProbability={winProbability}
            boardOrientation={boardOrientation}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <PlayerBar
            name={boardOrientation === 'white' ? blackName : whiteName}
            side={boardOrientation === 'white' ? 'b' : 'w'}
            elo={boardOrientation === 'white' ? blackElo : whiteElo}
            title={boardOrientation === 'white' ? blackTitle : whiteTitle}
            avatarUrl={boardOrientation === 'white' ? blackAvatar : whiteAvatar}
          />
          <ChessBoardPanel
            fen={fenAtPly}
            boardOrientation={boardOrientation}
            lastMoveFrom={activeMove?.uci.slice(0, 2)}
            lastMoveTo={activeMove?.uci.slice(2, 4)}
            bestMoveFrom={positionBest?.slice(0, 2) ?? activeMove?.bestMoveUci.slice(0, 2)}
            bestMoveTo={positionBest?.slice(2, 4) ?? activeMove?.bestMoveUci.slice(2, 4)}
            showBestMoveArrow={showBestArrow || positionBest !== undefined}
            classification={activeMove?.classification}
          />
          <PlayerBar
            name={boardOrientation === 'white' ? whiteName : blackName}
            side={boardOrientation === 'white' ? 'w' : 'b'}
            elo={boardOrientation === 'white' ? whiteElo : blackElo}
            title={boardOrientation === 'white' ? whiteTitle : blackTitle}
            avatarUrl={boardOrientation === 'white' ? whiteAvatar : blackAvatar}
          />
        </div>
      </div>

      {moves.length === 0 && positionLines.length > 0 && (
        <div className="rounded-lg border border-surface-700/60 bg-surface-900/60 px-3 py-2 text-sm text-slate-300">
          <div className="mb-1 font-semibold text-slate-100">Evaluasi Posisi</div>
          {positionLines.map((line) => (
            <div key={line.multipv} className="font-mono text-xs">
              {line.mateIn === 0
                ? 'Skakmat'
                : line.pvSan.length === 0
                  ? 'Tidak ada langkah (remis)'
                  : `${line.mateIn !== undefined ? `M${Math.abs(line.mateIn)}` : ((line.evalCp ?? 0) / 100).toFixed(1)}  ${line.pvSan.slice(0, 6).join(' ')}`}
            </div>
          ))}
        </div>
      )}

      {moves.length > 0 && whiteAccuracy !== null && blackAccuracy !== null && (
        <div className="flex items-center justify-between rounded-lg border border-surface-700/60 bg-surface-900/60 px-3 py-2 text-sm">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-100" />
            <span className="text-slate-300">Putih</span>
            <span className="font-bold text-slate-100">{whiteAccuracy.toFixed(1)}%</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-slate-100">{blackAccuracy.toFixed(1)}%</span>
            <span className="text-slate-300">Hitam</span>
            <span className="h-2.5 w-2.5 rounded-full bg-slate-700" />
          </div>
        </div>
      )}

      <PlaybackControls
        onFirst={() => setCurrentPly(0)}
        onPrev={() => setCurrentPly((p) => Math.max(0, p - 1))}
        onNext={() => setCurrentPly((p) => Math.min(moves.length, p + 1))}
        onLast={() => setCurrentPly(moves.length)}
        onFlipBoard={() => setBoardOrientation((o) => (o === 'white' ? 'black' : 'white'))}
        disablePrev={currentPly === 0}
        disableNext={currentPly === moves.length || moves.length === 0}
      />

      <MoveList moves={moves} currentPly={currentPly} onSelectPly={setCurrentPly} />

      <CoachCard
        san={activeMove?.san}
        classification={activeMove?.classification}
        explanation={activeMove?.coachExplanationId}
      />
    </div>
  );
}
