import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_CITIES, DEFAULT_SEED_ID } from '../constants/weather';
import {
  fetchCitiesSnapshots,
  loadCitiesFromIdb,
  parseSharedCitiesFromUrl,
  saveCitiesPersistent,
  type CitySnapshot,
} from '../services/cityStorage';
import { buildFallbackBundle } from '../services/fallbackSnapshot';
import { requestBrowserPosition, reverseGeocode } from '../services/geoApi';
import { getCachedWeatherBundle, loadWeatherBundle } from '../services/weatherApi';
import type { CityLocation, UserSettings, WeatherBundle } from '../types/weather';

const CITIES_KEY = 'hgtc_cities_v1';
const LEGACY_CITIES_KEY = 'wgfy_cities_v1';
const ACTIVE_CITY_KEY = 'hgtc_active_city_v1';
const LEGACY_ACTIVE_KEY = 'wgfy_active_city_v1';
const SETTINGS_KEY = 'hgtc_settings_v1';
const DEMO_CLEANED_KEY = 'hgtc_demo_cleaned_v1';
const LEGACY_DEMO_IDS = new Set(['yuhang-wl', 'hangzhou-xihu', 'shanghai']);

/**
 * 一次性清理早期版本自动塞入的 3 个示范城市（余杭未来科技城/西湖区/上海市）：
 * - 仅当用户列表中除 GPS 外「完全只是那 3 个旧示范城的子集」时自动清除，绝不误删用户自己添加的城市。
 */
function sanitizeLegacyDemoCities(list: CityLocation[]): { cities: CityLocation[]; changed: boolean } {
  if (!Array.isArray(list) || !list.length) return { cities: DEFAULT_CITIES, changed: true };
  if (localStorage.getItem(DEMO_CLEANED_KEY) === '1') return { cities: list, changed: false };

  const gps = list.filter((c) => c.isCurrentGps);
  const nonGps = list.filter((c) => !c.isCurrentGps);
  const hasYuhangSeed = nonGps.some((c) => c.id === 'yuhang-wl' || c.id === 'hangzhou-xihu');
  const allNonGpsAreDemo = nonGps.length > 0 && nonGps.every((c) => LEGACY_DEMO_IDS.has(c.id));

  if (hasYuhangSeed && allNonGpsAreDemo) {
    try {
      localStorage.setItem(DEMO_CLEANED_KEY, '1');
    } catch {
      // ignore
    }
    const cleaned = gps.length > 0 ? gps : DEFAULT_CITIES;
    return { cities: cleaned, changed: true };
  }
  return { cities: list, changed: false };
}

function loadInitialSettings(): UserSettings {
  const envQwKey = import.meta.env.VITE_QWEATHER_API_KEY || '';
  const envQwHost = import.meta.env.VITE_QWEATHER_API_HOST || 'devapi.qweather.com';
  const envAmapKey = import.meta.env.VITE_AMAP_WEB_KEY || '';
  try {
    const raw = localStorage.getItem(SETTINGS_KEY) || localStorage.getItem('wgfy_settings_v1');
    if (raw) {
      const p = JSON.parse(raw) as Partial<UserSettings>;
      return {
        theme: 'xuanzhi',
        qweatherKey: p.qweatherKey ?? envQwKey,
        qweatherHost: p.qweatherHost || envQwHost,
        amapKey: p.amapKey ?? envAmapKey,
        showDesktopFrame: p.showDesktopFrame ?? true,
        showSunGlowBanner: p.showSunGlowBanner ?? false,
      };
    }
  } catch {
    // ignore
  }
  return {
    theme: 'xuanzhi',
    qweatherKey: envQwKey,
    qweatherHost: envQwHost,
    amapKey: envAmapKey,
    showDesktopFrame: true,
    showSunGlowBanner: false,
  };
}

