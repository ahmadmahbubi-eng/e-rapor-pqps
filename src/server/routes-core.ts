import { Router } from 'express';
import { and, asc, desc, eq, gt, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  academicYears,
  classes,
  classSubjects,
  competencyTemplates,
  gradeCategories,
  grades,
  homeroomAssignments,
  profiles,
  rankings,
  reportCards,
  semesters,
  studentEnrollments,
  students,
  subjects,
  teacherActivationCodes,
  teacherAssignments,
  teachers,
  userRoles,
  userSessions,
} from '../db/schema.ts';
import {
  getDisplayOfficialRank,
  getGenderGroupLabel,
  getGenderGroupShort,
  getStudentNis,
  getUniqueSortedGradeCategories,
  isCombinedClassName,
  normalizeClassGenderGroup,
} from '../shared/academic.ts';
import {
  type AuthRequest,
  buildUserSession,
  clearSessionCookie,
  createServerSession,
  ensureSuperAdminMigration,
  extractSessionCookie,
  generateActivationCode,
  getAppSettings,
  getSettingMeta,
  hashActivationCode,
  hashPassword,
  invalidateSessionCache,
  isSessionAdmin,
  requireAuth,
  requireRole,
  revokeAllProfileSessions,
  revokeSessionById,
  setSessionCookie,
  setSettingMeta,
  verifyBootstrapToken,
  verifyPassword,
  verifySessionToken,
  writeAuditLog,
} from './auth.ts';
import {
  getDashboardCache,
  getReferenceCache,
  invalidateReferenceCache,
  setDashboardCache,
  setReferenceCache,
} from './cache.ts';
import { ensureCoreSetup, OFFICIAL_ADMIN_BOOTSTRAPPED_KEY, OFFICIAL_ADMIN_DEFAULTS } from './seed.ts';
import {
  getCompetencyTemplatesCached,
  getGradeCategoriesCached,
  recalculateClassAutoRankings,
  resolveDefaultSubjectIdsForNewClass,
} from './helpers.ts';
import { broadcastEvent, getAllowedRealtimeConfigForSession } from './realtime.ts';
import type {
  ClassGenderGroup,
  DashboardDataDTO,
  PublicTeacherPickerItem,
  RoleType,
  TeacherAccountStatus,
} from '../shared/types.ts';

export const coreRouter = Router();

// Helper: ensure an active academic year exists when importing into a brand-new empty DB
async function ensureActiveAcademicYearForImport(preferredYearName?: string) {
  let activeYear = (
    await db.select().from(academicYears).where(eq(academicYears.isActive, true)).limit(1)
  )[0];
  if (activeYear) return activeYear;

  const existingAny = (
    await db.select().from(academicYears).orderBy(desc(academicYears.name)).limit(1)
  )[0];
  if (existingAny) {
    await db.update(academicYears).set({ isActive: true }).where(eq(academicYears.id, existingAny.id));
    return { ...existingAny, isActive: true };
  }

  const now = new Date();
  const y = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
  const name = (preferredYearName || '').trim() || `${y}/${y + 1}`;
  const appSettings = await getAppSettings();
  const created = (
    await db
      .insert(academicYears)
      .values({
        name,
        isActive: true,
        startDate: `${y}-07-14`,
        endDate: `${y + 1}-06-20`,
        isDemo: false,
      })
      .returning()
  )[0];

  await db.insert(semesters).values([
    {
      academicYearId: created.id,
      number: 1,
      name: 'Ganjil (Satu)',
      isActive: true,
      isGradingOpen: true,
      reportDate: `20 Desember ${y}`,
      reportPlace: appSettings.institutionName,
      isDemo: false,
    },
    {
      academicYearId: created.id,
      number: 2,
      name: 'Genap (Dua)',
      isActive: false,
      isGradingOpen: true,
      reportDate: `20 Juni ${y + 1}`,
      reportPlace: appSettings.institutionName,
      isDemo: false,
    },
  ]);

  return created;
}

function normalizeGender(raw: unknown): 'L' | 'P' | null {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (
    s === 'l' ||
    s === 'lk' ||
    s === 'laki' ||
    s === 'laki-laki' ||
    s === 'laki laki' ||
    s === 'putra' ||
    s === 'ikhwan' ||
    s === 'pria' ||
    s === 'male' ||
    s === 'm' ||
    s === 'santri laki-laki'
  ) {
    return 'L';
  }
  if (
    s === 'p' ||
    s === 'pr' ||
    s === 'perempuan' ||
    s === 'putri' ||
    s === 'akhwat' ||
    s === 'wanita' ||
    s === 'female' ||
    s === 'f' ||
    s === 'santri perempuan'
  ) {
    return 'P';
  }
  return null;
}

function normalizeYesNo(raw: unknown): boolean {
  const s = String(raw || '').trim().toLowerCase();
  return s === 'ya' || s === 'yes' || s === 'y' || s === 'true' || s === '1' || s === 'wali' || s === 'wali kelas';
}

// Public status & branding (for login page — zero demo mode exposure)
coreRouter.get('/public/bootstrap', async (_req, res) => {
  try {
    const cached = getReferenceCache<Record<string, unknown>>('public_bootstrap');
    if (cached) {
      return res.json(cached);
    }

    await ensureCoreSetup();
    const [appSettings, adminRows] = await Promise.all([
      getAppSettings(),
      db
        .select({ profileId: userRoles.profileId })
        .from(userRoles)
        .where(inArray(userRoles.role, ['super_admin', 'admin']))
        .limit(1),
    ]);

    const payload = {
      connected: true,
      hasAdmin: adminRows.length > 0,
      hasDemoData: false,
      requiresBootstrapToken: Boolean((process.env.ADMIN_BOOTSTRAP_TOKEN || '').trim()),
      settings: {
        appName: appSettings.appName,
        institutionName: appSettings.institutionName,
        motto: appSettings.motto,
        address: appSettings.address,
        primaryColor: appSettings.primaryColor,
        accentColor: appSettings.accentColor,
        logoUrl: appSettings.logoUrl,
      },
    };
    if (payload.hasAdmin) {
      setReferenceCache('public_bootstrap', payload, 60_000);
    }
    res.json(payload);
  } catch (error) {
    console.error('Bootstrap check failed:', error);
    res.status(503).json({
      connected: false,
      error: 'Database belum siap atau tidak dapat dihubungi. Periksa konfigurasi database.',
    });
  }
});

// Public minimal active teacher list for teacher name-picker login (ZERO phone/email/address/PIN!)
coreRouter.get('/public/teachers', async (_req, res) => {
  try {
    const cached = getReferenceCache<{
      teachers: PublicTeacherPickerItem[];
      activationOpen: boolean;
    }>('public_teachers');
    if (cached) {
      return res.json(cached);
    }

    await ensureCoreSetup();
    const now = new Date();
    const [appSettings, activeTeachers, activeCodes] = await Promise.all([
      getAppSettings(),
      db
        .select({
          id: teachers.id,
          fullName: teachers.fullName,
          title: teachers.title,
          teacherCode: teachers.teacherCode,
          profileId: teachers.profileId,
          allowPinSetup: teachers.allowPinSetup,
        })
        .from(teachers)
        .where(eq(teachers.isActive, true))
        .orderBy(asc(teachers.fullName)),
      db
        .selectDistinct({ teacherId: teacherActivationCodes.teacherId })
        .from(teacherActivationCodes)
        .where(
          and(
            isNull(teacherActivationCodes.usedAt),
            gt(teacherActivationCodes.expiresAt, now)
          )
        ),
    ]);

    const activationOpen = appSettings.teacherPinActivationOpen !== false;

    const profIds = activeTeachers
      .map((t) => t.profileId)
      .filter((id): id is number => id !== null);
    const profRows =
      profIds.length > 0
        ? await db
            .select({
              id: profiles.id,
              hasPin: sql<boolean>`(${profiles.passwordHash} IS NOT NULL AND ${profiles.passwordHash} <> '')`,
              mustChangePin: profiles.mustChangePin,
              isActive: profiles.isActive,
            })
            .from(profiles)
            .where(inArray(profiles.id, profIds))
        : [];
    const profMap = new Map(profRows.map((p) => [p.id, p]));
    const pendingCodeTeacherIds = new Set(activeCodes.map((c) => c.teacherId));

    const items: PublicTeacherPickerItem[] = activeTeachers
      .filter((t) => {
        if (!t.profileId) return true;
        const p = profMap.get(t.profileId);
        return !p || p.isActive;
      })
      .map((t) => {
        const p = t.profileId ? profMap.get(t.profileId) : null;
        const hasPin = Boolean(p?.hasPin);
        const allowPinSetup = Boolean(t.allowPinSetup);
        return {
          id: t.id,
          fullName: t.fullName,
          title: t.title || '',
          teacherCode: t.teacherCode || null,
          hasPin,
          mustChangePin: Boolean(p?.mustChangePin),
          allowPinSetup,
          canCreatePin: !hasPin && (activationOpen || allowPinSetup),
          hasPendingActivationCode: pendingCodeTeacherIds.has(t.id),
        };
      });

    const payload = { teachers: items, activationOpen };
    setReferenceCache('public_teachers', payload, 30_000);
    res.json(payload);
  } catch (error) {
    console.error('Public teacher picker error:', error);
    res.status(500).json({ error: 'Gagal memuat daftar guru.' });
  }
});

// Rate limiter for login / PIN / activation attempts
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const MAX_FAILED_LOGINS = 12;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

function checkLoginRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) return true;
  return entry.count < MAX_FAILED_LOGINS;
}

function recordFailedLogin(key: string) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count++;
  }
}

function clearFailedLogin(key: string) {
  loginAttempts.delete(key);
}

// Admin username/email + password login
coreRouter.post('/auth/login', async (req, res) => {
  try {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const rateKey = `admin:${clientIp}`;
    if (!checkLoginRateLimit(rateKey)) {
      return res.status(429).json({
        error: 'Terlalu banyak percobaan masuk gagal. Silakan tunggu 15 menit lalu coba lagi.',
      });
    }

    await ensureCoreSetup();
    await ensureSuperAdminMigration();
    const identity = String(req.body?.identity || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const rememberDevice = req.body?.rememberDevice !== false;

    if (!identity || !password) {
      return res.status(400).json({ error: 'Nama pengguna/email dan kata sandi wajib diisi.' });
    }

    const allProfiles = await db.select().from(profiles);
    const match = allProfiles.find(
      (p) =>
        (p.username && p.username.toLowerCase() === identity) ||
        (p.email && p.email.toLowerCase() === identity)
    );

    if (!match || !verifyPassword(password, match.passwordHash)) {
      recordFailedLogin(rateKey);
      return res.status(401).json({ error: 'Nama pengguna atau kata sandi tidak sesuai.' });
    }
    if (!match.isActive) {
      return res.status(403).json({ error: 'Akun Anda dinonaktifkan. Hubungi Admin pondok.' });
    }

    const session = await buildUserSession(match.id, { bypassCache: true });
    if (!session) {
      return res.status(403).json({ error: 'Gagal memuat hak akses akun.' });
    }

    clearFailedLogin(rateKey);
    await db
      .update(profiles)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(profiles.id, match.id));

    const appSettings = await getAppSettings();
    const srvSess = await createServerSession({
      profileId: match.id,
      roleScope: isSessionAdmin(session) ? 'admin' : 'teacher',
      rememberDevice,
      userAgent: req.headers['user-agent'] || '',
      durationDays: appSettings.sessionDurationDays || 30,
    });
    setSessionCookie(res, srvSess.token, {
      rememberDevice: srvSess.rememberDevice,
      maxAgeSeconds: srvSess.maxAgeSeconds,
    });

    res.json({ token: srvSess.token, session });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat proses masuk.' });
  }
});

// Teacher direct first-time 6-digit PIN setup (NO activation code / NO WhatsApp required)
// Atomic SQL transaction prevents concurrent claim of the same teacher account!
coreRouter.post('/auth/teacher/setup-pin', async (req, res) => {
  try {
    await ensureCoreSetup();
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const teacherId = Number(req.body?.teacherId || 0);
    const pin = String(req.body?.pin || '').trim();
    const confirmPin = String(req.body?.confirmPin || '').trim();
    const rememberDevice = req.body?.rememberDevice !== false;

    const rateKey = `tsetup:${clientIp}:${teacherId}`;
    if (!checkLoginRateLimit(rateKey)) {
      return res.status(429).json({
        error: 'Terlalu banyak percobaan pembuatan PIN. Silakan tunggu 15 menit lalu coba lagi.',
      });
    }

    if (!teacherId) {
      return res.status(400).json({ error: 'Pilih nama guru terlebih dahulu.' });
    }
    if (!/^\d{6}$/.test(pin)) {
      return res.status(400).json({ error: 'PIN guru wajib terdiri dari tepat 6 angka (0-9).' });
    }
    if (pin !== confirmPin) {
      return res.status(400).json({ error: 'Konfirmasi PIN tidak sama. Periksa kembali.' });
    }

    const appSettings = await getAppSettings();
    const activationOpen = appSettings.teacherPinActivationOpen !== false;
    const now = new Date();
    const hashedPin = hashPassword(pin);

    let resultProfileId = 0;
    let teacherFullName = '';

    try {
      await db.transaction(async (tx) => {
        // Row-level lock on teacher prevents concurrent race condition
        const lockedRes = await tx.execute(
          sql`SELECT id, profile_id, full_name, title, username, email, phone, is_active, allow_pin_setup
              FROM teachers WHERE id = ${teacherId} FOR UPDATE`
        );
        const tRow = lockedRes.rows[0] as
          | {
              id: number;
              profile_id: number | null;
              full_name: string;
              title: string | null;
              username: string | null;
              email: string | null;
              phone: string | null;
              is_active: boolean;
              allow_pin_setup: boolean;
            }
          | undefined;

        if (!tRow || !tRow.is_active) {
          throw new Error('TEACHER_INACTIVE');
        }

        teacherFullName = tRow.full_name;
        let profileId = tRow.profile_id;

        if (profileId) {
          const preCheck = (
            await tx
              .select({ isActive: profiles.isActive, passwordHash: profiles.passwordHash })
              .from(profiles)
              .where(eq(profiles.id, profileId))
              .limit(1)
          )[0];
          if (!preCheck || !preCheck.isActive) {
            throw new Error('TEACHER_INACTIVE');
          }
          if (preCheck.passwordHash) {
            throw new Error('ALREADY_HAS_PIN');
          }
        }

        if (!activationOpen && !tRow.allow_pin_setup) {
          throw new Error('ACTIVATION_CLOSED');
        }

        if (!profileId) {
          const createdProf = (
            await tx
              .insert(profiles)
              .values({
                username: tRow.username || `guru_${tRow.id}_${Date.now().toString(36)}`,
                email: tRow.email || null,
                passwordHash: hashedPin,
                fullName: `${tRow.full_name}${tRow.title ? ', ' + tRow.title : ''}`,
                phone: tRow.phone || null,
                isActive: true,
                mustChangePin: false,
                pinSetAt: now,
                activatedAt: now,
                lastLoginAt: now,
                isDemo: false,
              })
              .returning()
          )[0];
          profileId = createdProf.id;
          await tx
            .update(teachers)
            .set({ profileId, username: createdProf.username, allowPinSetup: false, updatedAt: now })
            .where(eq(teachers.id, tRow.id));
        } else {
          // Atomic conditional update: ONLY succeeds if password_hash IS NULL and profile is active
          const updatedProf = await tx
            .update(profiles)
            .set({
              passwordHash: hashedPin,
              isActive: true,
              mustChangePin: false,
              pinSetAt: now,
              activatedAt: now,
              lastLoginAt: now,
              updatedAt: now,
            })
            .where(
              and(
                eq(profiles.id, profileId),
                eq(profiles.isActive, true),
                isNull(profiles.passwordHash)
              )
            )
            .returning({ id: profiles.id });

          if (updatedProf.length === 0) {
            const checkProf = (
              await tx
                .select({ isActive: profiles.isActive, passwordHash: profiles.passwordHash })
                .from(profiles)
                .where(eq(profiles.id, profileId))
                .limit(1)
            )[0];
            if (!checkProf || !checkProf.isActive) {
              throw new Error('TEACHER_INACTIVE');
            }
            throw new Error('ALREADY_HAS_PIN');
          }

          await tx
            .update(teachers)
            .set({ allowPinSetup: false, updatedAt: now })
            .where(eq(teachers.id, tRow.id));
        }

        await tx
          .insert(userRoles)
          .values({ profileId, role: 'teacher' })
          .onConflictDoNothing();

        resultProfileId = profileId;
      });
    } catch (txErr) {
      const code = txErr instanceof Error ? txErr.message : '';
      if (code === 'TEACHER_INACTIVE') {
        recordFailedLogin(rateKey);
        return res.status(403).json({
          error: 'Akun guru tidak ditemukan atau sudah dinonaktifkan. Hubungi Admin pondok.',
        });
      }
      if (code === 'ACTIVATION_CLOSED') {
        return res.status(403).json({
          error: 'Masa pembuatan PIN guru sedang ditutup oleh Admin. Hubungi Admin untuk membukanya.',
        });
      }
      if (code === 'ALREADY_HAS_PIN') {
        recordFailedLogin(rateKey);
        return res.status(409).json({
          error: 'Akun guru ini sudah memiliki PIN. Silakan masuk dengan PIN Anda atau hubungi Admin jika lupa PIN.',
        });
      }
      throw txErr;
    }

    await revokeAllProfileSessions(resultProfileId);
    clearFailedLogin(rateKey);

    const session = await buildUserSession(resultProfileId, { bypassCache: true });
    if (!session) {
      return res.status(403).json({ error: 'Gagal memuat sesi guru setelah membuat PIN.' });
    }

    const srvSess = await createServerSession({
      profileId: resultProfileId,
      roleScope: 'teacher',
      rememberDevice,
      userAgent: req.headers['user-agent'] || '',
      durationDays: appSettings.sessionDurationDays || 30,
    });
    setSessionCookie(res, srvSess.token, {
      rememberDevice: srvSess.rememberDevice,
      maxAgeSeconds: srvSess.maxAgeSeconds,
    });

    await writeAuditLog({
      session,
      activeRole: 'teacher',
      action: 'TEACHER_ACTIVATE_PIN',
      entityType: 'teacher',
      entityId: teacherId,
      summary: `Guru ${teacherFullName} berhasil membuat PIN pribadi 6 angka dan mengaktifkan akun`,
    });
    await broadcastEvent('data:changed', { entity: 'teacher' });

    res.json({ token: srvSess.token, session });
  } catch (error) {
    console.error('Teacher direct PIN setup error:', error);
    res.status(500).json({ error: 'Gagal menyimpan PIN guru.' });
  }
});

