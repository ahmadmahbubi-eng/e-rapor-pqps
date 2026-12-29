import type { Server } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  deriveChannelSignature,
  invalidateSessionCache,
  invalidateSettingsCache,
} from './auth.ts';
import { invalidateAllServerCaches, invalidateDashboardCache } from './cache.ts';
import type { RoleType, UserSession } from '../shared/types.ts';

export interface RealtimeEvent {
  type:
    | 'connected'
    | 'grade:updated'
    | 'ranking:updated'
    | 'report:updated'
    | 'promotion:updated'
    | 'settings:updated'
    | 'data:changed';
  payload?: Record<string, unknown>;
  timestamp: string;
}

export interface ClientRealtimeConfig {
  mode: 'manual' | 'supabase' | 'websocket' | 'polling';
  lowDataMode?: boolean;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  channels: string[];
}

let wssInstance: WebSocketServer | null = null;

function getSupabaseRealtimeEnv() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return {
    url,
    anonKey,
    serviceRoleKey,
    enabledForPublish: Boolean(url && serviceRoleKey),
    enabledForClient: Boolean(url && anonKey && serviceRoleKey),
  };
}

/**
 * Generates opaque, HMAC-signed channel names so a user can NEVER guess
 * or subscribe to another class/subject's realtime channel using only the anon key.
 */
function adminChannel(): string {
  return `pqps-admin-${deriveChannelSignature('admin')}`;
}

function globalChannel(): string {
  return `pqps-global-${deriveChannelSignature('global')}`;
}

function homeroomChannel(classId: number): string {
  return `pqps-hr-${classId}-${deriveChannelSignature(`homeroom:${classId}`)}`;
}

function teacherChannel(classId: number, subjectId: number): string {
  return `pqps-tch-${classId}-${subjectId}-${deriveChannelSignature(`teacher:${classId}:${subjectId}`)}`;
}

/**
 * Returns the exact list of realtime channels a logged-in user is permitted to listen to.
 * Teachers ONLY receive channel topics for their assigned (classId, subjectId) pairs.
 * Homerooms ONLY receive channels for their assigned homeroom classes.
 * Ranking, promotion, and report events are NEVER routed to subject teacher channels.
 */
export function getAllowedRealtimeConfigForSession(
  session: UserSession,
  activeRole: RoleType,
  lowDataMode = true
): ClientRealtimeConfig {
  if (lowDataMode) {
    return {
      mode: 'manual',
      lowDataMode: true,
      channels: [],
    };
  }

  const channels = new Set<string>();
  channels.add(globalChannel());

  if (
    (activeRole === 'super_admin' && session.roles.includes('super_admin')) ||
    (activeRole === 'admin' && (session.roles.includes('admin') || session.roles.includes('super_admin')))
  ) {
    channels.add(adminChannel());
  } else if (activeRole === 'homeroom' && session.roles.includes('homeroom')) {
    for (const cid of session.homeroomClassIds) {
      channels.add(homeroomChannel(cid));
    }
  } else {
    for (const a of session.teacherAssignments) {
      channels.add(teacherChannel(a.classId, a.subjectId));
    }
  }

  const sb = getSupabaseRealtimeEnv();
  if (sb.enabledForClient) {
    return {
      mode: 'supabase',
      lowDataMode: false,
      supabaseUrl: sb.url,
      supabaseAnonKey: sb.anonKey,
      channels: Array.from(channels),
    };
  }

  if (process.env.VERCEL === '1') {
    return {
      mode: 'polling',
      lowDataMode: false,
      channels: [],
    };
  }

  return {
    mode: 'websocket',
    lowDataMode: false,
    channels: Array.from(channels),
  };
}

