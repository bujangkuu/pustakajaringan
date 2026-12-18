    ---
name: trail-of-bits
description: Audit keamanan API, perlindungan GEMINI_API_KEY, .env, Docker, dan pemisahan rate limit di Pustaka Jaringan.
---
# Trail of Bits — Keamanan & Rate Limit (`pusjar.id`)

- **Rahasia & Env:** `GEMINI_API_KEY`, `SESSION_SECRET`, dan kredensial lain **hanya** di `process.env` / `.env` VPS / Docker env. Jangan pernah ekspos ke `public/`, frontend JS, atau commit `.env` ke Git (gunakan `.env.example`).
- **Rate Limit Terpisah:** Pisahkan rate limiter navigasi/aset statis (longgar) dari endpoint chatbot AI (ketat) agar pengunjung di jaringan seluler bersama/NAT tidak mudah terblokir 15 menit.
- **Validasi Input & Upload:** Tetap terapkan validasi Zod/schema, sanitasi teks, magic bytes upload, RBAC (`master` vs `child`), dan `ALLOWED_ORIGINS` CORS/Helmet CSP.
- **Anti-Regex Injection (ReDoS):** Jangan pernah buat `new RegExp(userInput)` secara langsung tanpa *escape* (`/[.*+?^${}()|[\]\\]/g`), batasi panjang input, dan hindari pola regex bersarang yang memicu *catastrophic backtracking*.
- **Anti-Prompt Injection (Ask Fatima):** Pisahkan instruksi sistem dari input pengguna, batasi panjang pesan, dan wajib validasi ulang (*grounding*) seluruh slug/URL hasil AI terhadap katalog SQLite sebelum dikirim ke klien.
