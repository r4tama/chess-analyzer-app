import PlayerAvatar from '@/components/PlayerAvatar';
import type { PieceColor } from '@/types/chess';

interface PlayerBarProps {
  name: string;
  side: PieceColor;
  elo?: number;
  title?: string;
  avatarUrl?: string;
}

/**
 * Bar info pemain kompak: avatar + ikon sisi (Putih/Hitam) + gelar + nama (truncate)
 * + rating. Dipasang di atas & bawah papan dan posisinya mengikuti orientasi papan.
 */
export default function PlayerBar({ name, side, elo, title, avatarUrl }: PlayerBarProps) {
  const isWhite = side === 'w';

  return (
    <div className="flex items-center gap-2 rounded-lg border border-surface-700/60 bg-surface-900/60 px-2 py-1.5">
      <PlayerAvatar name={name} side={side} avatarUrl={avatarUrl} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span
            className={`text-sm leading-none ${isWhite ? 'text-slate-100' : 'text-slate-400'}`}
            aria-hidden="true"
          >
            {isWhite ? '♔' : '♚'}
          </span>
          <span
            className={`text-[10px] font-bold uppercase tracking-wide ${
              isWhite ? 'text-slate-200' : 'text-classification-best'
            }`}
          >
            {isWhite ? 'Putih' : 'Hitam'}
          </span>
          {title && (
            <span className="rounded-full bg-classification-best px-1.5 py-px text-[9px] font-bold text-surface-950">
              {title}
            </span>
          )}
          <span className="truncate text-sm font-semibold text-slate-100">{name}</span>
        </div>
        {elo !== undefined && (
          <div className="text-[10px] text-slate-400">
            Elo <span className="font-semibold text-slate-300">{elo}</span>
          </div>
        )}
      </div>
    </div>
  );
}
