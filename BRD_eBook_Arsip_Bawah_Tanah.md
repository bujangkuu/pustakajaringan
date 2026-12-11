# Business Requirements Document (BRD)
## Pustaka Jaringan – Platform Arsip Digital E-Book 3D Flipbook, Film & CMS RBAC

| Atribut | Keterangan |
|---|---|
| Nomor Dokumen | BRD-PUSJAR-2026-001 |
| Versi | 2.5 (Pre-Deployment Security Hardening, Performance & Split-Screen Login) |
| Tanggal | 8 Desember 2026 |
| Vendor | Inside Job – Creative & Technology Studio |
| Klien | Kolektif arsip (perpustakaan jalanan, taman baca, kolektif, dan kombatan) |
| Platform | Web responsif (mobile, tablet, desktop), Node.js (Express), Vanilla JS ES Modules, hosting Hostinger |
| Metodologi | Agile Scrum |

---

## 1. Ikhtisar Proyek

Platform web terbuka untuk mengarsipkan, menyimpan, membaca secara online (dalam tampilan **Interactive 3D Flipbook**), serta menonton **arsip film dokumenter/independen (YouTube Embed)** yang dikumpulkan oleh perpustakaan jalanan, taman baca, kolektif, dan kombatan.

Pengunjung publik dapat membaca seluruh buku, menonton seluruh film, menelusuri katalog per kolektif, dan mencari isi dokumen secara bebas **tanpa perlu login atau registrasi**, sementara pengelola mengunggah dan mengatur seluruh konten serta tampilan situs melalui CMS berbasis peran (**RBAC: `master` & `child`**).

**Prinsip utama:**
- Akses terbuka 100% tanpa akun wajib untuk pengunjung publik.
- Arsip tetap dapat diakses meski tidak tersedia di toko buku atau platform komersial.
- Kemandirian produksi: seluruh teks utama, logo, warna aksen, header, footer, urutan kategori, dan SEO dapat diubah langsung oleh Master Admin dari CMS tanpa menyentuh kode saat sudah live di Hostinger.
- Perlindungan kontributor, isolasi kepemilikan akun `child`, dan privasi pembaca (lihat bagian 4 & 9).

---

## 2. Tujuan Bisnis

1. Menyediakan satu pusat arsip digital untuk literatur bawah tanah (PDF/EPUB) dan arsip film audio-visual yang tersebar.
2. Menjaga keberlangsungan dan keterjangkauan arsip melalui penyimpanan, pembaca 3D Flipbook responsif, dan ekspor cadangan JSON.
3. Memudahkan pembaca menemukan buku maupun film berdasarkan judul, penulis/sutradara, kontributor, hingga isi buku (*full-text*).
4. Memberikan alat CMS mandiri bagi kolektif (`master` & `child`) untuk mengunggah dan mengelola koleksinya sendiri tanpa bergantung pada infrastruktur besar atau developer.

### KPI

| Indikator | Target 3 Bulan | Target 6 Bulan |
|---|---|---|
| Jumlah buku & film terunggah | 50 | 200 |
| Pengunjung unik per bulan | 1.000 | 5.000 |
| Rata-rata buku/film diakses per sesi | 2 | 3 |
| Koleksi yang dibagikan (share) | 100 | 500 |
| Kolektif kontributor aktif (`child`) | 5 | 15 |

---

## 3. Persyaratan Fungsional

### 3.1 Beranda Buku (`/`)
- Menampilkan **seluruh katalog buku publik** dalam satu grid responsif yang rapi dengan sampul, judul, penulis, kategori, bahasa, dan statistik (views & readers).
- **Buku Berbintang (`★`) Pilihan Admin:** buku yang diberi bintang oleh Master Admin di tab **Kontrol Beranda** otomatis tampil di **posisi paling depan** katalog sesuai urutan yang ditentukan, lengkap dengan lencana bintang emas (`★`) di sudut sampul (berlaku pula untuk **Film Berbintang `★`** di halaman `/film`).
- Filter kategori cepat (*pill strip*) mengikuti **urutan kustom** yang diatur oleh Master Admin, menampilkan maksimal **15 kategori teratas** + tombol **`+ Lainnya (N) ▾`** yang membuka *popover* pencarian kategori instan sehingga tetap rapi meski kategori bertambah hingga puluhan/ratusan.
- Opsi urutkan untuk koleksi non-bintang: terbaru, terpopuler (jumlah dilihat), abjad (A–Z) — dengan urutan default yang dapat diatur Master Admin — serta paginasi.
- Banner **Lanjutkan Membaca** otomatis dari penanda halaman terakhir di perangkat pengguna.

