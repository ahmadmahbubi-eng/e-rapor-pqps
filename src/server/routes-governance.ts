import { Router } from 'express';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  classes,
  grades,
  profiles,
  reportCards,
  students,
  subjects,
  teachers,
  userRoles,
} from '../db/schema.ts';
import { APP_VERSION } from '../shared/academic.ts';
import {
  type AuthRequest,
  getAppSettings,
  getRecentSafeErrors,
  getSettingMeta,
  hashPassword,
  recordSafeSystemError,
  requireAuth,
  requireRole,
  revokeAllProfileSessions,
  saveAppSettings,
  verifyPassword,
  writeAuditLog,
} from './auth.ts';
import { broadcastEvent } from './realtime.ts';
import type {
  AdminAccountDTO,
  BackupHistoryEntryDTO,
  ReportConfigVersionDTO,
  RoleType,
  SystemHealthDTO,
} from '../shared/types.ts';

export const governanceRouter = Router();

async function verifyActingSuperAdminPassword(profileId: number, currentPassword: string): Promise<boolean> {
  if (!currentPassword) return false;
  const actor = (await db.select().from(profiles).where(eq(profiles.id, profileId)).limit(1))[0];
  if (!actor || !actor.passwordHash) return false;
  return verifyPassword(currentPassword, actor.passwordHash);
}

async function countActiveAdmins(): Promise<number> {
  const rows = await db
    .select({ profileId: userRoles.profileId })
    .from(userRoles)
    .innerJoin(profiles, eq(userRoles.profileId, profiles.id))
    .where(and(inArray(userRoles.role, ['admin', 'super_admin']), eq(profiles.isActive, true)));
  return new Set(rows.map((r) => r.profileId)).size;
}

// ================= SUPER ADMIN GOVERNANCE =================

governanceRouter.get(
  '/super-admin/admins',
  requireAuth,
  requireRole(['super_admin']),
  async (_req, res) => {
    try {
      const adminRoles = await db
        .select()
        .from(userRoles)
        .where(inArray(userRoles.role, ['super_admin', 'admin']));
      const profileIds = Array.from(new Set(adminRoles.map((r) => r.profileId)));
      if (profileIds.length === 0) {
        return res.json({ admins: [], activeSuperAdminCount: 0, recommendedMinimum: 2 });
      }
      const [profRows, allRoleRows] = await Promise.all([
        db
          .select()
          .from(profiles)
          .where(inArray(profiles.id, profileIds))
          .orderBy(asc(profiles.id)),
        db.select().from(userRoles).where(inArray(userRoles.profileId, profileIds)),
      ]);
      const roleMap = new Map<number, RoleType[]>();
      for (const r of allRoleRows) {
        const list = roleMap.get(r.profileId) || [];
        list.push(r.role as RoleType);
        roleMap.set(r.profileId, list);
      }

      const admins: AdminAccountDTO[] = profRows.map((p) => ({
        profileId: p.id,
        username: p.username,
        email: p.email,
        fullName: p.fullName,
        phone: p.phone,
        isActive: p.isActive,
        isDemo: p.isDemo,
        roles: roleMap.get(p.id) || [],
        createdAt: p.createdAt.toISOString(),
      }));

      const activeSuperAdminCount = admins.filter(
        (a) => a.isActive && a.roles.includes('super_admin')
      ).length;

      res.json({
        accounts: admins,
        admins,
        activeSuperAdmins: activeSuperAdminCount,
        activeSuperAdminCount,
        recommendedMinSuperAdmins: 2,
        recommendedMinimum: 2,
      });
    } catch (error) {
      recordSafeSystemError('SUPER_ADMIN_LIST_ERR', 'GET /super-admin/admins');
      console.error('List admin accounts error:', error);
      res.status(500).json({ error: 'Gagal memuat daftar akun pengelola.' });
    }
  }
);

