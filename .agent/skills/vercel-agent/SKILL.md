---
name: vercel-agent
description: Best practice performa web, manajemen state frontend vanilla/SPA, dan desain endpoint API backend Pusjar.
---
# Vercel Agent Skills — Performa & API (`pusjar.id`)

- **Prefilter di Backend:** Untuk AI/rekomendasi (~100+ buku), lakukan prefilter katalog SQLite di backend dulu sebelum memanggil Gemini API agar payload kecil dan respons cepat.
- **Wajib Fallback Lokal:** Jika Gemini API kena `429`, timeout, atau `GEMINI_API_KEY` kosong, langsung fallback ke pencocokan kata kunci/tag katalog lokal tanpa error 500.
- **Hindari Fetch Berulang:** Deduplikasi request paralel, gunakan caching header yang tepat untuk aset statis, dan jaga payload JSON tetap ramping.
- **Pertahankan `Cari` Tradisional:** Pencarian katalog klasik tetap utuh; fitur chatbot AI berjalan terpisah.