### 3.2 Pencarian Global (`/cari`)
- Pencarian terpadu untuk **Buku** (judul, penulis, dan **isi buku full-text** via SQLite FTS5 / MySQL FULLTEXT) sekaligus **Film** (judul, judul alternatif, sutradara, produser, negara, sinopsis, dan kontributor).
- Filter: tipe koleksi (`Semua`, `Buku`, `Film`), kategori/genre, tahun terbit, dan kontributor.
- Hasil pencarian buku menampilkan **cuplikan teks yang cocok** dengan penanda sorot (`<mark>`).

### 3.3 Koleksi / Kategori (`/koleksi`)
- Halaman daftar kategori **Buku** (Teori, Sejarah, Sastra Perlawanan, Panduan Organisasi, Zine, Dokumentasi, dll.) dan genre **Film** (Dokumenter, Fiksi Independen, Arsip Sejarah, Video Seni & Zine, Diskusi & Orasi, dll.) dilengkapi **kotak pencarian kategori instan** (mencakup seluruh kategori) serta **paginasi otomatis per 16 kartu** (grid 4×4) yang terpisah antara Kategori Buku dan Genre Film dan hanya muncul saat jumlah kategori melebihi 16.
- Setiap kategori menampilkan jumlah konten publik serta halaman detail `/koleksi/:slug` dengan paginasi daftar buku/film **per 12 item** dan *smooth scroll* langsung ke area katalog.

### 3.4 Halaman Publik Kolektif (`/kolektif`) & Halaman Tentang / Hak Cipta (`/about`)
- **Menu publik `Kolektif`** (tanpa login) menampilkan direktori seluruh kolektif pengelola (`master` & `child`) beserta logo/avatar, jumlah buku, jumlah film, dan total views (tanpa mengekspos email/data sensitif). Akun **Master** selalu disematkan (*pinned*) di urutan paling pertama, diikuti kolektif lainnya yang diurutkan otomatis berdasarkan **total dilihat (`views`) terbanyak**.
- Halaman profil tiap kolektif (`/kolektif/:nama`) menampilkan avatar, **bio singkat kolektif (`bio`, maksimal 250 karakter)** yang dapat diedit baik oleh Master Admin (via *Edit Profil & Akun*) maupun akun kolektif sendiri (via *Edit Profil Akun Saya*), serta tab **Semua**, **Buku**, dan **Film** khusus terbitan kolektif tersebut.
- Kredit **"Koleksi dari: [Nama Akun]"** pada halaman detail buku & film terhubung langsung ke profil kolektif terkait.
- **Halaman Khusus `Tentang Pustaka Jaringan` (`/about`):** menampilkan profil kolaboratif jejaring perpustakaan jalanan, tujuan *open access* koleksi e-book & film dokumenter/independen, kotak pernyataan komitmen **Hak Cipta & Koreksi** bergaya editorial minimalis (tanpa formulir), tautan kembali ke beranda, serta catatan kolofon hak cipta dengan tautan email redaksi langsung (`mailto:`, dapat diatur via CMS Master atau env `CONTACT_EMAIL`).