// Legacy endpoint kept compatible for older clients (delegates cleanly when no activation code required)
coreRouter.post('/auth/teacher/activate', async (req, res) => {
  try {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const teacherId = Number(req.body?.teacherId || 0);
    const activationCode = String(req.body?.activationCode || '').trim();
    const pin = String(req.body?.pin || '').trim();
    const confirmPin = String(req.body?.confirmPin || '').trim();
    const rememberDevice = req.body?.rememberDevice !== false;

    const rateKey = `tact:${clientIp}:${teacherId}`;
    if (!checkLoginRateLimit(rateKey)) {
      return res.status(429).json({
        error: 'Terlalu banyak percobaan aktivasi gagal. Silakan tunggu 15 menit lalu coba lagi.',
      });
    }

    if (!teacherId) return res.status(400).json({ error: 'Pilih nama guru terlebih dahulu.' });
    if (!/^\d{6}$/.test(pin) && pin.length < 6) {
      return res.status(400).json({ error: 'PIN pribadi wajib terdiri dari 6 angka.' });
    }
    if (pin !== confirmPin) {
      return res.status(400).json({ error: 'Konfirmasi PIN tidak sama.' });
    }

    const teacher = (await db.select().from(teachers).where(eq(teachers.id, teacherId)).limit(1))[0];
    if (!teacher || !teacher.isActive) {
      return res.status(403).json({ error: 'Data guru tidak ditemukan atau sudah dinonaktifkan.' });
    }

    const now = new Date();
    if (activationCode) {
      const hashedInput = hashActivationCode(activationCode);
      const codeRows = await db
        .select()
        .from(teacherActivationCodes)
        .where(
          and(
            eq(teacherActivationCodes.teacherId, teacher.id),
            eq(teacherActivationCodes.codeHash, hashedInput),
            isNull(teacherActivationCodes.usedAt),
            gt(teacherActivationCodes.expiresAt, now)
          )
        )
        .limit(1);
      const matchedCode = codeRows[0];
      if (!matchedCode) {
        recordFailedLogin(rateKey);
        return res.status(401).json({
          error: 'Kode aktivasi tidak valid, sudah dipakai, atau kedaluwarsa.',
        });
      }
      await db
        .update(teacherActivationCodes)
        .set({ usedAt: now })
        .where(eq(teacherActivationCodes.id, matchedCode.id));
    } else {
      const appSettings = await getAppSettings();
      if (appSettings.teacherPinActivationOpen === false && !teacher.allowPinSetup) {
        return res.status(403).json({
          error: 'Masa pembuatan PIN guru sedang ditutup oleh Admin.',
        });
      }
    }

    let profileId = teacher.profileId;
    if (!profileId) {
      const createdProf = (
        await db
          .insert(profiles)
          .values({
            username: teacher.username || `guru_${teacher.id}_${Date.now().toString(36)}`,
            email: teacher.email || null,
            passwordHash: hashPassword(pin),
            fullName: `${teacher.fullName}${teacher.title ? ', ' + teacher.title : ''}`,
            phone: teacher.phone || null,
            isActive: true,
            mustChangePin: false,
            pinSetAt: now,
            activatedAt: now,
            lastLoginAt: now,
            isDemo: false,
          })
          .returning()
      )[0];
      profileId = createdProf.id;
      await db
        .update(teachers)
        .set({ profileId, username: createdProf.username, allowPinSetup: false, updatedAt: now })
        .where(eq(teachers.id, teacher.id));
      await db
        .insert(userRoles)
        .values({ profileId, role: 'teacher' })
        .onConflictDoNothing();
    } else {
      const updated = await db
        .update(profiles)
        .set({
          passwordHash: hashPassword(pin),
          isActive: true,
          mustChangePin: false,
          pinSetAt: now,
          activatedAt: now,
          lastLoginAt: now,
          updatedAt: now,
        })
        .where(and(eq(profiles.id, profileId), isNull(profiles.passwordHash)))
        .returning({ id: profiles.id });
      if (updated.length === 0) {
        return res.status(409).json({
          error: 'Akun guru ini sudah memiliki PIN. Gunakan PIN Anda atau hubungi Admin jika lupa PIN.',
        });
      }
      await db
        .update(teachers)
        .set({ allowPinSetup: false, updatedAt: now })
        .where(eq(teachers.id, teacher.id));
      await db
        .insert(userRoles)
        .values({ profileId, role: 'teacher' })
        .onConflictDoNothing();
    }

    await revokeAllProfileSessions(profileId);
    clearFailedLogin(rateKey);
    const session = await buildUserSession(profileId, { bypassCache: true });
    if (!session) {
      return res.status(403).json({ error: 'Gagal mengaktifkan akun guru.' });
    }

    const appSettings = await getAppSettings();
    const srvSess = await createServerSession({
      profileId,
      roleScope: 'teacher',
      rememberDevice,
      userAgent: req.headers['user-agent'] || '',
      durationDays: appSettings.sessionDurationDays || 30,
    });
    setSessionCookie(res, srvSess.token, {
      rememberDevice: srvSess.rememberDevice,
      maxAgeSeconds: srvSess.maxAgeSeconds,
    });

    await writeAuditLog({
      session,
      activeRole: 'teacher',
      action: 'TEACHER_ACTIVATE_PIN',
      entityType: 'teacher',
      entityId: teacher.id,
      summary: `Guru ${teacher.fullName} menyelesaikan aktivasi akun dan membuat PIN pribadi`,
    });

    invalidateReferenceCache('public_teachers');
    res.json({ token: srvSess.token, session });
  } catch (error) {
    console.error('Teacher activation error:', error);
    res.status(500).json({ error: 'Gagal memproses aktivasi akun guru.' });
  }
});

// Teacher login with Name picker + personal PIN
coreRouter.post('/auth/teacher/login', async (req, res) => {
  try {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const teacherId = Number(req.body?.teacherId || 0);
    const pin = String(req.body?.pin || '').trim();
    const rememberDevice = req.body?.rememberDevice !== false;

    const rateKey = `tlogin:${clientIp}:${teacherId}`;
    if (!checkLoginRateLimit(rateKey)) {
      return res.status(429).json({
        error: 'Terlalu banyak percobaan PIN salah. Silakan tunggu 15 menit atau minta Admin mereset PIN.',
      });
    }

    if (!teacherId || !pin) {
      return res.status(400).json({ error: 'Nama guru dan PIN wajib diisi.' });
    }

    const teacher = (await db.select().from(teachers).where(eq(teachers.id, teacherId)).limit(1))[0];
    if (!teacher || !teacher.isActive) {
      return res.status(403).json({ error: 'Akun guru tidak ditemukan atau sudah dinonaktifkan.' });
    }

    const prof = teacher.profileId
      ? (await db.select().from(profiles).where(eq(profiles.id, teacher.profileId)).limit(1))[0]
      : null;

    if (!prof || !prof.isActive) {
      return res.status(403).json({ error: 'Akun guru dinonaktifkan. Hubungi Admin pondok.' });
    }
    if (!prof.passwordHash) {
      return res.status(400).json({
        needsPinSetup: true,
        needsActivation: true,
        error: 'Anda belum membuat PIN. Silakan buat PIN 6 angka terlebih dahulu.',
      });
    }

    if (!verifyPassword(pin, prof.passwordHash)) {
      recordFailedLogin(rateKey);
      return res.status(401).json({ error: 'PIN tidak sesuai. Periksa kembali atau hubungi Admin jika lupa PIN.' });
    }

    clearFailedLogin(rateKey);
    await db
      .update(profiles)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(profiles.id, prof.id));

    const session = await buildUserSession(prof.id, { bypassCache: true });
    if (!session) {
      return res.status(403).json({ error: 'Gagal memuat sesi guru.' });
    }

    const appSettings = await getAppSettings();
    const srvSess = await createServerSession({
      profileId: prof.id,
      roleScope: 'teacher',
      rememberDevice,
      userAgent: req.headers['user-agent'] || '',
      durationDays: appSettings.sessionDurationDays || 30,
    });
    setSessionCookie(res, srvSess.token, {
      rememberDevice: srvSess.rememberDevice,
      maxAgeSeconds: srvSess.maxAgeSeconds,
    });

    res.json({ token: srvSess.token, session });
  } catch (error) {
    console.error('Teacher PIN login error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat masuk sebagai guru.' });
  }
});

// Teacher change PIN (supports both voluntary change with oldPin/currentPin and forced change after temporary PIN)
coreRouter.post('/auth/teacher/change-pin', requireAuth, async (req: AuthRequest, res) => {
  try {
    const currentPin = String(req.body?.currentPin ?? req.body?.oldPin ?? '').trim();
    const newPin = String(req.body?.newPin || '').trim();
    const confirmPin =
      req.body?.confirmPin !== undefined ? String(req.body.confirmPin).trim() : newPin;

    if (!/^\d{6}$/.test(newPin)) {
      return res.status(400).json({ error: 'PIN baru wajib terdiri dari tepat 6 angka (0-9).' });
    }
    if (newPin !== confirmPin) {
      return res.status(400).json({ error: 'Konfirmasi PIN baru tidak sama.' });
    }

    const prof = (
      await db.select().from(profiles).where(eq(profiles.id, req.session!.profileId)).limit(1)
    )[0];
    if (!prof) return res.status(404).json({ error: 'Profil tidak ditemukan.' });

    if (!prof.mustChangePin && prof.passwordHash && !verifyPassword(currentPin, prof.passwordHash)) {
      return res.status(400).json({ error: 'PIN saat ini tidak sesuai.' });
    }

    const now = new Date();
    await db
      .update(profiles)
      .set({
        passwordHash: hashPassword(newPin),
        mustChangePin: false,
        pinSetAt: now,
        activatedAt: prof.activatedAt || now,
        updatedAt: now,
      })
      .where(eq(profiles.id, prof.id));

    await revokeAllProfileSessions(prof.id);
    const appSettings = await getAppSettings();
    const srvSess = await createServerSession({
      profileId: prof.id,
      roleScope: isSessionAdmin(req.session) ? 'admin' : 'teacher',
      rememberDevice: true,
      userAgent: req.headers['user-agent'] || '',
      durationDays: appSettings.sessionDurationDays || 30,
    });
    setSessionCookie(res, srvSess.token, {
      rememberDevice: true,
      maxAgeSeconds: srvSess.maxAgeSeconds,
    });

    const refreshed = await buildUserSession(prof.id, { bypassCache: true });
    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'CHANGE_PIN',
      entityType: 'profile',
      entityId: prof.id,
      summary: `${prof.fullName} memperbarui PIN pribadi`,
    });

    res.json({ ok: true, token: srvSess.token, session: refreshed, message: 'PIN pribadi berhasil diperbarui.' });
  } catch (error) {
    console.error('Change PIN error:', error);
    res.status(500).json({ error: 'Gagal mengganti PIN.' });
  }
});

// First-run Admin bootstrap (ONLY when zero admins exist; protected by ADMIN_BOOTSTRAP_TOKEN when configured)
coreRouter.post('/auth/bootstrap-admin', async (req, res) => {
  try {
    await ensureCoreSetup();
    const existingAdmins = await db
      .select()
      .from(userRoles)
      .where(inArray(userRoles.role, ['super_admin', 'admin']))
      .limit(1);
    if (existingAdmins.length > 0) {
      return res.status(403).json({ error: 'Akun Admin sudah tersedia.' });
    }
    const providedBootstrapToken = String(req.body?.bootstrapToken || '');
    if (!verifyBootstrapToken(providedBootstrapToken)) {
      return res.status(403).json({
        error: 'Kode keamanan setup awal (ADMIN_BOOTSTRAP_TOKEN) tidak valid.',
      });
    }
    const fullName = String(req.body?.fullName || OFFICIAL_ADMIN_DEFAULTS.fullName).trim();
    const username = String(req.body?.username || 'admin').trim().toLowerCase();
    const email = String(req.body?.email || '').trim().toLowerCase() || null;
    const password = String(req.body?.password || '');
    const minLen = process.env.NODE_ENV === 'production' ? 8 : 6;
    if (password.length < minLen) {
      return res.status(400).json({ error: `Kata sandi Admin minimal ${minLen} karakter.` });
    }
    if (!username || username.length < 3 || /\s/.test(username)) {
      return res.status(400).json({ error: 'Username Admin minimal 3 karakter tanpa spasi.' });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Format alamat email tidak valid.' });
    }
    if (email) {
      const dupEmail = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(sql`LOWER(${profiles.email}) = ${email}`)
        .limit(1);
      if (dupEmail.length > 0) {
        return res.status(400).json({ error: 'Email tersebut sudah terdaftar pada akun lain.' });
      }
    }
    const now = new Date();
    const created = (
      await db
        .insert(profiles)
        .values({
          username,
          email,
          fullName,
          passwordHash: hashPassword(password),
          isActive: true,
          activatedAt: now,
          lastLoginAt: now,
          isDemo: false,
        })
        .returning()
    )[0];
    await db
      .insert(userRoles)
      .values([
        { profileId: created.id, role: 'super_admin' },
        { profileId: created.id, role: 'admin' },
      ])
      .onConflictDoNothing();
    await setSettingMeta(OFFICIAL_ADMIN_BOOTSTRAPPED_KEY, true, created.id);
    const session = await buildUserSession(created.id);
    if (session) {
      await writeAuditLog({
        session,
        activeRole: 'admin',
        action: 'BOOTSTRAP_ADMIN',
        entityType: 'profile',
        entityId: created.id,
        summary: `Membuat akun Admin produksi pertama (${username})`,
      });
    }
    const appSettings = await getAppSettings();
    const srvSess = await createServerSession({
      profileId: created.id,
      roleScope: 'admin',
      rememberDevice: true,
      userAgent: req.headers['user-agent'] || '',
      durationDays: appSettings.sessionDurationDays || 30,
    });
    setSessionCookie(res, srvSess.token, {
      rememberDevice: true,
      maxAgeSeconds: srvSess.maxAgeSeconds,
    });
    res.json({ token: srvSess.token, session });
  } catch (error) {
    console.error('Bootstrap admin failed:', error);
    res.status(500).json({ error: 'Gagal membuat akun Admin awal.' });
  }
});

// Logout: revoke active server-side session & clear HttpOnly cookie
coreRouter.post('/auth/logout', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const token =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : extractSessionCookie(req) || '';
    if (token) {
      const payload = verifySessionToken(token);
      if (payload?.sid) {
        await revokeSessionById(payload.sid);
      }
    }
  } catch {
    // Always clear cookie even if token was already expired
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

// Current authenticated user session (used for secure PWA session recovery)
coreRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({ session: req.session, activeRole: req.activeRole });
});

// Role-scoped realtime subscription configuration
coreRouter.get('/realtime/config', requireAuth, async (req: AuthRequest, res) => {
  const effectiveRole: RoleType = isSessionAdmin(req.session) ? 'admin' : 'teacher';
  const appSettings = await getAppSettings();
  const cfg = getAllowedRealtimeConfigForSession(
    req.session!,
    effectiveRole,
    appSettings.lowDataMode !== false
  );
  res.json(cfg);
});

// Safe read-only status of initial bootstrap for Admin Account Settings (NEVER exposes any password)
coreRouter.get(
  '/auth/account-status',
  requireAuth,
  requireRole(['admin']),
  async (_req: AuthRequest, res) => {
    try {
      const bootstrapCompleted = await getSettingMeta<boolean>(
        OFFICIAL_ADMIN_BOOTSTRAPPED_KEY,
        false
      );
      const initialAdminPasswordStillInEnv = Boolean(
        (process.env.INITIAL_ADMIN_PASSWORD || '').trim()
      );
      res.json({
        bootstrapCompleted,
        initialAdminPasswordStillInEnv,
      });
    } catch (error) {
      console.error('Account status error:', error);
      res.status(500).json({ error: 'Gagal memuat status akun.' });
    }
  }
);

// Update own Admin profile (fullName, email, phone) with current password confirmation for email changes
coreRouter.put(
  '/auth/account',
  requireAuth,
  requireRole(['admin']),
  async (req: AuthRequest, res) => {
    try {
      const fullName =
        req.body?.fullName !== undefined ? String(req.body.fullName).trim() : undefined;
      const emailRaw =
        req.body?.email !== undefined ? String(req.body.email).trim().toLowerCase() : undefined;
      const phoneRaw =
        req.body?.phone !== undefined ? String(req.body.phone).trim() : undefined;
      const currentPassword = String(req.body?.currentPassword || '');

      const prof = (
        await db
          .select()
          .from(profiles)
          .where(eq(profiles.id, req.session!.profileId))
          .limit(1)
      )[0];
      if (!prof) return res.status(404).json({ error: 'Profil akun tidak ditemukan.' });

      if (fullName !== undefined && fullName.length < 3) {
        return res.status(400).json({ error: 'Nama lengkap minimal 3 karakter.' });
      }

      const emailChanged =
        emailRaw !== undefined && emailRaw !== (prof.email || '').trim().toLowerCase();

      if (emailChanged) {
        if (!emailRaw || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
          return res.status(400).json({ error: 'Format alamat email baru tidak valid.' });
        }
        if (prof.passwordHash && !verifyPassword(currentPassword, prof.passwordHash)) {
          return res.status(403).json({
            error: 'Kata sandi saat ini tidak sesuai. Masukkan kata sandi untuk mengganti email.',
          });
        }
        const dupEmail = await db
          .select({ id: profiles.id })
          .from(profiles)
          .where(and(sql`LOWER(${profiles.email}) = ${emailRaw}`, ne(profiles.id, prof.id)))
          .limit(1);
        if (dupEmail.length > 0) {
          return res.status(400).json({
            error: `Email "${emailRaw}" sudah digunakan oleh akun lain.`,
          });
        }
      }

      const updates: Partial<typeof profiles.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (fullName !== undefined) updates.fullName = fullName;
      if (emailRaw !== undefined) updates.email = emailRaw || null;
      if (phoneRaw !== undefined) updates.phone = phoneRaw || null;

      await db.update(profiles).set(updates).where(eq(profiles.id, prof.id));

      const refreshed = await buildUserSession(prof.id, { bypassCache: true });
      if (refreshed) {
        await writeAuditLog({
          session: refreshed,
          activeRole: 'admin',
          action: 'UPDATE_OWN_ACCOUNT',
          entityType: 'profile',
          entityId: prof.id,
          summary: emailChanged
            ? `Memperbarui email/profil akun Admin (${refreshed.fullName})`
            : `Memperbarui profil akun Admin (${refreshed.fullName})`,
        });
      }

      res.json({
        ok: true,
        session: refreshed,
        message: 'Informasi akun Administrator berhasil diperbarui.',
      });
    } catch (error) {
      console.error('Update own account error:', error);
      res.status(500).json({ error: 'Gagal memperbarui informasi akun.' });
    }
  }
);

