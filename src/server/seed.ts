import { eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicYears,
  semesters,
  classes,
  subjects,
  classSubjects,
  profiles,
  userRoles,
  teachers,
  teacherAssignments,
  homeroomAssignments,
  students,
  studentEnrollments,
  gradeCategories,
  competencyTemplates,
  grades,
  rankings,
  homeroomNotes,
  promotionDecisions,
  reportCards,
  settings,
} from '../db/schema.ts';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_COMPETENCY_BY_PREDICATE,
  DEFAULT_GRADE_CATEGORIES,
  DEFAULT_SUBJECTS_PQPS,
} from '../shared/academic.ts';
import { auditLogs } from '../db/schema.ts';
import { getSettingMeta, hashPassword, setSettingMeta } from './auth.ts';

export const OFFICIAL_ADMIN_DEFAULTS = {
  fullName: 'Administrator PQPS',
  email: 'sekolahquranparasahabat@gmail.com',
  username: 'admin-pqps',
} as const;

export const OFFICIAL_ADMIN_BOOTSTRAPPED_KEY = 'official_admin_bootstrapped';

let coreInitPromise: Promise<void> | null = null;

/**
 * Bootstrap konfigurasi inti aplikasi produksi E-RAPOR PQPS v1.2.0.
 * TIDAK PERNAH membuat data dummy/demo (santri, guru, kelas, nilai, rapor) secara otomatis.
 */
export function ensureCoreSetup(): Promise<void> {
  if (!coreInitPromise) {
    coreInitPromise = runCoreSetup().catch((err) => {
      coreInitPromise = null;
      throw err;
    });
  }
  return coreInitPromise;
}

async function ensureAdditiveV130Schema() {
  // 100% aditif & idempoten — cek information_schema dulu agar aman pada role DB non-owner
  try {
    const colCheck = await db.execute(sql`
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'teachers' AND column_name = 'allow_pin_setup'
      LIMIT 1
    `);
    if (colCheck.rows.length === 0) {
      await db.execute(
        sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS allow_pin_setup BOOLEAN NOT NULL DEFAULT TRUE`
      );
    }

    const tblCheck = await db.execute(sql`
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'system_backups'
      LIMIT 1
    `);
    if (tblCheck.rows.length === 0) {
      await db.execute(sql`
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
        )
      `);
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS idx_students_status_gender_class ON students (status, gender, current_class_id)`
      );
      await db.execute(
        sql`CREATE INDEX IF NOT EXISTS idx_system_backups_created_at ON system_backups (created_at DESC)`
      );
    }
  } catch (err) {
    // Jika user DB aplikasi tidak memiliki hak DDL (mis. role terbatas), migrasi dijalankan via SQL Editor / Drizzle push
    console.warn(
      'Catatan skema v1.3.0 (non-fatal): jalankan supabase/migrations/003_v1_3_0_neon_upgrade.sql bila kolom/tabel baru belum ada.',
      err instanceof Error ? err.message : ''
    );
  }
}

