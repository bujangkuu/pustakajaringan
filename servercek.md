# Panduan Cek & Operasional Server — Pustaka Jaringan

Dokumen ringkas perintah harian untuk mengakses VPS, menjalankan/merestart server, mengecek status Docker, melihat log, dan memeriksa data permanen.

---

## 1. Masuk ke Server VPS dari Terminal Laptop (CMD / PowerShell)

```cmd
ssh root@72.62.125.69
```

Untuk keluar kembali ke terminal laptop:

```bash
exit
```

*(Untuk menjalankan server secara lokal di laptop Windows, masuk ke folder proyek lalu jalankan `node server.js`, buka `http://localhost:3000`.)*

---

## 2. Cek Status Docker & Pemakaian Resource

Cek apakah container sedang berjalan dan status healthcheck (`healthy`):

```bash
docker ps
```

Atau dari dalam folder proyek:

```bash
cd /opt/pustakajaringan && docker compose ps
```

Cek pemakaian CPU & RAM container secara cepat:

```bash
docker stats --no-stream
```

Cek sisa kapasitas penyimpanan (disk) VPS:

```bash
df -h
```

---

## 3. Lihat Log Server

Lihat 50 baris log terakhir:

```bash
docker logs --tail=50 pustaka-jaringan
```

Pantau log secara live/real-time *(tekan `Ctrl + C` untuk berhenti memantau)*:

```bash
docker logs -f --tail=30 pustaka-jaringan
```

---

## 4. Menjalankan, Restart, Stop & Update Server

Semua perintah Docker Compose dijalankan dari `/opt/pustakajaringan`:

```bash
cd /opt/pustakajaringan
```

- **Jalankan server (jika mati)**:
  ```bash
  docker compose up -d
  ```
- **Restart server**:
  ```bash
  docker compose restart
  ```
- **Matikan sementara server**:
  ```bash
  docker compose down
  ```
- **Deploy ulang / update manual** *(catatan: normalnya sudah otomatis lewat GitHub Actions setiap ada `git push` ke branch `main`)*:
  ```bash
  cd /opt/pustakajaringan && git pull && docker compose up -d --build
  ```

---

## 5. Cek Isi Data Database & File Upload Permanen

Data production disimpan **di luar** folder kode Git agar aman dan tidak pernah tertimpa saat update fitur:

- Cek ukuran database SQLite & secret key:
  ```bash
  ls -lh /var/lib/pustaka-jaringan/data
  ```

- Cek jumlah & daftar file upload (buku PDF, sampul, audio, sketsa, QRIS, galeri):
  ```bash
  ls -lh /var/lib/pustaka-jaringan/uploads
  du -sh /var/lib/pustaka-jaringan/uploads/*
  ```

- Lihat daftar file PDF di folder buku:
  ```bash
  ls -lh /var/lib/pustaka-jaringan/uploads/books
  ```

### Backup Cepat Database
Salin cadangan `arsip.sqlite` dengan aman langsung di server:

```bash
sqlite3 /var/lib/pustaka-jaringan/data/arsip.sqlite ".backup '/root/arsip-backup.sqlite'"
```
*(Atau unduh JSON backup langsung dari CMS Master → tombol **Unduh Backup JSON**, lalu tarik ke laptop via `scp root@72.62.125.69:/var/lib/pustaka-jaringan/data/arsip.sqlite .` dari CMD laptop).*

---

## 6. Cek Kesehatan Endpoint Web & SEO (dari dalam VPS)

```bash
curl -I http://127.0.0.1:3100/
curl http://127.0.0.1:3100/api/branding
curl -I http://127.0.0.1:3100/sitemap.xml
```

Akses publik saat ini: `http://72.62.125.69:3100`

---

## 7. Pengingat Saat Pasang Domain + HTTPS Nanti

Setelah domain dan reverse proxy SSL (Nginx/Caddy → `127.0.0.1:3100`) terpasang, perbarui `/opt/pustakajaringan/.env`:

```env
SITE_URL=https://domain-anda.org
ALLOWED_ORIGINS=https://domain-anda.org,https://www.domain-anda.org
```

Lalu recreate container agar aturan HTTPS (`Secure` cookie, HSTS, dan canonical SEO) langsung aktif:

```bash
cd /opt/pustakajaringan && docker compose up -d
```