// Change own password (Admin)
coreRouter.post('/auth/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const oldPassword = String(req.body?.oldPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const minLen = isSessionAdmin(req.session) ? 8 : 6;
    if (newPassword.length < minLen) {
      return res.status(400).json({ error: `Kata sandi baru minimal ${minLen} karakter.` });
    }
    const prof = (
      await db
        .select()
        .from(profiles)
        .where(eq(profiles.id, req.session!.profileId))
        .limit(1)
    )[0];
    if (!prof) return res.status(404).json({ error: 'Profil tidak ditemukan.' });
    if (prof.passwordHash && !verifyPassword(oldPassword, prof.passwordHash)) {
      return res.status(400).json({ error: 'Kata sandi lama tidak sesuai.' });
    }
    await db
      .update(profiles)
      .set({ passwordHash: hashPassword(newPassword), updatedAt: new Date() })
      .where(eq(profiles.id, prof.id));
    await revokeAllProfileSessions(prof.id);
    const appSettings = await getAppSettings();
    const srvSess = await createServerSession({
      profileId: prof.id,
      roleScope: isSessionAdmin(req.session) ? 'admin' : 'teacher',
      rememberDevice: true,
      userAgent: req.headers['user-agent'] || '',
      durationDays: appSettings.sessionDurationDays || 30,
    });
    setSessionCookie(res, srvSess.token, {
      rememberDevice: true,
      maxAgeSeconds: srvSess.maxAgeSeconds,
    });
    const refreshed = await buildUserSession(prof.id, { bypassCache: true });
    if (refreshed) {
      await writeAuditLog({
        session: refreshed,
        activeRole: isSessionAdmin(refreshed) ? 'admin' : 'teacher',
        action: 'CHANGE_OWN_PASSWORD',
        entityType: 'profile',
        entityId: prof.id,
        summary: `Mengubah kata sandi akun (${refreshed.fullName})`,
      });
    }
    res.json({
      ok: true,
      token: srvSess.token,
      session: refreshed,
      message: 'Kata sandi berhasil diperbarui. Sesi perangkat lain telah dikeluarkan.',
    });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Gagal mengganti kata sandi.' });
  }
});

// App master context (years, semesters, classes, subjects, categories, templates, settings)
coreRouter.get('/context', requireAuth, async (req: AuthRequest, res) => {
  try {
    const isAdmin = isSessionAdmin(req.session);
    const cacheKey = `context_ref:${isAdmin ? 'admin' : 'teacher'}`;
    const cachedRef = getReferenceCache<Record<string, unknown>>(cacheKey);
    if (cachedRef) {
      return res.json({
        session: req.session,
        ...cachedRef,
      });
    }

    await ensureCoreSetup();
    const [
      years,
      sems,
      clsRows,
      subjRows,
      csRows,
      hrRows,
      tRows,
      cats,
      tpls,
      appSettings,
      stuCountRows,
      gradeSubjectRows,
    ] = await Promise.all([
      db.select().from(academicYears).orderBy(desc(academicYears.name)),
      db.select().from(semesters).orderBy(asc(semesters.number)),
      db.select().from(classes).orderBy(asc(classes.genderGroup), asc(classes.levelOrder), asc(classes.name)),
      db.select().from(subjects).orderBy(asc(subjects.displayOrder), asc(subjects.name)),
      db
        .select({
          classId: classSubjects.classId,
          subjectId: classSubjects.subjectId,
          displayOrder: classSubjects.displayOrder,
        })
        .from(classSubjects)
        .orderBy(asc(classSubjects.displayOrder)),
      db
        .select({
          classId: homeroomAssignments.classId,
          academicYearId: homeroomAssignments.academicYearId,
          teacherId: homeroomAssignments.teacherId,
        })
        .from(homeroomAssignments),
      db
        .select({ id: teachers.id, fullName: teachers.fullName, title: teachers.title })
        .from(teachers),
      getGradeCategoriesCached(),
      getCompetencyTemplatesCached(),
      getAppSettings(),
      db
        .select({
          classId: students.currentClassId,
          cnt: sql<number>`count(*)::int`,
        })
        .from(students)
        .where(eq(students.status, 'active'))
        .groupBy(students.currentClassId),
      isAdmin
        ? db.selectDistinct({ subjectId: grades.subjectId }).from(grades)
        : Promise.resolve([] as Array<{ subjectId: number }>),
    ]);

    const yearMap = new Map(years.map((y) => [y.id, y.name]));
    const teacherMap = new Map(tRows.map((t) => [t.id, t]));
    const countByClass = new Map<number, number>();
    for (const sc of stuCountRows) {
      if (sc.classId) countByClass.set(sc.classId, Number(sc.cnt) || 0);
    }

    const hrByClassYear = new Map<string, number>();
    for (const h of hrRows) {
      hrByClassYear.set(`${h.classId}:${h.academicYearId}`, h.teacherId);
    }

    const csByClass = new Map<number, number[]>();
    for (const cs of csRows) {
      const arr = csByClass.get(cs.classId) || [];
      arr.push(cs.subjectId);
      csByClass.set(cs.classId, arr);
    }

    const usedSubjectIds = new Set(gradeSubjectRows.map((g) => g.subjectId));

    const enrichedClasses = clsRows.map((c) => {
      const hrTid = hrByClassYear.get(`${c.id}:${c.academicYearId}`);
      const hrTeacher = hrTid ? teacherMap.get(hrTid) : null;
      const mappedSubjIds = csByClass.get(c.id) || [];
      return {
        ...c,
        genderGroup: normalizeClassGenderGroup(c.genderGroup),
        pesantrenLevel: c.pesantrenLevel || 'IV (Empat)',
        homeroomTeacherId: hrTeacher?.id ?? null,
        homeroomTeacherName: hrTeacher
          ? `${hrTeacher.fullName}${hrTeacher.title ? ', ' + hrTeacher.title : ''}`
          : null,
        studentCount: countByClass.get(c.id) || 0,
        subjectIds: mappedSubjIds,
      };
    });

    const enrichedSemesters = sems.map((s) => ({
      ...s,
      academicYearName: yearMap.get(s.academicYearId) || '',
      reportDate: s.reportDate || '',
      reportPlace: s.reportPlace || appSettings.institutionName,
    }));

    const enrichedSubjects = subjRows.map((s) => ({
      ...s,
      hasGrades: usedSubjectIds.has(s.id),
    }));

    // For non-admin teachers, omit large base64 signature/stamp blobs from general context
    // (full print/report endpoints still fetch complete settings directly when needed)
    const contextSettings = isAdmin
      ? appSettings
      : {
          ...appSettings,
          leaderSignatureUrl:
            appSettings.leaderSignatureUrl &&
            appSettings.leaderSignatureUrl.startsWith('data:image/') &&
            appSettings.leaderSignatureUrl.length > 2048
              ? ''
              : appSettings.leaderSignatureUrl,
          stampUrl:
            appSettings.stampUrl &&
            appSettings.stampUrl.startsWith('data:image/') &&
            appSettings.stampUrl.length > 2048
              ? ''
              : appSettings.stampUrl,
        };

    const refPayload = {
      academicYears: years,
      semesters: enrichedSemesters,
      classes: enrichedClasses,
      subjects: enrichedSubjects,
      gradeCategories: getUniqueSortedGradeCategories(cats),
      competencyTemplates: tpls,
      settings: contextSettings,
    };
    setReferenceCache(cacheKey, refPayload, 60_000);

    res.json({
      session: req.session,
      ...refPayload,
    });
  } catch (error) {
    console.error('Context load failed:', error);
    res.status(500).json({ error: 'Gagal memuat data konteks aplikasi.' });
  }
});

// Dashboard KPIs & Progress (real counts only, never fake data)
coreRouter.get('/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const requestedSemId = Number(req.query.semesterId || 0);
    const session = req.session!;
    const isAdmin = isSessionAdmin(session);
    const dashCacheKey = `${isAdmin ? 'admin' : `tch:${session.profileId}`}:${requestedSemId}`;
    const cachedDash = getDashboardCache<DashboardDataDTO>(dashCacheKey);
    if (cachedDash) {
      return res.json(cachedDash);
    }

    const [years, sems] = await Promise.all([
      db.select().from(academicYears).orderBy(desc(academicYears.name)),
      db.select().from(semesters).orderBy(asc(semesters.number)),
    ]);

    const activeSemester =
      (requestedSemId ? sems.find((s) => s.id === requestedSemId) : null) ||
      sems.find((s) => s.isActive) ||
      sems[0] ||
      null;
    const activeYear = activeSemester
      ? years.find((y) => y.id === activeSemester.academicYearId) || null
      : years.find((y) => y.isActive) || years[0] || null;

    const teacherAllowedClassIds = !isAdmin
      ? Array.from(
          new Set<number>([
            ...session.homeroomClassIds,
            ...session.teacherAssignments.map((a) => a.classId),
          ])
        )
      : null;

    const hasTeacherScope = !isAdmin && teacherAllowedClassIds && teacherAllowedClassIds.length === 0;

    const [
      allClasses,
      allSubjects,
      allTeachers,
      allStudents,
      allCS,
      allTA,
      allHA,
      enrollments,
      semGrades,
      semRCs,
    ] = hasTeacherScope
      ? [[], [], [], [], [], [], [], [], [], []]
      : await Promise.all([
          activeYear
            ? db
                .select({
                  id: classes.id,
                  name: classes.name,
                  genderGroup: classes.genderGroup,
                  academicYearId: classes.academicYearId,
                  isActive: classes.isActive,
                })
                .from(classes)
                .where(
                  teacherAllowedClassIds
                    ? and(
                        eq(classes.academicYearId, activeYear.id),
                        eq(classes.isActive, true),
                        inArray(classes.id, teacherAllowedClassIds)
                      )
                    : and(eq(classes.academicYearId, activeYear.id), eq(classes.isActive, true))
                )
            : db
                .select({
                  id: classes.id,
                  name: classes.name,
                  genderGroup: classes.genderGroup,
                  academicYearId: classes.academicYearId,
                  isActive: classes.isActive,
                })
                .from(classes)
                .where(
                  teacherAllowedClassIds
                    ? and(eq(classes.isActive, true), inArray(classes.id, teacherAllowedClassIds))
                    : eq(classes.isActive, true)
                ),
          db
            .select({ id: subjects.id, name: subjects.name, displayOrder: subjects.displayOrder })
            .from(subjects)
            .where(eq(subjects.isActive, true))
            .orderBy(asc(subjects.displayOrder)),
          db
            .select({
              id: teachers.id,
              fullName: teachers.fullName,
              title: teachers.title,
              profileId: teachers.profileId,
            })
            .from(teachers)
            .where(eq(teachers.isActive, true)),
          db
            .select({
              id: students.id,
              fullName: students.fullName,
              nis: students.nis,
              nism: students.nism,
              nisn: students.nisn,
              gender: students.gender,
              currentClassId: students.currentClassId,
            })
            .from(students)
            .where(
              teacherAllowedClassIds
                ? and(
                    eq(students.status, 'active'),
                    inArray(students.currentClassId, teacherAllowedClassIds)
                  )
                : eq(students.status, 'active')
            ),
          teacherAllowedClassIds
            ? db
                .select({ classId: classSubjects.classId, subjectId: classSubjects.subjectId })
                .from(classSubjects)
                .where(inArray(classSubjects.classId, teacherAllowedClassIds))
            : db
                .select({ classId: classSubjects.classId, subjectId: classSubjects.subjectId })
                .from(classSubjects),
          activeYear
            ? db
                .select({
                  teacherId: teacherAssignments.teacherId,
                  classId: teacherAssignments.classId,
                  subjectId: teacherAssignments.subjectId,
                })
                .from(teacherAssignments)
                .where(
                  teacherAllowedClassIds
                    ? and(
                        eq(teacherAssignments.academicYearId, activeYear.id),
                        inArray(teacherAssignments.classId, teacherAllowedClassIds)
                      )
                    : eq(teacherAssignments.academicYearId, activeYear.id)
                )
            : db
                .select({
                  teacherId: teacherAssignments.teacherId,
                  classId: teacherAssignments.classId,
                  subjectId: teacherAssignments.subjectId,
                })
                .from(teacherAssignments),
          activeYear
            ? db
                .select({
                  classId: homeroomAssignments.classId,
                  teacherId: homeroomAssignments.teacherId,
                })
                .from(homeroomAssignments)
                .where(
                  teacherAllowedClassIds
                    ? and(
                        eq(homeroomAssignments.academicYearId, activeYear.id),
                        inArray(homeroomAssignments.classId, teacherAllowedClassIds)
                      )
                    : eq(homeroomAssignments.academicYearId, activeYear.id)
                )
            : db
                .select({
                  classId: homeroomAssignments.classId,
                  teacherId: homeroomAssignments.teacherId,
                })
                .from(homeroomAssignments),
          activeYear
            ? db
                .select({
                  studentId: studentEnrollments.studentId,
                  classId: studentEnrollments.classId,
                })
                .from(studentEnrollments)
                .where(
                  teacherAllowedClassIds
                    ? and(
                        eq(studentEnrollments.academicYearId, activeYear.id),
                        inArray(studentEnrollments.classId, teacherAllowedClassIds)
                      )
                    : eq(studentEnrollments.academicYearId, activeYear.id)
                )
            : Promise.resolve([] as Array<{ studentId: number; classId: number }>),
          // Narrow select: omit huge competencyText & advice columns (90%+ smaller DB payload!)
          activeSemester
            ? db
                .select({
                  studentId: grades.studentId,
                  subjectId: grades.subjectId,
                  score: grades.score,
                  isNotApplicable: grades.isNotApplicable,
                })
                .from(grades)
                .where(
                  teacherAllowedClassIds
                    ? and(
                        eq(grades.semesterId, activeSemester.id),
                        inArray(grades.classId, teacherAllowedClassIds)
                      )
                    : eq(grades.semesterId, activeSemester.id)
                )
            : Promise.resolve(
                [] as Array<{
                  studentId: number;
                  subjectId: number;
                  score: number | null;
                  isNotApplicable: boolean;
                }>
              ),
          activeSemester
            ? db
                .select({
                  studentId: reportCards.studentId,
                  status: reportCards.status,
                })
                .from(reportCards)
                .where(
                  teacherAllowedClassIds
                    ? and(
                        eq(reportCards.semesterId, activeSemester.id),
                        inArray(reportCards.classId, teacherAllowedClassIds)
                      )
                    : eq(reportCards.semesterId, activeSemester.id)
                )
            : Promise.resolve([] as Array<{ studentId: number; status: string }>),
        ]);

    // Role scoping (Guru sees both their subject-taught classes AND their homeroom classes automatically)
    const scopedClasses = allClasses;
    const scopedAssignments = isAdmin
      ? allTA
      : allTA.filter(
          (ta) => ta.teacherId === session.teacherId || session.homeroomClassIds.includes(ta.classId)
        );

    const scopedClassIds = new Set(scopedClasses.map((c) => c.id));
    const classStudentMap = new Map<number, typeof allStudents>();
    const studentById = new Map(allStudents.map((s) => [s.id, s]));

    // Pre-group enrollments and direct students by classId (O(N) instead of O(C*N))
    const enrByClass = new Map<number, typeof allStudents>();
    for (const e of enrollments) {
      const st = studentById.get(e.studentId);
      if (!st) continue;
      const arr = enrByClass.get(e.classId) || [];
      arr.push(st);
      enrByClass.set(e.classId, arr);
    }
    const directByClass = new Map<number, typeof allStudents>();
    for (const st of allStudents) {
      if (!st.currentClassId) continue;
      const arr = directByClass.get(st.currentClassId) || [];
      arr.push(st);
      directByClass.set(st.currentClassId, arr);
    }

    for (const c of scopedClasses) {
      const enrForClass = enrByClass.get(c.id);
      if (enrForClass && enrForClass.length > 0) {
        classStudentMap.set(c.id, enrForClass);
      } else {
        classStudentMap.set(c.id, directByClass.get(c.id) || []);
      }
    }

    const gradeKeySet = new Set<string>();
    for (const g of semGrades) {
      if (g.isNotApplicable || g.score !== null) {
        gradeKeySet.add(`${g.studentId}:${g.subjectId}`);
      }
    }

    const rcStatusByStudent = new Map(semRCs.map((r) => [r.studentId, r.status]));
    const csByClass = new Map<number, number[]>();
    for (const cs of allCS) {
      const arr = csByClass.get(cs.classId) || [];
      arr.push(cs.subjectId);
      csByClass.set(cs.classId, arr);
    }
    const haByClass = new Map(allHA.map((h) => [h.classId, h.teacherId]));

    const teacherById = new Map(allTeachers.map((t) => [t.id, t]));
    const subjectById = new Map(allSubjects.map((s) => [s.id, s]));

    let totalSlots = 0;
    let filledSlots = 0;
    let reportsCompleted = 0;
    let reportsIncomplete = 0;
    let reportsFinalized = 0;

    const incompleteStudents: DashboardDataDTO['incompleteStudents'] = [];
    const classProgress: DashboardDataDTO['classProgress'] = [];
    const subjectTotals = new Map<number, { filled: number; total: number }>();

    for (const c of scopedClasses) {
      const cStudents = classStudentMap.get(c.id) || [];
      let cSubjectIds = csByClass.get(c.id) || [];
      if (cSubjectIds.length === 0) cSubjectIds = allSubjects.map((s) => s.id);
      if (!isAdmin && !session.homeroomClassIds.includes(c.id)) {
        const mySubjs = new Set(
          session.teacherAssignments.filter((a) => a.classId === c.id).map((a) => a.subjectId)
        );
        cSubjectIds = cSubjectIds.filter((sid) => mySubjs.has(sid));
      }

      let classFilled = 0;
      const classTotal = cStudents.length * cSubjectIds.length;
      let classFinalized = 0;

      for (const st of cStudents) {
        let stFilled = 0;
        for (const sid of cSubjectIds) {
          const isFilled = gradeKeySet.has(`${st.id}:${sid}`);
          if (isFilled) {
            stFilled++;
            classFilled++;
          }
          const stAcc = subjectTotals.get(sid) || { filled: 0, total: 0 };
          stAcc.total++;
          if (isFilled) stAcc.filled++;
          subjectTotals.set(sid, stAcc);
        }

        if (rcStatusByStudent.get(st.id) === 'sudah_difinalisasi') {
          reportsFinalized++;
          classFinalized++;
        }
        if (stFilled >= cSubjectIds.length && cSubjectIds.length > 0) {
          reportsCompleted++;
        } else {
          reportsIncomplete++;
          incompleteStudents.push({
            studentId: st.id,
            studentName: st.fullName,
            nis: getStudentNis(st) || null,
            nism: st.nism,
            gender: (st.gender === 'P' ? 'P' : 'L') as 'L' | 'P',
            className: c.name,
            filled: stFilled,
            total: cSubjectIds.length,
          });
        }
      }

      totalSlots += classTotal;
      filledSlots += classFilled;

      const hrTid = haByClass.get(c.id);
      const hrTeacher = hrTid ? teacherById.get(hrTid) : null;
      classProgress.push({
        classId: c.id,
        className: c.name,
        genderGroup: normalizeClassGenderGroup(c.genderGroup),
        homeroomName: hrTeacher
          ? `${hrTeacher.fullName}${hrTeacher.title ? ', ' + hrTeacher.title : ''}`
          : 'Belum ditentukan',
        studentCount: cStudents.length,
        filled: classFilled,
        total: classTotal,
        percentage: classTotal > 0 ? Math.round((classFilled / classTotal) * 100) : 0,
        finalizedCount: classFinalized,
      });
    }

    const teacherAcc = new Map<
      number,
      { filled: number; total: number; subjects: Set<string> }
    >();
    for (const ta of scopedAssignments) {
      if (!scopedClassIds.has(ta.classId)) continue;
      const cStudents = classStudentMap.get(ta.classId) || [];
      const acc = teacherAcc.get(ta.teacherId) || {
        filled: 0,
        total: 0,
        subjects: new Set<string>(),
      };
      const subj = subjectById.get(ta.subjectId);
      if (subj) acc.subjects.add(subj.name);
      for (const st of cStudents) {
        acc.total++;
        if (gradeKeySet.has(`${st.id}:${ta.subjectId}`)) acc.filled++;
      }
      teacherAcc.set(ta.teacherId, acc);
    }

    const teacherProgress = Array.from(teacherAcc.entries())
      .map(([tid, acc]) => {
        const t = teacherById.get(tid);
        return {
          teacherId: tid,
          teacherName: t ? `${t.fullName}${t.title ? ', ' + t.title : ''}` : `Guru #${tid}`,
          filled: acc.filled,
          total: acc.total,
          percentage: acc.total > 0 ? Math.round((acc.filled / acc.total) * 100) : 0,
          subjects: Array.from(acc.subjects),
        };
      })
      .sort((a, b) => a.percentage - b.percentage);

    const incompleteTeachers = teacherProgress
      .filter((t) => t.filled < t.total)
      .map((t) => ({
        teacherId: t.teacherId,
        teacherName: t.teacherName,
        remaining: t.total - t.filled,
        percentage: t.percentage,
      }));

    const subjectProgress = allSubjects
      .filter((s) => subjectTotals.has(s.id))
      .map((s) => {
        const st = subjectTotals.get(s.id)!;
        return {
          subjectId: s.id,
          subjectName: s.name,
          filled: st.filled,
          total: st.total,
          percentage: st.total > 0 ? Math.round((st.filled / st.total) * 100) : 0,
        };
      });

    const scopedStudentsUnique = new Map<number, (typeof allStudents)[number]>();
    for (const arr of classStudentMap.values()) {
      for (const st of arr) scopedStudentsUnique.set(st.id, st);
    }
    const visibleStudents = isAdmin ? allStudents : Array.from(scopedStudentsUnique.values());
    const maleStudents = visibleStudents.filter((s) => (s.gender || 'L') !== 'P').length;
    const femaleStudents = visibleStudents.filter((s) => s.gender === 'P').length;

    let teacherPinStatus: DashboardDataDTO['teacherPinStatus'] = undefined;
    if (isAdmin) {
      const teacherProfileIds = allTeachers
        .map((t) => t.profileId)
        .filter((pid): pid is number => pid !== null);
      const [appSettings, teacherProfiles] = await Promise.all([
        getAppSettings(),
        teacherProfileIds.length > 0
          ? db
              .select({
                id: profiles.id,
                hasPin: sql<boolean>`(${profiles.passwordHash} IS NOT NULL AND ${profiles.passwordHash} <> '')`,
                activatedAt: profiles.activatedAt,
              })
              .from(profiles)
              .where(inArray(profiles.id, teacherProfileIds))
          : Promise.resolve([]),
      ]);
      const pMap = new Map(teacherProfiles.map((p) => [p.id, p]));
      const fourteenDaysAgo = Date.now() - 14 * 24 * 60 * 60 * 1000;
      let activatedTeachers = 0;
      const recentActivations: Array<{ teacherId: number; fullName: string; activatedAt: string }> =
        [];
      for (const t of allTeachers) {
        const prof = t.profileId ? pMap.get(t.profileId) : null;
        if (prof?.hasPin) {
          activatedTeachers++;
          if (prof.activatedAt && prof.activatedAt.getTime() >= fourteenDaysAgo) {
            recentActivations.push({
              teacherId: t.id,
              fullName: t.fullName,
              activatedAt: prof.activatedAt.toISOString(),
            });
          }
        }
      }
      recentActivations.sort((a, b) => b.activatedAt.localeCompare(a.activatedAt));
      teacherPinStatus = {
        activationOpen: appSettings.teacherPinActivationOpen !== false,
        totalActiveTeachers: allTeachers.length,
        activatedTeachers,
        pendingPinTeachers: Math.max(0, allTeachers.length - activatedTeachers),
        recentActivations: recentActivations.slice(0, 8),
      };
    }

    const payload: DashboardDataDTO = {
      activeYear,
      activeSemester: activeSemester
        ? {
            ...activeSemester,
            academicYearName: activeYear?.name || '',
            reportDate: activeSemester.reportDate || '',
            reportPlace: activeSemester.reportPlace || '',
          }
        : null,
      summary: {
        activeStudents: visibleStudents.length,
        maleStudents,
        femaleStudents,
        activeTeachers: allTeachers.length,
        activeClasses: scopedClasses.length,
        activeSubjects: isAdmin
          ? allSubjects.length
          : new Set(session.teacherAssignments.map((a) => a.subjectId)).size,
        reportsCompleted,
        reportsIncomplete,
        reportsFinalized,
        gradingPercentage: totalSlots > 0 ? Math.round((filledSlots / totalSlots) * 100) : 0,
        totalGradeSlots: totalSlots,
        filledGradeSlots: filledSlots,
      },
      teacherProgress,
      subjectProgress,
      classProgress,
      incompleteTeachers,
      incompleteStudents: incompleteStudents.slice(0, 30),
      hasDemoData: false,
      teacherPinStatus,
    };

    setDashboardCache(dashCacheKey, payload, 20_000);
    res.json(payload);
  } catch (error) {
    console.error('Dashboard error:', error);
    res.status(500).json({ error: 'Gagal memuat data dashboard.' });
  }
});