governanceRouter.post(
  '/super-admin/admins',
  requireAuth,
  requireRole(['super_admin']),
  async (req: AuthRequest, res) => {
    try {
      const b = req.body || {};
      const fullName = String(b.fullName || '').trim();
      const username = String(b.username || '').trim().toLowerCase();
      const email = String(b.email || '').trim().toLowerCase() || null;
      const phone = String(b.phone || '').trim() || null;
      const password = String(b.password || '');
      const requestedRole = b.roleLevel || b.role;
      const roleLevel: 'admin' | 'super_admin' = requestedRole === 'admin' ? 'admin' : 'super_admin';
      const currentPassword = String(b.currentPassword || '');
      const reason = String(b.reason || '').trim();

      if (!fullName || fullName.length < 3) {
        return res.status(400).json({ error: 'Nama lengkap pengurus minimal 3 karakter.' });
      }
      if (!username || username.length < 3 || /\s/.test(username)) {
        return res.status(400).json({ error: 'Username personal minimal 3 karakter tanpa spasi.' });
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Format alamat email tidak valid.' });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: 'Kata sandi akun admin baru minimal 8 karakter.' });
      }

      // Promoting / creating a new full Admin requires re-authentication + reason
      if (roleLevel === 'super_admin') {
        if (!(await verifyActingSuperAdminPassword(req.session!.profileId, currentPassword))) {
          return res.status(403).json({
            error: 'Autentikasi ulang gagal. Masukkan kata sandi Admin Anda saat ini untuk menambahkan Admin baru.',
          });
        }
        if (reason.length < 5) {
          return res.status(400).json({
            error: 'Alasan penambahan Admin wajib diisi (minimal 5 karakter) untuk jejak audit.',
          });
        }
      }

      const existing = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(sql`LOWER(${profiles.username}) = ${username}`)
        .limit(1);
      if (existing.length > 0) {
        return res.status(400).json({ error: `Username "${username}" sudah digunakan.` });
      }
      if (email) {
        const dupEmail = await db
          .select({ id: profiles.id })
          .from(profiles)
          .where(sql`LOWER(${profiles.email}) = ${email}`)
          .limit(1);
        if (dupEmail.length > 0) {
          return res.status(400).json({ error: `Email "${email}" sudah terdaftar pada akun lain.` });
        }
      }

      const created = (
        await db
          .insert(profiles)
          .values({
            username,
            email,
            phone,
            fullName,
            passwordHash: hashPassword(password),
            isActive: true,
            isDemo: false,
          })
          .returning()
      )[0];

      await db.insert(userRoles).values({ profileId: created.id, role: 'admin' }).onConflictDoNothing();
      if (roleLevel === 'super_admin') {
        await db
          .insert(userRoles)
          .values({ profileId: created.id, role: 'super_admin' })
          .onConflictDoNothing();
      }

      await writeAuditLog({
        session: req.session!,
        activeRole: req.activeRole,
        action: roleLevel === 'super_admin' ? 'CREATE_SUPER_ADMIN' : 'CREATE_ADMIN',
        entityType: 'profile',
        entityId: created.id,
        summary: `Membuat akun ${roleLevel === 'super_admin' ? 'Super Admin' : 'Admin Operasional'} baru: ${fullName} (${username})`,
        reason,
      });

      res.status(201).json({
        ok: true,
        profileId: created.id,
        roles: roleLevel === 'super_admin' ? ['super_admin', 'admin'] : ['admin'],
      });
    } catch (error) {
      recordSafeSystemError('SUPER_ADMIN_CREATE_ERR', 'POST /super-admin/admins');
      console.error('Create admin error:', error);
      res.status(500).json({ error: 'Gagal membuat akun pengelola baru.' });
    }
  }
);

