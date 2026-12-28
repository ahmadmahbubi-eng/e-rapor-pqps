import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  doublePrecision,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

// 1. profiles — Akun pengguna (terhubung dengan Firebase Auth UID atau akun username/password)
export const profiles = pgTable(
  'profiles',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').unique(), // Firebase Auth UID (nullable for username/password accounts until linked)
    username: text('username').unique(),
    email: text('email'),
    passwordHash: text('password_hash'),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    avatarUrl: text('avatar_url'),
    isActive: boolean('is_active').default(true).notNull(),
    mustChangePin: boolean('must_change_pin').default(false).notNull(),
    pinSetAt: timestamp('pin_set_at'),
    activatedAt: timestamp('activated_at'),
    lastLoginAt: timestamp('last_login_at'),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_profiles_email').on(table.email)]
);

// 2. user_roles — Multi-role pengguna (admin, teacher, homeroom)
export const userRoles = pgTable(
  'user_roles',
  {
    id: serial('id').primaryKey(),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(), // 'admin' | 'teacher' | 'homeroom'
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_user_roles_profile_role').on(table.profileId, table.role)]
);

// 3. teachers — Data Ustadz/Ustadzah
export const teachers = pgTable('teachers', {
  id: serial('id').primaryKey(),
  profileId: integer('profile_id').references(() => profiles.id, { onDelete: 'set null' }),
  fullName: text('full_name').notNull(),
  title: text('title').default(''), // Gelar (S.Pd, Lc, M.Pd, dsb)
  teacherCode: text('teacher_code').unique(),
  gender: text('gender').default('L').notNull(), // 'L' | 'P'
  phone: text('phone').default(''),
  email: text('email').default(''),
  username: text('username').unique(),
  isActive: boolean('is_active').default(true).notNull(),
  allowPinSetup: boolean('allow_pin_setup').default(false).notNull(),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 4. academic_years — Tahun Ajaran
export const academicYears = pgTable('academic_years', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // e.g., '2025/2026'
  isActive: boolean('is_active').default(false).notNull(),
  startDate: text('start_date'),
  endDate: text('end_date'),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. semesters — Semester 1 (Ganjil) & Semester 2 (Genap)
export const semesters = pgTable(
  'semesters',
  {
    id: serial('id').primaryKey(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'cascade' })
      .notNull(),
    number: integer('number').notNull(), // 1 or 2
    name: text('name').notNull(), // 'Ganjil (Satu)' or 'Genap (Dua)'
    isActive: boolean('is_active').default(false).notNull(),
    isGradingOpen: boolean('is_grading_open').default(true).notNull(),
    reportDate: text('report_date').default('29 Desember 2025'),
    reportPlace: text('report_place').default("Pondok Qur'an Para Sahabat"),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_semesters_year_num').on(table.academicYearId, table.number)]
);

// 6. classes — Kelas (dipisahkan berdasarkan kelompok santri L/P)
export const classes = pgTable(
  'classes',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(), // e.g., 'VII (Tujuh)'
    genderGroup: text('gender_group').default('L').notNull(), // 'L' = Santri Laki-laki | 'P' = Santri Perempuan
    pesantrenLevel: text('pesantren_level').default('IV (Empat)'),
    levelOrder: integer('level_order').default(1).notNull(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'cascade' })
      .notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_classes_name_gender_year').on(table.name, table.genderGroup, table.academicYearId),
  ]
);

// 7. subjects — Mata Pelajaran
export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  displayOrder: integer('display_order').default(1).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  isDemo: boolean('is_demo').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. class_subjects — Daftar Mapel per Kelas
export const classSubjects = pgTable(
  'class_subjects',
  {
    id: serial('id').primaryKey(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    isRequired: boolean('is_required').default(true).notNull(),
    displayOrder: integer('display_order').default(1).notNull(),
    isDemo: boolean('is_demo').default(false).notNull(),
  },
  (table) => [uniqueIndex('uq_class_subjects').on(table.classId, table.subjectId)]
);

// 9. teacher_assignments — Penugasan Guru Mata Pelajaran
export const teacherAssignments = pgTable(
  'teacher_assignments',
  {
    id: serial('id').primaryKey(),
    teacherId: integer('teacher_id')
      .references(() => teachers.id, { onDelete: 'cascade' })
      .notNull(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'cascade' })
      .notNull(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'cascade' })
      .notNull(),
    isDemo: boolean('is_demo').default(false).notNull(),
  },
  (table) => [
    uniqueIndex('uq_teacher_assignment').on(
      table.teacherId,
      table.classId,
      table.subjectId,
      table.academicYearId
    ),
  ]
);

// 10. homeroom_assignments — Penugasan Wali Kelas
export const homeroomAssignments = pgTable(
  'homeroom_assignments',
  {
    id: serial('id').primaryKey(),
    teacherId: integer('teacher_id')
      .references(() => teachers.id, { onDelete: 'cascade' })
      .notNull(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'cascade' })
      .notNull(),
    isDemo: boolean('is_demo').default(false).notNull(),
  },
  (table) => [uniqueIndex('uq_homeroom_class_year').on(table.classId, table.academicYearId)]
);