// ================= STUDENTS =================
coreRouter.get('/students', requireAuth, async (req: AuthRequest, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const classId = Number(req.query.classId || 0);
    const gender = String(req.query.gender || 'all').toUpperCase();
    const status = String(req.query.status || 'all');
    const lite = req.query.lite === '1';
    const includePhoto = req.query.includePhoto === '1';
    const limitParam = req.query.limit ? Math.min(1000, Math.max(1, Number(req.query.limit))) : 0;
    const offsetParam = req.query.offset ? Math.max(0, Number(req.query.offset)) : 0;
    const session = req.session!;
    const isAdmin = isSessionAdmin(session);

    const conditions = [];
    if (!isAdmin) {
      const allowedClassIds = Array.from(
        new Set<number>([
          ...session.homeroomClassIds,
          ...session.teacherAssignments.map((a) => a.classId),
        ])
      );
      if (allowedClassIds.length === 0) {
        return res.json([]);
      }
      conditions.push(inArray(students.currentClassId, allowedClassIds));
    }
    if (gender === 'L' || gender === 'P') {
      conditions.push(eq(students.gender, gender));
    }
    if (classId) {
      conditions.push(eq(students.currentClassId, classId));
    }
    if (status !== 'all') {
      conditions.push(eq(students.status, status));
    }
    if (q) {
      const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      conditions.push(
        or(
          ilike(students.fullName, pattern),
          ilike(students.nis, pattern),
          ilike(students.nism, pattern),
          ilike(students.nisn, pattern)
        )!
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const needHistoryMeta = isAdmin && !lite;

    const studentSelectPromise = lite
      ? (() => {
          const base = db
            .select({
              id: students.id,
              fullName: students.fullName,
              nis: students.nis,
              nism: students.nism,
              nisn: students.nisn,
              gender: students.gender,
              currentClassId: students.currentClassId,
              pesantrenClass: students.pesantrenClass,
              generalClass: students.generalClass,
              status: students.status,
            })
            .from(students);
          const filteredQ = whereClause ? base.where(whereClause) : base;
          const orderedQ = filteredQ.orderBy(asc(students.fullName));
          return limitParam > 0
            ? orderedQ.limit(limitParam).offset(offsetParam)
            : orderedQ;
        })()
      : (() => {
          const base = db
            .select({
              id: students.id,
              nis: students.nis,
              nism: students.nism,
              nisn: students.nisn,
              fullName: students.fullName,
              gender: students.gender,
              birthPlace: students.birthPlace,
              birthDate: students.birthDate,
              parentName: students.parentName,
              parentWhatsapp: students.parentWhatsapp,
              address: students.address,
              pesantrenClass: students.pesantrenClass,
              generalClass: students.generalClass,
              currentClassId: students.currentClassId,
              status: students.status,
              entryYear: students.entryYear,
              ...(includePhoto ? { photoUrl: students.photoUrl } : {}),
              isDemo: students.isDemo,
              createdAt: students.createdAt,
              updatedAt: students.updatedAt,
            })
            .from(students);
          const filteredQ = whereClause ? base.where(whereClause) : base;
          const orderedQ = filteredQ.orderBy(asc(students.fullName));
          return limitParam > 0
            ? orderedQ.limit(limitParam).offset(offsetParam)
            : orderedQ;
        })();

    const [filteredStudents, allClasses] = await Promise.all([
      studentSelectPromise,
      db.select({ id: classes.id, name: classes.name }).from(classes),
    ]);

    const matchedIds = filteredStudents.map((s) => s.id);
    const [gradeStuRows, reportStuRows] =
      needHistoryMeta && matchedIds.length > 0
        ? await Promise.all([
            db
              .selectDistinct({ studentId: grades.studentId })
              .from(grades)
              .where(inArray(grades.studentId, matchedIds)),
            db
              .select({
                studentId: reportCards.studentId,
                hasLocked: sql<boolean>`bool_or(${reportCards.isLocked})`,
              })
              .from(reportCards)
              .where(inArray(reportCards.studentId, matchedIds))
              .groupBy(reportCards.studentId),
          ])
        : [
            [] as Array<{ studentId: number }>,
            [] as Array<{ studentId: number; hasLocked: boolean }>,
          ];

    const classMap = new Map(allClasses.map((c) => [c.id, c.name]));
    const historySet = new Set<number>([
      ...gradeStuRows.map((g) => g.studentId),
      ...reportStuRows.map((r) => r.studentId),
    ]);
    const finalizedSet = new Set<number>(
      reportStuRows.filter((r) => r.hasLocked).map((r) => r.studentId)
    );

    res.json(
      filteredStudents.map((s) => ({
        ...s,
        photoUrl: includePhoto ? ((s as { photoUrl?: string | null }).photoUrl ?? null) : null,
        nis: getStudentNis(s) || null,
        gender: (s.gender === 'P' ? 'P' : 'L') as 'L' | 'P',
        currentClassName: s.currentClassId ? classMap.get(s.currentClassId) || null : null,
        generalClass: s.generalClass || '',
        hasAcademicHistory: needHistoryMeta ? historySet.has(s.id) : false,
        hasFinalizedReport: needHistoryMeta ? finalizedSet.has(s.id) : false,
      }))
    );
  } catch (error) {
    console.error('List students error:', error);
    res.status(500).json({ error: 'Gagal memuat data santri.' });
  }
});

// Student academic history across years & semesters (role-scoped)
coreRouter.get('/students/:id/history', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID santri tidak valid.' });

    const studentRow = (await db.select().from(students).where(eq(students.id, id)).limit(1))[0];
    if (!studentRow) return res.status(404).json({ error: 'Santri tidak ditemukan.' });

    const session = req.session!;
    if (!isSessionAdmin(session)) {
      const allowedClassIds = new Set<number>([
        ...session.homeroomClassIds,
        ...session.teacherAssignments.map((a) => a.classId),
      ]);
      const studentEnr = await db
        .select({ classId: studentEnrollments.classId })
        .from(studentEnrollments)
        .where(eq(studentEnrollments.studentId, id));
      const studentClassIds = new Set<number>(studentEnr.map((e) => e.classId));
      if (studentRow.currentClassId) studentClassIds.add(studentRow.currentClassId);
      const hasAccess = Array.from(studentClassIds).some((cid) => allowedClassIds.has(cid));
      if (!hasAccess) {
        return res.status(403).json({
          error: 'Anda tidak memiliki akses ke riwayat akademik santri dari kelas lain.',
        });
      }
    }

    const [enrRows, rcRows, rankRows, clsRows, yrRows, semRows] = await Promise.all([
      db.select().from(studentEnrollments).where(eq(studentEnrollments.studentId, id)),
      db.select().from(reportCards).where(eq(reportCards.studentId, id)),
      db.select().from(rankings).where(eq(rankings.studentId, id)),
      db.select().from(classes),
      db.select().from(academicYears),
      db.select().from(semesters),
    ]);
    const appSettings = await getAppSettings();
    const clsMap = new Map(clsRows.map((c) => [c.id, c.name]));
    const yrMap = new Map(yrRows.map((y) => [y.id, y.name]));
    const semMap = new Map(semRows.map((s) => [s.id, s]));

    res.json({
      enrollments: enrRows.map((e) => ({
        ...e,
        className: clsMap.get(e.classId) || '-',
        academicYearName: yrMap.get(e.academicYearId) || '-',
      })),
      reports: rcRows.map((r) => {
        const sem = semMap.get(r.semesterId);
        const rk = rankRows.find((k) => k.semesterId === r.semesterId);
        const officialRank = r.isLocked
          ? rk?.officialRank ?? null
          : getDisplayOfficialRank(rk?.officialRank, appSettings);
        return {
          ...r,
          className: clsMap.get(r.classId) || '-',
          semesterName: sem?.name || '-',
          semesterNumber: sem?.number || 1,
          academicYearName: sem ? yrMap.get(sem.academicYearId) || '-' : '-',
          officialRank,
          totalParticipants: rk?.totalParticipants ?? 0,
        };
      }),
    });
  } catch (error) {
    console.error('Student history error:', error);
    res.status(500).json({ error: 'Gagal memuat riwayat akademik santri.' });
  }
});

coreRouter.post('/students', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const body = req.body || {};
    const fullName = String(body.fullName || '').trim();
    const nis = String(body.nis ?? body.nism ?? body.nisn ?? '').trim() || null;
    if (!fullName) return res.status(400).json({ error: 'Nama lengkap santri wajib diisi.' });

    // Validate unique NIS (case-insensitive string match)
    if (nis) {
      const existingAll = await db.select({ id: students.id, fullName: students.fullName, nis: students.nis }).from(students);
      const dup = existingAll.find((s) => s.nis && s.nis.trim().toLowerCase() === nis.toLowerCase());
      if (dup) {
        return res.status(409).json({
          error: `NIS "${nis}" sudah digunakan oleh santri lain (${dup.fullName}).`,
        });
      }
    }

    const gender: 'L' | 'P' = normalizeGender(body.gender) || 'L';
    const currentClassId = body.currentClassId ? Number(body.currentClassId) : null;
    const inserted = (
      await db
        .insert(students)
        .values({
          fullName,
          nis,
          nism: null,
          nisn: null,
          gender,
          birthPlace: String(body.birthPlace || '').trim(),
          birthDate: String(body.birthDate || '').trim(),
          currentClassId,
          pesantrenClass: String(body.pesantrenClass || 'IV (Empat)').trim(),
          generalClass: String(body.generalClass || '').trim().slice(0, 80),
          parentName: String(body.parentName || '').trim(),
          parentWhatsapp: String(body.parentWhatsapp || '').trim(),
          address: String(body.address || '').trim(),
          photoUrl: String(body.photoUrl || '').trim(),
          status: body.status || 'active',
          entryYear: Number(body.entryYear || new Date().getFullYear()),
          isDemo: false,
        })
        .returning()
    )[0];

    if (currentClassId) {
      const cls = (await db.select().from(classes).where(eq(classes.id, currentClassId)).limit(1))[0];
      if (cls) {
        await db
          .insert(studentEnrollments)
          .values({
            studentId: inserted.id,
            classId: cls.id,
            academicYearId: cls.academicYearId,
            pesantrenClass: inserted.pesantrenClass || cls.pesantrenLevel || 'IV (Empat)',
            generalClass: inserted.generalClass || '',
            status: 'active',
            isDemo: false,
          })
          .onConflictDoNothing();
      }
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'CREATE_STUDENT',
      entityType: 'student',
      entityId: inserted.id,
      summary: `Menambahkan santri baru: ${inserted.fullName}${nis ? ` (NIS: ${nis})` : ''}`,
      newValue: inserted,
    });
    broadcastEvent('data:changed', { entity: 'student' });
    res.status(201).json(inserted);
  } catch (error) {
    console.error('Create student error:', error);
    res.status(500).json({ error: 'Gagal menambahkan data santri.' });
  }
});

coreRouter.put('/students/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body || {};
    const existing = (await db.select().from(students).where(eq(students.id, id)).limit(1))[0];
    if (!existing) return res.status(404).json({ error: 'Data santri tidak ditemukan.' });

    const nis =
      body.nis !== undefined
        ? String(body.nis || '').trim() || null
        : getStudentNis(existing) || null;

    if (nis) {
      const otherStudents = await db
        .select({ id: students.id, fullName: students.fullName, nis: students.nis })
        .from(students)
        .where(ne(students.id, id));
      const dup = otherStudents.find((s) => s.nis && s.nis.trim().toLowerCase() === nis.toLowerCase());
      if (dup) {
        return res.status(409).json({
          error: `NIS "${nis}" sudah digunakan oleh ${dup.fullName}.`,
        });
      }
    }

    const nextClassId =
      body.currentClassId !== undefined
        ? body.currentClassId
          ? Number(body.currentClassId)
          : null
        : existing.currentClassId;

    const updated = (
      await db
        .update(students)
        .set({
          fullName: body.fullName !== undefined ? String(body.fullName).trim() : existing.fullName,
          nis,
          gender: body.gender !== undefined ? normalizeGender(body.gender) || 'L' : existing.gender,
          birthPlace: body.birthPlace !== undefined ? String(body.birthPlace).trim() : existing.birthPlace,
          birthDate: body.birthDate !== undefined ? String(body.birthDate).trim() : existing.birthDate,
          currentClassId: nextClassId,
          pesantrenClass:
            body.pesantrenClass !== undefined
              ? String(body.pesantrenClass).trim()
              : existing.pesantrenClass,
          generalClass:
            body.generalClass !== undefined
              ? String(body.generalClass).trim().slice(0, 80)
              : existing.generalClass,
          parentName: body.parentName !== undefined ? String(body.parentName).trim() : existing.parentName,
          parentWhatsapp:
            body.parentWhatsapp !== undefined
              ? String(body.parentWhatsapp).trim()
              : existing.parentWhatsapp,
          address: body.address !== undefined ? String(body.address).trim() : existing.address,
          photoUrl: body.photoUrl !== undefined ? String(body.photoUrl).trim() : existing.photoUrl,
          status: body.status !== undefined ? body.status : existing.status,
          entryYear: body.entryYear !== undefined ? Number(body.entryYear) : existing.entryYear,
          updatedAt: new Date(),
        })
        .where(eq(students.id, id))
        .returning()
    )[0];

    if (nextClassId) {
      const cls = (await db.select().from(classes).where(eq(classes.id, nextClassId)).limit(1))[0];
      if (cls) {
        await db
          .insert(studentEnrollments)
          .values({
            studentId: id,
            classId: cls.id,
            academicYearId: cls.academicYearId,
            pesantrenClass: updated.pesantrenClass || cls.pesantrenLevel || 'IV (Empat)',
            generalClass: updated.generalClass || '',
            status: 'active',
            isDemo: updated.isDemo,
          })
          .onConflictDoUpdate({
            target: [studentEnrollments.studentId, studentEnrollments.academicYearId],
            set: {
              classId: cls.id,
              pesantrenClass: updated.pesantrenClass || cls.pesantrenLevel || 'IV (Empat)',
              generalClass: updated.generalClass || '',
            },
          });
      }
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'UPDATE_STUDENT',
      entityType: 'student',
      entityId: id,
      summary: `Memperbarui data santri: ${updated.fullName}${existing.nis !== updated.nis ? ` (NIS: ${existing.nis || '-'} -> ${updated.nis || '-'})` : ''}`,
      oldValue: { fullName: existing.fullName, nis: existing.nis, gender: existing.gender, currentClassId: existing.currentClassId, generalClass: existing.generalClass },
      newValue: { fullName: updated.fullName, nis: updated.nis, gender: updated.gender, currentClassId: updated.currentClassId, generalClass: updated.generalClass },
    });
    broadcastEvent('data:changed', { entity: 'student' });
    res.json(updated);
  } catch (error) {
    console.error('Update student error:', error);
    res.status(500).json({ error: 'Gagal memperbarui data santri.' });
  }
});

