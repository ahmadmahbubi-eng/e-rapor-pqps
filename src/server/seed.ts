import { and, eq, inArray, sql } from 'drizzle-orm';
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
  isCombinedClassName,
} from '../shared/academic.ts';
import { auditLogs } from '../db/schema.ts';
import {
  ensureSuperAdminMigration,
  getSettingMeta,
  hashPassword,
  setSettingMeta,
} from './auth.ts';
import { recalculateClassAutoRankings } from './helpers.ts';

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
  // 100% aditif & idempoten — 1 query tunggal ke information_schema agar cold start sangat ringan
  try {
    const checkRes = await db.execute(sql`
      SELECT
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'teachers' AND column_name = 'allow_pin_setup'
        ) AS has_allow_pin,
        EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'system_backups'
        ) AS has_system_backups,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'students' AND column_name = 'general_class'
        ) AS has_stu_general,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'student_enrollments' AND column_name = 'general_class'
        ) AS has_enr_general
    `);
    const row = (checkRes.rows?.[0] || {}) as {
      has_allow_pin?: boolean;
      has_system_backups?: boolean;
      has_stu_general?: boolean;
      has_enr_general?: boolean;
    };

    if (!row.has_allow_pin) {
      await db.execute(
        sql`ALTER TABLE teachers ADD COLUMN IF NOT EXISTS allow_pin_setup BOOLEAN NOT NULL DEFAULT TRUE`
      );
    }

    if (!row.has_system_backups) {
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

    if (!row.has_stu_general) {
      await db.execute(
        sql`ALTER TABLE students ADD COLUMN IF NOT EXISTS general_class TEXT DEFAULT ''`
      );
    }

    if (!row.has_enr_general) {
      await db.execute(
        sql`ALTER TABLE student_enrollments ADD COLUMN IF NOT EXISTS general_class TEXT DEFAULT ''`
      );
    }
  } catch (err) {
    // Jika user DB aplikasi tidak memiliki hak DDL (mis. role terbatas), migrasi dijalankan via SQL Editor / Drizzle push
    console.warn(
      'Catatan skema (non-fatal): jalankan supabase/migrations/003_v1_3_0_neon_upgrade.sql dan 004_v1_3_2_tahsin_and_predikat.sql bila kolom/tabel baru belum ada.',
      err instanceof Error ? err.message : ''
    );
  }
}

export const PREDIKAT_V132_MIGRATED_KEY = 'predikat_v1_3_2_migrated';

/**
 * Membersihkan duplikasi `grade_categories` (akibat cold start paralel di serverless)
 * serta menyelaraskan rentang/label default lama ke format resmi rapor v1.3.2 satu kali.
 * Aman dijalankan berulang kali dan TIDAK menghapus template khusus atau nilai santri.
 */
