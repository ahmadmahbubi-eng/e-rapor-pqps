import crypto from 'crypto';
import { Router } from 'express';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicYears,
  auditLogs,
  classes,
  classSubjects,
  competencyTemplates,
  gradeCategories,
  grades,
  homeroomAssignments,
  homeroomNotes,
  profiles,
  promotionDecisions,
  rankings,
  reportCards,
  reportVersions,
  semesters,
  studentEnrollments,
  students,
  subjects,
  teacherAssignments,
  teachers,
  userRoles,
} from '../db/schema.ts';
import {
  checkReportF4Fit,
  classMatchesGenderTab,
  generateCompetencyText,
  generateRankProgressText,
  getDisplayOfficialRank,
  getEffectiveRankingMode,
  getRankingModeLabel,
  getRankingTopLimit,
  getStudentNis,
  getUniqueSortedGradeCategories,
  normalizeClassGenderGroup,
} from '../shared/academic.ts';
import {
  type AuthRequest,
  appendBackupHistory,
  getAppSettings,
  isAdminLikeRole,
  isSessionAdmin,
  requireAuth,
  requireRole,
  saveAppSettings,
  verifyPassword,
  writeAuditLog,
} from './auth.ts';
import {
  buildFullBackupBundle,
  computeBackupChecksum as computeBackupChecksumShared,
  getBackupSnapshotById,
  listBackupSnapshots,
  SUPPORTED_BACKUP_VERSIONS as SHARED_SUPPORTED_BACKUP_VERSIONS,
} from './backupService.ts';
import {
  buildBulkFullReportCards,
  buildFullReportCard,
  getClassStudentsForYear,
  getClassStudentsLiteForYear,
  getClassSubjectsOrdered,
  getCompetencyTemplatesCached,
  getGradeCategoriesCached,
  recalculateClassAutoRankings,
} from './helpers.ts';
import { broadcastEvent } from './realtime.ts';
import type {
  CompetencyMethod,
  CompetencyTemplateDTO,
  GradeCategoryDTO,
  PromotionStatus,
  RankingMethod,
  ReportStatus,
} from '../shared/types.ts';

export const academicRouter = Router();

function canAccessClassSubject(req: AuthRequest, classId: number, subjectId: number): boolean {
  const session = req.session!;
  if (isSessionAdmin(session)) return true;
  if (session.homeroomClassIds.includes(classId)) return true;
  if (session.teacherAssignments.some((a) => a.classId === classId && a.subjectId === subjectId)) {
    return true;
  }
  return false;
}

async function getClassMemberIds(classId: number, academicYearId: number): Promise<Set<number>> {
  const members = await getClassStudentsForYear(classId, academicYearId);
  return new Set(members.map((m) => m.student.id));
}

function canManageClass(req: AuthRequest, classId: number): boolean {
  const session = req.session!;
  if (isSessionAdmin(session)) return true;
  if (session.homeroomClassIds.includes(classId)) return true;
  return false;
}

// ================= GRADES =================
academicRouter.get('/grades', requireAuth, async (req: AuthRequest, res) => {
  try {
    const semesterId = Number(req.query.semesterId || 0);
    const classId = Number(req.query.classId || 0);
    const subjectId = Number(req.query.subjectId || 0);
    const studentId = Number(req.query.studentId || 0);

    if (!semesterId) return res.status(400).json({ error: 'semesterId wajib disertakan.' });

    const session = req.session!;
    const isAdmin = isSessionAdmin(session);
    const conditions = [eq(grades.semesterId, semesterId)];
    if (classId) conditions.push(eq(grades.classId, classId));
    if (subjectId) conditions.push(eq(grades.subjectId, subjectId));
    if (studentId) conditions.push(eq(grades.studentId, studentId));

    // Push RBAC scope directly into SQL so Neon never transfers grades from other classes/subjects
    if (!isAdmin) {
      const scopeClauses = [];
      if (session.homeroomClassIds.length > 0) {
        scopeClauses.push(inArray(grades.classId, session.homeroomClassIds));
      }
      for (const a of session.teacherAssignments) {
        scopeClauses.push(and(eq(grades.classId, a.classId), eq(grades.subjectId, a.subjectId)));
      }
      if (scopeClauses.length === 0) {
        return res.json([]);
      }
      conditions.push(or(...scopeClauses)!);
    }

    const scoped = await db
      .select()
      .from(grades)
      .where(and(...conditions));

    const updaterIds = Array.from(
      new Set(scoped.map((g) => g.updatedById).filter((id): id is number => Boolean(id)))
    );
    const profs =
      updaterIds.length > 0
        ? await db
            .select({ id: profiles.id, fullName: profiles.fullName })
            .from(profiles)
            .where(inArray(profiles.id, updaterIds))
        : [];
    const profMap = new Map(profs.map((p) => [p.id, p.fullName]));

    res.json(
      scoped.map((g) => ({
        ...g,
        updatedAt: g.updatedAt.toISOString(),
        updatedByName: g.updatedById ? profMap.get(g.updatedById) || '' : '',
      }))
    );
  } catch (error) {
    console.error('Get grades error:', error);
    res.status(500).json({ error: 'Gagal memuat data nilai.' });
  }
});

// Upsert single grade with version conflict check & RBAC
academicRouter.post('/grades', requireAuth, async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const studentId = Number(b.studentId);
    const subjectId = Number(b.subjectId);
    const classId = Number(b.classId);
    const semesterId = Number(b.semesterId);
    const isNotApplicable = Boolean(b.isNotApplicable);
    const rawScore = b.score === '' || b.score === null || b.score === undefined ? null : Number(b.score);
    const requestedMethod: CompetencyMethod | undefined =
      b.competencyMethod === 'manual' ||
      b.competencyMethod === 'auto_edited' ||
      b.competencyMethod === 'auto'
        ? b.competencyMethod
        : undefined;
    const advice = String(b.advice || '').trim();
    const expectedVersion = b.expectedVersion !== undefined ? Number(b.expectedVersion) : undefined;
    const forceOverwrite = Boolean(b.forceOverwrite);

    if (!studentId || !subjectId || !classId || !semesterId) {
      return res.status(400).json({ error: 'Data santri, kelas, mapel, dan semester wajib lengkap.' });
    }

    if (!canAccessClassSubject(req, classId, subjectId)) {
      return res.status(403).json({
        error: 'Anda tidak memiliki penugasan untuk mengisi nilai pada kelas/mapel ini.',
      });
    }

    if (!isNotApplicable && rawScore !== null) {
      if (!Number.isFinite(rawScore) || rawScore < 0 || rawScore > 100) {
        return res.status(400).json({ error: 'Nilai harus berupa angka antara 0 sampai 100.' });
      }
    }

    const [semRows, rcRows, existingRows, cats, tpls, subjRow] = await Promise.all([
      db
        .select({
          id: semesters.id,
          academicYearId: semesters.academicYearId,
          isGradingOpen: semesters.isGradingOpen,
        })
        .from(semesters)
        .where(eq(semesters.id, semesterId))
        .limit(1),
      db
        .select({ isLocked: reportCards.isLocked, finalizedAt: reportCards.finalizedAt })
        .from(reportCards)
        .where(and(eq(reportCards.studentId, studentId), eq(reportCards.semesterId, semesterId)))
        .limit(1),
      db
        .select()
        .from(grades)
        .where(
          and(
            eq(grades.studentId, studentId),
            eq(grades.subjectId, subjectId),
            eq(grades.semesterId, semesterId)
          )
        )
        .limit(1),
      getGradeCategoriesCached(),
      getCompetencyTemplatesCached(),
      db.select({ id: subjects.id, name: subjects.name }).from(subjects).where(eq(subjects.id, subjectId)).limit(1),
    ]);

    const sem = semRows[0];
    if (!sem) return res.status(404).json({ error: 'Semester tidak ditemukan.' });
    if (!sem.isGradingOpen && !isAdminLikeRole(req.activeRole)) {
      return res.status(403).json({ error: 'Periode pengisian nilai untuk semester ini sudah ditutup.' });
    }

    const rc = rcRows[0];
    if (rc?.isLocked && !isAdminLikeRole(req.activeRole)) {
      return res.status(403).json({
        error: 'Rapor santri ini sudah difinalisasi dan dikunci. Hubungi Admin untuk membuka kunci.',
      });
    }

    const existing = existingRows[0];
    if (existing?.isLocked && !isAdminLikeRole(req.activeRole)) {
      return res.status(403).json({ error: 'Nilai ini telah dikunci.' });
    }

    // Optimistic concurrency conflict check (prevents silent overwrite during offline sync)
    if (
      existing &&
      expectedVersion !== undefined &&
      !forceOverwrite &&
      existing.version !== expectedVersion
    ) {
      return res.status(409).json({
        conflict: true,
        error: 'Nilai ini baru saja diubah oleh pengguna lain. Tinjau perbedaan sebelum menyimpan.',
        serverGrade: existing,
      });
    }

    const [classMemberCheck, enrollmentRows] = await Promise.all([
      !isAdminLikeRole(req.activeRole)
        ? getClassMemberIds(classId, sem.academicYearId)
        : Promise.resolve(null),
      db
        .select({ id: studentEnrollments.id })
        .from(studentEnrollments)
        .where(
          and(
            eq(studentEnrollments.studentId, studentId),
            eq(studentEnrollments.academicYearId, sem.academicYearId)
          )
        )
        .limit(1),
    ]);

    if (classMemberCheck && !classMemberCheck.has(studentId)) {
      return res.status(403).json({ error: 'Santri tersebut bukan anggota kelas yang dipilih.' });
    }

    const enrollment = enrollmentRows[0];

    const finalScore = isNotApplicable || rawScore === null ? null : Math.round(rawScore);
    const autoGen = generateCompetencyText(
      finalScore,
      subjectId,
      subjRow[0]?.name || 'Mata Pelajaran',
      cats as GradeCategoryDTO[],
      tpls as CompetencyTemplateDTO[]
    );

    const finalPredicate = isNotApplicable || finalScore === null ? '' : autoGen.predicate;
    // Backend protection: never overwrite existing manual/auto_edited competency when caller only updates score
    const preserveExistingManual =
      !isNotApplicable &&
      requestedMethod === undefined &&
      existing &&
      (existing.competencyMethod === 'manual' || existing.competencyMethod === 'auto_edited') &&
      Boolean(existing.competencyText);
    const competencyMethod: CompetencyMethod = preserveExistingManual
      ? (existing!.competencyMethod as CompetencyMethod)
      : requestedMethod ?? 'auto';
    const finalCompetency = isNotApplicable
      ? ''
      : preserveExistingManual
      ? existing!.competencyText || ''
      : competencyMethod === 'auto'
      ? autoGen.text
      : String(b.competencyText || '').trim() || existing?.competencyText || autoGen.text;

    const nextVersion = existing ? existing.version + 1 : 1;

    const saved = (
      await db
        .insert(grades)
        .values({
          studentId,
          enrollmentId: enrollment?.id ?? null,
          subjectId,
          classId,
          semesterId,
          score: finalScore,
          isNotApplicable,
          predicate: finalPredicate,
          competencyText: finalCompetency,
          competencyMethod,
          advice: isNotApplicable ? '' : advice,
          enteredById: existing?.enteredById ?? req.session!.profileId,
          updatedById: req.session!.profileId,
          isLocked: false,
          version: nextVersion,
          isDemo: existing?.isDemo ?? false,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [grades.studentId, grades.subjectId, grades.semesterId],
          set: {
            classId,
            score: finalScore,
            isNotApplicable,
            predicate: finalPredicate,
            competencyText: finalCompetency,
            competencyMethod,
            advice: isNotApplicable ? '' : advice,
            updatedById: req.session!.profileId,
            version: nextVersion,
            updatedAt: new Date(),
          },
        })
        .returning()
    )[0];

    await recalculateClassAutoRankings(
      classId,
      semesterId,
      req.session!.profileId,
      Boolean(rc?.finalizedAt)
    );

    const stuRow = (await db.select({ fullName: students.fullName }).from(students).where(eq(students.id, studentId)).limit(1))[0];
    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: existing ? 'UPDATE_GRADE' : 'CREATE_GRADE',
      entityType: 'grade',
      entityId: saved.id,
      summary: `${existing ? 'Mengubah' : 'Mengisi'} nilai ${subjRow[0]?.name || 'Mapel'} untuk ${stuRow?.fullName || 'Santri'}: ${isNotApplicable ? 'Tidak Berlaku (-)' : finalScore ?? 'Kosong'}`,
      oldValue: existing ? { score: existing.score, isNotApplicable: existing.isNotApplicable, competencyText: existing.competencyText } : null,
      newValue: { score: saved.score, isNotApplicable: saved.isNotApplicable, competencyText: saved.competencyText, advice: saved.advice },
    });

    await broadcastEvent('grade:updated', { classId, subjectId, studentId, semesterId });
    res.json({
      ...saved,
      updatedAt: saved.updatedAt.toISOString(),
      updatedByName: req.session!.fullName,
    });
  } catch (error) {
    console.error('Save grade error:', error);
    res.status(500).json({ error: 'Gagal menyimpan nilai ke database.' });
  }
});

