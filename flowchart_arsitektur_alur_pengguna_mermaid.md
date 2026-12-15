# Flowchart Arsitektur Sistem & Alur Pengguna

Dokumen ini berisi diagram alur (*flowchart*) untuk memandu implementasi logika aplikasi penganalisis catur offline berbasis Capacitor + Stockfish WASM.

## 1. Alur Pengguna Utama & Manajemen Data (End-to-End User Flow)

```
flowchart TD
    Start([Buka Aplikasi Mobile]) --> CheckDB[(Cek IndexedDB Lokal)]
    CheckDB --> Home[Layar Beranda: Daftar Game Tersimpan]

    Home --> Action{Pilih Aksi}
    Action -->|Klik Game Tersimpan| CheckAnalyzed{Sudah Dianalisis?}
    Action -->|Klik + Import Game| ImportModal[Modal Import Pertandingan]

    %% Jalur Import
    ImportModal --> ImportType{Metode Input}
    ImportType -->|Username Chess.com / Lichess| CheckNet{Cek Koneksi Internet}
    CheckNet -->|Offline| NetErr[Tampilkan Toast: Butuh Internet untuk Import API]
    NetErr --> ImportModal
    CheckNet -->|Online| FetchAPI[Fetch Daftar Game Terbaru via Public API]
    FetchAPI --> SelectGames[Pilih 1 atau Banyak Game]
    SelectGames --> ParsePGN[Validasi & Parse PGN via chess.js]

    ImportType -->|Paste / Upload PGN & FEN| ParsePGN
    ParsePGN -->|Format Tidak Valid| ParseErr[Tampilkan Pesan Error Bahasa Indonesia]
    ParseErr --> ImportModal
    ParsePGN -->|Valid| MatchECO[Cocokkan Pembukaan ECO Offline]
    MatchECO --> SaveDB[(Simpan ke IndexedDB)]
    SaveDB --> Home

    %% Jalur Analisis
    CheckAnalyzed -->|Ya| BoardView[Layar Papan Analisis & Ringkasan]
    CheckAnalyzed -->|Belum| ConfigModal[Atur Depth 10-22 & CPU Threads]
    ConfigModal --> RunAnalysis[Jalankan Batch Analisis Stockfish WASM]
    RunAnalysis --> BoardView

    %% Fitur di Papan Analisis
    BoardView --> BoardAction{Interaksi Pengguna}
    BoardAction -->|Geser / Navigasi Langkah| UpdateUI[Update Eval Bar, Panah Best Move & Penjelasan NLG]
    BoardAction -->|Klik Ringkasan| ReportView[Grafik Evaluasi, Akurasi % & Statistik Langkah]
    BoardAction -->|Klik Latih Kesalahan| RetryMode[Mode Retry Mistakes]

    %% Jalur Retry Mistakes
    RetryMode --> FilterBlunder[Filter Langkah Inaccuracy / Mistake / Blunder]
    FilterBlunder --> JumpPos[Lompat ke Posisi Sebelum Kesalahan]
    JumpPos --> UserTry[User Menggeser Buah di Papan]
    UserTry --> EvalTry{Langkah Sesuai PV1 / Akurat?}
    EvalTry -->|Salah| ShowHint[Kembalikan Buah + Tampilkan Petunjuk Bertahap]
    ShowHint --> UserTry
    EvalTry -->|Benar| NextMistake{Masih Ada Kesalahan Lain?}
    NextMistake -->|Ya| JumpPos
    NextMistake -->|Tidak| FinishRetry([Selesai Latihan & Kembali ke Analisis])

```

## 2. Arsitektur Mesin Analisis Offline (Stockfish Worker + Tactical NLG)

Diagram ini menjelaskan bagaimana *Main Thread* (React UI) berkomunikasi dengan *Web Worker* (Stockfish WASM) tanpa membuat antarmuka mobile macet (*lag*):

