import { Router } from 'express';
import { asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicYears,
  classes,
  classSubjects,
  grades,
  homeroomAssignments,
  profiles,
  reportCards,
  semesters,
  studentEnrollments,
  students,
  subjects,
  teacherAssignments,
  teachers,
  userRoles,
} from '../db/schema.ts';
import { getStudentNis } from '../shared/academic.ts';
import type { BulkDeletePreviewDTO, ImportPreviewDTO } from '../shared/types.ts';
import {
  type AuthRequest,
  requireAuth,
  requireRole,
  revokeAllProfileSessions,
  verifyPassword,
  writeAuditLog,
} from './auth.ts';
import { createAndPersistBackupSnapshot } from './backupService.ts';
import { broadcastEvent } from './realtime.ts';

export const bulkRouter = Router();

function normalizeGender(val: unknown): 'L' | 'P' | null {
  const s = String(val ?? '').trim().toUpperCase();
  if (!s) return null;
  if (
    s === 'L' ||
    s === 'LK' ||
    s === 'LAKI' ||
    s === 'LAKI-LAKI' ||
    s === 'LAKI LAKI' ||
    s === 'PUTRA' ||
    s === 'IKHWAN' ||
    s === 'PRIA'
  ) {
    return 'L';
  }
  if (
    s === 'P' ||
    s === 'PR' ||
    s === 'PEREMPUAN' ||
    s === 'PUTRI' ||
    s === 'AKHWAT' ||
    s === 'WANITA'
  ) {
    return 'P';
  }
  return null;
}

async function verifyBulkDeleteGate(req: AuthRequest): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const confirmPhrase = String(req.body?.confirmPhrase || '').trim();
  const currentPassword = String(req.body?.currentPassword || '');

  if (confirmPhrase !== 'HAPUS DATA') {
    return {
      ok: false,
      status: 400,
      error: 'Konfirmasi tidak valid. Ketik persis "HAPUS DATA" untuk melanjutkan.',
    };
  }
  if (!currentPassword) {
    return {
      ok: false,
      status: 403,
      error: 'Kata sandi Admin wajib dimasukkan untuk konfirmasi penghapusan massal.',
    };
  }
  const actorProf = (
    await db.select().from(profiles).where(eq(profiles.id, req.session!.profileId)).limit(1)
  )[0];
  if (!actorProf?.passwordHash || !verifyPassword(currentPassword, actorProf.passwordHash)) {
    return {
      ok: false,
      status: 403,
      error: 'Kata sandi Admin tidak sesuai. Penghapusan massal dibatalkan.',
    };
  }
  return { ok: true };
}

async function ensureActiveAcademicYear(preferredYearName?: string) {
  let activeYear = (
    await db.select().from(academicYears).where(eq(academicYears.isActive, true)).limit(1)
  )[0];
  if (!activeYear) {
    const anyYear = (await db.select().from(academicYears).limit(1))[0];
    if (anyYear) {
      activeYear = anyYear;
    } else {
      const nowYear = new Date().getFullYear();
      const defaultName = preferredYearName?.trim() || `${nowYear}/${nowYear + 1}`;
      activeYear = (
        await db
          .insert(academicYears)
          .values({ name: defaultName, isActive: true, isDemo: false })
          .returning()
      )[0];
      await db
        .insert(semesters)
        .values([
          {
            academicYearId: activeYear.id,
            number: 1,
            name: 'Ganjil (Satu)',
            isActive: true,
            isGradingOpen: true,
            reportPlace: "Pondok Qur'an Para Sahabat",
            reportDate: '',
            isDemo: false,
          },
          {
            academicYearId: activeYear.id,
            number: 2,
            name: 'Genap (Dua)',
            isActive: false,
            isGradingOpen: true,
            reportPlace: "Pondok Qur'an Para Sahabat",
            reportDate: '',
            isDemo: false,
          },
        ])
        .onConflictDoNothing();
    }
  }
  return activeYear;
}

async function resolveMatchedStudents(body: Record<string, unknown>) {
  const scope = String(body?.scope || 'selected');
  const ids: number[] = Array.isArray(body?.ids)
    ? Array.from(new Set(body.ids.map(Number).filter((n) => Number.isFinite(n) && n > 0)))
    : [];
  const gender = String(body?.gender || 'all').toUpperCase();
  const classId = Number(body?.classId || 0);
  const status = String(body?.status || 'all');
  const q = String(body?.q || '').trim().toLowerCase();

  const allStudents = await db.select().from(students).orderBy(asc(students.fullName));

  if (scope === 'selected') {
    const idSet = new Set(ids);
    return allStudents.filter((s) => idSet.has(s.id));
  }

  let list = allStudents;
  if (gender === 'L' || gender === 'P') {
    list = list.filter((s) => (s.gender === 'P' ? 'P' : 'L') === gender);
  }
  if (classId > 0) {
    list = list.filter((s) => s.currentClassId === classId);
  }
  if (scope === 'filtered' && status !== 'all') {
    list = list.filter((s) => s.status === status);
  }
  if (scope === 'filtered' && q) {
    list = list.filter((s) => {
      const nis = getStudentNis(s).toLowerCase();
      return (
        s.fullName.toLowerCase().includes(q) ||
        nis.includes(q) ||
        (s.nism && s.nism.toLowerCase().includes(q)) ||
        (s.nisn && s.nisn.toLowerCase().includes(q))
      );
    });
  }
  return list;
}

async function getAdminProfileIdSet(): Promise<Set<number>> {
  const roleRows = await db.select().from(userRoles);
  const set = new Set<number>();
  for (const r of roleRows) {
    if (r.role === 'admin' || r.role === 'super_admin') {
      set.add(r.profileId);
    }
  }
  return set;
}

