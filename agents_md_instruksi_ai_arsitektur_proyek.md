# AGENTS.md — Blueprint & Aturan Pengembangan Proyek

> **Untuk AI Coding Assistants (Claude Desktop & Google Antigravity):**
> Baca file ini sepenuhnya sebelum membuat, mengubah, atau menghapus file apa pun. Dokumen ini adalah sumber kebenaran utama (*Single Source of Truth*) yang menyelaraskan implementasi dengan `PRD_Chess_Analyzer_Offline.md` dan `Chess_Analyzer_Flowcharts.md`.

---

## 1. Identitas & Tujuan Proyek
* **Nama Proyek:** CaturPulse (Free Offline Chess Analyzer)
* **Target Platform:** Mobile App (Android & iOS via Capacitor 6+) & Progressive Web App (PWA)
* **Prinsip Utama:** 100% Gratis, Tanpa Login (*Zero-Friction*), Offline-First, dan seluruh antarmuka serta penjelasan taktik dalam **Bahasa Indonesia penuh** (dengan notasi Aljabar standar internasional: `K`, `Q`, `R`, `B`, `N`).

---

## 2. Tech Stack Wajib (Jangan Ganti Tanpa Izin)
* **Frontend Core:** React 18+, TypeScript (strict mode), Vite, Tailwind CSS
* **State Management:** Zustand
* **Logika Catur & Papan:**
  * `chess.js` — Validasi langkah, parsing PGN/FEN, deteksi skak/skakmat/remis, serta papan virtual untuk analisis taktik NLG.
  * `@lichess-org/chessground` — Render papan catur interaktif 60fps dengan dukungan custom SVG arrows (panah *Best Move* & *Blunder*) dan square highlights.
* **Chess Engine:** `stockfish.wasm` berjalan di dalam **Dedicated Web Worker**.
* **Database Lokal:** `IndexedDB` menggunakan wrapper **Dexie.js** (tanpa backend database cloud, tanpa batasan kuota jumlah game).
* **Mobile Native Wrapper:** Capacitor 6+ (`@capacitor/filesystem`, `@capacitor/haptics`, `@capacitor/status-bar`).

---

## 3. Aturan Arsitektur Kritis (Strict Constraints)

### 3.1 Stockfish WASM & Fallback Multi-Threading
* Engine **wajib** dijalankan di Web Worker terpisah agar UI papan tidak *freeze*.
* Aplikasi wajib mengecek ketersediaan `SharedArrayBuffer` saat inisialisasi (`typeof SharedArrayBuffer !== 'undefined'`):
  * Jika `true`: Izinkan konfigurasi `Threads` dari `1` hingga `navigator.hardwareConcurrency` (gunakan varian multi-thread WASM).
  * Jika `false` (umum pada WebView standar tanpa header COOP/COEP): **Otomatis fallback ke varian single-thread WASM**, kunci slider `Threads` pada nilai `1`, dan tampilkan catatan UI: *"Mode 1 Thread (Kompatibilitas Perangkat)"*.
* Wajib mengirim perintah UCI `stop` atau memanggil `worker.terminate()` saat pengguna meninggalkan layar analisis untuk menghemat baterai perangkat mobile.

### 3.2 Mesin Klasifikasi Langkah & Kalkulasi Akurasi
* Konfigurasi analisis default menggunakan `MultiPV = 3` dan rentang `Depth` yang dapat diatur user (`10` – `22`, default `14`).
* Konversi evaluasi *Centipawn* ($cp$) ke **Win Probability ($WP$)** menggunakan rumus:
  $$WP(cp) = 50 + 50 \times \left( \frac{2}{1 + e^{-0.00368208 \times cp}} - 1 \right)$$
* Klasifikasi langkah berdasarkan penurunan peluang menang ($\Delta WP = WP_{\text{sebelum}} - WP_{\text{sesudah}}$ dari sudut pandang pemain yang melangkah):
  1. **Buku (`book`):** Cocok dengan database `eco_openings.json` lokal.
  2. **Brilian (`brilliant`):** $\Delta WP \le 2\%$, melibatkan pengorbanan materi bersih, dan selisih evaluasi dengan PV2 $\ge 10\%$ WP.
  3. **Hebat (`great`):** Satu-satunya langkah penyelamat/penjaga keunggulan ($\Delta WP_{\text{PV2}} \ge 15\%$).
  4. **Terbaik (`best`):** $\Delta WP \le 2\%$.
  5. **Bagus (`excellent`):** $2\% < \Delta WP \le 5\%$.
  6. **Kurang Akurat (`inaccuracy`):** $5\% < \Delta WP \le 10\%$.
  7. **Kesalahan (`mistake`):** $10\% < \Delta WP \le 20\%$.
  8. **Blunder (`blunder`):** $\Delta WP > 20\%$ atau membiarkan lawan memaksa skakmat.
* Kalkulasi akurasi per langkah ($0\% - 100\%$):
  $$\text{Accuracy}_{\text{move}} = 103.1668 \times e^{-0.04354 \times \Delta WP} - 3.1669$$