### 3.5 Halaman Detail Buku (`/buku/:slug`) & Pembaca 3D Flipbook (`/baca/:slug`)
- **Halaman detail buku:** langsung menyematkan **Interactive 3D Flipbook** di bagian atas halaman, diikuti sampul, metadata lengkap, kredit *"Koleksi dari"*, statistik anonim (`views`, `readers`, `downloads`, `shares`), tombol Baca Layar Penuh, Unduh PDF, Bagikan, Simpan ke Pustaka Saya, cuplikan isi, dan buku terkait.
- **Interactive 3D Flipbook Reader (seperti AnyFlip):**
  - Merender **gambar asli PDF** beresolusi tinggi (`scale 1.5–2.0`) via `pdfjs-dist` `<canvas>` -> `DataURL` (tanpa fallback teks gelap), digabungkan dengan **`page-flip` (StPageFlip)** untuk efek tekukan kertas 3D (*page-curl*), sampul depan tertutup (`showCover: true`), tepian tumpukan kertas putih, dan bayangan punggung buku (*spine shadow*).
  - **Proporsi layar besar:** mengisi ~80%–85% tinggi viewport, otomatis **2 halaman berdampingan (Spread View)** di desktop dan **1 halaman (Single View)** di mobile, serta dilengkapi tombol toggle **2 Hal / 1 Hal** di toolbar.
  - **Lazy Loading (`±2` halaman aktif):** merender halaman aktif + 2 halaman sebelum/sesudahnya terlebih dahulu agar zine/buku tebal (100+ halaman) terbuka instan.
  - **Efek suara membalik kertas:** disintesis secara lokal menggunakan **Web Audio API** (tanpa link eksternal) dengan tombol **Mute / Unmute**.
  - **Toolbar lengkap & tooltip instan:** Zoom In/Out, Toggle 2 Hal/1 Hal, **Auto-Play**, First Page, Prev, Next, Last Page, indikator halaman spread (mis. `8-9 / 116`) + input **Go To Page**, slider/scrubber bawah, Thumbnail Grid (lazy `IntersectionObserver`), **Read Aloud (Web Speech API)**, Bagikan, Unduh PDF, Mode Malam/Terang, dan Fullscreen.
  - **Interaksi:** klik ujung halaman, *drag/swipe*, panah samping, dan pintasan keyboard (`←`, `→`, `Home`, `End`, `+`, `-`, `M`, `F`).
  - **Penanda halaman terakhir dibaca** tersimpan di perangkat (`localStorage`) dan dapat diakses kembali lewat **Pustaka Saya (`/pustaka`)**.

### 3.6 Katalog Film, Detail Film & Pemutar Sinema Kustom (`/film`, `/film/:slug`, `/film/:slug/tonton`)
- **Katalog Film (`/film`):** grid 4 kolom poster 16:9 dengan badge **Tahun Rilis**, **Durasi**, dan **Genre**, judul serif, sutradara/kolektif, jumlah dilihat, bar pencarian ringkas 1 baris dengan panel **Filter Lanjutan & Urutan** (*collapsible drawer* untuk genre, tahun, kontributor, urutan, serta tombol **Reset Filter**), *pill strip* genre cepat, bilah info katalog (`Menampilkan X–Y dari Z film` & chip `Urutan • Hal. X/Y`), dan paginasi.
- **Detail Film (`/film/:slug`):** header latar poster atmosferik, badge kategori, kredit *Koleksi dari*, judul & judul alternatif, sutradara & produser, metadata ikon (tahun, durasi, negara, bahasa, views), tombol besar **Tonton Film**, Bagikan, tab **Info / Sinopsis** & **Kru & Produksi**, serta film terkait.
- **Pemutar Film Layar Penuh (`/film/:slug/tonton`):** mode sinema gelap *full-viewport* menggunakan **YouTube IFrame Player API** (`youtube-nocookie.com`) dengan **bar kontrol kustom** (Play/Pause, Mundur 10 detik, Maju 10 detik, Volume Mute + Slider, timeline scrubber merah + timestamp berjalan/total, Kecepatan Putar `0.5x–2x`, Fullscreen, auto-hide kontrol saat diam) dan otomatis mencatat `+1 views`.

### 3.7 Bagikan (Share), Unduh PDF, Mode Malam/Terang & Dwibahasa
- **Bagikan:** salin URL, bagikan ke WhatsApp, X, Facebook, Telegram, serta **Unduh PDF** langsung dengan pencatatan jumlah unduhan.
- **Mode Malam & Terang:** toggle tersimpan di perangkat (`localStorage`), default Mode Malam pada perangkat yang mendukungnya.
- **Dwibahasa (`ID / EN`):** antarmuka publik, film, maupun seluruh dashboard Admin CMS otomatis berganti Bahasa Indonesia dan Inggris.