// Batch save grades per class & subject
academicRouter.post('/grades/batch', requireAuth, async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.body?.classId);
    const subjectId = Number(req.body?.subjectId);
    const semesterId = Number(req.body?.semesterId);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!classId || !subjectId || !semesterId) {
      return res.status(400).json({ error: 'classId, subjectId, dan semesterId wajib diisi.' });
    }
    if (!canAccessClassSubject(req, classId, subjectId)) {
      return res.status(403).json({ error: 'Anda tidak memiliki akses pada kelas/mapel ini.' });
    }

    const sem = (await db.select().from(semesters).where(eq(semesters.id, semesterId)).limit(1))[0];
    if (!sem) return res.status(404).json({ error: 'Semester tidak ditemukan.' });
    if (!sem.isGradingOpen && !isAdminLikeRole(req.activeRole)) {
      return res.status(403).json({ error: 'Periode pengisian nilai sudah ditutup.' });
    }

    const [cats, tpls, subjRow] = await Promise.all([
      getGradeCategoriesCached(),
      getCompetencyTemplatesCached(),
      db.select({ id: subjects.id, name: subjects.name }).from(subjects).where(eq(subjects.id, subjectId)).limit(1),
    ]);

    const classMemberIds = !isAdminLikeRole(req.activeRole)
      ? await getClassMemberIds(classId, sem.academicYearId)
      : null;

    const candidateStudentIds: number[] = Array.from(
      new Set<number>(
        items
          .map((it: { studentId?: unknown }) => Number(it?.studentId || 0))
          .filter((id: number) => Number.isInteger(id) && id > 0)
      )
    );

    if (classMemberIds) {
      for (const sid of candidateStudentIds) {
        if (!classMemberIds.has(sid)) {
          return res.status(403).json({ error: 'Terdapat santri yang bukan anggota kelas yang dipilih.' });
        }
      }
    }

    let savedCount = 0;
    const skippedLocked: number[] = [];

    if (candidateStudentIds.length > 0) {
      // Prefetch report_cards & existing grades in 2 queries instead of 2*N queries!
      const [rcRows, existingGradeRows] = await Promise.all([
        db
          .select({ studentId: reportCards.studentId, isLocked: reportCards.isLocked })
          .from(reportCards)
          .where(
            and(
              inArray(reportCards.studentId, candidateStudentIds),
              eq(reportCards.semesterId, semesterId)
            )
          ),
        db
          .select()
          .from(grades)
          .where(
            and(
              inArray(grades.studentId, candidateStudentIds),
              eq(grades.subjectId, subjectId),
              eq(grades.semesterId, semesterId)
            )
          ),
      ]);

      const lockedStudentSet = new Set(rcRows.filter((r) => r.isLocked).map((r) => r.studentId));
      const existingByStudent = new Map(existingGradeRows.map((g) => [g.studentId, g]));
      const now = new Date();
      const upsertByStudent = new Map<number, typeof grades.$inferInsert>();

      for (const item of items) {
        const studentId = Number(item.studentId);
        if (!studentId) continue;

        if (lockedStudentSet.has(studentId) && !isAdminLikeRole(req.activeRole)) {
          skippedLocked.push(studentId);
          continue;
        }

        const isNotApplicable = Boolean(item.isNotApplicable);
        const rawScore =
          item.score === '' || item.score === null || item.score === undefined
            ? null
            : Number(item.score);
        if (!isNotApplicable && rawScore !== null && (rawScore < 0 || rawScore > 100 || !Number.isFinite(rawScore))) {
          continue;
        }

        const finalScore = isNotApplicable || rawScore === null ? null : Math.round(rawScore);
        const requestedMethod: CompetencyMethod | undefined =
          item.competencyMethod === 'manual' ||
          item.competencyMethod === 'auto_edited' ||
          item.competencyMethod === 'auto'
            ? item.competencyMethod
            : undefined;

        const autoGen = generateCompetencyText(
          finalScore,
          subjectId,
          subjRow[0]?.name || 'Mapel',
          cats as GradeCategoryDTO[],
          tpls as CompetencyTemplateDTO[]
        );

        const existing = existingByStudent.get(studentId);
        const preserveManual =
          !isNotApplicable &&
          requestedMethod === undefined &&
          existing &&
          (existing.competencyMethod === 'manual' || existing.competencyMethod === 'auto_edited') &&
          Boolean(existing.competencyText);
        const method: CompetencyMethod = preserveManual
          ? (existing!.competencyMethod as CompetencyMethod)
          : requestedMethod ?? 'auto';
        const finalComp = isNotApplicable
          ? ''
          : preserveManual
          ? existing!.competencyText || ''
          : method === 'auto'
          ? autoGen.text
          : String(item.competencyText || '').trim() || existing?.competencyText || autoGen.text;

        upsertByStudent.set(studentId, {
          studentId,
          subjectId,
          classId,
          semesterId,
          score: finalScore,
          isNotApplicable,
          predicate: isNotApplicable || finalScore === null ? '' : autoGen.predicate,
          competencyText: finalComp,
          competencyMethod: method,
          advice: isNotApplicable ? '' : String(item.advice || '').trim(),
          enteredById: existing?.enteredById ?? req.session!.profileId,
          updatedById: req.session!.profileId,
          isLocked: false,
          version: existing ? existing.version + 1 : 1,
          isDemo: existing?.isDemo ?? false,
          updatedAt: now,
        });
      }

      const gradePayloads = Array.from(upsertByStudent.values());
      for (let i = 0; i < gradePayloads.length; i += 100) {
        const chunk = gradePayloads.slice(i, i + 100);
        await db
          .insert(grades)
          .values(chunk)
          .onConflictDoUpdate({
            target: [grades.studentId, grades.subjectId, grades.semesterId],
            set: {
              score: sql`excluded.score`,
              isNotApplicable: sql`excluded.is_not_applicable`,
              predicate: sql`excluded.predicate`,
              competencyText: sql`excluded.competency_text`,
              competencyMethod: sql`excluded.competency_method`,
              advice: sql`excluded.advice`,
              updatedById: sql`excluded.updated_by_id`,
              version: sql`excluded.version`,
              updatedAt: sql`excluded.updated_at`,
            },
          });
      }
      savedCount = gradePayloads.length;
    }

    await recalculateClassAutoRankings(classId, semesterId, req.session!.profileId);
    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'BATCH_SAVE_GRADES',
      entityType: 'grade',
      entityId: `${classId}:${subjectId}`,
      summary: `Simpan nilai massal mapel ${subjRow[0]?.name || ''} (${savedCount} santri tersimpan)`,
    });

    await broadcastEvent('grade:updated', { classId, subjectId, semesterId, batch: true });
    res.json({ savedCount, skippedLockedCount: skippedLocked.length });
  } catch (error) {
    console.error('Batch save grades error:', error);
    res.status(500).json({ error: 'Gagal menyimpan nilai massal.' });
  }
});

// ================= RANKINGS =================
academicRouter.get('/rankings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.query.classId || 0);
    const semesterId = Number(req.query.semesterId || 0);
    if (!classId || !semesterId) {
      return res.status(400).json({ error: 'classId dan semesterId wajib diisi.' });
    }
    if (!canManageClass(req, classId)) {
      return res.status(403).json({ error: 'Hanya Wali Kelas atau Admin yang dapat mengakses ranking kelas ini.' });
    }

    const semRow = (
      await db
        .select({ id: semesters.id, academicYearId: semesters.academicYearId })
        .from(semesters)
        .where(eq(semesters.id, semesterId))
        .limit(1)
    )[0];
    if (!semRow) return res.status(404).json({ error: 'Semester tidak ditemukan.' });

    const [classStudents, classSubjs] = await Promise.all([
      getClassStudentsLiteForYear(classId, semRow.academicYearId),
      getClassSubjectsOrdered(classId),
    ]);
    const requiredIds = classSubjs.filter((s) => s.isRequired).map((s) => s.subjectId);
    const studentIds = classStudents.map((s) => s.student.id);

    const [rankRows, gradeRows] = await Promise.all([
      db
        .select()
        .from(rankings)
        .where(and(eq(rankings.classId, classId), eq(rankings.semesterId, semesterId))),
      // Narrow select: omit competencyText & advice (saves ~90% DB transfer!)
      studentIds.length > 0
        ? db
            .select({
              studentId: grades.studentId,
              subjectId: grades.subjectId,
              score: grades.score,
              isNotApplicable: grades.isNotApplicable,
            })
            .from(grades)
            .where(and(eq(grades.semesterId, semesterId), inArray(grades.studentId, studentIds)))
        : Promise.resolve(
            [] as Array<{
              studentId: number;
              subjectId: number;
              score: number | null;
              isNotApplicable: boolean;
            }>
          ),
    ]);

    const appSettings = await getAppSettings();
    const rankMap = new Map(rankRows.map((r) => [r.studentId, r]));

    const result = classStudents.map(({ student }) => {
      const r = rankMap.get(student.id);
      const stGrades = gradeRows.filter((g) => g.studentId === student.id);
      const completed = requiredIds.filter((sid) => {
        const g = stGrades.find((x) => x.subjectId === sid);
        return g && (g.isNotApplicable || g.score !== null);
      }).length;
      const isFinalized = r?.isFinalized ?? false;
      const effectiveAutoRank = isFinalized
        ? r?.autoRank ?? null
        : getDisplayOfficialRank(r?.autoRank, appSettings);
      const effectiveOfficialRank = isFinalized
        ? r?.officialRank ?? null
        : getDisplayOfficialRank(r?.officialRank, appSettings);
      return {
        id: r?.id,
        studentId: student.id,
        studentName: student.fullName,
        nis: getStudentNis(student) || null,
        nism: student.nism,
        gender: (student.gender === 'P' ? 'P' : 'L') as 'L' | 'P',
        classId,
        semesterId,
        averageScore: r?.averageScore ?? null,
        completedSubjects: completed,
        totalRequiredSubjects: requiredIds.length,
        isComplete: requiredIds.length > 0 && completed >= requiredIds.length,
        autoRank: effectiveAutoRank,
        manualRank: effectiveOfficialRank !== null ? r?.manualRank ?? null : null,
        officialRank: effectiveOfficialRank,
        method: (r?.method as RankingMethod) || 'auto',
        totalParticipants: r?.totalParticipants ?? 0,
        prevSemesterRank: r?.prevSemesterRank ?? null,
        prevTotalParticipants: r?.prevTotalParticipants ?? null,
        rankDelta: effectiveOfficialRank !== null ? r?.rankDelta ?? null : null,
        progressText: effectiveOfficialRank !== null ? r?.progressText ?? '' : '',
        manualReason: r?.manualReason ?? '',
        isSharedRank: r?.isSharedRank ?? false,
        isFinalized,
        needsReverification: r?.needsReverification ?? false,
      };
    });

    res.json(result);
  } catch (error) {
    console.error('Get rankings error:', error);
    res.status(500).json({ error: 'Gagal memuat data ranking.' });
  }
});

// Recalculate auto rankings (optional revertToAuto = true to discard manual overrides)
academicRouter.post('/rankings/calculate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.body?.classId);
    const semesterId = Number(req.body?.semesterId);
    const revertToAuto = Boolean(req.body?.revertToAuto);

    if (!classId || !semesterId) {
      return res.status(400).json({ error: 'classId dan semesterId wajib diisi.' });
    }
    if (!canManageClass(req, classId)) {
      return res.status(403).json({ error: 'Anda tidak memiliki hak mengatur ranking kelas ini.' });
    }

    if (revertToAuto) {
      const existing = await db
        .select()
        .from(rankings)
        .where(and(eq(rankings.classId, classId), eq(rankings.semesterId, semesterId)));
      const locked = existing.some((r) => r.isFinalized);
      if (locked && !isAdminLikeRole(req.activeRole)) {
        return res.status(403).json({ error: 'Ranking sudah difinalisasi. Hanya Admin yang dapat mengubahnya.' });
      }
      await db
        .update(rankings)
        .set({
          method: 'auto',
          manualRank: null,
          manualReason: '',
          progressText: '',
          isSharedRank: false,
          needsReverification: false,
          updatedById: req.session!.profileId,
          updatedAt: new Date(),
        })
        .where(and(eq(rankings.classId, classId), eq(rankings.semesterId, semesterId)));
    }

    await recalculateClassAutoRankings(classId, semesterId, req.session!.profileId);

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: revertToAuto ? 'REVERT_RANKING_AUTO' : 'CALCULATE_RANKING_AUTO',
      entityType: 'ranking',
      entityId: `${classId}:${semesterId}`,
      summary: revertToAuto
        ? 'Mengembalikan seluruh ranking kelas ke perhitungan otomatis'
        : 'Menghitung ulang ranking otomatis kelas',
    });

    await broadcastEvent('ranking:updated', { classId, semesterId });
    res.json({ ok: true });
  } catch (error) {
    console.error('Calculate rankings error:', error);
    res.status(500).json({ error: 'Gagal menghitung ranking otomatis.' });
  }
});