async function resolveMatchedTeachers(body: Record<string, unknown>) {
  const scope = String(body?.scope || 'selected');
  const ids: number[] = Array.isArray(body?.ids)
    ? Array.from(new Set(body.ids.map(Number).filter((n) => Number.isFinite(n) && n > 0)))
    : [];
  const statusFilter = String(body?.statusFilter || 'all');
  const gender = String(body?.gender || 'all').toUpperCase();
  const q = String(body?.q || '').trim().toLowerCase();

  const [allTeachers, allProfiles, adminProfileIds] = await Promise.all([
    db.select().from(teachers).orderBy(asc(teachers.fullName)),
    db.select({ id: profiles.id, passwordHash: profiles.passwordHash, isActive: profiles.isActive }).from(profiles),
    getAdminProfileIdSet(),
  ]);
  const profMap = new Map(allProfiles.map((p) => [p.id, p]));

  let list = allTeachers;
  if (scope === 'selected') {
    const idSet = new Set(ids);
    list = list.filter((t) => idSet.has(t.id));
  } else {
    if (gender === 'L' || gender === 'P') {
      list = list.filter((t) => (t.gender === 'P' ? 'P' : 'L') === gender);
    }
    if (scope === 'filtered' && statusFilter !== 'all') {
      list = list.filter((t) => {
        const prof = t.profileId ? profMap.get(t.profileId) : null;
        const hasPin = Boolean(prof?.passwordHash);
        const st = !t.isActive || (prof && !prof.isActive)
          ? 'dinonaktifkan'
          : hasPin
          ? 'aktif'
          : 'belum_membuat_pin';
        if (statusFilter === 'belum_membuat_pin') {
          return st === 'belum_membuat_pin';
        }
        return st === statusFilter;
      });
    }
    if (scope === 'filtered' && q) {
      list = list.filter(
        (t) =>
          t.fullName.toLowerCase().includes(q) ||
          (t.teacherCode && t.teacherCode.toLowerCase().includes(q)) ||
          (t.phone && t.phone.toLowerCase().includes(q))
      );
    }
  }

  // Strictly exclude any teacher linked to an Admin / Super Admin account!
  const safeTargets: typeof list = [];
  let excludedAdminCount = 0;
  for (const t of list) {
    if (t.profileId && adminProfileIds.has(t.profileId)) {
      excludedAdminCount++;
    } else {
      safeTargets.push(t);
    }
  }
  return { targets: safeTargets, excludedAdminCount };
}

// =============================================================================
// 1. BULK STUDENT MANAGEMENT (Preview, Archive, Transactional Safe Delete)
// =============================================================================
bulkRouter.post('/students/bulk-preview', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const matched = await resolveMatchedStudents(req.body || {});
    const ids = matched.map((s) => s.id);

    const [gradeRows, rcRows, clsRows] = await Promise.all([
      ids.length > 0
        ? db
            .select({ studentId: grades.studentId })
            .from(grades)
            .where(inArray(grades.studentId, ids))
        : Promise.resolve([]),
      ids.length > 0
        ? db
            .select({ studentId: reportCards.studentId, isLocked: reportCards.isLocked })
            .from(reportCards)
            .where(inArray(reportCards.studentId, ids))
        : Promise.resolve([]),
      db.select({ id: classes.id, name: classes.name }).from(classes),
    ]);

    const gradeSet = new Set(gradeRows.map((g) => g.studentId));
    const reportSet = new Set(rcRows.map((r) => r.studentId));
    const finalizedSet = new Set(rcRows.filter((r) => r.isLocked).map((r) => r.studentId));
    const clsMap = new Map(clsRows.map((c) => [c.id, c.name]));

    let safeToDeleteCount = 0;
    let protectedCount = 0;
    let finalizedReportCount = 0;

    const sampleItems = matched.slice(0, 15).map((s) => {
      const hasFinal = finalizedSet.has(s.id);
      const hasHistory = gradeSet.has(s.id) || reportSet.has(s.id);
      return {
        id: s.id,
        label: s.fullName,
        sublabel: `${getStudentNis(s) || 'Tanpa NIS'} · ${s.currentClassId ? clsMap.get(s.currentClassId) || '-' : 'Belum ada kelas'}`,
        protected: hasHistory,
        reason: hasFinal
          ? 'Memiliki rapor final (akan diarsipkan, tidak dihapus permanen)'
          : hasHistory
          ? 'Memiliki riwayat nilai/rapor (akan diarsipkan)'
          : 'Belum ada nilai/rapor (aman dihapus)',
      };
    });

    for (const s of matched) {
      const hasFinal = finalizedSet.has(s.id);
      const hasHistory = gradeSet.has(s.id) || reportSet.has(s.id);
      if (hasFinal) finalizedReportCount++;
      if (hasHistory) protectedCount++;
      else safeToDeleteCount++;
    }

    const preview: BulkDeletePreviewDTO = {
      entity: 'students',
      totalMatched: matched.length,
      safeToDeleteCount,
      protectedCount,
      finalizedReportCount,
      sampleItems,
    };
    res.json(preview);
  } catch (error) {
    console.error('Students bulk preview error:', error);
    res.status(500).json({ error: 'Gagal menghitung dampak penghapusan santri.' });
  }
});

bulkRouter.post('/students/bulk-archive', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const matched = await resolveMatchedStudents(req.body || {});
    if (matched.length === 0) {
      return res.status(400).json({ error: 'Tidak ada data santri yang dipilih untuk diarsipkan.' });
    }
    const ids = matched.map((s) => s.id);
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(students)
        .set({ status: 'archived', updatedAt: now })
        .where(inArray(students.id, ids));
    });

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'BULK_ARCHIVE_STUDENTS',
      entityType: 'student',
      summary: `Mengarsipkan ${ids.length} santri secara massal (seluruh nilai & rapor tetap tersimpan aman)`,
    });
    await broadcastEvent('data:changed', { entity: 'student' });
    res.json({
      ok: true,
      archivedCount: ids.length,
      message: `${ids.length} data santri berhasil diarsipkan. Seluruh nilai dan rapor tetap aman.`,
    });
  } catch (error) {
    console.error('Students bulk archive error:', error);
    res.status(500).json({ error: 'Gagal mengarsipkan data santri secara massal.' });
  }
});