// Update Kelas Umum manual oleh Admin, Wali Kelas, atau Guru Pengajar santri terkait
coreRouter.put('/students/:id/general-class', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!id) return res.status(400).json({ error: 'ID santri tidak valid.' });
    const generalClass = String(req.body?.generalClass ?? '').trim().slice(0, 80);
    const semesterId = Number(req.body?.semesterId || 0);

    const studentRow = (await db.select().from(students).where(eq(students.id, id)).limit(1))[0];
    if (!studentRow) return res.status(404).json({ error: 'Santri tidak ditemukan.' });

    const session = req.session!;
    if (!isSessionAdmin(session)) {
      const allowedClassIds = new Set<number>([
        ...session.homeroomClassIds,
        ...session.teacherAssignments.map((a) => a.classId),
      ]);
      const studentEnr = await db
        .select({ classId: studentEnrollments.classId })
        .from(studentEnrollments)
        .where(eq(studentEnrollments.studentId, id));
      const stuClasses = new Set<number>(studentEnr.map((e) => e.classId));
      if (studentRow.currentClassId) stuClasses.add(studentRow.currentClassId);
      const hasAccess = Array.from(stuClasses).some((cid) => allowedClassIds.has(cid));
      if (!hasAccess) {
        return res.status(403).json({
          error: 'Anda tidak memiliki akses untuk mengubah Kelas Umum santri ini.',
        });
      }
    }

    await db
      .update(students)
      .set({ generalClass, updatedAt: new Date() })
      .where(eq(students.id, id));

    let targetYearId = 0;
    if (semesterId) {
      const sem = (await db.select().from(semesters).where(eq(semesters.id, semesterId)).limit(1))[0];
      if (sem) targetYearId = sem.academicYearId;
    } else if (studentRow.currentClassId) {
      const cls = (await db.select().from(classes).where(eq(classes.id, studentRow.currentClassId)).limit(1))[0];
      if (cls) targetYearId = cls.academicYearId;
    }

    if (targetYearId) {
      await db
        .update(studentEnrollments)
        .set({ generalClass })
        .where(
          and(
            eq(studentEnrollments.studentId, id),
            eq(studentEnrollments.academicYearId, targetYearId)
          )
        );
    }

    await writeAuditLog({
      session,
      activeRole: req.activeRole,
      action: 'UPDATE_STUDENT_GENERAL_CLASS',
      entityType: 'student',
      entityId: id,
      summary: `Mengisi Kelas Umum ${studentRow.fullName}: "${studentRow.generalClass || '-'}" → "${generalClass || '-'}"`,
      oldValue: { generalClass: studentRow.generalClass || '' },
      newValue: { generalClass },
    });

    broadcastEvent('data:changed', { entity: 'student' });
    res.json({ ok: true, id, generalClass });
  } catch (error) {
    console.error('Update general class error:', error);
    res.status(500).json({ error: 'Gagal menyimpan Kelas Umum santri.' });
  }
});

coreRouter.delete('/students/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const existing = (await db.select().from(students).where(eq(students.id, id)).limit(1))[0];
    if (!existing) return res.status(404).json({ error: 'Santri tidak ditemukan.' });

    const hasGrades = await db.select({ id: grades.id }).from(grades).where(eq(grades.studentId, id)).limit(1);
    const hasReports = await db.select({ id: reportCards.id }).from(reportCards).where(eq(reportCards.studentId, id)).limit(1);
    if (hasGrades.length > 0 || hasReports.length > 0) {
      return res.status(409).json({
        error:
          'Santri ini sudah memiliki riwayat nilai/rapor akademik sehingga tidak dapat dihapus permanen. Gunakan opsi Nonaktifkan Santri.',
      });
    }

    await db.delete(students).where(eq(students.id, id));
    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'DELETE_STUDENT',
      entityType: 'student',
      entityId: id,
      summary: `Menghapus data santri (belum ada riwayat akademik): ${existing.fullName}`,
      oldValue: existing,
    });
    broadcastEvent('data:changed', { entity: 'student' });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete student error:', error);
    res.status(500).json({ error: 'Gagal menghapus data santri.' });
  }
});

// Direct student removal for teachers (and admins) scoped strictly to the teacher's own classes.
// Permanently removes selected inactive/departed students from the app in one atomic transaction.
coreRouter.post('/students/teacher-delete', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const uniqueIds = Array.from(
      new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))
    );
    if (uniqueIds.length === 0) {
      return res.status(400).json({ error: 'Pilih minimal satu santri yang ingin dihapus.' });
    }
    if (uniqueIds.length > 100) {
      return res.status(400).json({ error: 'Maksimal 100 santri dapat dihapus sekaligus.' });
    }

    const session = req.session!;
    const isAdmin = isSessionAdmin(session);

    const matched = await db
      .select({
        id: students.id,
        fullName: students.fullName,
        nis: students.nis,
        nism: students.nism,
        currentClassId: students.currentClassId,
        status: students.status,
      })
      .from(students)
      .where(inArray(students.id, uniqueIds));

    if (matched.length === 0) {
      return res.status(404).json({ error: 'Data santri tidak ditemukan atau sudah terhapus.' });
    }

    if (!isAdmin) {
      const allowedClassIds = new Set<number>([
        ...session.homeroomClassIds,
        ...session.teacherAssignments.map((a) => a.classId),
      ]);
      const unauthorized = matched.find(
        (s) => s.currentClassId === null || !allowedClassIds.has(s.currentClassId)
      );
      if (unauthorized) {
        return res.status(403).json({
          error: `Anda tidak memiliki izin menghapus santri "${unauthorized.fullName}" karena bukan anggota kelas Anda.`,
        });
      }
    }

    const validIds = matched.map((s) => s.id);
    const affectedClassIds = Array.from(
      new Set(
        matched
          .map((s) => s.currentClassId)
          .filter((cid): cid is number => cid !== null && cid > 0)
      )
    );

    // Atomic permanent delete (cascades grades, enrollments, rankings, report cards, notes, promotions)
    await db.transaction(async (tx) => {
      await tx.delete(students).where(inArray(students.id, validIds));
    });

    // Refresh automatic rankings on active semester for affected classes so remaining ranks stay accurate
    try {
      const activeSems = await db
        .select({ id: semesters.id })
        .from(semesters)
        .where(eq(semesters.isActive, true));
      for (const sem of activeSems) {
        for (const cid of affectedClassIds) {
          await recalculateClassAutoRankings(cid, sem.id);
        }
      }
    } catch (rankErr) {
      console.error('Non-fatal ranking refresh after student delete:', rankErr);
    }

    const previewNames = matched
      .slice(0, 5)
      .map((s) => s.fullName)
      .join(', ');
    await writeAuditLog({
      session,
      activeRole: req.activeRole,
      action: 'TEACHER_DELETE_STUDENTS',
      entityType: 'student',
      entityId: validIds.length === 1 ? validIds[0] : 'bulk',
      summary: `Menghapus langsung ${validIds.length} santri dari kelas: ${previewNames}${
        validIds.length > 5 ? ` (+${validIds.length - 5} lainnya)` : ''
      }`,
      oldValue: matched.map((s) => ({
        id: s.id,
        fullName: s.fullName,
        nis: getStudentNis(s),
        currentClassId: s.currentClassId,
      })),
    });

    await broadcastEvent('data:changed', { entity: 'student' });

    res.json({
      ok: true,
      deletedCount: validIds.length,
      deletedIds: validIds,
      message: `${validIds.length} data santri berhasil dihapus dari aplikasi.`,
    });
  } catch (error) {
    console.error('Teacher delete students error:', error);
    res.status(500).json({ error: 'Gagal menghapus data santri.' });
  }
});

// Excel Bulk Import Students — auto-creates classes per (className, gender, academicYearId), single NIS, never deletes existing
coreRouter.post('/students/import', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      return res.status(400).json({ error: 'Tidak ada baris data santri untuk diimpor.' });
    }
    if (rows.length > 2000) {
      return res.status(400).json({ error: 'Maksimal 2.000 baris santri per proses impor.' });
    }

    const duplicateMode = req.body?.duplicateMode === 'update' ? 'update' : 'skip';
    const requestedYearId = Number(req.body?.academicYearId || 0);
    let targetYear = requestedYearId
      ? (await db.select().from(academicYears).where(eq(academicYears.id, requestedYearId)).limit(1))[0]
      : null;
    if (!targetYear) {
      targetYear = await ensureActiveAcademicYearForImport(req.body?.academicYearName);
    }

    let imported = 0;
    let updated = 0;
    let skipped = 0;
    const createdClasses: Array<{ id: number; name: string; genderGroup: ClassGenderGroup }> = [];
    const errors: Array<{ row: number; message: string }> = [];
    const chunkList = <T,>(arr: T[], size = 100): T[][] => {
      const out: T[][] = [];
      for (let k = 0; k < arr.length; k += size) out.push(arr.slice(k, k + size));
      return out;
    };

    await db.transaction(async (tx) => {
      const allClasses = await tx
        .select()
        .from(classes)
        .where(eq(classes.academicYearId, targetYear!.id));
      const allSubjs = await tx
        .select()
        .from(subjects)
        .where(eq(subjects.isActive, true))
        .orderBy(asc(subjects.displayOrder));
      const existingAll = await tx.select().from(students);

      const classByKey = new Map<string, (typeof allClasses)[number]>();
      for (const c of allClasses) {
        classByKey.set(`${c.name.trim().toLowerCase()}::${normalizeClassGenderGroup(c.genderGroup)}`, c);
      }
      const byNis = new Map<string, (typeof existingAll)[number]>();
      for (const st of existingAll) {
        const k = getStudentNis(st).toLowerCase();
        if (k) byNis.set(k, st);
      }

      const missingClasses = new Map<
        string,
        { name: string; genderGroup: ClassGenderGroup; pesantrenLevel: string }
      >();
      const validRows: Array<{
        fullName: string;
        nis: string | null;
        gender: 'L' | 'P';
        clsKey: string;
        birthPlace: string;
        birthDate: string;
        pesantrenClass: string;
        parentName: string;
        parentWhatsapp: string;
        address: string;
        entryYear: number;
      }> = [];
      const currentYear = new Date().getFullYear();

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
        const lowerClass = className.toLowerCase();
        const combinedKey = className ? `${lowerClass}::LP` : '';
        const targetClassGender: ClassGenderGroup =
          className && (classByKey.has(combinedKey) || isCombinedClassName(className))
            ? 'LP'
            : gender;
        const clsKey = className ? `${lowerClass}::${targetClassGender}` : '';
        if (clsKey && !classByKey.has(clsKey) && !missingClasses.has(clsKey)) {
          missingClasses.set(clsKey, {
            name: className,
            genderGroup: targetClassGender,
            pesantrenLevel: String(r.pesantrenClass || className).trim(),
          });
        }
        const entryYearNum = Number(r.entryYear);
        validRows.push({
          fullName,
          nis,
          gender,
          clsKey,
          birthPlace: String(r.birthPlace || '').trim(),
          birthDate: String(r.birthDate || '').trim(),
          pesantrenClass: String(r.pesantrenClass || '').trim(),
          parentName: String(r.parentName || '').trim(),
          parentWhatsapp: String(r.parentWhatsapp || '').trim(),
          address: String(r.address || '').trim(),
          entryYear: Number.isFinite(entryYearNum) && entryYearNum >= 2000 ? entryYearNum : currentYear,
        });
      }

      if (missingClasses.size > 0) {
        let nextOrder = classByKey.size + 1;
        const payloads = Array.from(missingClasses.values()).map((m) => ({
          name: m.name,
          genderGroup: m.genderGroup,
          pesantrenLevel: m.pesantrenLevel,
          levelOrder: nextOrder++,
          academicYearId: targetYear!.id,
          isActive: true,
          isDemo: false,
        }));
        const insertedCls = await tx.insert(classes).values(payloads).returning();
        const csPayloads: Array<typeof classSubjects.$inferInsert> = [];
        for (const nc of insertedCls) {
          const g: ClassGenderGroup = normalizeClassGenderGroup(nc.genderGroup);
          classByKey.set(`${nc.name.trim().toLowerCase()}::${g}`, nc);
          createdClasses.push({ id: nc.id, name: nc.name, genderGroup: g });
          const defaultSubjs = await resolveDefaultSubjectIdsForNewClass(tx, nc.name, allSubjs);
          for (const s of defaultSubjs) {
            csPayloads.push({
              classId: nc.id,
              subjectId: s.subjectId,
              isRequired: true,
              displayOrder: s.displayOrder,
              isDemo: false,
            });
          }
        }
        for (const chunk of chunkList(csPayloads, 250)) {
          await tx.insert(classSubjects).values(chunk).onConflictDoNothing();
        }
      }

      type InsItem = { values: typeof students.$inferInsert; classId: number | null; pesantrenClass: string };
      type UpdItem = {
        id: number;
        fullName: string;
        nis: string | null;
        gender: 'L' | 'P';
        birthPlace: string;
        birthDate: string;
        currentClassId: number | null;
        pesantrenClass: string;
        parentName: string;
        parentWhatsapp: string;
        address: string;
        matchedClassId: number | null;
      };
      const toInsert: InsItem[] = [];
      const pendingInsertByNis = new Map<string, InsItem>();
      const pendingUpdateById = new Map<number, UpdItem>();

      for (const row of validRows) {
        const matchedClass = row.clsKey ? classByKey.get(row.clsKey) || null : null;
        const nisKey = row.nis ? row.nis.toLowerCase() : '';
        const existing = nisKey ? byNis.get(nisKey) || null : null;
        if (existing) {
          if (duplicateMode === 'skip') {
            skipped++;
            continue;
          }
          const prev = pendingUpdateById.get(existing.id);
          const nextPes = String(
            row.pesantrenClass || matchedClass?.pesantrenLevel || prev?.pesantrenClass || existing.pesantrenClass || 'IV (Empat)'
          ).trim();
          pendingUpdateById.set(existing.id, {
            id: existing.id,
            fullName: row.fullName,
            nis: row.nis ?? prev?.nis ?? existing.nis,
            gender: row.gender,
            birthPlace: row.birthPlace || prev?.birthPlace || existing.birthPlace || '',
            birthDate: row.birthDate || prev?.birthDate || existing.birthDate || '',
            currentClassId: matchedClass?.id ?? prev?.currentClassId ?? existing.currentClassId,
            pesantrenClass: nextPes,
            parentName: row.parentName || prev?.parentName || existing.parentName || '',
            parentWhatsapp: row.parentWhatsapp || prev?.parentWhatsapp || existing.parentWhatsapp || '',
            address: row.address || prev?.address || existing.address || '',
            matchedClassId: matchedClass?.id ?? prev?.matchedClassId ?? null,
          });
          updated++;
        } else if (nisKey && pendingInsertByNis.has(nisKey)) {
          if (duplicateMode === 'skip') {
            skipped++;
            continue;
          }
          const prevIns = pendingInsertByNis.get(nisKey)!;
          prevIns.values = {
            ...prevIns.values,
            fullName: row.fullName,
            gender: row.gender,
            currentClassId: matchedClass?.id ?? prevIns.values.currentClassId ?? null,
          };
          if (matchedClass) prevIns.classId = matchedClass.id;
          updated++;
        } else {
          const pes = row.pesantrenClass || matchedClass?.pesantrenLevel || 'IV (Empat)';
          const entry: InsItem = {
            values: {
              fullName: row.fullName,
              nis: row.nis,
              nism: null,
              nisn: null,
              gender: row.gender,
              birthPlace: row.birthPlace,
              birthDate: row.birthDate,
              currentClassId: matchedClass?.id ?? null,
              pesantrenClass: pes,
              parentName: row.parentName,
              parentWhatsapp: row.parentWhatsapp,
              address: row.address,
              status: 'active',
              entryYear: row.entryYear,
              isDemo: false,
            },
            classId: matchedClass?.id ?? null,
            pesantrenClass: pes,
          };
          toInsert.push(entry);
          if (nisKey) pendingInsertByNis.set(nisKey, entry);
          imported++;
        }
      }

      const enrollMap = new Map<number, typeof studentEnrollments.$inferInsert>();
      const now = new Date();
      for (const batch of chunkList(toInsert, 100)) {
        const created = await tx
          .insert(students)
          .values(batch.map((b) => b.values))
          .returning({ id: students.id, currentClassId: students.currentClassId, pesantrenClass: students.pesantrenClass });
        for (let idx = 0; idx < created.length; idx++) {
          const c = created[idx];
          const cid = batch[idx]?.classId ?? c.currentClassId;
          if (cid) {
            enrollMap.set(c.id, {
              studentId: c.id,
              classId: cid,
              academicYearId: targetYear!.id,
              pesantrenClass: c.pesantrenClass || batch[idx]?.pesantrenClass || 'IV (Empat)',
              status: 'active',
              isDemo: false,
            });
          }
        }
      }

      for (const batch of chunkList(Array.from(pendingUpdateById.values()), 100)) {
        const tuples = batch.map(
          (u) =>
            sql`(${u.id}::int, ${u.fullName}::text, ${u.nis}::text, ${u.gender}::text, ${u.birthPlace}::text, ${u.birthDate}::text, ${u.currentClassId}::int, ${u.pesantrenClass}::text, ${u.parentName}::text, ${u.parentWhatsapp}::text, ${u.address}::text, ${now}::timestamp)`
        );
        await tx.execute(sql`
          UPDATE students AS s
          SET
            full_name = v.full_name,
            nis = v.nis,
            gender = v.gender,
            birth_place = v.birth_place,
            birth_date = v.birth_date,
            current_class_id = v.current_class_id,
            pesantren_class = v.pesantren_class,
            parent_name = v.parent_name,
            parent_whatsapp = v.parent_whatsapp,
            address = v.address,
            updated_at = v.updated_at
          FROM (VALUES ${sql.join(tuples, sql`, `)}) AS v(
            id, full_name, nis, gender, birth_place, birth_date,
            current_class_id, pesantren_class, parent_name, parent_whatsapp, address, updated_at
          )
          WHERE s.id = v.id
        `);
        for (const u of batch) {
          if (u.matchedClassId) {
            enrollMap.set(u.id, {
              studentId: u.id,
              classId: u.matchedClassId,
              academicYearId: targetYear!.id,
              pesantrenClass: u.pesantrenClass,
              status: 'active',
              isDemo: false,
            });
          }
        }
      }

      for (const batch of chunkList(Array.from(enrollMap.values()), 100)) {
        await tx
          .insert(studentEnrollments)
          .values(batch)
          .onConflictDoUpdate({
            target: [studentEnrollments.studentId, studentEnrollments.academicYearId],
            set: {
              classId: sql`excluded.class_id`,
              pesantrenClass: sql`excluded.pesantren_class`,
            },
          });
      }
    });

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'IMPORT_STUDENTS',
      entityType: 'student',
      summary: `Impor Excel santri: ${imported} baru, ${updated} diperbarui, ${skipped} dilewati, ${createdClasses.length} kelas baru otomatis, ${errors.length} gagal`,
    });
    await broadcastEvent('data:changed', { entity: 'student' });
    res.json({
      imported,
      updated,
      skipped,
      createdClasses,
      academicYearName: targetYear.name,
      failed: errors.length,
      errors,
    });
  } catch (error) {
    console.error('Import students error:', error);
    res.status(500).json({ error: 'Gagal mengimpor data santri.' });
  }
});

