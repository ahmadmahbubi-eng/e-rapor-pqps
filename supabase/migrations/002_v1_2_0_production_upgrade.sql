-- E-RAPOR PQPS v1.2.0 — Additive Production Upgrade Migration
-- Aman dijalankan berulang kali (idempoten). Tidak menghapus kolom arsip nism/nisn.

-- 1. Kolom keamanan PIN dan status aktivasi akun pada profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS must_change_pin BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS pin_set_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS activated_at TIMESTAMP,
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP;

-- 2. Kolom jenis kelamin pada teachers
ALTER TABLE public.teachers
  ADD COLUMN IF NOT EXISTS gender TEXT NOT NULL DEFAULT 'L';

-- 3. Kolom pemisahan kelompok santri (L/P) pada classes
ALTER TABLE public.classes
  ADD COLUMN IF NOT EXISTS gender_group TEXT NOT NULL DEFAULT 'L';

CREATE INDEX IF NOT EXISTS idx_classes_name_gender_year
  ON public.classes (name, gender_group, academic_year_id);

-- 4. Identitas tunggal NIS pada students (TEXT agar nol di awal & alfanumerik aman)
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS nis TEXT;

CREATE INDEX IF NOT EXISTS idx_students_nis
  ON public.students (nis);

-- Backfill aman dari data lama nism/nisn tanpa menghapus kolom lama
UPDATE public.students
SET nis = COALESCE(NULLIF(TRIM(nism), ''), NULLIF(TRIM(nisn), ''))
WHERE (nis IS NULL OR TRIM(nis) = '')
  AND (COALESCE(NULLIF(TRIM(nism), ''), NULLIF(TRIM(nisn), '')) IS NOT NULL);

-- 5. Tabel sesi login sisi server yang dapat dicabut (revoke)
CREATE TABLE IF NOT EXISTS public.user_sessions (
  id TEXT PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_scope TEXT NOT NULL DEFAULT 'teacher',
  remember_device BOOLEAN NOT NULL DEFAULT TRUE,
  user_agent TEXT DEFAULT '',
  expires_at TIMESTAMP NOT NULL,
  revoked_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_profile
  ON public.user_sessions (profile_id);

CREATE INDEX IF NOT EXISTS idx_user_sessions_expires
  ON public.user_sessions (expires_at);

-- 6. Tabel kode aktivasi sekali pakai untuk guru (hash SHA-256, bukan plaintext)
CREATE TABLE IF NOT EXISTS public.teacher_activation_codes (
  id SERIAL PRIMARY KEY,
  teacher_id INTEGER NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  code_hint TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMP NOT NULL,
  used_at TIMESTAMP,
  created_by_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_teacher_activation_teacher
  ON public.teacher_activation_codes (teacher_id);

-- 7. Row Level Security untuk tabel baru (konsisten dengan kebijakan Supabase)
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_activation_codes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_sessions' AND policyname = 'deny_anon_user_sessions'
  ) THEN
    CREATE POLICY deny_anon_user_sessions ON public.user_sessions
      FOR ALL USING (false) WITH CHECK (false);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'teacher_activation_codes' AND policyname = 'deny_anon_teacher_activation_codes'
  ) THEN
    CREATE POLICY deny_anon_teacher_activation_codes ON public.teacher_activation_codes
      FOR ALL USING (false) WITH CHECK (false);
  END IF;
END $$;
