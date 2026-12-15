# Product Requirements Document (PRD): Penganalisis Catur Gratis & Offline

| Metadata | Detail |
| :--- | :--- |
| **Nama Produk** | CaturPulse (Working Title) — Free Offline Chess Analyzer |
| **Platform** | Mobile App (Android & iOS via Capacitor 6+) & PWA |
| **Tech Stack Inti** | React 18+ / TypeScript, Tailwind CSS, Vite, `chess.js`, `chessground`, `stockfish.wasm` (Web Worker), `Dexie.js` (IndexedDB), Capacitor Native Plugins |
| **Model Monetisasi & Akses** | 100% Gratis, Tanpa Login (Zero-Friction), Offline-First |
| **Bahasa Antarmuka** | Bahasa Indonesia penuh (dengan notasi Aljabar standar internasional: K, Q, R, B, N) |
| **Target Utama Dokumen** | Blueprint siap-eksekusi untuk Engineering / AI Coding Assistant |

---

## 1. Ringkasan Eksekutif & Visi Produk

### 1.1 Masalah yang Diselesaikan
Platform catur populer saat ini membatasi fitur *Game Review* mendalam, klasifikasi langkah (*Brilliant/Blunder*), penjelasan langkah, serta latihan ulang kesalahan di balik paywall berlangganan. Selain itu, analisis berbasis cloud membutuhkan koneksi internet stabil.

### 1.2 Solusi Produk
Aplikasi mobile lintas platform (Android & iOS) berbasis **Capacitor + PWA** yang menjalankan **Stockfish WASM** secara lokal di perangkat pengguna melalui *Web Worker*. Pengguna dapat mengimpor pertandingan dari Chess.com, Lichess, atau file/teks PGN & FEN tanpa perlu membuat akun, mendapatkan analisis mendalam berstandar grandmaster, membaca penjelasan kesalahan dalam **Bahasa Indonesia** melalui mesin **Rule-Based Tactical NLG**, serta berlatih langsung memperbaiki kesalahan mereka sendiri.

---

## 2. Target Pengguna (User Personas)

1. **Pemain Pemula – Menengah (Rating 400 – 1500):** Ingin tahu *mengapa* suatu langkah disebut blunder dalam bahasa Indonesia yang mudah dimengerti tanpa istilah mesin yang rumit.
2. **Pemain Klub / Turnamen Lokal (Rating 1500 – 2100):** Membutuhkan analisis offline cepat saat bertanding di lokasi minim sinyal dengan kontrol penuh atas *Depth* dan *CPU Threads*.
3. **Pelajar Catur Mandiri:** Ingin mengulang kembali posisi-posisi kritis dari permainannya sendiri (*Retry Mistakes*) untuk membangun memori pola taktik.

---

## 3. Arsitektur Teknis & Batasan Sistem (Crucial Constraints)

### 3.1 Stack Teknologi yang Direkomendasikan
* **UI & State Management:** React + TypeScript + Tailwind CSS + Zustand.
* **Logika Papan & Validasi:** `chess.js` (parsing PGN/FEN, validasi langkah legal, deteksi skak/mat/remis) + `@lichess-org/chessground` (papan interaktif 60fps dengan dukungan *custom SVG arrows* dan *highlights*).
* **Chess Engine:** `stockfish.wasm` (varian *Lite Single-Threaded* sebagai fallback universal & *Multi-Threaded* jika `SharedArrayBuffer` / COOP-COEP aktif di WebView). Dijalankan di dalam **Dedicated Web Worker** agar UI tidak *freeze*.
* **Database Lokal:** `IndexedDB` dibungkus dengan **Dexie.js** untuk penyimpanan permanen tanpa batas kuota game (mengikuti kapasitas penyimpanan HP).
* **Mobile Wrapper:** **Capacitor** (`@capacitor/filesystem` untuk export/import file `.pgn`, `@capacitor/haptics` untuk getaran umpan balik saat langkah benar/blunder, `@capacitor/status-bar`).

### 3.2 Penanganan Multi-Threading di Capacitor WebView
* Pada Android WebView / iOS WKWebView, penggunaan *Multi-Thread WASM* (`Threads > 1`) memerlukan header `Cross-Origin-Opener-Policy: same-origin` dan `Cross-Origin-Embedder-Policy: require-corp` atau konfigurasi server lokal Capacitor.
* **Aturan Fallback Wajib:** Aplikasi harus mendeteksi `typeof SharedArrayBuffer !== 'undefined'` saat startup. Jika `false`, slider *Threads CPU* otomatis terkunci di `1` dengan label informasi: *"Mode 1 Thread (Kompatibilitas Perangkat)"*.

