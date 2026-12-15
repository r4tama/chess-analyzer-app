interface EvalBarProps {
  evalCp?: number;
  mateIn?: number;
  /** Peluang menang Putih (0 - 100); menentukan pemenang saat posisi sudah skakmat. */
  winProbability?: number;
  boardOrientation: 'white' | 'black';
}

/** Mengonversi evaluasi menjadi persentase area Putih pada bar (0 - 100), dari perspektif Putih. */
function evalToWhitePercent(evalCp?: number, mateIn?: number, winProbability?: number): number {
  if (mateIn === 0) return winProbability ?? 50;
  if (mateIn !== undefined) return mateIn > 0 ? 97 : 3;
  if (evalCp === undefined) return 50;
  const clamped = Math.max(-1000, Math.min(1000, evalCp));
  return 50 + 50 * (clamped / 1000);
}

function formatEvalLabel(evalCp?: number, mateIn?: number, winProbability?: number): string {
  if (mateIn === 0) return (winProbability ?? 50) >= 50 ? '1-0' : '0-1';
  if (mateIn !== undefined) return `M${Math.abs(mateIn)}`;
  if (evalCp === undefined) return '0.0';
  const pawns = evalCp / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export default function EvalBar({ evalCp, mateIn, winProbability, boardOrientation }: EvalBarProps) {
  const whitePercent = evalToWhitePercent(evalCp, mateIn, winProbability);
  // Area putih menempel pada sisi tempat bidak Putih berada di papan.
  const whiteAtBottom = boardOrientation === 'white';
  const whiteLeads = whitePercent >= 50;
  const labelAtBottom = whiteLeads === whiteAtBottom;

  return (
    <div className="relative h-full w-6 overflow-hidden rounded-md border border-surface-700/60 bg-slate-900">
      <div
        className={`absolute inset-x-0 ${whiteAtBottom ? 'bottom-0' : 'top-0'} bg-slate-100 transition-[height] duration-500 ease-out`}
        style={{ height: `${whitePercent}%` }}
      />
      <div
        className={`absolute inset-x-0 ${labelAtBottom ? 'bottom-0.5' : 'top-0.5'} px-0.5 text-center text-[9px] font-bold leading-tight`}
        style={{ color: whiteLeads ? '#0b0e14' : '#e2e8f0' }}
      >
        {formatEvalLabel(evalCp, mateIn, winProbability)}
      </div>
    </div>
  );
}