// Save manual / edited rankings with full validation & audit log
academicRouter.post('/rankings/manual', requireAuth, async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.body?.classId);
    const semesterId = Number(req.body?.semesterId);
    const items: Array<{
      studentId: number;
      manualRank: number | null;
      method: RankingMethod;
      manualReason?: string;
      progressText?: string;
      isSharedRank?: boolean;
    }> = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!classId || !semesterId) {
      return res.status(400).json({ error: 'classId dan semesterId wajib diisi.' });
    }
    if (!canManageClass(req, classId)) {
      return res.status(403).json({ error: 'Hanya Wali Kelas atau Admin yang dapat mengubah ranking.' });
    }

    const existingRows = await db
      .select()
      .from(rankings)
      .where(and(eq(rankings.classId, classId), eq(rankings.semesterId, semesterId)));
    const existingMap = new Map(existingRows.map((r) => [r.studentId, r]));

    if (existingRows.some((r) => r.isFinalized) && !isAdminLikeRole(req.activeRole)) {
      return res.status(403).json({ error: 'Ranking sudah difinalisasi dan dikunci.' });
    }

    const appSettings = await getAppSettings();
    const rankLimit = getRankingTopLimit(appSettings);

    if (rankLimit === 0) {
      const hasAnyManualRank = items.some(
        (it) => it.manualRank !== null && it.manualRank !== undefined
      );
      if (hasAnyManualRank) {
        return res.status(400).json({
          error: 'Ranking sedang dinonaktifkan pada Pengaturan Admin. Ubah kebijakan peringkat terlebih dahulu untuk menetapkan ranking manual.',
        });
      }
    }

    const totalEligible = existingRows.filter((r) => r.averageScore !== null).length;
    const classMax = Math.max(totalEligible, existingRows.length, items.length);
    const maxAllowedRank =
      rankLimit === null ? classMax : rankLimit === 0 ? 0 : Math.min(rankLimit, Math.max(classMax, 1));

    // Validate positive integers & range sesuai kebijakan peringkat aktif
    for (const it of items) {
      if (it.manualRank !== null && it.manualRank !== undefined) {
        if (!Number.isInteger(it.manualRank) || it.manualRank < 1 || it.manualRank > maxAllowedRank) {
          return res.status(400).json({
            error: `Ranking manual harus bilangan bulat antara 1 sampai ${maxAllowedRank} sesuai kebijakan peringkat aktif (${getRankingModeLabel(appSettings)}).`,
          });
        }
      }
    }

    // Check duplicate ranks unless intentionally marked isSharedRank
    const rankCounts = new Map<number, number[]>();
    for (const it of items) {
      const ex = existingMap.get(it.studentId);
      const effRank =
        rankLimit === 0
          ? null
          : it.method === 'auto'
          ? getDisplayOfficialRank(ex?.autoRank, appSettings)
          : it.manualRank;
      if (effRank !== null) {
        const arr = rankCounts.get(effRank) || [];
        arr.push(it.studentId);
        rankCounts.set(effRank, arr);
      }
    }
    for (const [rk, stuIds] of rankCounts.entries()) {
      if (stuIds.length > 1) {
        const allAllowedShared = stuIds.every((sid) => {
          const found = items.find((i) => i.studentId === sid);
          return found?.isSharedRank || found?.method === 'auto';
        });
        if (!allAllowedShared) {
          return res.status(400).json({
            error: `Peringkat ${rk} digunakan oleh ${stuIds.length} santri. Centang "Peringkat Bersama" jika memang sengaja ditetapkan sama.`,
          });
        }
      }
    }

    const changes: Array<Record<string, unknown>> = [];

    for (const it of items) {
      const ex = existingMap.get(it.studentId);
      if (!ex) continue;

      // Never create fictitious rank for students without any scores
      if (ex.averageScore === null && it.manualRank !== null) {
        continue;
      }

      const method: RankingMethod =
        rankLimit === 0
          ? 'auto'
          : it.method === 'manual' || it.method === 'auto_edited'
          ? it.method
          : 'auto';
      const normalizedManualRank = method === 'auto' ? null : it.manualRank;
      const officialRank =
        rankLimit === 0
          ? null
          : method === 'auto'
          ? getDisplayOfficialRank(ex.autoRank, appSettings)
          : normalizedManualRank;
      const autoProg = generateRankProgressText(
        officialRank,
        ex.prevSemesterRank,
        ex.totalParticipants || totalEligible,
        ex.prevTotalParticipants
      );

      // Santri di luar batas peringkat tidak menampilkan keterangan penurunan/perkembangan ranking
      const finalProgressText =
        officialRank === null
          ? ''
          : it.progressText !== undefined && it.progressText.trim() !== ''
          ? it.progressText.trim()
          : autoProg.text;
      const finalRankDelta = officialRank === null ? null : autoProg.delta;

      if (ex.officialRank !== officialRank || ex.method !== method) {
        changes.push({
          studentId: it.studentId,
          oldRank: ex.officialRank,
          newRank: officialRank,
          reason: it.manualReason || '',
        });
      }

      await db
        .update(rankings)
        .set({
          manualRank: normalizedManualRank,
          officialRank,
          method,
          rankDelta: finalRankDelta,
          progressText: finalProgressText,
          manualReason: String(it.manualReason || '').trim(),
          isSharedRank: officialRank !== null ? Boolean(it.isSharedRank) : false,
          needsReverification: false,
          updatedById: req.session!.profileId,
          updatedAt: new Date(),
        })
        .where(eq(rankings.id, ex.id));
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'UPDATE_RANKING_MANUAL',
      entityType: 'ranking',
      entityId: `${classId}:${semesterId}`,
      summary: `Menyimpan perubahan ranking kelas (${changes.length} perubahan peringkat)`,
      newValue: changes,
      reason: items.map((i) => i.manualReason).filter(Boolean).join('; ').slice(0, 300),
    });

    await broadcastEvent('ranking:updated', { classId, semesterId });
    res.json({ ok: true, changedCount: changes.length });
  } catch (error) {
    console.error('Save manual rankings error:', error);
    res.status(500).json({ error: 'Gagal menyimpan ranking manual.' });
  }
});

// Finalize rankings for a class
academicRouter.post('/rankings/finalize', requireAuth, async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.body?.classId);
    const semesterId = Number(req.body?.semesterId);
    if (!classId || !semesterId) return res.status(400).json({ error: 'classId dan semesterId wajib diisi.' });
    if (!canManageClass(req, classId)) {
      return res.status(403).json({ error: 'Tidak memiliki hak memfinalisasi ranking kelas ini.' });
    }
    await db
      .update(rankings)
      .set({ isFinalized: true, needsReverification: false, updatedById: req.session!.profileId, updatedAt: new Date() })
      .where(and(eq(rankings.classId, classId), eq(rankings.semesterId, semesterId)));

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'FINALIZE_RANKING',
      entityType: 'ranking',
      entityId: `${classId}:${semesterId}`,
      summary: 'Memfinalisasi ranking resmi kelas',
    });
    await broadcastEvent('ranking:updated', { classId, semesterId, finalized: true });
    res.json({ ok: true });
  } catch (error) {
    console.error('Finalize rankings error:', error);
    res.status(500).json({ error: 'Gagal memfinalisasi ranking.' });
  }
});

// ================= HOMEROOM NOTES =================
academicRouter.get('/homeroom-notes', requireAuth, async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.query.classId || 0);
    const semesterId = Number(req.query.semesterId || 0);
    if (!classId || !semesterId) return res.status(400).json({ error: 'classId & semesterId wajib diisi.' });
    if (!canManageClass(req, classId)) return res.status(403).json({ error: 'Akses ditolak.' });

    const rows = await db
      .select()
      .from(homeroomNotes)
      .where(and(eq(homeroomNotes.classId, classId), eq(homeroomNotes.semesterId, semesterId)));
    res.json(rows);
  } catch (error) {
    console.error('Get homeroom notes error:', error);
    res.status(500).json({ error: 'Gagal memuat catatan wali kelas.' });
  }
});

academicRouter.post('/homeroom-notes', requireAuth, async (req: AuthRequest, res) => {
  try {
    const studentId = Number(req.body?.studentId);
    const classId = Number(req.body?.classId);
    const semesterId = Number(req.body?.semesterId);
    const noteText = String(req.body?.noteText || '').trim();

    if (!studentId || !classId || !semesterId) {
      return res.status(400).json({ error: 'studentId, classId, dan semesterId wajib diisi.' });
    }
    if (!canManageClass(req, classId)) {
      return res.status(403).json({ error: 'Hanya Wali Kelas atau Admin yang dapat mengisi catatan.' });
    }
    if (!isAdminLikeRole(req.activeRole)) {
      const semRow = (await db.select().from(semesters).where(eq(semesters.id, semesterId)).limit(1))[0];
      if (!semRow) return res.status(404).json({ error: 'Semester tidak ditemukan.' });
      const classMemberIds = await getClassMemberIds(classId, semRow.academicYearId);
      if (!classMemberIds.has(studentId)) {
        return res.status(403).json({ error: 'Santri tersebut bukan anggota kelas binaan Anda.' });
      }
    }

    const rc = (
      await db
        .select()
        .from(reportCards)
        .where(and(eq(reportCards.studentId, studentId), eq(reportCards.semesterId, semesterId)))
        .limit(1)
    )[0];
    if (rc?.isLocked && !isAdminLikeRole(req.activeRole)) {
      return res.status(403).json({ error: 'Rapor sudah dikunci. Minta Admin membuka kunci terlebih dahulu.' });
    }

    const saved = (
      await db
        .insert(homeroomNotes)
        .values({
          studentId,
          classId,
          semesterId,
          noteText,
          updatedById: req.session!.profileId,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [homeroomNotes.studentId, homeroomNotes.semesterId],
          set: {
            noteText,
            updatedById: req.session!.profileId,
            updatedAt: new Date(),
          },
        })
        .returning()
    )[0];

    await broadcastEvent('report:updated', { classId, studentId, semesterId });
    res.json(saved);
  } catch (error) {
    console.error('Save homeroom note error:', error);
    res.status(500).json({ error: 'Gagal menyimpan catatan wali kelas.' });
  }
});

// ================= PROMOTION DECISIONS (SEMESTER 2 ONLY) =================
academicRouter.get('/promotions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.query.classId || 0);
    const semesterId = Number(req.query.semesterId || 0);
    if (!classId || !semesterId) return res.status(400).json({ error: 'classId & semesterId wajib diisi.' });
    if (!canManageClass(req, classId)) return res.status(403).json({ error: 'Akses ditolak.' });

    const sem = (await db.select().from(semesters).where(eq(semesters.id, semesterId)).limit(1))[0];
    if (!sem) return res.status(404).json({ error: 'Semester tidak ditemukan.' });

    const classStudents = await getClassStudentsForYear(classId, sem.academicYearId);
    const studentIds = classStudents.map((s) => s.student.id);
    const clsRow = (await db.select().from(classes).where(eq(classes.id, classId)).limit(1))[0];

    const [promos, ranks] = await Promise.all([
      studentIds.length > 0
        ? db
            .select()
            .from(promotionDecisions)
            .where(
              and(
                eq(promotionDecisions.semesterId, semesterId),
                inArray(promotionDecisions.studentId, studentIds)
              )
            )
        : Promise.resolve([]),
      db
        .select()
        .from(rankings)
        .where(and(eq(rankings.classId, classId), eq(rankings.semesterId, semesterId))),
    ]);

    const promoMap = new Map(promos.map((p) => [p.studentId, p]));
    const rankMap = new Map(ranks.map((r) => [r.studentId, r]));

    res.json(
      classStudents.map(({ student }) => {
        const p = promoMap.get(student.id);
        const r = rankMap.get(student.id);
        return {
          id: p?.id,
          studentId: student.id,
          studentName: student.fullName,
          nis: getStudentNis(student) || null,
          nism: student.nism,
          gender: (student.gender === 'P' ? 'P' : 'L') as 'L' | 'P',
          semesterId,
          fromClassId: classId,
          fromClassName: clsRow?.name || '-',
          averageScore: r?.averageScore ?? null,
          officialRank: r?.officialRank ?? null,
          status: (p?.status as PromotionStatus) || 'belum_diputuskan',
          targetClassName: p?.targetClassName || '',
          targetClassId: p?.targetClassId ?? null,
          internalReason: p?.internalReason || '',
          reportNote: p?.reportNote || '',
          isApproved: p?.isApproved ?? false,
          isPromotedToNextYear: p?.isPromotedToNextYear ?? false,
        };
      })
    );
  } catch (error) {
    console.error('Get promotions error:', error);
    res.status(500).json({ error: 'Gagal memuat keputusan kenaikan kelas.' });
  }
});