bulkRouter.post('/students/bulk-delete', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const gate = await verifyBulkDeleteGate(req);
    if (!gate.ok) {
      return res.status(gate.status).json({ error: gate.error });
    }

    const matched = await resolveMatchedStudents(req.body || {});
    if (matched.length === 0) {
      return res.status(400).json({ error: 'Tidak ada santri yang sesuai untuk dihapus.' });
    }

    // MANDATORY SAFETY: Create restorable JSON backup snapshot BEFORE deleting anything!
    let backupSnap: Awaited<ReturnType<typeof createAndPersistBackupSnapshot>>;
    try {
      backupSnap = await createAndPersistBackupSnapshot({
        backupType: 'pre_bulk_delete',
        actorProfileId: req.session!.profileId,
        actorName: req.session!.fullName,
        note: `Cadangan otomatis sebelum hapus massal ${matched.length} santri`,
      });
    } catch (backupErr) {
      console.error('Pre-delete backup failed — ABORTING bulk student delete:', backupErr);
      return res.status(500).json({
        error: 'Cadangan otomatis gagal dibuat sehingga penghapusan massal DIBATALKAN demi keamanan data.',
      });
    }

    const targetIds = matched.map((s) => s.id);
    let deletedCount = 0;
    let archivedProtectedCount = 0;

    await db.transaction(async (tx) => {
      const [gradeRows, rcRows] = await Promise.all([
        tx
          .select({ studentId: grades.studentId })
          .from(grades)
          .where(inArray(grades.studentId, targetIds)),
        tx
          .select({ studentId: reportCards.studentId })
          .from(reportCards)
          .where(inArray(reportCards.studentId, targetIds)),
      ]);

      const protectedSet = new Set<number>([
        ...gradeRows.map((g) => g.studentId),
        ...rcRows.map((r) => r.studentId),
      ]);

      const protectedIds = targetIds.filter((id) => protectedSet.has(id));
      const cleanDeleteIds = targetIds.filter((id) => !protectedSet.has(id));

      if (protectedIds.length > 0) {
        await tx
          .update(students)
          .set({ status: 'archived', updatedAt: new Date() })
          .where(inArray(students.id, protectedIds));
        archivedProtectedCount = protectedIds.length;
      }

      if (cleanDeleteIds.length > 0) {
        await tx.delete(students).where(inArray(students.id, cleanDeleteIds));
        deletedCount = cleanDeleteIds.length;
      }
    });

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'BULK_DELETE_STUDENTS',
      entityType: 'student',
      summary: `Hapus massal santri: ${deletedCount} dihapus permanen, ${archivedProtectedCount} diarsipkan otomatis karena memiliki riwayat nilai/rapor (Snapshot #${backupSnap.id})`,
      newValue: {
        backupSnapshotId: backupSnap.id,
        backupChecksumShort: backupSnap.checksumShort,
        deletedCount,
        archivedProtectedCount,
      },
    });
    await broadcastEvent('data:changed', { entity: 'student' });

    res.json({
      ok: true,
      backupSnapshotId: backupSnap.id,
      backupChecksumShort: backupSnap.checksumShort,
      deletedCount,
      archivedProtectedCount,
      message:
        archivedProtectedCount > 0
          ? `Selesai: ${deletedCount} santri tanpa nilai dihapus, ${archivedProtectedCount} santri yang memiliki nilai/rapor otomatis diarsipkan agar riwayat tetap aman. Cadangan #${backupSnap.id} tersimpan.`
          : `Selesai: ${deletedCount} data santri berhasil dihapus. Cadangan otomatis #${backupSnap.id} tersimpan.`,
    });
  } catch (error) {
    console.error('Students bulk delete error:', error);
    res.status(500).json({ error: 'Gagal menjalankan penghapusan massal santri (transaksi dibatalkan).' });
  }
});

// =============================================================================
// 2. BULK TEACHER MANAGEMENT (NEVER touches Admin/Super Admin accounts!)
// =============================================================================
bulkRouter.post('/teachers/bulk-preview', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const { targets, excludedAdminCount } = await resolveMatchedTeachers(req.body || {});
    const teacherIds = targets.map((t) => t.id);
    const profileIds = targets.map((t) => t.profileId).filter((id): id is number => id !== null);

    const [taRows, haRows, gradeRows] = await Promise.all([
      teacherIds.length > 0
        ? db
            .select({ teacherId: teacherAssignments.teacherId })
            .from(teacherAssignments)
            .where(inArray(teacherAssignments.teacherId, teacherIds))
        : Promise.resolve([]),
      teacherIds.length > 0
        ? db
            .select({ teacherId: homeroomAssignments.teacherId })
            .from(homeroomAssignments)
            .where(inArray(homeroomAssignments.teacherId, teacherIds))
        : Promise.resolve([]),
      profileIds.length > 0
        ? db
            .select({ enteredById: grades.enteredById, updatedById: grades.updatedById })
            .from(grades)
        : Promise.resolve([]),
    ]);

    const taSet = new Set(taRows.map((r) => r.teacherId));
    const haSet = new Set(haRows.map((r) => r.teacherId));
    const gradeProfSet = new Set<number>();
    for (const g of gradeRows) {
      if (g.enteredById) gradeProfSet.add(g.enteredById);
      if (g.updatedById) gradeProfSet.add(g.updatedById);
    }

    let safeToDeleteCount = 0;
    let protectedCount = 0;

    const sampleItems = targets.slice(0, 15).map((t) => {
      const hasHistory =
        taSet.has(t.id) || haSet.has(t.id) || Boolean(t.profileId && gradeProfSet.has(t.profileId));
      return {
        id: t.id,
        label: t.fullName,
        sublabel: t.teacherCode || 'Tanpa Kode',
        protected: hasHistory,
        reason: hasHistory
          ? 'Memiliki penugasan / riwayat nilai (akan dinonaktifkan & diarsipkan)'
          : 'Belum memiliki penugasan/nilai (aman dihapus)',
      };
    });

    for (const t of targets) {
      const hasHistory =
        taSet.has(t.id) || haSet.has(t.id) || Boolean(t.profileId && gradeProfSet.has(t.profileId));
      if (hasHistory) protectedCount++;
      else safeToDeleteCount++;
    }

    const preview: BulkDeletePreviewDTO = {
      entity: 'teachers',
      totalMatched: targets.length,
      safeToDeleteCount,
      protectedCount,
      finalizedReportCount: 0,
      excludedAdminCount,
      sampleItems,
    };
    res.json(preview);
  } catch (error) {
    console.error('Teachers bulk preview error:', error);
    res.status(500).json({ error: 'Gagal menghitung dampak penghapusan guru.' });
  }
});

