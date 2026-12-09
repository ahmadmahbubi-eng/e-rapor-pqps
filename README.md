# E-RAPOR PQPS v1.2.0 (Production Ready)

**Sistem Informasi Rapor Santri Pondok Qur'an Para Sahabat**  
Motto: *“Mencintai Allah dan Rasul Sekokoh Para Sahabat”*

E-RAPOR PQPS adalah aset digital lembaga yang ringan, cepat, aman, mudah digunakan melalui HP maupun laptop, dan sepenuhnya mandiri dari Google AI Studio maupun layanan AI berbayar.

---

## Fitur Utama v1.2.0

1. **Nol Data Dummy & Nol Mode Demo**: Database operasional bersih sejak awal (hanya memuat Admin Pondok resmi, 16 mata pelajaran pondok, rentang predikat, template capaian, dan pengaturan lembaga).
2. **Dua Peran Utama yang Sederhana (`ADMIN` & `GURU`)**:
   - **Admin Pondok**: mengendalikan seluruh aplikasi melalui 7 menu utama (`Beranda`, `Data Santri`, `Data Guru`, `Kelas & Mapel`, `Input Nilai`, `Rapor Santri`, `Pengaturan`).
   - **Guru (Ustadz/Ustadzah)**: tampilan sangat ringkas maksimal 3 menu (`Beranda`, `Input Nilai`, `Rapor Santri`). Hak **Wali Kelas** (ranking, catatan wali kelas, kenaikan kelas Semester 2, finalisasi, cetak/unduh rapor) aktif otomatis sesuai kelas perwalian.
3. **Login Guru Tanpa Email (Nama + PIN Pribadi + Kode Aktivasi)**:
   - Guru cukup memilih namanya sendiri, memasukkan kode aktivasi sekali pakai dari Admin, dan membuat PIN pribadi minimal 6 karakter.
   - Mendukung **Ingat Saya di Perangkat Ini** berbasis sesi server yang dapat dicabut (*revocable session*, default 30 hari) tanpa pernah menyimpan PIN mentah di browser.
4. **Identitas Tunggal Santri (`NIS`)**:
   - Seluruh form, pencarian, template Excel, nilai, ranking, rapor, PDF, Word, Excel, dan cetak hanya memakai satu nomor identitas: **NIS** (format teks `@` menjaga angka nol di depan, kode alfanumerik, dan digit panjang).
5. **Pemisahan Santri Laki-laki & Perempuan**:
   - Dua tab besar **SANTRI LAKI-LAKI** dan **SANTRI PEREMPUAN** tersedia di Data Santri, Kelas, Input Nilai, Ranking, Catatan Wali Kelas, Kenaikan Kelas, serta Pusat Rapor & Unduh Massal.
   - Impor Excel santri otomatis membuat kelas terpisah berdasarkan nama kelas dan jenis kelamin.
6. **3 Template Excel Siap Pakai (ExcelJS)**:
   - `TEMPLATE_DATA_SANTRI_PQPS.xlsx`
   - `TEMPLATE_DATA_GURU_PQPS.xlsx`
   - `TEMPLATE_PENUGASAN_GURU_PQPS.xlsx`
   - Dilengkapi sheet `PETUNJUK PENGISIAN`, validasi dropdown, dan format teks `@` pada kolom NIS & WhatsApp.
7. **3 Format Unduh Rapor Asli + Cetak Langsung F4**:
   - **PDF (`.pdf`)** ukuran F4 (210 × 330 mm), 1 halaman utuh per santri, satuan & gabungan massal.
   - **Word (`.docx`)** format OOXML asli dapat diedit (F4 portrait), satuan, gabungan massal, atau paket `.zip` per santri.
   - **Excel (`.xlsx`)** siap cetak F4 portrait `fitToPage 1x1`, satuan, workbook multi-sheet, atau paket `.zip` per santri.
   - **Cetak Langsung** melalui browser dengan tata letak `@media print` bersih khusus lembar rapor F4.

---

## Teknologi Standar & Mandiri

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, PWA (Installable di Android, iOS, Windows, macOS).
- **Backend**: Express + TypeScript (mendukung Node.js lokal & Vercel Serverless Functions `api/index.ts`).
- **Database**: PostgreSQL (Supabase / Cloud SQL / Postgres lokal) + Drizzle ORM (24 tabel).
- **Dokumen**: `jspdf` (PDF F4), `docx` (Word `.docx`), `exceljs` (Template & Rapor Excel `.xlsx`), `xlsx` (parser fleksibel), `jszip` (paket `.zip`).
- **Sinkronisasi**: Supabase Realtime Broadcast (Vercel) + WebSocket lokal (dev).

---

## Menjalankan Secara Lokal

```bash
# 1. Pasang dependensi
npm install

# 2. Salin konfigurasi lingkungan
cp .env.example .env
# Edit .env dan isi DATABASE_URL serta SESSION_SECRET

# 3. Jalankan migrasi SQL di PostgreSQL
# Jalankan file:
# - supabase/migrations/001_initial_erapor_pqps.sql
# - supabase/migrations/002_v1_2_0_production_upgrade.sql

# 4. Jalankan server pengembangan (port 3000)
npm run dev

# 5. Build produksi
npm run build
```

---

## Dokumentasi Lengkap

- `ADMIN_GUIDE.md` — Panduan lengkap operasional Admin Pondok.
- `TEACHER_GUIDE.md` — Panduan singkat Ustadz & Ustadzah (login PIN, nilai, rapor).
- `DEPLOYMENT_GUIDE.md` — Panduan deployment GitHub + Supabase + Vercel.
- `DATABASE_GUIDE.md` — Struktur 24 tabel PostgreSQL & migrasi.
- `BACKUP_RESTORE_GUIDE.md` — Prosedur cadangan JSON SHA-256 & pemulihan.
- `TROUBLESHOOTING.md` — Solusi cepat kendala operasional.
- `HANDOVER_GUIDE.md` — Panduan serah terima lintas generasi pengurus pondok.
- `AGENTS.md` — Catatan arsitektur & konvensi teknis untuk pengembang berikutnya.
- `CHANGELOG.md` — Riwayat perubahan versi.
