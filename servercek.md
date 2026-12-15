# Panduan Cek & Operasional Server — Pustaka Jaringan

Dokumen ringkas perintah harian untuk mengakses VPS, menjalankan/merestart server, mengecek status Docker, melihat log, dan memeriksa data permanen.

---

## 1. Masuk ke Server VPS dari Terminal Laptop (CMD / PowerShell)

Server aktif saat ini: **`31.97.49.37`** (`srv1789771.hstgr.cloud`, SSH port **`2222`**):

```cmd
ssh -p 2222 root@31.97.49.37
```

Untuk keluar kembali ke terminal laptop:

```bash
exit
```

*(Untuk menjalankan server secara lokal di laptop Windows, masuk ke folder proyek lalu jalankan `node server.js`, buka `http://localhost:3000`.)*

### Cek Port & Firewall Server (`root@srv1789771:~#`)
Cek port yang aktif dipakai container, port SSH (`2222`), Nginx (`80`/`443`), dan port Pustaka Jaringan (`3100`):

```bash
ufw status ; docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}" ; lsof -i :3100 -i :80 -i :443 -i :2222
```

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

### Akses Live Database GUI (`sqlite-web` via SSH Tunnel)
Untuk membuka & memantau isi database produksi **secara real-time** di browser laptop (hanya bind di `127.0.0.1:8090`, tidak terbuka ke publik):

1. Jalankan di **Command Prompt** laptop *(biarkan terbuka selama mengakses)*:
   ```cmd
   ssh -p 2222 -N -L 8090:127.0.0.1:8090 root@31.97.49.37
   ```
2. Buka di browser: `http://localhost:8090`
3. Tekan `Ctrl + C` di Command Prompt setelah selesai.
*(Cek/restart service di VPS jika perlu: `systemctl status pusjar-sqlite-web`.)*

#### Memberi Akses `http://localhost:8090` ke Laptop Teman (Mode Terbatas Aman)
1. **Di laptop teman**, buat SSH key (jika belum punya) lalu ambil **public key** (`.pub`):
   - Windows:
     ```cmd
     ssh-keygen -t ed25519 -C "laptop-teman"
     type %USERPROFILE%\.ssh\id_ed25519.pub
     ```
   - Mac / Linux:
     ```bash
     ssh-keygen -t ed25519 -C "laptop-teman" && cat ~/.ssh/id_ed25519.pub
     ```
2. **Di VPS (`root@srv1789771:~#`)**, daftarkan key teman dengan mode terbatas *(hanya bisa tunnel port `8090`, tidak bisa buka shell/terminal VPS)*:
   ```bash
   echo 'restrict,port-forwarding,permitopen="127.0.0.1:8090" ISI_PUBLIC_KEY_TEMAN' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys
   ```
3. **Di laptop teman**, jalankan tunnel yang sama lalu buka `http://localhost:8090`:
   ```cmd
   ssh -p 2222 -N -L 8090:127.0.0.1:8090 root@31.97.49.37
   ```
*(Untuk mencabut akses teman kapan saja, hapus baris key teman dari `/root/.ssh/authorized_keys` di VPS.)*

### Backup Cepat Database
Salin cadangan `arsip.sqlite` dengan aman langsung di server:

```bash
sqlite3 /var/lib/pustaka-jaringan/data/arsip.sqlite ".backup '/root/arsip-backup.sqlite'"
```
*(Atau unduh JSON backup langsung dari CMS Master → tombol **Unduh Backup JSON**, lalu tarik ke laptop via `scp -P 2222 root@31.97.49.37:/var/lib/pustaka-jaringan/data/arsip.sqlite .` dari CMD laptop).*

---

## 6. Cek Kesehatan Endpoint Web & SEO (dari dalam VPS)

```bash
curl -I http://127.0.0.1:3100/
curl http://127.0.0.1:3100/api/branding
curl -I http://127.0.0.1:3100/sitemap.xml
```

Akses publik domain: `https://pusjar.id` (atau sementara sebelum SSL: `http://pusjar.id:3100` / `http://31.97.49.37:3100`)

---

## 7. Aktivasi HTTPS & Tanpa Port (`https://pusjar.id`)

Setelah DNS `pusjar.id` mengarah ke `31.97.49.37`, jalankan di SSH VPS untuk memasang Nginx + SSL gratis (Certbot):

```bash
apt update && apt install -y nginx certbot python3-certbot-nginx
cat > /etc/nginx/sites-available/pusjar.id <<'EOF'
server {
    listen 80;
    server_name pusjar.id www.pusjar.id;
    client_max_body_size 250M;

    location / {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
EOF
ln -sf /etc/nginx/sites-available/pusjar.id /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d pusjar.id -d www.pusjar.id
```

Setelah SSL aktif, perbarui `/opt/pustakajaringan/.env`:

```env
SITE_URL=https://pusjar.id
ALLOWED_ORIGINS=https://pusjar.id,https://www.pusjar.id
```

Lalu recreate container agar cookie `Secure`, HSTS, dan canonical SEO HTTPS langsung aktif:

```bash
cd /opt/pustakajaringan && docker compose up -d
```