### 3.8 Portal Pengelola (`/admin/login`), RBAC (`master` vs `child`) & Keamanan Akun
- Login aman di rute khusus `/admin/login` (bcrypt + rate limiting + tombol mata *show/hide password* di seluruh input password).
- **Kebijakan Password Kuat:** wajib minimal 8 karakter dengan kombinasi huruf besar, huruf kecil, angka, dan karakter spesial (contoh: `Kolektif2026!`).
- **2FA TOTP (RFC 6238):** kompatibel dengan Google Authenticator, Microsoft Authenticator, Aegis, Authy, dan Bitwarden.
- **Pemulihan Password** & **Ganti Password Mandiri** (untuk `master` maupun `child`).
- **Edit Profil Akun Mandiri & Batasan Input:** baik `master` maupun `child` dapat mengubah nama komunitas/pengelola (maks. 60 karakter), email/username (maks. 100 karakter), bio kolektif (maks. 250 karakter), **tautan profil Instagram & Threads** (tervalidasi domain resmi `instagram.com` & `threads.net/.com` dan tampil sebagai tombol tautan di halaman `/kolektif/:nama`), serta logo/foto profil (otomatis menyinkronkan kredit *"Koleksi dari"*). Seluruh form juga menerapkan `maxlength` & proteksi CSS `overflow-wrap: anywhere` agar input panjang tidak merusak tata letak kontainer.
- **Dialog Modal Kustom:** seluruh konfirmasi hapus dan reset password menggunakan modal responsif di tengah layar (bukan `window.alert/prompt/confirm` bawaan browser).

### 3.9 Alur CMS Terpadu (`+ Tambah Koleksi`), Editor Gambar & Kontrol Penuh Master
- **`+ Tambah Koleksi`:** memilih tipe konten **Buku (PDF/EPUB)** atau **Film (Link YouTube)** — untuk **Buku PDF**, bila kolom sampul dikosongkan sistem otomatis mengekstrak **Halaman 1 PDF** sebagai gambar sampul JPEG lengkap dengan pratinjau instan sebelum diunggah (pengguna tetap dapat menggantinya kapan saja lewat *Choose File*, sementara untuk EPUB tanpa sampul tetap menggunakan *fallback* sampul tipografi SVG). Untuk **Film**, sistem otomatis mengekstrak *YouTube Video ID* (`watch?v=`, `youtu.be/`, `embed/`, `shorts/`) dan memakai thumbnail YouTube otomatis bila poster tidak diunggah.
- **Editor Gambar Interaktif (*Crop, Zoom, Rotate, Flip, Filter, Adjust*):** otomatis muncul pada setiap upload gambar (Sampul Buku `7:10`, Poster Film `16:10`, Logo/Avatar Profil `1:1 Lingkaran`, Logo Website `1:1`) berbasis HTML5 Canvas sebelum diunggah.
- **Isolasi Kepemilikan `child`:** akun `child` hanya melihat dan mengelola **buku dan film yang diunggahnya sendiri**; upaya mengedit/menghapus konten akun lain atau mengakses endpoint khusus `master` ditolak dengan **`403 Forbidden`**.
- **Fitur Eksklusif `master`:**
  - **Kelola Kategori & Urutan:** tambah, edit, hapus, serta ubah susunan urutan kategori Buku & Film (*drag & drop* maupun tombol `↑ / ↓`).
  - **Kelola Admin (`child`) & Pemindahan Pengunggah:** buat akun baru, edit profil/role/avatar/password, reset password, aktifkan/nonaktifkan status akun, hapus akun (tanpa menghapus buku/film yang pernah diunggahnya), serta **memindahkan kepemilikan pengunggah (`created_by` & `uploaded_by`)** buku maupun film ke akun `child`/`master` lain langsung dari kolom **Pengunggah** pada tabel Kelola Buku & Kelola Film (tercatat di Audit Log dan otomatis menyinkronkan profil `/kolektif`).
  - **Tampilan Header, Hero, Footer & SEO:** edit Nama Website, Tagline, Logo Header/Favicon, Warna Aksen, Banner Pengumuman Atas, visibilitas Pencarian, tombol **Portal Pengelola**, & Menu Navigasi; edit **Footer 3 Kolom Zine** (Judul, Subjudul ID/EN, Manifesto ID/EN, **Teks Stempel/Badge Manifesto ID/EN**, Teks Kredit Bottom Bar ID/EN, toggle **Pita Grafis Linocut** & **3 Kartu Statistik Live**, serta Tautan Tambahan); edit Teks Hero Beranda & Film serta Meta Deskripsi SEO secara *live* tanpa ubah kode.
  - **Kontrol Beranda (`Home Control`):** tab CMS khusus Master Admin untuk memberi **bintang (`★`)** dan mengatur urutan **Buku** maupun **Film** unggulan agar otomatis tampil paling depan di katalog Beranda Buku (`/`) dan Katalog Film (`/film`) dengan lencana bintang emas, serta mengatur urutan default koleksi lainnya.
  - **Halaman Tentang (`/about`):** tab CMS khusus bagi Master Admin untuk mengedit judul, pengantar, paragraf profil platform, judul & isi kotak pernyataan **Hak Cipta & Koreksi**, teks kolofon non-komersial, serta alamat email redaksi langsung dari dashboard.
  - **Kontrol & Reset Statistik (Khusus Master):** mengatur angka `views`, `readers`, `downloads`, dan `shares` per buku/film maupun mereset statistik massal ke `0` (sebelum *go-live* produksi, termasuk mengosongkan `anonymous_stats_dedupe`), dengan pencatatan otomatis angka sebelum → sesudah di **Log Aktivitas**.
  - **Log Aktivitas (Audit Log):** mencatat riwayat siapa menambah, mengubah, memindahkan pengunggah, mengatur/mereset statistik, atau menghapus buku, film, kategori, akun, halaman tentang, dan tampilan.
  - **Pengaturan Batas Upload & Backup JSON.**