async function runCoreSetup() {
  await ensureAdditiveV130Schema();

  // 1. Default settings lembaga
  const existingSettings = await db.select().from(settings).limit(1);
  if (existingSettings.length === 0) {
    for (const [key, val] of Object.entries(DEFAULT_APP_SETTINGS)) {
      await db
        .insert(settings)
        .values({ key, valueJson: JSON.stringify(val) })
        .onConflictDoNothing();
    }
  } else {
    // Pastikan kunci pengaturan v1.3.0 tersedia tanpa menimpa pengaturan lama
    await db
      .insert(settings)
      .values({ key: 'teacherPinActivationOpen', valueJson: 'true' })
      .onConflictDoNothing();
  }

  // 2. Rentang predikat nilai default
  let cats = await db.select().from(gradeCategories);
  if (cats.length === 0) {
    cats = await db
      .insert(gradeCategories)
      .values(
        DEFAULT_GRADE_CATEGORIES.map((c) => ({
          minScore: c.minScore,
          maxScore: c.maxScore,
          label: c.label,
          predicateCode: c.predicateCode,
          sortOrder: c.sortOrder,
        }))
      )
      .returning();
  }

  // 3. Template capaian kompetensi global default
  const existingTpls = await db.select().from(competencyTemplates).limit(1);
  if (existingTpls.length === 0) {
    for (const cat of cats) {
      const tpl =
        DEFAULT_COMPETENCY_BY_PREDICATE[cat.predicateCode] ||
        DEFAULT_COMPETENCY_BY_PREDICATE.B;
      await db.insert(competencyTemplates).values({
        subjectId: null,
        categoryId: cat.id,
        templateText: tpl,
        isActive: true,
      });
    }
  }

  // 4. 16 Mata Pelajaran resmi Pondok Qur'an Para Sahabat
  const existingSubjects = await db.select().from(subjects).limit(1);
  if (existingSubjects.length === 0) {
    await db
      .insert(subjects)
      .values(
        DEFAULT_SUBJECTS_PQPS.map((s) => ({
          code: s.code,
          name: s.name,
          displayOrder: s.displayOrder,
          isActive: true,
          isDemo: false,
        }))
      )
      .onConflictDoNothing();
  }

  // 5. Bootstrap satu kali akun Administrator Resmi Pondok dari environment variable INITIAL_ADMIN_PASSWORD.
  // - Tidak pernah menyimpan kata sandi di source code.
  // - Tidak pernah membuat akun ganda dengan email yang sama.
  // - Tidak pernah mereset kata sandi saat aplikasi diperbarui atau di-deploy ulang.
  // - Otomatis menonaktifkan diri (official_admin_bootstrapped = true) setelah selesai.
  await bootstrapOfficialAdminOnce();
}

export async function bootstrapOfficialAdminOnce(): Promise<{ created: boolean; skippedReason?: string }> {
  const alreadyBootstrapped = await getSettingMeta<boolean>(OFFICIAL_ADMIN_BOOTSTRAPPED_KEY, false);
  if (alreadyBootstrapped) {
    return { created: false, skippedReason: 'already_bootstrapped' };
  }

  const initialPassword = (process.env.INITIAL_ADMIN_PASSWORD || '').trim();
  if (!initialPassword || initialPassword.length < 8) {
    return { created: false, skippedReason: 'env_password_not_configured' };
  }

  const targetEmail = (process.env.INITIAL_ADMIN_EMAIL || OFFICIAL_ADMIN_DEFAULTS.email)
    .trim()
    .toLowerCase();
  const targetName = (process.env.INITIAL_ADMIN_NAME || OFFICIAL_ADMIN_DEFAULTS.fullName).trim();
  const preferredUsername = (process.env.INITIAL_ADMIN_USERNAME || 'admin').trim().toLowerCase();

  // Cek duplikat email secara case-insensitive — jangan pernah membuat akun ganda atau mereset sandi yang sudah ada
  const existingByEmail = await db
    .select()
    .from(profiles)
    .where(sql`LOWER(${profiles.email}) = ${targetEmail}`)
    .limit(1);

  if (existingByEmail.length > 0) {
    const existingProf = existingByEmail[0];
    await db
      .insert(userRoles)
      .values([
        { profileId: existingProf.id, role: 'admin' },
        { profileId: existingProf.id, role: 'super_admin' },
      ])
      .onConflictDoNothing();
    await setSettingMeta(OFFICIAL_ADMIN_BOOTSTRAPPED_KEY, true, existingProf.id);
    return { created: false, skippedReason: 'email_already_exists' };
  }

  // Pastikan username unik tanpa bentrok dengan profil lain
  const existingByUsername = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(sql`LOWER(${profiles.username}) = ${preferredUsername}`)
    .limit(1);
  const finalUsername =
    existingByUsername.length === 0
      ? preferredUsername
      : `${OFFICIAL_ADMIN_DEFAULTS.username}-${Date.now().toString(36).slice(-4)}`;

  const now = new Date();
  const created = (
    await db
      .insert(profiles)
      .values({
        username: finalUsername,
        email: targetEmail,
        passwordHash: hashPassword(initialPassword),
        fullName: targetName,
        isActive: true,
        activatedAt: now,
        isDemo: false,
      })
      .onConflictDoNothing()
      .returning()
  )[0];

  if (!created) {
    return { created: false, skippedReason: 'conflict' };
  }

  await db
    .insert(userRoles)
    .values([
      { profileId: created.id, role: 'admin' },
      { profileId: created.id, role: 'super_admin' },
    ])
    .onConflictDoNothing();

  await db.insert(auditLogs).values({
    actorProfileId: created.id,
    actorName: targetName,
    actorRole: 'admin',
    action: 'BOOTSTRAP_OFFICIAL_ADMIN',
    entityType: 'profile',
    entityId: String(created.id),
    summary: `Akun administrator resmi pondok (${targetName}) berhasil disiapkan secara otomatis dan proses bootstrap dinonaktifkan.`,
  });

  await setSettingMeta(OFFICIAL_ADMIN_BOOTSTRAPPED_KEY, true, created.id);
  return { created: true };
}