// 11. students — Data Santri (Identitas utama NIS disimpan sebagai TEXT agar nol di awal & karakter terjaga)
export const students = pgTable(
  'students',
  {
    id: serial('id').primaryKey(),
    fullName: text('full_name').notNull(),
    nis: text('nis'),
    nism: text('nism'), // Kolom arsip migrasi lama (tetap disimpan aman)
    nisn: text('nisn'), // Kolom arsip migrasi lama (tetap disimpan aman)
    gender: text('gender').default('L').notNull(), // 'L' | 'P'
    birthPlace: text('birth_place').default(''),
    birthDate: text('birth_date').default(''),
    currentClassId: integer('current_class_id').references(() => classes.id, {
      onDelete: 'set null',
    }),
    pesantrenClass: text('pesantren_class').default('IV (Empat)'),
    generalClass: text('general_class').default(''),
    parentName: text('parent_name').default(''),
    parentWhatsapp: text('parent_whatsapp').default(''),
    address: text('address').default(''),
    photoUrl: text('photo_url').default(''),
    status: text('status').default('active').notNull(), // 'active' | 'inactive' | 'alumni'
    entryYear: integer('entry_year').default(2024),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_students_name').on(table.fullName),
    index('idx_students_nis').on(table.nis),
    index('idx_students_nism').on(table.nism),
    index('idx_students_nisn').on(table.nisn),
    index('idx_students_status_gender_class').on(table.status, table.gender, table.currentClassId),
  ]
);

// 12. student_enrollments — Riwayat Keanggotaan Kelas per Tahun Ajaran
export const studentEnrollments = pgTable(
  'student_enrollments',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    academicYearId: integer('academic_year_id')
      .references(() => academicYears.id, { onDelete: 'cascade' })
      .notNull(),
    pesantrenClass: text('pesantren_class').default('IV (Empat)'),
    generalClass: text('general_class').default(''),
    status: text('status').default('active').notNull(), // 'active' | 'promoted' | 'retained' | 'graduated'
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_student_enrollment_year').on(table.studentId, table.academicYearId)]
);

// 13. grade_categories — Rentang Predikat Nilai (0-60, 61-75, 76-85, 86-100)
export const gradeCategories = pgTable('grade_categories', {
  id: serial('id').primaryKey(),
  minScore: integer('min_score').notNull(),
  maxScore: integer('max_score').notNull(),
  label: text('label').notNull(), // 'Perlu Perbaikan' | 'Cukup' | 'Baik' | 'Sangat Baik'
  predicateCode: text('predicate_code').notNull(), // 'D' | 'C' | 'B' | 'A'
  sortOrder: integer('sort_order').default(1).notNull(),
});

// 14. competency_templates — Template Capaian Kompetensi Otomatis
export const competencyTemplates = pgTable('competency_templates', {
  id: serial('id').primaryKey(),
  subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'cascade' }), // null = berlaku umum semua mapel
  categoryId: integer('category_id')
    .references(() => gradeCategories.id, { onDelete: 'cascade' })
    .notNull(),
  templateText: text('template_text').notNull(), // menggunakan placeholder {mapel}
  isActive: boolean('is_active').default(true).notNull(),
});