---

## 4. Persyaratan Non-Fungsional

| Kategori | Persyaratan |
|---|---|
| Responsivitas | Tampilan optimal di mobile (≥360px), tablet, dan desktop widescreen (`max-width: min(1520px, 95vw)`) |
| Performa | Beranda < 3 detik pada 4G; Flipbook membuka halaman aktif instan lewat lazy loading `±2` |
| Keamanan | HTTPS, Helmet CSP + `Referrer-Policy: strict-origin-when-cross-origin`, CORS ketat berbasis `ALLOWED_ORIGINS` (`.env`), proteksi CSRF (`Origin`/`Referer` guard), validasi skema **Zod** + sanitasi XSS + validasi domain resmi YouTube, **Magic Bytes file signature check** (PDF/EPUB maks. 50 MB, JPG/PNG/WebP maks. 5 MB) + nama file acak **UUID**, SQLite *Parameterized Queries* 100%, rate limiting ketat (`10/15m` login, `40/15m` upload, `200/15m` API publik), bcrypt, 2FA TOTP, RBAC strict `403`, dan *Global Error Handler* production tanpa *stack trace* |
| Optimasi & Performa | Kompresi Gzip (`compression`), `Cache-Control` statis (hingga 7 hari), composite SQLite indexes (`books`, `films`, `audit_logs`), serta skrip uji beban lokal `npm run test:perf` |
| Privasi | Tanpa akun wajib bagi pembaca; statistik `readers` anonim berbasis hash harian |
| Ketersediaan | Uptime ≥ 99% |
| Aksesibilitas | WCAG 2.1 AA, dukungan screen reader, kontras memadai pada mode malam & terang, Read Aloud TTS |
| Ketahanan konten | Backup ekspor JSON dari Master CMS + backup harian database & folder `uploads/` di Hostinger |
| SEO | SSR dynamic `<title>`, `<meta description>`, Favicon, OpenGraph, JSON-LD `Book` & `Movie`, `/sitemap.xml` (buku + film), `/robots.txt` |
| Browser | Chrome, Firefox, Safari, Edge versi terbaru dan dua versi sebelumnya |

---

## 5. Matriks Pengguna (RBAC)

| Peran | Hak Akses | Kemampuan Utama |
|---|---|---|
| **Publik (Pengunjung)** | Tanpa Login | Jelajahi Katalog Buku & Film, Pencarian Global, Koleksi Kategori, Direktori & Profil Kolektif (`/kolektif`), baca 3D Flipbook, tonton Film, Bagikan, Unduh PDF, Pustaka Saya lokal |
| **Child Admin (`role: child`)** | Login (`/admin/login`) | Tambah koleksi (Buku & Film), edit/ubah status/hapus **hanya koleksi yang diunggah sendiri**, edit profil/logo/password/2FA mandiri. **Ditolak (`403`)** pada kategori, akun lain, audit log, dan tampilan situs |
| **Master Admin (`role: master`)** | Login (`/admin/login`) | Akses penuh seluruh Buku & Film semua pengunggah, Kelola & Urutkan Kategori, Kelola Akun Child, Log Aktivitas (Audit Log), Edit Tampilan Header/Hero/Footer/Logo/SEO, Kontrol Beranda (Kurasi Buku & Film Unggulan), Edit Halaman Tentang & Hak Cipta (`/about`), Batas Upload, dan Backup JSON |

---

## 6. Pedoman UI/UX

