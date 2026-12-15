import ecoOpeningsRaw from '@/data/eco-openings.json';
import type { DetectedOpening, EcoOpeningEntry, ParsedPly } from '@/types/chess';

const ecoEntries = ecoOpeningsRaw as EcoOpeningEntry[];

const epdIndex: Map<string, EcoOpeningEntry> = new Map(
  ecoEntries.map((entry) => [entry.epd, entry]),
);

/**
 * Mengambil 4 bagian awal FEN (posisi buah, giliran, hak rokade, petak en-passant) sebagai kunci EPD.
 */
export function fenToEpd(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(' ');
}

/**
 * Mencocokkan satu posisi FEN terhadap database pembukaan ECO lokal.
 */
export function detectOpeningAtFen(fen: string): EcoOpeningEntry | null {
  const epd = fenToEpd(fen);
  return epdIndex.get(epd) ?? null;
}

/**
 * Mengecek apakah posisi setelah sebuah ply masih berada dalam buku pembukaan ECO.
 */
export function isBookPosition(fenAfter: string, ply: number, maxBookPly = 30): boolean {
  if (ply > maxBookPly) return false;
  return epdIndex.has(fenToEpd(fenAfter));
}

/**
 * Menelusuri langkah dari belakang (backward-walk) hingga maksimal ply ke-30 (15 langkah penuh)
 * untuk menemukan variasi pembukaan ECO yang paling spesifik.
 */
export function detectOpeningFromPlies(
  plies: ParsedPly[],
  maxPly = 30,
): DetectedOpening | null {
  const upperBound = Math.min(plies.length, maxPly);

  for (let i = upperBound - 1; i >= 0; i -= 1) {
    const plyItem = plies[i];
    if (!plyItem) continue;

    const epd = fenToEpd(plyItem.fenAfter);
    const match = epdIndex.get(epd);
    if (match) {
      return {
        eco: match.eco,
        name: match.name,
        matchedPly: plyItem.ply,
        epd,
      };
    }
  }

  return null;
}

export function getEcoDatabaseSize(): number {
  return ecoEntries.length;
}