// ================= TEACHERS & PIN/ACTIVATION MANAGEMENT =================
coreRouter.get('/teachers/activation-window', requireAuth, requireRole(['admin']), async (_req, res) => {
  try {
    const appSettings = await getAppSettings();
    res.json({ activationOpen: appSettings.teacherPinActivationOpen !== false });
  } catch (error) {
    console.error('Get activation window error:', error);
    res.status(500).json({ error: 'Gagal memuat status masa pembuatan PIN guru.' });
  }
});

coreRouter.put('/teachers/activation-window', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const rawOpen = req.body?.activationOpen ?? req.body?.open;
    const activationOpen = Boolean(rawOpen);
    await setSettingMeta('teacherPinActivationOpen', activationOpen, req.session!.profileId);
    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'TOGGLE_TEACHER_ACTIVATION_WINDOW',
      entityType: 'system',
      summary: activationOpen
        ? 'Admin membuka masa pembuatan PIN guru secara global'
        : 'Admin menutup masa pembuatan PIN guru secara global',
    });
    await broadcastEvent('data:changed', { entity: 'teacher' });
    res.json({
      ok: true,
      activationOpen,
      message: activationOpen
        ? 'Masa pembuatan PIN guru DIBUKA. Guru yang belum memiliki PIN dapat langsung membuat PIN 6 angka.'
        : 'Masa pembuatan PIN guru DITUTUP. Hanya guru dengan izin khusus atau yang direset PIN-nya yang dapat membuat PIN.',
    });
  } catch (error) {
    console.error('Toggle activation window error:', error);
    res.status(500).json({ error: 'Gagal mengubah status masa pembuatan PIN guru.' });
  }
});

coreRouter.post('/teachers/:id/allow-pin-setup', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const teacherId = Number(req.params.id);
    const rawAllow = req.body?.allowPinSetup ?? req.body?.allow;
    const allowPinSetup = rawAllow !== false;
    const teacher = (await db.select().from(teachers).where(eq(teachers.id, teacherId)).limit(1))[0];
    if (!teacher) return res.status(404).json({ error: 'Data guru tidak ditemukan.' });

    await db
      .update(teachers)
      .set({ allowPinSetup, updatedAt: new Date() })
      .where(eq(teachers.id, teacherId));

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'TOGGLE_TEACHER_ALLOW_PIN_SETUP',
      entityType: 'teacher',
      entityId: teacherId,
      summary: allowPinSetup
        ? `Admin membuka izin pembuatan PIN khusus untuk guru ${teacher.fullName}`
        : `Admin menutup izin pembuatan PIN khusus untuk guru ${teacher.fullName}`,
    });
    await broadcastEvent('data:changed', { entity: 'teacher' });
    res.json({
      ok: true,
      allowPinSetup,
      message: allowPinSetup
        ? `Pembuatan PIN untuk ${teacher.fullName} telah dibuka.`
        : `Izin pembuatan PIN khusus untuk ${teacher.fullName} ditutup.`,
    });
  } catch (error) {
    console.error('Toggle teacher allowPinSetup error:', error);
    res.status(500).json({ error: 'Gagal memperbarui izin pembuatan PIN guru.' });
  }
});

coreRouter.get('/teachers', requireAuth, requireRole(['admin']), async (_req, res) => {
  try {
    const now = new Date();
    const [
      tRows,
      profRows,
      roleRows,
      taRows,
      haRows,
      clsRows,
      subjRows,
      codeRows,
      sessCountRows,
      gradeEnteredIds,
      gradeUpdatedIds,
    ] = await Promise.all([
      db.select().from(teachers).orderBy(asc(teachers.fullName)),
      db
        .select({
          id: profiles.id,
          isActive: profiles.isActive,
          hasPin: sql<boolean>`(${profiles.passwordHash} IS NOT NULL AND ${profiles.passwordHash} <> '')`,
          mustChangePin: profiles.mustChangePin,
          activatedAt: profiles.activatedAt,
          pinSetAt: profiles.pinSetAt,
          lastLoginAt: profiles.lastLoginAt,
        })
        .from(profiles),
      db.select({ profileId: userRoles.profileId, role: userRoles.role }).from(userRoles),
      db
        .select({
          id: teacherAssignments.id,
          teacherId: teacherAssignments.teacherId,
          classId: teacherAssignments.classId,
          subjectId: teacherAssignments.subjectId,
        })
        .from(teacherAssignments),
      db
        .select({
          id: homeroomAssignments.id,
          teacherId: homeroomAssignments.teacherId,
          classId: homeroomAssignments.classId,
        })
        .from(homeroomAssignments),
      db
        .select({ id: classes.id, name: classes.name, genderGroup: classes.genderGroup })
        .from(classes),
      db.select({ id: subjects.id, name: subjects.name }).from(subjects),
      db
        .select({
          teacherId: teacherActivationCodes.teacherId,
          codeHint: teacherActivationCodes.codeHint,
          expiresAt: teacherActivationCodes.expiresAt,
          createdAt: teacherActivationCodes.createdAt,
        })
        .from(teacherActivationCodes)
        .where(and(isNull(teacherActivationCodes.usedAt), gt(teacherActivationCodes.expiresAt, now)))
        .orderBy(desc(teacherActivationCodes.createdAt)),
      db
        .select({
          profileId: userSessions.profileId,
          cnt: sql<number>`count(*)::int`,
        })
        .from(userSessions)
        .where(and(isNull(userSessions.revokedAt), gt(userSessions.expiresAt, now)))
        .groupBy(userSessions.profileId),
      db.selectDistinct({ id: grades.enteredById }).from(grades),
      db.selectDistinct({ id: grades.updatedById }).from(grades),
    ]);

    const profMap = new Map(profRows.map((p) => [p.id, p]));
    const clsMap = new Map(clsRows.map((c) => [c.id, c]));
    const subjMap = new Map(subjRows.map((s) => [s.id, s.name]));

    const latestCodeByTeacher = new Map<number, (typeof codeRows)[number]>();
    for (const c of codeRows) {
      if (!latestCodeByTeacher.has(c.teacherId)) latestCodeByTeacher.set(c.teacherId, c);
    }
    const sessCountByProfile = new Map<number, number>(
      sessCountRows.map((s) => [s.profileId, Number(s.cnt) || 0])
    );
    const gradeProfileIds = new Set<number>();
    for (const g of gradeEnteredIds) {
      if (g.id) gradeProfileIds.add(g.id);
    }
    for (const g of gradeUpdatedIds) {
      if (g.id) gradeProfileIds.add(g.id);
    }

    res.json(
      tRows.map((t) => {
        const prof = t.profileId ? profMap.get(t.profileId) : null;
        const hasPin = Boolean(prof?.hasPin);
        const activeCode = latestCodeByTeacher.get(t.id) || null;
        let accountStatus: TeacherAccountStatus;
        if (!t.isActive || (prof && !prof.isActive)) {
          accountStatus = 'dinonaktifkan';
        } else if (hasPin) {
          accountStatus = 'aktif';
        } else {
          accountStatus = 'belum_membuat_pin';
        }

        const myAssignments = taRows.filter((a) => a.teacherId === t.id);
        const myHomerooms = haRows.filter((h) => h.teacherId === t.id);
        const hasAcademicHistory =
          myAssignments.length > 0 ||
          myHomerooms.length > 0 ||
          Boolean(t.profileId && gradeProfileIds.has(t.profileId));

        return {
          ...t,
          gender: (t.gender === 'P' ? 'P' : 'L') as 'L' | 'P',
          title: t.title || '',
          phone: t.phone || '',
          email: t.email || '',
          allowPinSetup: Boolean(t.allowPinSetup),
          roles: t.profileId
            ? (roleRows.filter((r) => r.profileId === t.profileId).map((r) => r.role) as RoleType[])
            : ['teacher' as RoleType],
          accountStatus,
          hasPin,
          mustChangePin: Boolean(prof?.mustChangePin),
          activatedAt: prof?.activatedAt ? prof.activatedAt.toISOString() : null,
          pinSetAt: prof?.pinSetAt ? prof.pinSetAt.toISOString() : null,
          lastLoginAt: prof?.lastLoginAt ? prof.lastLoginAt.toISOString() : null,
          activeActivationCodeExpiry: activeCode ? activeCode.expiresAt.toISOString() : null,
          activeActivationCodeHint: activeCode ? activeCode.codeHint : null,
          activeSessionCount: t.profileId ? sessCountByProfile.get(t.profileId) || 0 : 0,
          hasAcademicHistory,
          assignments: myAssignments.map((a) => {
            const cls = clsMap.get(a.classId);
            return {
              id: a.id,
              classId: a.classId,
              className: cls?.name || '-',
              genderGroup: normalizeClassGenderGroup(cls?.genderGroup),
              subjectId: a.subjectId,
              subjectName: subjMap.get(a.subjectId) || '-',
            };
          }),
          homeroomClasses: myHomerooms.map((h) => {
            const cls = clsMap.get(h.classId);
            return {
              id: h.id,
              classId: h.classId,
              className: cls?.name || '-',
              genderGroup: normalizeClassGenderGroup(cls?.genderGroup),
            };
          }),
        };
      })
    );
  } catch (error) {
    console.error('List teachers error:', error);
    res.status(500).json({ error: 'Gagal memuat data guru.' });
  }
});

coreRouter.post('/teachers', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const fullName = String(b.fullName || '').trim();
    if (!fullName) return res.status(400).json({ error: 'Nama lengkap guru wajib diisi.' });

    const gender: 'L' | 'P' = normalizeGender(b.gender) || 'L';
    const existingTeachers = await db.select({ teacherCode: teachers.teacherCode }).from(teachers);
    const codeSet = new Set(existingTeachers.map((t) => (t.teacherCode || '').toLowerCase()));
    let teacherCode = String(b.teacherCode || '').trim();
    if (!teacherCode) {
      let n = existingTeachers.length + 1;
      while (codeSet.has(`gr-${String(n).padStart(3, '0')}`)) n++;
      teacherCode = `GR-${String(n).padStart(3, '0')}`;
    } else if (codeSet.has(teacherCode.toLowerCase())) {
      return res.status(409).json({ error: `Kode guru "${teacherCode}" sudah digunakan.` });
    }

    const tempPin = String(b.tempPin || '').trim();
    if (tempPin && tempPin.length < 6) {
      return res.status(400).json({ error: 'PIN sementara minimal 6 digit/karakter.' });
    }

    const username = `guru_${teacherCode.toLowerCase().replace(/[^a-z0-9]/g, '')}_${Date.now().toString(36).slice(-4)}`;
    const prof = (
      await db
        .insert(profiles)
        .values({
          username,
          email: b.email ? String(b.email).trim().toLowerCase() : null,
          passwordHash: tempPin ? hashPassword(tempPin) : null,
          mustChangePin: Boolean(tempPin),
          fullName: `${fullName}${b.title ? ', ' + String(b.title).trim() : ''}`,
          phone: String(b.phone || '').trim(),
          isActive: b.isActive !== false,
          isDemo: false,
        })
        .returning()
    )[0];

    await db.insert(userRoles).values({ profileId: prof.id, role: 'teacher' }).onConflictDoNothing();

    const created = (
      await db
        .insert(teachers)
        .values({
          profileId: prof.id,
          fullName,
          title: String(b.title || '').trim(),
          teacherCode,
          gender,
          phone: String(b.phone || '').trim(),
          email: String(b.email || '').trim().toLowerCase(),
          username: prof.username,
          isActive: b.isActive !== false,
          allowPinSetup: !tempPin,
          isDemo: false,
        })
        .returning()
    )[0];

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'CREATE_TEACHER',
      entityType: 'teacher',
      entityId: created.id,
      summary: `Menambahkan guru baru: ${created.fullName} (${teacherCode})`,
    });
    broadcastEvent('data:changed', { entity: 'teacher' });
    res.status(201).json({ ...created });
  } catch (error) {
    console.error('Create teacher error:', error);
    res.status(500).json({ error: 'Gagal menambahkan data guru.' });
  }
});

coreRouter.put('/teachers/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const existing = (await db.select().from(teachers).where(eq(teachers.id, id)).limit(1))[0];
    if (!existing) return res.status(404).json({ error: 'Data guru tidak ditemukan.' });

    const nextActive = b.isActive !== undefined ? Boolean(b.isActive) : existing.isActive;
    const updated = (
      await db
        .update(teachers)
        .set({
          fullName: b.fullName !== undefined ? String(b.fullName).trim() : existing.fullName,
          title: b.title !== undefined ? String(b.title).trim() : existing.title,
          teacherCode: b.teacherCode !== undefined ? String(b.teacherCode).trim() : existing.teacherCode,
          gender: b.gender !== undefined ? normalizeGender(b.gender) || 'L' : existing.gender,
          phone: b.phone !== undefined ? String(b.phone).trim() : existing.phone,
          email: b.email !== undefined ? String(b.email).trim().toLowerCase() : existing.email,
          isActive: nextActive,
          updatedAt: new Date(),
        })
        .where(eq(teachers.id, id))
        .returning()
    )[0];

    if (existing.profileId) {
      await db
        .update(profiles)
        .set({
          fullName: `${updated.fullName}${updated.title ? ', ' + updated.title : ''}`,
          email: updated.email || null,
          phone: updated.phone || null,
          isActive: nextActive,
          updatedAt: new Date(),
        })
        .where(eq(profiles.id, existing.profileId));

      // Revoke all active sessions immediately when teacher is deactivated
      if (!nextActive) {
        await revokeAllProfileSessions(existing.profileId);
      }
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'UPDATE_TEACHER',
      entityType: 'teacher',
      entityId: id,
      summary: `Memperbarui data guru: ${updated.fullName} (aktif=${nextActive})`,
    });
    broadcastEvent('data:changed', { entity: 'teacher' });
    res.json(updated);
  } catch (error) {
    console.error('Update teacher error:', error);
    res.status(500).json({ error: 'Gagal memperbarui data guru.' });
  }
});

// Generate single one-time activation code for a teacher
coreRouter.post('/teachers/:id/activation-code', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const teacherId = Number(req.params.id);
    const teacher = (await db.select().from(teachers).where(eq(teachers.id, teacherId)).limit(1))[0];
    if (!teacher) return res.status(404).json({ error: 'Data guru tidak ditemukan.' });
    if (!teacher.isActive) {
      return res.status(400).json({ error: 'Aktifkan akun guru terlebih dahulu sebelum membuat kode aktivasi.' });
    }

    const expiryDays = Math.max(1, Math.min(30, Number(req.body?.expiryDays || 7)));
    const now = new Date();
    // Invalidate any previous unused codes for this teacher
    await db
      .update(teacherActivationCodes)
      .set({ usedAt: now })
      .where(and(eq(teacherActivationCodes.teacherId, teacherId), isNull(teacherActivationCodes.usedAt)));

    const code = generateActivationCode();
    const expiresAt = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000);
    await db.insert(teacherActivationCodes).values({
      teacherId,
      codeHash: hashActivationCode(code),
      codeHint: `***${code.slice(-3)}`,
      expiresAt,
      createdById: req.session!.profileId,
    });

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'GENERATE_TEACHER_ACTIVATION_CODE',
      entityType: 'teacher',
      entityId: teacherId,
      summary: `Membuat kode aktivasi sekali pakai untuk guru ${teacher.fullName} (berlaku ${expiryDays} hari)`,
    });

    invalidateReferenceCache('public_teachers');
    res.json({
      teacherId,
      fullName: teacher.fullName,
      teacherCode: teacher.teacherCode,
      code,
      expiresAt: expiresAt.toISOString(),
    });
  } catch (error) {
    console.error('Generate activation code error:', error);
    res.status(500).json({ error: 'Gagal membuat kode aktivasi guru.' });
  }
});

// Generate bulk one-time activation codes (for all active teachers without PIN, or specified IDs)
coreRouter.post('/teachers/activation-codes/bulk', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const requestedIds: number[] = Array.isArray(req.body?.teacherIds)
      ? req.body.teacherIds.map(Number).filter(Boolean)
      : [];
    const expiryDays = Math.max(1, Math.min(30, Number(req.body?.expiryDays || 7)));

    const [tRows, pRows] = await Promise.all([
      db.select().from(teachers).where(eq(teachers.isActive, true)).orderBy(asc(teachers.fullName)),
      db
        .select({
          id: profiles.id,
          hasPin: sql<boolean>`(${profiles.passwordHash} IS NOT NULL AND ${profiles.passwordHash} <> '')`,
        })
        .from(profiles),
    ]);
    const profMap = new Map(pRows.map((p) => [p.id, p]));

    const targets = tRows.filter((t) => {
      if (requestedIds.length > 0) return requestedIds.includes(t.id);
      const prof = t.profileId ? profMap.get(t.profileId) : null;
      return !prof?.hasPin;
    });

    const now = new Date();
    const expiresAt = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000);
    const results: Array<{
      teacherId: number;
      fullName: string;
      teacherCode: string | null;
      code: string;
      expiresAt: string;
    }> = [];

    for (const t of targets) {
      await db
        .update(teacherActivationCodes)
        .set({ usedAt: now })
        .where(and(eq(teacherActivationCodes.teacherId, t.id), isNull(teacherActivationCodes.usedAt)));
      const code = generateActivationCode();
      await db.insert(teacherActivationCodes).values({
        teacherId: t.id,
        codeHash: hashActivationCode(code),
        codeHint: `***${code.slice(-3)}`,
        expiresAt,
        createdById: req.session!.profileId,
      });
      results.push({
        teacherId: t.id,
        fullName: t.fullName,
        teacherCode: t.teacherCode,
        code,
        expiresAt: expiresAt.toISOString(),
      });
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'BULK_GENERATE_ACTIVATION_CODES',
      entityType: 'teacher',
      summary: `Membuat ${results.length} kode aktivasi guru secara massal`,
    });

    invalidateReferenceCache('public_teachers');
    res.json({ count: results.length, codes: results });
  } catch (error) {
    console.error('Bulk activation code error:', error);
    res.status(500).json({ error: 'Gagal membuat kode aktivasi massal.' });
  }
});