academicRouter.post('/promotions/batch', requireAuth, async (req: AuthRequest, res) => {
  try {
    const classId = Number(req.body?.classId);
    const semesterId = Number(req.body?.semesterId);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const approve = Boolean(req.body?.approve);

    if (!classId || !semesterId) return res.status(400).json({ error: 'classId & semesterId wajib diisi.' });
    if (!canManageClass(req, classId)) return res.status(403).json({ error: 'Akses ditolak.' });

    const sem = (await db.select().from(semesters).where(eq(semesters.id, semesterId)).limit(1))[0];
    if (!sem || sem.number !== 2) {
      return res.status(400).json({ error: 'Keputusan kenaikan kelas hanya berlaku pada Semester 2 (Genap).' });
    }

    if (approve && !isAdminLikeRole(req.activeRole)) {
      return res.status(403).json({ error: 'Hanya Admin yang dapat mengesahkan keputusan kenaikan kelas.' });
    }

    const classMemberIds = !isAdminLikeRole(req.activeRole)
      ? await getClassMemberIds(classId, sem.academicYearId)
      : null;

    for (const it of items) {
      const studentId = Number(it.studentId);
      if (!studentId) continue;
      if (classMemberIds && !classMemberIds.has(studentId)) {
        return res.status(403).json({ error: 'Terdapat santri yang bukan anggota kelas binaan Anda.' });
      }
      const status: PromotionStatus = ['naik_kelas', 'tidak_naik', 'lulus', 'belum_diputuskan'].includes(
        it.status
      )
        ? it.status
        : 'belum_diputuskan';

      await db
        .insert(promotionDecisions)
        .values({
          studentId,
          semesterId,
          fromClassId: classId,
          status,
          targetClassName: status === 'naik_kelas' ? String(it.targetClassName || '').trim() : '',
          targetClassId: it.targetClassId ? Number(it.targetClassId) : null,
          internalReason: String(it.internalReason || '').trim(),
          reportNote: String(it.reportNote || '').trim(),
          decidedById: req.session!.profileId,
          isApproved: approve ? true : Boolean(it.isApproved),
          approvedById: approve ? req.session!.profileId : null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [promotionDecisions.studentId, promotionDecisions.semesterId],
          set: {
            status,
            targetClassName: status === 'naik_kelas' ? String(it.targetClassName || '').trim() : '',
            targetClassId: it.targetClassId ? Number(it.targetClassId) : null,
            internalReason: String(it.internalReason || '').trim(),
            reportNote: String(it.reportNote || '').trim(),
            decidedById: req.session!.profileId,
            ...(approve ? { isApproved: true, approvedById: req.session!.profileId } : {}),
            updatedAt: new Date(),
          },
        });
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: approve ? 'APPROVE_PROMOTIONS' : 'SAVE_PROMOTIONS',
      entityType: 'promotion',
      entityId: `${classId}:${semesterId}`,
      summary: `${approve ? 'Mengesahkan' : 'Menyimpan'} keputusan kenaikan kelas (${items.length} santri)`,
    });
    await broadcastEvent('promotion:updated', { classId, semesterId });
    res.json({ ok: true });
  } catch (error) {
    console.error('Save promotions error:', error);
    res.status(500).json({ error: 'Gagal menyimpan keputusan kenaikan kelas.' });
  }
});

// Promote students to a new academic year (Admin only, preserves history, zero duplicates)
academicRouter.post('/promotions/execute-next-year', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const sourceSemesterId = Number(req.body?.sourceSemesterId);
    const targetAcademicYearId = Number(req.body?.targetAcademicYearId);
    const classId = Number(req.body?.classId);

    if (!sourceSemesterId || !targetAcademicYearId || !classId) {
      return res.status(400).json({ error: 'Parameter semester sumber, kelas, dan tahun ajaran tujuan wajib lengkap.' });
    }

    const [promos, targetClasses, sourceCls] = await Promise.all([
      db
        .select()
        .from(promotionDecisions)
        .where(
          and(
            eq(promotionDecisions.semesterId, sourceSemesterId),
            eq(promotionDecisions.fromClassId, classId)
          )
        ),
      db.select().from(classes).where(eq(classes.academicYearId, targetAcademicYearId)),
      db.select().from(classes).where(eq(classes.id, classId)).limit(1),
    ]);

    let promotedCount = 0;
    let retainedCount = 0;
    let alumniCount = 0;

    for (const p of promos) {
      if (p.isPromotedToNextYear) continue;
      if (p.status === 'belum_diputuskan') continue;

      if (p.status === 'lulus') {
        await db
          .update(students)
          .set({ status: 'alumni', currentClassId: null, updatedAt: new Date() })
          .where(eq(students.id, p.studentId));
        await db
          .update(promotionDecisions)
          .set({ isPromotedToNextYear: true, isApproved: true, approvedById: req.session!.profileId })
          .where(eq(promotionDecisions.id, p.id));
        alumniCount++;
      } else {
        const wantedName =
          p.status === 'naik_kelas' && p.targetClassName
            ? p.targetClassName
            : sourceCls[0]?.name || 'VII (Tujuh)';
        let destCls = targetClasses.find(
          (c) => c.name.toLowerCase() === wantedName.toLowerCase()
        );
        if (!destCls) {
          destCls = (
            await db
              .insert(classes)
              .values({
                name: wantedName,
                genderGroup: sourceCls[0]?.genderGroup || 'L',
                pesantrenLevel: sourceCls[0]?.pesantrenLevel || 'V (Lima)',
                levelOrder: (sourceCls[0]?.levelOrder || 1) + (p.status === 'naik_kelas' ? 1 : 0),
                academicYearId: targetAcademicYearId,
                isActive: true,
                isDemo: false,
              })
              .returning()
          )[0];
          targetClasses.push(destCls);
        }

        await db
          .insert(studentEnrollments)
          .values({
            studentId: p.studentId,
            classId: destCls.id,
            academicYearId: targetAcademicYearId,
            pesantrenClass: destCls.pesantrenLevel || 'V (Lima)',
            status: 'active',
            isDemo: false,
          })
          .onConflictDoUpdate({
            target: [studentEnrollments.studentId, studentEnrollments.academicYearId],
            set: { classId: destCls.id },
          });

        await db
          .update(students)
          .set({
            currentClassId: destCls.id,
            pesantrenClass: destCls.pesantrenLevel || undefined,
            updatedAt: new Date(),
          })
          .where(eq(students.id, p.studentId));

        await db
          .update(promotionDecisions)
          .set({ isPromotedToNextYear: true, isApproved: true, approvedById: req.session!.profileId })
          .where(eq(promotionDecisions.id, p.id));

        if (p.status === 'naik_kelas') promotedCount++;
        else retainedCount++;
      }
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'PROMOTE_NEXT_YEAR',
      entityType: 'promotion',
      entityId: `${classId}->${targetAcademicYearId}`,
      summary: `Promosi santri ke tahun ajaran baru: ${promotedCount} naik kelas, ${retainedCount} tetap, ${alumniCount} alumni`,
    });
    broadcastEvent('data:changed', { entity: 'promotion' });
    res.json({ promotedCount, retainedCount, alumniCount });
  } catch (error) {
    console.error('Execute next year promotion error:', error);
    res.status(500).json({ error: 'Gagal memproses promosi santri ke tahun ajaran baru.' });
  }
});

// ================= REPORT CARDS =================
academicRouter.get('/reports', requireAuth, async (req: AuthRequest, res) => {
  try {
    const semesterId = Number(req.query.semesterId || 0);
    const classId = Number(req.query.classId || 0);
    const genderFilter = String(req.query.gender || 'all').toUpperCase();
    const statusFilter = String(req.query.status || 'all');
    const q = String(req.query.q || '').trim().toLowerCase();

    if (!semesterId) return res.status(400).json({ error: 'semesterId wajib diisi.' });

    const sem = (await db.select().from(semesters).where(eq(semesters.id, semesterId)).limit(1))[0];
    if (!sem) return res.status(404).json({ error: 'Semester tidak ditemukan.' });

    const allClasses = await db
      .select()
      .from(classes)
      .where(eq(classes.academicYearId, sem.academicYearId))
      .orderBy(asc(classes.levelOrder), asc(classes.name));

    const session = req.session!;
    let targetClasses = allClasses;
    if (!isSessionAdmin(session)) {
      const allowedIds = new Set<number>([
        ...session.homeroomClassIds,
        ...session.teacherAssignments.map((a) => a.classId),
      ]);
      targetClasses = allClasses.filter((c) => allowedIds.has(c.id));
    }
    if (classId) {
      targetClasses = targetClasses.filter((c) => c.id === classId);
    }
    if (genderFilter === 'L' || genderFilter === 'P') {
      targetClasses = targetClasses.filter((c) => classMatchesGenderTab(c.genderGroup, genderFilter));
    }

    if (targetClasses.length === 0) {
      return res.json([]);
    }

    // Load students & subject counts ONLY for target classes first so all downstream queries are strictly scoped in SQL
    const classDataList = await Promise.all(
      targetClasses.map(async (cls) => {
        const [classStudents, classSubjs] = await Promise.all([
          getClassStudentsLiteForYear(cls.id, sem.academicYearId),
          getClassSubjectsOrdered(cls.id),
        ]);
        return { cls, classStudents, classSubjCount: classSubjs.length };
      })
    );

    const targetStudentIds = Array.from(
      new Set<number>(
        classDataList.flatMap((item) => item.classStudents.map((s) => s.student.id))
      )
    );
    if (targetStudentIds.length === 0) {
      return res.json([]);
    }

    const [rcRows, rankRows, noteRows, promoRows] = await Promise.all([
      db
        .select({
          id: reportCards.id,
          studentId: reportCards.studentId,
          status: reportCards.status,
          averageScore: reportCards.averageScore,
          completedSubjects: reportCards.completedSubjects,
          totalSubjects: reportCards.totalSubjects,
          isLocked: reportCards.isLocked,
          needsReverification: reportCards.needsReverification,
          finalizedAt: reportCards.finalizedAt,
        })
        .from(reportCards)
        .where(and(eq(reportCards.semesterId, semesterId), inArray(reportCards.studentId, targetStudentIds))),
      db
        .select({
          studentId: rankings.studentId,
          averageScore: rankings.averageScore,
          autoRank: rankings.autoRank,
          officialRank: rankings.officialRank,
          totalParticipants: rankings.totalParticipants,
          method: rankings.method,
        })
        .from(rankings)
        .where(and(eq(rankings.semesterId, semesterId), inArray(rankings.studentId, targetStudentIds))),
      db
        .select({
          studentId: homeroomNotes.studentId,
          noteText: homeroomNotes.noteText,
        })
        .from(homeroomNotes)
        .where(and(eq(homeroomNotes.semesterId, semesterId), inArray(homeroomNotes.studentId, targetStudentIds))),
      sem.number === 2
        ? db
            .select({
              studentId: promotionDecisions.studentId,
              status: promotionDecisions.status,
              targetClassName: promotionDecisions.targetClassName,
            })
            .from(promotionDecisions)
            .where(
              and(
                eq(promotionDecisions.semesterId, semesterId),
                inArray(promotionDecisions.studentId, targetStudentIds)
              )
            )
        : Promise.resolve(
            [] as Array<{ studentId: number; status: string; targetClassName: string | null }>
          ),
    ]);

    // Aggregate version counts in SQL ONLY for the matched report card IDs (never scan entire report_versions table!)
    const rcIds = rcRows.map((r) => r.id);
    const verCountRows =
      rcIds.length > 0
        ? await db
            .select({
              reportCardId: reportVersions.reportCardId,
              cnt: sql<number>`count(*)::int`,
            })
            .from(reportVersions)
            .where(inArray(reportVersions.reportCardId, rcIds))
            .groupBy(reportVersions.reportCardId)
        : [];

    const appSettings = await getAppSettings();
    const rcMap = new Map(rcRows.map((r) => [r.studentId, r]));
    const rankMap = new Map(rankRows.map((r) => [r.studentId, r]));
    const noteMap = new Map(noteRows.map((n) => [n.studentId, n]));
    const promoMap = new Map(promoRows.map((p) => [p.studentId, p]));
    const verCount = new Map(verCountRows.map((v) => [v.reportCardId, Number(v.cnt) || 0]));

    const results = [];
    for (const { cls, classStudents, classSubjCount } of classDataList) {
      const clsGender = normalizeClassGenderGroup(cls.genderGroup);
      for (const { student, pesantrenClass, generalClass } of classStudents) {
        if ((genderFilter === 'L' || genderFilter === 'P') && (!classId || clsGender !== 'LP')) {
          if ((student.gender || 'L') !== genderFilter) continue;
        }
        const stuNis = getStudentNis(student);
        if (
          q &&
          !student.fullName.toLowerCase().includes(q) &&
          !stuNis.toLowerCase().includes(q) &&
          !(student.nism || '').toLowerCase().includes(q) &&
          !(student.nisn || '').toLowerCase().includes(q)
        ) {
          continue;
        }
        const rc = rcMap.get(student.id);
        const rk = rankMap.get(student.id);
        const nt = noteMap.get(student.id);
        const pr = promoMap.get(student.id);
        const status: ReportStatus = (rc?.status as ReportStatus) || 'belum_diisi';
        if (statusFilter !== 'all' && status !== statusFilter) continue;

        const isLocked = rc?.isLocked ?? false;
        const autoRankDisplay = isLocked
          ? rk?.autoRank ?? null
          : getDisplayOfficialRank(rk?.autoRank, appSettings);
        const officialRankDisplay = isLocked
          ? rk?.officialRank ?? null
          : getDisplayOfficialRank(rk?.officialRank, appSettings);

        results.push({
          reportCardId: rc?.id ?? null,
          studentId: student.id,
          studentName: student.fullName,
          nis: stuNis || null,
          nism: student.nism,
          nisn: student.nisn,
          gender: (student.gender === 'P' ? 'P' : 'L') as 'L' | 'P',
          classId: cls.id,
          className: cls.name,
          genderGroup: normalizeClassGenderGroup(cls.genderGroup),
          pesantrenClass: pesantrenClass || cls.pesantrenLevel || 'IV (Empat)',
          generalClass: generalClass || student.generalClass || '',
          semesterId,
          status,
          averageScore: rc?.averageScore ?? rk?.averageScore ?? null,
          completedSubjects: rc?.completedSubjects ?? 0,
          totalSubjects: rc?.totalSubjects || classSubjCount,
          autoRank: autoRankDisplay,
          officialRank: officialRankDisplay,
          totalParticipants: rk?.totalParticipants ?? 0,
          rankingMethod: (rk?.method as RankingMethod) || 'auto',
          homeroomNote: nt?.noteText ?? '',
          promotionStatus: sem.number === 2 ? ((pr?.status as PromotionStatus) || 'belum_diputuskan') : null,
          targetClassName: sem.number === 2 ? pr?.targetClassName || '' : null,
          isLocked,
          needsReverification: rc?.needsReverification ?? false,
          finalizedAt: rc?.finalizedAt ? rc.finalizedAt.toISOString() : null,
          versionCount: rc ? verCount.get(rc.id) || 0 : 0,
        });
      }
    }

    res.json(results);
  } catch (error) {
    console.error('List reports error:', error);
    res.status(500).json({ error: 'Gagal memuat daftar rapor santri.' });
  }
});