bulkRouter.post('/teachers/bulk-archive', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const { targets, excludedAdminCount } = await resolveMatchedTeachers(req.body || {});
    if (targets.length === 0) {
      return res.status(400).json({ error: 'Tidak ada data guru yang dipilih untuk diarsipkan.' });
    }
    const teacherIds = targets.map((t) => t.id);
    const profileIds = targets.map((t) => t.profileId).filter((id): id is number => id !== null);
    const now = new Date();

    await db.transaction(async (tx) => {
      await tx
        .update(teachers)
        .set({ isActive: false, allowPinSetup: false, updatedAt: now })
        .where(inArray(teachers.id, teacherIds));
      if (profileIds.length > 0) {
        await tx
          .update(profiles)
          .set({ isActive: false, updatedAt: now })
          .where(inArray(profiles.id, profileIds));
      }
    });

    for (const pid of profileIds) {
      await revokeAllProfileSessions(pid);
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'BULK_ARCHIVE_TEACHERS',
      entityType: 'teacher',
      summary: `Menonaktifkan/mengarsipkan ${teacherIds.length} guru secara massal dan mencabut sesi perangkat (${excludedAdminCount} akun Admin dikecualikan)`,
    });
    await broadcastEvent('data:changed', { entity: 'teacher' });
    res.json({
      ok: true,
      archivedCount: teacherIds.length,
      excludedAdminCount,
      message: `${teacherIds.length} data guru berhasil diarsipkan/dinonaktifkan. Akun Administrator tidak terpengaruh.`,
    });
  } catch (error) {
    console.error('Teachers bulk archive error:', error);
    res.status(500).json({ error: 'Gagal mengarsipkan data guru secara massal.' });
  }
});

bulkRouter.post('/teachers/bulk-delete', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const gate = await verifyBulkDeleteGate(req);
    if (!gate.ok) {
      return res.status(gate.status).json({ error: gate.error });
    }

    const { targets, excludedAdminCount } = await resolveMatchedTeachers(req.body || {});
    if (targets.length === 0) {
      return res.status(400).json({
        error:
          excludedAdminCount > 0
            ? 'Akun Administrator tidak dapat dihapus melalui penghapusan guru.'
            : 'Tidak ada data guru yang sesuai untuk dihapus.',
      });
    }

    // MANDATORY SAFETY: Create restorable backup snapshot BEFORE deleting anything!
    let backupSnap: Awaited<ReturnType<typeof createAndPersistBackupSnapshot>>;
    try {
      backupSnap = await createAndPersistBackupSnapshot({
        backupType: 'pre_bulk_delete',
        actorProfileId: req.session!.profileId,
        actorName: req.session!.fullName,
        note: `Cadangan otomatis sebelum hapus massal ${targets.length} guru`,
      });
    } catch (backupErr) {
      console.error('Pre-delete backup failed — ABORTING bulk teacher delete:', backupErr);
      return res.status(500).json({
        error: 'Cadangan otomatis gagal dibuat sehingga penghapusan massal guru DIBATALKAN.',
      });
    }

    const adminProfileIds = await getAdminProfileIdSet();
    const teacherIds = targets.map((t) => t.id);
    let deletedCount = 0;
    let archivedProtectedCount = 0;
    const profilesToRevoke: number[] = [];

    await db.transaction(async (tx) => {
      const [taRows, haRows, gradeRows] = await Promise.all([
        tx
          .select({ teacherId: teacherAssignments.teacherId })
          .from(teacherAssignments)
          .where(inArray(teacherAssignments.teacherId, teacherIds)),
        tx
          .select({ teacherId: homeroomAssignments.teacherId })
          .from(homeroomAssignments)
          .where(inArray(homeroomAssignments.teacherId, teacherIds)),
        tx.select({ enteredById: grades.enteredById, updatedById: grades.updatedById }).from(grades),
      ]);

      const taSet = new Set(taRows.map((r) => r.teacherId));
      const haSet = new Set(haRows.map((r) => r.teacherId));
      const gradeProfSet = new Set<number>();
      for (const g of gradeRows) {
        if (g.enteredById) gradeProfSet.add(g.enteredById);
        if (g.updatedById) gradeProfSet.add(g.updatedById);
      }

      const protectedTeacherIds: number[] = [];
      const protectedProfileIds: number[] = [];
      const cleanTeacherIds: number[] = [];
      const cleanProfileIds: number[] = [];

      for (const t of targets) {
        // Double-check Admin immunity inside transaction
        if (t.profileId && adminProfileIds.has(t.profileId)) continue;
        const hasHistory =
          taSet.has(t.id) || haSet.has(t.id) || Boolean(t.profileId && gradeProfSet.has(t.profileId));
        if (hasHistory) {
          protectedTeacherIds.push(t.id);
          if (t.profileId) {
            protectedProfileIds.push(t.profileId);
            profilesToRevoke.push(t.profileId);
          }
        } else {
          cleanTeacherIds.push(t.id);
          if (t.profileId) {
            cleanProfileIds.push(t.profileId);
            profilesToRevoke.push(t.profileId);
          }
        }
      }

      const now = new Date();
      if (protectedTeacherIds.length > 0) {
        await tx
          .update(teachers)
          .set({ isActive: false, allowPinSetup: false, updatedAt: now })
          .where(inArray(teachers.id, protectedTeacherIds));
        if (protectedProfileIds.length > 0) {
          await tx
            .update(profiles)
            .set({ isActive: false, updatedAt: now })
            .where(inArray(profiles.id, protectedProfileIds));
        }
        archivedProtectedCount = protectedTeacherIds.length;
      }

      if (cleanTeacherIds.length > 0) {
        await tx.delete(teachers).where(inArray(teachers.id, cleanTeacherIds));
        if (cleanProfileIds.length > 0) {
          await tx.delete(userRoles).where(inArray(userRoles.profileId, cleanProfileIds));
          await tx.delete(profiles).where(inArray(profiles.id, cleanProfileIds));
        }
        deletedCount = cleanTeacherIds.length;
      }
    });

    for (const pid of profilesToRevoke) {
      await revokeAllProfileSessions(pid);
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'BULK_DELETE_TEACHERS',
      entityType: 'teacher',
      summary: `Hapus massal guru: ${deletedCount} dihapus permanen, ${archivedProtectedCount} diarsipkan karena memiliki riwayat, ${excludedAdminCount} akun Admin terlindungi (Snapshot #${backupSnap.id})`,
      newValue: {
        backupSnapshotId: backupSnap.id,
        backupChecksumShort: backupSnap.checksumShort,
        deletedCount,
        archivedProtectedCount,
        excludedAdminCount,
      },
    });
    await broadcastEvent('data:changed', { entity: 'teacher' });

    res.json({
      ok: true,
      backupSnapshotId: backupSnap.id,
      backupChecksumShort: backupSnap.checksumShort,
      deletedCount,
      archivedProtectedCount,
      excludedAdminCount,
      message:
        archivedProtectedCount > 0
          ? `Selesai: ${deletedCount} guru tanpa riwayat dihapus, ${archivedProtectedCount} guru dengan penugasan/nilai otomatis diarsipkan. Akun Admin tetap aman. Cadangan #${backupSnap.id} tersimpan.`
          : `Selesai: ${deletedCount} data guru berhasil dihapus. Akun Admin tetap aman. Cadangan #${backupSnap.id} tersimpan.`,
    });
  } catch (error) {
    console.error('Teachers bulk delete error:', error);
    res.status(500).json({ error: 'Gagal menjalankan penghapusan massal guru (transaksi dibatalkan).' });
  }
});