// Reset teacher PIN (clears PIN, revokes all active sessions immediately, and re-opens direct 6-digit PIN creation for this teacher)
coreRouter.post('/teachers/:id/reset-pin', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const teacherId = Number(req.params.id);
    const teacher = (await db.select().from(teachers).where(eq(teachers.id, teacherId)).limit(1))[0];
    if (!teacher) return res.status(404).json({ error: 'Data guru tidak ditemukan.' });

    const now = new Date();
    if (teacher.profileId) {
      await db
        .update(profiles)
        .set({
          passwordHash: null,
          pinSetAt: null,
          mustChangePin: false,
          updatedAt: now,
        })
        .where(eq(profiles.id, teacher.profileId));
      await revokeAllProfileSessions(teacher.profileId);
    }

    await db
      .update(teachers)
      .set({ allowPinSetup: true, updatedAt: now })
      .where(eq(teachers.id, teacherId));

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'RESET_TEACHER_PIN',
      entityType: 'teacher',
      entityId: teacherId,
      summary: `Admin mereset PIN guru ${teacher.fullName}, mencabut semua sesi perangkat, dan membuka kembali pembuatan PIN langsung`,
    });
    await broadcastEvent('data:changed', { entity: 'teacher' });
    res.json({
      ok: true,
      message: `PIN ${teacher.fullName} berhasil direset dan seluruh perangkat telah dikeluarkan. Guru dapat langsung membuat PIN 6 angka baru.`,
    });
  } catch (error) {
    console.error('Reset teacher PIN error:', error);
    res.status(500).json({ error: 'Gagal mereset PIN guru.' });
  }
});

// Admin sets temporary PIN (forces teacher to change PIN on next login & revokes existing sessions)
coreRouter.post('/teachers/:id/temp-pin', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const teacherId = Number(req.params.id);
    const tempPin = String(req.body?.tempPin || '').trim();
    if (tempPin.length < 6) {
      return res.status(400).json({ error: 'PIN sementara minimal 6 digit atau 6 karakter.' });
    }
    const teacher = (await db.select().from(teachers).where(eq(teachers.id, teacherId)).limit(1))[0];
    if (!teacher) return res.status(404).json({ error: 'Data guru tidak ditemukan.' });

    const now = new Date();
    let profileId = teacher.profileId;
    if (!profileId) {
      const createdProf = (
        await db
          .insert(profiles)
          .values({
            username: teacher.username || `guru_${teacher.id}_${Date.now().toString(36)}`,
            fullName: `${teacher.fullName}${teacher.title ? ', ' + teacher.title : ''}`,
            phone: teacher.phone || null,
            passwordHash: hashPassword(tempPin),
            mustChangePin: true,
            isActive: teacher.isActive,
            isDemo: false,
          })
          .returning()
      )[0];
      profileId = createdProf.id;
      await db.update(teachers).set({ profileId }).where(eq(teachers.id, teacherId));
      await db.insert(userRoles).values({ profileId, role: 'teacher' }).onConflictDoNothing();
    } else {
      await db
        .update(profiles)
        .set({
          passwordHash: hashPassword(tempPin),
          mustChangePin: true,
          updatedAt: now,
        })
        .where(eq(profiles.id, profileId));
      await revokeAllProfileSessions(profileId);
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'SET_TEACHER_TEMP_PIN',
      entityType: 'teacher',
      entityId: teacherId,
      summary: `Admin mengatur PIN sementara untuk guru ${teacher.fullName} (wajib diganti saat masuk)`,
    });
    broadcastEvent('data:changed', { entity: 'teacher' });
    res.json({ ok: true, message: 'PIN sementara tersimpan. Guru wajib mengganti PIN saat login berikutnya.' });
  } catch (error) {
    console.error('Set temp PIN error:', error);
    res.status(500).json({ error: 'Gagal mengatur PIN sementara.' });
  }
});

// Revoke all active device sessions for a teacher
coreRouter.post('/teachers/:id/revoke-sessions', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const teacherId = Number(req.params.id);
    const teacher = (await db.select().from(teachers).where(eq(teachers.id, teacherId)).limit(1))[0];
    if (!teacher) return res.status(404).json({ error: 'Data guru tidak ditemukan.' });
    if (teacher.profileId) {
      await revokeAllProfileSessions(teacher.profileId);
    }
    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'REVOKE_TEACHER_SESSIONS',
      entityType: 'teacher',
      entityId: teacherId,
      summary: `Admin mengeluarkan seluruh sesi login perangkat milik guru ${teacher.fullName}`,
    });
    res.json({ ok: true, message: 'Semua sesi login perangkat guru telah dikeluarkan.' });
  } catch (error) {
    console.error('Revoke teacher sessions error:', error);
    res.status(500).json({ error: 'Gagal mengeluarkan sesi perangkat guru.' });
  }
});

// Teacher assignments (mapel & kelas) + homeroom assignment
coreRouter.put('/teachers/:id/assignments', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const teacherId = Number(req.params.id);
    const activeYear = await ensureActiveAcademicYearForImport();
    const academicYearId = Number(req.body?.academicYearId || activeYear.id);

    const pairs: Array<{ classId: number; subjectId: number }> = Array.isArray(req.body?.assignments)
      ? req.body.assignments
      : [];
    const homeroomClassId: number | null = req.body?.homeroomClassId
      ? Number(req.body.homeroomClassId)
      : null;

    await db
      .delete(teacherAssignments)
      .where(
        and(
          eq(teacherAssignments.teacherId, teacherId),
          eq(teacherAssignments.academicYearId, academicYearId)
        )
      );

    for (const p of pairs) {
      await db
        .insert(teacherAssignments)
        .values({
          teacherId,
          classId: Number(p.classId),
          subjectId: Number(p.subjectId),
          academicYearId,
          isDemo: false,
        })
        .onConflictDoNothing();
    }

    if (req.body?.homeroomClassId !== undefined) {
      await db
        .delete(homeroomAssignments)
        .where(
          and(
            eq(homeroomAssignments.teacherId, teacherId),
            eq(homeroomAssignments.academicYearId, academicYearId)
          )
        );
      if (homeroomClassId) {
        await db
          .insert(homeroomAssignments)
          .values({
            teacherId,
            classId: homeroomClassId,
            academicYearId,
            isDemo: false,
          })
          .onConflictDoUpdate({
            target: [homeroomAssignments.classId, homeroomAssignments.academicYearId],
            set: { teacherId },
          });
      }
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'UPDATE_TEACHER_ASSIGNMENTS',
      entityType: 'teacher',
      entityId: teacherId,
      summary: `Memperbarui penugasan guru (${pairs.length} mapel-kelas)`,
    });
    broadcastEvent('data:changed', { entity: 'teacher' });
    res.json({ ok: true });
  } catch (error) {
    console.error('Update teacher assignments error:', error);
    res.status(500).json({ error: 'Gagal menyimpan penugasan guru.' });
  }
});

// Excel Import Teachers — NEVER requires email/PIN, NEVER overwrites existing teacher PIN/sessions!
coreRouter.post('/teachers/import', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      return res.status(400).json({ error: 'Tidak ada baris data guru untuk diimpor.' });
    }
    if (rows.length > 1000) {
      return res.status(400).json({ error: 'Maksimal 1.000 baris guru per proses impor.' });
    }

    const duplicateMode = req.body?.duplicateMode === 'update' ? 'update' : 'skip';
    let imported = 0;
    let updated = 0;
    let skipped = 0;
    const errors: Array<{ row: number; message: string }> = [];
    const profilesToRevoke: number[] = [];
    const chunkList = <T,>(arr: T[], size = 100): T[][] => {
      const out: T[][] = [];
      for (let k = 0; k < arr.length; k += size) out.push(arr.slice(k, k + size));
      return out;
    };

    await db.transaction(async (tx) => {
      const existingTeachers = await tx.select().from(teachers);
      const byCode = new Map<string, (typeof existingTeachers)[number]>();
      const usedCodes = new Set<string>();
      for (const t of existingTeachers) {
        if (t.teacherCode) {
          const ck = t.teacherCode.trim().toLowerCase();
          byCode.set(ck, t);
          usedCodes.add(ck);
        }
      }

      type TIns = {
        fullName: string;
        title: string;
        teacherCode: string;
        username: string;
        gender: 'L' | 'P';
        phone: string;
        isActive: boolean;
      };
      type TUpd = {
        id: number;
        profileId: number | null;
        fullName: string;
        title: string;
        gender: 'L' | 'P';
        phone: string;
        isActive: boolean;
      };

      const toInsert: TIns[] = [];
      const pendingInsertByCode = new Map<string, TIns>();
      const pendingUpdateById = new Map<number, TUpd>();
      let seq = usedCodes.size + 1;
      const tsSuffix = Date.now().toString(36).slice(-5);

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i] || {};
        const rowNum = Number(r.rowNumber || i + 2);
        const fullName = String(r.fullName || '').trim();
        const teacherCode = String(r.teacherCode || '').trim();
        const gender = normalizeGender(r.gender) || 'L';
        const phone = String(r.phone || '').trim();
        const statusStr = String(r.status || 'aktif').trim().toLowerCase();
        const isActive = !(statusStr.includes('non') || statusStr === 'tidak' || statusStr === 'false' || statusStr === '0');

        if (!fullName) {
          errors.push({ row: rowNum, message: 'Nama guru kosong.' });
          continue;
        }

        const existing = teacherCode ? byCode.get(teacherCode.toLowerCase()) || null : null;
        if (existing) {
          if (duplicateMode === 'skip') {
            skipped++;
            continue;
          }
          const prev = pendingUpdateById.get(existing.id);
          pendingUpdateById.set(existing.id, {
            id: existing.id,
            profileId: existing.profileId,
            fullName,
            title: r.title !== undefined ? String(r.title).trim() : prev?.title ?? existing.title ?? '',
            gender,
            phone: phone || prev?.phone || existing.phone || '',
            isActive,
          });
          updated++;
        } else {
          const codeKey = teacherCode.toLowerCase();
          if (codeKey && pendingInsertByCode.has(codeKey)) {
            if (duplicateMode === 'skip') {
              skipped++;
              continue;
            }
            const prevIns = pendingInsertByCode.get(codeKey)!;
            prevIns.fullName = fullName;
            if (r.title !== undefined) prevIns.title = String(r.title).trim();
            prevIns.gender = gender;
            if (phone) prevIns.phone = phone;
            prevIns.isActive = isActive;
            updated++;
            continue;
          }
          let finalCode = teacherCode;
          if (!finalCode) {
            while (usedCodes.has(`gr-${String(seq).padStart(3, '0')}`)) seq++;
            finalCode = `GR-${String(seq).padStart(3, '0')}`;
            seq++;
          }
          usedCodes.add(finalCode.toLowerCase());
          const finalUser = `guru_${finalCode.toLowerCase().replace(/[^a-z0-9]/g, '')}_${tsSuffix}_${i}`;
          const entry: TIns = {
            fullName,
            title: String(r.title || '').trim(),
            teacherCode: finalCode,
            username: finalUser,
            gender,
            phone,
            isActive,
          };
          toInsert.push(entry);
          pendingInsertByCode.set(finalCode.toLowerCase(), entry);
          imported++;
        }
      }

      const now = new Date();
      for (const batch of chunkList(toInsert, 100)) {
        const createdProfs = await tx
          .insert(profiles)
          .values(
            batch.map((item) => ({
              username: item.username,
              email: null,
              passwordHash: null,
              mustChangePin: false,
              fullName: `${item.fullName}${item.title ? ', ' + item.title : ''}`,
              phone: item.phone,
              isActive: item.isActive,
              isDemo: false,
            }))
          )
          .returning({ id: profiles.id, username: profiles.username });

        const profIdMap = new Map<string, number>();
        for (const p of createdProfs) {
          if (p.username) profIdMap.set(p.username, p.id);
        }
        if (createdProfs.length > 0) {
          await tx
            .insert(userRoles)
            .values(createdProfs.map((p) => ({ profileId: p.id, role: 'teacher' as const })))
            .onConflictDoNothing();
        }
        await tx.insert(teachers).values(
          batch.map((item) => ({
            profileId: profIdMap.get(item.username) ?? null,
            fullName: item.fullName,
            title: item.title,
            teacherCode: item.teacherCode,
            gender: item.gender,
            phone: item.phone,
            email: '',
            username: item.username,
            isActive: item.isActive,
            isDemo: false,
          }))
        );
      }

      for (const batch of chunkList(Array.from(pendingUpdateById.values()), 100)) {
        const tTuples = batch.map(
          (u) =>
            sql`(${u.id}::int, ${u.fullName}::text, ${u.title}::text, ${u.gender}::text, ${u.phone}::text, ${u.isActive}::boolean, ${now}::timestamp)`
        );
        await tx.execute(sql`
          UPDATE teachers AS t
          SET full_name = v.full_name, title = v.title, gender = v.gender, phone = v.phone, is_active = v.is_active, updated_at = v.updated_at
          FROM (VALUES ${sql.join(tTuples, sql`, `)}) AS v(id, full_name, title, gender, phone, is_active, updated_at)
          WHERE t.id = v.id
        `);
        const profUpds = batch.filter((u) => u.profileId);
        if (profUpds.length > 0) {
          const pTuples = profUpds.map((u) => {
            if (!u.isActive && u.profileId) profilesToRevoke.push(u.profileId);
            const disp = `${u.fullName}${u.title ? ', ' + u.title : ''}`;
            return sql`(${u.profileId}::int, ${disp}::text, ${u.phone}::text, ${u.isActive}::boolean, ${now}::timestamp)`;
          });
          await tx.execute(sql`
            UPDATE profiles AS p
            SET full_name = v.full_name, phone = v.phone, is_active = v.is_active, updated_at = v.updated_at
            FROM (VALUES ${sql.join(pTuples, sql`, `)}) AS v(id, full_name, phone, is_active, updated_at)
            WHERE p.id = v.id
          `);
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
      summary: `Impor Excel guru: ${imported} baru, ${updated} diperbarui, ${skipped} dilewati, ${errors.length} gagal`,
    });
    await broadcastEvent('data:changed', { entity: 'teacher' });
    res.json({ imported, updated, skipped, failed: errors.length, errors });
  } catch (error) {
    console.error('Import teachers error:', error);
    res.status(500).json({ error: 'Gagal mengimpor data guru.' });
  }
});

