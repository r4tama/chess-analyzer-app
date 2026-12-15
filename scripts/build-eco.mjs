import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const outputPath = path.join(projectRoot, 'src', 'data', 'eco-openings.json');

/**
 * Daftar pembukaan ECO populer (sampel bawaan CaturPulse).
 * Untuk dataset penuh (~3.500 entri Lichess CC0), jalankan:
 *   node scripts/build-eco.mjs --from-tsv path/ke/folder-tsv
 * atau unduh otomatis (memerlukan internet):
 *   node scripts/build-eco.mjs --download
 */
const STARTER_OPENINGS = [
  { eco: 'A00', name: 'Pembukaan Tidak Biasa (Uncommon Opening)', pgn: '1. g4' },
  { eco: 'A00', name: 'Serangan Anderssen', pgn: '1. a3' },
  { eco: 'A00', name: 'Pembukaan Saragossa', pgn: '1. c3' },
  { eco: 'A01', name: 'Serangan Nimzo-Larsen', pgn: '1. b3' },
  { eco: 'A02', name: 'Pembukaan Bird', pgn: '1. f4' },
  { eco: 'A04', name: 'Serangan Réti', pgn: '1. Nf3' },
  { eco: 'A06', name: 'Serangan Réti: Variasi Nimzowitsch-Larsen', pgn: '1. Nf3 d5 2. b3' },
  { eco: 'A10', name: 'Pembukaan Inggris (English Opening)', pgn: '1. c4' },
  { eco: 'A20', name: 'Pembukaan Inggris: Pertahanan Sisilia Terbalik', pgn: '1. c4 e5' },
  { eco: 'A40', name: 'Permainan Pion Menteri', pgn: '1. d4' },
  { eco: 'A45', name: 'Serangan Trompowsky', pgn: '1. d4 Nf6 2. Bg5' },
  { eco: 'A57', name: 'Gambit Benko', pgn: '1. d4 Nf6 2. c4 c5 3. d5 b5' },
  { eco: 'A80', name: 'Pertahanan Belanda (Dutch Defense)', pgn: '1. d4 f5' },
  { eco: 'B00', name: 'Permainan Pion Raja', pgn: '1. e4' },
  { eco: 'B01', name: 'Pertahanan Skandinavia', pgn: '1. e4 d5' },
  { eco: 'B02', name: 'Pertahanan Alekhine', pgn: '1. e4 Nf6' },
  { eco: 'B06', name: 'Pertahanan Modern', pgn: '1. e4 g6' },
  { eco: 'B07', name: 'Pertahanan Pirc', pgn: '1. e4 d6 2. d4 Nf6 3. Nc3' },
  { eco: 'B10', name: 'Pertahanan Caro-Kann', pgn: '1. e4 c6' },
  { eco: 'B12', name: 'Pertahanan Caro-Kann: Variasi Advance', pgn: '1. e4 c6 2. d4 d5 3. e5' },
  { eco: 'B13', name: 'Pertahanan Caro-Kann: Variasi Pertukaran', pgn: '1. e4 c6 2. d4 d5 3. exd5 cxd5' },
  { eco: 'B20', name: 'Pertahanan Sisilia (Sicilian Defense)', pgn: '1. e4 c5' },
  { eco: 'B21', name: 'Pertahanan Sisilia: Gambit Smith-Morra', pgn: '1. e4 c5 2. d4 cxd4 3. c3' },
  { eco: 'B22', name: 'Pertahanan Sisilia: Variasi Alapin', pgn: '1. e4 c5 2. c3' },
  { eco: 'B23', name: 'Pertahanan Sisilia: Sisilia Tertutup', pgn: '1. e4 c5 2. Nc3' },
  { eco: 'B32', name: 'Pertahanan Sisilia: Terbuka', pgn: '1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4' },
  { eco: 'B33', name: 'Pertahanan Sisilia: Variasi Sveshnikov', pgn: '1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 e5' },
  { eco: 'B50', name: 'Pertahanan Sisilia: Variasi Klasik', pgn: '1. e4 c5 2. Nf3 d6' },
  { eco: 'B70', name: 'Pertahanan Sisilia: Variasi Naga (Dragon)', pgn: '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6' },
  { eco: 'B90', name: 'Pertahanan Sisilia: Variasi Najdorf', pgn: '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6' },
  { eco: 'C00', name: 'Pertahanan Prancis (French Defense)', pgn: '1. e4 e6' },
  { eco: 'C02', name: 'Pertahanan Prancis: Variasi Advance', pgn: '1. e4 e6 2. d4 d5 3. e5' },
  { eco: 'C11', name: 'Pertahanan Prancis: Variasi Klasik', pgn: '1. e4 e6 2. d4 d5 3. Nc3 Nf6' },
  { eco: 'C20', name: 'Permainan Terbuka Pion Raja', pgn: '1. e4 e5' },
  { eco: 'C23', name: 'Pembukaan Gajah (Bishop Opening)', pgn: '1. e4 e5 2. Bc4' },
  { eco: 'C25', name: 'Permainan Wina (Vienna Game)', pgn: '1. e4 e5 2. Nc3' },
  { eco: 'C30', name: 'Gambit Raja (King Gambit)', pgn: '1. e4 e5 2. f4' },
  { eco: 'C41', name: 'Pertahanan Philidor', pgn: '1. e4 e5 2. Nf3 d6' },
  { eco: 'C42', name: 'Pertahanan Petrov (Russian Game)', pgn: '1. e4 e5 2. Nf3 Nf6' },
  { eco: 'C44', name: 'Permainan Skotlandia (Scotch Game)', pgn: '1. e4 e5 2. Nf3 Nc6 3. d4' },
  { eco: 'C46', name: 'Permainan Tiga Kuda', pgn: '1. e4 e5 2. Nf3 Nc6 3. Nc3' },
  { eco: 'C47', name: 'Permainan Empat Kuda', pgn: '1. e4 e5 2. Nf3 Nc6 3. Nc3 Nf6' },
  { eco: 'C50', name: 'Permainan Italia (Italian Game)', pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4' },
  { eco: 'C53', name: 'Permainan Italia: Giuoco Piano', pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5' },
  { eco: 'C55', name: 'Permainan Italia: Pertahanan Dua Kuda', pgn: '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6' },
  { eco: 'C60', name: 'Ruy Lopez (Pembukaan Spanyol)', pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5' },
  { eco: 'C65', name: 'Ruy Lopez: Pertahanan Berlin', pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6' },
  { eco: 'C70', name: 'Ruy Lopez: Pertahanan Morphy', pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6' },
  { eco: 'C88', name: 'Ruy Lopez: Tertutup', pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7' },
  { eco: 'D00', name: 'Permainan Pion Menteri: Simetris', pgn: '1. d4 d5' },
  { eco: 'D02', name: 'Sistem London', pgn: '1. d4 d5 2. Nf3 Nf6 3. Bf4' },
  { eco: 'D06', name: 'Gambit Menteri (Queen Gambit)', pgn: '1. d4 d5 2. c4' },
  { eco: 'D10', name: 'Gambit Menteri: Pertahanan Slavia', pgn: '1. d4 d5 2. c4 c6' },
  { eco: 'D20', name: 'Gambit Menteri Diterima (QGA)', pgn: '1. d4 d5 2. c4 dxc4' },
  { eco: 'D30', name: 'Gambit Menteri Ditolak (QGD)', pgn: '1. d4 d5 2. c4 e6' },
  { eco: 'D85', name: 'Pertahanan Grünfeld', pgn: '1. d4 Nf6 2. c4 g6 3. Nc3 d5' },
  { eco: 'E00', name: 'Pembukaan Katalan', pgn: '1. d4 Nf6 2. c4 e6 3. g3' },
  { eco: 'E20', name: 'Pertahanan Nimzo-India', pgn: '1. d4 Nf6 2. c4 e6 3. Nc3 Bb4' },
  { eco: 'E60', name: 'Pertahanan Hindia Raja (King Indian Defense)', pgn: '1. d4 Nf6 2. c4 g6' },
  { eco: 'E61', name: 'Pertahanan Hindia Raja: Klasik', pgn: '1. d4 Nf6 2. c4 g6 3. Nc3 Bg7' },
];

function fenToEpd(fen) {
  return fen.split(' ').slice(0, 4).join(' ');
}

function buildEntry(eco, name, pgn) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  return {
    eco: eco.trim(),
    name: name.trim(),
    epd: fenToEpd(chess.fen()),
    pgn: pgn.trim(),
  };
}

function parseTsvContent(content) {
  const lines = content.split(/\r?\n/);
  const entries = [];
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i]?.trim();
    if (!line) continue;
    const cols = line.split('\t');
    if (cols.length < 3) continue;
    const [eco, name, pgn] = cols;
    if (!eco || !name || !pgn) continue;
    try {
      entries.push(buildEntry(eco, name, pgn));
    } catch {
      // Lewati baris yang gagal diparsing
    }
  }
  return entries;
}

async function run() {
  const args = process.argv.slice(2);
  const fromTsvIdx = args.indexOf('--from-tsv');
  const shouldDownload = args.includes('--download');

  let records = [];

  if (fromTsvIdx !== -1 && args[fromTsvIdx + 1]) {
    const tsvDir = path.resolve(process.cwd(), args[fromTsvIdx + 1]);
    for (const file of ['a.tsv', 'b.tsv', 'c.tsv', 'd.tsv', 'e.tsv']) {
      const fullPath = path.join(tsvDir, file);
      if (fs.existsSync(fullPath)) {
        records.push(...parseTsvContent(fs.readFileSync(fullPath, 'utf8')));
      }
    }
  } else if (shouldDownload) {
    const baseUrl = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master';
    for (const vol of ['a', 'b', 'c', 'd', 'e']) {
      const res = await fetch(`${baseUrl}/${vol}.tsv`);
      if (!res.ok) {
        throw new Error(`Gagal mengunduh ${vol}.tsv: HTTP ${res.status}`);
      }
      const text = await res.text();
      records.push(...parseTsvContent(text));
    }
  } else {
    records = STARTER_OPENINGS.map((item) => buildEntry(item.eco, item.name, item.pgn));
  }

  // Deduplikasi berdasarkan EPD (simpan entri pertama/terpendek)
  const dedupedMap = new Map();
  for (const entry of records) {
    if (!dedupedMap.has(entry.epd)) {
      dedupedMap.set(entry.epd, entry);
    }
  }

  const finalEntries = Array.from(dedupedMap.values());
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(finalEntries, null, 2)}\n`, 'utf8');
  console.log(`[build:eco] Berhasil menulis ${finalEntries.length} pembukaan ECO ke src/data/eco-openings.json.`);
}

run().catch((err) => {
  console.error('[build:eco] Gagal:', err);
  process.exit(1);
});
