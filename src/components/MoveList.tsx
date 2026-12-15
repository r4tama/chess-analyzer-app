import { useEffect, useRef } from 'react';
import type { MoveAnalysisItem } from '@/types/chess';
import { CLASSIFICATION_METADATA } from '@/services/analysis/moveClassifier';

interface MoveListProps {
  moves: MoveAnalysisItem[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
}

export default function MoveList({ moves, currentPly, onSelectPly }: MoveListProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [currentPly]);

  const rows: Array<{ moveNumber: number; white?: MoveAnalysisItem; black?: MoveAnalysisItem }> = [];
  for (const move of moves) {
    let row = rows[rows.length - 1];
    if (!row || row.moveNumber !== move.moveNumber) {
      row = { moveNumber: move.moveNumber };
      rows.push(row);
    }
    if (move.color === 'w') row.white = move;
    else row.black = move;
  }

  function renderMoveButton(move?: MoveAnalysisItem) {
    if (!move) return <span className="text-slate-600">...</span>;
    const meta = CLASSIFICATION_METADATA[move.classification];
    const isActive = move.ply === currentPly;
    return (
      <button
        type="button"
        ref={isActive ? activeRef : undefined}
        onClick={() => onSelectPly(move.ply)}
        className={`tap-target rounded px-1.5 py-1 text-left text-sm font-medium transition-colors ${
          isActive ? 'bg-surface-700 text-white' : 'text-slate-200 active:bg-surface-800'
        }`}
      >
        {move.san}
        {meta.symbol.length <= 2 && meta.key !== 'book' && meta.key !== 'best' ? (
          <span className="ml-0.5" style={{ color: meta.colorHex }}>
            {meta.symbol}
          </span>
        ) : null}
      </button>
    );
  }

  return (
    <div className="scroll-thin max-h-40 overflow-y-auto rounded-lg border border-surface-700/60 bg-surface-900/60">
      <table className="w-full border-collapse text-sm">
        <tbody>
          {rows.map((row) => (
            <tr key={row.moveNumber} className="border-b border-surface-800 last:border-0">
              <td className="w-8 px-1.5 py-1 text-right text-slate-500">{row.moveNumber}.</td>
              <td className="px-1 py-0.5">{renderMoveButton(row.white)}</td>
              <td className="px-1 py-0.5">{renderMoveButton(row.black)}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td className="px-3 py-3 text-center text-sm text-slate-500" colSpan={3}>
                Belum ada langkah untuk ditampilkan.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
