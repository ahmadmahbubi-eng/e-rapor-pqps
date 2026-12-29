import type { RoleType } from '../shared/types.ts';

// Keep auth token strictly in JS memory (never localStorage) for security.
let memoryToken: string | null = null;
let memoryActiveRole: RoleType | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setActiveRoleHeader(role: RoleType | null) {
  memoryActiveRole = role;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

const inFlightGets = new Map<string, Promise<unknown>>();

export async function apiRequest<T = unknown>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    tokenOverride?: string;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token = options.tokenOverride ?? memoryToken;
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (memoryActiveRole) {
    headers['X-Active-Role'] = memoryActiveRole;
  }

  // Coalesce identical concurrent GET requests (0ms TTL: never serves stale completed data)
  const canDedupe = method === 'GET' && !options.signal;
  const dedupeKey = canDedupe ? `${path}|${memoryActiveRole || ''}|${token ? '1' : '0'}` : '';
  if (canDedupe) {
    const existing = inFlightGets.get(dedupeKey);
    if (existing) {
      return existing as Promise<T>;
    }
  }

  const run = (async () => {
    const res = await fetch(`/api${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      signal: options.signal,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { error: text || 'Respons server tidak valid.' };
    }

    if (!res.ok) {
      throw new ApiError(
        String(json.error || `Permintaan gagal (${res.status})`),
        res.status,
        json
      );
    }
    return json as T;
  })();

  if (canDedupe) {
    inFlightGets.set(dedupeKey, run);
    const cleanup = () => {
      if (inFlightGets.get(dedupeKey) === run) {
        inFlightGets.delete(dedupeKey);
      }
    };
    run.then(cleanup, cleanup);
  }

  return run;
}

// Temporary offline grade draft queue (cleared automatically on logout)
const OFFLINE_DRAFT_KEY = 'pqps_offline_grade_drafts_v1';

export interface OfflineGradeDraft {
  key: string;
  studentId: number;
  studentName: string;
  subjectId: number;
  subjectName: string;
  classId: number;
  semesterId: number;
  score: number | null;
  isNotApplicable: boolean;
  competencyText: string;
  competencyMethod: 'auto' | 'manual' | 'auto_edited';
  advice: string;
  expectedVersion?: number;
  savedAt: string;
}

export function getOfflineDrafts(): OfflineGradeDraft[] {
  try {
    const raw = sessionStorage.getItem(OFFLINE_DRAFT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineDraft(draft: OfflineGradeDraft) {
  const existing = getOfflineDrafts().filter((d) => d.key !== draft.key);
  existing.push(draft);
  try {
    sessionStorage.setItem(OFFLINE_DRAFT_KEY, JSON.stringify(existing));
  } catch {
    // ignore quota errors
  }
}

export function removeOfflineDraft(key: string) {
  const next = getOfflineDrafts().filter((d) => d.key !== key);
  try {
    sessionStorage.setItem(OFFLINE_DRAFT_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

export function clearAllOfflineDrafts() {
  try {
    sessionStorage.removeItem(OFFLINE_DRAFT_KEY);
  } catch {
    // ignore
  }
}
