import { useMemo } from 'react';
import { Chessboard } from 'react-chessboard';
import { BOARD_THEMES, useAppStore } from '@/store/appStore';
import type { MoveClassification } from '@/types/chess';

interface ChessBoardPanelProps {
  fen: string;
  boardOrientation: 'white' | 'black';
  lastMoveFrom?: string;
  lastMoveTo?: string;
  bestMoveFrom?: string;
  bestMoveTo?: string;
  showBestMoveArrow: boolean;
  classification?: MoveClassification;
}

const LAST_MOVE_STYLE = { backgroundColor: 'rgba(150, 188, 75, 0.35)' };
const LAST_MOVE_TO_STYLE = { backgroundColor: 'rgba(150, 188, 75, 0.5)' };

/** Simbol & warna ala Chess.com untuk lencana klasifikasi yang ditempel di petak tujuan. */
const BADGE_CONFIG: Partial<Record<MoveClassification, { symbol: string; colorHex: string }>> = {
  brilliant: { symbol: '!!', colorHex: '#1BADA6' },
  great: { symbol: '!', colorHex: '#5C8BB0' },
  best: { symbol: '★', colorHex: '#96BC4B' },
  excellent: { symbol: '✓', colorHex: '#86C06A' },
  inaccuracy: { symbol: '?!', colorHex: '#F7C631' },
  mistake: { symbol: '?', colorHex: '#E6912C' },
  blunder: { symbol: '??', colorHex: '#CA3431' },
};

const SQUARE_SIZE_PERCENT = 12.5;

interface BadgePosition {
  left: string;
  top: string;
  transform: string;
}

/**
 * Menghitung posisi lencana di pojok kanan-atas petak tujuan langkah.
 * Orientasi putih: kolom = indeks file, baris = 7 - indeks rank.
 * Orientasi hitam dibalik (kolom = 7 - file, baris = rank).
 * Baris 0 (baris teratas) atau kolom 7 (file paling kanan) dijepret
 * agar lencana tidak terpotong tepi kontainer papan.
 */
function computeBadgePosition(
  to: string,
  boardOrientation: 'white' | 'black',
): BadgePosition | null {
  if (!/^[a-h][1-8]$/.test(to)) return null;

  const fileIndex = 'abcdefgh'.indexOf(to[0] ?? 'a');
  const rankIndex = Number.parseInt(to[1] ?? '1', 10) - 1;

  const col = boardOrientation === 'white' ? fileIndex : 7 - fileIndex;
  const row = boardOrientation === 'white' ? 7 - rankIndex : rankIndex;

  const translateX = col === 7 ? '-100%' : '-50%';
  const translateY = row === 0 ? '0' : '-50%';

  return {
    left: `${(col + 1) * SQUARE_SIZE_PERCENT}%`,
    top: `${row * SQUARE_SIZE_PERCENT}%`,
    transform: `translate(${translateX}, ${translateY})`,
  };
}

export default function ChessBoardPanel({
  fen,
  boardOrientation,
  lastMoveFrom,
  lastMoveTo,
  bestMoveFrom,
  bestMoveTo,
  showBestMoveArrow,
  classification,
}: ChessBoardPanelProps) {
  const theme = BOARD_THEMES[useAppStore((s) => s.boardTheme)];

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {};
    if (lastMoveFrom) styles[lastMoveFrom] = LAST_MOVE_STYLE;
    if (lastMoveTo) styles[lastMoveTo] = LAST_MOVE_TO_STYLE;
    return styles;
  }, [lastMoveFrom, lastMoveTo]);

  const arrows = useMemo(() => {
    if (!showBestMoveArrow || !bestMoveFrom || !bestMoveTo) return [];
    return [
      {
        startSquare: bestMoveFrom,
        endSquare: bestMoveTo,
        color: 'rgba(27, 173, 166, 0.9)',
      },
    ];
  }, [showBestMoveArrow, bestMoveFrom, bestMoveTo]);

  const badge = classification && classification !== 'book' ? BADGE_CONFIG[classification] : undefined;
  const badgePosition = badge ? computeBadgePosition(lastMoveTo ?? '', boardOrientation) : null;

  return (
    <div className="relative w-full select-none">
      <div className="aspect-square w-full overflow-hidden rounded-xl border border-surface-700/60 shadow-lg shadow-black/40">
        <Chessboard
          options={{
            position: fen,
            boardOrientation,
            arrows,
            squareStyles,
            onPieceDrop: () => false,
            onSquareClick: () => undefined,
            allowDragging: false,
            darkSquareStyle: { backgroundColor: theme.dark },
            lightSquareStyle: { backgroundColor: theme.light },
          }}
        />
      </div>

      {badge && badgePosition && (
        <div
          className="pointer-events-none absolute z-20 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold leading-none text-surface-950"
          style={{
            left: badgePosition.left,
            top: badgePosition.top,
            transform: badgePosition.transform,
            backgroundColor: badge.colorHex,
            border: '2px solid rgba(11, 14, 20, 0.9)',
            boxShadow: '0 2px 6px rgba(0, 0, 0, 0.45)',
          }}
        >
          <span>{badge.symbol}</span>
        </div>
      )}
    </div>
  );
}