// Single full report card for F4 Preview & PDF/Word/Excel generation (role-scoped to prevent IDOR)
academicRouter.get('/reports/student/:studentId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const studentId = Number(req.params.studentId);
    const semesterId = Number(req.query.semesterId || 0);
    if (!studentId || !semesterId) {
      return res.status(400).json({ error: 'studentId dan semesterId wajib diisi.' });
    }
    const report = await buildFullReportCard(studentId, semesterId);
    if (!report) return res.status(404).json({ error: 'Data rapor santri tidak ditemukan.' });

    const session = req.session!;
    const targetClassId = report.classInfo.id;
    if (!isSessionAdmin(session)) {
      const hasClassAccess =
        session.homeroomClassIds.includes(targetClassId) ||
        session.teacherAssignments.some((a) => a.classId === targetClassId);
      if (!hasClassAccess) {
        return res.status(403).json({ error: 'Anda tidak memiliki akses ke rapor santri kelas lain.' });
      }
    }

    const fitCheck = checkReportF4Fit(report);
    res.json({ report, fitCheck });
  } catch (error) {
    console.error('Get full report error:', error);
    res.status(500).json({ error: 'Gagal memuat detail rapor santri.' });
  }
});

// Bulk full report cards for an entire class, gender group, or selected studentIds
academicRouter.post('/reports/bulk-full', requireAuth, async (req: AuthRequest, res) => {
  try {
    const semesterId = Number(req.body?.semesterId || 0);
    const classId = Number(req.body?.classId || 0);
    const genderGroup = String(req.body?.genderGroup || 'ALL').toUpperCase();
    const studentIds: number[] = Array.isArray(req.body?.studentIds)
      ? req.body.studentIds.map(Number).filter(Boolean)
      : [];

    if (!semesterId) return res.status(400).json({ error: 'semesterId wajib diisi.' });

    const session = req.session!;
    if (!isSessionAdmin(session) && session.homeroomClassIds.length === 0) {
      return res.status(403).json({
        error: 'Unduh rapor massal hanya tersedia untuk Wali Kelas dan Admin.',
      });
    }
    if (classId && !canManageClass(req, classId)) {
      return res.status(403).json({
        error: 'Anda tidak memiliki hak mengunduh rapor kelas lain.',
      });
    }

    let targetIds = studentIds;
    if (targetIds.length === 0) {
      const sem = (await db.select().from(semesters).where(eq(semesters.id, semesterId)).limit(1))[0];
      if (!sem) return res.status(404).json({ error: 'Semester tidak ditemukan.' });
      if (classId) {
        const classStudents = await getClassStudentsForYear(classId, sem.academicYearId);
        targetIds = classStudents.map((s) => s.student.id);
      } else {
        const yearClasses = await db
          .select()
          .from(classes)
          .where(eq(classes.academicYearId, sem.academicYearId))
          .orderBy(asc(classes.levelOrder), asc(classes.name));
        const allowedClasses = yearClasses.filter((c) => {
          if (!canManageClass(req, c.id)) return false;
          if (
            (genderGroup === 'L' || genderGroup === 'P') &&
            !classMatchesGenderTab(c.genderGroup, genderGroup)
          ) {
            return false;
          }
          return true;
        });
        for (const c of allowedClasses) {
          const cs = await getClassStudentsForYear(c.id, sem.academicYearId);
          for (const item of cs) {
            if ((genderGroup === 'L' || genderGroup === 'P') && (item.student.gender || 'L') !== genderGroup) {
              continue;
            }
            targetIds.push(item.student.id);
          }
        }
      }
    }

    if (targetIds.length === 0) {
      return res.json({ reports: [] });
    }

    const allReports = await buildBulkFullReportCards(targetIds, semesterId);
    const unauthorized = allReports.some((r) => !canManageClass(req, r.classInfo.id));
    if (unauthorized) {
      return res.status(403).json({
        error: 'Terdapat santri dari kelas lain di luar penugasan Wali Kelas Anda.',
      });
    }

    res.json({ reports: allReports });
  } catch (error) {
    console.error('Bulk full reports error:', error);
    res.status(500).json({ error: 'Gagal menyiapkan data cetak rapor massal.' });
  }
});

// Finalize report card(s) — individual or class batch
academicRouter.post('/reports/finalize', requireAuth, async (req: AuthRequest, res) => {
  try {
    const semesterId = Number(req.body?.semesterId || 0);
    const classId = Number(req.body?.classId || 0);
    const studentIds: number[] = Array.isArray(req.body?.studentIds)
      ? req.body.studentIds.map(Number).filter(Boolean)
      : [];
    const forceIgnoreLengthWarning = Boolean(req.body?.forceIgnoreLengthWarning);

    if (!semesterId || !classId || studentIds.length === 0) {
      return res.status(400).json({ error: 'semesterId, classId, dan daftar santri wajib diisi.' });
    }
    if (!canManageClass(req, classId)) {
      return res.status(403).json({ error: 'Hanya Wali Kelas atau Admin yang dapat memfinalisasi rapor.' });
    }

    const sem = (await db.select().from(semesters).where(eq(semesters.id, semesterId)).limit(1))[0];
    if (!sem) return res.status(404).json({ error: 'Semester tidak ditemukan.' });

    const finalized: number[] = [];
    const blocked: Array<{ studentId: number; studentName: string; reasons: string[] }> = [];

    const classMemberIds = !isAdminLikeRole(req.activeRole)
      ? await getClassMemberIds(classId, sem.academicYearId)
      : null;
    if (classMemberIds && studentIds.some((sid) => !classMemberIds.has(sid))) {
      return res.status(403).json({ error: 'Terdapat santri yang bukan anggota kelas binaan Anda.' });
    }

    for (const sid of studentIds) {
      const full = await buildFullReportCard(sid, semesterId);
      if (!full) continue;

      const reasons: string[] = [];

      // Check incomplete grades
      const missingSubjs = full.subjects.filter((s) => !s.isNotApplicable && s.score === null);
      if (missingSubjs.length > 0) {
        reasons.push(`Masih ada ${missingSubjs.length} mata pelajaran yang belum diisi nilainya.`);
      }

      // Check Semester 2 promotion decision requirement (mandatory!)
      if (sem.number === 2) {
        if (!full.promotion || full.promotion.status === 'belum_diputuskan') {
          reasons.push('Keputusan kenaikan kelas Semester 2 belum ditetapkan.');
        }
      }

      // Check F4 1-page fit
      const fit = checkReportF4Fit(full);
      if (!fit.fitsOnOnePage && !forceIgnoreLengthWarning) {
        reasons.push(...fit.warnings);
      }

      if (reasons.length > 0) {
        blocked.push({
          studentId: sid,
          studentName: full.student.fullName,
          reasons,
        });
        continue;
      }

      // Lock grades for this student & semester
      await db
        .update(grades)
        .set({ isLocked: true })
        .where(and(eq(grades.studentId, sid), eq(grades.semesterId, semesterId)));

      // Lock ranking
      await db
        .update(rankings)
        .set({ isFinalized: true, needsReverification: false })
        .where(
          and(
            eq(rankings.studentId, sid),
            eq(rankings.classId, classId),
            eq(rankings.semesterId, semesterId)
          )
        );

      const savedRC = (
        await db
          .insert(reportCards)
          .values({
            studentId: sid,
            classId,
            semesterId,
            status: 'sudah_difinalisasi',
            averageScore: full.averageScore,
            completedSubjects: full.subjects.length,
            totalSubjects: full.subjects.length,
            isLocked: true,
            finalizedById: req.session!.profileId,
            finalizedAt: new Date(),
            needsReverification: false,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [reportCards.studentId, reportCards.semesterId],
            set: {
              status: 'sudah_difinalisasi',
              averageScore: full.averageScore,
              completedSubjects: full.subjects.length,
              totalSubjects: full.subjects.length,
              isLocked: true,
              finalizedById: req.session!.profileId,
              finalizedAt: new Date(),
              needsReverification: false,
              updatedAt: new Date(),
            },
          })
          .returning()
      )[0];

      // Save immutable report version snapshot (query MAX version number instead of pulling all old snapshot JSON blobs!)
      const maxVerRow = (
        await db
          .select({
            maxVer: sql<number>`COALESCE(MAX(${reportVersions.versionNumber}), 0)::int`,
          })
          .from(reportVersions)
          .where(eq(reportVersions.reportCardId, savedRC.id))
      )[0];
      const nextVer = (Number(maxVerRow?.maxVer) || 0) + 1;
      await db.insert(reportVersions).values({
        reportCardId: savedRC.id,
        versionNumber: nextVer,
        snapshotJson: JSON.stringify(full),
        createdById: req.session!.profileId,
        note: `Finalisasi versi ${nextVer} oleh ${req.session!.fullName}`,
      });

      finalized.push(sid);
    }

    if (finalized.length > 0) {
      await writeAuditLog({
        session: req.session!,
        activeRole: req.activeRole,
        action: 'FINALIZE_REPORTS',
        entityType: 'report_card',
        entityId: `${classId}:${semesterId}`,
        summary: `Memfinalisasi dan mengunci ${finalized.length} rapor santri`,
      });
      await broadcastEvent('report:updated', { classId, semesterId, finalizedCount: finalized.length });
    }

    res.json({ finalizedCount: finalized.length, finalized, blocked });
  } catch (error) {
    console.error('Finalize reports error:', error);
    res.status(500).json({ error: 'Gagal memfinalisasi rapor.' });
  }
});

