# Ruang — Catatan Keuangan

Aplikasi web untuk membantu mencatat arus kas, menetapkan tujuan tabungan, memantau posisi saham, dan meninjau keuangan dengan mentor AI. Antarmuka berbahasa Indonesia dan dirancang sebagai aplikasi web responsif yang dapat dipasang di perangkat (PWA).

> Harga saham dan indeks disediakan untuk pemantauan, dapat tertunda atau tidak tersedia, dan bukan saran investasi. Fitur penyimpanan cloud dan Mentor AI memerlukan deployment backend serta konfigurasi layanan pihak ketiga.

## Fitur

- **Ringkasan keuangan:** saldo awal, pemasukan, pengeluaran, dan aktivitas terbaru.
- **Transaksi:** catat, edit, hapus, cari, filter, dan ekspor transaksi ke CSV.
- **Tujuan tabungan:** catat target dan saldo yang dialokasikan. Saldo tujuan adalah catatan, bukan transfer uang.
- **Portofolio saham:** catat posisi manual dan bandingkan harga beli dengan harga pasar jika tersedia.
- **Harga pasar:** endpoint server mengambil harga saham IDX (simbol `.JK`), IHSG, dan LQ45 melalui Yahoo Finance. Harga diperbarui saat membuka tab Saham atau menekan tombol perbarui; bila gagal, aplikasi menggunakan harga manual.
- **Google Sheets:** login Google, penyimpanan dan pemuatan snapshot secara manual, serta pemeriksaan perubahan cloud sebelum menyimpan.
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

- Data finansial demo berada di memori halaman dan tidak disimpan ke `localStorage`.
- Saat memakai Google Sheets, data disimpan pada spreadsheet di Drive pengguna; snapshot disimpan setelah pengguna memilih aksi simpan.
- Saat memakai Mentor AI, ringkasan saldo, tujuan tabungan, dan posisi saham dikirim ke Gemini bersama pertanyaan untuk menghasilkan jawaban. Lihat [`privacy.html`](privacy.html).
- API key Google, Gemini, Supabase, dan kunci enkripsi wajib disimpan sebagai environment variables server; jangan taruh di frontend atau commit ke Git.
- Service worker hanya menyimpan asset publik, bukan respons API atau data keuangan.

## Pengujian

```bash
npm test
```

Tes mencakup enkripsi/token sesi, cookie aman, validasi origin, pembatasan proxy Google, dan parsing simbol/kuotasi.