// 15. grades — Nilai Santri per Mapel dan Semester
export const grades = pgTable(
  'grades',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    enrollmentId: integer('enrollment_id').references(() => studentEnrollments.id, {
      onDelete: 'set null',
    }),
    subjectId: integer('subject_id')
      .references(() => subjects.id, { onDelete: 'restrict' })
      .notNull(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    semesterId: integer('semester_id')
      .references(() => semesters.id, { onDelete: 'cascade' })
      .notNull(),
    score: integer('score'), // 0..100, null = belum diisi
    isNotApplicable: boolean('is_not_applicable').default(false).notNull(), // Tidak Berlaku -> '-'
    predicate: text('predicate').default(''),
    competencyText: text('competency_text').default(''),
    competencyMethod: text('competency_method').default('auto').notNull(), // 'auto' | 'manual' | 'auto_edited'
    advice: text('advice').default(''),
    enteredById: integer('entered_by_id').references(() => profiles.id, { onDelete: 'set null' }),
    updatedById: integer('updated_by_id').references(() => profiles.id, { onDelete: 'set null' }),
    isLocked: boolean('is_locked').default(false).notNull(),
    version: integer('version').default(1).notNull(),
    isDemo: boolean('is_demo').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_grades_student_subject_semester').on(
      table.studentId,
      table.subjectId,
      table.semesterId
    ),
    index('idx_grades_class_semester').on(table.classId, table.semesterId),
  ]
);

// 16. rankings — Ranking Otomatis & Manual + Perkembangan Ranking
export const rankings = pgTable(
  'rankings',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    semesterId: integer('semester_id')
      .references(() => semesters.id, { onDelete: 'cascade' })
      .notNull(),
    averageScore: doublePrecision('average_score'),
    autoRank: integer('auto_rank'),
    manualRank: integer('manual_rank'),
    officialRank: integer('official_rank'),
    method: text('method').default('auto').notNull(), // 'auto' | 'manual' | 'auto_edited'
    totalParticipants: integer('total_participants').default(0).notNull(),
    prevSemesterRank: integer('prev_semester_rank'),
    prevTotalParticipants: integer('prev_total_participants'),
    rankDelta: integer('rank_delta'), // positif = naik peringkat
    progressText: text('progress_text').default(''),
    manualReason: text('manual_reason').default(''),
    isSharedRank: boolean('is_shared_rank').default(false).notNull(),
    updatedById: integer('updated_by_id').references(() => profiles.id, { onDelete: 'set null' }),
    isFinalized: boolean('is_finalized').default(false).notNull(),
    needsReverification: boolean('needs_reverification').default(false).notNull(),
    isDemo: boolean('is_demo').default(false).notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_rankings_student_class_semester').on(
      table.studentId,
      table.classId,
      table.semesterId
    ),
  ]
);

// 17. homeroom_notes — Catatan Umum Wali Kelas
export const homeroomNotes = pgTable(
  'homeroom_notes',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    semesterId: integer('semester_id')
      .references(() => semesters.id, { onDelete: 'cascade' })
      .notNull(),
    noteText: text('note_text').default('').notNull(),
    updatedById: integer('updated_by_id').references(() => profiles.id, { onDelete: 'set null' }),
    isDemo: boolean('is_demo').default(false).notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_homeroom_notes_student_semester').on(table.studentId, table.semesterId)]
);

// 18. promotion_decisions — Keputusan Kenaikan Kelas (Khusus Semester 2)
export const promotionDecisions = pgTable(
  'promotion_decisions',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    semesterId: integer('semester_id')
      .references(() => semesters.id, { onDelete: 'cascade' })
      .notNull(),
    fromClassId: integer('from_class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').default('belum_diputuskan').notNull(), // 'naik_kelas' | 'tidak_naik' | 'lulus' | 'belum_diputuskan'
    targetClassName: text('target_class_name').default(''),
    targetClassId: integer('target_class_id').references(() => classes.id, { onDelete: 'set null' }),
    internalReason: text('internal_reason').default(''),
    reportNote: text('report_note').default(''),
    decidedById: integer('decided_by_id').references(() => profiles.id, { onDelete: 'set null' }),
    isApproved: boolean('is_approved').default(false).notNull(),
    approvedById: integer('approved_by_id').references(() => profiles.id, { onDelete: 'set null' }),
    isPromotedToNextYear: boolean('is_promoted_to_next_year').default(false).notNull(),
    isDemo: boolean('is_demo').default(false).notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_promotion_student_semester').on(table.studentId, table.semesterId)]
);