```
flowchart LR
    subgraph MainThread [Main UI Thread - React & Capacitor]
        UI[Papan Chessground & Kontrol]
        ChessJS[chess.js Validator & ECO Matcher]
        Classifier[Move Classifier & Win% Calculator]
        NLG[Rule-Based Tactical NLG Bahasa Indonesia]
        Dexie[(IndexedDB / Dexie.js)]
    end

    subgraph WorkerThread [Dedicated Web Worker]
        SF[Stockfish WASM Engine]
    end

    UI -->|1. Mulai Analisis PGN + Config Depth/Threads| ChessJS
    ChessJS -->|2. Ekstrak Daftar FEN per Ply| MainThread
    MainThread -->|3. Kirim Perintah UCI: position fen & go depth X MultiPV 3| SF
    SF -->|4. Stream Info: score cp/mate & pv 1..3| Classifier
    Classifier -->|5. Hitung Delta Win% & Label Langkah| NLG
    NLG -->|6. Deteksi Pola Fork/Pin/Hanging/Mate & Bangun Kalimat| Dexie
    Dexie -->|7. Update State & Render Evaluasi Real-time| UI

```

## 3. Logika Klasifikasi Langkah & Rule-Based Tactical NLG

```
flowchart TD
    InputMove[Data Ply: FEN Sebelum, Langkah User, Evaluasi PV1-PV3] --> IsBook{Ada di Database ECO?}
    IsBook -->|Ya| LabelBook[Label: Buku / Book]
    IsBook -->|Tidak| CalcWP[Hitung Win Probability Sebelum & Sesudah]

    CalcWP --> DeltaWP[Hitung Delta WP = WP_sebelum - WP_sesudah]
    DeltaWP --> CheckDelta{Evaluasi Delta WP}

    CheckDelta -->|Delta WP <= 2%| CheckSac{Ada Pengorbanan Materi & Selisih PV2 >= 10%?}
    CheckSac -->|Ya| LabelBrilliant[Label: Brilian !!]
    CheckSac -->|Tidak| CheckOnly{Selisih PV2 >= 15%?}
    CheckOnly -->|Ya| LabelGreat[Label: Hebat !]
    CheckOnly -->|Tidak| LabelBest[Label: Terbaik]

    CheckDelta -->|2% < Delta WP <= 5%| LabelExcellent[Label: Bagus]
    CheckDelta -->|5% < Delta WP <= 10%| LabelInaccuracy[Label: Kurang Akurat ?!]
    CheckDelta -->|10% < Delta WP <= 20%| LabelMistake[Label: Kesalahan ?]
    CheckDelta -->|Delta WP > 20%| LabelBlunder[Label: Blunder ??]

    %% Jalur Pembuatan Penjelasan Bahasa Indonesia
    LabelInaccuracy & LabelMistake & LabelBlunder --> AnalyzePV1[Simulasikan PV1 pada chess.js Virtual]
    AnalyzePV1 --> DetectPattern{Deteksi Pola Taktik Utama}
    DetectPattern -->|Skor #N| TplMate[Template: Ancaman Skakmat / Melewatkan Mat]
    DetectPattern -->|Perwira Tanpa Penjaga| TplHanging[Template: Buah Gratis / Hanging Piece]
    DetectPattern -->|Serang >= 2 Target| TplFork[Template: Taktik Garpuan / Fork]
    DetectPattern -->|Serangan Garis Terkunci| TplPin[Template: Taktik Paku / Pin]
    DetectPattern -->|Posisional Umum| TplPos[Template: Kehilangan Kontrol Petak / Tempo]

    LabelBook & LabelBrilliant & LabelGreat & LabelBest & LabelExcellent --> TplGood[Template: Penjelasan Positif Langkah]

    TplMate & TplHanging & TplFork & TplPin & TplPos & TplGood --> OutputCard([Tampilkan Kartu Pelatih Bahasa Indonesia])

```