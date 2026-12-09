# Panduan Serah Terima Kepengurusan (Handover Guide) — E-RAPOR PQPS v1.2.0

**E-RAPOR PQPS** adalah aset digital milik lembaga **Pondok Qur'an Para Sahabat** yang dirancang agar dapat terus dipakai dan diwariskan lintas generasi pengurus tanpa bergantung pada pembuat pertama.

---

## 1. Daftar Aset yang Wajib Diserahterimakan

Saat terjadi pergantian Admin, Operator Akademik, atau Pengurus Pondok, pastikan 5 aset berikut diserahterimakan secara resmi:

1. **Akun Admin Pondok di Aplikasi E-RAPOR PQPS**
   - Pastikan selalu ada minimal **2 akun Admin aktif** (misal: Pimpinan Pondok & Kepala Bagian Akademik/Operator).
   - Tambahkan akun pengurus baru terlebih dahulu di **Pengaturan → Pengaturan Lanjutan → Kelola Admin**, uji loginnya, baru kemudian nonaktifkan akun pengurus lama.
2. **Akses Repository Source Code (GitHub)**
   - Pastikan akun resmi lembaga menjadi *Owner* pada repository GitHub.
3. **Akses Database (Supabase Dashboard)**
   - Pastikan email resmi pondok terdaftar sebagai *Owner* organisasi Supabase dan catat lokasi penyimpanan password database secara aman di brankas/dokumen rahasia kantor pondok.
4. **Akses Hosting & Domain (Vercel Dashboard)**
   - Pastikan akun resmi pondok memegang akses *Owner* proyek Vercel beserta daftar Environment Variables (jangan pernah simpan nilai rahasia di file publik).
5. **Arsip Backup Rutin & Rapor Final**
   - Serahkan folder arsip file `Backup_ERAPOR_PQPS_*.json` (SHA-256) serta arsip PDF/Word/Excel rapor tiap semester.

---

## 2. Daftar Periksa Serah Terima (Checklist)

- [ ] Akun Admin pengurus baru sudah dibuat dan berhasil login.
- [ ] Kata sandi Admin baru sudah diganti sendiri oleh pengurus baru.
- [ ] Akun Admin pengurus lama yang sudah tidak bertugas telah dinonaktifkan (tercatat di Audit Log).
- [ ] Backup JSON terbaru (SHA-256) sudah diunduh dan diuji validasinya.
- [ ] Pengurus baru sudah memahami alur: Tahun Ajaran → Template Excel Santri/Guru → Kode Aktivasi PIN Guru → Input Nilai → Finalisasi → Unduh PDF/Word/Excel F4.
- [ ] Akses GitHub, Supabase, dan Vercel sudah dialihkan ke email resmi lembaga dan password/token sensitif diperbarui bila perlu.

---

## 3. Catatan Keberlanjutan

- Aplikasi ini **tidak membutuhkan** akun Google AI Studio, API Gemini, atau langganan layanan AI apa pun untuk beroperasi.
- Seluruh dokumen teknis dan operasional tersedia langsung di dalam repository ini (`README.md`, `ADMIN_GUIDE.md`, `TEACHER_GUIDE.md`, `DEPLOYMENT_GUIDE.md`, `DATABASE_GUIDE.md`, `BACKUP_RESTORE_GUIDE.md`, `TROUBLESHOOTING.md`, `AGENTS.md`).
