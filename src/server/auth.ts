import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { eq, and, asc, isNull, gt, inArray, notInArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  profiles,
  userRoles,
  userSessions,
  teachers,
  teacherAssignments,
  homeroomAssignments,
  classes,
  subjects,
  academicYears,
  auditLogs,
  settings,
} from '../db/schema.ts';
import {
  DEFAULT_APP_SETTINGS,
  getEffectiveRankingMode,
  normalizeClassGenderGroup,
  normalizeRankingDisplayMode,
} from '../shared/academic.ts';
import type {
  AppSettings,
  BackupHistoryEntryDTO,
  ReportConfigVersionDTO,
  RoleType,
  UserSession,
} from '../shared/types.ts';

const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export function getSessionSecret(): string {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (configured.length >= 16) return configured;
  if (process.env.VERCEL === '1') {
    throw new Error(
      'SESSION_SECRET wajib dikonfigurasi (minimal 32 karakter acak) di Vercel Environment Variables agar sesi login stabil.'
    );
  }
  return DEV_FALLBACK_SECRET;
}

export const SESSION_COOKIE_NAME = 'pqps_session';

// Sanitized in-memory ring buffer for System Health Diagnostics (zero PII/secrets)
const recentSafeErrors: Array<{ at: string; code: string; context: string }> = [];

export function recordSafeSystemError(code: string, context: string) {
  recentSafeErrors.unshift({
    at: new Date().toISOString(),
    code: String(code || 'INTERNAL_ERROR').slice(0, 64),
    context: String(context || 'server').slice(0, 120),
  });
  if (recentSafeErrors.length > 15) recentSafeErrors.length = 15;
}

export function getRecentSafeErrors() {
  return [...recentSafeErrors];
}

export function isAdminLikeRole(role: RoleType | undefined): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function isSessionSuperAdmin(session: UserSession | undefined): boolean {
  return Boolean(session?.roles.includes('super_admin') || session?.roles.includes('admin'));
}

export function isSessionAdmin(session: UserSession | undefined): boolean {
  return Boolean(session?.roles.includes('super_admin') || session?.roles.includes('admin'));
}

export function deriveChannelSignature(scopeKey: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`pqps-rt-v1:${scopeKey}`)
    .digest('base64url')
    .slice(0, 22);
}

