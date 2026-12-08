# E-Book Arsip Bawah Tanah — Platform Baca Responsif

Implementasi lengkap platform web responsif dan CMS berdasarkan [BRD_eBook_Arsip_Bawah_Tanah.md](./BRD_eBook_Arsip_Bawah_Tanah.md).

## Fitur Utama (Sesuai BRD)

- **Beranda (3.1):** Katalog grid responsif (sampul, judul, penulis, kategori, statistik views & readers), urutkan berdasarkan Terbaru, Terpopuler (Dilihat), dan Abjad, filter kategori cepat, pagination, serta banner *Lanjutkan Membaca*.
- **Pencarian Full-Text (3.2):** Pencarian judul, penulis, dan **isi buku (SQLite FTS5)** dengan cuplikan teks bertanda sorot (`<mark>`), serta filter Kategori, Tahun Terbit, dan Bahasa.
- **Koleksi / Kategori (3.3):** Daftar kategori lengkap dengan jumlah buku dan halaman detail per kategori.
- **Halaman Detail & Statistik Buku (3.4):** Menampilkan sampul, metadata lengkap, jumlah dilihat (`views`), jumlah pembaca anonim (`readers`), jumlah unduhan (`downloads`), jumlah dibagikan (`shares`), cuplikan isi, dan arsip terkait.
- **Pembaca Online Responsif (3.5):**
  - Powered by **PDF.js** (dibundel lokal tanpa ketergantungan CDN eksternal).
  - Navigasi **Next / Previous**, lompat halaman, dan pintasan papan ketik (`←`, `→`, `+`, `-`, `F`, `H`).
  - Mode tampilan: **One page view**, **Two page view**, **Thumbnail view**, dan **Teks Serif** (ukuran font dapat diatur).
  - **Read this book aloud** (Web Speech API dengan pengaturan kecepatan baca & fallback ramah pengguna).
  - **Zoom in / Zoom out / Reset**, **Full screen / Exit full screen**.
  - **Kontrol mengambang** yang dapat disembunyikan untuk area baca bebas distraksi.
  - **Penanda halaman terakhir dibaca** tersimpan di perangkat pengguna (`localStorage`) + halaman **Pustaka Saya**.
- **Bagikan & Unduh PDF (3.6):** Salin URL, bagikan ke WhatsApp, X, Facebook, Telegram, dan unduh langsung berkas PDF dengan pencatatan jumlah unduhan.
- **Mode Malam & Terang (3.7):** Default ke Mode Malam pada perangkat yang mendukungnya, tersimpan di perangkat pengguna.
- **Dwibahasa (9.2):** Antarmuka Bahasa Indonesia & Inggris (`ID / EN`).
- **Login Admin & Keamanan (3.8):** Email & password (hash `bcrypt`), rate limiting login, **2FA TOTP (RFC 6238)**, dan alur **pemulihan password**.
- **Upload & CMS Otomatis (3.9):** Upload PDF/EPUB (batas ukuran dapat diatur), ekstraksi teks otomatis ke indeks pencarian, auto-generate sampul tipografis bila sampul kosong, otomatisasi terbit ke katalog/kategori/detail/sitemap, edit/hapus, status publikasi (`publik`, `draft`, `tersembunyi`), kelola kategori, kelola akun admin, dan unduh **Backup JSON**.
- **SEO & Privasi (4):** Meta tag dinamis & JSON-LD per buku (`/buku/:slug`), `/sitemap.xml`, `/robots.txt`, tanpa penyimpanan data pribadi pembaca.

## Cara Menjalankan Secara Lokal

```bash
npm install
npm start
```

Buka browser di `http://localhost:3000`.

### Akun Admin Default (Seed Awal)
- **URL Admin:** `http://localhost:3000/admin`
- **Email:** `admin@arsipbawahtanah.org`
- **Password:** `Arsip2026!`
- *(Anda dapat langsung mengaktifkan 2FA TOTP melalui tab **Keamanan & 2FA** di dalam Dashboard Admin.)*

## Variabel Lingkungan (Opsional)

| Variabel | Default | Keterangan |
|---|---|---|
| `PORT` | `3000` | Port server HTTP |
| `NODE_ENV` | `development` | Set `production` saat live (mengaktifkan cookie `Secure` & menyembunyikan token uji dev) |
| `SESSION_SECRET` | otomatis di `data/.secret` | Kunci rahasia sesi & anonimisasi statistik |
| `MAX_UPLOAD_MB` | `50` | Batas awal ukuran berkas unggahan (juga dapat diubah dari Admin CMS) |
| `SITE_URL` | `http://localhost:3000` | URL domain produksi (HTTPS) |

## Catatan Deployment ke Hostinger

1. Gunakan paket **Hostinger Cloud / VPS / Node.js Web App** (Node.js ≥ 22).
2. Unggah repositori ini dan jalankan `npm install --omit=dev`.
3. Atur Entry Point ke `server.js` dengan variabel lingkungan `NODE_ENV=production` dan `SESSION_SECRET=<string-acak-panjang>`.
4. Aktifkan **SSL (HTTPS)** pada domain melalui panel Hostinger.
5. Jika bermigrasi dari SQLite ke MySQL/MariaDB Hostinger, skema lengkap beserta `FULLTEXT INDEX` telah disiapkan pada [database/schema.mysql.sql](./database/schema.mysql.sql).
..
# Cara Menjalankan & Mengakses

Jalankan perintah berikut di terminal folder proyek:

 powershell
node server.js

Lalu buka:

Website Pembaca: http://localhost:3000
Admin CMS: http://localhost:3000/admin (admin@arsipbawahtanah.org / Arsip2026!)