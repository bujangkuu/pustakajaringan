---
name: webapp-testing
description: Checklist uji responsivitas mobile/tablet/desktop, zero horizontal overflow, dan pencegahan tabrakan elemen UI di pusjar.id.
---
# Webapp Testing — Responsivitas & Layar (`pusjar.id`)

- **Zero Horizontal Overflow:** Uji di mobile (`375px–430px`), tablet (`768px–1360px`), dan desktop (`1280px+`).
- **Posisi Elemen Mengambang:** Tombol/drawer chatbot AI (`z-40`, `max-w-[calc(100vw-1.5rem)]`) dan popup kontrol tidak boleh menabrak bottom navigation bar maupun widget pemutar audio di pojok kiri bawah (`bottom-[4.75rem]` di mobile).
- **Uji Alur Fallback & Error:** Verifikasi fallback lokal chatbot saat API timeout/`429`, serta tampilnya `ZineErrorAlert` dengan tombol `COBA LAGI` dan `ZineServerLoadingModal`.
