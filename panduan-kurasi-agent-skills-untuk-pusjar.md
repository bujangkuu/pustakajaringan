# Panduan Agent Skills untuk Pustaka Jaringan (`pusjar.id`)

Dokumen ini mengurasi daftar **GitHub Agent Skills** agar selaras dengan kebutuhan spesifik **Pustaka Jaringan** (`pusjar.id`): estetika *editorial zine*, keamanan `.env`/Docker/API key, *copywriting* hangat ala kolektif literasi jalanan, serta efisiensi token saat bekerja di Antigravity.

---

## 1. Skill yang Wajib / Sangat Direkomendasikan untuk Pusjar

### 🎨 UI & Taste

* **Taste Skill** (`github.com/Leonxlnx/taste-skill`)
  * **Alasan dipakai:** Membantu AI menghindari tampilan *template* generik ("AI slop") dan menjaga konsistensi estetika **Editorial Zine** cetak cukil milik Pusjar (kontras Light/Dark Mode *Warm Editorial Charcoal*, *border* tinta tegas, *offset shadow*, dan tipografi nyaman dibaca).
  * **Peran di Pusjar:** Diterapkan saat membangun *drawer* chatbot **Pustakawan Pusjar**, kartu rekomendasi buku, *quick mood chips*, dan halaman katalog.

### ⚡ Engineering, Rules & Hemat Token

* **Caveman** (`github.com/juliusbrussee/caveman`)
  * **Alasan dipakai:** Sangat efektif untuk **menghemat token** dan mempercepat iterasi di Antigravity karena mengarahkan agen agar menjawab ringkas, langsung ke inti, dan tidak bertele-tele saat *debugging* atau mengedit kode.
  * **Peran di Pusjar:** Dipakai sebagai gaya komunikasi default agen selama *coding*.
* **Anti-Slop (Oxlint)** (`github.com/dmmulroy/anti-slop`)
  * **Alasan dipakai:** Menjaga kualitas kode tetap bersih, bebas pola berulang yang tidak perlu, dan cepat di-*lint*.
  * **Peran di Pusjar:** Memastikan komponen React/JS untuk *flipbook*, *search bar*, dan chatbot tetap ringan serta mudah dirawat.
* **Vercel Agent Skills** (`github.com/vercel-labs/agent-skills`)
  * **Alasan dipakai:** Berisi praktik terbaik performa web modern, manajemen *state*, dan pola integrasi *endpoint* API/backend yang rapi.
  * **Peran di Pusjar:** Membantu perancangan *endpoint* backend rekomendasi buku dan optimasi muat halaman/aset katalog.

### 🛡️ Testing & Security

* **Trail of Bits** (`github.com/trailofbits`)
  * **Alasan dipakai:** Standar keamanan tinggi untuk mendeteksi celah pada API, manajemen variabel lingkungan (`.env`), dan *rate limiting*.
  * **Peran di Pusjar:** Wajib untuk menjaga agar `GEMINI_API_KEY` tidak pernah bocor ke *client/frontend* maupun *commit* Git, serta membantu menata ulang konfigurasi *rate limit* agar pengguna jaringan seluler bersama tidak gampang terblokir 15 menit.
* **Webapp Testing** (`github.com/anthropics/skills/tree/main/skills/webapp-testing`)
  * **Alasan dipakai:** Memudahkan pengujian alur antarmuka secara menyeluruh.
  * **Peran di Pusjar:** Dipakai untuk mengecek responsivitas di *mobile/tablet/desktop* (bebas *overflow* horizontal), memastikan tombol chatbot (`z-40`) tidak menabrak *bottom nav* atau pemutar audio, dan menguji *fallback* lokal saat API AI gagal/kena `429`.

### ✍️ Copywriting

* **Humanizer** (`github.com/blader/humanizer`)
  * **Alasan dipakai:** Menghilangkan nada kaku khas bahasa robot dari teks UI maupun balasan chatbot.
  * **Peran di Pusjar:** Sangat pas untuk menghidupkan persona **Pustakawan Pusjar** agar terasa seperti pegiat literasi jalanan yang hangat, empatik saat memvalidasi *mood* (mis. "lagi galau"), dan organik khas zine.

---

## 2. Skill Opsional (Pasang Nanti Jika Dibutuhkan)

* **Superpowers** (`github.com/obra/superpowers`): Bagus untuk alur *planning* & *debugging* bertahap, tapi bisa memakan lebih banyak token pada tugas kecil. Gunakan hanya saat merancang arsitektur besar.
* **Matt Pocock Skills** (`github.com/mattpocock/skills`): Sangat kuat jika *codebase* Pusjar sudah sepenuhnya memakai TypeScript ketat (*strict typing*).
* **Ponytail** (`https://github.com/DietrichGebert/ponytail`): Opsional sebagai aturan rekayasa tambahan; cukup pasang jika ada pola *workflow* spesifik di repo tersebut yang belum tercakup oleh Vercel Agent Skills atau Anti-Slop.

---

## 3. Struktur Pemasangan & Aturan Kerja (`pusjar.id`)

Skill sudah dikurasi dan dipasang dalam bentuk ringkas (hemat token) di `.agent/skills/`, serta didokumentasikan di `AGENT_SKILLS_PUSJAR.md`:

```text
.agent/
└── skills/
    ├── taste-skill/SKILL.md     # Estetika editorial zine (Light/Dark Charcoal) & GSAP
    ├── caveman/SKILL.md         # Respons ringkas & hemat token (aktif default)
    ├── anti-slop/SKILL.md       # Kode bersih, modular, bebas duplikasi
    ├── vercel-agent/SKILL.md    # Performa API, prefilter katalog & fallback lokal
    ├── trail-of-bits/SKILL.md   # Keamanan GEMINI_API_KEY/.env & rate limit terpisah
    ├── webapp-testing/SKILL.md  # Uji responsif mobile/tablet/desktop & cegah tabrakan UI
    └── humanizer/SKILL.md       # Persona hangat Pustakawan Pusjar (validasi mood dulu)
```

### Aturan Implementasi Fitur **Pustakawan Pusjar**
- **Cari Tradisional Tetap Utuh:** Kotak/menu `Cari` tidak diganti; chatbot AI tampil sebagai tombol terpisah (`z-40`, `max-w-[calc(100vw-1.5rem)]`) untuk penjelajahan berbasis *mood* (`Galau`, `Tenang`, `Pergerakan`, dll.).
- **Alur Backend Aman:** Klien → Endpoint backend → Prefilter katalog (~100+ buku) → Gemini API (`process.env.GEMINI_API_KEY`) dengan **fallback lokal** (kata kunci/tag katalog) saat `429`, timeout, atau key kosong.
- **Rate Limit Terpisah:** Pisahkan *rate limit* navigasi/aset statis (longgar) dari endpoint AI (ketat) agar pengguna seluler bersama tidak mudah terblokir 15 menit.
- **GSAP & Layout:** Gunakan `gsap.context()` di `useEffect` (cleanup saat unmount, hormati `prefers-reduced-motion`) serta pastikan drawer/tombol chatbot tidak menabrak *bottom nav* maupun pemutar audio.

> **Tips Hemat Token:** Aktifkan **Caveman** setiap saat, lalu panggil skill lain secara kontekstual sesuai tugasnya (misal: `Taste + Humanizer` saat merancang UI/copy chatbot, `Trail of Bits` saat menyentuh backend/.env/Docker). Lihat ringkasan lengkap di `AGENT_SKILLS_PUSJAR.md`.