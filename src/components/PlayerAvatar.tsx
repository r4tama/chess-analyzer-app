import { useMemo, useState } from 'react';
import type { PieceColor } from '@/types/chess';

interface PlayerAvatarProps {
  name: string;
  side: PieceColor;
  avatarUrl?: string;
  /** Ukuran lingkaran avatar dalam piksel. */
  size?: number;
}

/**
 * Menghitung inisial 1–2 huruf dari nama pemain (dua kata pertama, huruf kapital).
 */
function computeInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  if (words.length === 0) return '?';
  const first = words[0]?.[0] ?? '';
  const second = words[1]?.[0] ?? '';
  return `${first}${second}`.toUpperCase() || '?';
}

/**
 * Avatar pemain offline-first: menampilkan foto profil bila tersedia dan dapat
 * dimuat; bila tidak ada URL, offline, atau gambar gagal (onError), otomatis
 * beralih ke lingkaran inisial dengan warna sisi (Putih terang / Hitam hijau)
 * senada tema gelap CaturPulse.
 */
export default function PlayerAvatar({
  name,
  side,
  avatarUrl,
  size = 34,
}: PlayerAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const initials = useMemo(() => computeInitials(name), [name]);

  const showImage = Boolean(avatarUrl) && !imgFailed;
  const borderColor = side === 'w' ? '#E2E8F0' : '#00D26A';

  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-full"
      style={{ width: size, height: size, backgroundColor: '#131822' }}
      aria-hidden="true"
    >
      {showImage && avatarUrl ? (
        <img
          key={avatarUrl}
          src={avatarUrl}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          className="h-full w-full object-cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <div
          className="flex h-full w-full items-center justify-center text-[11px] font-bold text-slate-100"
          style={{ border: `2px solid ${borderColor}` }}
        >
          {initials}
        </div>
      )}
    </div>
  );
}