export function resolveTargetChannels(
  type: RealtimeEvent['type'],
  payload?: Record<string, unknown>
): string[] {
  const targets = new Set<string>();
  const classId = Number(payload?.classId || 0);
  const subjectId = Number(payload?.subjectId || 0);

  if (type === 'settings:updated' || type === 'data:changed') {
    targets.add(globalChannel());
    targets.add(adminChannel());
    return Array.from(targets);
  }

  // Always notify Admin channel
  targets.add(adminChannel());

  // Homeroom gets class-level updates (grades, rankings, reports, promotions)
  if (classId > 0) {
    targets.add(homeroomChannel(classId));
  }

  // Subject teachers ONLY receive grade:updated for their exact (classId, subjectId)
  // They NEVER receive ranking, promotion, or homeroom report events!
  if (type === 'grade:updated' && classId > 0 && subjectId > 0) {
    targets.add(teacherChannel(classId, subjectId));
  }

  return Array.from(targets);
}

/**
 * Strips any personal/student identifiers before publishing over Supabase Realtime.
 * Only minimal invalidation metadata (classId, subjectId, semesterId) is sent;
 * actual student data is always fetched via RBAC-protected /api/* endpoints.
 */
export function sanitizeRealtimePayload(payload?: Record<string, unknown>): Record<string, unknown> {
  if (!payload) return {};
  const safe: Record<string, unknown> = {};
  if (payload.classId !== undefined) safe.classId = Number(payload.classId);
  if (payload.subjectId !== undefined) safe.subjectId = Number(payload.subjectId);
  if (payload.semesterId !== undefined) safe.semesterId = Number(payload.semesterId);
  if (payload.entity !== undefined) safe.entity = String(payload.entity);
  if (payload.batch !== undefined) safe.batch = Boolean(payload.batch);
  if (payload.finalized !== undefined) safe.finalized = Boolean(payload.finalized);
  if (payload.unlocked !== undefined) safe.unlocked = Boolean(payload.unlocked);
  return safe;
}

export function initRealtimeServer(server: Server) {
  if (wssInstance) return wssInstance;

  wssInstance = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

  wssInstance.on('connection', (socket) => {
    const welcome: RealtimeEvent = {
      type: 'connected',
      payload: { message: 'Sinkronisasi real-time aktif' },
      timestamp: new Date().toISOString(),
    };
    socket.send(JSON.stringify(welcome));

    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg?.type === 'ping') {
          socket.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
        }
      } catch {
        // ignore malformed frames
      }
    });
  });

  return wssInstance;
}

export async function broadcastEvent(
  type: RealtimeEvent['type'],
  payload?: Record<string, unknown>
): Promise<void> {
  if (type === 'data:changed') {
    invalidateSessionCache();
    invalidateSettingsCache();
    invalidateAllServerCaches();
  } else if (type === 'settings:updated') {
    invalidateSettingsCache();
    invalidateAllServerCaches();
  } else {
    // grade:updated, ranking:updated, report:updated, promotion:updated
    invalidateDashboardCache();
  }
  const timestamp = new Date().toISOString();

  // 1. Local WebSocket broadcast (when running persistent Node server)
  if (wssInstance) {
    const message = JSON.stringify({
      type,
      payload: payload ?? {},
      timestamp,
    } satisfies RealtimeEvent);

    for (const client of wssInstance.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }

  // 2. Supabase Realtime REST Broadcast (for Vercel Serverless + multi-instance production)
  const sb = getSupabaseRealtimeEnv();
  if (!sb.enabledForPublish) return;

  const topics = resolveTargetChannels(type, payload);
  if (topics.length === 0) return;

  const safePayload: RealtimeEvent = {
    type,
    payload: sanitizeRealtimePayload(payload),
    timestamp,
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1500);

  try {
    const res = await fetch(`${sb.url}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: sb.serviceRoleKey,
        Authorization: `Bearer ${sb.serviceRoleKey}`,
      },
      body: JSON.stringify({
        messages: topics.map((topic) => ({
          topic,
          event: 'erapor-sync',
          payload: safePayload,
        })),
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn(`Supabase Realtime broadcast warning (${res.status})`);
    }
  } catch (err) {
    // Non-fatal: never break a saved grade or ranking due to transient realtime network timeout
    console.warn('Supabase Realtime broadcast skipped:', (err as Error)?.message || err);
  } finally {
    clearTimeout(timeout);
  }
}
