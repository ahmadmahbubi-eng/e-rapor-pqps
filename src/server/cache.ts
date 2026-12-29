/**
 * Lightweight in-memory server cache for rarely-changing reference data & short-TTL scoped dashboards.
 * - Safe for Vercel Serverless warm containers AND persistent Node servers.
 * - NEVER caches individual volatile grade rows (optimistic version checks always hit DB live).
 * - Immediately invalidated on any write/mutation via broadcastEvent() or direct invalidation calls.
 */

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const referenceStore = new Map<string, CacheEntry<unknown>>();
const dashboardStore = new Map<string, CacheEntry<unknown>>();

const MAX_DASHBOARD_ENTRIES = 120;

export function getReferenceCache<T>(key: string): T | null {
  const entry = referenceStore.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    referenceStore.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setReferenceCache<T>(key: string, value: T, ttlMs = 90_000): void {
  referenceStore.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

export function invalidateReferenceCache(key?: string): void {
  if (key) {
    referenceStore.delete(key);
  } else {
    referenceStore.clear();
  }
}

export function getDashboardCache<T>(key: string): T | null {
  const entry = dashboardStore.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    dashboardStore.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setDashboardCache<T>(key: string, value: T, ttlMs = 20_000): void {
  if (dashboardStore.size >= MAX_DASHBOARD_ENTRIES) {
    dashboardStore.clear();
  }
  dashboardStore.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
}

export function invalidateDashboardCache(): void {
  dashboardStore.clear();
}

export function invalidateAllServerCaches(): void {
  referenceStore.clear();
  dashboardStore.clear();
}
