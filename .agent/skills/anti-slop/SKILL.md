---
name: anti-slop
description: Jaga kode JS/CSS/Node tetap bersih, modular, bebas duplikasi, dan mudah dirawat di Pustaka Jaringan.
---
# Anti-Slop — Kode Bersih & Modular

- Jangan duplikasi logika; ekstrak helper bersama atau parameterisasi perbedaan.
- Fungsi kecil, single-purpose, nesting dangkal, gunakan early return.
- Selalu jalankan validasi sintaks (`node --check`) dan cek keseimbangan CSS sebelum commit.
- Pertahankan komentar/docstring existing yang tidak terkait perubahan; tulis komentar hanya untuk *why*, bukan *what*.
- Tidak ada dead code, unused import, atau fallback/workaround rapuh yang menyembunyikan bug.
