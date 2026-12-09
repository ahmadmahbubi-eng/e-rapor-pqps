# Panduan Database — E-RAPOR PQPS v1.2.0

E-RAPOR PQPS menggunakan **PostgreSQL** standar dengan **Drizzle ORM** (`src/db/schema.ts`), kompatibel penuh dengan **Supabase PostgreSQL**, Cloud SQL, maupun PostgreSQL mandiri.

---

## 1. File Migrasi SQL

Seluruh skema tersimpan rapi di folder `supabase/migrations/`:
1. `001_initial_erapor_pqps.sql` — 22 tabel inti akademik, pengaturan, audit log, dan RLS dasar.
2. `002_v1_2_0_production_upgrade.sql` — Pembaruan aditif v1.2.0 (aman untuk database yang sudah berjalan, tidak menghapus data lama):
   - Menambahkan `students.nis TEXT` (+ index) sebagai identitas tunggal santri.
   - Menambahkan `classes.gender_group VARCHAR(1)` (`'L'` / `'P'`) untuk pemisahan kelas Laki-laki dan Perempuan.
   - Menambahkan `teachers.gender VARCHAR(1)`.
   - Menambahkan `profiles.must_change_pin`, `pin_set_at`, `activated_at`, `last_login_at`.
   - Menambahkan tabel **`user_sessions`** (sesi revocable untuk fitur *Ingat Saya di Perangkat Ini*).
   - Menambahkan tabel **`teacher_activation_codes`** (kode aktivasi sekali pakai + masa berlaku).

---

## 2. Daftar 24 Tabel Database

| Kelompok | Tabel | Fungsi |
|---|---|---|
| **Autentikasi & Sesi** | `profiles`, `user_roles`, `user_sessions`, `teacher_activation_codes` | Akun Admin & Guru, hash sandi/PIN (`scrypt`), sesi perangkat revocable, kode aktivasi sekali pakai |
| **Akademik Inti** | `academic_years`, `semesters`, `classes`, `students`, `student_class_history` | Tahun ajaran, semester 1 & 2, kelas terpisah L/P, biodata santri (`nis`), riwayat kelas tahunan |
| **Guru & Kurikulum** | `teachers`, `subjects`, `class_subjects`, `teacher_assignments` | Data ustadz/ustadzah, 16+ mapel pondok, mapel per kelas, penugasan wali kelas & guru mapel |
| **Penilaian & Rapor** | `grade_categories`, `competency_templates`, `grades`, `homeroom_notes`, `rankings`, `promotions`, `report_cards`, `report_card_versions` | Predikat, template capaian, nilai & capaian manual/otomatis, catatan wali kelas, ranking otomatis/manual, keputusan kenaikan kelas, status & snapshot rapor terkunci |
| **Sistem & Audit** | `app_settings`, `audit_logs`, `import_logs` | Identitas lembaga, format rapor & versioning, durasi sesi, audit log, riwayat impor |

---

## 3. Keamanan Database & RBAC

- Koneksi backend menggunakan **Drizzle ORM** dengan parameterized query (tahan SQL Injection).
- **Koneksi Pooler Serverless**: `src/db/index.ts` mengatur `prepare: false` dan pool kecil agar optimal pada Supabase Transaction Pooler (`port 6543`) di Vercel Serverless.
- **Catatan RLS**: Koneksi backend server memakai role koneksi database yang memiliki akses server-side; oleh karena itu seluruh penegakan izin (RBAC Admin vs Wali Kelas vs Guru Mapel, pembatasan akses per kelas/mapel, pemblokiran guru nonaktif, dan validasi sesi `user_sessions`) ditegakkan secara ketat di lapisan Express middleware (`src/server/auth.ts`) pada setiap endpoint API.
- **Hash Kredensial**: Kata sandi Admin, PIN Guru, token sesi, dan kode aktivasi **tidak pernah disimpan dalam teks mentah** — seluruhnya di-hash secara kriptografis (`scrypt` / `SHA-256`).
