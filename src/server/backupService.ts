import crypto from 'crypto';
import { desc, eq, inArray } from 'drizzle-orm';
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
  profiles,
  promotionDecisions,
  rankings,
  reportCards,
  reportVersions,
  semesters,
  studentEnrollments,
  students,
  subjects,
  systemBackups,
  teacherAssignments,
  teachers,
  userRoles,
} from '../db/schema.ts';
import { appendBackupHistory, getAppSettings } from './auth.ts';
import type { BackupHistoryEntryDTO, SystemBackupSummaryDTO } from '../shared/types.ts';

export const CURRENT_BACKUP_SCHEMA_VERSION = '1.3';
export const SUPPORTED_BACKUP_VERSIONS = new Set(['1.0', '1.1', '1.2', '1.3']);

export function computeBackupChecksum(payload: Record<string, unknown>): string {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export async function buildFullBackupBundle() {
  // Fetch in small waves (max 3 concurrent queries) so Vercel Serverless / Neon pools never starve
  const [appSettings, yrRows, semRows] = await Promise.all([
    getAppSettings(),
    db.select().from(academicYears),
    db.select().from(semesters),
  ]);
  const [clsRows, subjRows, csRows] = await Promise.all([
    db.select().from(classes),
    db.select().from(subjects),
    db.select().from(classSubjects),
  ]);
  const [catRows, tplRows, stuRows] = await Promise.all([
    db.select().from(gradeCategories),
    db.select().from(competencyTemplates),
    db.select().from(students),
  ]);
  const [enrRows, teaRows, taRows] = await Promise.all([
    db.select().from(studentEnrollments),
    db.select().from(teachers),
    db.select().from(teacherAssignments),
  ]);
  const [hrRows, grdRows, rkRows] = await Promise.all([
    db.select().from(homeroomAssignments),
    db.select().from(grades),
    db.select().from(rankings),
  ]);
  const [ntRows, prRows, rcRows] = await Promise.all([
    db.select().from(homeroomNotes),
    db.select().from(promotionDecisions),
    db.select().from(reportCards),
  ]);
  const [rvRows, safeProfiles, roleRows] = await Promise.all([
    db.select().from(reportVersions),
    db
      .select({
        id: profiles.id,
        username: profiles.username,
        email: profiles.email,
        fullName: profiles.fullName,
        phone: profiles.phone,
        isActive: profiles.isActive,
        isDemo: profiles.isDemo,
      })
      .from(profiles),
    db.select().from(userRoles),
  ]);

  const rolesByProfile = new Map<number, string[]>();
  for (const ur of roleRows) {
    const list = rolesByProfile.get(ur.profileId) || [];
    list.push(ur.role);
    rolesByProfile.set(ur.profileId, list);
  }

  const userDirectory = safeProfiles.map((p) => ({
    ...p,
    roles: rolesByProfile.get(p.id) || [],
  }));

  const dataPayload = {
    settings: appSettings,
    academicYears: yrRows,
    semesters: semRows,
    classes: clsRows,
    subjects: subjRows,
    classSubjects: csRows,
    gradeCategories: catRows,
    competencyTemplates: tplRows,
    students: stuRows,
    studentEnrollments: enrRows,
    teachers: teaRows,
    teacherAssignments: taRows,
    homeroomAssignments: hrRows,
    grades: grdRows,
    rankings: rkRows,
    homeroomNotes: ntRows,
    promotionDecisions: prRows,
    reportCards: rcRows,
    reportVersions: rvRows,
    userDirectory,
  };

  const checksum = computeBackupChecksum(dataPayload);
  const exportedAt = new Date().toISOString();
  const counts = {
    students: stuRows.length,
    teachers: teaRows.length,
    classes: clsRows.length,
    subjects: subjRows.length,
    grades: grdRows.length,
    reportCards: rcRows.length,
    reportVersions: rvRows.length,
  };

  const fullObject = {
    schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
    exportedAt,
    app: 'E-RAPOR PQPS',
    checksum,
    ...dataPayload,
  };

  return {
    schemaVersion: CURRENT_BACKUP_SCHEMA_VERSION,
    exportedAt,
    checksum,
    checksumShort: checksum.slice(0, 12),
    counts,
    dataPayload,
    fullObject,
  };
}

export async function createAndPersistBackupSnapshot(params: {
  backupType: BackupHistoryEntryDTO['type'];
  actorProfileId: number;
  actorName: string;
  note: string;
}) {
  const bundle = await buildFullBackupBundle();
  const payloadJson = JSON.stringify(bundle.fullObject);

  const inserted = (
    await db
      .insert(systemBackups)
      .values({
        backupType: params.backupType,
        actorProfileId: params.actorProfileId,
        actorName: params.actorName,
        schemaVersion: bundle.schemaVersion,
        checksum: bundle.checksum,
        countsJson: JSON.stringify(bundle.counts),
        payloadJson,
        note: params.note,
      })
      .returning({
        id: systemBackups.id,
        createdAt: systemBackups.createdAt,
      })
  )[0];

  if (!inserted?.id) {
    throw new Error('Gagal menyimpan cadangan otomatis ke database sebelum penghapusan.');
  }

  // Keep storage lean: retain latest 30 snapshots in system_backups
  const allSnapIds = await db
    .select({ id: systemBackups.id })
    .from(systemBackups)
    .orderBy(desc(systemBackups.createdAt));
  if (allSnapIds.length > 30) {
    const toPrune = allSnapIds.slice(30).map((r) => r.id);
    if (toPrune.length > 0) {
      await db.delete(systemBackups).where(inArray(systemBackups.id, toPrune));
    }
  }

  await appendBackupHistory(
    {
      type: params.backupType,
      actorName: params.actorName,
      schemaVersion: bundle.schemaVersion,
      checksumShort: bundle.checksumShort,
      counts: bundle.counts,
      note: `${params.note} (Snapshot #${inserted.id})`,
    },
    params.actorProfileId
  );

  return {
    id: inserted.id,
    checksum: bundle.checksum,
    checksumShort: bundle.checksumShort,
    counts: bundle.counts,
    createdAt: inserted.createdAt.toISOString(),
  };
}

export async function listBackupSnapshots(limit = 20): Promise<SystemBackupSummaryDTO[]> {
  const rows = await db
    .select({
      id: systemBackups.id,
      backupType: systemBackups.backupType,
      actorName: systemBackups.actorName,
      schemaVersion: systemBackups.schemaVersion,
      checksum: systemBackups.checksum,
      countsJson: systemBackups.countsJson,
      note: systemBackups.note,
      createdAt: systemBackups.createdAt,
    })
    .from(systemBackups)
    .orderBy(desc(systemBackups.createdAt))
    .limit(limit);

  return rows.map((r) => {
    let counts: Record<string, number> = {};
    try {
      counts = JSON.parse(r.countsJson || '{}');
    } catch {
      counts = {};
    }
    return {
      id: r.id,
      backupType: r.backupType,
      actorName: r.actorName,
      schemaVersion: r.schemaVersion,
      checksumShort: r.checksum.slice(0, 12),
      counts,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

export async function getBackupSnapshotById(id: number) {
  const row = (
    await db.select().from(systemBackups).where(eq(systemBackups.id, id)).limit(1)
  )[0];
  if (!row) return null;
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(row.payloadJson);
  } catch {
    parsed = null;
  }
  return {
    ...row,
    parsed,
  };
}