governanceRouter.patch(
  '/super-admin/admins/:profileId',
  requireAuth,
  requireRole(['super_admin']),
  async (req: AuthRequest, res) => {
    try {
      const targetId = Number(req.params.profileId);
      if (!targetId) return res.status(400).json({ error: 'ID akun tidak valid.' });

      const target = (await db.select().from(profiles).where(eq(profiles.id, targetId)).limit(1))[0];
      if (!target) return res.status(404).json({ error: 'Akun pengelola tidak ditemukan.' });

      const targetRolesRows = await db
        .select()
        .from(userRoles)
        .where(eq(userRoles.profileId, targetId));
      const targetRoles = targetRolesRows.map((r) => r.role as RoleType);
      const currentlySuper = targetRoles.includes('super_admin');

      const b = req.body || {};
      const nextIsActive = b.isActive !== undefined ? Boolean(b.isActive) : target.isActive;
      const nextRoleLevel: 'admin' | 'super_admin' | undefined =
        b.roleLevel === 'super_admin' || b.roleLevel === 'admin' ? b.roleLevel : undefined;
      const newPassword = String(b.newPassword || '').trim();
      const currentPassword = String(b.currentPassword || '');
      const reason = String(b.reason || '').trim();

      const changingSuperStatus =
        (nextRoleLevel !== undefined && (nextRoleLevel === 'super_admin') !== currentlySuper) ||
        (currentlySuper && !nextIsActive);

      // Hard safeguard: NEVER disable the last active Admin
      if (!nextIsActive) {
        const activeAdmins = await countActiveAdmins();
        if (activeAdmins <= 1) {
          return res.status(400).json({
            error:
              'Tidak dapat menonaktifkan Admin terakhir yang aktif. Tambahkan minimal 1 Admin lain terlebih dahulu.',
          });
        }
      }

      if (changingSuperStatus) {
        if (!(await verifyActingSuperAdminPassword(req.session!.profileId, currentPassword))) {
          return res.status(403).json({
            error:
              'Autentikasi ulang gagal. Masukkan kata sandi Super Admin Anda saat ini untuk mengubah status/peran Super Admin.',
          });
        }
        if (reason.length < 5) {
          return res.status(400).json({
            error: 'Alasan perubahan hak akses Super Admin wajib diisi (minimal 5 karakter).',
          });
        }
      }

      const profileUpdates: Partial<typeof profiles.$inferInsert> = {
        isActive: nextIsActive,
        updatedAt: new Date(),
      };
      if (b.fullName && String(b.fullName).trim().length >= 3) {
        profileUpdates.fullName = String(b.fullName).trim();
      }
      if (b.email !== undefined) {
        const nextEmail = String(b.email || '').trim().toLowerCase() || null;
        if (nextEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
          return res.status(400).json({ error: 'Format alamat email tidak valid.' });
        }
        if (nextEmail) {
          const dupEmail = await db
            .select({ id: profiles.id })
            .from(profiles)
            .where(and(sql`LOWER(${profiles.email}) = ${nextEmail}`, ne(profiles.id, targetId)))
            .limit(1);
          if (dupEmail.length > 0) {
            return res.status(400).json({ error: `Email "${nextEmail}" sudah terdaftar pada akun lain.` });
          }
        }
        profileUpdates.email = nextEmail;
      }
      if (b.phone !== undefined) {
        profileUpdates.phone = String(b.phone || '').trim() || null;
      }
      if (newPassword) {
        if (newPassword.length < 8) {
          return res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
        }
        profileUpdates.passwordHash = hashPassword(newPassword);
      }

      await db.update(profiles).set(profileUpdates).where(eq(profiles.id, targetId));
      if (!nextIsActive || newPassword) {
        await revokeAllProfileSessions(targetId);
      }

      if (nextRoleLevel === 'super_admin' && !currentlySuper) {
        await db
          .insert(userRoles)
          .values({ profileId: targetId, role: 'super_admin' })
          .onConflictDoNothing();
        await db
          .insert(userRoles)
          .values({ profileId: targetId, role: 'admin' })
          .onConflictDoNothing();
      } else if (nextRoleLevel === 'admin' && currentlySuper) {
        await db
          .delete(userRoles)
          .where(and(eq(userRoles.profileId, targetId), eq(userRoles.role, 'super_admin')));
        await db
          .insert(userRoles)
          .values({ profileId: targetId, role: 'admin' })
          .onConflictDoNothing();
      }

      await writeAuditLog({
        session: req.session!,
        activeRole: req.activeRole,
        action: changingSuperStatus ? 'CHANGE_SUPER_ADMIN_ACCESS' : 'UPDATE_ADMIN_ACCOUNT',
        entityType: 'profile',
        entityId: targetId,
        summary: `Memperbarui akun pengelola ${target.fullName} (aktif=${nextIsActive}, peran=${nextRoleLevel || (currentlySuper ? 'super_admin' : 'admin')}${newPassword ? ', sandi direset' : ''})`,
        oldValue: { isActive: target.isActive, roles: targetRoles },
        newValue: { isActive: nextIsActive, roleLevel: nextRoleLevel || (currentlySuper ? 'super_admin' : 'admin') },
        reason,
      });

      res.json({ ok: true });
    } catch (error) {
      recordSafeSystemError('SUPER_ADMIN_UPDATE_ERR', 'PATCH /super-admin/admins');
      console.error('Update admin account error:', error);
      res.status(500).json({ error: 'Gagal memperbarui akun pengelola.' });
    }
  }
);