---

## 4. Fitur Inti & Spesifikasi Fungsional (MVP)

### F1. Import Pertandingan & Manajemen Posisi (Zero-Friction)
Pengguna langsung masuk ke layar beranda tanpa layar login.
1. **Import Otomatis Chess.com & Lichess (Membutuhkan Internet saat fetch):**
   * Pengguna memasukkan *username* dan memilih platform (`Chess.com` atau `Lichess`).
   * **Chess.com Public API:** Fetch `https://api.chess.com/pub/player/{username}/games/archives`, ambil arsip bulan terbaru, lalu fetch daftar pertandingan.
   * **Lichess Public API:** Fetch `https://lichess.org/api/games/user/{username}?max=50&pgnInJson=true&opening=true` dengan header `Accept: application/x-ndjson`.
   * Pengguna dapat mencentang satu atau banyak pertandingan sekaligus untuk diunduh dan disimpan ke IndexedDB agar bisa dianalisis offline kapan saja.
2. **Paste / Upload PGN & FEN:**
   * Textarea untuk menempel teks PGN (satu atau multi-game) atau string FEN tunggal.
   * Tombol unggah file `.pgn` dari penyimpanan perangkat.
   * Validasi sintaks langsung menggunakan `chess.js` dengan pesan error Bahasa Indonesia yang jelas jika PGN/FEN rusak.

### F2. Konfigurasi Engine Stockfish Lokal
Tersedia di panel pengaturan analisis sebelum atau saat menganalisis:
* **Slider Kedalaman (Depth):** Rentang `10` hingga `22` (Default: `14`).
* **Slider Threads CPU:** Rentang `1` hingga `navigator.hardwareConcurrency` (Default: `2` jika multi-thread didukung, atau `1` jika single-thread).
* **Multi-PV:** Dikonfigurasi internal ke `MultiPV = 3` agar engine mengevaluasi 3 langkah terbaik sekaligus (dibutuhkan untuk mendeteksi langkah *Brilliant* dan *Great Move*).

### F3. Mesin Klasifikasi Langkah & Kalkulasi Akurasi (%)
Setiap setengah langkah (*ply*) dievaluasi berdasarkan perubahan **Win Probability ($WP$)** yang diturunkan dari skor Centipawn ($cp$) atau Mate-in-$N$:

$$WP(cp) = 50 + 50 \times \left( \frac{2}{1 + e^{-0.00368208 \times cp}} - 1 \right)$$

Selisih kehilangan peluang menang ($\Delta WP = WP_{\text{sebelum}} - WP_{\text{sesudah}}$ dari sudut pandang pemain yang melangkah) menentukan label langkah:

| Klasifikasi (Label UI) | Kode Warna & Ikon | Kriteria Matematis & Taktis |
| :--- | :--- | :--- |
| **Buku (Book)** | Cokelat (`#A88865`) / Buku | Langkah cocok dengan database pembukaan ECO lokal. |
| **Brilian (Brilliant)** | Cyan (`#1BADA6`) / `!!` | Langkah terbaik ($\Delta WP \le 2\%$), melibatkan pengorbanan materi bersih, dan selisih evaluasi dengan langkah terbaik kedua cukup signifikan ($\ge 10\%$ WP). |
| **Hebat (Great Move)** | Biru (`#5C8BB0`) / `!` | Satu-satunya langkah yang mempertahankan keunggulan atau menyelamatkan posisi kritis ($\Delta WP_{\text{opsi ke-2}} \ge 15\%$). |
| **Terbaik (Best)** | Hijau (`#96BC4B`) / `★` | Langkah pilihan utama engine ($\Delta WP \le 2\%$). |
| **Bagus (Excellent)** | Hijau Muda (`#96BC4B`) / `✓` | Langkah solid dengan penurunan peluang sangat kecil ($2\% < \Delta WP \le 5\%$). |
| **Kurang Akurat (Inaccuracy)** | Kuning (`#F7C631`) / `?!` | Melewatkan peluang lebih baik ($5\% < \Delta WP \le 10\%$). |
| **Kesalahan (Mistake)** | Oranye (`#E6912C`) / `?` | Merusak posisi atau kehilangan materi ringan ($10\% < \Delta WP \le 20\%$). |
| **Blunder** | Merah (`#CA3431`) / `??` | Kesalahan fatal ($\Delta WP > 20\%$) atau membiarkan lawan memaksa skakmat. |