// =============================================================================
// 3. 3-MODE EXCEL IMPORT WITH PREVIEW (add | update | replace_active)
// =============================================================================
bulkRouter.post('/students/import/preview', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const modeRaw = String(req.body?.mode || 'add');
    const mode: 'add' | 'update' | 'replace_active' =
      modeRaw === 'replace_active' ? 'replace_active' : modeRaw === 'update' ? 'update' : 'add';

    const [existingAll, gradeRows, rcRows] = await Promise.all([
      db.select().from(students),
      db.select({ studentId: grades.studentId }).from(grades),
      db.select({ studentId: reportCards.studentId }).from(reportCards),
    ]);

    const byNis = new Map<string, (typeof existingAll)[number]>();
    for (const st of existingAll) {
      const k = getStudentNis(st).toLowerCase();
      if (k) byNis.set(k, st);
    }
    const historySet = new Set<number>([
      ...gradeRows.map((g) => g.studentId),
      ...rcRows.map((r) => r.studentId),
    ]);

    const invalidRows: Array<{ row: number; reason: string }> = [];
    const sampleAdd: ImportPreviewDTO['sampleAdd'] = [];
    const sampleUpdate: ImportPreviewDTO['sampleUpdate'] = [];
    const matchedIds = new Set<number>();

    let validRows = 0;
    let toAddCount = 0;
    let toUpdateCount = 0;
    let toSkipCount = 0;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const rowNum = Number(r.rowNumber || i + 2);
      const fullName = String(r.fullName || '').trim();
      const nis = String(r.nis ?? r.nism ?? r.nisn ?? '').trim();
      const gender = normalizeGender(r.gender);
      const className = String(r.className || '').trim();

      if (!fullName) {
        invalidRows.push({ row: rowNum, reason: 'Nama santri kosong' });
        continue;
      }
      if (!gender) {
        invalidRows.push({ row: rowNum, reason: `Jenis kelamin "${fullName}" tidak valid (isi L/P)` });
        continue;
      }
      validRows++;

      const existing = nis ? byNis.get(nis.toLowerCase()) || null : null;
      if (existing) {
        matchedIds.add(existing.id);
        if (mode === 'add') {
          toSkipCount++;
        } else {
          toUpdateCount++;
          if (sampleUpdate.length < 10) {
            sampleUpdate.push({
              key: nis || `#${existing.id}`,
              name: fullName,
              extra: `${className || '-'} (${gender})`,
            });
          }
        }
      } else {
        toAddCount++;
        if (sampleAdd.length < 10) {
          sampleAdd.push({
            key: nis || 'Tanpa NIS',
            name: fullName,
            extra: `${className || '-'} (${gender})`,
          });
        }
      }
    }

    let toArchiveCount = 0;
    let protectedArchiveCount = 0;
    const sampleArchive: ImportPreviewDTO['sampleArchive'] = [];

    if (mode === 'replace_active') {
      for (const st of existingAll) {
        if (st.status === 'active' && !matchedIds.has(st.id)) {
          toArchiveCount++;
          const hasHistory = historySet.has(st.id);
          if (hasHistory) protectedArchiveCount++;
          if (sampleArchive.length < 10) {
            sampleArchive.push({
              key: getStudentNis(st) || `#${st.id}`,
              name: st.fullName,
              extra: hasHistory ? 'Memiliki nilai/rapor (diarsipkan aman)' : 'Akan diarsipkan',
              protected: hasHistory,
            });
          }
        }
      }
    }

    const preview: ImportPreviewDTO = {
      mode,
      totalRows: rows.length,
      validRows,
      invalidRows: invalidRows.slice(0, 30),
      toAddCount,
      toUpdateCount,
      toSkipCount,
      toArchiveCount,
      protectedArchiveCount,
      sampleAdd,
      sampleUpdate,
      sampleArchive,
    };
    res.json(preview);
  } catch (error) {
    console.error('Students import preview error:', error);
    res.status(500).json({ error: 'Gagal membuat pratinjau impor Excel santri.' });
  }
});

