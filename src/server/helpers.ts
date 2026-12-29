import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicYears,
  classes,
  classSubjects,
  competencyTemplates,
  gradeCategories,
  grades,
  homeroomAssignments,
  homeroomNotes,
  promotionDecisions,
  rankings,
  reportCards,
  reportVersions,
  semesters,
  studentEnrollments,
  students,
  subjects,
  teachers,
} from '../db/schema.ts';
import {
  calculateValidAverage,
  computeCompetitionRankings,
  generateRankProgressText,
  getDisplayOfficialRank,
  getRankingTopLimit,
  getReportLegendCategories,
  getStudentNis,
  normalizeClassGenderGroup,
} from '../shared/academic.ts';
import { getAppSettings } from './auth.ts';
import { getReferenceCache, setReferenceCache } from './cache.ts';
import type {
  CompetencyTemplateDTO,
  FullReportCardDTO,
  GradeCategoryDTO,
  PromotionStatus,
  RankingMethod,
  ReportStatus,
} from '../shared/types.ts';

export async function getGradeCategoriesCached(): Promise<GradeCategoryDTO[]> {
  const cached = getReferenceCache<GradeCategoryDTO[]>('grade_categories');
  if (cached) return cached;
  const rows = await db.select().from(gradeCategories).orderBy(asc(gradeCategories.sortOrder));
  setReferenceCache('grade_categories', rows, 120_000);
  return rows;
}

export async function getCompetencyTemplatesCached(): Promise<CompetencyTemplateDTO[]> {
  const cached = getReferenceCache<CompetencyTemplateDTO[]>('competency_templates');
  if (cached) return cached;
  const rows = await db.select().from(competencyTemplates);
  setReferenceCache('competency_templates', rows, 120_000);
  return rows;
}

export async function getClassSubjectsOrdered(classId: number) {
  const csRows = await db
    .select({
      subjectId: subjects.id,
      code: subjects.code,
      name: subjects.name,
      displayOrder: classSubjects.displayOrder,
      isRequired: classSubjects.isRequired,
    })
    .from(classSubjects)
    .innerJoin(subjects, eq(classSubjects.subjectId, subjects.id))
    .where(and(eq(classSubjects.classId, classId), eq(subjects.isActive, true)))
    .orderBy(asc(classSubjects.displayOrder), asc(subjects.displayOrder));

  if (csRows.length > 0) return csRows;

  // Fallback to all active subjects if class_subjects not mapped yet
  const fallback = await db
    .select({
      subjectId: subjects.id,
      code: subjects.code,
      name: subjects.name,
      displayOrder: subjects.displayOrder,
    })
    .from(subjects)
    .where(eq(subjects.isActive, true))
    .orderBy(asc(subjects.displayOrder));

  return fallback.map((s) => ({ ...s, isRequired: true }));
}

export async function getClassStudentsForYear(classId: number, academicYearId: number) {
  const enrolled = await db
    .select({
      student: students,
      enrollmentId: studentEnrollments.id,
      pesantrenClass: studentEnrollments.pesantrenClass,
      generalClass: studentEnrollments.generalClass,
    })
    .from(studentEnrollments)
    .innerJoin(students, eq(studentEnrollments.studentId, students.id))
    .where(
      and(
        eq(studentEnrollments.classId, classId),
        eq(studentEnrollments.academicYearId, academicYearId)
      )
    )
    .orderBy(asc(students.fullName));

  if (enrolled.length > 0) return enrolled;

  // Fallback for current_class_id if enrollment row missing
  const direct = await db
    .select()
    .from(students)
    .where(and(eq(students.currentClassId, classId), eq(students.status, 'active')))
    .orderBy(asc(students.fullName));

  return direct.map((s) => ({
    student: s,
    enrollmentId: null as number | null,
    pesantrenClass: s.pesantrenClass || 'IV (Empat)',
    generalClass: s.generalClass || '',
  }));
}

export async function getClassStudentsLiteForYear(classId: number, academicYearId: number) {
  const enrolled = await db
    .select({
      student: {
        id: students.id,
        fullName: students.fullName,
        nis: students.nis,
        nism: students.nism,
        nisn: students.nisn,
        gender: students.gender,
        pesantrenClass: students.pesantrenClass,
        generalClass: students.generalClass,
        status: students.status,
      },
      enrollmentId: studentEnrollments.id,
      pesantrenClass: studentEnrollments.pesantrenClass,
      generalClass: studentEnrollments.generalClass,
    })
    .from(studentEnrollments)
    .innerJoin(students, eq(studentEnrollments.studentId, students.id))
    .where(
      and(
        eq(studentEnrollments.classId, classId),
        eq(studentEnrollments.academicYearId, academicYearId)
      )
    )
    .orderBy(asc(students.fullName));

  if (enrolled.length > 0) return enrolled;

  const direct = await db
    .select({
      id: students.id,
      fullName: students.fullName,
      nis: students.nis,
      nism: students.nism,
      nisn: students.nisn,
      gender: students.gender,
      pesantrenClass: students.pesantrenClass,
      generalClass: students.generalClass,
      status: students.status,
    })
    .from(students)
    .where(and(eq(students.currentClassId, classId), eq(students.status, 'active')))
    .orderBy(asc(students.fullName));

  return direct.map((s) => ({
    student: s,
    enrollmentId: null as number | null,
    pesantrenClass: s.pesantrenClass || 'IV (Empat)',
    generalClass: s.generalClass || '',
  }));
}

