# Ruang — Catatan Keuangan

Aplikasi web untuk membantu mencatat arus kas, menetapkan tujuan tabungan, memantau posisi saham, dan meninjau keuangan dengan mentor AI. Antarmuka berbahasa Indonesia dan dirancang sebagai aplikasi web responsif yang dapat dipasang di perangkat (PWA).

> Harga saham dan indeks disediakan untuk pemantauan, dapat tertunda atau tidak tersedia, dan bukan saran investasi. Fitur penyimpanan cloud dan Mentor AI memerlukan deployment backend serta konfigurasi layanan pihak ketiga.

## Fitur

- **Ringkasan keuangan:** saldo awal, pemasukan, pengeluaran, dan aktivitas terbaru.
- **Transaksi:** catat, edit, hapus, cari, filter, dan ekspor transaksi ke CSV.
- **Tujuan tabungan:** catat, edit, dan hapus target beserta saldo yang dialokasikan. Saldo tujuan adalah catatan, bukan transfer uang.
- **Portofolio saham:** catat, edit, dan hapus posisi manual serta bandingkan harga beli dengan harga pasar jika tersedia.
- **Laporan bulanan dan anggaran:** pilih bulan untuk melihat pemasukan, pengeluaran, arus kas bersih, rincian per kategori, serta progres anggaran per kategori (sisa atau lebih). Anggaran dapat ditambah, diedit, dan dihapus.
- **Peringatan perubahan:** bar simpan muncul saat data terhubung berubah dan belum disimpan; halaman juga memperingatkan sebelum ditutup bila ada perubahan yang belum disimpan.
- **Amplop gaji:** buat daftar pengeluaran wajib (nominal tetap) dan investasi tetap sekali saja. Tombol “Bagikan gaji” mencatat gaji sekaligus membaginya berurutan: wajib → investasi → sisa ke Bulanan. Sisa Bulanan bergulir, bisa dipindahkan ke investasi kapan saja, dan pengeluaran dicatat per amplop. Laporan menampilkan persentase boros bulanan (pengeluaran Bulanan dibanding sisa sebelumnya + jatah bulan ini) beserta porsi tiap pos dari gaji. Tiap pos wajib menampilkan status bulan itu (Lunas/Sebagian/Belum dibayar) dan tombol “Catat bayar” terisi otomatis; ada pengingat bila gaji bulan berjalan belum dibagikan.
- **Transaksi berulang:** aturan bulanan (nama, kategori, nominal, tanggal, amplop) yang otomatis membuat transaksi tiap bulan sejak bulan mulai. Aturan bisa diedit, dihapus, atau dijeda; transaksi hasil generate adalah transaksi biasa.
- **Tren & tutup bulan:** tab Laporan menampilkan grafik tren 6 bulan (pemasukan vs pengeluaran + % boros per bulan) dan ringkasan tutup bulan: % boros final, jatah Bulanan, sisa yang bergulir, serta pintasan pindah ke investasi.
- **Pengingat & kepolosan:** pos wajib punya tanggal jatuh tempo dan muncul sebagai pengingat di Beranda bila belum lunas ≤7 hari lagi/lewat; ambang % boros bisa diatur; riwayat chat mentor bisa dibersihkan; laporan bulan bisa diunduh CSV; hapus bisa diurungkan sesaat.
- **Saham lanjutan:** jual sebagian/penuh posisi dengan laba terealisasi tercatat, catat dividen, total keduanya tampil di tab Saham dan ikut dibaca Mentor AI.
- **Tempel bukti bayar:** tempel teks bukti pembayaran (mis. dari mbanking/e-wallet) di form transaksi — nominal, merchant, tanggal, dan perkiraan kategori terisi otomatis untuk diperiksa sebelum disimpan. Teks tidak dikirim ke server.
- **Harga pasar:** endpoint server mengambil harga saham IDX (simbol `.JK`), IHSG, dan LQ45 melalui Yahoo Finance. Harga diperbarui saat membuka tab Saham atau menekan tombol perbarui; bila gagal, aplikasi menggunakan harga manual. Harga live hanya tersedia untuk pengguna yang sudah login Google dan dibatasi per pengguna; tanpa login, harga manual tetap dipakai.
- **Cadangan data:** unduh cadangan JSON berisi seluruh data (transaksi, tujuan tabungan, saham, anggaran, saldo awal) dan pulihkan dari file cadangan. File dibuat dan dibaca di perangkat, tidak dikirim ke server.
- **Google Sheets:** login Google, penyimpanan dan pemuatan snapshot secara manual, serta pemeriksaan perubahan cloud sebelum menyimpan. Snapshot JSON dipecah menjadi potongan ≤40.000 karakter per sel di kolom A tab `RuangData` (batas total 1.000.000 karakter); data lama yang tersimpan dalam satu sel tetap terbaca.
- **Mentor AI:** chat Gemini yang dapat menggunakan ringkasan saldo, tujuan, dan posisi saham untuk menjawab pertanyaan keuangan.
- **PWA dan tema:** dapat dipasang dari browser dan mendukung tema terang/gelap mengikuti perangkat.

## Menjalankan secara lokal

Perlu Node.js 22 atau kompatibel.

```bash
npm test
```

Frontend berupa file statis. Untuk menguji endpoint backend secara lokal, gunakan runtime/deployment yang mendukung fungsi serverless Vercel dan isi environment variables yang diperlukan. Membuka `index.html` langsung tidak menyediakan endpoint `/api`.

## Deployment

Proyek disiapkan sebagai aplikasi statis dengan fungsi Node.js serverless di Vercel. Pastikan struktur root repo memuat file frontend dan folder `api/`:

```text
.
├── index.html
├── app.js
├── google-sync.js
├── styles.css
├── theme.js
├── pwa.js
├── sw.js
├── manifest.webmanifest
├── api/
│   ├── [...route].js
│   ├── auth/
│   │   └── [action].js
│   └── health.js
├── package.json
└── tests/
    └── session.test.js
```

Tambahkan environment variables berikut di pengaturan project Vercel. Jangan commit nilai rahasia ke repository.

| Variable | Keterangan |
| --- | --- |
| `APP_ORIGIN` | Origin deployment, misalnya `https://www.ruangkeuangan.my.id` (tanpa path). |
| `GOOGLE_CLIENT_ID` | OAuth Client ID aplikasi web Google. |
| `GOOGLE_CLIENT_SECRET` | OAuth Client Secret; hanya di backend. |
| `GOOGLE_REDIRECT_URI` | URL callback OAuth, yaitu `${APP_ORIGIN}/api/auth/callback`. |
| `SUPABASE_URL` | URL project Supabase yang menyimpan sesi dan koneksi Google. |
| `SUPABASE_SERVER_KEY` | Kunci server Supabase, hanya di backend. |
| `TOKEN_ENCRYPTION_KEY` | Kunci enkripsi 32 byte sebagai 64 karakter hex. Buat kunci acak yang kuat dan simpan aman. |
| `SESSION_DAYS` | Opsional; umur sesi dalam hari (default 30, maksimum 90). |
| `GEMINI_API_KEY` | Opsional untuk Mentor AI; kunci Google Gemini API, hanya di backend. |
| `GEMINI_MODEL` | Opsional untuk mengganti model Gemini; default `gemini-3.5-flash-lite`. |

Setelah environment variables diatur atau diperbarui, deploy ulang project. Konfigurasi OAuth Google harus memakai callback URI yang sama persis dengan `GOOGLE_REDIRECT_URI`. Untuk detail konfigurasi Google dan skema sesi, lihat [`GOOGLE-SETUP.md`](GOOGLE-SETUP.md) dan [`DEPLOY-SESSION.md`](DEPLOY-SESSION.md).

## API

Semua handler bisnis berada di `api/[...route].js`.

| Method | Endpoint | Fungsi |
| --- | --- | --- |
| `GET` | `/api/auth/login` | Mulai alur login Google. |
| `GET` | `/api/auth/callback` | Menangani callback OAuth. |
| `GET` | `/api/auth/session` | Memeriksa sesi aktif. |
| `POST` | `/api/auth/logout` | Mengakhiri sesi perangkat saat ini. |
| `POST` | `/api/google` | Proxy terbatas ke Google Drive dan Sheets untuk pengguna login. |
| `GET` | `/api/quotes?tickers=BBCA,TLKM,^JKSE,^JKLQ45` | Mengambil harga saham dan indeks; maksimal 20 simbol. |
| `POST` | `/api/mentor` | Mengirim pertanyaan dan konteks ke Gemini untuk pengguna login. |
| `GET` | `/api/health` | Diagnostik konfigurasi; tidak mengembalikan nilai secret. |

Endpoint quotes mengambil data dari Yahoo Finance dan melakukan cache singkat. Endpoint Mentor AI membatasi pemakaian per sesi pengguna. Endpoint Google dan Mentor memerlukan sesi autentikasi yang valid.

## Privasi dan keamanan

Ruang dirancang agar data keuangan tetap berada di bawah kendali pengguna. Ringkasan berikut menjelaskan alur data pada versi aplikasi ini; lihat [`Kebijakan Privasi`](privacy.html) untuk penjelasan lebih lengkap.

- **Mode demo:** data contoh dan perubahan selama sesi berada di memori halaman. Data tersebut tidak disimpan ke `localStorage` dan akan hilang saat halaman dimuat ulang atau ditutup.
- **Google Sheets:** hanya setelah pengguna memilih login Google dan menghubungkan aplikasi, data yang dipilih untuk disimpan dikirim ke spreadsheet Ruang di Google Drive milik pengguna. Pengguna memulai penyimpanan/pemulihan secara manual. Ruang meminta scope `drive.file`, yang membatasi akses ke file yang dibuat atau dibuka melalui aplikasi; bukan akses umum ke semua file Drive.
- **Yang disimpan server:** untuk fitur sinkronisasi, server menyimpan data sesi dan refresh token Google terenkripsi agar koneksi dapat dikelola. Data keuangan disimpan di spreadsheet pengguna, bukan sebagai database transaksi di server Ruang.
- **Mentor AI:** bila fitur ini diaktifkan dan digunakan, ringkasan keuangan relevan bersama pertanyaan dikirim ke Google Gemini untuk membuat jawaban. Jangan masukkan informasi yang tidak ingin dibagikan ke layanan AI pihak ketiga.
- **Kunci dan konfigurasi:** nilai rahasia seperti OAuth client secret, kunci Supabase, Gemini API key, dan kunci enkripsi hanya boleh berada di environment variables server. Jangan commit file `.env`, token, kredensial, atau data pengguna ke repository.
- **Cache:** service worker menyimpan aset publik aplikasi, bukan respons API atau data keuangan.
- **Kendali pengguna:** pengguna dapat mencabut akses Google dari pengaturan akun Google, menghapus spreadsheet dari Drive, dan memutus sesi dari aplikasi.

**Catatan untuk pengguna umum:** gunakan perangkat pribadi yang terkunci, jangan bagikan file Google Sheets kepada orang lain bila isinya sensitif, dan putuskan sesi pada perangkat bersama. README ini menjelaskan rancangan dan alur fitur, bukan jaminan keamanan mutlak; hindari memasukkan informasi sangat sensitif.

## Pengujian

```bash
npm test
```

Tes mencakup enkripsi/token sesi, cookie aman, validasi origin, pembatasan proxy Google, dan parsing simbol/kuotasi.