bulkRouter.post('/students/import/execute', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      return res.status(400).json({ error: 'Tidak ada baris data santri untuk diimpor.' });
    }
    if (rows.length > 2000) {
      return res.status(400).json({ error: 'Maksimal 2.000 baris santri per proses impor.' });
    }

    const modeRaw = String(req.body?.mode || req.body?.duplicateMode || 'add');
    const mode: 'add' | 'update' | 'replace_active' =
      modeRaw === 'replace_active' ? 'replace_active' : modeRaw === 'update' ? 'update' : 'add';

    let backupSnapshotId: number | null = null;
    if (mode === 'replace_active') {
      try {
        const snap = await createAndPersistBackupSnapshot({
          backupType: 'pre_replace_import',
          actorProfileId: req.session!.profileId,
          actorName: req.session!.fullName,
          note: `Cadangan otomatis sebelum ganti daftar aktif santri via Excel (${rows.length} baris)`,
        });
        backupSnapshotId = snap.id;
      } catch (err) {
        console.error('Pre-replace backup failed:', err);
        return res.status(500).json({
          error: 'Gagal membuat cadangan otomatis sebelum mengganti daftar santri aktif. Proses dibatalkan.',
        });
      }
    }

    const requestedYearId = Number(req.body?.academicYearId || 0);
    let targetYear = requestedYearId
      ? (await db.select().from(academicYears).where(eq(academicYears.id, requestedYearId)).limit(1))[0]
      : null;
    if (!targetYear) {
      targetYear = await ensureActiveAcademicYear(req.body?.academicYearName);
    }

    let imported = 0;
    let updated = 0;
    let skipped = 0;
    let archived = 0;
    const createdClasses: Array<{ id: number; name: string; genderGroup: 'L' | 'P' }> = [];
    const errors: Array<{ row: number; message: string }> = [];

    await db.transaction(async (tx) => {
      const [allClasses, allSubjs, existingAll] = await Promise.all([
        tx.select().from(classes).where(eq(classes.academicYearId, targetYear!.id)),
        tx.select().from(subjects).where(eq(subjects.isActive, true)).orderBy(asc(subjects.displayOrder)),
        tx.select().from(students),
      ]);

      const classByKey = new Map<string, (typeof allClasses)[number]>();
      for (const c of allClasses) {
        classByKey.set(`${c.name.trim().toLowerCase()}::${(c.genderGroup || 'L').toUpperCase()}`, c);
      }

      const byNis = new Map<string, (typeof existingAll)[number]>();
      for (const st of existingAll) {
        const k = getStudentNis(st).toLowerCase();
        if (k) byNis.set(k, st);
      }

      const touchedIds = new Set<number>();

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i] || {};
        const rowNum = Number(r.rowNumber || i + 2);
        const fullName = String(r.fullName || '').trim();
        const nisRaw = String(r.nis ?? r.nism ?? r.nisn ?? '').trim();
        const nis = nisRaw || null;
        const gender = normalizeGender(r.gender);
        const className = String(r.className || '').trim();

        if (!fullName) {
          errors.push({ row: rowNum, message: 'Nama santri kosong.' });
          continue;
        }
        if (!gender) {
          errors.push({
            row: rowNum,
            message: `Jenis kelamin untuk "${fullName}" belum jelas (isi Laki-laki/Perempuan atau L/P).`,
          });
          continue;
        }

        let matchedClass: (typeof allClasses)[number] | null = null;
        if (className) {
          const clsKey = `${className.toLowerCase()}::${gender}`;
          matchedClass = classByKey.get(clsKey) || null;
          if (!matchedClass) {
            const newCls = (
              await tx
                .insert(classes)
                .values({
                  name: className,
                  genderGroup: gender,
                  pesantrenLevel: String(r.pesantrenClass || className).trim(),
                  levelOrder: classByKey.size + 1,
                  academicYearId: targetYear!.id,
                  isActive: true,
                  isDemo: false,
                })
                .returning()
            )[0];
            for (const s of allSubjs) {
              await tx
                .insert(classSubjects)
                .values({
                  classId: newCls.id,
                  subjectId: s.id,
                  isRequired: true,
                  displayOrder: s.displayOrder,
                  isDemo: false,
                })
                .onConflictDoNothing();
            }
            classByKey.set(clsKey, newCls);
            matchedClass = newCls;
            createdClasses.push({ id: newCls.id, name: newCls.name, genderGroup: gender });
          }
        }

        const existing = nis ? byNis.get(nis.toLowerCase()) || null : null;
        if (existing) {
          touchedIds.add(existing.id);
          if (mode === 'add') {
            skipped++;
            continue;
          }
          const nextClassId = matchedClass?.id ?? existing.currentClassId;
          const nextPesantrenClass = String(
            r.pesantrenClass || matchedClass?.pesantrenLevel || existing.pesantrenClass || 'IV (Empat)'
          ).trim();
          const updatedRow = (
            await tx
              .update(students)
              .set({
                fullName,
                nis: nis ?? existing.nis,
                gender,
                birthPlace: String(r.birthPlace || existing.birthPlace || '').trim(),
                birthDate: String(r.birthDate || existing.birthDate || '').trim(),
                currentClassId: nextClassId,
                pesantrenClass: nextPesantrenClass,
                parentName: String(r.parentName || existing.parentName || '').trim(),
                parentWhatsapp: String(r.parentWhatsapp || existing.parentWhatsapp || '').trim(),
                address: String(r.address || existing.address || '').trim(),
                status: 'active',
                updatedAt: new Date(),
              })
              .where(eq(students.id, existing.id))
              .returning()
          )[0];

          if (updatedRow && nis) byNis.set(nis.toLowerCase(), updatedRow);

          if (matchedClass) {
            await tx
              .insert(studentEnrollments)
              .values({
                studentId: existing.id,
                classId: matchedClass.id,
                academicYearId: targetYear!.id,
                pesantrenClass: nextPesantrenClass,
                status: 'active',
                isDemo: false,
              })
              .onConflictDoUpdate({
                target: [studentEnrollments.studentId, studentEnrollments.academicYearId],
                set: {
                  classId: matchedClass.id,
                  pesantrenClass: nextPesantrenClass,
                },
              });
          }
          updated++;
        } else {
          const entryYearNum = Number(r.entryYear);
          const created = (
            await tx
              .insert(students)
              .values({
                fullName,
                nis,
                nism: null,
                nisn: null,
                gender,
                birthPlace: String(r.birthPlace || '').trim(),
                birthDate: String(r.birthDate || '').trim(),
                currentClassId: matchedClass?.id ?? null,
                pesantrenClass: String(r.pesantrenClass || matchedClass?.pesantrenLevel || 'IV (Empat)').trim(),
                parentName: String(r.parentName || '').trim(),
                parentWhatsapp: String(r.parentWhatsapp || '').trim(),
                address: String(r.address || '').trim(),
                status: 'active',
                entryYear:
                  Number.isFinite(entryYearNum) && entryYearNum >= 2000
                    ? entryYearNum
                    : new Date().getFullYear(),
                isDemo: false,
              })
              .returning()
          )[0];
          touchedIds.add(created.id);
          if (nis) byNis.set(nis.toLowerCase(), created);
          if (matchedClass) {
            await tx
              .insert(studentEnrollments)
              .values({
                studentId: created.id,
                classId: matchedClass.id,
                academicYearId: targetYear!.id,
                pesantrenClass: created.pesantrenClass || matchedClass.pesantrenLevel || 'IV (Empat)',
                status: 'active',
                isDemo: false,
              })
              .onConflictDoNothing();
          }
          imported++;
        }
      }

      if (mode === 'replace_active') {
        const toArchiveIds = existingAll
          .filter((st) => st.status === 'active' && !touchedIds.has(st.id))
          .map((st) => st.id);
        if (toArchiveIds.length > 0) {
          await tx
            .update(students)
            .set({ status: 'archived', updatedAt: new Date() })
            .where(inArray(students.id, toArchiveIds));
          archived = toArchiveIds.length;
        }
      }
    });

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'IMPORT_STUDENTS',
      entityType: 'student',
      summary: `Impor Excel santri (${mode}): ${imported} baru, ${updated} diperbarui, ${skipped} dilewati, ${archived} diarsipkan, ${createdClasses.length} kelas baru${backupSnapshotId ? ` (Snapshot #${backupSnapshotId})` : ''}`,
    });
    await broadcastEvent('data:changed', { entity: 'student' });

    res.json({
      mode,
      imported,
      updated,
      skipped,
      archived,
      backupSnapshotId,
      createdClasses,
      academicYearName: targetYear.name,
      failed: errors.length,
      errors,
    });
  } catch (error) {
    console.error('Students import execute error:', error);
    res.status(500).json({ error: 'Gagal mengimpor data santri (transaksi dibatalkan).' });
  }
});