// 19. report_cards — Status & Finalisasi Rapor
export const reportCards = pgTable(
  'report_cards',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id')
      .references(() => students.id, { onDelete: 'cascade' })
      .notNull(),
    classId: integer('class_id')
      .references(() => classes.id, { onDelete: 'cascade' })
      .notNull(),
    semesterId: integer('semester_id')
      .references(() => semesters.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').default('belum_diisi').notNull(), // 'belum_diisi' | 'dalam_pengisian' | 'siap_diverifikasi' | 'sudah_difinalisasi'
    averageScore: doublePrecision('average_score'),
    completedSubjects: integer('completed_subjects').default(0).notNull(),
    totalSubjects: integer('total_subjects').default(0).notNull(),
    isLocked: boolean('is_locked').default(false).notNull(),
    finalizedById: integer('finalized_by_id').references(() => profiles.id, { onDelete: 'set null' }),
    finalizedAt: timestamp('finalized_at'),
    unlockedById: integer('unlocked_by_id').references(() => profiles.id, { onDelete: 'set null' }),
    unlockedAt: timestamp('unlocked_at'),
    unlockReason: text('unlock_reason'),
    needsReverification: boolean('needs_reverification').default(false).notNull(),
    isDemo: boolean('is_demo').default(false).notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uq_report_cards_student_semester').on(table.studentId, table.semesterId)]
);

// 20. report_versions — Arsip Versi Rapor Terfinalisasi
export const reportVersions = pgTable('report_versions', {
  id: serial('id').primaryKey(),
  reportCardId: integer('report_card_id')
    .references(() => reportCards.id, { onDelete: 'cascade' })
    .notNull(),
  versionNumber: integer('version_number').default(1).notNull(),
  snapshotJson: text('snapshot_json').notNull(),
  createdById: integer('created_by_id').references(() => profiles.id, { onDelete: 'set null' }),
  note: text('note').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 21. audit_logs — Riwayat Perubahan Nilai, Ranking, Finalisasi & Data
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorProfileId: integer('actor_profile_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').default(''),
    summary: text('summary').notNull(),
    oldValueJson: text('old_value_json'),
    newValueJson: text('new_value_json'),
    reason: text('reason').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_audit_logs_created_at').on(table.createdAt)]
);

// 22. settings — Pengaturan Lembaga & Aplikasi Dinamis
export const settings = pgTable('settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  valueJson: text('value_json').notNull(),
  updatedById: integer('updated_by_id').references(() => profiles.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 23. user_sessions — Sesi login sisi server yang dapat dicabut (logout/reset PIN/nonaktifkan)
export const userSessions = pgTable(
  'user_sessions',
  {
    id: text('id').primaryKey(),
    profileId: integer('profile_id')
      .references(() => profiles.id, { onDelete: 'cascade' })
      .notNull(),
    roleScope: text('role_scope').default('teacher').notNull(),
    rememberDevice: boolean('remember_device').default(true).notNull(),
    userAgent: text('user_agent').default(''),
    expiresAt: timestamp('expires_at').notNull(),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_user_sessions_profile').on(table.profileId),
    index('idx_user_sessions_expires').on(table.expiresAt),
  ]
);

// 24. teacher_activation_codes — Kode aktivasi sekali pakai untuk pembuatan PIN pertama guru (disimpan sebagai hash SHA-256)
export const teacherActivationCodes = pgTable(
  'teacher_activation_codes',
  {
    id: serial('id').primaryKey(),
    teacherId: integer('teacher_id')
      .references(() => teachers.id, { onDelete: 'cascade' })
      .notNull(),
    codeHash: text('code_hash').notNull(),
    codeHint: text('code_hint').default('').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdById: integer('created_by_id').references(() => profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_teacher_activation_teacher').on(table.teacherId)]
);

// 25. system_backups — Snapshot cadangan JSON penuh (siap dipulihkan & diverifikasi SHA-256) sebelum penghapusan massal / ganti Excel
export const systemBackups = pgTable(
  'system_backups',
  {
    id: serial('id').primaryKey(),
    backupType: text('backup_type').default('pre_bulk_delete').notNull(),
    actorProfileId: integer('actor_profile_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    actorName: text('actor_name').notNull(),
    schemaVersion: text('schema_version').default('1.3').notNull(),
    checksum: text('checksum').notNull(),
    countsJson: text('counts_json').default('{}').notNull(),
    payloadJson: text('payload_json').notNull(),
    note: text('note').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_system_backups_created_at').on(table.createdAt)]
);
