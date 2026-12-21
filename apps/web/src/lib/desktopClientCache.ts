"use client";

const memoryCache = new Map<string, { value: unknown; updatedAt: number }>();
let activeUserId: string | null = null;

export function setActiveCacheUser(userId: string | null): void {
  if (userId !== activeUserId) {
    memoryCache.clear();
    activeUserId = userId;
  }
}

export function getActiveCacheUser(): string | null {
  return activeUserId;
}

export function getClientCache<T>(key: string): T | null {
  const hit = memoryCache.get(key);
  return hit ? (hit.value as T) : null;
}

export function setClientCache<T>(key: string, value: T): void {
  memoryCache.set(key, { value, updatedAt: Date.now() });
}

export function clearClientCache(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    return;
  }
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
    }
  }
}
