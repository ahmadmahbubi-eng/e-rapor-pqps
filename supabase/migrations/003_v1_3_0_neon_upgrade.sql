-- =============================================================================
-- E-RAPOR PQPS v1.3.0 — Migrasi Aditif Aman untuk Neon PostgreSQL
-- =============================================================================
-- PRINSIP KEAMANAN:
--   1. 100% ADITIF & IDEMPOTEN (boleh dijalankan ulang tanpa error).
--   2. TIDAK PERNAH menghapus, mereset, atau menimpa data produksi yang sudah ada
--      (70 santri, 26 guru, 11 kelas, 16 mapel, PIN guru aktif, nilai, rapor).
--   3. Kompatibel penuh dengan Neon PostgreSQL & PostgreSQL 15/16/17 standar.
-- =============================================================================

-- 1. Kolom izin pembuatan PIN per guru (override saat masa aktivasi global ditutup)
ALTER TABLE teachers
  ADD COLUMN IF NOT EXISTS allow_pin_setup BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Tabel cadangan snapshot penuh otomatis sebelum hapus massal / ganti daftar Excel
CREATE TABLE IF NOT EXISTS system_backups (
  id SERIAL PRIMARY KEY,
  backup_type TEXT NOT NULL DEFAULT 'pre_bulk_delete',
  actor_profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL,
  schema_version TEXT NOT NULL DEFAULT '1.3',
  checksum TEXT NOT NULL,
  counts_json TEXT NOT NULL DEFAULT '{}',
  payload_json TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- 3. Indeks performa untuk filter massal, pengecekan riwayat nilai/rapor, dan tabel guru/santri
CREATE INDEX IF NOT EXISTS idx_students_status_gender_class
  ON students (status, gender, current_class_id);

CREATE INDEX IF NOT EXISTS idx_teachers_active_profile
  ON teachers (is_active, profile_id);

CREATE INDEX IF NOT EXISTS idx_report_cards_student_locked
  ON report_cards (student_id, is_locked);

CREATE INDEX IF NOT EXISTS idx_system_backups_created_at
  ON system_backups (created_at DESC);

-- 4. Pastikan pengaturan global masa pembuatan PIN guru tersedia tanpa menimpa pengaturan lama
INSERT INTO settings (key, value_json, updated_at)
VALUES ('teacherPinActivationOpen', 'true', NOW())
ON CONFLICT (key) DO NOTHING;

-- Selesai. Seluruh data produksi, akun admin, dan PIN guru aktif tetap utuh 100%.