// Teachers 3-mode Excel Import Preview & Execute
bulkRouter.post('/teachers/import/preview', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const modeRaw = String(req.body?.mode || 'add');
    const mode: 'add' | 'update' | 'replace_active' =
      modeRaw === 'replace_active' ? 'replace_active' : modeRaw === 'update' ? 'update' : 'add';

    const [existingAll, adminProfileIds] = await Promise.all([
      db.select().from(teachers),
      getAdminProfileIdSet(),
    ]);

    const byCode = new Map<string, (typeof existingAll)[number]>();
    const byName = new Map<string, Array<(typeof existingAll)[number]>>();
    for (const t of existingAll) {
      if (t.teacherCode) byCode.set(t.teacherCode.trim().toLowerCase(), t);
      const nk = t.fullName.trim().toLowerCase();
      const list = byName.get(nk) || [];
      list.push(t);
      byName.set(nk, list);
    }

    const invalidRows: Array<{ row: number; reason: string }> = [];
    const sampleAdd: ImportPreviewDTO['sampleAdd'] = [];
    const sampleUpdate: ImportPreviewDTO['sampleUpdate'] = [];
    const matchedIds = new Set<number>();

    let validRows = 0;
    let toAddCount = 0;
    let toUpdateCount = 0;
    let toSkipCount = 0;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const rowNum = Number(r.rowNumber || i + 2);
      const fullName = String(r.fullName || '').trim();
      const teacherCode = String(r.teacherCode || '').trim();
      if (!fullName) {
        invalidRows.push({ row: rowNum, reason: 'Nama guru kosong' });
        continue;
      }
      validRows++;

      let existing = teacherCode ? byCode.get(teacherCode.toLowerCase()) || null : null;
      if (!existing && !teacherCode) {
        const nameMatches = byName.get(fullName.toLowerCase()) || [];
        if (nameMatches.length === 1) existing = nameMatches[0];
      }

      if (existing) {
        matchedIds.add(existing.id);
        if (mode === 'add') {
          toSkipCount++;
        } else {
          toUpdateCount++;
          if (sampleUpdate.length < 10) {
            sampleUpdate.push({
              key: existing.teacherCode || teacherCode || `#${existing.id}`,
              name: fullName,
              extra: 'PIN & riwayat guru tetap aman',
            });
          }
        }
      } else {
        toAddCount++;
        if (sampleAdd.length < 10) {
          sampleAdd.push({
            key: teacherCode || 'Kode otomatis',
            name: fullName,
            extra: r.phone ? String(r.phone) : undefined,
          });
        }
      }
    }

    let toArchiveCount = 0;
    const sampleArchive: ImportPreviewDTO['sampleArchive'] = [];
    if (mode === 'replace_active') {
      for (const t of existingAll) {
        if (t.profileId && adminProfileIds.has(t.profileId)) continue;
        if (t.isActive && !matchedIds.has(t.id)) {
          toArchiveCount++;
          if (sampleArchive.length < 10) {
            sampleArchive.push({
              key: t.teacherCode || `#${t.id}`,
              name: t.fullName,
              extra: 'Akan dinonaktifkan/diarsipkan (riwayat & PIN aman)',
              protected: true,
            });
          }
        }
      }
    }

    const preview: ImportPreviewDTO = {
      mode,
      totalRows: rows.length,
      validRows,
      invalidRows: invalidRows.slice(0, 30),
      toAddCount,
      toUpdateCount,
      toSkipCount,
      toArchiveCount,
      protectedArchiveCount: toArchiveCount,
      sampleAdd,
      sampleUpdate,
      sampleArchive,
    };
    res.json(preview);
  } catch (error) {
    console.error('Teachers import preview error:', error);
    res.status(500).json({ error: 'Gagal membuat pratinjau impor Excel guru.' });
  }
});

