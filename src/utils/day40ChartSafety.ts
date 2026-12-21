export const WEATHER_CACHE_STORAGE_PREFIXES = [
  'wgfy_cache_v1_',
  'om_ec46_',
  'hgtc_hist_v1_',
] as const;

export interface MinimalStorage {
  readonly length: number;
  key(index: number): string | null;
  removeItem(key: string): void;
}

/**
 * 为 40 天温度趋势图动态生成严格不越界、去重且严格升序的 X 轴日期刻度下标：
 * - 常规满 40 天时保持原有经典刻度（竖屏 [0, 9, 19, 29, 39]、横屏 [0, 5, 10, 15, 21, 27, 33, 39]）
 * - 当 daysLength 为 0 / 1 / 5 / 28 / 29 等任意短数组时自动安全收缩并保证 0 <= ti < daysLength
 */
export function buildDay40XTickIndices(daysLength: number, fullscreen: boolean): number[] {
  if (!Number.isFinite(daysLength) || daysLength <= 0) return [];
  const n = Math.floor(daysLength);
  if (n === 1) return [0];

  const raw: number[] = [];
  if (fullscreen) {
    if (n >= 34) {
      raw.push(0, 5, 10, 15, 21, 27, 33, n - 1);
    } else {
      const count = Math.min(8, n);
      for (let i = 0; i < count; i += 1) {
        raw.push(Math.round((i * (n - 1)) / Math.max(1, count - 1)));
      }
    }
  } else if (n >= 30) {
    raw.push(0, 9, 19, 29, n - 1);
  } else {
    const count = Math.min(5, n);
    for (let i = 0; i < count; i += 1) {
      raw.push(Math.round((i * (n - 1)) / Math.max(1, count - 1)));
    }
  }

  const seen = new Set<number>();
  const out: number[] = [];
  for (const ti of raw) {
    if (!Number.isInteger(ti) || ti < 0 || ti >= n || seen.has(ti)) continue;
    seen.add(ti);
    out.push(ti);
  }
  out.sort((a, b) => a - b);
  return out;
}

export function isWeatherCacheStorageKey(key: string): boolean {
  return WEATHER_CACHE_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/**
 * 仅清理天气与历史缓存键，严格保留用户城市列表、主题偏好、祈福打卡与设备标识等个人数据。
 */
export function clearWeatherCachesOnly(storage?: MinimalStorage | null): number {
  const target: MinimalStorage | null =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined' && window.localStorage
        ? window.localStorage
        : null;
  if (!target) return 0;

  let removed = 0;
  try {
    for (let i = target.length - 1; i >= 0; i -= 1) {
      const k = target.key(i);
      if (k && isWeatherCacheStorageKey(k)) {
        try {
          target.removeItem(k);
          removed += 1;
        } catch {
          // ignore per-key storage errors
        }
      }
    }
  } catch {
    // ignore storage access errors
  }
  return removed;
}