// Admin-only unlock report card with mandatory reason
academicRouter.post('/reports/unlock', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const studentId = Number(req.body?.studentId);
    const semesterId = Number(req.body?.semesterId);
    const reason = String(req.body?.reason || '').trim();

    if (!studentId || !semesterId) {
      return res.status(400).json({ error: 'studentId dan semesterId wajib diisi.' });
    }
    if (reason.length < 5) {
      return res.status(400).json({ error: 'Alasan pembukaan kunci rapor wajib diisi (minimal 5 karakter).' });
    }

    const rc = (
      await db
        .select()
        .from(reportCards)
        .where(and(eq(reportCards.studentId, studentId), eq(reportCards.semesterId, semesterId)))
        .limit(1)
    )[0];
    if (!rc) return res.status(404).json({ error: 'Rapor tidak ditemukan.' });

    await db
      .update(grades)
      .set({ isLocked: false })
      .where(and(eq(grades.studentId, studentId), eq(grades.semesterId, semesterId)));

    await db
      .update(rankings)
      .set({ isFinalized: false, needsReverification: true })
      .where(and(eq(rankings.studentId, studentId), eq(rankings.semesterId, semesterId)));

    await db
      .update(reportCards)
      .set({
        isLocked: false,
        status: 'siap_diverifikasi',
        unlockedById: req.session!.profileId,
        unlockedAt: new Date(),
        unlockReason: reason,
        needsReverification: true,
        updatedAt: new Date(),
      })
      .where(eq(reportCards.id, rc.id));

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'UNLOCK_REPORT',
      entityType: 'report_card',
      entityId: rc.id,
      summary: `Admin membuka kunci rapor santri #${studentId}`,
      reason,
    });
    await broadcastEvent('report:updated', { classId: rc.classId, studentId, semesterId, unlocked: true });
    res.json({ ok: true });
  } catch (error) {
    console.error('Unlock report error:', error);
    res.status(500).json({ error: 'Gagal membuka kunci rapor.' });
  }
});

// ================= SETTINGS, TEMPLATES, AUDIT LOGS, DEMO & BACKUP =================
academicRouter.get('/audit-logs', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 80)));
    const offset = Math.max(0, Number(req.query.offset || 0));
    const entityType = String(req.query.entityType || 'all');
    const includeDiff = String(req.query.includeDiff || '0') === '1';

    const whereClause = entityType !== 'all' ? eq(auditLogs.entityType, entityType) : undefined;

    if (includeDiff) {
      const base = db
        .select({
          id: auditLogs.id,
          actorName: auditLogs.actorName,
          actorRole: auditLogs.actorRole,
          action: auditLogs.action,
          entityType: auditLogs.entityType,
          entityId: auditLogs.entityId,
          summary: auditLogs.summary,
          oldValueJson: auditLogs.oldValueJson,
          newValueJson: auditLogs.newValueJson,
          reason: auditLogs.reason,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs);
      const rows = await (whereClause ? base.where(whereClause) : base)
        .orderBy(desc(auditLogs.createdAt))
        .limit(limit)
        .offset(offset);
      return res.json(
        rows.map((r) => ({
          ...r,
          oldValueJson: r.oldValueJson ?? null,
          newValueJson: r.newValueJson ?? null,
          entityId: r.entityId || '',
          reason: r.reason || '',
          createdAt: r.createdAt.toISOString(),
        }))
      );
    }

    const baseLite = db
      .select({
        id: auditLogs.id,
        actorName: auditLogs.actorName,
        actorRole: auditLogs.actorRole,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        summary: auditLogs.summary,
        reason: auditLogs.reason,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs);
    const rows = await (whereClause ? baseLite.where(whereClause) : baseLite)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset(offset);

    res.json(
      rows.map((r) => ({
        ...r,
        oldValueJson: null,
        newValueJson: null,
        entityId: r.entityId || '',
        reason: r.reason || '',
        createdAt: r.createdAt.toISOString(),
      }))
    );
  } catch (error) {
    console.error('Get audit logs error:', error);
    res.status(500).json({ error: 'Gagal memuat riwayat perubahan.' });
  }
});

academicRouter.put('/settings', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const prevSettings = await getAppSettings();
    const prevRankMode = getEffectiveRankingMode(prevSettings);

    const saved = await saveAppSettings(req.body || {}, req.session!.profileId, req.session!.fullName);
    const nextRankMode = getEffectiveRankingMode(saved);

    // Bila kebijakan peringkat diubah oleh Admin, sinkronkan ranking aktif yang BELUM difinalisasi
    // (arsip rapor/ranking yang sudah difinalisasi tetap tidak disentuh).
    if (prevRankMode !== nextRankMode) {
      const activeSem = (
        await db
          .select({ id: semesters.id })
          .from(semesters)
          .where(eq(semesters.isActive, true))
          .limit(1)
      )[0];
      if (activeSem) {
        const rankedClassRows = await db
          .selectDistinct({ classId: rankings.classId })
          .from(rankings)
          .where(and(eq(rankings.semesterId, activeSem.id), eq(rankings.isFinalized, false)));
        for (const row of rankedClassRows) {
          await recalculateClassAutoRankings(
            row.classId,
            activeSem.id,
            req.session!.profileId,
            false,
            { preserveFinalized: true }
          );
        }
      }
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'UPDATE_SETTINGS',
      entityType: 'settings',
      summary:
        prevRankMode !== nextRankMode
          ? `Memperbarui pengaturan lembaga & kebijakan peringkat (${getRankingModeLabel(saved)})`
          : 'Memperbarui pengaturan lembaga dan format rapor',
    });
    broadcastEvent('settings:updated', {});
    res.json(saved);
  } catch (error) {
    console.error('Update settings error:', error);
    res.status(500).json({ error: 'Gagal menyimpan pengaturan.' });
  }
});

academicRouter.put('/settings/grade-categories', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const items = Array.isArray(req.body?.categories) ? req.body.categories : [];
    for (const item of items) {
      if (!item.id) continue;
      await db
        .update(gradeCategories)
        .set({
          minScore: Number(item.minScore),
          maxScore: Number(item.maxScore),
          label: String(item.label || '').trim(),
          predicateCode: String(item.predicateCode || '').trim(),
        })
        .where(eq(gradeCategories.id, Number(item.id)));
    }
    const updated = await db.select().from(gradeCategories).orderBy(asc(gradeCategories.sortOrder));
    broadcastEvent('settings:updated', {});
    res.json(getUniqueSortedGradeCategories(updated));
  } catch (error) {
    console.error('Update grade categories error:', error);
    res.status(500).json({ error: 'Gagal menyimpan rentang predikat.' });
  }
});

academicRouter.post('/settings/competency-templates', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const categoryId = Number(b.categoryId);
    const subjectId = b.subjectId ? Number(b.subjectId) : null;
    const templateText = String(b.templateText || '').trim();
    if (!categoryId || !templateText) {
      return res.status(400).json({ error: 'Kategori predikat dan redaksi template wajib diisi.' });
    }

    if (b.id) {
      const updated = (
        await db
          .update(competencyTemplates)
          .set({ templateText, isActive: b.isActive !== false })
          .where(eq(competencyTemplates.id, Number(b.id)))
          .returning()
      )[0];
      broadcastEvent('settings:updated', {});
      return res.json(updated);
    }

    const created = (
      await db
        .insert(competencyTemplates)
        .values({
          subjectId,
          categoryId,
          templateText,
          isActive: true,
        })
        .returning()
    )[0];
    broadcastEvent('settings:updated', {});
    res.status(201).json(created);
  } catch (error) {
    console.error('Save competency template error:', error);
    res.status(500).json({ error: 'Gagal menyimpan template capaian kompetensi.' });
  }
});

academicRouter.delete('/settings/competency-templates/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID template tidak valid.' });
    const existing = (
      await db.select().from(competencyTemplates).where(eq(competencyTemplates.id, id)).limit(1)
    )[0];
    if (!existing) return res.status(404).json({ error: 'Template tidak ditemukan.' });
    if (existing.subjectId === null) {
      return res.status(400).json({ error: 'Template umum (global) tidak boleh dihapus.' });
    }
    await db.delete(competencyTemplates).where(eq(competencyTemplates.id, id));
    broadcastEvent('settings:updated', {});
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete competency template error:', error);
    res.status(500).json({ error: 'Gagal menghapus template khusus mata pelajaran.' });
  }
});

function computeBackupChecksum(payload: Record<string, unknown>): string {
  return computeBackupChecksumShared(payload);
}

// List restorable automatic & manual DB backup snapshots (Super Admin / Admin)
academicRouter.get('/backup/snapshots', requireAuth, requireRole(['super_admin']), async (_req, res) => {
  try {
    const snapshots = await listBackupSnapshots(25);
    res.json(snapshots);
  } catch (error) {
    console.error('List backup snapshots error:', error);
    res.status(500).json({ error: 'Gagal memuat daftar snapshot cadangan.' });
  }
});

// Download a stored backup snapshot as JSON file payload
academicRouter.get('/backup/snapshots/:id/download', requireAuth, requireRole(['super_admin']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID snapshot tidak valid.' });
    const snap = await getBackupSnapshotById(id);
    if (!snap || !snap.parsed) {
      return res.status(404).json({ error: 'Snapshot cadangan tidak ditemukan.' });
    }
    res.json(snap.parsed);
  } catch (error) {
    console.error('Download backup snapshot error:', error);
    res.status(500).json({ error: 'Gagal mengunduh snapshot cadangan.' });
  }
});

// Full Backup Export (Super Admin only — excludes password hashes & UIDs, includes SHA-256 checksum & history)
academicRouter.get('/backup/export', requireAuth, requireRole(['super_admin']), async (req: AuthRequest, res) => {
  try {
    const bundle = await buildFullBackupBundle();

    await appendBackupHistory(
      {
        type: 'manual_download',
        actorName: req.session!.fullName,
        schemaVersion: bundle.schemaVersion,
        checksumShort: bundle.checksumShort,
        counts: bundle.counts,
        note: 'Unduhan cadangan penuh JSON oleh Administrator',
      },
      req.session!.profileId
    );

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'EXPORT_BACKUP',
      entityType: 'system',
      summary: `Mengunduh cadangan penuh JSON (${bundle.counts.students} santri, ${bundle.counts.teachers} guru, ${bundle.counts.grades} nilai, ${bundle.counts.reportVersions} arsip rapor)`,
    });

    res.json(bundle.fullObject);
  } catch (error) {
    console.error('Export backup error:', error);
    res.status(500).json({ error: 'Gagal mengekspor cadangan data.' });
  }
});

const SUPPORTED_BACKUP_VERSIONS = SHARED_SUPPORTED_BACKUP_VERSIONS;

