# Agent Skills — Pustaka Jaringan (`pusjar.id`)

Ringkasan skill aktif di `.agent/skills/` (dioptimalkan untuk hemat token & konteks langsung).

## 1. Skill Terpasang (`.agent/skills/`)

| Skill | Sumber Referensi | Peran di `pusjar.id` |
|---|---|---|
| `taste-skill` | `github.com/Leonxlnx/taste-skill` | Jaga estetika **Editorial Zine** cetak cukil (Light `#F4EFE6`/`#FAF7F2`/border `#1F1E1C`, Dark *Warm Editorial Charcoal* `#171513`/`#221F1C`/border `#3D3731`, aksen `#C94F36` & `#DDA142`) & GSAP `gsap.context()`. |
| `caveman` | `github.com/juliusbrussee/caveman` | Mode komunikasi default: ringkas, langsung ke inti, hemat token. |
| `anti-slop` | `github.com/dmmulroy/anti-slop` | Kode modular, tanpa duplikasi, validasi sintaks (`node --check`) sebelum commit. |
| `vercel-agent` | `github.com/vercel-labs/agent-skills` | Performa endpoint API, prefilter katalog (~100+ buku) di backend sebelum Gemini API, dan wajib fallback lokal. |
| `trail-of-bits` | `github.com/trailofbits` | Keamanan ketat: `GEMINI_API_KEY` & `.env` tidak pernah ke frontend/Git (gunakan `.env.example` + Docker env); rate limit terpisah untuk navigasi vs endpoint AI. |
| `webapp-testing` | `github.com/anthropics/skills/tree/main/skills/webapp-testing` | Bebas horizontal overflow di mobile/tablet/desktop; elemen `z-40` (`max-w-[calc(100vw-1.5rem)]`) tidak menabrak bottom nav & pemutar audio. |
| `humanizer` | `github.com/blader/humanizer` | Persona hangat pegiat literasi jalanan untuk **Pustakawan Pusjar** (validasi mood dulu sebelum memberi rekomendasi). |

## 2. Skill Opsional *(Tidak Dipasang Default — Hemat Token)*
- **Superpowers** (`github.com/obra/superpowers`): Hanya untuk perencanaan arsitektur besar.
- **Matt Pocock Skills** (`github.com/mattpocock/skills`): Hanya jika codebase bermigrasi penuh ke TypeScript strict.
- **Ponytail** (`github.com/DietrichGebert/ponytail`): Opsional bila butuh workflow khusus di luar `vercel-agent` & `anti-slop`.

## 3. Aturan Implementasi Fitur Pustakawan Pusjar
1. **Cari Tradisional Tetap Utuh:** Kotak/menu `Cari` klasik dipertahankan; chatbot AI hadir sebagai tombol terpisah (`z-40`, `max-w-[calc(100vw-1.5rem)]`) untuk penjelajahan berbasis mood (`Galau`, `Tenang`, `Pergerakan`, dll.).
2. **Alur Backend + Fallback:** Klien → Backend endpoint → Prefilter katalog (~100+ buku) → `process.env.GEMINI_API_KEY`. Wajib ada **fallback lokal** (pencocokan kata kunci/tag katalog) jika kena `429`, timeout, atau key kosong.
3. **Rate Limit Terpisah:** Longgar untuk navigasi/aset statis, ketat khusus endpoint chatbot AI agar pengguna jaringan seluler bersama tidak terblokir 15 menit.
4. **Animasi & Responsivitas:** GSAP (`gsap.context()` + cleanup saat unmount + hormati `prefers-reduced-motion`), aman di Light/Dark Mode tanpa menabrak bottom nav maupun pemutar musik pojok kiri bawah.