- **Prinsip:** estetika otentik **Zine, Cetak Cukil (*Woodcut Print*), & Arsip Perpustakaan Jalanan** — tanpa elemen SaaS generik (tanpa *soft blur shadow* dan tanpa *rounded* besar). Sudut tajam `0px–2px`, garis pembatas tinta padat `1.5px solid #141413`, dan *hard offset print shadow* (`4px 4px 0px #141413`) pada kartu serta tombol interaktif.
- **Palet Warna & Tekstur Kertas:**
  - **Mode Terang:** kertas arsip hangat (`#F4F1EA`) dengan lapisan *SVG fractalNoise paper-grain* halus di seluruh viewport, tinta hitam mentah (`#141413`), **Woodcut Terracotta (`#B24A34`)** dengan teks `#F4F1EA` untuk aksi utama, dan **Archival Olive Green (`#2E3F35`)** untuk tombol Film.
  - **Mode Malam (*Warm Editorial Charcoal*):** latar utama arang hangat (`#171513`), permukaan kartu/header/footer (`#221F1C`), teks utama krem kertas hangat (`#F2ECE1`), teks sekunder pasir hangat (`#ABA093`), judul seksi oker hangat (`#DDA142`), garis tepi tegas (`#3D3731`), aksen terakota hangat (`#C94F36`), hijau zaitun lembut (`#7F9669`), offset shadow `#0D0C0B`, serta tombol toggle tema aktif ber-aksen oker (`#382F24` + border `#DDA142`).
- **Tipografi:** *condensed woodblock display* (`Oswald`) untuk judul utama, serif editorial kontras tinggi (`Fraunces`) untuk teks bacaan, dan *typewriter monospace* (`Space Mono`) untuk metadata, lencana, tombol, dan nomor indeks arsip.
- **Hero Asimetris, Halaman Sekunder Editorial & Indeks Ledger:** hanya satu kolom pencarian di top navbar; seluruh halaman utama (**Beranda**, **`/film`** dengan kotak *Statistik Sinema* + kartu 16:9, **`/koleksi`** dengan *Indeks Tematik* + kartu garis atas terakota `[01]`, **`/kolektif`** dengan pencarian & filter urutan instan + kartu seragam `line-clamp-3`, **`/kolektif/:nama`** 2-kolom asimetris, **`/about`** dengan stempel *Non-Komersial* + garis kiri terakota, **`/pustaka`** dengan ringkasan lokal + tab *Sedang Dibaca / Tersimpan* + progress bar, serta **`/admin/login`** split-screen adaptif tema) diselaraskan dalam gaya cetak cukil di Light Mode maupun Warm Editorial Charcoal Dark Mode. Statistik beranda tampil sebagai **strip indeks buku induk perpustakaan (*Library Stamp Ledger*)** selebar penuh dengan sekat vertikal `1.5px`.
- **Alur end-to-end:** Beranda/Film → Detail → Baca 3D Flipbook / Tonton Sinema (≤ 2–3 klik, tanpa login).
- **Animasi GSAP + ScrollTrigger:** dibundel lokal di `/vendor/gsap/` menggunakan **`gsap.context()`** (siklus pembersihan `ctx.revert()` pada setiap perpindahan rute SPA, setara native Vanilla JS dari `useGSAP`), mencakup *staggered hero reveal*, *ledger count-up*, *floating* cukil halus, *ScrollTrigger batch reveal* di setiap halaman, dan *scroll progress bar* atas.
- **Header & Footer Editorial Zine:** Header atas bergaya cetak cukil dengan logo emblem, kotak pencarian ber-border tinta + tombol cari Terracotta (`#B23B24`), menu navigasi ber-ikon mikro (`Buku`, `Film`, `Koleksi`, `Kolektif`, `Tentang`, `Pustaka Saya`) dengan penanda aktif garis sapuan *hand-printed* Terracotta, switcher `[ID/EN]`, tema, serta tautan `Portal Pengelola`; otomatis berubah menjadi header mobile kompak (`☰` burger menu + logo + `🔍` laci pencarian) di layar `< 1024px`. Footer dilengkapi pita grafis *linocut* di batas atas (simpul jejaring, pita film, buku terbuka), layout **3 kolom proporsional (`5 : 3 : 4`)** (*Identitas & Manifesto*, *Jelajahi*, *Jejaring Kami* dengan 3 kartu statistik *live* dari SQLite + sakelar tema 2-sisi), serta *bottom bar* penutup.
- **Ikon, Kursor Cukil & Jejak Kursor:** ikon tegas (`stroke-width 2.2–2.6`), **kursor kustom cukil Pustaka Jaringan** (`32×32px` transparan di `/cursors/cursor-default.png` & `/cursors/cursor-pointer.png`), **Custom Cursor Trail** berbasis HTML5 `<canvas>` 60fps ([cursor-trail.js](public/js/cursor-trail.js), 6 ikon cetak cukil: Buku Mini, Simpul Jejaring, Pita Film, Daun Zaitun, Serpihan Kertas, Percikan Cahaya; maks. 20 partikel aktif; *distance threshold* 46px; adaptif Dark Mode; aktif di seluruh halaman platform termasuk publik, login, dashboard Admin CMS, dan pembaca; otomatis nonaktif di layar sentuh & `prefers-reduced-motion`), tooltip instan di toolbar Flipbook, modal dialog kustom di tengah layar, dan editor gambar interaktif.

