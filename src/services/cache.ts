interface CacheRecord<T> {
  ts: number;
  ttlMs: number;
  data: T;
}

const memCache = new Map<string, CacheRecord<unknown>>();
const PREFIX = 'wgfy_cache_v1_';

export function coordBucket(lat: number, lon: number): string {
  return `${lat.toFixed(2)}_${lon.toFixed(2)}`;
}

const STALE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 过期骨架保留 7 天用于 SWR 秒开与 Fast Lane，绝不在 10 分钟后删掉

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
    if (now - parsed.ts < parsed.ttlMs) {
      memCache.set(key, parsed);
      return parsed.data;
    }
    // 仅清理超过 7 天的陈旧脏记录；10 分钟到 7 天内的过期记录必须保留给 getStaleCache 作为骨架！
    if (now - parsed.ts > STALE_MAX_AGE_MS) {
      localStorage.removeItem(PREFIX + key);
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function getStaleCache<T>(key: string): T | null {
  const mem = memCache.get(key) as CacheRecord<T> | undefined;
  if (mem) return mem.data;
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheRecord<T>;
    return parsed.data;
  } catch {
    return null;
  }
}

export function setCache<T>(key: string, data: T, ttlMs: number): void {
  const rec: CacheRecord<T> = { ts: Date.now(), ttlMs, data };
  memCache.set(key, rec);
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