bulkRouter.post('/teachers/import/execute', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      return res.status(400).json({ error: 'Tidak ada baris data guru untuk diimpor.' });
    }
    if (rows.length > 1000) {
      return res.status(400).json({ error: 'Maksimal 1.000 baris guru per proses impor.' });
    }

    const modeRaw = String(req.body?.mode || req.body?.duplicateMode || 'add');
    const mode: 'add' | 'update' | 'replace_active' =
      modeRaw === 'replace_active' ? 'replace_active' : modeRaw === 'update' ? 'update' : 'add';

    let backupSnapshotId: number | null = null;
    if (mode === 'replace_active') {
      try {
        const snap = await createAndPersistBackupSnapshot({
          backupType: 'pre_replace_import',
          actorProfileId: req.session!.profileId,
          actorName: req.session!.fullName,
          note: `Cadangan otomatis sebelum ganti daftar aktif guru via Excel (${rows.length} baris)`,
        });
        backupSnapshotId = snap.id;
      } catch (err) {
        console.error('Pre-replace teacher backup failed:', err);
        return res.status(500).json({
          error: 'Gagal membuat cadangan otomatis sebelum mengganti daftar guru aktif. Proses dibatalkan.',
        });
      }
    }

    const adminProfileIds = await getAdminProfileIdSet();
    let imported = 0;
    let updated = 0;
    let skipped = 0;
    let archived = 0;
    const errors: Array<{ row: number; message: string }> = [];
    const profilesToRevoke: number[] = [];

    await db.transaction(async (tx) => {
      const existingTeachers = await tx.select().from(teachers);
      const byCode = new Map<string, (typeof existingTeachers)[number]>();
      const byName = new Map<string, Array<(typeof existingTeachers)[number]>>();
      for (const t of existingTeachers) {
        if (t.teacherCode) byCode.set(t.teacherCode.trim().toLowerCase(), t);
        const nk = t.fullName.trim().toLowerCase();
        const list = byName.get(nk) || [];
        list.push(t);
        byName.set(nk, list);
      }

      const touchedIds = new Set<number>();

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i] || {};
        const rowNum = Number(r.rowNumber || i + 2);
        const fullName = String(r.fullName || '').trim();
        const teacherCode = String(r.teacherCode || '').trim();
        const gender = normalizeGender(r.gender) || 'L';
        const phone = String(r.phone || '').trim();
        const statusStr = String(r.status || 'aktif').trim().toLowerCase();
        const isActive = !(
          statusStr.includes('non') ||
          statusStr === 'tidak' ||
          statusStr === 'false' ||
          statusStr === '0'
        );

        if (!fullName) {
          errors.push({ row: rowNum, message: 'Nama guru kosong.' });
          continue;
        }

        let existing = teacherCode ? byCode.get(teacherCode.toLowerCase()) || null : null;
        if (!existing && !teacherCode) {
          const nameMatches = byName.get(fullName.toLowerCase()) || [];
          if (nameMatches.length === 1) existing = nameMatches[0];
        }

        if (existing) {
          touchedIds.add(existing.id);
          if (mode === 'add') {
            skipped++;
            continue;
          }
          // NEVER overwrite passwordHash, pinSetAt, activatedAt, or active sessions!
          const updatedRow = (
            await tx
              .update(teachers)
              .set({
                fullName,
                title: r.title !== undefined ? String(r.title).trim() : existing.title,
                gender,
                phone: phone || existing.phone || '',
                isActive,
                updatedAt: new Date(),
              })
              .where(eq(teachers.id, existing.id))
              .returning()
          )[0];

          if (existing.profileId && !adminProfileIds.has(existing.profileId)) {
            await tx
              .update(profiles)
              .set({
                fullName: `${fullName}${updatedRow.title ? ', ' + updatedRow.title : ''}`,
                phone: updatedRow.phone || '',
                isActive,
                updatedAt: new Date(),
              })
              .where(eq(profiles.id, existing.profileId));
            if (!isActive) profilesToRevoke.push(existing.profileId);
          }
          if (updatedRow.teacherCode) {
            byCode.set(updatedRow.teacherCode.toLowerCase(), updatedRow);
          }
          updated++;
        } else {
          let finalCode = teacherCode;
          if (!finalCode) {
            let seq = byCode.size + 1;
            while (byCode.has(`gr-${String(seq).padStart(3, '0')}`)) seq++;
            finalCode = `GR-${String(seq).padStart(3, '0')}`;
          }
          const finalUser = `guru_${finalCode.toLowerCase().replace(/[^a-z0-9]/g, '')}_${Date.now().toString(36).slice(-4)}_${i}`;
          const prof = (
            await tx
              .insert(profiles)
              .values({
                username: finalUser,
                email: null,
                passwordHash: null,
                mustChangePin: false,
                fullName: `${fullName}${r.title ? ', ' + String(r.title).trim() : ''}`,
                phone,
                isActive,
                isDemo: false,
              })
              .returning()
          )[0];

          await tx
            .insert(userRoles)
            .values({ profileId: prof.id, role: 'teacher' })
            .onConflictDoNothing();

          const createdTeacher = (
            await tx
              .insert(teachers)
              .values({
                profileId: prof.id,
                fullName,
                title: String(r.title || '').trim(),
                teacherCode: finalCode,
                gender,
                phone,
                email: '',
                username: finalUser,
                isActive,
                allowPinSetup: true,
                isDemo: false,
              })
              .returning()
          )[0];

          touchedIds.add(createdTeacher.id);
          byCode.set(finalCode.toLowerCase(), createdTeacher);
          imported++;
        }
      }

      if (mode === 'replace_active') {
        const toArchive = existingTeachers.filter(
          (t) =>
            t.isActive &&
            !touchedIds.has(t.id) &&
            !(t.profileId && adminProfileIds.has(t.profileId))
        );
        if (toArchive.length > 0) {
          const tIds = toArchive.map((t) => t.id);
          const pIds = toArchive.map((t) => t.profileId).filter((id): id is number => id !== null);
          const now = new Date();
          await tx
            .update(teachers)
            .set({ isActive: false, allowPinSetup: false, updatedAt: now })
            .where(inArray(teachers.id, tIds));
          if (pIds.length > 0) {
            await tx
              .update(profiles)
              .set({ isActive: false, updatedAt: now })
              .where(inArray(profiles.id, pIds));
            profilesToRevoke.push(...pIds);
          }
          archived = toArchive.length;
        }
      }
    });

    for (const pid of profilesToRevoke) {
      await revokeAllProfileSessions(pid);
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'IMPORT_TEACHERS',
      entityType: 'teacher',
      summary: `Impor Excel guru (${mode}): ${imported} baru, ${updated} diperbarui, ${skipped} dilewati, ${archived} diarsipkan${backupSnapshotId ? ` (Snapshot #${backupSnapshotId})` : ''}`,
    });
    await broadcastEvent('data:changed', { entity: 'teacher' });

    res.json({
      mode,
      imported,
      updated,
      skipped,
      archived,
      backupSnapshotId,
      failed: errors.length,
      errors,
    });
  } catch (error) {
    console.error('Teachers import execute error:', error);
    res.status(500).json({ error: 'Gagal mengimpor data guru (transaksi dibatalkan).' });
  }
});
