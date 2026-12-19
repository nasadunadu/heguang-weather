import type { CityLocation, WxKey } from '../types/weather';
import { isNativeApp, NATIVE_API_ORIGIN } from './nativeBridge';

const IDB_NAME = 'hgtc_weather_db';
const IDB_STORE = 'kv';
const CITIES_KEY = 'hgtc_cities_v1';
const ACTIVE_KEY = 'hgtc_active_city_v1';

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** 双写 localStorage + IndexedDB，保障 iPhone 桌面 PWA 长期记住每位用户自己的城市列表 */
export async function saveCitiesPersistent(cities: CityLocation[], activeId: string): Promise<void> {
  try {
    localStorage.setItem(CITIES_KEY, JSON.stringify(cities));
    localStorage.setItem(ACTIVE_KEY, activeId);
  } catch {
    // ignore
  }
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(cities, CITIES_KEY);
    tx.objectStore(IDB_STORE).put(activeId, ACTIVE_KEY);
  } catch {
    // ignore
  }
}

export async function loadCitiesFromIdb(): Promise<{ cities: CityLocation[] | null; activeId: string | null }> {
  const db = await openDb();
  if (!db) return { cities: null, activeId: null };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const r1 = store.get(CITIES_KEY);
      const r2 = store.get(ACTIVE_KEY);
      tx.oncomplete = () => {
        resolve({
          cities: Array.isArray(r1.result) && r1.result.length ? (r1.result as CityLocation[]) : null,
          activeId: typeof r2.result === 'string' ? r2.result : null,
        });
      };
      tx.onerror = () => resolve({ cities: null, activeId: null });
    } catch {
      resolve({ cities: null, activeId: null });
    }
  });
}

/** 解析分享链接里的 ?cities=... 参数，实现零登录跨设备一键同步城市方案 */
export function parseSharedCitiesFromUrl(): CityLocation[] | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('cities');
    if (!raw) return null;
    const list = raw
      .split(';')
      .map((seg, idx) => {
        const [name, latStr, lonStr] = seg.split(',');
        const lat = Number(latStr);
        const lon = Number(lonStr);
        if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        return {
          id: `shared-${idx}-${lat.toFixed(2)}-${lon.toFixed(2)}`,
          name: decodeURIComponent(name),
          lat,
          lon,
        } satisfies CityLocation;
      })
      .filter(Boolean) as CityLocation[];
    return list.length ? list : null;
  } catch {
    return null;
  }
}

export function buildShareCitiesUrl(cities: CityLocation[]): string {
  const encoded = cities
    .filter((c) => !c.isCurrentGps)
    .slice(0, 10)
    .map((c) => `${encodeURIComponent(c.name)},${c.lat.toFixed(3)},${c.lon.toFixed(3)}`)
    .join(';');
  const base = isNativeApp()
    ? `${NATIVE_API_ORIGIN}/`
    : `${window.location.origin}${window.location.pathname}`;
  return encoded ? `${base}?cities=${encoded}` : base;
}

export interface CitySnapshot {
  temp: number;
  apparent: number;
  tmax: number;
  tmin: number;
  code: number;
  wxKey?: WxKey;
  isDay: boolean;
  windSpeed: number;
  windDir: number;
  humidity: number;
  todayCode: number;
  todayWxKey?: WxKey;
  tomCode: number;
  tomWxKey?: WxKey;
  tomTmax: number;
  tomTmin: number;
  updatedAt?: number;
}

/** 单次 Open-Meteo 多坐标批量请求，瞬间拉齐全部关注城市的实时天象、温度与今明预报（支撑丝滑整屏滑切预览） */
export async function fetchCitiesSnapshots(cities: CityLocation[]): Promise<Record<string, CitySnapshot>> {
  if (!cities.length) return {};
  const lats = cities.map((c) => c.lat.toFixed(4)).join(',');
  const lons = cities.map((c) => c.lon.toFixed(4)).join(',');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m,wind_direction_10m&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=2&timezone=auto`;
  const res = await fetch(url, { signal: AbortSignal.timeout(6500) });
  if (!res.ok) return {};
  const raw = await res.json();
  const arr = Array.isArray(raw) ? raw : [raw];
  const fetchedAt = Date.now();
  const map: Record<string, CitySnapshot> = {};
  cities.forEach((c, idx) => {
    const item = arr[idx];
    if (!item?.current) return;
    const curTemp = Math.round(item.current.temperature_2m ?? 0);
    const curCode = item.current.weather_code ?? 0;
    map[c.id] = {
      temp: curTemp,
      apparent: Math.round(item.current.apparent_temperature ?? curTemp),
      tmax: Math.round(item.daily?.temperature_2m_max?.[0] ?? curTemp),
      tmin: Math.round(item.daily?.temperature_2m_min?.[0] ?? curTemp),
      code: curCode,
      isDay: (item.current.is_day ?? 1) === 1,
      windSpeed: Math.round(item.current.wind_speed_10m ?? 6),
      windDir: Math.round(item.current.wind_direction_10m ?? 90),
      humidity: Math.round(item.current.relative_humidity_2m ?? 55),
      todayCode: item.daily?.weather_code?.[0] ?? curCode,
      tomCode: item.daily?.weather_code?.[1] ?? curCode,
      tomTmax: Math.round(item.daily?.temperature_2m_max?.[1] ?? curTemp),
      tomTmin: Math.round(item.daily?.temperature_2m_min?.[1] ?? curTemp),
      updatedAt: fetchedAt,
    };
  });
  return map;
}