export async function recalculateClassAutoRankings(
  classId: number,
  semesterId: number,
  actorProfileId?: number | null,
  markReverifyIfLocked = false,
  options?: { preserveFinalized?: boolean }
) {
  const [semRow, classSubjs, appSettings] = await Promise.all([
    db
      .select({
        id: semesters.id,
        academicYearId: semesters.academicYearId,
        number: semesters.number,
      })
      .from(semesters)
      .where(eq(semesters.id, semesterId))
      .limit(1)
      .then((r) => r[0]),
    getClassSubjectsOrdered(classId),
    getAppSettings(),
  ]);
  if (!semRow) return;

  const requiredSubjectIds = classSubjs.filter((s) => s.isRequired).map((s) => s.subjectId);
  const classStudents = await getClassStudentsLiteForYear(classId, semRow.academicYearId);
  const studentIds = classStudents.map((s) => s.student.id);
  if (studentIds.length === 0) return;

  const [allGrades, prevSemRow, existingRankings, existingRCs] = await Promise.all([
    // Narrow select: omit huge competencyText & advice columns
    db
      .select({
        studentId: grades.studentId,
        subjectId: grades.subjectId,
        score: grades.score,
        isNotApplicable: grades.isNotApplicable,
      })
      .from(grades)
      .where(and(eq(grades.semesterId, semesterId), inArray(grades.studentId, studentIds))),
    semRow.number === 2
      ? db
          .select({ id: semesters.id })
          .from(semesters)
          .where(and(eq(semesters.academicYearId, semRow.academicYearId), eq(semesters.number, 1)))
          .limit(1)
          .then((r) => r[0] ?? null)
      : Promise.resolve(null),
    db
      .select()
      .from(rankings)
      .where(and(eq(rankings.classId, classId), eq(rankings.semesterId, semesterId))),
    db
      .select()
      .from(reportCards)
      .where(and(eq(reportCards.semesterId, semesterId), inArray(reportCards.studentId, studentIds))),
  ]);

  const gradesByStudent = new Map<number, typeof allGrades>();
  for (const g of allGrades) {
    const arr = gradesByStudent.get(g.studentId) || [];
    arr.push(g);
    gradesByStudent.set(g.studentId, arr);
  }

  // Previous semester (Semester 1 of same year) for Semester 2 progression
  const prevRankByStudent = new Map<number, { rank: number | null; total: number }>();
  if (prevSemRow) {
    const prevRanks = await db
      .select({
        studentId: rankings.studentId,
        officialRank: rankings.officialRank,
        autoRank: rankings.autoRank,
        totalParticipants: rankings.totalParticipants,
      })
      .from(rankings)
      .where(and(eq(rankings.semesterId, prevSemRow.id), inArray(rankings.studentId, studentIds)));
    for (const pr of prevRanks) {
      prevRankByStudent.set(pr.studentId, {
        rank: pr.officialRank ?? pr.autoRank,
        total: pr.totalParticipants,
      });
    }
  }

  const candidates = classStudents.map(({ student }) => {
    const stGrades = gradesByStudent.get(student.id) || [];
    const bySubj = new Map(stGrades.map((g) => [g.subjectId, g]));
    const evalGrades = classSubjs.map((cs) => {
      const g = bySubj.get(cs.subjectId);
      return {
        subjectId: cs.subjectId,
        score: g?.score ?? null,
        isNotApplicable: g?.isNotApplicable ?? false,
      };
    });
    const { rawAverage } = calculateValidAverage(evalGrades, {
      method: appSettings.averageMethod,
      subjectWeights: appSettings.subjectWeights,
    });
    const completedRequired = requiredSubjectIds.filter((sid) => {
      const g = bySubj.get(sid);
      return g && (g.isNotApplicable || g.score !== null);
    }).length;
    const isComplete =
      requiredSubjectIds.length > 0 && completedRequired >= requiredSubjectIds.length;
    const completedTotal = classSubjs.filter((cs) => {
      const g = bySubj.get(cs.subjectId);
      return g && (g.isNotApplicable || g.score !== null);
    }).length;

    return {
      studentId: student.id,
      rawAverage,
      isComplete,
      completedTotal,
      totalSubjects: classSubjs.length,
    };
  });

  const rankLimit = getRankingTopLimit(appSettings);
  const computedMap = computeCompetitionRankings(candidates, rankLimit);
  const existingRankMap = new Map(existingRankings.map((r) => [r.studentId, r]));
  const existingRCMap = new Map(existingRCs.map((rc) => [rc.studentId, rc]));

  const now = new Date();
  const rankRowsToUpsert: Array<typeof rankings.$inferInsert> = [];
  const rcRowsToUpsert: Array<typeof reportCards.$inferInsert> = [];

  for (const cand of candidates) {
    const comp = computedMap.get(cand.studentId)!;
    const existing = existingRankMap.get(cand.studentId);
    const rc = existingRCMap.get(cand.studentId);
    const isAlreadyFinalized = rc?.status === 'sudah_difinalisasi' && rc.isLocked;

    // Saat sinkronisasi kebijakan ranking dari Pengaturan Admin, jangan ubah arsip/ranking final
    if (options?.preserveFinalized && (existing?.isFinalized || isAlreadyFinalized)) {
      continue;
    }

    const prev = prevRankByStudent.get(cand.studentId) ?? null;

    // Pertahankan ranking manual selama masih sesuai batas kebijakan peringkat aktif
    const hasManualMethod = Boolean(
      existing && (existing.method === 'manual' || existing.method === 'auto_edited')
    );
    const manualRankWithinLimit =
      hasManualMethod &&
      existing &&
      rankLimit !== 0 &&
      typeof existing.officialRank === 'number' &&
      existing.officialRank >= 1 &&
      (rankLimit === null || existing.officialRank <= rankLimit);

    const keepManual = Boolean(hasManualMethod && manualRankWithinLimit);
    const officialRank =
      rankLimit === 0
        ? null
        : keepManual
        ? existing!.officialRank
        : comp.autoRank;

    const progress = generateRankProgressText(
      officialRank,
      prev?.rank ?? null,
      comp.totalParticipants,
      prev?.total ?? null
    );

    // Jika santri tidak memiliki ranking (di luar batas top-N / ranking nonaktif),
    // hilangkan seluruh teks perkembangan/penurunan peringkat.
    const finalProgressText =
      officialRank === null
        ? ''
        : keepManual && existing?.progressText
        ? existing.progressText
        : progress.text;
    const finalRankDelta = officialRank === null ? null : progress.delta;

    rankRowsToUpsert.push({
      studentId: cand.studentId,
      classId,
      semesterId,
      averageScore: cand.rawAverage,
      autoRank: comp.autoRank,
      manualRank: keepManual ? existing!.manualRank : null,
      officialRank,
      method: keepManual ? existing!.method : 'auto',
      totalParticipants: comp.totalParticipants,
      prevSemesterRank: prev?.rank ?? null,
      prevTotalParticipants: prev?.total ?? null,
      rankDelta: finalRankDelta,
      progressText: finalProgressText,
      manualReason: keepManual ? existing?.manualReason ?? '' : '',
      isSharedRank: keepManual ? existing?.isSharedRank ?? false : false,
      updatedById: actorProfileId ?? existing?.updatedById ?? null,
      isFinalized: existing?.isFinalized ?? false,
      needsReverification:
        markReverifyIfLocked && (existing?.isFinalized || keepManual)
          ? true
          : existing?.needsReverification ?? false,
      updatedAt: now,
    });

    // Update report_cards summary status
    const nextStatus: ReportStatus = isAlreadyFinalized
      ? 'sudah_difinalisasi'
      : cand.completedTotal === 0
      ? 'belum_diisi'
      : cand.completedTotal < cand.totalSubjects
      ? 'dalam_pengisian'
      : 'siap_diverifikasi';

    rcRowsToUpsert.push({
      studentId: cand.studentId,
      classId,
      semesterId,
      status: nextStatus,
      averageScore: cand.rawAverage,
      completedSubjects: cand.completedTotal,
      totalSubjects: cand.totalSubjects,
      isLocked: rc?.isLocked ?? false,
      needsReverification:
        markReverifyIfLocked && rc?.finalizedAt ? true : rc?.needsReverification ?? false,
      updatedAt: now,
    });
  }

  // Batched SQL upserts (2 queries total instead of 2*N round-trips!)
  if (rankRowsToUpsert.length > 0) {
    await db
      .insert(rankings)
      .values(rankRowsToUpsert)
      .onConflictDoUpdate({
        target: [rankings.studentId, rankings.classId, rankings.semesterId],
        set: {
          averageScore: sql`excluded.average_score`,
          autoRank: sql`excluded.auto_rank`,
          manualRank: sql`excluded.manual_rank`,
          officialRank: sql`excluded.official_rank`,
          method: sql`excluded.method`,
          totalParticipants: sql`excluded.total_participants`,
          prevSemesterRank: sql`excluded.prev_semester_rank`,
          prevTotalParticipants: sql`excluded.prev_total_participants`,
          rankDelta: sql`excluded.rank_delta`,
          progressText: sql`excluded.progress_text`,
          manualReason: sql`excluded.manual_reason`,
          isSharedRank: sql`excluded.is_shared_rank`,
          needsReverification: sql`excluded.needs_reverification`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  if (rcRowsToUpsert.length > 0) {
    await db
      .insert(reportCards)
      .values(rcRowsToUpsert)
      .onConflictDoUpdate({
        target: [reportCards.studentId, reportCards.semesterId],
        set: {
          classId: sql`excluded.class_id`,
          status: sql`excluded.status`,
          averageScore: sql`excluded.average_score`,
          completedSubjects: sql`excluded.completed_subjects`,
          totalSubjects: sql`excluded.total_subjects`,
          needsReverification: sql`excluded.needs_reverification`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }
}

export async function buildFullReportCard(
  studentId: number,
  semesterId: number
): Promise<FullReportCardDTO | null> {
  // Immutable finalized report guard: if this report card is locked & has a saved snapshot,
  // ALWAYS return the frozen snapshot so future settings/template changes NEVER alter old finalized reports.
  const lockedRc = (
    await db
      .select()
      .from(reportCards)
      .where(and(eq(reportCards.studentId, studentId), eq(reportCards.semesterId, semesterId)))
      .limit(1)
  )[0];
  if (lockedRc?.isLocked) {
    const latestVer = (
      await db
        .select()
        .from(reportVersions)
        .where(eq(reportVersions.reportCardId, lockedRc.id))
        .orderBy(desc(reportVersions.versionNumber))
        .limit(1)
    )[0];
    if (latestVer?.snapshotJson) {
      try {
        const frozen = JSON.parse(latestVer.snapshotJson) as FullReportCardDTO;
        return {
          ...frozen,
          gradeCategories: getReportLegendCategories(frozen.gradeCategories || []),
          reportStatus: (lockedRc.status as ReportStatus) || 'sudah_difinalisasi',
          isLocked: true,
          finalizedAt: lockedRc.finalizedAt ? lockedRc.finalizedAt.toISOString() : frozen.finalizedAt,
        };
      } catch {
        // Fallback to live rebuild only if snapshot JSON is corrupted
      }
    }
  }

  const [studentRow, semRow, appSettings, cats, stGrades, noteRow] = await Promise.all([
    db.select().from(students).where(eq(students.id, studentId)).limit(1).then((r) => r[0]),
    db.select().from(semesters).where(eq(semesters.id, semesterId)).limit(1).then((r) => r[0]),
    getAppSettings(),
    getGradeCategoriesCached(),
    db.select().from(grades).where(and(eq(grades.studentId, studentId), eq(grades.semesterId, semesterId))),
    db
      .select()
      .from(homeroomNotes)
      .where(and(eq(homeroomNotes.studentId, studentId), eq(homeroomNotes.semesterId, semesterId)))
      .limit(1)
      .then((r) => r[0] ?? null),
  ]);
  if (!studentRow || !semRow) return null;

  const [yearRow, enrollment, promoRow] = await Promise.all([
    db
      .select()
      .from(academicYears)
      .where(eq(academicYears.id, semRow.academicYearId))
      .limit(1)
      .then((r) => r[0]),
    db
      .select()
      .from(studentEnrollments)
      .where(
        and(
          eq(studentEnrollments.studentId, studentId),
          eq(studentEnrollments.academicYearId, semRow.academicYearId)
        )
      )
      .limit(1)
      .then((r) => r[0] ?? null),
    semRow.number === 2
      ? db
          .select()
          .from(promotionDecisions)
          .where(
            and(
              eq(promotionDecisions.studentId, studentId),
              eq(promotionDecisions.semesterId, semesterId)
            )
          )
          .limit(1)
          .then((r) => r[0] ?? null)
      : Promise.resolve(null),
  ]);
  if (!yearRow) return null;

  const classId = enrollment?.classId ?? studentRow.currentClassId;
  const [classRow, hrRow, classSubjs, rankRow] = await Promise.all([
    classId
      ? db.select().from(classes).where(eq(classes.id, classId)).limit(1).then((r) => r[0] ?? null)
      : Promise.resolve(null),
    classId
      ? db
          .select({
            fullName: teachers.fullName,
            title: teachers.title,
          })
          .from(homeroomAssignments)
          .innerJoin(teachers, eq(homeroomAssignments.teacherId, teachers.id))
          .where(
            and(
              eq(homeroomAssignments.classId, classId),
              eq(homeroomAssignments.academicYearId, yearRow.id)
            )
          )
          .limit(1)
          .then((r) => r[0] ?? null)
      : Promise.resolve(null),
    classId
      ? getClassSubjectsOrdered(classId)
      : db
          .select()
          .from(subjects)
          .where(eq(subjects.isActive, true))
          .orderBy(asc(subjects.displayOrder))
          .then((rows) =>
            rows.map((s) => ({
              subjectId: s.id,
              code: s.code,
              name: s.name,
              displayOrder: s.displayOrder,
              isRequired: true,
            }))
          ),
    classId
      ? db
          .select()
          .from(rankings)
          .where(
            and(
              eq(rankings.studentId, studentId),
              eq(rankings.classId, classId),
              eq(rankings.semesterId, semesterId)
            )
          )
          .limit(1)
          .then((r) => r[0] ?? null)
      : Promise.resolve(null),
  ]);

  const homeroomTeacherName = hrRow
    ? `${hrRow.fullName}${hrRow.title ? ', ' + hrRow.title : ''}`
    : 'Wali Kelas';

  const gradeBySubj = new Map(stGrades.map((g) => [g.subjectId, g]));

  const subjectRows = classSubjs.map((cs, index) => {
    const g = gradeBySubj.get(cs.subjectId);
    return {
      no: index + 1,
      subjectId: cs.subjectId,
      subjectName: cs.name,
      score: g?.isNotApplicable ? null : g?.score ?? null,
      isNotApplicable: g?.isNotApplicable ?? false,
      predicate: g?.predicate ?? '',
      competencyText: g?.isNotApplicable ? '' : g?.competencyText ?? '',
      advice: g?.isNotApplicable ? '' : g?.advice ?? '',
    };
  });

  const { rawAverage } = calculateValidAverage(subjectRows, {
    method: appSettings.averageMethod,
    subjectWeights: appSettings.subjectWeights,
  });

  const rcRow = lockedRc;

  return {
    student: {
      id: studentRow.id,
      fullName: studentRow.fullName,
      nis: getStudentNis(studentRow) || null,
      nism: studentRow.nism,
      nisn: studentRow.nisn,
      gender: (studentRow.gender as 'L' | 'P') || 'L',
      birthPlace: studentRow.birthPlace || '',
      birthDate: studentRow.birthDate || '',
      currentClassId: classRow?.id ?? studentRow.currentClassId,
      currentClassName: classRow?.name ?? null,
      pesantrenClass: enrollment?.pesantrenClass || studentRow.pesantrenClass || classRow?.pesantrenLevel || 'IV (Empat)',
      generalClass: enrollment?.generalClass || studentRow.generalClass || '',
      parentName: studentRow.parentName || '',
      parentWhatsapp: studentRow.parentWhatsapp || '',
      address: studentRow.address || '',
      photoUrl: studentRow.photoUrl || '',
      status: (studentRow.status as 'active' | 'inactive' | 'alumni') || 'active',
      entryYear: studentRow.entryYear ?? 2024,
      isDemo: studentRow.isDemo,
    },
    classInfo: {
      id: classRow?.id ?? 0,
      name: classRow?.name ?? '-',
      genderGroup: normalizeClassGenderGroup(classRow?.genderGroup),
      pesantrenLevel: enrollment?.pesantrenClass || classRow?.pesantrenLevel || 'IV (Empat)',
      homeroomTeacherName,
    },
    semester: {
      id: semRow.id,
      academicYearId: semRow.academicYearId,
      academicYearName: yearRow.name,
      number: semRow.number,
      name: semRow.name,
      isActive: semRow.isActive,
      isGradingOpen: semRow.isGradingOpen,
      reportDate: semRow.reportDate || '29 Desember 2025',
      reportPlace: semRow.reportPlace || appSettings.institutionName,
      isDemo: semRow.isDemo,
    },
    academicYear: {
      id: yearRow.id,
      name: yearRow.name,
      isActive: yearRow.isActive,
      startDate: yearRow.startDate,
      endDate: yearRow.endDate,
      isDemo: yearRow.isDemo,
    },
    subjects: subjectRows,
    averageScore: rawAverage,
    ranking: rankRow
      ? (() => {
          const displayOfficialRank = getDisplayOfficialRank(rankRow.officialRank, appSettings);
          const displayAutoRank = getDisplayOfficialRank(rankRow.autoRank, appSettings);
          return {
            officialRank: displayOfficialRank,
            autoRank: displayAutoRank,
            totalParticipants: rankRow.totalParticipants,
            prevSemesterRank: rankRow.prevSemesterRank,
            prevTotalParticipants: rankRow.prevTotalParticipants,
            rankDelta: displayOfficialRank !== null ? rankRow.rankDelta : null,
            progressText: displayOfficialRank !== null ? rankRow.progressText || '' : '',
            method: (rankRow.method as RankingMethod) || 'auto',
          };
        })()
      : null,
    homeroomNote: noteRow?.noteText || '',
    promotion:
      semRow.number === 2 && promoRow
        ? {
            status: (promoRow.status as PromotionStatus) || 'belum_diputuskan',
            targetClassName: promoRow.targetClassName || '',
            reportNote: promoRow.reportNote || '',
            isApproved: promoRow.isApproved,
          }
        : null,
    reportStatus: (rcRow?.status as ReportStatus) || 'belum_diisi',
    isLocked: rcRow?.isLocked ?? false,
    finalizedAt: rcRow?.finalizedAt ? rcRow.finalizedAt.toISOString() : null,
    gradeCategories: getReportLegendCategories(cats),
    settings: appSettings,
  };
}

/**
 * Zero-N+1 batched builder for whole-class PDF downloads (scales cleanly to 500+ students).
 */
export async function buildBulkFullReportCards(
  studentIds: number[],
  semesterId: number
): Promise<FullReportCardDTO[]> {
  if (studentIds.length === 0) return [];

  const semRow = (await db.select().from(semesters).where(eq(semesters.id, semesterId)).limit(1))[0];
  if (!semRow) return [];

  const [
    yearRows,
    stuRows,
    enrRows,
    subjRows,
    gradeRows,
    rankRows,
    noteRows,
    promoRows,
    rcRows,
    cats,
    appSettings,
  ] = await Promise.all([
    db.select().from(academicYears).where(eq(academicYears.id, semRow.academicYearId)).limit(1),
    db.select().from(students).where(inArray(students.id, studentIds)),
    db
      .select()
      .from(studentEnrollments)
      .where(
        and(
          inArray(studentEnrollments.studentId, studentIds),
          eq(studentEnrollments.academicYearId, semRow.academicYearId)
        )
      ),
    db.select().from(subjects).where(eq(subjects.isActive, true)).orderBy(asc(subjects.displayOrder)),
    db
      .select()
      .from(grades)
      .where(and(eq(grades.semesterId, semesterId), inArray(grades.studentId, studentIds))),
    db
      .select()
      .from(rankings)
      .where(and(eq(rankings.semesterId, semesterId), inArray(rankings.studentId, studentIds))),
    db
      .select()
      .from(homeroomNotes)
      .where(and(eq(homeroomNotes.semesterId, semesterId), inArray(homeroomNotes.studentId, studentIds))),
    semRow.number === 2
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
      .from(reportCards)
      .where(and(eq(reportCards.semesterId, semesterId), inArray(reportCards.studentId, studentIds))),
    getGradeCategoriesCached(),
    getAppSettings(),
  ]);

  const yearRow = yearRows[0];
  if (!yearRow) return [];

  const neededClassIds = Array.from(
    new Set<number>(
      [
        ...enrRows.map((e) => e.classId),
        ...stuRows.map((s) => s.currentClassId),
      ].filter((id): id is number => Boolean(id))
    )
  );

  const [clsRows, haRows, csRows] =
    neededClassIds.length > 0
      ? await Promise.all([
          db.select().from(classes).where(inArray(classes.id, neededClassIds)),
          db
            .select({ classId: homeroomAssignments.classId, teacherId: homeroomAssignments.teacherId })
            .from(homeroomAssignments)
            .where(
              and(
                eq(homeroomAssignments.academicYearId, semRow.academicYearId),
                inArray(homeroomAssignments.classId, neededClassIds)
              )
            ),
          db
            .select({
              classId: classSubjects.classId,
              subjectId: classSubjects.subjectId,
              displayOrder: classSubjects.displayOrder,
            })
            .from(classSubjects)
            .where(inArray(classSubjects.classId, neededClassIds))
            .orderBy(asc(classSubjects.displayOrder)),
        ])
      : [[], [], []];

  const neededTeacherIds = Array.from(new Set(haRows.map((h) => h.teacherId)));
  const tRows =
    neededTeacherIds.length > 0
      ? await db
          .select({ id: teachers.id, fullName: teachers.fullName, title: teachers.title })
          .from(teachers)
          .where(inArray(teachers.id, neededTeacherIds))
      : [];

  const stuMap = new Map(stuRows.map((s) => [s.id, s]));
  const enrMap = new Map(enrRows.map((e) => [e.studentId, e]));
  const clsMap = new Map(clsRows.map((c) => [c.id, c]));
  const teacherMap = new Map(tRows.map((t) => [t.id, t]));
  const hrByClass = new Map(haRows.map((h) => [h.classId, teacherMap.get(h.teacherId)]));
  const subjMap = new Map(subjRows.map((s) => [s.id, s]));
  const noteMap = new Map(noteRows.map((n) => [n.studentId, n]));
  const promoMap = new Map(promoRows.map((p) => [p.studentId, p]));
  const rcMap = new Map(rcRows.map((r) => [r.studentId, r]));

  // Load ONLY the latest frozen snapshot per locked report card using SQL DISTINCT ON (avoids transferring old snapshot blobs!)
  const lockedRcIds = rcRows.filter((r) => r.isLocked).map((r) => r.id);
  const frozenByRcId = new Map<number, FullReportCardDTO>();
  if (lockedRcIds.length > 0) {
    const verRows = await db
      .selectDistinctOn([reportVersions.reportCardId], {
        reportCardId: reportVersions.reportCardId,
        snapshotJson: reportVersions.snapshotJson,
      })
      .from(reportVersions)
      .where(inArray(reportVersions.reportCardId, lockedRcIds))
      .orderBy(reportVersions.reportCardId, desc(reportVersions.versionNumber));
    for (const vr of verRows) {
      if (frozenByRcId.has(vr.reportCardId)) continue;
      try {
        frozenByRcId.set(vr.reportCardId, JSON.parse(vr.snapshotJson) as FullReportCardDTO);
      } catch {
        // skip corrupted snapshot
      }
    }
  }

  const gradesByStudent = new Map<number, Map<number, (typeof gradeRows)[number]>>();
  for (const g of gradeRows) {
    let m = gradesByStudent.get(g.studentId);
    if (!m) {
      m = new Map();
      gradesByStudent.set(g.studentId, m);
    }
    m.set(g.subjectId, g);
  }

  const rankByStudentClass = new Map<string, (typeof rankRows)[number]>();
  for (const r of rankRows) {
    rankByStudentClass.set(`${r.studentId}:${r.classId}`, r);
  }

  const results: FullReportCardDTO[] = [];
  for (const sid of studentIds) {
    const rcRow = rcMap.get(sid);
    if (rcRow?.isLocked) {
      const frozen = frozenByRcId.get(rcRow.id);
      if (frozen) {
        results.push({
          ...frozen,
          gradeCategories: getReportLegendCategories(frozen.gradeCategories || []),
          reportStatus: (rcRow.status as ReportStatus) || 'sudah_difinalisasi',
          isLocked: true,
          finalizedAt: rcRow.finalizedAt ? rcRow.finalizedAt.toISOString() : frozen.finalizedAt,
        });
        continue;
      }
    }

    const studentRow = stuMap.get(sid);
    if (!studentRow) continue;
    const enrollment = enrMap.get(sid);
    const classId = enrollment?.classId ?? studentRow.currentClassId;
    const classRow = classId ? clsMap.get(classId) ?? null : null;
    const hrTeacher = classRow ? hrByClass.get(classRow.id) : null;
    const homeroomTeacherName = hrTeacher
      ? `${hrTeacher.fullName}${hrTeacher.title ? ', ' + hrTeacher.title : ''}`
      : 'Wali Kelas';

    const mappedCS = classRow ? csRows.filter((cs) => cs.classId === classRow.id && subjMap.has(cs.subjectId)) : [];
    const orderedSubjs =
      mappedCS.length > 0
        ? mappedCS.map((cs) => subjMap.get(cs.subjectId)!)
        : subjRows;

    const stGradeMap = gradesByStudent.get(sid) || new Map();
    const subjectRows = orderedSubjs.map((subj, idx) => {
      const g = stGradeMap.get(subj.id);
      return {
        no: idx + 1,
        subjectId: subj.id,
        subjectName: subj.name,
        score: g?.isNotApplicable ? null : g?.score ?? null,
        isNotApplicable: g?.isNotApplicable ?? false,
        predicate: g?.predicate ?? '',
        competencyText: g?.isNotApplicable ? '' : g?.competencyText ?? '',
        advice: g?.isNotApplicable ? '' : g?.advice ?? '',
      };
    });

    const { rawAverage } = calculateValidAverage(subjectRows, {
      method: appSettings.averageMethod,
      subjectWeights: appSettings.subjectWeights,
    });
    const rankRow = classRow ? rankByStudentClass.get(`${sid}:${classRow.id}`) ?? null : null;
    const noteRow = noteMap.get(sid);
    const promoRow = promoMap.get(sid);

    results.push({
      student: {
        id: studentRow.id,
        fullName: studentRow.fullName,
        nis: getStudentNis(studentRow) || null,
        nism: studentRow.nism,
        nisn: studentRow.nisn,
        gender: (studentRow.gender as 'L' | 'P') || 'L',
        birthPlace: studentRow.birthPlace || '',
        birthDate: studentRow.birthDate || '',
        currentClassId: classRow?.id ?? studentRow.currentClassId,
        currentClassName: classRow?.name ?? null,
        pesantrenClass:
          enrollment?.pesantrenClass || studentRow.pesantrenClass || classRow?.pesantrenLevel || 'IV (Empat)',
        generalClass: enrollment?.generalClass || studentRow.generalClass || '',
        parentName: studentRow.parentName || '',
        parentWhatsapp: studentRow.parentWhatsapp || '',
        address: studentRow.address || '',
        photoUrl: studentRow.photoUrl || '',
        status: (studentRow.status as 'active' | 'inactive' | 'alumni') || 'active',
        entryYear: studentRow.entryYear ?? 2024,
        isDemo: studentRow.isDemo,
      },
      classInfo: {
        id: classRow?.id ?? 0,
        name: classRow?.name ?? '-',
        genderGroup: normalizeClassGenderGroup(classRow?.genderGroup),
        pesantrenLevel: enrollment?.pesantrenClass || classRow?.pesantrenLevel || 'IV (Empat)',
        homeroomTeacherName,
      },
      semester: {
        id: semRow.id,
        academicYearId: semRow.academicYearId,
        academicYearName: yearRow.name,
        number: semRow.number,
        name: semRow.name,
        isActive: semRow.isActive,
        isGradingOpen: semRow.isGradingOpen,
        reportDate: semRow.reportDate || '29 Desember 2025',
        reportPlace: semRow.reportPlace || appSettings.institutionName,
        isDemo: semRow.isDemo,
      },
      academicYear: {
        id: yearRow.id,
        name: yearRow.name,
        isActive: yearRow.isActive,
        startDate: yearRow.startDate,
        endDate: yearRow.endDate,
        isDemo: yearRow.isDemo,
      },
      subjects: subjectRows,
      averageScore: rawAverage,
      ranking: rankRow
        ? (() => {
            const displayOfficialRank = getDisplayOfficialRank(rankRow.officialRank, appSettings);
            const displayAutoRank = getDisplayOfficialRank(rankRow.autoRank, appSettings);
            return {
              officialRank: displayOfficialRank,
              autoRank: displayAutoRank,
              totalParticipants: rankRow.totalParticipants,
              prevSemesterRank: rankRow.prevSemesterRank,
              prevTotalParticipants: rankRow.prevTotalParticipants,
              rankDelta: displayOfficialRank !== null ? rankRow.rankDelta : null,
              progressText: displayOfficialRank !== null ? rankRow.progressText || '' : '',
              method: (rankRow.method as RankingMethod) || 'auto',
            };
          })()
        : null,
      homeroomNote: noteRow?.noteText || '',
      promotion:
        semRow.number === 2 && promoRow
          ? {
              status: (promoRow.status as PromotionStatus) || 'belum_diputuskan',
              targetClassName: promoRow.targetClassName || '',
              reportNote: promoRow.reportNote || '',
              isApproved: promoRow.isApproved,
            }
          : null,
      reportStatus: (rcRow?.status as ReportStatus) || 'belum_diisi',
      isLocked: rcRow?.isLocked ?? false,
      finalizedAt: rcRow?.finalizedAt ? rcRow.finalizedAt.toISOString() : null,
      gradeCategories: getReportLegendCategories(cats as GradeCategoryDTO[]),
      settings: appSettings,
    });
  }

  return results;
}

/**
 * Menentukan daftar mata pelajaran awal untuk kelas baru.
 * Khusus kelas Tahsin (Ikhwan/Akhwat), bila sudah ada kelas Tahsin lain
 * yang sudah dipetakan (diutamakan kelas Perempuan / Akhwat), maka gunakan
 * daftar mata pelajaran tersebut agar konsisten dan tidak otomatis terisi semua 16 mapel.
 */
export async function resolveDefaultSubjectIdsForNewClass(
  executor: Pick<typeof db, 'select'>,
  className: string,
  allActiveSubjects: Array<{ id: number; displayOrder: number }>
): Promise<Array<{ subjectId: number; displayOrder: number }>> {
  const isTahsin = className.trim().toLowerCase().includes('tahsin');
  if (isTahsin) {
    const existingClasses = await executor
      .select({ id: classes.id, name: classes.name, genderGroup: classes.genderGroup })
      .from(classes);
    const tahsinClasses = existingClasses.filter((c) =>
      c.name.trim().toLowerCase().includes('tahsin')
    );
    if (tahsinClasses.length > 0) {
      const tahsinIds = tahsinClasses.map((c) => c.id);
      const csRows = await executor
        .select({
          classId: classSubjects.classId,
          subjectId: classSubjects.subjectId,
          displayOrder: classSubjects.displayOrder,
        })
        .from(classSubjects)
        .where(inArray(classSubjects.classId, tahsinIds));

      const activeIdSet = new Set(allActiveSubjects.map((s) => s.id));
      const orderMap = new Map(allActiveSubjects.map((s) => [s.id, s.displayOrder]));
      const byClass = new Map<number, Array<{ subjectId: number; displayOrder: number }>>();
      for (const r of csRows) {
        if (!activeIdSet.has(r.subjectId)) continue;
        const arr = byClass.get(r.classId) || [];
        arr.push({
          subjectId: r.subjectId,
          displayOrder: r.displayOrder || orderMap.get(r.subjectId) || 1,
        });
        byClass.set(r.classId, arr);
      }

      // Utamakan kelas Tahsin Perempuan (Akhwat), lalu yang jumlah mapelnya paling ringkas (> 0)
      const ranked = tahsinClasses
        .map((c) => ({ cls: c, list: byClass.get(c.id) || [] }))
        .filter((item) => item.list.length > 0)
        .sort((a, b) => {
          const aPri = a.cls.genderGroup === 'LP' || a.cls.genderGroup === 'P' ? 0 : 1;
          const bPri = b.cls.genderGroup === 'LP' || b.cls.genderGroup === 'P' ? 0 : 1;
          if (aPri !== bPri) return aPri - bPri;
          return a.list.length - b.list.length;
        });

      if (ranked.length > 0) {
        return ranked[0].list.sort((a, b) => a.displayOrder - b.displayOrder);
      }
    }
  }

  return allActiveSubjects.map((s) => ({
    subjectId: s.id,
    displayOrder: s.displayOrder,
  }));
}