// Excel Import Teacher Assignments (sheet PENUGASAN GURU)
coreRouter.post('/teachers/assignments/import', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      return res.status(400).json({ error: 'Tidak ada baris penugasan guru untuk diimpor.' });
    }
    const requestedYearId = Number(req.body?.academicYearId || 0);
    let targetYear = requestedYearId
      ? (await db.select().from(academicYears).where(eq(academicYears.id, requestedYearId)).limit(1))[0]
      : null;
    if (!targetYear) {
      targetYear = await ensureActiveAcademicYearForImport();
    }

    let assignedSubjects = 0;
    let assignedHomerooms = 0;
    const createdClasses: string[] = [];
    const errors: Array<{ row: number; message: string }> = [];
    const chunkList = <T,>(arr: T[], size = 100): T[][] => {
      const out: T[][] = [];
      for (let k = 0; k < arr.length; k += size) out.push(arr.slice(k, k + size));
      return out;
    };

    await db.transaction(async (tx) => {
      // Strictly sequential reads on single transaction client
      const allTeachers = await tx.select().from(teachers);
      const allClasses = await tx
        .select()
        .from(classes)
        .where(eq(classes.academicYearId, targetYear!.id));
      const allSubjs = await tx.select().from(subjects).where(eq(subjects.isActive, true));

      const teacherByCode = new Map<string, (typeof allTeachers)[number]>();
      const teachersByName = new Map<string, Array<(typeof allTeachers)[number]>>();
      for (const t of allTeachers) {
        if (t.teacherCode) teacherByCode.set(t.teacherCode.trim().toLowerCase(), t);
        const nk = t.fullName.trim().toLowerCase();
        const list = teachersByName.get(nk) || [];
        list.push(t);
        teachersByName.set(nk, list);
      }

      const classByKey = new Map<string, (typeof allClasses)[number]>();
      for (const c of allClasses) {
        classByKey.set(`${c.name.trim().toLowerCase()}::${normalizeClassGenderGroup(c.genderGroup)}`, c);
      }

      const subjByName = new Map<string, (typeof allSubjs)[number]>();
      const subjByCode = new Map<string, (typeof allSubjs)[number]>();
      for (const s of allSubjs) {
        subjByName.set(s.name.trim().toLowerCase(), s);
        subjByCode.set(s.code.trim().toLowerCase(), s);
      }

      const missingClasses = new Map<string, { name: string; genderGroup: ClassGenderGroup }>();
      const validRows: Array<{
        rowNum: number;
        teacher: (typeof allTeachers)[number];
        clsKey: string;
        subjRaw: string;
        isHomeroom: boolean;
      }> = [];

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i] || {};
        const rowNum = Number(r.rowNumber || i + 2);
        const tCode = String(r.teacherCode || '').trim().toLowerCase();
        const tName = String(r.teacherName || '').trim().toLowerCase();
        const subjRaw = String(r.subjectName || '').trim();
        const className = String(r.className || '').trim();
        const rawGroup = normalizeClassGenderGroup(r.genderGroup);
        const isHomeroom = normalizeYesNo(r.isHomeroom);

        let teacher: (typeof allTeachers)[number] | null = null;
        if (tCode) teacher = teacherByCode.get(tCode) || null;
        if (!teacher && tName) {
          const matches = teachersByName.get(tName) || [];
          if (matches.length === 1) {
            teacher = matches[0];
          } else if (matches.length > 1) {
            errors.push({
              row: rowNum,
              message: `Terdapat lebih dari satu guru bernama "${r.teacherName}". Isi kolom Kode Guru agar tidak tertukar.`,
            });
            continue;
          }
        }
        if (!teacher) {
          errors.push({ row: rowNum, message: `Guru "${r.teacherCode || r.teacherName || '-'}" tidak ditemukan.` });
          continue;
        }
        if (!className) {
          errors.push({ row: rowNum, message: 'Nama kelas kosong.' });
          continue;
        }
        const lowerClass = className.toLowerCase();
        const combinedKey = `${lowerClass}::LP`;
        const genderGroup: ClassGenderGroup =
          rawGroup === 'LP' || classByKey.has(combinedKey) || isCombinedClassName(className)
            ? 'LP'
            : rawGroup;
        const clsKey = `${lowerClass}::${genderGroup}`;
        if (!classByKey.has(clsKey) && !missingClasses.has(clsKey)) {
          missingClasses.set(clsKey, { name: className, genderGroup });
        }
        validRows.push({ rowNum, teacher, clsKey, subjRaw, isHomeroom });
      }

      if (missingClasses.size > 0) {
        let nextOrder = classByKey.size + 1;
        const clsPayloads = Array.from(missingClasses.values()).map((m) => ({
          name: m.name,
          genderGroup: m.genderGroup,
          pesantrenLevel: m.name,
          levelOrder: nextOrder++,
          academicYearId: targetYear!.id,
          isActive: true,
          isDemo: false,
        }));
        const insertedClasses = await tx.insert(classes).values(clsPayloads).returning();
        const csPayloads: Array<typeof classSubjects.$inferInsert> = [];
        for (const nc of insertedClasses) {
          const g: ClassGenderGroup = normalizeClassGenderGroup(nc.genderGroup);
          classByKey.set(`${nc.name.trim().toLowerCase()}::${g}`, nc);
          createdClasses.push(`${nc.name} (${getGenderGroupShort(g)})`);
          const defaultSubjs = await resolveDefaultSubjectIdsForNewClass(tx, nc.name, allSubjs);
          for (const s of defaultSubjs) {
            csPayloads.push({
              classId: nc.id,
              subjectId: s.subjectId,
              isRequired: true,
              displayOrder: s.displayOrder,
              isDemo: false,
            });
          }
        }
        for (const chunk of chunkList(csPayloads, 250)) {
          await tx.insert(classSubjects).values(chunk).onConflictDoNothing();
        }
      }

      const taPayloads: Array<typeof teacherAssignments.$inferInsert> = [];
      const hrByClassId = new Map<number, typeof homeroomAssignments.$inferInsert>();
      const homeroomRoleProfileIds = new Set<number>();

      for (const vr of validRows) {
        const cls = classByKey.get(vr.clsKey);
        if (!cls) continue;
        if (vr.subjRaw) {
          const subj =
            subjByName.get(vr.subjRaw.toLowerCase()) ||
            subjByCode.get(vr.subjRaw.toLowerCase()) ||
            allSubjs.find((s) => s.name.toLowerCase().includes(vr.subjRaw.toLowerCase())) ||
            null;
          if (!subj) {
            errors.push({ row: vr.rowNum, message: `Mata pelajaran "${vr.subjRaw}" tidak ditemukan.` });
          } else {
            taPayloads.push({
              teacherId: vr.teacher.id,
              classId: cls.id,
              subjectId: subj.id,
              academicYearId: targetYear!.id,
              isDemo: false,
            });
            assignedSubjects++;
          }
        }
        if (vr.isHomeroom) {
          hrByClassId.set(cls.id, {
            teacherId: vr.teacher.id,
            classId: cls.id,
            academicYearId: targetYear!.id,
            isDemo: false,
          });
          if (vr.teacher.profileId) homeroomRoleProfileIds.add(vr.teacher.profileId);
          assignedHomerooms++;
        }
      }

      for (const batch of chunkList(taPayloads, 200)) {
        await tx.insert(teacherAssignments).values(batch).onConflictDoNothing();
      }
      for (const batch of chunkList(Array.from(hrByClassId.values()), 100)) {
        await tx
          .insert(homeroomAssignments)
          .values(batch)
          .onConflictDoUpdate({
            target: [homeroomAssignments.classId, homeroomAssignments.academicYearId],
            set: { teacherId: sql`excluded.teacher_id` },
          });
      }
      const rolePayloads = Array.from(homeroomRoleProfileIds).map((profileId) => ({
        profileId,
        role: 'homeroom' as const,
      }));
      for (const batch of chunkList(rolePayloads, 200)) {
        await tx.insert(userRoles).values(batch).onConflictDoNothing();
      }
    });

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'IMPORT_TEACHER_ASSIGNMENTS',
      entityType: 'teacher',
      summary: `Impor Excel penugasan guru: ${assignedSubjects} mapel-kelas, ${assignedHomerooms} wali kelas, ${errors.length} gagal`,
    });
    await broadcastEvent('data:changed', { entity: 'teacher' });
    res.json({
      assignedSubjects,
      assignedHomerooms,
      createdClasses,
      failed: errors.length,
      errors,
    });
  } catch (error) {
    console.error('Import teacher assignments error:', error);
    res.status(500).json({ error: 'Gagal mengimpor penugasan guru.' });
  }
});

// ================= CLASSES, SUBJECTS, ACADEMIC YEARS, SEMESTERS =================
coreRouter.post('/classes', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Nama kelas wajib diisi.' });
    const genderGroup: ClassGenderGroup =
      b.genderGroup !== undefined && String(b.genderGroup).trim() !== ''
        ? normalizeClassGenderGroup(b.genderGroup)
        : isCombinedClassName(name)
        ? 'LP'
        : 'L';

    let academicYearId = Number(b.academicYearId || 0);
    if (!academicYearId) {
      const yr = await ensureActiveAcademicYearForImport();
      academicYearId = yr.id;
    }

    const existingSame = await db
      .select()
      .from(classes)
      .where(and(eq(classes.academicYearId, academicYearId), eq(classes.genderGroup, genderGroup)));
    if (existingSame.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) {
      return res.status(409).json({
        error: `Kelas "${name}" untuk kelompok ${getGenderGroupLabel(genderGroup)} sudah ada.`,
      });
    }

    const created = (
      await db
        .insert(classes)
        .values({
          name,
          genderGroup,
          pesantrenLevel: String(b.pesantrenLevel || 'IV (Empat)').trim(),
          levelOrder: Number(b.levelOrder || existingSame.length + 1),
          academicYearId,
          isActive: true,
          isDemo: false,
        })
        .returning()
    )[0];

    const allSubjs = await db.select().from(subjects).where(eq(subjects.isActive, true));
    const orderMap = new Map(allSubjs.map((s) => [s.id, s.displayOrder]));
    const requestedSubjectIds: number[] = Array.isArray(b.subjectIds)
      ? Array.from(
          new Set(
            b.subjectIds
              .map((sid: unknown) => Number(sid))
              .filter((sid: number) => Number.isFinite(sid) && orderMap.has(sid))
          )
        )
      : [];

    const initialSubjs =
      requestedSubjectIds.length > 0
        ? requestedSubjectIds.map((sid) => ({
            subjectId: sid,
            displayOrder: orderMap.get(sid) || 1,
          }))
        : await resolveDefaultSubjectIdsForNewClass(db, name, allSubjs);

    if (initialSubjs.length > 0) {
      await db
        .insert(classSubjects)
        .values(
          initialSubjs.map((s) => ({
            classId: created.id,
            subjectId: s.subjectId,
            isRequired: true,
            displayOrder: s.displayOrder,
            isDemo: false,
          }))
        )
        .onConflictDoNothing();
    }

    if (b.homeroomTeacherId) {
      await db
        .insert(homeroomAssignments)
        .values({
          teacherId: Number(b.homeroomTeacherId),
          classId: created.id,
          academicYearId,
          isDemo: false,
        })
        .onConflictDoUpdate({
          target: [homeroomAssignments.classId, homeroomAssignments.academicYearId],
          set: { teacherId: Number(b.homeroomTeacherId) },
        });
    }

    broadcastEvent('data:changed', { entity: 'class' });
    res.status(201).json(created);
  } catch (error) {
    console.error('Create class error:', error);
    res.status(500).json({ error: 'Gagal menambah kelas.' });
  }
});

coreRouter.put('/classes/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'ID kelas tidak valid.' });
    }
    const b = req.body || {};
    const session = req.session!;
    const isAdmin = isSessionAdmin(session);

    const existing = (await db.select().from(classes).where(eq(classes.id, id)).limit(1))[0];
    if (!existing) return res.status(404).json({ error: 'Kelas tidak ditemukan.' });

    const isHomeroomOfClass = session.homeroomClassIds.includes(id);
    const isTeacherOfClass = session.teacherAssignments.some((a) => a.classId === id);

    if (!isAdmin && !isHomeroomOfClass && !isTeacherOfClass) {
      return res.status(403).json({
        error: 'Anda hanya dapat mengedit kelas dan mata pelajaran yang Anda ampu atau wali.',
      });
    }

    const nextName = b.name !== undefined ? String(b.name).trim() : existing.name;
    if (!nextName) {
      return res.status(400).json({ error: 'Nama kelas tidak boleh kosong.' });
    }

    const nextGender: ClassGenderGroup =
      b.genderGroup !== undefined
        ? normalizeClassGenderGroup(b.genderGroup)
        : normalizeClassGenderGroup(existing.genderGroup);

    const nextPesantrenLevel =
      b.pesantrenLevel !== undefined ? String(b.pesantrenLevel).trim() : existing.pesantrenLevel;

    // Fetch existing subject IDs before updating so non-homeroom teachers get access to newly added subjects
    const prevClassSubjs = Array.isArray(b.subjectIds)
      ? await db
          .select({ subjectId: classSubjects.subjectId })
          .from(classSubjects)
          .where(eq(classSubjects.classId, id))
      : [];
    const prevSubjectIdSet = new Set(prevClassSubjs.map((cs) => cs.subjectId));

    const updated = (
      await db
        .update(classes)
        .set({
          name: nextName,
          genderGroup: nextGender,
          pesantrenLevel: nextPesantrenLevel,
          // Only admins can alter levelOrder or active status
          levelOrder: isAdmin && b.levelOrder !== undefined ? Number(b.levelOrder) : existing.levelOrder,
          isActive: isAdmin && b.isActive !== undefined ? Boolean(b.isActive) : existing.isActive,
        })
        .where(eq(classes.id, id))
        .returning()
    )[0];

    // Only admins can reassign homeroom teacher
    if (isAdmin && b.homeroomTeacherId !== undefined) {
      if (b.homeroomTeacherId) {
        await db
          .insert(homeroomAssignments)
          .values({
            teacherId: Number(b.homeroomTeacherId),
            classId: id,
            academicYearId: existing.academicYearId,
            isDemo: false,
          })
          .onConflictDoUpdate({
            target: [homeroomAssignments.classId, homeroomAssignments.academicYearId],
            set: { teacherId: Number(b.homeroomTeacherId) },
          });
      } else {
        await db
          .delete(homeroomAssignments)
          .where(
            and(
              eq(homeroomAssignments.classId, id),
              eq(homeroomAssignments.academicYearId, existing.academicYearId)
            )
          );
      }
      invalidateSessionCache();
    }

    let finalSubjectCount: number | undefined;
    if (Array.isArray(b.subjectIds)) {
      const allSubjs = await db
        .select({ id: subjects.id, displayOrder: subjects.displayOrder })
        .from(subjects);
      const orderMap = new Map(allSubjs.map((s) => [s.id, s.displayOrder]));
      const uniqueIds: number[] = Array.from(
        new Set(
          b.subjectIds
            .map((sid: unknown) => Number(sid))
            .filter((sid: number) => Number.isFinite(sid) && orderMap.has(sid))
        )
      );
      finalSubjectCount = uniqueIds.length;

      await db.transaction(async (tx) => {
        await tx.delete(classSubjects).where(eq(classSubjects.classId, id));
        if (uniqueIds.length > 0) {
          await tx
            .insert(classSubjects)
            .values(
              uniqueIds.map((sid) => ({
                classId: id,
                subjectId: sid,
                isRequired: true,
                displayOrder: orderMap.get(sid) || 1,
                isDemo: false,
              }))
            )
            .onConflictDoNothing();
        }
        // If a non-homeroom subject teacher added brand-new subjects to their class,
        // automatically link those newly added subjects to them so they can grade them right away
        if (!isAdmin && !isHomeroomOfClass && session.teacherId) {
          const newlyAddedIds = uniqueIds.filter((sid) => !prevSubjectIdSet.has(sid));
          if (newlyAddedIds.length > 0) {
            await tx
              .insert(teacherAssignments)
              .values(
                newlyAddedIds.map((sid) => ({
                  teacherId: session.teacherId!,
                  classId: id,
                  subjectId: sid,
                  academicYearId: existing.academicYearId,
                  isDemo: false,
                }))
              )
              .onConflictDoNothing();
          }
        }
      });

      if (!isAdmin && !isHomeroomOfClass) {
        invalidateSessionCache(session.profileId);
      }
    }

    await writeAuditLog({
      session,
      activeRole: req.activeRole,
      action: 'UPDATE_CLASS',
      entityType: 'class',
      entityId: id,
      summary: `Memperbarui kelas "${updated.name}"${
        finalSubjectCount !== undefined ? ` (${finalSubjectCount} mapel)` : ''
      }`,
      oldValue: { name: existing.name, genderGroup: existing.genderGroup, pesantrenLevel: existing.pesantrenLevel },
      newValue: {
        name: updated.name,
        genderGroup: updated.genderGroup,
        pesantrenLevel: updated.pesantrenLevel,
        subjectCount: finalSubjectCount,
      },
    });

    await broadcastEvent('data:changed', { entity: 'class' });
    res.json(updated);
  } catch (error) {
    console.error('Update class error:', error);
    res.status(500).json({ error: 'Gagal memperbarui kelas.' });
  }
});

coreRouter.post('/subjects', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const code = String(b.code || name.slice(0, 3).toUpperCase() + Date.now().toString().slice(-2))
      .trim()
      .toUpperCase();
    if (!name) return res.status(400).json({ error: 'Nama mata pelajaran wajib diisi.' });
    const allSubjs = await db.select().from(subjects);
    const created = (
      await db
        .insert(subjects)
        .values({
          code,
          name,
          displayOrder: Number(b.displayOrder || allSubjs.length + 1),
          isActive: true,
          isDemo: false,
        })
        .returning()
    )[0];
    broadcastEvent('data:changed', { entity: 'subject' });
    res.status(201).json(created);
  } catch (error) {
    console.error('Create subject error:', error);
    res.status(500).json({ error: 'Gagal menambah mata pelajaran (pastikan kode unik).' });
  }
});

coreRouter.put('/subjects/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const existing = (await db.select().from(subjects).where(eq(subjects.id, id)).limit(1))[0];
    if (!existing) return res.status(404).json({ error: 'Mata pelajaran tidak ditemukan.' });
    const updated = (
      await db
        .update(subjects)
        .set({
          name: b.name !== undefined ? String(b.name).trim() : existing.name,
          code: b.code !== undefined ? String(b.code).trim().toUpperCase() : existing.code,
          displayOrder: b.displayOrder !== undefined ? Number(b.displayOrder) : existing.displayOrder,
          isActive: b.isActive !== undefined ? Boolean(b.isActive) : existing.isActive,
        })
        .where(eq(subjects.id, id))
        .returning()
    )[0];
    if (b.displayOrder !== undefined) {
      await db
        .update(classSubjects)
        .set({ displayOrder: Number(b.displayOrder) })
        .where(eq(classSubjects.subjectId, id));
    }
    broadcastEvent('data:changed', { entity: 'subject' });
    res.json(updated);
  } catch (error) {
    console.error('Update subject error:', error);
    res.status(500).json({ error: 'Gagal memperbarui mata pelajaran.' });
  }
});

coreRouter.delete('/subjects/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const used = await db.select({ id: grades.id }).from(grades).where(eq(grades.subjectId, id)).limit(1);
    if (used.length > 0) {
      return res.status(409).json({
        error:
          'Mata pelajaran sudah memiliki riwayat nilai sehingga tidak boleh dihapus permanen. Nonaktifkan mata pelajaran sebagai gantinya.',
      });
    }
    await db.delete(subjects).where(eq(subjects.id, id));
    broadcastEvent('data:changed', { entity: 'subject' });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete subject error:', error);
    res.status(500).json({ error: 'Gagal menghapus mata pelajaran.' });
  }
});

coreRouter.post('/academic-years', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Nama tahun ajaran wajib diisi (contoh: 2026/2027).' });

    const created = (
      await db
        .insert(academicYears)
        .values({
          name,
          isActive: Boolean(req.body?.isActive),
          startDate: req.body?.startDate || null,
          endDate: req.body?.endDate || null,
          isDemo: false,
        })
        .returning()
    )[0];

    const appSettings = await getAppSettings();
    const sems = await db
      .insert(semesters)
      .values([
        {
          academicYearId: created.id,
          number: 1,
          name: 'Ganjil (Satu)',
          isActive: Boolean(req.body?.isActive),
          isGradingOpen: true,
          reportDate: `20 Desember ${name.split('/')[0] || '2026'}`,
          reportPlace: appSettings.institutionName,
          isDemo: false,
        },
        {
          academicYearId: created.id,
          number: 2,
          name: 'Genap (Dua)',
          isActive: false,
          isGradingOpen: true,
          reportDate: `20 Juni ${name.split('/')[1] || '2027'}`,
          reportPlace: appSettings.institutionName,
          isDemo: false,
        },
      ])
      .returning();

    if (req.body?.isActive) {
      await db.update(academicYears).set({ isActive: false }).where(ne(academicYears.id, created.id));
      await db.update(semesters).set({ isActive: false }).where(ne(semesters.id, sems[0].id));
    }

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'CREATE_ACADEMIC_YEAR',
      entityType: 'academic_year',
      entityId: created.id,
      summary: `Menambahkan tahun ajaran baru: ${name}`,
    });
    broadcastEvent('data:changed', { entity: 'academic_year' });
    res.status(201).json({ academicYear: created, semesters: sems });
  } catch (error) {
    console.error('Create academic year error:', error);
    res.status(500).json({ error: 'Gagal menambahkan tahun ajaran (pastikan nama belum ada).' });
  }
});

coreRouter.put('/semesters/:id', requireAuth, requireRole(['admin']), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const existing = (await db.select().from(semesters).where(eq(semesters.id, id)).limit(1))[0];
    if (!existing) return res.status(404).json({ error: 'Semester tidak ditemukan.' });

    if (b.isActive === true) {
      await db.update(semesters).set({ isActive: false });
      await db.update(academicYears).set({ isActive: false });
      await db
        .update(academicYears)
        .set({ isActive: true })
        .where(eq(academicYears.id, existing.academicYearId));
    }

    const updated = (
      await db
        .update(semesters)
        .set({
          isActive: b.isActive !== undefined ? Boolean(b.isActive) : existing.isActive,
          isGradingOpen:
            b.isGradingOpen !== undefined ? Boolean(b.isGradingOpen) : existing.isGradingOpen,
          reportDate: b.reportDate !== undefined ? String(b.reportDate).trim() : existing.reportDate,
          reportPlace:
            b.reportPlace !== undefined ? String(b.reportPlace).trim() : existing.reportPlace,
        })
        .where(eq(semesters.id, id))
        .returning()
    )[0];

    await writeAuditLog({
      session: req.session!,
      activeRole: req.activeRole,
      action: 'UPDATE_SEMESTER',
      entityType: 'semester',
      entityId: id,
      summary: `Memperbarui pengaturan semester ${updated.name}`,
      newValue: updated,
    });
    broadcastEvent('settings:updated', { semesterId: id });
    res.json(updated);
  } catch (error) {
    console.error('Update semester error:', error);
    res.status(500).json({ error: 'Gagal memperbarui semester.' });
  }
});
