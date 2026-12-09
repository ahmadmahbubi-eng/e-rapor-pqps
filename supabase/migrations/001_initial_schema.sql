-- ============================================================================
-- E-RAPOR PQPS — Supabase PostgreSQL Production Migration (22 Tabel + RLS + Realtime)
-- Pondok Qur'an Para Sahabat ("Mencintai Allah dan Rasul Sekokoh Para Sahabat")
--
-- Kompatibel dengan: Supabase PostgreSQL 15 / 16 / 17 & Drizzle ORM (src/db/schema.ts)
-- Idempoten: Aman dijalankan ulang di Supabase SQL Editor tanpa error duplikasi.
-- ============================================================================

-- 1. CORE & ACADEMIC TABLES (22 TABEL — 100% SELAMA DENGAN src/db/schema.ts)

-- 1.1 profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id SERIAL PRIMARY KEY,
  uid TEXT UNIQUE,
  username TEXT UNIQUE,
  email TEXT,
  password_hash TEXT,
  full_name TEXT NOT NULL,
  phone TEXT,
  avatar_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles (email);

-- 1.2 user_roles
CREATE TABLE IF NOT EXISTS public.user_roles (
  id SERIAL PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin', 'teacher', 'homeroom')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_roles_profile_role ON public.user_roles (profile_id, role);

-- 1.3 teachers
CREATE TABLE IF NOT EXISTS public.teachers (
  id SERIAL PRIMARY KEY,
  profile_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  title TEXT DEFAULT '',
  teacher_code TEXT UNIQUE,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  username TEXT UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.4 academic_years
CREATE TABLE IF NOT EXISTS public.academic_years (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  start_date TEXT,
  end_date TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.5 semesters
CREATE TABLE IF NOT EXISTS public.semesters (
  id SERIAL PRIMARY KEY,
  academic_year_id INTEGER NOT NULL REFERENCES public.academic_years(id) ON DELETE CASCADE,
  number INTEGER NOT NULL CHECK (number IN (1, 2)),
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  is_grading_open BOOLEAN NOT NULL DEFAULT TRUE,
  report_date TEXT DEFAULT '29 Desember 2025',
  report_place TEXT DEFAULT 'Pondok Qur''an Para Sahabat',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_semesters_year_num ON public.semesters (academic_year_id, number);

-- 1.6 classes
CREATE TABLE IF NOT EXISTS public.classes (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  pesantren_level TEXT DEFAULT 'IV (Empat)',
  level_order INTEGER NOT NULL DEFAULT 1,
  academic_year_id INTEGER NOT NULL REFERENCES public.academic_years(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.7 subjects
CREATE TABLE IF NOT EXISTS public.subjects (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.8 class_subjects
CREATE TABLE IF NOT EXISTS public.class_subjects (
  id SERIAL PRIMARY KEY,
  class_id INTEGER NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  is_required BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 1,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_class_subjects ON public.class_subjects (class_id, subject_id);

-- 1.9 teacher_assignments
CREATE TABLE IF NOT EXISTS public.teacher_assignments (
  id SERIAL PRIMARY KEY,
  teacher_id INTEGER NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  academic_year_id INTEGER NOT NULL REFERENCES public.academic_years(id) ON DELETE CASCADE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_teacher_assignment
  ON public.teacher_assignments (teacher_id, class_id, subject_id, academic_year_id);

-- 1.10 homeroom_assignments
CREATE TABLE IF NOT EXISTS public.homeroom_assignments (
  id SERIAL PRIMARY KEY,
  teacher_id INTEGER NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  academic_year_id INTEGER NOT NULL REFERENCES public.academic_years(id) ON DELETE CASCADE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_homeroom_class_year
  ON public.homeroom_assignments (class_id, academic_year_id);

-- 1.11 students (NISM dan NISN disimpan sebagai TEXT agar angka nol di depan tidak hilang)
CREATE TABLE IF NOT EXISTS public.students (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  nism TEXT,
  nisn TEXT,
  gender TEXT NOT NULL DEFAULT 'L',
  birth_place TEXT DEFAULT '',
  birth_date TEXT DEFAULT '',
  current_class_id INTEGER REFERENCES public.classes(id) ON DELETE SET NULL,
  pesantren_class TEXT DEFAULT 'IV (Empat)',
  parent_name TEXT DEFAULT '',
  parent_whatsapp TEXT DEFAULT '',
  address TEXT DEFAULT '',
  photo_url TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'alumni')),
  entry_year INTEGER DEFAULT 2024,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_students_name ON public.students (full_name);
CREATE INDEX IF NOT EXISTS idx_students_nism ON public.students (nism);
CREATE INDEX IF NOT EXISTS idx_students_nisn ON public.students (nisn);

-- 1.12 student_enrollments
CREATE TABLE IF NOT EXISTS public.student_enrollments (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  academic_year_id INTEGER NOT NULL REFERENCES public.academic_years(id) ON DELETE CASCADE,
  pesantren_class TEXT DEFAULT 'IV (Empat)',
  status TEXT NOT NULL DEFAULT 'active',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_enrollment_year
  ON public.student_enrollments (student_id, academic_year_id);

-- 1.13 grade_categories
CREATE TABLE IF NOT EXISTS public.grade_categories (
  id SERIAL PRIMARY KEY,
  min_score INTEGER NOT NULL,
  max_score INTEGER NOT NULL,
  label TEXT NOT NULL,
  predicate_code TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 1
);

-- 1.14 competency_templates
CREATE TABLE IF NOT EXISTS public.competency_templates (
  id SERIAL PRIMARY KEY,
  subject_id INTEGER REFERENCES public.subjects(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES public.grade_categories(id) ON DELETE CASCADE,
  template_text TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 1.15 grades
CREATE TABLE IF NOT EXISTS public.grades (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  enrollment_id INTEGER REFERENCES public.student_enrollments(id) ON DELETE SET NULL,
  subject_id INTEGER NOT NULL REFERENCES public.subjects(id) ON DELETE RESTRICT,
  class_id INTEGER NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  semester_id INTEGER NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
  score INTEGER CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
  is_not_applicable BOOLEAN NOT NULL DEFAULT FALSE,
  predicate TEXT DEFAULT '',
  competency_text TEXT DEFAULT '',
  competency_method TEXT NOT NULL DEFAULT 'auto' CHECK (competency_method IN ('auto', 'manual', 'auto_edited')),
  advice TEXT DEFAULT '',
  entered_by_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_grades_student_subject_semester
  ON public.grades (student_id, subject_id, semester_id);
CREATE INDEX IF NOT EXISTS idx_grades_class_semester ON public.grades (class_id, semester_id);

-- 1.16 rankings
CREATE TABLE IF NOT EXISTS public.rankings (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  semester_id INTEGER NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
  average_score DOUBLE PRECISION,
  auto_rank INTEGER,
  manual_rank INTEGER,
  official_rank INTEGER,
  method TEXT NOT NULL DEFAULT 'auto' CHECK (method IN ('auto', 'manual', 'auto_edited')),
  total_participants INTEGER NOT NULL DEFAULT 0,
  prev_semester_rank INTEGER,
  prev_total_participants INTEGER,
  rank_delta INTEGER,
  progress_text TEXT DEFAULT '',
  manual_reason TEXT DEFAULT '',
  is_shared_rank BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_finalized BOOLEAN NOT NULL DEFAULT FALSE,
  needs_reverification BOOLEAN NOT NULL DEFAULT FALSE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_rankings_student_class_semester
  ON public.rankings (student_id, class_id, semester_id);

-- 1.17 homeroom_notes
CREATE TABLE IF NOT EXISTS public.homeroom_notes (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  semester_id INTEGER NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
  note_text TEXT NOT NULL DEFAULT '',
  updated_by_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_homeroom_notes_student_semester
  ON public.homeroom_notes (student_id, semester_id);

-- 1.18 promotion_decisions
CREATE TABLE IF NOT EXISTS public.promotion_decisions (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  semester_id INTEGER NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
  from_class_id INTEGER NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'belum_diputuskan'
    CHECK (status IN ('naik_kelas', 'tidak_naik', 'lulus', 'belum_diputuskan')),
  target_class_name TEXT DEFAULT '',
  target_class_id INTEGER REFERENCES public.classes(id) ON DELETE SET NULL,
  internal_reason TEXT DEFAULT '',
  report_note TEXT DEFAULT '',
  decided_by_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_approved BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_promoted_to_next_year BOOLEAN NOT NULL DEFAULT FALSE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_promotion_student_semester
  ON public.promotion_decisions (student_id, semester_id);

-- 1.19 report_cards
CREATE TABLE IF NOT EXISTS public.report_cards (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
  semester_id INTEGER NOT NULL REFERENCES public.semesters(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'belum_diisi'
    CHECK (status IN ('belum_diisi', 'dalam_pengisian', 'siap_diverifikasi', 'sudah_difinalisasi')),
  average_score DOUBLE PRECISION,
  completed_subjects INTEGER NOT NULL DEFAULT 0,
  total_subjects INTEGER NOT NULL DEFAULT 0,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  finalized_by_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  finalized_at TIMESTAMPTZ,
  unlocked_by_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  unlocked_at TIMESTAMPTZ,
  unlock_reason TEXT,
  needs_reverification BOOLEAN NOT NULL DEFAULT FALSE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_report_cards_student_semester
  ON public.report_cards (student_id, semester_id);

-- 1.20 report_versions
CREATE TABLE IF NOT EXISTS public.report_versions (
  id SERIAL PRIMARY KEY,
  report_card_id INTEGER NOT NULL REFERENCES public.report_cards(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL DEFAULT 1,
  snapshot_json TEXT NOT NULL,
  created_by_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1.21 audit_logs (Append-only)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id SERIAL PRIMARY KEY,
  actor_profile_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT DEFAULT '',
  summary TEXT NOT NULL,
  old_value_json TEXT,
  new_value_json TEXT,
  reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs (created_at);

-- 1.22 settings
CREATE TABLE IF NOT EXISTS public.settings (
  id SERIAL PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  value_json TEXT NOT NULL,
  updated_by_id INTEGER REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. HELPER FUNCTIONS FOR ROW LEVEL SECURITY (RLS)
CREATE OR REPLACE FUNCTION public.current_profile_id()
RETURNS INTEGER LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.profiles WHERE uid = auth.uid()::text LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.has_role(target_role TEXT)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.profile_id = public.current_profile_id()
      AND (ur.role = target_role OR (target_role = 'admin' AND ur.role = 'super_admin'))
  );
$$;

CREATE OR REPLACE FUNCTION public.is_homeroom_of(target_class_id INTEGER)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.homeroom_assignments ha
    JOIN public.teachers t ON t.id = ha.teacher_id
    WHERE t.profile_id = public.current_profile_id()
      AND ha.class_id = target_class_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_assigned_teacher(target_class_id INTEGER, target_subject_id INTEGER)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.teacher_assignments ta
    JOIN public.teachers t ON t.id = ta.teacher_id
    WHERE t.profile_id = public.current_profile_id()
      AND ta.class_id = target_class_id
      AND ta.subject_id = target_subject_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_teacher_of_class(target_class_id INTEGER)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.teacher_assignments ta
    JOIN public.teachers t ON t.id = ta.teacher_id
    WHERE t.profile_id = public.current_profile_id()
      AND ta.class_id = target_class_id
  );
$$;

CREATE OR REPLACE FUNCTION public.can_view_student(target_student_id INTEGER)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role('admin')
    OR EXISTS (
      SELECT 1 FROM public.student_enrollments se
      WHERE se.student_id = target_student_id
        AND (public.is_homeroom_of(se.class_id) OR public.is_teacher_of_class(se.class_id))
    )
    OR EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.id = target_student_id
        AND s.current_class_id IS NOT NULL
        AND (public.is_homeroom_of(s.current_class_id) OR public.is_teacher_of_class(s.current_class_id))
    );
$$;

-- 3. ENABLE ROW LEVEL SECURITY ON ALL 22 TABLES
-- Catatan: Role `anon` (kunci publik browser) TIDAK diberi kebijakan baca/tulis pada satu pun dari 22 tabel ini.
-- Sehingga akses PostgREST langsung dengan anon key selalu mengembalikan 0 baris (deny-by-default).
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.semesters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homeroom_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grade_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.competency_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rankings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homeroom_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promotion_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 4. COMPLETE IDEMPOTENT LEAST-PRIVILEGE RLS POLICIES (ALL 22 TABLES)

-- 4.1 Profiles & User Roles
DROP POLICY IF EXISTS "admin_all_profiles" ON public.profiles;
CREATE POLICY "admin_all_profiles" ON public.profiles FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "self_read_profile" ON public.profiles;
CREATE POLICY "self_read_profile" ON public.profiles FOR SELECT TO authenticated USING (id = public.current_profile_id());

DROP POLICY IF EXISTS "admin_all_user_roles" ON public.user_roles;
CREATE POLICY "admin_all_user_roles" ON public.user_roles FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "self_read_user_roles" ON public.user_roles;
CREATE POLICY "self_read_user_roles" ON public.user_roles FOR SELECT TO authenticated USING (profile_id = public.current_profile_id());

-- 4.2 Master Data & Settings (Authenticated read, Admin write)
DROP POLICY IF EXISTS "admin_all_settings" ON public.settings;
CREATE POLICY "admin_all_settings" ON public.settings FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "authenticated_read_settings" ON public.settings;
CREATE POLICY "authenticated_read_settings" ON public.settings FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "admin_all_academic_years" ON public.academic_years;
CREATE POLICY "admin_all_academic_years" ON public.academic_years FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "authenticated_read_academic_years" ON public.academic_years;
CREATE POLICY "authenticated_read_academic_years" ON public.academic_years FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "admin_all_semesters" ON public.semesters;
CREATE POLICY "admin_all_semesters" ON public.semesters FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "authenticated_read_semesters" ON public.semesters;
CREATE POLICY "authenticated_read_semesters" ON public.semesters FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "admin_all_classes" ON public.classes;
CREATE POLICY "admin_all_classes" ON public.classes FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "authenticated_read_classes" ON public.classes;
CREATE POLICY "authenticated_read_classes" ON public.classes FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "admin_all_subjects" ON public.subjects;
CREATE POLICY "admin_all_subjects" ON public.subjects FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "authenticated_read_subjects" ON public.subjects;
CREATE POLICY "authenticated_read_subjects" ON public.subjects FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "admin_all_class_subjects" ON public.class_subjects;
CREATE POLICY "admin_all_class_subjects" ON public.class_subjects FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "authenticated_read_class_subjects" ON public.class_subjects;
CREATE POLICY "authenticated_read_class_subjects" ON public.class_subjects FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "admin_all_grade_categories" ON public.grade_categories;
CREATE POLICY "admin_all_grade_categories" ON public.grade_categories FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "authenticated_read_grade_categories" ON public.grade_categories;
CREATE POLICY "authenticated_read_grade_categories" ON public.grade_categories FOR SELECT TO authenticated USING (TRUE);

DROP POLICY IF EXISTS "admin_all_competency_templates" ON public.competency_templates;
CREATE POLICY "admin_all_competency_templates" ON public.competency_templates FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "authenticated_read_competency_templates" ON public.competency_templates;
CREATE POLICY "authenticated_read_competency_templates" ON public.competency_templates FOR SELECT TO authenticated USING (TRUE);

-- 4.3 Teachers & Assignments (PII restricted to Admin or Self)
DROP POLICY IF EXISTS "admin_all_teachers" ON public.teachers;
CREATE POLICY "admin_all_teachers" ON public.teachers FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "self_read_teacher" ON public.teachers;
CREATE POLICY "self_read_teacher" ON public.teachers FOR SELECT TO authenticated USING (profile_id = public.current_profile_id());

DROP POLICY IF EXISTS "admin_all_teacher_assignments" ON public.teacher_assignments;
CREATE POLICY "admin_all_teacher_assignments" ON public.teacher_assignments FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "self_read_teacher_assignments" ON public.teacher_assignments;
CREATE POLICY "self_read_teacher_assignments" ON public.teacher_assignments FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.teachers t WHERE t.id = teacher_assignments.teacher_id AND t.profile_id = public.current_profile_id())
);

DROP POLICY IF EXISTS "admin_all_homeroom_assignments" ON public.homeroom_assignments;
CREATE POLICY "admin_all_homeroom_assignments" ON public.homeroom_assignments FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "authenticated_read_homeroom_assignments" ON public.homeroom_assignments;
CREATE POLICY "authenticated_read_homeroom_assignments" ON public.homeroom_assignments FOR SELECT TO authenticated USING (TRUE);

-- 4.4 Students & Enrollments (Scoped strictly to Admin, Homeroom of class, or Assigned Teacher of class)
DROP POLICY IF EXISTS "admin_all_students" ON public.students;
CREATE POLICY "admin_all_students" ON public.students FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "scoped_read_students" ON public.students;
CREATE POLICY "scoped_read_students" ON public.students FOR SELECT TO authenticated USING (public.can_view_student(id));

DROP POLICY IF EXISTS "admin_all_enrollments" ON public.student_enrollments;
CREATE POLICY "admin_all_enrollments" ON public.student_enrollments FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "scoped_read_enrollments" ON public.student_enrollments;
CREATE POLICY "scoped_read_enrollments" ON public.student_enrollments FOR SELECT TO authenticated USING (
  public.is_homeroom_of(class_id) OR public.is_teacher_of_class(class_id)
);

-- 4.5 Grades (Enforces role scope + report lock)
DROP POLICY IF EXISTS "admin_all_grades" ON public.grades;
CREATE POLICY "admin_all_grades" ON public.grades FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "homeroom_read_grades" ON public.grades;
CREATE POLICY "homeroom_read_grades" ON public.grades FOR SELECT TO authenticated USING (public.is_homeroom_of(class_id));
DROP POLICY IF EXISTS "homeroom_write_unlocked_grades" ON public.grades;
CREATE POLICY "homeroom_write_unlocked_grades" ON public.grades FOR INSERT TO authenticated WITH CHECK (public.is_homeroom_of(class_id) AND is_locked = FALSE);
DROP POLICY IF EXISTS "homeroom_update_unlocked_grades" ON public.grades;
CREATE POLICY "homeroom_update_unlocked_grades" ON public.grades FOR UPDATE TO authenticated
  USING (public.is_homeroom_of(class_id) AND is_locked = FALSE)
  WITH CHECK (public.is_homeroom_of(class_id) AND is_locked = FALSE);
DROP POLICY IF EXISTS "teacher_read_assigned_grades" ON public.grades;
CREATE POLICY "teacher_read_assigned_grades" ON public.grades FOR SELECT TO authenticated USING (public.is_assigned_teacher(class_id, subject_id));
DROP POLICY IF EXISTS "teacher_insert_assigned_grades" ON public.grades;
CREATE POLICY "teacher_insert_assigned_grades" ON public.grades FOR INSERT TO authenticated WITH CHECK (public.is_assigned_teacher(class_id, subject_id) AND is_locked = FALSE);
DROP POLICY IF EXISTS "teacher_update_assigned_grades" ON public.grades;
CREATE POLICY "teacher_update_assigned_grades" ON public.grades FOR UPDATE TO authenticated
  USING (public.is_assigned_teacher(class_id, subject_id) AND is_locked = FALSE)
  WITH CHECK (public.is_assigned_teacher(class_id, subject_id) AND is_locked = FALSE);

-- 4.6 Rankings (Admin & Homeroom only; Subject Teachers have zero access)
DROP POLICY IF EXISTS "admin_all_rankings" ON public.rankings;
CREATE POLICY "admin_all_rankings" ON public.rankings FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "homeroom_read_rankings" ON public.rankings;
CREATE POLICY "homeroom_read_rankings" ON public.rankings FOR SELECT TO authenticated USING (public.is_homeroom_of(class_id));
DROP POLICY IF EXISTS "homeroom_insert_rankings" ON public.rankings;
CREATE POLICY "homeroom_insert_rankings" ON public.rankings FOR INSERT TO authenticated WITH CHECK (public.is_homeroom_of(class_id) AND is_finalized = FALSE);
DROP POLICY IF EXISTS "homeroom_update_rankings" ON public.rankings;
CREATE POLICY "homeroom_update_rankings" ON public.rankings FOR UPDATE TO authenticated
  USING (public.is_homeroom_of(class_id) AND is_finalized = FALSE)
  WITH CHECK (public.is_homeroom_of(class_id) AND is_finalized = FALSE);

-- 4.7 Homeroom Notes (Admin & Homeroom only)
DROP POLICY IF EXISTS "admin_all_homeroom_notes" ON public.homeroom_notes;
CREATE POLICY "admin_all_homeroom_notes" ON public.homeroom_notes FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "homeroom_manage_notes" ON public.homeroom_notes;
CREATE POLICY "homeroom_manage_notes" ON public.homeroom_notes FOR ALL TO authenticated
  USING (public.is_homeroom_of(class_id))
  WITH CHECK (public.is_homeroom_of(class_id));

-- 4.8 Promotion Decisions (Admin & Homeroom only)
DROP POLICY IF EXISTS "admin_all_promotions" ON public.promotion_decisions;
CREATE POLICY "admin_all_promotions" ON public.promotion_decisions FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "homeroom_manage_promotions" ON public.promotion_decisions;
CREATE POLICY "homeroom_manage_promotions" ON public.promotion_decisions FOR ALL TO authenticated
  USING (public.is_homeroom_of(from_class_id))
  WITH CHECK (public.is_homeroom_of(from_class_id));

-- 4.9 Report Cards & Immutable Report Versions
DROP POLICY IF EXISTS "admin_all_reports" ON public.report_cards;
CREATE POLICY "admin_all_reports" ON public.report_cards FOR ALL TO authenticated USING (public.has_role('admin')) WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "homeroom_read_reports" ON public.report_cards;
CREATE POLICY "homeroom_read_reports" ON public.report_cards FOR SELECT TO authenticated USING (public.is_homeroom_of(class_id));
DROP POLICY IF EXISTS "homeroom_insert_reports" ON public.report_cards;
CREATE POLICY "homeroom_insert_reports" ON public.report_cards FOR INSERT TO authenticated WITH CHECK (public.is_homeroom_of(class_id));
DROP POLICY IF EXISTS "homeroom_update_unlocked_reports" ON public.report_cards;
CREATE POLICY "homeroom_update_unlocked_reports" ON public.report_cards FOR UPDATE TO authenticated
  USING (public.is_homeroom_of(class_id) AND is_locked = FALSE)
  WITH CHECK (public.is_homeroom_of(class_id));

DROP POLICY IF EXISTS "admin_read_insert_report_versions" ON public.report_versions;
CREATE POLICY "admin_read_insert_report_versions" ON public.report_versions FOR SELECT TO authenticated USING (public.has_role('admin'));
DROP POLICY IF EXISTS "admin_insert_report_versions" ON public.report_versions;
CREATE POLICY "admin_insert_report_versions" ON public.report_versions FOR INSERT TO authenticated WITH CHECK (public.has_role('admin'));
DROP POLICY IF EXISTS "homeroom_read_report_versions" ON public.report_versions;
CREATE POLICY "homeroom_read_report_versions" ON public.report_versions FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.report_cards rc WHERE rc.id = report_versions.report_card_id AND public.is_homeroom_of(rc.class_id))
);
DROP POLICY IF EXISTS "homeroom_insert_report_versions" ON public.report_versions;
CREATE POLICY "homeroom_insert_report_versions" ON public.report_versions FOR INSERT TO authenticated WITH CHECK (
  EXISTS (SELECT 1 FROM public.report_cards rc WHERE rc.id = report_versions.report_card_id AND public.is_homeroom_of(rc.class_id))
);

-- 4.10 Immutable Audit Logs (Append-only INSERT for authenticated actors; SELECT for Admin only; NO UPDATE/DELETE)
DROP POLICY IF EXISTS "admin_read_audit_logs" ON public.audit_logs;
CREATE POLICY "admin_read_audit_logs" ON public.audit_logs FOR SELECT TO authenticated USING (public.has_role('admin'));
DROP POLICY IF EXISTS "authenticated_append_audit_logs" ON public.audit_logs;
CREATE POLICY "authenticated_append_audit_logs" ON public.audit_logs FOR INSERT TO authenticated WITH CHECK (
  actor_profile_id = public.current_profile_id() OR public.has_role('admin')
);

-- 5. SUPABASE REALTIME PUBLICATION (IDEMPOTENT)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY['grades', 'rankings', 'report_cards', 'promotion_decisions', 'homeroom_notes', 'settings']
    LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END LOOP;
  END IF;
END $$;