export async function ensureGradeCategoriesCleanAndAligned() {
  try {
    await db.transaction(async (tx) => {
      // Kunci transaksi agar dua lambda serverless yang cold-start bersamaan tidak saling menumpuk data
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73920132)`);

      const existing = await tx.select().from(gradeCategories);
      if (existing.length === 0) {
        await tx.insert(gradeCategories).values(
          DEFAULT_GRADE_CATEGORIES.map((c) => ({
            minScore: c.minScore,
            maxScore: c.maxScore,
            label: c.label,
            predicateCode: c.predicateCode,
            sortOrder: c.sortOrder,
          }))
        );
        await tx
          .insert(settings)
          .values({ key: PREDIKAT_V132_MIGRATED_KEY, valueJson: 'true' })
          .onConflictDoUpdate({
            target: settings.key,
            set: { valueJson: 'true' },
          });
        return;
      }

      // 1. Deduplikasi grade_categories per predicate_code (pertahankan id terkecil)
      const byCode = new Map<string, typeof existing>();
      for (const row of existing) {
        const code = (row.predicateCode || '').trim().toUpperCase();
        const arr = byCode.get(code) || [];
        arr.push(row);
        byCode.set(code, arr);
      }

      for (const [code, rows] of byCode.entries()) {
        if (!code || rows.length <= 1) continue;
        rows.sort((a, b) => a.id - b.id);
        const keep = rows[0];
        const dupIds = rows.slice(1).map((r) => r.id);

        // Pindahkan referensi template ke id utama agar tidak ada template yang hilang
        await tx
          .update(competencyTemplates)
          .set({ categoryId: keep.id })
          .where(inArray(competencyTemplates.categoryId, dupIds));

        await tx.delete(gradeCategories).where(inArray(gradeCategories.id, dupIds));
      }

      // 2. Deduplikasi template global (subject_id IS NULL) per category_id
      const globalTpls = await tx
        .select()
        .from(competencyTemplates)
        .where(sql`${competencyTemplates.subjectId} IS NULL`);
      const tplByCat = new Map<number, typeof globalTpls>();
      for (const t of globalTpls) {
        const arr = tplByCat.get(t.categoryId) || [];
        arr.push(t);
        tplByCat.set(t.categoryId, arr);
      }
      for (const list of tplByCat.values()) {
        if (list.length <= 1) continue;
        list.sort((a, b) => a.id - b.id);
        const dupTplIds = list.slice(1).map((t) => t.id);
        await tx.delete(competencyTemplates).where(inArray(competencyTemplates.id, dupTplIds));
      }

      // 3. Migrasi satu kali format Keterangan Nilai ke v1.3.2
      const flagRows = await tx
        .select()
        .from(settings)
        .where(eq(settings.key, PREDIKAT_V132_MIGRATED_KEY))
        .limit(1);
      const alreadyMigrated = flagRows[0]?.valueJson === 'true';

      if (!alreadyMigrated) {
        for (const def of DEFAULT_GRADE_CATEGORIES) {
          await tx
            .update(gradeCategories)
            .set({
              minScore: def.minScore,
              maxScore: def.maxScore,
              label: def.label,
              sortOrder: def.sortOrder,
            })
            .where(sql`UPPER(TRIM(${gradeCategories.predicateCode})) = ${def.predicateCode}`);
        }

        const catD = (
          await tx
            .select()
            .from(gradeCategories)
            .where(sql`UPPER(TRIM(${gradeCategories.predicateCode})) = 'D'`)
            .limit(1)
        )[0];
        if (catD) {
          await tx
            .update(competencyTemplates)
            .set({ templateText: DEFAULT_COMPETENCY_BY_PREDICATE.D })
            .where(
              sql`${competencyTemplates.categoryId} = ${catD.id} AND ${competencyTemplates.subjectId} IS NULL AND ${competencyTemplates.templateText} = 'Alhamdulillah, kemampuan {mapel} Ananda semester ini masih perlu diperbaiki dan ditingkatkan.'`
            );
        }

        await tx
          .insert(settings)
          .values({ key: PREDIKAT_V132_MIGRATED_KEY, valueJson: 'true' })
          .onConflictDoUpdate({
            target: settings.key,
            set: { valueJson: 'true' },
          });
      }
    });

    // 4. Indeks unik sebagai pengaman permanen (non-fatal jika role DB terbatas)
    try {
      await db.execute(sql`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_grade_categories_predicate_code
        ON grade_categories ((UPPER(TRIM(predicate_code))))
      `);
    } catch {
      // Abaikan bila role DB tidak punya hak DDL
    }
  } catch (err) {
    console.warn(
      'Catatan sinkronisasi grade_categories v1.3.2 (non-fatal):',
      err instanceof Error ? err.message : ''
    );
  }
}

/**
 * Menyatukan kelas gabungan (seperti "Tahsin (Ikhwan & Akhwat)") yang sebelumnya
 * terpecah menjadi dua kelas terpisah (Laki-laki & Perempuan) menjadi SATU kelas
 * gabungan (gender_group = 'LP') tanpa kehilangan satu pun santri, nilai, catatan,
 * penugasan guru, atau rapor, sekaligus menghitung ulang peringkat gabungan seluruh santri.
 *
 * Pemilihan baris kelas utama (keep):
 * - Memprioritaskan baris ber-gender 'P' (atau jumlah mapel terpetakan paling ringkas > 0)
 *   agar daftar 8 mapel kanonik kelas Tahsin (Akhwat) dipertahankan, bukan 15 mapel bawaan.
 * - 100% idempoten dan dilindungi advisory lock agar aman pada serverless cold start.
 */
export async function ensureCombinedClassesMerged() {
  const mergedTargets: Array<{ keepClassId: number; academicYearId: number; name: string }> = [];

  try {
    // Fast pre-check outside transaction: skip advisory lock & extra queries if already clean
    const quickClasses = await db
      .select({
        id: classes.id,
        name: classes.name,
        genderGroup: classes.genderGroup,
        academicYearId: classes.academicYearId,
      })
      .from(classes);
    const quickCombined = quickClasses.filter((c) => isCombinedClassName(c.name));
    if (quickCombined.length === 0) return;
    const quickGroups = new Map<string, number>();
    let needsAction = false;
    for (const c of quickCombined) {
      if ((c.genderGroup || '').toUpperCase() !== 'LP') needsAction = true;
      const key = `${c.academicYearId}::${c.name.trim().toLowerCase()}`;
      const nextCnt = (quickGroups.get(key) || 0) + 1;
      quickGroups.set(key, nextCnt);
      if (nextCnt > 1) needsAction = true;
    }
    if (!needsAction) return;

    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(73920133)`);

      const allClasses = await tx
        .select({
          id: classes.id,
          name: classes.name,
          genderGroup: classes.genderGroup,
          academicYearId: classes.academicYearId,
        })
        .from(classes);
      const combinedClasses = allClasses.filter((c) => isCombinedClassName(c.name));
      if (combinedClasses.length === 0) return;

      // Kelompokkan berdasarkan (academicYearId, nama kelas lowercase trimmed)
      const groups = new Map<string, typeof combinedClasses>();
      for (const c of combinedClasses) {
        const key = `${c.academicYearId}::${c.name.trim().toLowerCase()}`;
        const list = groups.get(key) || [];
        list.push(c);
        groups.set(key, list);
      }

      const combinedIds = combinedClasses.map((c) => c.id);
      const csRows = await tx
        .select({
          classId: classSubjects.classId,
          subjectId: classSubjects.subjectId,
          isRequired: classSubjects.isRequired,
          displayOrder: classSubjects.displayOrder,
          isDemo: classSubjects.isDemo,
        })
        .from(classSubjects)
        .where(inArray(classSubjects.classId, combinedIds));

      const csCountByClass = new Map<number, number>();
      for (const r of csRows) {
        csCountByClass.set(r.classId, (csCountByClass.get(r.classId) || 0) + 1);
      }

      for (const group of groups.values()) {
        if (group.length === 1) {
          const single = group[0];
          if ((single.genderGroup || '').toUpperCase() !== 'LP') {
            await tx
              .update(classes)
              .set({ genderGroup: 'LP' })
              .where(eq(classes.id, single.id));
          }
          continue;
        }

        // Pilih kelas utama (keep):
        // 1. Jika sudah ada yang 'LP', prioritaskan itu (kecuali punya 0 mapel sementara yang lain punya)
        // 2. Prioritaskan baris 'P' dengan mapel > 0 (mempertahankan 8 mapel kanonik Tahsin Akhwat)
        // 3. Lalu jumlah mapel paling ringkas (> 0), lalu id terkecil
        const sorted = [...group].sort((a, b) => {
          const aCount = csCountByClass.get(a.id) || 0;
          const bCount = csCountByClass.get(b.id) || 0;
          const aHasMapel = aCount > 0 ? 0 : 1;
          const bHasMapel = bCount > 0 ? 0 : 1;
          if (aHasMapel !== bHasMapel) return aHasMapel - bHasMapel;

          const rankGender = (g: string | null) => {
            const u = (g || '').toUpperCase();
            if (u === 'LP') return 0;
            if (u === 'P') return 1;
            return 2;
          };
          const rgDiff = rankGender(a.genderGroup) - rankGender(b.genderGroup);
          if (rgDiff !== 0) return rgDiff;

          if (aCount !== bCount) return aCount - bCount;
          return a.id - b.id;
        });

        const keep = sorted[0];
        const drops = sorted.slice(1);
        const dropIds = drops.map((d) => d.id);

        // 1. Tandai kelas utama sebagai gabungan 'LP'
        await tx
          .update(classes)
          .set({ genderGroup: 'LP', isActive: true })
          .where(eq(classes.id, keep.id));

        // 2. Jika kelas utama tidak punya class_subjects sama sekali, salin dari kelas pertama yang punya
        if ((csCountByClass.get(keep.id) || 0) === 0) {
          const donor = drops.find((d) => (csCountByClass.get(d.id) || 0) > 0);
          if (donor) {
            const donorCs = csRows.filter((r) => r.classId === donor.id);
            if (donorCs.length > 0) {
              await tx
                .insert(classSubjects)
                .values(
                  donorCs.map((r) => ({
                    classId: keep.id,
                    subjectId: r.subjectId,
                    isRequired: r.isRequired,
                    displayOrder: r.displayOrder,
                    isDemo: r.isDemo,
                  }))
                )
                .onConflictDoNothing();
            }
          }
        }

        // 3. Pindahkan seluruh santri (students.current_class_id & student_enrollments.class_id)
        await tx
          .update(students)
          .set({ currentClassId: keep.id, updatedAt: new Date() })
          .where(inArray(students.currentClassId, dropIds));

        await tx
          .update(studentEnrollments)
          .set({ classId: keep.id })
          .where(inArray(studentEnrollments.classId, dropIds));

        // 4. Pindahkan seluruh data akademik (grades, homeroom_notes, promotion_decisions, report_cards)
        await tx
          .update(grades)
          .set({ classId: keep.id })
          .where(inArray(grades.classId, dropIds));

        await tx
          .update(homeroomNotes)
          .set({ classId: keep.id })
          .where(inArray(homeroomNotes.classId, dropIds));

        await tx
          .update(promotionDecisions)
          .set({ fromClassId: keep.id })
          .where(inArray(promotionDecisions.fromClassId, dropIds));

        await tx
          .update(promotionDecisions)
          .set({ targetClassId: keep.id })
          .where(inArray(promotionDecisions.targetClassId, dropIds));

        await tx
          .update(reportCards)
          .set({ classId: keep.id })
          .where(inArray(reportCards.classId, dropIds));

        // 5. Pindahkan rankings secara aman (hindari konflik unik studentId + keep.id + semesterId)
        const existingKeepRanks = await tx
          .select({ studentId: rankings.studentId, semesterId: rankings.semesterId })
          .from(rankings)
          .where(eq(rankings.classId, keep.id));
        const keepRankKeySet = new Set(
          existingKeepRanks.map((r) => `${r.studentId}:${r.semesterId}`)
        );
        const dropRankRows = await tx
          .select({ id: rankings.id, studentId: rankings.studentId, semesterId: rankings.semesterId })
          .from(rankings)
          .where(inArray(rankings.classId, dropIds));
        const conflictingRankIds = dropRankRows
          .filter((r) => keepRankKeySet.has(`${r.studentId}:${r.semesterId}`))
          .map((r) => r.id);
        if (conflictingRankIds.length > 0) {
          await tx.delete(rankings).where(inArray(rankings.id, conflictingRankIds));
        }
        await tx
          .update(rankings)
          .set({ classId: keep.id })
          .where(inArray(rankings.classId, dropIds));

        // 6. Gabungkan teacher_assignments (salin tanpa duplikat ke keep.id, lalu hapus baris dropIds)
        const dropTaRows = await tx
          .select()
          .from(teacherAssignments)
          .where(inArray(teacherAssignments.classId, dropIds));
        if (dropTaRows.length > 0) {
          await tx
            .insert(teacherAssignments)
            .values(
              dropTaRows.map((ta) => ({
                teacherId: ta.teacherId,
                classId: keep.id,
                subjectId: ta.subjectId,
                academicYearId: ta.academicYearId,
                isDemo: ta.isDemo,
              }))
            )
            .onConflictDoNothing();
          await tx
            .delete(teacherAssignments)
            .where(inArray(teacherAssignments.classId, dropIds));
        }

        // 7. Gabungkan homeroom_assignments (pertahankan wali kelas keep jika sudah ada; jika belum, pindahkan dari drop)
        const existingKeepHr = await tx
          .select({ id: homeroomAssignments.id })
          .from(homeroomAssignments)
          .where(
            and(
              eq(homeroomAssignments.classId, keep.id),
              eq(homeroomAssignments.academicYearId, keep.academicYearId)
            )
          )
          .limit(1);
        if (existingKeepHr.length === 0) {
          const donorHr = (
            await tx
              .select()
              .from(homeroomAssignments)
              .where(
                and(
                  inArray(homeroomAssignments.classId, dropIds),
                  eq(homeroomAssignments.academicYearId, keep.academicYearId)
                )
              )
              .limit(1)
          )[0];
          if (donorHr) {
            await tx
              .insert(homeroomAssignments)
              .values({
                teacherId: donorHr.teacherId,
                classId: keep.id,
                academicYearId: keep.academicYearId,
                isDemo: donorHr.isDemo,
              })
              .onConflictDoNothing();
          }
        }
        await tx
          .delete(homeroomAssignments)
          .where(inArray(homeroomAssignments.classId, dropIds));

        // 8. Hapus baris kelas pecahan (class_subjects duplikat ikut bersih lewat ON DELETE CASCADE)
        await tx.delete(classes).where(inArray(classes.id, dropIds));

        await tx.insert(auditLogs).values({
          actorProfileId: null,
          actorName: 'Sistem E-RAPOR PQPS',
          actorRole: 'admin',
          action: 'MERGE_COMBINED_CLASS',
          entityType: 'class',
          entityId: String(keep.id),
          summary: `Penggabungan otomatis kelas "${keep.name}" (ID digabung: ${dropIds.join(', ')} → ID utama ${keep.id}, kelompok Ikhwan & Akhwat / LP).`,
        });

        mergedTargets.push({
          keepClassId: keep.id,
          academicYearId: keep.academicYearId,
          name: keep.name,
        });
      }
    });

    // 9. Setelah transaksi commit, hitung ulang peringkat & ringkasan rapor gabungan pada seluruh semester tahun ajaran tersebut
    for (const target of mergedTargets) {
      const yearSems = await db
        .select({ id: semesters.id })
        .from(semesters)
        .where(eq(semesters.academicYearId, target.academicYearId));
      for (const sem of yearSems) {
        await recalculateClassAutoRankings(target.keepClassId, sem.id, null, false);
      }
    }
  } catch (err) {
    console.warn(
      'Catatan penggabungan otomatis kelas gabungan (non-fatal):',
      err instanceof Error ? err.message : ''
    );
  }
}

async function runCoreSetup() {
  await ensureAdditiveV130Schema();
  await ensureSuperAdminMigration();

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

  // 2. Rentang predikat nilai default — dilindungi advisory lock agar cold start paralel tidak pernah membuat duplikat
  await ensureGradeCategoriesCleanAndAligned();

  // 3. Template capaian kompetensi global default (dipastikan unik per kategori)
  const cats = await db.select().from(gradeCategories);
  const existingGlobalTpls = await db
    .select()
    .from(competencyTemplates)
    .where(sql`${competencyTemplates.subjectId} IS NULL`);
  if (existingGlobalTpls.length === 0) {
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

  // 6. Pastikan kelas gabungan (seperti "Tahsin (Ikhwan & Akhwat)") tersatukan menjadi 1 kelas 'LP'
  //    agar seluruh santri laki-laki & perempuan dihitung dalam satu peringkat gabungan yang akurat.
  await ensureCombinedClassesMerged();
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
