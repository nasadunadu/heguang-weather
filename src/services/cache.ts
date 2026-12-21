interface CacheRecord<T> {
  ts: number;
  ttlMs: number;
  data: T;
}

const memCache = new Map<string, CacheRecord<unknown>>();
export const CACHE_PREFIX = 'wgfy_cache_v1_';
const PREFIX = CACHE_PREFIX;

export function coordBucket(lat: number, lon: number): string {
  return `${lat.toFixed(2)}_${lon.toFixed(2)}`;
}

export const STALE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 过期骨架保留 7 天用于 SWR 秒开与 Fast Lane，超期硬淘汰防僵尸缓存

export function removeCache(key: string): void {
  memCache.delete(key);
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    // ignore storage errors
  }
}

export function clearAllMemoryCache(): void {
  memCache.clear();
}

export function getCache<T>(key: string): T | null {
  const now = Date.now();
  const mem = memCache.get(key) as CacheRecord<T> | undefined;
  if (mem && now - mem.ts < mem.ttlMs) {
    return mem.data;
  }
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheRecord<T>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.ts !== 'number' || !Number.isFinite(parsed.ts)) {
      localStorage.removeItem(PREFIX + key);
      return null;
    }
    if (now - parsed.ts < parsed.ttlMs) {
      memCache.set(key, parsed);
      return parsed.data;
    }
    // 仅清理超过 7 天的陈旧脏记录；10 分钟到 7 天内的过期记录保留给 getStaleCache 作为骨架
    if (now - parsed.ts > STALE_MAX_AGE_MS) {
      localStorage.removeItem(PREFIX + key);
    }
  } catch {
    try {
      localStorage.removeItem(PREFIX + key);
    } catch {
      // ignore storage errors
    }
  }
  return null;
}

export function getStaleCache<T>(key: string, now: number = Date.now()): T | null {
  const mem = memCache.get(key) as CacheRecord<T> | undefined;
  if (mem) {
    if (typeof mem.ts === 'number' && Number.isFinite(mem.ts) && now - mem.ts <= STALE_MAX_AGE_MS && mem.data != null) {
      return mem.data;
    }
    removeCache(key);
    return null;
  }
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheRecord<T>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.ts !== 'number' ||
      !Number.isFinite(parsed.ts) ||
      now - parsed.ts > STALE_MAX_AGE_MS ||
      parsed.data == null
    ) {
      localStorage.removeItem(PREFIX + key);
      return null;
    }
    return parsed.data;
  } catch {
    try {
      localStorage.removeItem(PREFIX + key);
    } catch {
      // ignore storage errors
    }
    return null;
  }
}

export function setCache<T>(
  key: string,
  data: T,
  ttlMs: number,
  options?: { persist?: boolean }
): void {
  const rec: CacheRecord<T> = { ts: Date.now(), ttlMs, data };
  memCache.set(key, rec);
  if (options?.persist === false) {
    // 大体积原始矩阵仅留内存缓存，同时清理历史遗留同名键以释放移动端 localStorage 配额
    try {
      localStorage.removeItem(PREFIX + key);
    } catch {
      // ignore storage errors
    }
    return;
  }
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(rec));
  } catch {
    // storage quota fallback: keep memory cache only
  }
}

export function clearWeatherCache(lat: number, lon: number): void {
  const bucket = coordBucket(lat, lon);
  for (const k of Array.from(memCache.keys())) {
    if (k.includes(bucket)) memCache.delete(k);
  }
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX) && k.includes(bucket)) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}
