import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const stockfishSrcDir = path.join(projectRoot, 'node_modules', 'stockfish', 'src');
const targetDir = path.join(projectRoot, 'public', 'engine');

if (!fs.existsSync(stockfishSrcDir)) {
  console.warn('[sync:stockfish] node_modules/stockfish/src belum ditemukan. Lewati penyalinan.');
  process.exit(0);
}

fs.mkdirSync(targetDir, { recursive: true });

// Bersihkan file lama di public/engine/ agar tidak menumpuk build multi-part raksasa
for (const existing of fs.readdirSync(targetDir)) {
  if (existing.endsWith('.js') || existing.endsWith('.wasm')) {
    fs.unlinkSync(path.join(targetDir, existing));
  }
}

const files = fs.readdirSync(stockfishSrcDir);

const mappings = [
  {
    pattern: /^stockfish-[\d.]+-lite-[0-9a-f]+\.js$/,
    dest: 'stockfish-lite.js',
    required: true,
  },
  {
    pattern: /^stockfish-[\d.]+-lite-[0-9a-f]+\.wasm$/,
    dest: 'stockfish-lite.wasm',
    required: true,
  },
  {
    pattern: /^stockfish-[\d.]+-lite-single-[0-9a-f]+\.js$/,
    dest: 'stockfish-lite-single.js',
    required: true,
  },
  {
    pattern: /^stockfish-[\d.]+-lite-single-[0-9a-f]+\.wasm$/,
    dest: 'stockfish-lite-single.wasm',
    required: true,
  },
];

let copied = 0;
for (const rule of mappings) {
  const match = files.find((name) => rule.pattern.test(name));
  if (!match) {
    if (rule.required) {
      console.error(`[sync:stockfish] Aset wajib tidak ditemukan untuk pola: ${rule.pattern}`);
      process.exit(1);
    }
    continue;
  }
  fs.copyFileSync(path.join(stockfishSrcDir, match), path.join(targetDir, rule.dest));
  copied += 1;
}

console.log(`[sync:stockfish] Berhasil menyinkronkan ${copied} aset Stockfish ke public/engine/.`);