---

## 7. Persyaratan Teknis

| Komponen | Spesifikasi |
|---|---|
| Frontend | Vanilla JavaScript (ES Modules), HTML5, CSS3 responsif, GSAP + ScrollTrigger (lokal di `/vendor/gsap/`) |
| Pembaca 3D Flipbook | `pdfjs-dist` (canvas high-DPI + `cmaps` + `standard_fonts`) + `page-flip` (StPageFlip) dibundel lokal di `/vendor/` |
| Efek Suara Flipbook | Web Audio API (sintesis lokal suara kertas, tanpa file/URL eksternal) |
| Pemutar Film | YouTube IFrame Player API (`youtube-nocookie.com`) dengan bar kontrol kustom |
| Text-to-Speech | Web Speech API (fallback pesan ramah jika tidak didukung) |
| Editor Gambar | HTML5 Canvas murni (Potong, Zoom, Putar, Balik, Filter, Atur) |
| Backend | Node.js ≥ 22 + Express 5 + Helmet + Multer + bcryptjs + Rate Limiter |
| Database | SQLite (`node:sqlite`) dengan FTS5 (`books_fts`, `films_fts`) + skema MySQL/MariaDB siap Hostinger (`database/schema.mysql.sql`) |
| Penyimpanan File | Lokal `uploads/books/` & `uploads/covers/` (siap Hostinger Node.js Cloud/VPS) |
| Hosting & Domain | Hostinger (paket Cloud/VPS/Node.js Web App), SSL (HTTPS) wajib, `NODE_ENV=production` |

---

## 8. Flowchart

### 8.1 Alur Pengunjung Publik (Tanpa Login)

```mermaid
flowchart TD
    A([Buka Website]) --> B{Pilih Menu}
    B -->|Buku| C[Beranda: Katalog Buku]
    B -->|Film| D[Katalog Film]
    B -->|Kolektif| E[Direktori & Profil Kolektif]
    B -->|Cari| F[Pencarian Global: Buku Full-Text + Film]
    C --> G[Detail Buku + 3D Flipbook]
    E --> G
    E --> H[Detail Film]
    F --> G
    F --> H
    D --> H
    G --> I[Baca 3D Flipbook Penuh / Unduh PDF / Bagikan]
    H --> J[Pemutar Sinema Kustom YouTube +1 View]
```

### 8.2 Alur Admin CMS (RBAC Master & Child)

```mermaid
flowchart TD
    A([Login /admin/login]) --> B{Email, Password & 2FA Valid?}
    B -->|Tidak| A
    B -->|Ya| C{Role Akun?}
    C -->|Child| D[Dashboard Child:<br/>+ Tambah Buku/Film, Kelola Milik Sendiri, Profil & Password]
    C -->|Master| E[Dashboard Master:<br/>Akses Penuh Koleksi, Urutkan Kategori, Kelola Akun Child,<br/>Header/Hero/Footer/SEO, Audit Log, Backup JSON]
```

---

## 9. Kendala, Asumsi, dan Referensi

### 9.1 Kendala
- **Hak cipta dan legalitas:** klien memastikan izin distribusi karya atau membatasi pada domain publik / lisensi terbuka; tersedia status `tersembunyi` dan hapus cepat untuk moderasi.
- **Keamanan kontributor:** isolasi akun `child`, pembersihan akun tanpa menghilangkan arsip, dan kebijakan penarikan konten atas permintaan.
- **Hosting Node.js:** gunakan paket Hostinger yang mendukung Node.js persisten (Cloud/VPS) dengan `NODE_ENV=production`, `SESSION_SECRET` kuat, serta backup rutin folder `data/` dan `uploads/`.
- **Embed YouTube:** bergantung pada ketersediaan video di YouTube dan izin embed dari pemilik kanal (`Referrer-Policy: strict-origin-when-cross-origin` sudah diterapkan untuk menghindari Error 153).