### 3.3 Rule-Based Tactical NLG (100% Offline, Tanpa LLM API)
* Dilarang memanggil API LLM eksternal (OpenAI/Gemini/Claude) untuk penjelasan langkah agar aplikasi tetap gratis dan berjalan di mode pesawat.
* Bangun mesin deterministik di `src/engine/tacticalNlg.ts` yang mensimulasikan variasi utama Stockfish (`PV1`) pada instance `chess.js` terpisah untuk mendeteksi pola taktik berikut, lalu merangkainya ke template kalimat Bahasa Indonesia:
  * **Buah Gratis (*Hanging Piece*):** Target pada PV1 memiliki `attackers > defenders`.
  * **Garpuan (*Fork*):** Perwira bergerak menyerang $\ge 2$ perwira lawan bernilai lebih tinggi atau Raja + Perwira.
  * **Paku / Tusukan (*Pin / Skewer*):** Serangan garis lurus (Menteri/Benteng/Gajah) mengunci perwira di depan Raja/Menteri.
  * **Ancaman / Melewatkan Skakmat (*Mate Threat / Missed Mate*):** Evaluasi berubah menjadi `#N` atau melewatkan `#N`.
  * **Posisional Umum:** Kehilangan kontrol petak pusat atau tempo.

### 3.4 Integrasi Import Online (Chess.com & Lichess)
* Import via API hanya dipicu saat pengguna menekan tombol unduh di modal import (cek `navigator.onLine` terlebih dahulu).
* **Chess.com:** `GET https://api.chess.com/pub/player/{username}/games/archives` $\rightarrow$ ambil bulan terbaru $\rightarrow$ fetch PGN.
* **Lichess:** `GET https://lichess.org/api/games/user/{username}?max=50&pgnInJson=true&opening=true` (`Accept: application/x-ndjson`).
* Gunakan SHA-256 hash dari PGN (`gameHash`) sebelum menyimpan ke IndexedDB agar game yang sama tidak terduplikasi.

---

## 4. Struktur Direktori Proyek yang Direkomendasikan

```text
chess-analyzer-app/
├── AGENTS.md                        # File instruksi utama ini
├── PRD_Chess_Analyzer_Offline.md    # Dokumen spesifikasi produk lengkap
├── Chess_Analyzer_Flowcharts.md     # Diagram alur Mermaid
├── public/
│   ├── stockfish/                   # File binary .wasm & worker JS Stockfish
│   └── data/
│       └── eco_openings.json        # Database pembukaan catur offline (Kode ECO + Nama)
├── src/
│   ├── components/
│   │   ├── board/                   # Wrapper Chessground, EvalBar, Panah SVG
│   │   ├── analysis/                # Kartu Pelatih NLG, Strip Notasi, Grafik Evaluasi
│   │   ├── import/                  # Modal Import (Chess.com, Lichess, PGN/FEN)
│   │   └── retry/                   # Komponen mode latihan ulang kesalahan (Retry Mistakes)
│   ├── engine/
│   │   ├── stockfishWorker.ts       # Dedicated Web Worker + UCI parser
│   │   ├── engineManager.ts         # Deteksi SharedArrayBuffer & kontrol antrean analisis
│   │   ├── moveClassifier.ts        # Rumus Win Probability, Akurasi %, & Label Langkah
│   │   └── tacticalNlg.ts           # Mesin Rule-Based Tactical NLG Bahasa Indonesia
│   ├── services/
│   │   ├── db.ts                    # Skema Dexie.js (IndexedDB)
│   │   ├── chessApi.ts              # Fetcher publik Chess.com & Lichess
│   │   └── ecoMatcher.ts            # Pencocokan pembukaan ECO offline
│   ├── store/
│   │   └── useGameStore.ts          # Global state Zustand
│   └── pages/
│       ├── HomeLibrary.tsx          # Pustaka pertandingan tersimpan
│       └── AnalysisRoom.tsx         # Ruang papan analisis & mode Retry Mistakes
└── capacitor.config.ts              # Konfigurasi build Android & iOS
```

---

## 5. Standar Kualitas Kode & Antarmuka (UI/UX)
1. **Bahasa UI:** Seluruh tombol, label, modal, pesan error, dan penjelasan pelatih **wajib Bahasa Indonesia yang natural** (contoh: *"Temukan langkah terbaik!"*, *"Format PGN tidak valid"*, *"Blunder! Buah di petak e5 tidak terjaga"*).
2. **Mobile-First & Dark Mode:** Desain dioptimalkan untuk layar sentuh smartphone (lebar papan `100vw`, tombol navigasi langkah besar di bagian bawah agar mudah dijangkau ibu jari) dengan tema gelap (*Dark Mode*) sebagai tampilan utama.
3. **Umpan Balik Haptik:** Gunakan `@capacitor/haptics` (dengan *graceful fallback* jika dibuka di browser desktop) saat pengguna menemukan langkah benar atau salah pada mode **Retry Mistakes**.
4. **Tahapan Pengerjaan Bertahap:**
   * **Fase 1:** Inisialisasi proyek Vite + React + TS + Tailwind + Capacitor, skema Dexie.js, dan *importer* PGN/FEN + API Chess.com/Lichess.
   * **Fase 2:** Integrasi `stockfish.wasm` Web Worker (single & multi-thread fallback), `moveClassifier.ts`, dan `tacticalNlg.ts`.
   * **Fase 3:** UI `Chessground` interaktif, *Eval Bar*, *Game Report* (grafik evaluasi + akurasi), dan mode *Retry Mistakes*.
   * **Fase 4:** Konfigurasi PWA Service Worker offline penuh & sinkronisasi Capacitor (`npx cap sync`).