function loadInitialCities(): CityLocation[] {
  const fromUrl = parseSharedCitiesFromUrl();
  if (fromUrl && fromUrl.length > 0) return fromUrl;
  try {
    const raw = localStorage.getItem(CITIES_KEY) || localStorage.getItem(LEGACY_CITIES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CityLocation[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        const { cities: cleaned, changed } = sanitizeLegacyDemoCities(parsed);
        if (changed) {
          void saveCitiesPersistent(cleaned, cleaned[0].id);
        }
        return cleaned;
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_CITIES;
}

/** 根据已拉取的轻快照生成该城专属的初始占位 Bundle（彻底避免切城时闪现上一城数据） */
export function buildCityPlaceholderBundle(city: CityLocation, snap?: CitySnapshot): WeatherBundle {
  const base = buildFallbackBundle(city);
  if (!snap) return base;
  const nextDaily16 = base.daily16.map((d, idx) => {
    if (idx === 0) return { ...d, tmax: snap.tmax, tmin: snap.tmin, code: snap.todayCode };
    if (idx === 1) return { ...d, tmax: snap.tomTmax, tmin: snap.tomTmin, code: snap.tomCode };
    return d;
  });
  return {
    ...base,
    current: {
      ...base.current,
      temp: snap.temp,
      apparent: snap.apparent,
      code: snap.code,
      isDay: snap.isDay,
      windSpeed: snap.windSpeed,
      windDir: snap.windDir,
      humidity: snap.humidity,
    },
    daily16: nextDaily16,
  };
}

export function useAppState() {
  const [settings, setSettingsState] = useState<UserSettings>(loadInitialSettings);
  const [cities, setCities] = useState<CityLocation[]>(loadInitialCities);
  const [activeCityId, setActiveCityId] = useState<string>(() => {
    const fromUrl = parseSharedCitiesFromUrl();
    if (fromUrl && fromUrl.length > 0) return fromUrl[0].id;
    try {
      const saved = localStorage.getItem(ACTIVE_CITY_KEY) || localStorage.getItem(LEGACY_ACTIVE_KEY);
      if (saved && cities.some((c) => c.id === saved)) return saved;
    } catch {
      // ignore
    }
    return cities[0].id;
  });

  const activeCity = cities.find((c) => c.id === activeCityId) || cities[0];

  // 每座城市独立持有一份完整气象 Bundle 缓存，冷启动优先同步水合本地缓存，杜绝“先闪假晴天再跳真天气”！
  const [bundlesById, setBundlesById] = useState<Record<string, WeatherBundle>>(() => {
    const cached = getCachedWeatherBundle(activeCity, settings);
    return {
      [activeCity.id]: cached || buildFallbackBundle(activeCity),
    };
  });
  const [citySnapshots, setCitySnapshots] = useState<Record<string, CitySnapshot>>({});
  const [loadingById, setLoadingById] = useState<Record<string, boolean>>({});
  const [locating, setLocating] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const autoSyncedOnce = useRef(false);
  const lastWeatherSyncAtRef = useRef<number>(0);
  const lastGpsSyncAtRef = useRef<number>(0);
  const inflightRef = useRef<Set<string>>(new Set());

  const rawActiveBundle = bundlesById[activeCity.id];
  const bundle = rawActiveBundle
    ? { ...rawActiveBundle, location: activeCity }
    : buildCityPlaceholderBundle(activeCity, citySnapshots[activeCity.id]);
  const loading = Boolean(loadingById[activeCity.id]);

  // IndexedDB 恢复用户长期关注的城市列表
  useEffect(() => {
    const fromUrl = parseSharedCitiesFromUrl();
    if (fromUrl) {
      saveCitiesPersistent(fromUrl, fromUrl[0].id);
      setGeoNotice(`已从分享链接恢复 ${fromUrl.length} 座关注城市`);
      return;
    }
    const hasLs = Boolean(localStorage.getItem(CITIES_KEY) || localStorage.getItem(LEGACY_CITIES_KEY));
    if (!hasLs) {
      loadCitiesFromIdb().then(({ cities: idbCities, activeId }) => {
        if (idbCities && idbCities.length) {
          const { cities: cleaned, changed } = sanitizeLegacyDemoCities(idbCities);
          setCities(cleaned);
          const nextActive =
            activeId && cleaned.some((c) => c.id === activeId) ? activeId : cleaned[0].id;
          setActiveCityId(nextActive);
          if (changed) void saveCitiesPersistent(cleaned, nextActive);
        }
      });
    }
  }, []);

  const updateSettings = useCallback((patch: Partial<UserSettings>) => {
    setSettingsState((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const persistCities = useCallback(
    (nextCities: CityLocation[], nextActiveId?: string) => {
      const targetId = nextActiveId || activeCityId;
      setCities(nextCities);
      if (nextActiveId) setActiveCityId(nextActiveId);
      void saveCitiesPersistent(nextCities, targetId);
    },
    [activeCityId]
  );

  const selectCity = useCallback(
    (id: string) => {
      setActiveCityId(id);
      void saveCitiesPersistent(cities, id);
    },
    [cities]
  );

  const switchCityByDelta = useCallback(
    (delta: 1 | -1) => {
      if (cities.length <= 1) return;
      const idx = cities.findIndex((c) => c.id === activeCity.id);
      const nextIdx = (idx + delta + cities.length) % cities.length;
      const nextCity = cities[nextIdx];
      setActiveCityId(nextCity.id);
      void saveCitiesPersistent(cities, nextCity.id);
    },
    [activeCity.id, cities]
  );

  const addCity = useCallback(
    (city: CityLocation) => {
      const existing = cities.find(
        (c) => Math.abs(c.lat - city.lat) < 0.03 && Math.abs(c.lon - city.lon) < 0.03 && !c.isCurrentGps
      );
      if (existing) {
        selectCity(existing.id);
        return;
      }
      const next = [...cities, city];
      persistCities(next, city.id);
      setGeoNotice(`已添加 ${city.name}`);
    },
    [cities, persistCities, selectCity]
  );

  const removeCity = useCallback(
    (id: string) => {
      if (cities.length <= 1) return;
      const next = cities.filter((c) => c.id !== id);
      const nextActive = id === activeCityId ? next[0].id : activeCityId;
      persistCities(next, nextActive);
    },
    [activeCityId, cities, persistCities]
  );

  const moveCity = useCallback(
    (id: string, dir: -1 | 1) => {
      const idx = cities.findIndex((c) => c.id === id);
      const target = idx + dir;
      if (idx < 0 || target < 0 || target >= cities.length) return;
      const next = [...cities];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      persistCities(next, activeCityId);
    },
    [activeCityId, cities, persistCities]
  );

  const pinCityTop = useCallback(
    (id: string) => {
      const idx = cities.findIndex((c) => c.id === id);
      if (idx <= 0) return;
      const next = [...cities];
      const [item] = next.splice(idx, 1);
      next.unshift(item);
      persistCities(next, item.id);
      setGeoNotice(`已将 ${item.name} 置顶为主城`);
    },
    [cities, persistCities]
  );

  /** 加载指定城市的完整气象 Bundle 并存入按城市 ID 隔离的缓存表 */
  const fetchCityBundle = useCallback(
    async (city: CityLocation, force = false, silent = false) => {
      const key = `${city.id}:${city.lat.toFixed(3)},${city.lon.toFixed(3)}`;
      if (!force && inflightRef.current.has(key)) return;
      inflightRef.current.add(key);
      setLoadingById((prev) => ({ ...prev, [city.id]: true }));
      try {
        const data = await loadWeatherBundle(city, settings, force, (partial) => {
          // 若当前已有该城实况缓存（含 1km 雷达/预警），强制刷新时跳过中间半成品覆盖，避免通知条 1→2→1 抖动
          setBundlesById((prev) => {
            const existing = prev[city.id];
            if (existing?.isLive && force) return prev;
            return { ...prev, [city.id]: partial };
          });
        });
        setBundlesById((prev) => ({ ...prev, [city.id]: data }));
        lastWeatherSyncAtRef.current = Date.now();
        // 同步更新该城轻量快照
        if (data.isLive) {
          const d0 = data.daily16[0];
          const d1 = data.daily16[1] || d0;
          setCitySnapshots((prev) => ({
            ...prev,
            [city.id]: {
              temp: Math.round(data.current.temp),
              apparent: Math.round(data.current.apparent),
              tmax: Math.round(d0?.tmax ?? data.current.temp),
              tmin: Math.round(d0?.tmin ?? data.current.temp),
              code: data.current.code,
              isDay: data.current.isDay,
              windSpeed: Math.round(data.current.windSpeed),
              windDir: Math.round(data.current.windDir),
              humidity: Math.round(data.current.humidity),
              todayCode: d0?.code ?? data.current.code,
              tomCode: d1?.code ?? data.current.code,
              tomTmax: Math.round(d1?.tmax ?? data.current.temp),
              tomTmin: Math.round(d1?.tmin ?? data.current.temp),
            },
          }));
        }
        if (force && !silent) setGeoNotice(`已同步 ${city.name} 实时气象`);
      } finally {
        inflightRef.current.delete(key);
        setLoadingById((prev) => ({ ...prev, [city.id]: false }));
      }
    },
    [settings]
  );

  const locateCurrentPosition = useCallback(
    async (
      silent = false,
      options: { switchToGps?: boolean; forceRefreshAfter?: boolean } = {}
    ) => {
      const { switchToGps = true, forceRefreshAfter = true } = options;
      setLocating(true);
      if (!silent) setGeoNotice(null);
      try {
        const pos = await requestBrowserPosition();
        const place = await reverseGeocode(pos.lat, pos.lon, settings.amapKey, pos.accuracy);
        lastGpsSyncAtRef.current = Date.now();
        const gpsCity: CityLocation = {
          id: 'gps-current',
          name: place.name,
          admin: place.admin,
          lat: +pos.lat.toFixed(4),
          lon: +pos.lon.toFixed(4),
          isCurrentGps: true,
        };
        const prevGps = cities.find((c) => c.isCurrentGps);
        const sameSpot =
          Boolean(prevGps) &&
          Math.abs((prevGps?.lat ?? 999) - gpsCity.lat) < 0.003 &&
          Math.abs((prevGps?.lon ?? 999) - gpsCity.lon) < 0.003 &&
          prevGps?.name === gpsCity.name;
        const recentlySynced = Date.now() - lastWeatherSyncAtRef.current < 30 * 1000;

        if (!sameSpot) {
          setCities((prev) => {
            const nonGps = prev.filter((c) => !c.isCurrentGps && c.id !== DEFAULT_SEED_ID);
            const onlyOldDemo =
              nonGps.length > 0 &&
              nonGps.some((c) => c.id === 'yuhang-wl' || c.id === 'hangzhou-xihu') &&
              nonGps.every((c) => LEGACY_DEMO_IDS.has(c.id));
            const rest = onlyOldDemo ? [] : nonGps;
            const next = [gpsCity, ...rest];
            try {
              localStorage.setItem(DEMO_CLEANED_KEY, '1');
            } catch {
              // ignore
            }
            void saveCitiesPersistent(next, switchToGps ? gpsCity.id : activeCityId);
            return next;
          });
          setBundlesById((prev) => {
            const existing = prev[gpsCity.id];
            if (!existing) return prev;
            return { ...prev, [gpsCity.id]: { ...existing, location: gpsCity } };
          });
        }
        if (switchToGps && activeCityId !== gpsCity.id) {
          setActiveCityId(gpsCity.id);
        }
        if (forceRefreshAfter && !(silent && sameSpot && recentlySynced)) {
          void fetchCityBundle(gpsCity, true, true);
        }
        if (!silent) {
          if (pos.accuracy > 900) {
            setGeoNotice(
              `定位精度 ${(pos.accuracy / 1000).toFixed(1)}km，已显示 ${place.name}（请在系统设置开启浏览器“精确位置”）`
            );
          } else if (pos.accuracy > 220) {
            setGeoNotice(`已定位至 ${place.name}（室内精度约 ${Math.round(pos.accuracy)}m）`);
          } else {
            setGeoNotice(`已精确定位至 ${place.name}（精度 ${Math.round(pos.accuracy)}m）`);
          }
        }
      } catch {
        if (!silent) {
          setGeoNotice('未获取到定位权限，可点左上 + 手动添加城市');
        }
      } finally {
        setLocating(false);
      }
    },
    [activeCityId, cities, fetchCityBundle, settings.amapKey]
  );

  // 打开页面即同步当前地理位置 + 刷新最新天气（静默不弹窗；若来自他人分享链接则保留分享城市）
  useEffect(() => {
    if (autoSyncedOnce.current) return;
    autoSyncedOnce.current = true;
    const hasSharedUrl = Boolean(parseSharedCitiesFromUrl());
    void fetchCityBundle(activeCity, true, true);
    if (!hasSharedUrl) {
      void locateCurrentPosition(true, { switchToGps: true, forceRefreshAfter: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshWeather = useCallback(
    async (force = false) => {
      await fetchCityBundle(activeCity, force, false);
    },
    [activeCity, fetchCityBundle]
  );

  // 前台恢复自动同步最新天气与所在地理位置（iPhone 桌面 PWA / 浏览器切回前台即刷新，45 秒节流防抖）
  useEffect(() => {
    const syncOnResume = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastWeatherSyncAtRef.current >= 45 * 1000) {
        void fetchCityBundle(activeCity, true, true);
      }
      const shouldRelocate =
        now - lastGpsSyncAtRef.current >= 90 * 1000 &&
        (activeCity.isCurrentGps || cities.some((c) => c.isCurrentGps));
      if (shouldRelocate) {
        void locateCurrentPosition(true, {
          switchToGps: Boolean(activeCity.isCurrentGps),
          forceRefreshAfter: true,
        });
      }
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) syncOnResume();
    };
    document.addEventListener('visibilitychange', syncOnResume);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', syncOnResume);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [activeCity, cities, fetchCityBundle, locateCurrentPosition]);

  // 1. 当前城市立即拉取；同时延迟 600ms 后台静默预热相邻 2 座城市完整数据，确保横滑瞬间零跳动！
  useEffect(() => {
    void fetchCityBundle(activeCity, false);

    if (cities.length <= 1) return;
    const idx = cities.findIndex((c) => c.id === activeCity.id);
    const neighborIds = [idx - 1, idx + 1]
      .filter((i) => i >= 0 && i < cities.length && i !== idx)
      .map((i) => cities[i]);

    const timer = window.setTimeout(() => {
      for (const nb of neighborIds) {
        if (!bundlesById[nb.id]?.isLive) {
          void fetchCityBundle(nb, false);
        }
      }
    }, 650);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCity.id, activeCity.lat, activeCity.lon, settings.qweatherKey, settings.qweatherHost]);

  // 2. 一次性单请求批量拉齐全部城市实时快照，保证任意远端城市滑入瞬间即有真实天象色彩与温度
  useEffect(() => {
    let alive = true;
    fetchCitiesSnapshots(cities)
      .then((map) => {
        if (alive && Object.keys(map).length) {
          setCitySnapshots((prev) => ({ ...prev, ...map }));
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [cities]);

  useEffect(() => {
    if (!geoNotice) return;
    const t = setTimeout(() => setGeoNotice(null), geoNotice.length > 22 ? 4800 : 3000);
    return () => clearTimeout(t);
  }, [geoNotice]);

  return {
    settings,
    updateSettings,
    cities,
    activeCity,
    selectCity,
    switchCityByDelta,
    addCity,
    removeCity,
    moveCity,
    pinCityTop,
    bundle,
    bundlesById,
    citySnapshots,
    loading,
    loadingById,
    locating,
    geoNotice,
    setGeoNotice,
    refreshWeather,
    locateCurrentPosition,
  };
}