### 9.2 Asumsi
- Pengunjung publik mengakses seluruh konten secara terbuka tanpa akun atau pembayaran.
- Bahasa antarmuka dwibahasa: Bahasa Indonesia dan Inggris (`ID / EN`).

### 9.3 Referensi Benchmark
- Internet Archive: https://archive.org/
- Masa Silam: https://masasilam.com/ (arsip literatur & pemutar film sinema)
- AnyFlip: https://anyflip.com/ (pola 3D Flipbook interaktif)
- Taratsa Pustaka: https://pustaka.taratsa.id/

---

## 10. Riwayat Perubahan Dokumen (Changelog)

| Versi | Tanggal | Ringkasan Perubahan |
|---|---|---|
| 1.0 | 5 Des 2026 | Draft awal BRD platform baca E-Book & CMS admin dasar |
| 2.0 | 8 Des 2026 | Upgrade pembaca PDF ke **Interactive 3D Flipbook** (`pdfjs-dist` + `page-flip` + Web Audio API + lazy loading `±2`); penambahan modul **Katalog & Pemutar Film Sinema YouTube**; **RBAC `master` vs `child`** dengan isolasi kepemilikan konten & Audit Log; halaman publik **Kolektif** (`/kolektif`); **Editor Gambar Interaktif** (Potong/Putar/Filter/Atur); pengaturan urutan kategori (*drag/arrow*); **CMS Tampilan Header, Hero, Footer, Logo, Warna Aksen & SEO** penuh dari Master Admin; kebijakan password kuat + tombol mata + modal dialog kustom responsif |
| 2.1 | 8 Des 2026 | Rebranding menyeluruh ke **Pustaka Jaringan** (Navbar, Footer, SEO/OpenGraph, `manifest.json`, 2FA issuer, CMS); penambahan menu & halaman editorial **`/about` (Tentang Pustaka Jaringan & Hak Cipta & Koreksi)** lengkap dengan email redaksi yang dapat diubah lewat CMS/`CONTACT_EMAIL` dan formulir laporan koreksi/takedown (`POST /api/reports/copyright`) |
| 2.2 | 10 Des 2026 | Penambahan 7 fitur utama: (1) **Autoplay 3D Flipbook** dengan preset (`1s`, `15s`, `30s`, `45s`, `60s`) + input detik custom, bar hitung mundur, serta jeda otomatis saat pindah halaman manual/keluar halaman; (2) **Hapus & Reset Sampul Buku ke Halaman 1 PDF / Bawaan** pada tambah/edit buku Master & Child dengan rasio ketat `7:10`; (3) Tipe koleksi ketiga **Sketsa Mewarnai (JPG)** di `/koleksi` (pratinjau lightbox, unduh, & cetak) beserta pengelolaan kategori `sketch` dan unggah/edit/hapus oleh Master & Child (auto-kompres maks. 5 MB); (4) **Kontrol Tampilan Detail Kolektif** (`Tampilan Kolektif`) bagi Admin Child & Master untuk menyematkan serta mengurutkan arsip unggulan ke `/kolektif/:nama`; (5) **Kontrol 2FA Global & Nonaktifkan/Reset 2FA Per Akun Child** oleh Master Admin; (6) Halaman tunggal **`/donate`** via tombol *Donate* di Footer beserta pengaturan gambar QRIS, tombol unduh QRIS, & CRUD rincian donasi masuk di CMS Master; (7) **Musik Latar Autoplay + Popup Kontrol Pojok Kiri Bawah** yang tangguh terhadap *browser autoplay policy* beserta pengelola daftar lagu & sakelar musik global di CMS Master. |
| 2.3 | 11 Des 2026 | Penambahan **Sub-Galeri Kegiatan Kolektif** (khusus pada Detail Kolektif `/kolektif/:nama` & tab `Galeri Kegiatan` di CMS Master/Child, maksimal 10 foto aktif + opsi arsip, auto-kompres klien WebP/JPEG, drag/arrow reorder, serta tampilan *photobooth zine strip* dengan rotasi mikro & modal lightbox). |
