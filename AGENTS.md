# AGENTS.md — Panduan Arsitektur & Pengembangan E-RAPOR PQPS v1.2.0

Dokumen ini ditujukan untuk pengembang berikutnya yang merawat atau mengembangkan **E-RAPOR PQPS** (*Pondok Qur'an Para Sahabat*).

---

## 1. Prinsip Arsitektur

1. **Mandiri & Standar Terbuka**: Hanya menggunakan React, TypeScript, Express, Drizzle ORM, PostgreSQL, Tailwind CSS, `jspdf`, `docx`, `exceljs`, `xlsx`, dan `jszip`. Tidak ada ketergantungan pada AI API berbayar, Firebase, atau layanan tertutup.
2. **Nol Data Dummy & Nol Mode Demo**: `src/server/seed.ts` hanya menyemai metadata minimal pondok (16 mapel, 4 kategori nilai, 4 template capaian, pengaturan default) bila tabel kosong. Tidak ada seeding santri/guru fiktif.
3. **Satu Identitas Santri (`NIS`)**: Gunakan `getStudentNis()` dari `src/shared/academic.ts`. Selalu simpan dan ekspor `nis` sebagai string teks (`@` di Excel). Kolom legacy `nism`/`nisn` di PostgreSQL dipertahankan hanya untuk arsip historis.
4. **Dua Peran UI (`ADMIN` & `GURU`)**:
   - Di database, akun Admin resmi memakai role `super_admin` dan/atau `admin` (`isSessionAdmin()` menyatukan keduanya di backend).
   - Guru tidak perlu beralih peran secara manual: `session.homeroomClassIds` otomatis mengaktifkan fitur Wali Kelas pada kelas perwaliannya.

---

## 2. Struktur Direktori Utama

- `api/index.ts` — Entrypoint Vercel Serverless Functions.
- `server.ts` — Server lokal Node.js/Express + WebSocket dev (port 3000).
- `src/db/schema.ts` — Skema Drizzle PostgreSQL (24 tabel termasuk `user_sessions` dan `teacher_activation_codes`).
- `supabase/migrations/` — Migrasi SQL standar (`001_initial_erapor_pqps.sql`, `002_v1_2_0_production_upgrade.sql`).
- `src/shared/` — Tipe DTO (`types.ts`) dan helper akademik + penamaan file rapor (`academic.ts`).
- `src/server/`:
  - `auth.ts` — Hashing `scrypt`, HMAC + revocable `user_sessions`, middleware RBAC, rate-limit brute force.
  - `routes-core.ts` — Auth (Admin, Teacher PIN, Aktivasi, Sesi), Master Data, Santri, Guru, Kelas, Penugasan, Impor Excel.
  - `routes-academic.ts` — Nilai, Capaian Kompetensi, Ranking, Catatan Wali Kelas, Kenaikan Kelas, Finalisasi & Snapshot Rapor, Bulk Full Reports.
  - `routes-governance.ts` — Pengaturan, Versioning Format Rapor, Kelola Admin, Backup/Restore SHA-256, Kesehatan Sistem.
- `src/lib/`:
  - `excelTemplates.ts` — Generator 3 template `.xlsx` (ExcelJS) dengan sheet petunjuk & dropdown.
  - `excelUtils.ts` — Parser impor fleksibel & ekspor rekap Excel.
  - `pdfGenerator.ts` — Generator PDF F4 (`jspdf`, 210 × 330 mm).
  - `wordReportGenerator.ts` — Generator Word F4 (`.docx` + `.zip` via `docx` & `jszip`).
  - `excelReportGenerator.ts` — Generator Excel F4 siap cetak (`.xlsx` + `.zip` via `exceljs` & `jszip`).
- `src/components/` — Seluruh tampilan React modular (`LoginView`, `DashboardView`, `StudentsView`, `TeachersView`, `ClassesSubjectsView`, `GradeInputView`, `ReportsCenterView`, `ReportSheetF4`, `SettingsView`, dll.).

---

## 3. Aturan Keamanan Wajib

- **Jangan pernah** menyimpan PIN/kata sandi mentah di `localStorage`, `sessionStorage`, `IndexedDB`, log, atau ekspor Excel/JSON.
- **Jangan pernah** mengekspos nomor HP, email, atau hash PIN pada endpoint publik `GET /api/public/teachers`.
- Setiap aksi administratif sensitif (reset PIN, kode aktivasi, cabut sesi, buka kunci rapor, ubah admin, backup/restore) wajib tercatat di `audit_logs`.
- Selalu jaga proteksi agar Admin aktif terakhir tidak dapat dinonaktifkan.

---

## 4. Perintah Verifikasi

```bash
npm run lint    # Cek TypeScript tanpa emit
npm run build   # Build produksi Vite
```
