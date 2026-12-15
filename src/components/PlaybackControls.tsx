import { SkipBack, SkipForward, ChevronLeft, ChevronRight, FlipVertical } from 'lucide-react';

interface PlaybackControlsProps {
  onFirst: () => void;
  onPrev: () => void;
  onNext: () => void;
  onLast: () => void;
  onFlipBoard: () => void;
  disablePrev: boolean;
  disableNext: boolean;
}

export default function PlaybackControls({
  onFirst,
  onPrev,
  onNext,
  onLast,
  onFlipBoard,
  disablePrev,
  disableNext,
}: PlaybackControlsProps) {
  const buttonClass =
    'tap-target flex items-center justify-center rounded-lg bg-surface-800 text-slate-200 active:bg-surface-700 disabled:opacity-35';

  return (
    <div className="flex items-center justify-between gap-1.5">
      <button type="button" onClick={onFirst} disabled={disablePrev} className={buttonClass} aria-label="Awal">
        <SkipBack size={18} />
      </button>
      <button type="button" onClick={onPrev} disabled={disablePrev} className={buttonClass} aria-label="Mundur">
        <ChevronLeft size={20} />
      </button>
      <button
        type="button"
        onClick={onFlipBoard}
        className={`${buttonClass} flex-[1.2]`}
        aria-label="Putar Papan"
      >
        <FlipVertical size={18} />
      </button>
      <button type="button" onClick={onNext} disabled={disableNext} className={buttonClass} aria-label="Maju">
        <ChevronRight size={20} />
      </button>
      <button type="button" onClick={onLast} disabled={disableNext} className={buttonClass} aria-label="Akhir">
        <SkipForward size={18} />
      </button>
    </div>
  );
}