// Dry-run Backup Validation (Super Admin only — verifies format, version, checksum, and counts without modifying DB)
academicRouter.post('/backup/validate', requireAuth, requireRole(['super_admin']), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    if (b.app !== 'E-RAPOR PQPS') {
      return res.status(400).json({ valid: false, error: 'File bukan cadangan resmi E-RAPOR PQPS.' });
    }
    const schemaVersion = String(b.schemaVersion || '1.0');
    if (!SUPPORTED_BACKUP_VERSIONS.has(schemaVersion)) {
      return res.status(400).json({
        valid: false,
        error: `Versi skema cadangan (${schemaVersion}) tidak kompatibel dengan versi aplikasi saat ini.`,
      });
    }

    const counts = {
      academicYears: Array.isArray(b.academicYears) ? b.academicYears.length : 0,
      semesters: Array.isArray(b.semesters) ? b.semesters.length : 0,
      classes: Array.isArray(b.classes) ? b.classes.length : 0,
      subjects: Array.isArray(b.subjects) ? b.subjects.length : 0,
      students: Array.isArray(b.students) ? b.students.length : 0,
      teachers: Array.isArray(b.teachers) ? b.teachers.length : 0,
      grades: Array.isArray(b.grades) ? b.grades.length : 0,
      rankings: Array.isArray(b.rankings) ? b.rankings.length : 0,
      homeroomNotes: Array.isArray(b.homeroomNotes) ? b.homeroomNotes.length : 0,
      promotionDecisions: Array.isArray(b.promotionDecisions) ? b.promotionDecisions.length : 0,
      reportCards: Array.isArray(b.reportCards) ? b.reportCards.length : 0,
      reportVersions: Array.isArray(b.reportVersions) ? b.reportVersions.length : 0,
      userDirectory: Array.isArray(b.userDirectory) ? b.userDirectory.length : 0,
    };

    let checksumValid: boolean | null = null;
    if (typeof b.checksum === 'string' && b.checksum.length === 64) {
      const { schemaVersion: _sv, exportedAt: _ea, app: _app, checksum: _cs, ...rest } = b;
      checksumValid = computeBackupChecksum(rest) === b.checksum;
      if (!checksumValid) {
        return res.status(400).json({
          valid: false,
          checksumValid: false,
          error: 'Checksum SHA-256 tidak cocok — file cadangan mungkin rusak atau telah dimodifikasi.',
        });
      }
    }

    res.json({
      valid: true,
      schemaVersion,
      exportedAt: b.exportedAt || null,
      checksumValid,
      counts,
    });
  } catch (error) {
    console.error('Validate backup error:', error);
    res.status(500).json({ valid: false, error: 'Gagal memvalidasi file cadangan.' });
  }
});

// Transactional Backup Restore (Super Admin only — requires password re-auth + PULIHKAN_DATA + pre-restore safety log)
academicRouter.post('/backup/restore', requireAuth, requireRole(['super_admin']), async (req: AuthRequest, res) => {
  try {
    const confirmRestore = String(req.body?.confirmRestore || '').trim();
    const currentPassword = String(req.body?.currentPassword || '');
    const backup = req.body?.backup;

    if (confirmRestore !== 'PULIHKAN_DATA') {
      return res.status(400).json({
        error: 'Konfirmasi tidak valid. Ketik PULIHKAN_DATA untuk menjalankan pemulihan cadangan.',
      });
    }

    if (!currentPassword) {
      return res.status(403).json({
        error: 'Kata sandi Super Admin wajib dimasukkan kembali untuk menjalankan pemulihan data.',
      });
    }
    const actorProf = (
      await db.select().from(profiles).where(eq(profiles.id, req.session!.profileId)).limit(1)
    )[0];
    if (!actorProf?.passwordHash || !verifyPassword(currentPassword, actorProf.passwordHash)) {
      return res.status(403).json({
        error: 'Kata sandi Super Admin tidak sesuai. Pemulihan dibatalkan.',
      });
    }

    if (!backup || typeof backup !== 'object' || backup.app !== 'E-RAPOR PQPS') {
      return res.status(400).json({ error: 'Format file cadangan E-RAPOR PQPS tidak valid.' });
    }
    const schemaVersion = String(backup.schemaVersion || '1.0');
    if (!SUPPORTED_BACKUP_VERSIONS.has(schemaVersion)) {
      return res.status(400).json({
        error: `Versi skema cadangan (${schemaVersion}) tidak kompatibel.`,
      });
    }

    let backupChecksumShort = 'legacy';
    if (typeof backup.checksum === 'string' && backup.checksum.length === 64) {
      const { schemaVersion: _sv, exportedAt: _ea, app: _app, checksum: _cs, ...rest } = backup;
      if (computeBackupChecksum(rest) !== backup.checksum) {
        return res.status(400).json({
          error: 'Checksum SHA-256 tidak cocok. Pemulihan dibatalkan demi integritas data.',
        });
      }
      backupChecksumShort = backup.checksum.slice(0, 12);
    }

    // Record pre-restore safety snapshot metadata before mutating any rows (using SQL COUNT aggregates)
    const [preStu, preGrd, preRc, preTea] = await Promise.all([
      db.select({ cnt: sql<number>`count(*)::int` }).from(students),
      db.select({ cnt: sql<number>`count(*)::int` }).from(grades),
      db.select({ cnt: sql<number>`count(*)::int` }).from(reportCards),
      db.select({ cnt: sql<number>`count(*)::int` }).from(teachers),
    ]);
    await appendBackupHistory({
      type: 'pre_restore_snapshot',
      actorName: req.session!.fullName,
      schemaVersion: '1.2',
      checksumShort: backupChecksumShort,
      counts: {
        students: Number(preStu[0]?.cnt || 0),
        grades: Number(preGrd[0]?.cnt || 0),
        reportCards: Number(preRc[0]?.cnt || 0),
        teachers: Number(preTea[0]?.cnt || 0),
      },
      note: 'Catatan kondisi sebelum pemulihan data oleh Super Admin',
    }, req.session!.profileId);

    const restored = {
      settings: false,
      academicYears: 0,
      semesters: 0,
      subjects: 0,
      classes: 0,
      students: 0,
      grades: 0,
      rankings: 0,
      homeroomNotes: 0,
      promotionDecisions: 0,
    };

    await db.transaction(async (tx) => {
      if (Array.isArray(backup.academicYears)) {
        for (const yr of backup.academicYears) {
          if (!yr?.id || !yr?.name) continue;
          await tx
            .insert(academicYears)
            .values({
              id: Number(yr.id),
              name: String(yr.name),
              isActive: Boolean(yr.isActive),
              isDemo: Boolean(yr.isDemo),
            })
            .onConflictDoUpdate({
              target: academicYears.id,
              set: { name: String(yr.name), isActive: Boolean(yr.isActive) },
            });
          restored.academicYears++;
        }
      }

      if (Array.isArray(backup.semesters)) {
        for (const s of backup.semesters) {
          if (!s?.id || !s?.academicYearId) continue;
          await tx
            .insert(semesters)
            .values({
              id: Number(s.id),
              academicYearId: Number(s.academicYearId),
              number: Number(s.number || 1),
              name: String(s.name || 'Ganjil (Satu)'),
              isActive: Boolean(s.isActive),
              isGradingOpen: s.isGradingOpen !== false,
              reportDate: String(s.reportDate || ''),
              reportPlace: String(s.reportPlace || ''),
              isDemo: Boolean(s.isDemo),
            })
            .onConflictDoUpdate({
              target: semesters.id,
              set: {
                name: String(s.name || 'Ganjil (Satu)'),
                isActive: Boolean(s.isActive),
                isGradingOpen: s.isGradingOpen !== false,
                reportDate: String(s.reportDate || ''),
                reportPlace: String(s.reportPlace || ''),
              },
            });
          restored.semesters++;
        }
      }

      if (Array.isArray(backup.subjects)) {
        for (const sub of backup.subjects) {
          if (!sub?.id || !sub?.name) continue;
          await tx
            .insert(subjects)
            .values({
              id: Number(sub.id),
              code: String(sub.code || `MAPEL${sub.id}`),
              name: String(sub.name),
              displayOrder: Number(sub.displayOrder || 1),
              isActive: sub.isActive !== false,
              isDemo: Boolean(sub.isDemo),
            })
            .onConflictDoUpdate({
              target: subjects.id,
              set: {
                name: String(sub.name),
                displayOrder: Number(sub.displayOrder || 1),
                isActive: sub.isActive !== false,
              },
            });
          restored.subjects++;
        }
      }

      if (Array.isArray(backup.classes)) {
        for (const c of backup.classes) {
          if (!c?.id || !c?.academicYearId || !c?.name) continue;
          await tx
            .insert(classes)
            .values({
              id: Number(c.id),
              academicYearId: Number(c.academicYearId),
              name: String(c.name),
              genderGroup: normalizeClassGenderGroup(c.genderGroup),
              pesantrenLevel: String(c.pesantrenLevel || 'IV (Empat)'),
              levelOrder: Number(c.levelOrder || 1),
              isActive: c.isActive !== false,
              isDemo: Boolean(c.isDemo),
            })
            .onConflictDoUpdate({
              target: classes.id,
              set: {
                name: String(c.name),
                genderGroup: normalizeClassGenderGroup(c.genderGroup),
                pesantrenLevel: String(c.pesantrenLevel || 'IV (Empat)'),
                levelOrder: Number(c.levelOrder || 1),
                isActive: c.isActive !== false,
              },
            });
          restored.classes++;
        }
      }

      if (Array.isArray(backup.students)) {
        const stuMap = new Map<number, typeof students.$inferInsert>();
        for (const st of backup.students) {
          if (!st?.id || !st?.fullName) continue;
          const nisVal = String(st.nis || st.nism || st.nisn || '').trim() || null;
          stuMap.set(Number(st.id), {
            id: Number(st.id),
            fullName: String(st.fullName),
            nis: nisVal,
            nism: st.nism ? String(st.nism) : null,
            nisn: st.nisn ? String(st.nisn) : null,
            gender: st.gender === 'P' ? 'P' : 'L',
            birthPlace: String(st.birthPlace || ''),
            birthDate: String(st.birthDate || ''),
            currentClassId: st.currentClassId ? Number(st.currentClassId) : null,
            pesantrenClass: String(st.pesantrenClass || 'IV (Empat)'),
            parentName: String(st.parentName || ''),
            parentWhatsapp: String(st.parentWhatsapp || ''),
            address: String(st.address || ''),
            entryYear: st.entryYear ? Number(st.entryYear) || 2024 : 2024,
            status: String(st.status || 'active'),
            isDemo: Boolean(st.isDemo),
          });
        }
        const stuVals = Array.from(stuMap.values());
        for (let i = 0; i < stuVals.length; i += 100) {
          await tx
            .insert(students)
            .values(stuVals.slice(i, i + 100))
            .onConflictDoUpdate({
              target: students.id,
              set: {
                fullName: sql`excluded.full_name`,
                nis: sql`excluded.nis`,
                nism: sql`excluded.nism`,
                nisn: sql`excluded.nisn`,
                gender: sql`excluded.gender`,
                currentClassId: sql`excluded.current_class_id`,
                pesantrenClass: sql`excluded.pesantren_class`,
                parentName: sql`excluded.parent_name`,
                parentWhatsapp: sql`excluded.parent_whatsapp`,
                address: sql`excluded.address`,
                status: sql`excluded.status`,
              },
            });
        }
        restored.students = stuVals.length;
      }

      if (Array.isArray(backup.teachers)) {
        const teaMap = new Map<number, typeof teachers.$inferInsert>();
        for (const tea of backup.teachers) {
          if (!tea?.id || !tea?.fullName) continue;
          teaMap.set(Number(tea.id), {
            id: Number(tea.id),
            profileId: null,
            fullName: String(tea.fullName),
            title: String(tea.title || ''),
            teacherCode: tea.teacherCode ? String(tea.teacherCode) : null,
            gender: tea.gender === 'P' ? 'P' : 'L',
            phone: String(tea.phone || ''),
            email: String(tea.email || ''),
            isActive: tea.isActive !== false,
            allowPinSetup: Boolean(tea.allowPinSetup),
            isDemo: Boolean(tea.isDemo),
          });
        }
        const teaVals = Array.from(teaMap.values());
        for (let i = 0; i < teaVals.length; i += 100) {
          await tx
            .insert(teachers)
            .values(teaVals.slice(i, i + 100))
            .onConflictDoUpdate({
              target: teachers.id,
              set: {
                fullName: sql`excluded.full_name`,
                title: sql`excluded.title`,
                gender: sql`excluded.gender`,
                phone: sql`excluded.phone`,
                isActive: sql`excluded.is_active`,
              },
            });
        }
      }

      if (Array.isArray(backup.grades)) {
        const now = new Date();
        const gradeMap = new Map<string, typeof grades.$inferInsert>();
        for (const g of backup.grades) {
          if (!g?.studentId || !g?.subjectId || !g?.classId || !g?.semesterId) continue;
          const k = `${Number(g.studentId)}:${Number(g.subjectId)}:${Number(g.semesterId)}`;
          gradeMap.set(k, {
            studentId: Number(g.studentId),
            subjectId: Number(g.subjectId),
            classId: Number(g.classId),
            semesterId: Number(g.semesterId),
            score: g.score === null || g.score === undefined ? null : Number(g.score),
            isNotApplicable: Boolean(g.isNotApplicable),
            predicate: String(g.predicate || ''),
            competencyText: String(g.competencyText || ''),
            competencyMethod:
              g.competencyMethod === 'manual' || g.competencyMethod === 'auto_edited'
                ? g.competencyMethod
                : 'auto',
            advice: String(g.advice || ''),
            isLocked: Boolean(g.isLocked),
            version: Number(g.version || 1),
            isDemo: Boolean(g.isDemo),
            updatedAt: now,
          });
        }
        const gradeVals = Array.from(gradeMap.values());
        for (let i = 0; i < gradeVals.length; i += 100) {
          await tx
            .insert(grades)
            .values(gradeVals.slice(i, i + 100))
            .onConflictDoUpdate({
              target: [grades.studentId, grades.subjectId, grades.semesterId],
              set: {
                score: sql`excluded.score`,
                isNotApplicable: sql`excluded.is_not_applicable`,
                predicate: sql`excluded.predicate`,
                competencyText: sql`excluded.competency_text`,
                competencyMethod: sql`excluded.competency_method`,
                advice: sql`excluded.advice`,
                updatedAt: sql`excluded.updated_at`,
              },
            });
        }
        restored.grades = gradeVals.length;
      }

      if (Array.isArray(backup.homeroomNotes)) {
        const now = new Date();
        const noteMap = new Map<string, typeof homeroomNotes.$inferInsert>();
        for (const n of backup.homeroomNotes) {
          if (!n?.studentId || !n?.classId || !n?.semesterId) continue;
          noteMap.set(`${Number(n.studentId)}:${Number(n.semesterId)}`, {
            studentId: Number(n.studentId),
            classId: Number(n.classId),
            semesterId: Number(n.semesterId),
            noteText: String(n.noteText || ''),
            updatedAt: now,
          });
        }
        const noteVals = Array.from(noteMap.values());
        for (let i = 0; i < noteVals.length; i += 100) {
          await tx
            .insert(homeroomNotes)
            .values(noteVals.slice(i, i + 100))
            .onConflictDoUpdate({
              target: [homeroomNotes.studentId, homeroomNotes.semesterId],
              set: { noteText: sql`excluded.note_text`, updatedAt: sql`excluded.updated_at` },
            });
        }
        restored.homeroomNotes = noteVals.length;
      }

      if (Array.isArray(backup.promotionDecisions)) {
        const now = new Date();
        const promoMap = new Map<string, typeof promotionDecisions.$inferInsert>();
        for (const p of backup.promotionDecisions) {
          if (!p?.studentId || !p?.semesterId || !p?.fromClassId) continue;
          promoMap.set(`${Number(p.studentId)}:${Number(p.semesterId)}`, {
            studentId: Number(p.studentId),
            semesterId: Number(p.semesterId),
            fromClassId: Number(p.fromClassId),
            status: p.status || 'belum_diputuskan',
            targetClassName: String(p.targetClassName || ''),
            reportNote: String(p.reportNote || ''),
            internalReason: String(p.internalReason || ''),
            isApproved: Boolean(p.isApproved),
            updatedAt: now,
          });
        }
        const promoVals = Array.from(promoMap.values());
        for (let i = 0; i < promoVals.length; i += 100) {
          await tx
            .insert(promotionDecisions)
            .values(promoVals.slice(i, i + 100))
            .onConflictDoUpdate({
              target: [promotionDecisions.studentId, promotionDecisions.semesterId],
              set: {
                status: sql`excluded.status`,
                targetClassName: sql`excluded.target_class_name`,
                reportNote: sql`excluded.report_note`,
                updatedAt: sql`excluded.updated_at`,
              },
            });
        }
        restored.promotionDecisions = promoVals.length;
      }
    });

    if (backup.settings && typeof backup.settings === 'object') {
      await saveAppSettings(backup.settings, req.session!.profileId, req.session!.fullName);
      restored.settings = true;
    }

    await appendBackupHistory({
      type: 'restore_completed',
      actorName: req.session!.fullName,
      schemaVersion,
      checksumShort: backupChecksumShort,
      counts: {
        students: restored.students,
        grades: restored.grades,
        reportCards: Array.isArray(backup.reportCards) ? backup.reportCards.length : 0,
        teachers: Array.isArray(backup.teachers) ? backup.teachers.length : 0,
      },
      note: `Pemulihan selesai (${restored.students} santri, ${restored.grades} nilai)`,
    }, req.session!.profileId);

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'RESTORE_BACKUP',
      entityType: 'system',
      summary: `Memulihkan cadangan JSON (${restored.students} santri, ${restored.grades} nilai, ${restored.homeroomNotes} catatan)`,
    });
    await broadcastEvent('data:changed', { entity: 'backup_restore' });

    res.json({ ok: true, restored });
  } catch (error) {
    console.error('Restore backup error:', error);
    res.status(500).json({
      error: 'Gagal memulihkan cadangan (transaksi dibatalkan otomatis sehingga data lama tetap aman).',
    });
  }
});