/**
 * Reset cache in-memory untuk pengujian terkendali atau setelah konfigurasi ulang env.
 */
export function resetCoreSetupCache() {
  coreInitPromise = null;
}

/**
 * Utilitas pembersihan darurat untuk menghapus sisa baris bertanda isDemo = true.
 * Data operasional nyata (isDemo = false) dan akun Admin resmi tidak pernah disentuh.
 */
export async function clearDemoDataInternal(): Promise<{ deletedCounts: Record<string, number> }> {
  const demoGrades = await db.delete(grades).where(eq(grades.isDemo, true)).returning({ id: grades.id });
  const demoRankings = await db.delete(rankings).where(eq(rankings.isDemo, true)).returning({ id: rankings.id });
  const demoNotes = await db.delete(homeroomNotes).where(eq(homeroomNotes.isDemo, true)).returning({ id: homeroomNotes.id });
  const demoPromos = await db.delete(promotionDecisions).where(eq(promotionDecisions.isDemo, true)).returning({ id: promotionDecisions.id });
  const demoRCs = await db.delete(reportCards).where(eq(reportCards.isDemo, true)).returning({ id: reportCards.id });
  const demoEnr = await db.delete(studentEnrollments).where(eq(studentEnrollments.isDemo, true)).returning({ id: studentEnrollments.id });
  const demoStudents = await db.delete(students).where(eq(students.isDemo, true)).returning({ id: students.id });
  const demoTA = await db.delete(teacherAssignments).where(eq(teacherAssignments.isDemo, true)).returning({ id: teacherAssignments.id });
  const demoHA = await db.delete(homeroomAssignments).where(eq(homeroomAssignments.isDemo, true)).returning({ id: homeroomAssignments.id });
  const demoTeachers = await db.delete(teachers).where(eq(teachers.isDemo, true)).returning({ id: teachers.id });
  const demoCS = await db.delete(classSubjects).where(eq(classSubjects.isDemo, true)).returning({ id: classSubjects.id });
  const demoClasses = await db.delete(classes).where(eq(classes.isDemo, true)).returning({ id: classes.id });
  const demoSems = await db.delete(semesters).where(eq(semesters.isDemo, true)).returning({ id: semesters.id });
  const demoYears = await db.delete(academicYears).where(eq(academicYears.isDemo, true)).returning({ id: academicYears.id });

  const demoProfRows = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(profiles.isDemo, true));
  if (demoProfRows.length > 0) {
    const ids = demoProfRows.map((p) => p.id);
    await db.delete(userRoles).where(inArray(userRoles.profileId, ids));
    await db.delete(profiles).where(inArray(profiles.id, ids));
  }

  return {
    deletedCounts: {
      students: demoStudents.length,
      teachers: demoTeachers.length,
      classes: demoClasses.length,
      grades: demoGrades.length,
      rankings: demoRankings.length,
      reportCards: demoRCs.length,
      homeroomNotes: demoNotes.length,
      promotions: demoPromos.length,
      enrollments: demoEnr.length,
      assignments: demoTA.length + demoHA.length + demoCS.length,
      semesters: demoSems.length,
      academicYears: demoYears.length,
    },
  };
}