* **Skor Akurasi (%) per Pemain:** Dihitung dari rata-rata harmonik/terbobot akurasi tiap langkah menggunakan rumus standar CAPS-like:
  $$\text{Accuracy}_{\text{move}} = 103.1668 \times e^{-0.04354 \times \Delta WP} - 3.1669$$
  (Dibatasi pada rentang $0\%$ hingga $100\%$).

### F4. Deteksi Pembukaan (ECO / Opening Explorer Offline)
* Menyertakan file JSON statis terkompresi (`eco_openings.json`, ~3.500 variasi pembukaan) yang dipetakan berdasarkan *Zobrist Hash* atau urutan langkah awal (hingga langkah ke-15).
* Menampilkan **Kode ECO** (mis. `B90`) dan **Nama Pembukaan** (mis. `Pertahanan Sisilia: Variasi Najdorf`) secara real-time di header papan analisis.

### F5. Rule-Based Tactical NLG ("Pelatih Taktik Offline")
Mesin penerjemah deterministik (100% offline, tanpa LLM/API berbayar) yang membandingkan **langkah yang dimainkan user** dengan **Variasi Utama Stockfish (PV1)** menggunakan papan virtual `chess.js`:

1. **Deteksi Pola Taktis dari PV1:**
   * **Hanging Piece (Buah Gratis):** Langkah pertama atau kedua pada PV1 menangkap perwira lawan yang tidak dijaga (`attackers > defenders`).
   * **Fork (Garpuan):** Perwira yang bergerak pada PV1 secara simultan menyerang $\ge 2$ perwira lawan bernilai lebih tinggi atau Raja + Perwira.
   * **Pin / Skewer (Paku / Tusukan):** Serangan jarak jauh (Menteri/Benteng/Gajah) pada PV1 yang mengunci perwira di depan Raja/Menteri.
   * **Missed Checkmate / Allowed Mate:** Skor evaluasi berubah menjadi `#N` atau melewatkan `#N` milik sendiri.
   * **King Safety / Back Rank:** Raja terbuka atau ancaman mat baris belakang.
2. **Template Bahasa Indonesia Natural:**
   * *Contoh Blunder (Hanging Piece):* `"Blunder! Langkah {langkah_user} membiarkan {nama_buah} di petak {petak} tanpa penjagaan. Seharusnya mainkan {langkah_terbaik} untuk mengamankan posisi."`
   * *Contoh Missed Fork:* `"Kesalahan! Kamu melewatkan taktik garpuan dengan {langkah_terbaik} yang menyerang {target_1} dan {target_2} sekaligus."`
   * *Contoh Best Move:* `"Langkah terbaik! {langkah_user} mempertahankan tekanan dan menjaga keunggulan posisional."`

### F6. Mode Latihan Ulang Kesalahan ("Retry Mistakes")
* Fitur interaktif untuk mengubah kesalahan pengguna menjadi puzzle pribadi.
* **Alur:**
  1. Aplikasi memfilter semua langkah milik pemain utama yang berlabel **Inaccuracy**, **Mistake**, atau **Blunder**.
  2. Papan melompat ke posisi **sebelum** kesalahan terjadi.
  3. Kotak dialog pelatih muncul: *"Giliran {Putih/Hitam}. Kamu melakukan {label_kesalahan} di sini. Temukan langkah yang lebih baik!"*
  4. Pengguna menggeser buah di papan:
     * **Jika sesuai PV1 (atau $\Delta WP \le 3\%$):** Muncul efek konfeti/hijau + getaran ringan (`Haptics.impact`), lalu lanjut ke kesalahan berikutnya.
     * **Jika masih keliru:** Buah kembali ke posisi semula dengan petunjuk bertahap (Hint 1: sorot buah yang harus digerakkan; Hint 2: tampilkan panah langkah terbaik).

---

## 5. Struktur Database Lokal (IndexedDB via Dexie.js)

