# Panduan Deployment & Pembaruan Produksi — E-RAPOR PQPS v1.3.0

Panduan ini menjelaskan cara memperbarui instalasi produksi **E-RAPOR PQPS** yang sudah berjalan di **GitHub + Neon PostgreSQL + Vercel** (`https://erapor.pqparasahabat.my.id`) maupun menyiapkan instalasi baru secara mandiri tanpa bergantung pada Google AI Studio.

> **PRINSIP KESELAMATAN DATA PRODUKSI**
> Migrasi `v1.3.0` bersifat **100% aditif dan idempoten** (`ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`). Tidak ada perintah `DROP TABLE`, `TRUNCATE`, atau reset data. Seluruh data santri, guru, kelas, nilai, rapor, dan akun Administrator yang sudah ada di Neon PostgreSQL tetap utuh.

---

## A. Prosedur Upgrade Aman Produksi (v1.2.0 → v1.3.0 di Neon + Vercel)

### Langkah 1: Backup Data Produksi Terlebih Dahulu (WAJIB)
1. Login ke `https://erapor.pqparasahabat.my.id` sebagai Administrator Pondok.
2. Buka **Pengaturan → Pengaturan Lanjutan → Backup, Sesi & PWA**.
3. Klik **Unduh Backup JSON (SHA-256)** dan simpan file cadangan tersebut di komputer/Google Drive resmi pondok.
4. *(Sangat disarankan di Neon)* Buat **Neon Branch** sementara dari branch `main` (misal `test-v130`) di Dashboard Neon untuk menguji SQL migrasi terlebih dahulu sebelum menjalankannya di branch produksi.

### Langkah 2: Jalankan Migrasi SQL v1.3.0 di Neon SQL Editor
1. Buka **Neon Console** → pilih proyek database E-RAPOR PQPS → buka **SQL Editor**.
2. Salin seluruh isi file:
   ```text
   supabase/migrations/003_v1_3_0_neon_upgrade.sql
   ```
3. Jalankan (*Run*) pada branch produksi.
4. Pastikan eksekusi selesai tanpa error. Migrasi ini hanya menambahkan:
   - Kolom `teachers.allow_pin_setup BOOLEAN NOT NULL DEFAULT true`
   - Tabel `system_backups` untuk menyimpan snapshot cadangan otomatis sebelum hapus massal / impor ganti daftar aktif
   - Indeks performa `idx_students_status_gender_class` dan `idx_system_backups_created_at`
   - Kunci pengaturan default `teacher_pin_activation_open = 'true'` (hanya jika belum ada)
   - Pembaruan `app_version` ke `1.3.0`

### Langkah 3: Push Kode Terbaru ke GitHub & Deploy ke Vercel
1. Pastikan seluruh perubahan `v1.3.0` sudah di-commit dan di-push ke repository GitHub resmi pondok.
2. Vercel otomatis memicu build produksi dari `vercel.json` dan `package.json`:
   - Build Command: `npm run build`
   - Output Directory: `dist`
   - Serverless API: `api/index.ts` (semua rute `/api/*` diarahkan otomatis)
3. Verifikasi Environment Variables di Vercel **tidak berubah** dan tetap berisi:
   - `APP_URL` = `https://erapor.pqparasahabat.my.id`
   - `DATABASE_URL` = connection string Neon PostgreSQL (`?sslmode=require`)
   - `SESSION_SECRET` = kunci acak minimal 32 karakter
   - `NODE_ENV` = `production`
   - *(Pastikan `INITIAL_ADMIN_PASSWORD` sudah dihapus dari Vercel bila akun Administrator resmi sudah aktif.)*

### Langkah 4: Verifikasi Pasca-Deploy di Produksi
1. Cek `https://erapor.pqparasahabat.my.id/api/health` → pastikan `status: "ok"` dan `version: "1.3.0"`.
2. Login sebagai Administrator dan pastikan seluruh **data santri, guru, kelas, mapel, dan nilai eksisting tetap utuh**.
3. Buka **Data Guru** → cek panel **Masa Pembuatan PIN Guru** (terbuka saat masa aktivasi guru, dan dapat ditutup kapan saja setelah semua guru selesai membuat PIN).
4. Uji **Instal Aplikasi (PWA)** pada HP Android (Chrome), iPhone/iPad (Safari), dan Laptop (Chrome/Edge).

---

## B. Instalasi Baru dari Awal (Jika Memulai Database Kosong)

1. Buat database PostgreSQL baru di **Neon** (atau Supabase).
2. Jalankan migrasi SQL secara berurutan di SQL Editor:
   - `supabase/migrations/001_initial_erapor_pqps.sql`
   - `supabase/migrations/002_v1_2_0_production_upgrade.sql`
   - `supabase/migrations/003_v1_3_0_neon_upgrade.sql`
3. Pasang Environment Variables di Vercel (`APP_URL`, `DATABASE_URL`, `SESSION_SECRET`, `INITIAL_ADMIN_PASSWORD`, `NODE_ENV=production`) lalu deploy.
4. Setelah akun Administrator resmi (`sekolahquranparasahabat@gmail.com`) terbentuk otomatis, segera hapus `INITIAL_ADMIN_PASSWORD` dari Vercel Environment Variables.
