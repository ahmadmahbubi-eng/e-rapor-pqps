# Panduan Deployment Produksi — E-RAPOR PQPS v1.2.0

Panduan ini menjelaskan cara men-deploy **E-RAPOR PQPS v1.2.0** secara mandiri dan permanen menggunakan **GitHub + Supabase PostgreSQL + Vercel** tanpa bergantung pada Google AI Studio.

---

## 1. Persiapan Akun Lembaga

Gunakan akun milik resmi **Pondok Qur'an Para Sahabat** (bukan akun pribadi pembuat pertama):
1. **GitHub** (untuk menyimpan source code repository).
2. **Supabase** (untuk database PostgreSQL & Realtime Broadcast).
3. **Vercel** (untuk hosting frontend React + backend Express Serverless).

---

## 2. Siapkan Database di Supabase

1. Buat proyek baru di Supabase (pilih region terdekat, misal **Singapore / `ap-southeast-1`**).
2. Buka **SQL Editor** di Supabase Dashboard, lalu jalankan migrasi secara berurutan:
   - `supabase/migrations/001_initial_erapor_pqps.sql`
   - `supabase/migrations/002_v1_2_0_production_upgrade.sql`
3. Ambil **Connection String (Transaction Pooler, port `6543`)** dari **Project Settings → Database → Connection String**.
4. *(Opsional namun disarankan)* Ambil **Project URL** dan **anon / publishable key** dari **Project Settings → API** untuk sinkronisasi real-time antar guru.

---

## 3. Deploy ke Vercel

1. Push source code ke repository GitHub resmi pondok.
2. Buka **Vercel → Add New Project → Import** repository tersebut.
3. Konfigurasi build otomatis terbaca dari `vercel.json` dan `package.json`:
   - Build Command: `npm run build`
   - Output Directory: `dist`
   - API Serverless: `api/index.ts` (seluruh rute `/api/*` diarahkan otomatis)
4. Tambahkan **Environment Variables** di Vercel (lihat `.env.example`):
   - `APP_URL` = `https://domain-pondok-anda.vercel.app`
   - `DATABASE_URL` = connection string Supabase Transaction Pooler (`port 6543`, `?sslmode=require`)
   - `SESSION_SECRET` = string acak minimal 32 karakter (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
   - `INITIAL_ADMIN_PASSWORD` = kata sandi awal Administrator resmi (minimal 8 karakter; hapus setelah akun aktif)
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` *(untuk real-time)*
   - `NODE_ENV` = `production`
5. Klik **Deploy**.

---

## 4. Aktivasi Otomatis Akun Administrator Resmi Pondok

Saat database produksi pertama kali aktif dengan `INITIAL_ADMIN_PASSWORD` terpasang:
1. Aplikasi otomatis membuat akun **Administrator PQPS** (`sekolahquranparasahabat@gmail.com`) dengan hashing `scrypt` + salt unik, hak akses penuh, dan status aktif.
2. Setelah akun terbentuk, proses bootstrap otomatis **dikunci permanen** (`official_admin_bootstrapped = true`) sehingga pembaruan aplikasi atau deploy ulang tidak akan membuat akun ganda maupun mereset kata sandi.
3. Buka aplikasi → pilih **Masuk sebagai Admin** → login menggunakan email resmi dan kata sandi awal.
4. Segera **hapus** variabel `INITIAL_ADMIN_PASSWORD` dari Vercel Environment Variables jika sudah tidak diperlukan.
5. Ubah email atau kata sandi kapan saja melalui **Pengaturan → Pengaturan Akun**, dan tambahkan administrator cadangan untuk regenerasi pengurus melalui **Pengaturan → Pengaturan Lanjutan → Kelola Admin**.

---

## 5. Verifikasi Pasca-Deployment

- Cek `GET /api/health` mengembalikan `status: "ok"` dan `version: "1.2.0"`.
- Pastikan tidak ada data dummy di halaman Beranda/Santri/Guru.
- Pastikan aplikasi dapat diinstal sebagai **PWA** pada HP Android (Chrome → *Install App*) dan iPhone/iPad (Safari → *Add to Home Screen*) karena berjalan di HTTPS Vercel.
- Lakukan uji unduh 3 template Excel, uji login guru via kode aktivasi & PIN, dan uji unduh PDF/Word/Excel F4.