export function verifyBootstrapToken(provided: string): boolean {
  const expected = (process.env.ADMIN_BOOTSTRAP_TOKEN || '').trim();
  if (!expected) return true;
  const a = Buffer.from(provided.trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function setSessionCookie(
  res: Response,
  token: string,
  options?: { rememberDevice?: boolean; maxAgeSeconds?: number }
) {
  const isSecure = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  const remember = options?.rememberDevice !== false;
  const maxAge = options?.maxAgeSeconds ?? 60 * 60 * 24 * 30;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/api',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (remember) {
    parts.push(`Max-Age=${maxAge}`);
  }
  if (isSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response) {
  const isSecure = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/api',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function extractSessionCookie(req: Request): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === SESSION_COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

const ACTIVATION_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates an unambiguous, WhatsApp-friendly one-time activation code (e.g. PQPS-7K4M9)
 */
export function generateActivationCode(): string {
  const bytes = crypto.randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += ACTIVATION_ALPHABET[bytes[i] % ACTIVATION_ALPHABET.length];
  }
  return `PQPS-${suffix}`;
}

export function normalizeActivationCode(code: string): string {
  return String(code || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function hashActivationCode(code: string): string {
  return crypto
    .createHash('sha256')
    .update(`pqps-act-v1:${normalizeActivationCode(code)}`)
    .digest('hex');
}

interface TokenPayload {
  pid: number;
  sid?: string;
  exp: number;
}

export function signSessionToken(
  profileId: number,
  sessionId?: string,
  ttlMs = 1000 * 60 * 60 * 24 * 30
): string {
  const payload: TokenPayload = {
    pid: profileId,
    ...(sessionId ? { sid: sessionId } : {}),
    exp: Date.now() + ttlMs,
  };
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(data)
    .digest('base64url');
  return `pqps.${data}.${sig}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  if (!token.startsWith('pqps.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, data, sig] = parts;
  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(data)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.pid || !parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function createServerSession(params: {
  profileId: number;
  roleScope: 'admin' | 'teacher';
  rememberDevice?: boolean;
  userAgent?: string;
  durationDays?: number;
}): Promise<{ sessionId: string; token: string; maxAgeSeconds: number; rememberDevice: boolean }> {
  const rememberDevice = params.rememberDevice !== false;
  const configuredDays = Math.max(1, Math.min(90, Number(params.durationDays || 30)));
  const ttlMs = rememberDevice
    ? configuredDays * 24 * 60 * 60 * 1000
    : 24 * 60 * 60 * 1000;
  const sessionId = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + ttlMs);

  await db.insert(userSessions).values({
    id: sessionId,
    profileId: params.profileId,
    roleScope: params.roleScope,
    rememberDevice,
    userAgent: String(params.userAgent || '').slice(0, 180),
    expiresAt,
  });

  const token = signSessionToken(params.profileId, sessionId, ttlMs);
  return {
    sessionId,
    token,
    maxAgeSeconds: Math.floor(ttlMs / 1000),
    rememberDevice,
  };
}

// Short-TTL in-memory caches (safe for serverless & local server; invalidated immediately on mutations)
const SESSION_CACHE_TTL_MS = 60_000;
const SESSION_VALIDITY_CACHE_TTL_MS = 30_000;
const SETTINGS_CACHE_TTL_MS = 120_000;

const userSessionCache = new Map<number, { value: UserSession | null; expiresAt: number }>();
const sessionValidityCache = new Map<string, { profileId: number; expiresAt: number }>();
let appSettingsCache: { value: AppSettings; expiresAt: number } | null = null;

function evictSessionValidityByProfile(profileId?: number): void {
  if (typeof profileId !== 'number') {
    sessionValidityCache.clear();
    return;
  }
  for (const [sid, entry] of sessionValidityCache.entries()) {
    if (entry.profileId === profileId) {
      sessionValidityCache.delete(sid);
    }
  }
}

export function invalidateSessionCache(profileId?: number): void {
  if (typeof profileId === 'number') {
    userSessionCache.delete(profileId);
    evictSessionValidityByProfile(profileId);
  } else {
    userSessionCache.clear();
    sessionValidityCache.clear();
  }
}

export function invalidateSettingsCache(): void {
  appSettingsCache = null;
}

export async function revokeSessionById(sessionId: string): Promise<void> {
  if (!sessionId) return;
  sessionValidityCache.delete(sessionId);
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessions.id, sessionId), isNull(userSessions.revokedAt)));
}

export async function revokeAllProfileSessions(profileId: number): Promise<void> {
  invalidateSessionCache(profileId);
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessions.profileId, profileId), isNull(userSessions.revokedAt)));
}

export async function revokeAllProfileSessionsBulk(profileIds: number[]): Promise<void> {
  const uniqueIds = Array.from(new Set(profileIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (uniqueIds.length === 0) return;
  for (const id of uniqueIds) {
    userSessionCache.delete(id);
    evictSessionValidityByProfile(id);
  }
  const now = new Date();
  for (let i = 0; i < uniqueIds.length; i += 200) {
    const chunk = uniqueIds.slice(i, i + 200);
    await db
      .update(userSessions)
      .set({ revokedAt: now })
      .where(and(inArray(userSessions.profileId, chunk), isNull(userSessions.revokedAt)));
  }
}

export async function ensureSuperAdminMigration(): Promise<void> {
  try {
    const existingSuper = await db
      .select({ profileId: userRoles.profileId })
      .from(userRoles)
      .innerJoin(profiles, eq(userRoles.profileId, profiles.id))
      .where(and(eq(userRoles.role, 'super_admin'), eq(profiles.isActive, true)))
      .limit(1);

    if (existingSuper.length > 0) return;

    const activeAdmins = await db
      .select({ profileId: userRoles.profileId, username: profiles.username })
      .from(userRoles)
      .innerJoin(profiles, eq(userRoles.profileId, profiles.id))
      .where(and(eq(userRoles.role, 'admin'), eq(profiles.isActive, true)))
      .orderBy(asc(profiles.id));

    if (activeAdmins.length === 0) return;

    const primary = activeAdmins.find((a) => a.username === 'admin') || activeAdmins[0];
    await db
      .insert(userRoles)
      .values({ profileId: primary.profileId, role: 'super_admin' })
      .onConflictDoNothing();
  } catch (err) {
    console.warn('Admin auto-migration skipped:', (err as Error)?.message || err);
  }
}

export async function buildUserSession(
  profileId: number,
  options?: { bypassCache?: boolean }
): Promise<UserSession | null> {
  const now = Date.now();
  if (!options?.bypassCache) {
    const cached = userSessionCache.get(profileId);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
  }

  const [profileRows, roleRows, teacherRows, activeYears] = await Promise.all([
    db
      .select({
        id: profiles.id,
        uid: profiles.uid,
        username: profiles.username,
        email: profiles.email,
        fullName: profiles.fullName,
        isActive: profiles.isActive,
        mustChangePin: profiles.mustChangePin,
      })
      .from(profiles)
      .where(eq(profiles.id, profileId))
      .limit(1),
    db.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.profileId, profileId)),
    db
      .select({ id: teachers.id, isActive: teachers.isActive })
      .from(teachers)
      .where(eq(teachers.profileId, profileId))
      .limit(1),
    db.select({ id: academicYears.id }).from(academicYears).where(eq(academicYears.isActive, true)).limit(1),
  ]);

  const profile = profileRows[0];
  if (!profile || !profile.isActive) {
    userSessionCache.set(profileId, { value: null, expiresAt: now + 5_000 });
    return null;
  }

  const roleOrder: Record<RoleType, number> = {
    super_admin: 0,
    admin: 1,
    homeroom: 2,
    teacher: 3,
  };
  const roles = Array.from(new Set(roleRows.map((r) => r.role as RoleType))).sort(
    (a, b) => (roleOrder[a] ?? 9) - (roleOrder[b] ?? 9)
  );

  const teacher = teacherRows[0] ?? null;

  // If this profile belongs to a teacher who has been deactivated, block access immediately
  if (teacher && !teacher.isActive && !roles.includes('admin') && !roles.includes('super_admin')) {
    userSessionCache.set(profileId, { value: null, expiresAt: now + 5_000 });
    return null;
  }

  const activeYearId = activeYears[0]?.id ?? null;

  let homeroomClassIds: number[] = [];
  let assignments: UserSession['teacherAssignments'] = [];

  if (teacher) {
    const [hrRows, taRows] = await Promise.all([
      activeYearId
        ? db
            .select({ classId: homeroomAssignments.classId })
            .from(homeroomAssignments)
            .where(
              and(
                eq(homeroomAssignments.teacherId, teacher.id),
                eq(homeroomAssignments.academicYearId, activeYearId)
              )
            )
        : db
            .select({ classId: homeroomAssignments.classId })
            .from(homeroomAssignments)
            .where(eq(homeroomAssignments.teacherId, teacher.id)),
      activeYearId
        ? db
            .select({
              classId: teacherAssignments.classId,
              className: classes.name,
              genderGroup: classes.genderGroup,
              subjectId: teacherAssignments.subjectId,
              subjectName: subjects.name,
            })
            .from(teacherAssignments)
            .innerJoin(classes, eq(teacherAssignments.classId, classes.id))
            .innerJoin(subjects, eq(teacherAssignments.subjectId, subjects.id))
            .where(
              and(
                eq(teacherAssignments.teacherId, teacher.id),
                eq(teacherAssignments.academicYearId, activeYearId)
              )
            )
        : db
            .select({
              classId: teacherAssignments.classId,
              className: classes.name,
              genderGroup: classes.genderGroup,
              subjectId: teacherAssignments.subjectId,
              subjectName: subjects.name,
            })
            .from(teacherAssignments)
            .innerJoin(classes, eq(teacherAssignments.classId, classes.id))
            .innerJoin(subjects, eq(teacherAssignments.subjectId, subjects.id))
            .where(eq(teacherAssignments.teacherId, teacher.id)),
    ]);

    homeroomClassIds = hrRows.map((h) => h.classId);

    // Ensure 'homeroom' role is automatically reflected if teacher is assigned as homeroom
    if (homeroomClassIds.length > 0 && !roles.includes('homeroom')) {
      roles.push('homeroom');
    }

    assignments = taRows.map((a) => ({
      classId: a.classId,
      className: a.className,
      genderGroup: normalizeClassGenderGroup(a.genderGroup),
      subjectId: a.subjectId,
      subjectName: a.subjectName,
    }));
  }

  const built: UserSession = {
    profileId: profile.id,
    uid: profile.uid,
    username: profile.username,
    email: profile.email,
    fullName: profile.fullName,
    roles,
    teacherId: teacher?.id ?? null,
    mustChangePin: Boolean(profile.mustChangePin),
    homeroomClassIds,
    teacherAssignments: assignments,
  };

  if (userSessionCache.size > 200) {
    userSessionCache.clear();
  }
  userSessionCache.set(profileId, { value: built, expiresAt: now + SESSION_CACHE_TTL_MS });
  return built;
}

export interface AuthRequest extends Request {
  session?: UserSession;
  activeRole?: RoleType;
  sessionId?: string;
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  let token = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookieToken = extractSessionCookie(req);
    if (cookieToken) token = cookieToken;
  }

  if (!token) {
    return res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan masuk terlebih dahulu.' });
  }

  try {
    const payload = verifySessionToken(token);
    if (!payload) {
      return res.status(401).json({ error: 'Sesi sudah berakhir. Silakan masuk kembali.' });
    }

    // High-sensitivity mutations always check user_sessions live against DB
    const isSensitiveMutation =
      req.method !== 'GET' &&
      /\/(auth\/change-password|auth\/teacher\/change-pin|auth\/account|backup\/|bulk-delete|super-admin\/|revoke-sessions|reset-pin)/i.test(
        req.path
      );

    const checkSessionValidity = async (): Promise<boolean> => {
      if (!payload.sid) return true;
      const nowMs = Date.now();
      if (!isSensitiveMutation) {
        const cachedValid = sessionValidityCache.get(payload.sid);
        if (cachedValid && cachedValid.profileId === payload.pid && cachedValid.expiresAt > nowMs) {
          return true;
        }
      }
      const rows = await db
        .select({ id: userSessions.id })
        .from(userSessions)
        .where(
          and(
            eq(userSessions.id, payload.sid),
            eq(userSessions.profileId, payload.pid),
            isNull(userSessions.revokedAt),
            gt(userSessions.expiresAt, new Date())
          )
        )
        .limit(1);
      if (rows.length > 0) {
        if (sessionValidityCache.size > 400) sessionValidityCache.clear();
        sessionValidityCache.set(payload.sid, {
          profileId: payload.pid,
          expiresAt: nowMs + SESSION_VALIDITY_CACHE_TTL_MS,
        });
        return true;
      }
      sessionValidityCache.delete(payload.sid);
      return false;
    };

    // Run revocable session check and user session assembly in parallel (0 DB queries when warm!)
    const [sessValid, session] = await Promise.all([
      checkSessionValidity(),
      buildUserSession(payload.pid, { bypassCache: isSensitiveMutation }),
    ]);

    if (!sessValid) {
      invalidateSessionCache(payload.pid);
      clearSessionCookie(res);
      return res.status(401).json({ error: 'Sesi telah dicabut atau berakhir. Silakan masuk kembali.' });
    }
    if (payload.sid) {
      req.sessionId = payload.sid;
    }

    if (!session) {
      clearSessionCookie(res);
      return res.status(403).json({
        error: 'Akun belum terdaftar atau dinonaktifkan. Hubungi Admin pondok.',
      });
    }

    const requestedRole = String(req.headers['x-active-role'] || '').trim() as RoleType;
    const activeRole: RoleType = session.roles.includes(requestedRole)
      ? requestedRole
      : session.roles[0] || 'teacher';

    req.session = session;
    req.activeRole = activeRole;
    next();
  } catch (error) {
    recordSafeSystemError('AUTH_VERIFY_FAILED', 'requireAuth');
    console.error('Authentication verification failed:', error);
    return res.status(401).json({ error: 'Autentikasi tidak valid atau sesi kedaluwarsa.' });
  }
};

/**
 * Role guard:
 * In v1.2.0, Admin controls the entire application (both 'admin' and 'super_admin' satisfy Admin routes).
 */
export function requireRole(allowed: RoleType[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.session) {
      return res.status(401).json({ error: 'Autentikasi diperlukan.' });
    }
    const effectiveAllowed = new Set<RoleType>(allowed);
    if (effectiveAllowed.has('admin') || effectiveAllowed.has('super_admin')) {
      effectiveAllowed.add('admin');
      effectiveAllowed.add('super_admin');
    }
    const hasAllowed = req.session.roles.some((r) => effectiveAllowed.has(r));
    if (!hasAllowed) {
      return res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk tindakan ini.' });
    }
    next();
  };
}

export async function writeAuditLog(params: {
  session: UserSession;
  activeRole?: RoleType;
  action: string;
  entityType: string;
  entityId?: string | number;
  summary: string;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string;
}) {
  try {
    await db.insert(auditLogs).values({
      actorProfileId: params.session.profileId,
      actorName: params.session.fullName,
      actorRole: params.activeRole || params.session.roles[0] || 'admin',
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId !== undefined ? String(params.entityId) : '',
      summary: params.summary,
      oldValueJson: params.oldValue !== undefined ? JSON.stringify(params.oldValue) : null,
      newValueJson: params.newValue !== undefined ? JSON.stringify(params.newValue) : null,
      reason: params.reason || '',
    });
  } catch (err) {
    console.error('Failed to record audit log:', err);
  }
}

const INTERNAL_META_KEYS = new Set([
  'report_config_versions',
  'backup_history',
  'last_backup_at',
  'official_admin_bootstrapped',
  'predikat_v1_3_2_migrated',
]);
const INTERNAL_META_KEY_LIST = Array.from(INTERNAL_META_KEYS);

export async function getSettingMeta<T>(key: string, fallback: T): Promise<T> {
  try {
    const row = (
      await db
        .select({ valueJson: settings.valueJson })
        .from(settings)
        .where(eq(settings.key, key))
        .limit(1)
    )[0];
    if (!row) return fallback;
    return JSON.parse(row.valueJson) as T;
  } catch {
    return fallback;
  }
}

export async function setSettingMeta(key: string, value: unknown, actorProfileId: number | null = null) {
  const valueJson = JSON.stringify(value ?? null);
  await db
    .insert(settings)
    .values({
      key,
      valueJson,
      updatedById: actorProfileId,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: settings.key,
      set: {
        valueJson,
        updatedById: actorProfileId,
        updatedAt: new Date(),
      },
    });
  if (!INTERNAL_META_KEYS.has(key)) {
    invalidateSettingsCache();
  }
}

export async function getAppSettings(options?: { bypassCache?: boolean }): Promise<AppSettings> {
  const now = Date.now();
  if (!options?.bypassCache && appSettingsCache && appSettingsCache.expiresAt > now) {
    return appSettingsCache.value;
  }
  try {
    // CRITICAL BANDWIDTH FIX: exclude multi-MB internal metadata blobs (report_config_versions, backup_history) IN SQL
    const rows = await db
      .select({ key: settings.key, valueJson: settings.valueJson })
      .from(settings)
      .where(notInArray(settings.key, INTERNAL_META_KEY_LIST));
    const merged: Record<string, unknown> = { ...DEFAULT_APP_SETTINGS };
    for (const row of rows) {
      if (INTERNAL_META_KEYS.has(row.key)) continue;
      try {
        merged[row.key] = JSON.parse(row.valueJson);
      } catch {
        merged[row.key] = row.valueJson;
      }
    }
    merged.promotionWording = {
      ...DEFAULT_APP_SETTINGS.promotionWording,
      ...((merged.promotionWording as Record<string, string>) || {}),
    };
    merged.studentReportFields = {
      ...DEFAULT_APP_SETTINGS.studentReportFields,
      ...((merged.studentReportFields as Record<string, boolean>) || {}),
    };
    if (!Array.isArray(merged.customStudentFields)) merged.customStudentFields = [];
    if (!Array.isArray(merged.defaultAdviceTemplates)) {
      merged.defaultAdviceTemplates = DEFAULT_APP_SETTINGS.defaultAdviceTemplates;
    }
    if (!merged.subjectWeights || typeof merged.subjectWeights !== 'object') {
      merged.subjectWeights = {};
    }
    if (
      typeof merged.sessionDurationDays !== 'number' ||
      !Number.isFinite(merged.sessionDurationDays)
    ) {
      merged.sessionDurationDays = DEFAULT_APP_SETTINGS.sessionDurationDays;
    }
    if (
      typeof merged.logoUrl === 'string' &&
      merged.logoUrl.startsWith('/assets/') &&
      merged.logoUrl.includes('Pondok_Putih')
    ) {
      merged.logoUrl = '/logo-pqps.jpeg';
    }
    const effectiveRankingMode = getEffectiveRankingMode(merged as Partial<AppSettings>);
    merged.rankingDisplayMode = effectiveRankingMode;
    merged.showRankingOnReport = effectiveRankingMode !== 'disabled';
    const result = merged as unknown as AppSettings;
    appSettingsCache = { value: result, expiresAt: now + SETTINGS_CACHE_TTL_MS };
    return result;
  } catch (error) {
    recordSafeSystemError('SETTINGS_READ_FAILED', 'getAppSettings');
    console.error('Failed to fetch settings:', error);
    return { ...DEFAULT_APP_SETTINGS };
  }
}

const REPORT_CONFIG_KEYS = new Set([
  'reportTitle',
  'reportSubtitle',
  'reportHeaderNote',
  'paperSize',
  'paperMarginMm',
  'minReadableFontPt',
  'showRankingOnReport',
  'rankingDisplayMode',
  'showRankProgressOnReport',
  'showHomeroomNoteOnReport',
  'showPromotionOnSem2',
  'showAdviceOnReport',
  'sem1FormatNote',
  'sem2FormatNote',
  'leaderName',
  'leaderTitle',
  'homeroomSignLabel',
  'parentSignLabel',
  'logoUrl',
  'leaderSignatureUrl',
  'stampUrl',
  'studentReportFields',
  'promotionWording',
]);

export async function saveAppSettings(
  updates: Partial<AppSettings>,
  actorProfileId: number,
  actorName = 'Admin'
): Promise<AppSettings> {
  const safeUpdates: Record<string, unknown> = { ...updates };
  if (safeUpdates.paperMarginMm !== undefined) {
    safeUpdates.paperMarginMm = Math.max(8, Math.min(18, Number(safeUpdates.paperMarginMm) || 12));
  }
  if (safeUpdates.minReadableFontPt !== undefined) {
    safeUpdates.minReadableFontPt = Math.max(
      7.2,
      Math.min(9.5, Number(safeUpdates.minReadableFontPt) || 7.5)
    );
  }
  if (safeUpdates.paperSize !== undefined && safeUpdates.paperSize !== 'A4') {
    safeUpdates.paperSize = 'F4';
  }
  if (safeUpdates.sessionDurationDays !== undefined) {
    safeUpdates.sessionDurationDays = Math.max(
      1,
      Math.min(90, Math.round(Number(safeUpdates.sessionDurationDays) || 30))
    );
  }
  if (safeUpdates.rankingDisplayMode !== undefined) {
    const normalizedMode = normalizeRankingDisplayMode(safeUpdates.rankingDisplayMode) || 'top5';
    safeUpdates.rankingDisplayMode = normalizedMode;
    safeUpdates.showRankingOnReport = normalizedMode !== 'disabled';
  } else if (safeUpdates.showRankingOnReport === false) {
    safeUpdates.rankingDisplayMode = 'disabled';
  }

  const entries = Object.entries(safeUpdates).filter(
    ([k, v]) => v !== undefined && !INTERNAL_META_KEYS.has(k)
  );

  for (const [key, value] of entries) {
    const valueJson = JSON.stringify(value);
    await db
      .insert(settings)
      .values({
        key,
        valueJson,
        updatedById: actorProfileId,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: settings.key,
        set: {
          valueJson,
          updatedById: actorProfileId,
          updatedAt: new Date(),
        },
      });
  }

  invalidateSettingsCache();
  const nextSettings = await getAppSettings({ bypassCache: true });

  const touchedReportKeys = entries.map(([k]) => k).filter((k) => REPORT_CONFIG_KEYS.has(k));
  if (touchedReportKeys.length > 0) {
    const history = await getSettingMeta<ReportConfigVersionDTO[]>('report_config_versions', []);
    const nextVersion = (history[0]?.version || 0) + 1;
    const snapshot: Partial<AppSettings> = {};
    for (const k of REPORT_CONFIG_KEYS) {
      const val = (nextSettings as unknown as Record<string, unknown>)[k];
      // Prevent duplicating multi-hundred-KB base64 image blobs across historical versions
      if (typeof val === 'string' && val.startsWith('data:image/') && val.length > 2048) {
        continue;
      }
      (snapshot as Record<string, unknown>)[k] = val;
    }
    history.unshift({
      version: nextVersion,
      savedAt: new Date().toISOString(),
      savedBy: actorName,
      summary: `Pembaruan format rapor (${touchedReportKeys.slice(0, 4).join(', ')}${touchedReportKeys.length > 4 ? ', dll.' : ''})`,
      snapshot,
    });
    await setSettingMeta('report_config_versions', history.slice(0, 20), actorProfileId);
  }

  return nextSettings;
}

export async function appendBackupHistory(
  entry: Omit<BackupHistoryEntryDTO, 'id' | 'createdAt'> & { createdAt?: string },
  actorProfileId: number | null = null
) {
  const createdAt = entry.createdAt || new Date().toISOString();
  const history = await getSettingMeta<BackupHistoryEntryDTO[]>('backup_history', []);
  history.unshift({
    id: `bk_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    ...entry,
    createdAt,
  });
  await setSettingMeta('backup_history', history.slice(0, 50), actorProfileId);
  if (entry.type === 'manual_download' || entry.type === 'pre_restore_snapshot') {
    await setSettingMeta('last_backup_at', createdAt, actorProfileId);
  }
}