```typescript
interface StoredGame {
  id?: number;               // Auto-increment primary key
  gameHash: string;          // SHA-256 dari PGN untuk mencegah duplikat import
  source: 'chesscom' | 'lichess' | 'pgn' | 'fen';
  whiteName: string;
  whiteElo?: number;
  blackName: string;
  blackElo?: number;
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  datePlayed: string;        // ISO string
  ecoCode?: string;          // e.g., "C65"
  openingName?: string;      // e.g., "Ruy Lopez: Berlin Defense"
  pgn: string;
  initialFen: string;
  isAnalyzed: boolean;
  analysisDepth?: number;
  whiteAccuracy?: number;
  blackAccuracy?: number;
  movesAnalysis?: MoveAnalysisItem[]; // JSON array per ply
  createdAt: number;
}

interface MoveAnalysisItem {
  ply: number;
  san: string;               // e.g., "Nf3"
  uci: string;               // e.g., "g1f3"
  fenBefore: string;
  fenAfter: string;
  evalCp?: number;           // Evaluasi dari sudut pandang Putih
  mateIn?: number;           // Positif = Putih mat, Negatif = Hitam mat
  winProbability: number;    // 0 - 100
  bestMoveUci: string;
  bestMoveSan: string;
  pvLines: string[][];       // Multi-PV (top 3 lines)
  classification: 'book' | 'brilliant' | 'great' | 'best' | 'excellent' | 'inaccuracy' | 'mistake' | 'blunder';
  tacticalTag?: string;      // e.g., "fork", "hanging_piece", "mate_threat"
  coachExplanationId: string;// Kalimat penjelasan Bahasa Indonesia
}
```

---

## 6. Spesifikasi Antarmuka Pengguna (UI/UX Mobile)

Desain responsif *mobile-first* (mendukung mode gelap *Dark Mode* sebagai default untuk kenyamanan mata saat menganalisis papan catur):

1. **Layar 1: Beranda & Pustaka Pertandingan (Library)**
   * Tombol Aksi Utama (FAB / Card): **+ Import Pertandingan** (Modal dengan Tab: *Chess.com*, *Lichess*, *Paste PGN/FEN*).
   * Daftar riwayat pertandingan tersimpan dengan badge status: *Sudah Dianalisis (Akurasi Putih vs Hitam)* atau *Belum Dianalisis*, filter berdasarkan sumber, dan tombol hapus.
2. **Layar 2: Ruang Analisis Papan (Analysis Board)**
   * **Bagian Atas:** Info lawan, nama pembukaan (ECO), serta tombol cepat **Pengaturan Engine (Depth & Threads)**.
   * **Bagian Tengah:**
     * *Eval Bar* vertikal tipis di sisi kiri papan (animasi mulus).
     * Papan catur interaktif ukuran penuh lebar layar (`100vw`) dengan panah hijau untuk *Best Move* dan panah merah/oranye untuk langkah aktual jika terjadi kesalahan.
   * **Bagian Bawah (Panel Pelatih & Notasi):**
     * Kartu penjelasan **Pelatih Taktik** (ikon klasifikasi + kalimat Bahasa Indonesia).
     * Strip notasi langkah horizontal (*scrollable*) dengan warna label di setiap langkah.
     * Bilah kontrol navigasi bawah: `|<` (Awal), `<` (Mundur), `Play/Pause`, `>` (Maju), `>|` (Akhir), tombol **Balik Papan (Flip)**, dan tombol menonjol **Latih Kesalahan (Retry Mistakes)**.
3. **Layar 3: Ringkasan Pertandingan (Game Report Modal/Tab)**
   * Grafik evaluasi area (*Evaluation Graph*) sepanjang permainan yang bisa diketuk untuk melompat ke langkah tersebut.
   * Perbandingan persentase akurasi Putih vs Hitam.
   * Tabel rincian jumlah *Brilian, Hebat, Terbaik, Kurang Akurat, Kesalahan, dan Blunder* untuk kedua pemain.

---

## 7. Non-Functional Requirements & Edge Cases

* **Performa & Manajemen Memori:** Web Worker Stockfish wajib dihentikan (`worker.terminate()`) atau diberi perintah `stop` saat pengguna keluar dari layar analisis agar baterai HP tidak terkuras.
* **Isolasi Proses Analisis:** Jika pengguna menekan tombol navigasi papan saat proses *batch analysis* seluruh game masih berjalan, UI tetap responsif dengan menampilkan progres bar (`Menganalisis langkah 14/68...`).
* **Penanganan Game Sangat Panjang (> 150 Langkah):** Tampilkan peringatan ringan jika pengguna memilih `Depth >= 20` pada game di atas 120 langkah karena durasi analisis di CPU mobile bisa memakan waktu lebih dari 1 menit.
* **Kesiapan Offline Total:** Seluruh aset statis (JS, CSS, file `.wasm` Stockfish, `eco_openings.json`, dan suara efek langkah catur) wajib di-cache oleh Service Worker / bundel aset Capacitor agar aplikasi tetap terbuka 100% dalam mode pesawat (*Airplane Mode*).