// Restore directly from a stored DB snapshot ID (reuses same password + PULIHKAN_DATA + checksum + transaction safety)
academicRouter.post('/backup/snapshots/:id/restore', requireAuth, requireRole(['super_admin']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID snapshot tidak valid.' });
    const confirmRestore = String(req.body?.confirmRestore || '').trim();
    const currentPassword = String(req.body?.currentPassword || '');
    if (confirmRestore !== 'PULIHKAN_DATA') {
      return res.status(400).json({
        error: 'Konfirmasi tidak valid. Ketik PULIHKAN_DATA untuk memulihkan snapshot.',
      });
    }
    const actorProf = (
      await db.select().from(profiles).where(eq(profiles.id, req.session!.profileId)).limit(1)
    )[0];
    if (!actorProf?.passwordHash || !verifyPassword(currentPassword, actorProf.passwordHash)) {
      return res.status(403).json({ error: 'Kata sandi Admin tidak sesuai.' });
    }

    const snap = await getBackupSnapshotById(id);
    if (!snap || !snap.parsed) {
      return res.status(404).json({ error: 'Snapshot cadangan tidak ditemukan.' });
    }
    const backup = snap.parsed as Record<string, unknown>;
    const { schemaVersion: _sv, exportedAt: _ea, app: _app, checksum: _cs, ...rest } = backup;
    if (computeBackupChecksum(rest) !== snap.checksum) {
      return res.status(400).json({ error: 'Checksum snapshot tidak valid. Pemulihan dibatalkan.' });
    }

    let studentsRestored = 0;
    let teachersRestored = 0;
    let gradesRestored = 0;
    await db.transaction(async (tx) => {
      if (Array.isArray(backup.classes)) {
        for (const c of backup.classes as Array<Record<string, unknown>>) {
          if (!c?.id || !c?.academicYearId || !c?.name) continue;
          await tx
            .insert(classes)
            .values({
              id: Number(c.id),
              academicYearId: Number(c.academicYearId),
              name: String(c.name),
              genderGroup: normalizeClassGenderGroup(c.genderGroup),
              pesantrenLevel: String(c.pesantrenLevel || 'IV (Empat)'),
              levelOrder: Number(c.levelOrder || 1),
              isActive: c.isActive !== false,
              isDemo: Boolean(c.isDemo),
            })
            .onConflictDoUpdate({
              target: classes.id,
              set: { name: String(c.name), isActive: c.isActive !== false },
            });
        }
      }
      if (Array.isArray(backup.students)) {
        const stuMap = new Map<number, typeof students.$inferInsert>();
        for (const st of backup.students as Array<Record<string, unknown>>) {
          if (!st?.id || !st?.fullName) continue;
          const nisVal = String(st.nis || st.nism || st.nisn || '').trim() || null;
          stuMap.set(Number(st.id), {
            id: Number(st.id),
            fullName: String(st.fullName),
            nis: nisVal,
            nism: st.nism ? String(st.nism) : null,
            nisn: st.nisn ? String(st.nisn) : null,
            gender: st.gender === 'P' ? 'P' : 'L',
            birthPlace: String(st.birthPlace || ''),
            birthDate: String(st.birthDate || ''),
            currentClassId: st.currentClassId ? Number(st.currentClassId) : null,
            pesantrenClass: String(st.pesantrenClass || 'IV (Empat)'),
            parentName: String(st.parentName || ''),
            parentWhatsapp: String(st.parentWhatsapp || ''),
            address: String(st.address || ''),
            entryYear: st.entryYear ? Number(st.entryYear) || 2024 : 2024,
            status: String(st.status || 'active'),
            isDemo: Boolean(st.isDemo),
          });
        }
        const stuVals = Array.from(stuMap.values());
        for (let i = 0; i < stuVals.length; i += 100) {
          await tx
            .insert(students)
            .values(stuVals.slice(i, i + 100))
            .onConflictDoUpdate({
              target: students.id,
              set: {
                fullName: sql`excluded.full_name`,
                nis: sql`excluded.nis`,
                status: sql`excluded.status`,
                currentClassId: sql`excluded.current_class_id`,
              },
            });
        }
        studentsRestored = stuVals.length;
      }
      if (Array.isArray(backup.teachers)) {
        const teaMap = new Map<number, typeof teachers.$inferInsert>();
        for (const tea of backup.teachers as Array<Record<string, unknown>>) {
          if (!tea?.id || !tea?.fullName) continue;
          teaMap.set(Number(tea.id), {
            id: Number(tea.id),
            profileId: null,
            fullName: String(tea.fullName),
            title: String(tea.title || ''),
            teacherCode: tea.teacherCode ? String(tea.teacherCode) : null,
            gender: tea.gender === 'P' ? 'P' : 'L',
            phone: String(tea.phone || ''),
            email: String(tea.email || ''),
            isActive: tea.isActive !== false,
            allowPinSetup: Boolean(tea.allowPinSetup),
            isDemo: Boolean(tea.isDemo),
          });
        }
        const teaVals = Array.from(teaMap.values());
        for (let i = 0; i < teaVals.length; i += 100) {
          await tx
            .insert(teachers)
            .values(teaVals.slice(i, i + 100))
            .onConflictDoUpdate({
              target: teachers.id,
              set: {
                fullName: sql`excluded.full_name`,
                isActive: sql`excluded.is_active`,
              },
            });
        }
        teachersRestored = teaVals.length;
      }
      if (Array.isArray(backup.grades)) {
        const now = new Date();
        const gradeMap = new Map<string, typeof grades.$inferInsert>();
        for (const g of backup.grades as Array<Record<string, unknown>>) {
          if (!g?.studentId || !g?.subjectId || !g?.classId || !g?.semesterId) continue;
          gradeMap.set(`${Number(g.studentId)}:${Number(g.subjectId)}:${Number(g.semesterId)}`, {
            studentId: Number(g.studentId),
            subjectId: Number(g.subjectId),
            classId: Number(g.classId),
            semesterId: Number(g.semesterId),
            score: g.score === null || g.score === undefined ? null : Number(g.score),
            isNotApplicable: Boolean(g.isNotApplicable),
            predicate: String(g.predicate || ''),
            competencyText: String(g.competencyText || ''),
            competencyMethod:
              g.competencyMethod === 'manual' || g.competencyMethod === 'auto_edited'
                ? g.competencyMethod
                : 'auto',
            advice: String(g.advice || ''),
            isLocked: Boolean(g.isLocked),
            version: Number(g.version || 1),
            isDemo: Boolean(g.isDemo),
            updatedAt: now,
          });
        }
        const gradeVals = Array.from(gradeMap.values());
        for (let i = 0; i < gradeVals.length; i += 100) {
          await tx
            .insert(grades)
            .values(gradeVals.slice(i, i + 100))
            .onConflictDoUpdate({
              target: [grades.studentId, grades.subjectId, grades.semesterId],
              set: {
                score: sql`excluded.score`,
                isNotApplicable: sql`excluded.is_not_applicable`,
                competencyText: sql`excluded.competency_text`,
                updatedAt: sql`excluded.updated_at`,
              },
            });
        }
        gradesRestored = gradeVals.length;
      }
    });

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'RESTORE_BACKUP_SNAPSHOT',
      entityType: 'system',
      entityId: id,
      summary: `Memulihkan Snapshot #${id} (${studentsRestored} santri, ${teachersRestored} guru, ${gradesRestored} nilai)`,
    });
    await broadcastEvent('data:changed', { entity: 'backup_restore' });
    res.json({
      ok: true,
      restored: { students: studentsRestored, teachers: teachersRestored, grades: gradesRestored },
      message: `Snapshot #${id} berhasil dipulihkan (${studentsRestored} santri, ${teachersRestored} guru, ${gradesRestored} nilai).`,
    });
  } catch (error) {
    console.error('Restore snapshot error:', error);
    res.status(500).json({ error: 'Gagal memulihkan snapshot cadangan.' });
  }
});