// ================= REPORT CONFIG VERSION HISTORY =================

governanceRouter.get(
  '/settings/report-versions',
  requireAuth,
  requireRole(['admin']),
  async (_req, res) => {
    try {
      const versions = await getSettingMeta<ReportConfigVersionDTO[]>('report_config_versions', []);
      res.json(versions);
    } catch (error) {
      console.error('Get report config versions error:', error);
      res.status(500).json({ error: 'Gagal memuat riwayat versi konfigurasi rapor.' });
    }
  }
);

governanceRouter.post(
  '/settings/report-versions/:version/restore',
  requireAuth,
  requireRole(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const targetVer = Number(req.params.version);
      const versions = await getSettingMeta<ReportConfigVersionDTO[]>('report_config_versions', []);
      const found = versions.find((v) => v.version === targetVer);
      if (!found) {
        return res.status(404).json({ error: 'Versi konfigurasi rapor tidak ditemukan.' });
      }
      const saved = await saveAppSettings(found.snapshot, req.session!.profileId, req.session!.fullName);
      await writeAuditLog({
        session: req.session!,
        activeRole: req.activeRole,
        action: 'RESTORE_REPORT_CONFIG_VERSION',
        entityType: 'settings',
        entityId: targetVer,
        summary: `Mengembalikan konfigurasi format rapor ke versi #${targetVer}`,
      });
      await broadcastEvent('settings:updated', { entity: 'settings' });
      res.json({ ok: true, settings: saved });
    } catch (error) {
      console.error('Restore report config version error:', error);
      res.status(500).json({ error: 'Gagal memulihkan versi konfigurasi rapor.' });
    }
  }
);

// ================= BACKUP HISTORY (SUPER ADMIN) =================

governanceRouter.get(
  '/backup/history',
  requireAuth,
  requireRole(['super_admin']),
  async (_req, res) => {
    try {
      const [history, lastBackupAt] = await Promise.all([
        getSettingMeta<BackupHistoryEntryDTO[]>('backup_history', []),
        getSettingMeta<string | null>('last_backup_at', null),
      ]);
      res.json({ lastBackupAt, history });
    } catch (error) {
      console.error('Get backup history error:', error);
      res.status(500).json({ error: 'Gagal memuat riwayat backup.' });
    }
  }
);

// ================= SYSTEM HEALTH & SANITIZED DIAGNOSTICS (SUPER ADMIN) =================

