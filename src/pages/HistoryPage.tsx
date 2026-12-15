import { useEffect, useMemo, useState } from 'react';
import { Search, Trash2, ChevronRight, Filter } from 'lucide-react';
import { useAppStore } from '@/store/appStore';
import { getAllGames, deleteGameById } from '@/db/database';
import type { GameSource, StoredGame } from '@/types/chess';

const SOURCE_LABEL: Record<GameSource, string> = {
  chesscom: 'Chess.com',
  lichess: 'Lichess',
  pgn: 'PGN',
  fen: 'FEN',
};

export default function HistoryPage() {
  const openGameInAnalysis = useAppStore((s) => s.openGameInAnalysis);
  const [games, setGames] = useState<StoredGame[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<GameSource | 'all'>('all');
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);

  async function reload() {
    setIsLoading(true);
    const rows = await getAllGames();
    setGames(rows);
    setIsLoading(false);
  }

  useEffect(() => {
    void reload();
  }, []);

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return games.filter((game) => {
      if (sourceFilter !== 'all' && game.source !== sourceFilter) return false;
      if (!normalizedQuery) return true;
      const haystack = `${game.whiteName} ${game.blackName} ${game.openingName ?? ''}`.toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [games, query, sourceFilter]);

  async function handleConfirmDelete(id: number) {
    await deleteGameById(id);
    setPendingDeleteId(null);
    await reload();
  }

  return (
    <div className="flex flex-col gap-3 px-3 pt-3">
      <h1 className="text-base font-bold text-slate-100">Riwayat Pertandingan</h1>

      <div className="flex items-center gap-2 rounded-lg border border-surface-700 bg-surface-900 px-3 py-2">
        <Search size={16} className="text-slate-500" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari nama pemain atau pembukaan..."
          className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
        />
      </div>

      <div className="flex items-center gap-2 overflow-x-auto">
        <Filter size={14} className="shrink-0 text-slate-500" />
        {(['all', 'chesscom', 'lichess', 'pgn', 'fen'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setSourceFilter(key)}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              sourceFilter === key ? 'bg-classification-best text-surface-950' : 'bg-surface-900 text-slate-400'
            }`}
          >
            {key === 'all' ? 'Semua' : SOURCE_LABEL[key]}
          </button>
        ))}
      </div>

      {isLoading && <div className="pt-6 text-center text-sm text-slate-400">Memuat riwayat...</div>}

      {!isLoading && filtered.length === 0 && (
        <div className="pt-8 text-center text-sm text-slate-500">Belum ada pertandingan tersimpan.</div>
      )}

      <div className="flex flex-col gap-2 pb-2">
        {filtered.map((game) => (
          <div key={game.id} className="rounded-lg border border-surface-700/60 bg-surface-900/60 p-3">
            {pendingDeleteId === game.id ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm text-slate-300">Hapus pertandingan ini secara permanen?</span>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingDeleteId(null)}
                    className="tap-target rounded-md border border-surface-700 px-2 text-xs text-slate-300"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => game.id !== undefined && handleConfirmDelete(game.id)}
                    className="tap-target rounded-md bg-classification-blunder px-2 text-xs font-semibold text-white"
                  >
                    Hapus
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => game.id !== undefined && openGameInAnalysis(game.id)}
                className="flex w-full items-center justify-between text-left"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-100">
                    {game.whiteName} vs {game.blackName}
                  </div>
                  <div className="truncate text-xs text-slate-400">
                    {SOURCE_LABEL[game.source]} · {new Date(game.datePlayed).toLocaleDateString('id-ID')}
                    {game.openingName ? ` · ${game.openingName}` : ''}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs">
                    {game.isAnalyzed ? (
                      <span className="text-classification-best">
                        {game.movesAnalysis?.length === 0
                          ? 'Posisi dianalisis'
                          : `Akurasi ${game.whiteAccuracy?.toFixed(0)}% / ${game.blackAccuracy?.toFixed(0)}%`}
                      </span>
                    ) : (
                      <span className="text-slate-500">Belum dianalisis</span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (game.id !== undefined) setPendingDeleteId(game.id);
                    }}
                    className="tap-target flex items-center justify-center text-slate-500 active:text-classification-blunder"
                  >
                    <Trash2 size={16} />
                  </span>
                  <ChevronRight size={16} className="text-slate-600" />
                </div>
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