governanceRouter.get(
  '/system/health-details',
  requireAuth,
  requireRole(['super_admin']),
  async (_req, res) => {
    const started = Date.now();
    let dbOk = false;
    let tableCount = 0;
    try {
      const tblRes = await db.execute(
        sql`SELECT COUNT(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public'`
      );
      tableCount = Number((tblRes.rows?.[0] as { cnt?: number } | undefined)?.cnt || 0);
      dbOk = true;
    } catch {
      recordSafeSystemError('DB_PING_FAILED', 'GET /system/health-details');
      dbOk = false;
    }
    const latencyMs = Date.now() - started;

    try {
      const [
        stuCountRes,
        teaCountRes,
        clsCountRes,
        subjCountRes,
        rcCountRes,
        grdCountRes,
        roleRows,
        lastBackupAt,
        backupHistory,
        appSettings,
      ] = await Promise.all([
        db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(students)
          .where(eq(students.status, 'active')),
        db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(teachers)
          .where(eq(teachers.isActive, true)),
        db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(classes)
          .where(eq(classes.isActive, true)),
        db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(subjects)
          .where(eq(subjects.isActive, true)),
        db
          .select({
            total: sql<number>`count(*)::int`,
            finalized: sql<number>`count(*) filter (where ${reportCards.isLocked} = true)::int`,
          })
          .from(reportCards),
        db.select({ cnt: sql<number>`count(*)::int` }).from(grades),
        db
          .select({ role: userRoles.role, profileId: userRoles.profileId, isActive: profiles.isActive })
          .from(userRoles)
          .innerJoin(profiles, eq(userRoles.profileId, profiles.id))
          .where(inArray(userRoles.role, ['admin', 'super_admin'])),
        getSettingMeta<string | null>('last_backup_at', null),
        getSettingMeta<BackupHistoryEntryDTO[]>('backup_history', []),
        getAppSettings(),
      ]);

      const activeSuperIds = new Set(
        roleRows.filter((r) => r.isActive && r.role === 'super_admin').map((r) => r.profileId)
      );
      const activeAdminIds = new Set(
        roleRows
          .filter((r) => r.isActive && (r.role === 'admin' || r.role === 'super_admin'))
          .map((r) => r.profileId)
      );

      const lowDataMode = appSettings.lowDataMode !== false;
      const supabaseConfigured = Boolean(
        process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY
      );
      const syncMode: 'manual' | 'supabase' | 'websocket' | 'polling' = lowDataMode
        ? 'manual'
        : supabaseConfigured
          ? 'supabase'
          : process.env.VERCEL === '1'
            ? 'polling'
            : 'websocket';

      const payload: SystemHealthDTO = {
        appVersion: APP_VERSION,
        checkedAt: new Date().toISOString(),
        runtime: process.env.VERCEL === '1' ? 'vercel-serverless' : 'node-server',
        database: {
          status: dbOk ? 'ok' : 'error',
          latencyMs,
          tableCount,
        },
        api: {
          status: 'ok',
          nodeVersion: process.version,
        },
        sync: {
          mode: syncMode,
          configured: true,
        },
        auth: {
          mode: 'scrypt-hmac-cookie',
          activeSuperAdmins: activeSuperIds.size,
          activeAdmins: activeAdminIds.size,
          recommendedSuperAdminsMin: 2,
        },
        storage: {
          mode: 'postgresql-inline-assets',
          note: 'Logo, tanda tangan, dan stempel disimpan terkompresi di database settings (tidak bergantung storage berbayar tambahan).',
        },
        backup: {
          lastBackupAt,
          historyCount: backupHistory.length,
        },
        counts: {
          activeStudents: Number(stuCountRes[0]?.cnt || 0),
          activeTeachers: Number(teaCountRes[0]?.cnt || 0),
          activeClasses: Number(clsCountRes[0]?.cnt || 0),
          activeSubjects: Number(subjCountRes[0]?.cnt || 0),
          totalReports: Number(rcCountRes[0]?.total || 0),
          finalizedReports: Number(rcCountRes[0]?.finalized || 0),
          totalGrades: Number(grdCountRes[0]?.cnt || 0),
        },
        recentSafeErrors: getRecentSafeErrors(),
      };

      res.json(payload);
    } catch (error) {
      recordSafeSystemError('HEALTH_AGGREGATE_ERR', 'GET /system/health-details');
      console.error('System health error:', error);
      res.status(500).json({ error: 'Gagal memeriksa status kesehatan sistem.' });
    }
  }
);
