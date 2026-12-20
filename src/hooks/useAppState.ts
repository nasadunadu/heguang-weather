import { useCallback, useEffect, useRef, useState } from 'react';
import { resolveAtmosphere } from '../constants/atmosphere';
import { DEFAULT_CITIES, DEFAULT_SEED_ID } from '../constants/weather';
import {
  loadCitiesFromIdb,
  parseSharedCitiesFromUrl,
  saveCitiesPersistent,
  type CitySnapshot,
} from '../services/cityStorage';
import { buildFallbackBundle } from '../services/fallbackSnapshot';
import {
  canAutoLocateSilently,
  markIosStandaloneGeoSessionGranted,
  readLastGpsSyncAt,
  requestBrowserPosition,
  reverseGeocode,
  writeLastGpsSyncAt,
} from '../services/geoApi';
import {
  getCachedWeatherBundle,
  isBundleAlignedToToday,
  isBundleFresh,
  loadExtended40Days,
  loadWeatherBundle,
} from '../services/weatherApi';
import type { CityLocation, DataTheme, ResolvedTheme, ThemeMode, UserSettings, WeatherBundle } from '../types/weather';
import {
  CLIENT_IDLE_SLEEP_MS,
  CLIENT_NON_FORCE_LOCK_MS,
  CLIENT_RESUME_COOLDOWN_MS,
  CLIENT_RESUME_NEIGHBOR_DELAY_MS,
  resolveForegroundPollIntervalMs,
} from '../utils/refreshPolicy';
import {
  migrateSettingsThemeMode,
  normalizeThemeMode,
  resolveDataTheme,
  resolveEffectiveTheme,
} from '../utils/themeState';

const CITIES_KEY = 'hgtc_cities_v1';
const LEGACY_CITIES_KEY = 'wgfy_cities_v1';
const ACTIVE_CITY_KEY = 'hgtc_active_city_v1';
const LEGACY_ACTIVE_KEY = 'wgfy_active_city_v1';
const SETTINGS_KEY = 'hgtc_settings_v1';
const THEME_HINT_SEEN_KEY = 'hgtc_theme_hint_seen';
const DEMO_CLEANED_KEY = 'hgtc_demo_cleaned_v1';
const LEGACY_DEMO_IDS = new Set(['yuhang-wl', 'hangzhou-xihu', 'shanghai']);
const LEGACY_COAST_TEST_IDS = new Set(['coast-zhoushan', 'coast-qingdao', 'coast-xiamen']);

/**
 * 清理历史测试示范城（旧版 3 示范城 + 观景 Tab 快捷体验塞入的 coast-zhoushan/qingdao/xiamen）：
 * - 绝不误删用户通过搜索手动添加的城市（手动搜索 ID 为 poi-/cn-/om-，绝不会命中 coast-*）。
 */
function sanitizeLegacyDemoCities(list: CityLocation[]): { cities: CityLocation[]; changed: boolean } {
  if (!Array.isArray(list) || !list.length) return { cities: DEFAULT_CITIES, changed: true };

  let next = list;
  let changed = false;
  const withoutCoastTest = next.filter((c) => !LEGACY_COAST_TEST_IDS.has(c.id));
  if (withoutCoastTest.length !== next.length && withoutCoastTest.length > 0) {
    next = withoutCoastTest;
    changed = true;
  }

  if (localStorage.getItem(DEMO_CLEANED_KEY) === '1') return { cities: next, changed };

  const gps = next.filter((c) => c.isCurrentGps);
  const nonGps = next.filter((c) => !c.isCurrentGps);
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
  return { cities: next, changed };
}

function readSystemColorScheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function loadInitialSettings(): { settings: UserSettings; legacyWithoutThemeMode: boolean } {
  const envQwKey = import.meta.env.VITE_QWEATHER_API_KEY || '';
  const envQwHost = import.meta.env.VITE_QWEATHER_API_HOST || 'devapi.qweather.com';
  const envAmapKey = import.meta.env.VITE_AMAP_WEB_KEY || '';
  try {
    const raw = localStorage.getItem(SETTINGS_KEY) || localStorage.getItem('wgfy_settings_v1');
    if (raw) {
      const p = JSON.parse(raw) as Partial<UserSettings>;
      const migrated = migrateSettingsThemeMode(p);
      return {
        legacyWithoutThemeMode: p.themeMode === undefined,
        settings: {
          theme: migrated.theme,
          themeMode: migrated.themeMode,
          qweatherKey: p.qweatherKey ?? envQwKey,
          qweatherHost: p.qweatherHost || envQwHost,
          amapKey: p.amapKey ?? envAmapKey,
          showDesktopFrame: p.showDesktopFrame ?? true,
          showSunGlowBanner: p.showSunGlowBanner ?? false,
        },
      };
    }
  } catch {
    // ignore
  }
  return {
    legacyWithoutThemeMode: false,
    settings: {
      theme: 'xuanzhi',
      themeMode: 'system',
      qweatherKey: envQwKey,
      qweatherHost: envQwHost,
      amapKey: envAmapKey,
      showDesktopFrame: true,
      showSunGlowBanner: false,
    },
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

/** 预解码首屏水墨实景背景图，保证新城市上屏第一帧即完整出图、零底色闪屏 */
function preloadImageUrl(src: string, timeoutMs = 280): Promise<void> {
  if (typeof window === 'undefined' || !src) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    const img = new Image();
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(finish, finish);
      } else {
        finish();
      }
    };
    img.onerror = finish;
    img.src = src;
  });
}

/** 根据已拉取的轻快照生成该城专属的初始占位 Bundle（彻底避免切城时闪现上一城数据） */
export function buildCityPlaceholderBundle(city: CityLocation, snap?: CitySnapshot): WeatherBundle {
  const base = buildFallbackBundle(city);
  if (!snap) return base;
  const nextDaily16 = base.daily16.map((d, idx) => {
    if (idx === 0) return { ...d, tmax: snap.tmax, tmin: snap.tmin, code: snap.todayCode, wxKey: snap.todayWxKey };
    if (idx === 1) return { ...d, tmax: snap.tomTmax, tmin: snap.tomTmin, code: snap.tomCode, wxKey: snap.tomWxKey };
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
  const initialSettingsMetaRef = useRef(loadInitialSettings());
  const [settings, setSettingsState] = useState<UserSettings>(() => initialSettingsMetaRef.current.settings);
  const [systemScheme, setSystemScheme] = useState<ResolvedTheme>(() => readSystemColorScheme());
  const switchingTimerRef = useRef<number | null>(null);
  const legacyThemeHintCheckedRef = useRef(false);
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

  // 启动时一次性同步水合全部关注城市的本地骨架缓存（每城 <1ms），切到第 2/3 座城市也能瞬间渲染并走 Fast Lane 亚秒热刷！
  const [bundlesById, setBundlesById] = useState<Record<string, WeatherBundle>>(() => {
    const map: Record<string, WeatherBundle> = {};
    for (const c of cities) {
      const cached = getCachedWeatherBundle(c, settings);
      if (cached) map[c.id] = cached;
    }
    if (!map[activeCity.id]) {
      map[activeCity.id] = buildFallbackBundle(activeCity);
    }
    return map;
  });
  const [citySnapshots, setCitySnapshots] = useState<Record<string, CitySnapshot>>({});
  const [loadingById, setLoadingById] = useState<Record<string, boolean>>({});
  const [locating, setLocating] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const autoSyncedOnce = useRef(false);
  const lastWeatherSyncAtRef = useRef<number>(0);
  const lastWeatherSyncByIdRef = useRef<Record<string, number>>({});
  const lastWeatherSyncStartAtRef = useRef<number>(0);
  const lastGpsSyncAtRef = useRef<number>(readLastGpsSyncAt());
  const bundlesRef = useRef<Record<string, WeatherBundle>>(bundlesById);
  bundlesRef.current = bundlesById;
  const reqSeqByIdRef = useRef<Record<string, number>>({});
  const inflightMapRef = useRef<
    Map<string, { startedAt: number; force: boolean; manual: boolean; wantToast: boolean; primaryDone: boolean }>
  >(new Map());
  const extendedInflightRef = useRef<Set<string>>(new Set());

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
      const next: UserSettings = {
        ...prev,
        ...patch,
        theme: 'xuanzhi',
        themeMode: normalizeThemeMode(patch.themeMode !== undefined ? patch.themeMode : prev.themeMode),
      };
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const themeMode: ThemeMode = normalizeThemeMode(settings.themeMode);
  const resolvedTheme: ResolvedTheme = resolveEffectiveTheme(themeMode, systemScheme);
  const dataTheme: DataTheme = resolveDataTheme(resolvedTheme);

  const setThemeMode = useCallback(
    (nextMode: ThemeMode) => {
      const safeNext = normalizeThemeMode(nextMode);
      if (typeof document !== 'undefined') {
        const root = document.documentElement;
        if (switchingTimerRef.current !== null) {
          window.clearTimeout(switchingTimerRef.current);
        }
        root.setAttribute('data-theme-switching', 'true');
        switchingTimerRef.current = window.setTimeout(() => {
          root.removeAttribute('data-theme-switching');
          switchingTimerRef.current = null;
        }, 260);
      }
      updateSettings({ themeMode: safeNext });
    },
    [updateSettings]
  );

  // 实时监听系统深浅色切换，并在 iOS 后台切外观唤醒时（visibilitychange / pageshow / focus）主动补读
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const syncScheme = () => {
      setSystemScheme(mq.matches ? 'dark' : 'light');
    };
    syncScheme();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', syncScheme);
    } else if (typeof mq.addListener === 'function') {
      mq.addListener(syncScheme);
    }
    const onVis = () => {
      if (document.visibilityState === 'visible') syncScheme();
    };
    window.addEventListener('pageshow', syncScheme);
    window.addEventListener('focus', syncScheme);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', syncScheme);
      } else if (typeof mq.removeListener === 'function') {
        mq.removeListener(syncScheme);
      }
      window.removeEventListener('pageshow', syncScheme);
      window.removeEventListener('focus', syncScheme);
      document.removeEventListener('visibilitychange', onVis);
      if (switchingTimerRef.current !== null) {
        window.clearTimeout(switchingTimerRef.current);
        switchingTimerRef.current = null;
      }
    };
  }, []);

  // 老用户（本地旧缓存无 themeMode）持久化落盘默认 'system'，且首次因跟随系统入夜时温和提示一次
  useEffect(() => {
    if (!initialSettingsMetaRef.current.legacyWithoutThemeMode) return;
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<UserSettings>;
        if (parsed.themeMode === undefined) {
          localStorage.setItem(
            SETTINGS_KEY,
            JSON.stringify({ ...parsed, theme: 'xuanzhi', themeMode: 'system' })
          );
        }
      }
    } catch {
      // ignore
    }
    if (legacyThemeHintCheckedRef.current) return;
    if (themeMode !== 'system' || resolvedTheme !== 'dark') return;
    legacyThemeHintCheckedRef.current = true;
    try {
      if (localStorage.getItem(THEME_HINT_SEEN_KEY) === '1') return;
      localStorage.setItem(THEME_HINT_SEEN_KEY, '1');
    } catch {
      // ignore
    }
    setGeoNotice('已随系统换上深色 · 可在 设置 · 界面皮肤 中更改');
  }, [resolvedTheme, themeMode]);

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
    async (city: CityLocation) => {
      const existing = cities.find(
        (c) => Math.abs(c.lat - city.lat) < 0.03 && Math.abs(c.lon - city.lon) < 0.03 && !c.isCurrentGps
      );
      if (existing) {
        selectCity(existing.id);
        return;
      }

      const nextIndex = cities.length;
      // 优先命中本地缓存；若为全新城市，先静默极速拉取国内实况（~70–250ms，设 1.2s 上限兜底）并预解码水墨背景图再切屏，彻底消灭假晴天闪屏
      let readyBundle: WeatherBundle | null = bundlesRef.current[city.id]?.isLive
        ? bundlesRef.current[city.id]
        : getCachedWeatherBundle(city, settings);

      if (readyBundle?.isLive) {
        setBundlesById((prev) => ({ ...prev, [city.id]: readyBundle! }));
        bundlesRef.current[city.id] = readyBundle;
      } else {
        const fetchTask = loadWeatherBundle(city, settings, false, undefined, {
          existingBundle: null,
        })
          .then((data) => {
            if (data?.isLive) {
              setBundlesById((prev) => ({ ...prev, [city.id]: data }));
              bundlesRef.current[city.id] = data;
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
                  wxKey: data.current.wxKey,
                  isDay: data.current.isDay,
                  windSpeed: Math.round(data.current.windSpeed),
                  windDir: Math.round(data.current.windDir),
                  humidity: Math.round(data.current.humidity),
                  todayCode: d0?.code ?? data.current.code,
                  todayWxKey: d0?.wxKey,
                  tomCode: d1?.code ?? data.current.code,
                  tomWxKey: d1?.wxKey,
                  tomTmax: Math.round(d1?.tmax ?? data.current.temp),
                  tomTmin: Math.round(d1?.tmin ?? data.current.temp),
                  updatedAt: data.updatedAt || Date.now(),
                },
              }));
              return data;
            }
            return null;
          })
          .catch(() => null);

        readyBundle = await Promise.race([
          fetchTask,
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1200)),
        ]);
      }

      if (readyBundle) {
        const atm = resolveAtmosphere(
          readyBundle.current.code,
          readyBundle.current.isDay,
          readyBundle.current.windSpeed,
          nextIndex
        );
        await preloadImageUrl(atm.sceneSrc, 260);
      }

      const next = [...cities, city];
      persistCities(next, city.id);
      setGeoNotice(`已添加 ${city.name}`);
    },
    [cities, persistCities, selectCity, settings]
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

  /** 加载指定城市的完整气象 Bundle 并存入按城市 ID 隔离的缓存表（极速首屏解耦 + 并发合并防撞车） */
  const fetchCityBundle = useCallback(
    async (city: CityLocation, force = false, silent = false, manual = false) => {
      const existingReady = bundlesRef.current[city.id];
      if (
        !force &&
        existingReady?.isLive &&
        Date.now() - existingReady.updatedAt < CLIENT_NON_FORCE_LOCK_MS &&
        isBundleAlignedToToday(existingReady)
      ) {
        return;
      }

      const key = `${city.id}:${city.lat.toFixed(3)},${city.lon.toFixed(3)}`;
      const existingFlight = inflightMapRef.current.get(key);
      if (existingFlight) {
        // 正在进行用户手刷时，绝不被非手动静默轮询或后台自动请求打断或覆盖
        if (existingFlight.manual && !manual) {
          return;
        }
        // 用户主动点刷新（manual=true）绝不被正在跑的非手动自动请求吞掉，确保带 fresh=1 穿透服务端缓存
        const upgradeToManual = manual && !existingFlight.manual;
        if (
          !upgradeToManual &&
          (!force || (!existingFlight.primaryDone && Date.now() - existingFlight.startedAt < 2500))
        ) {
          if (force && !silent) existingFlight.wantToast = true;
          return;
        }
      }

      const seq = (reqSeqByIdRef.current[city.id] || 0) + 1;
      reqSeqByIdRef.current[city.id] = seq;
      const flight = {
        startedAt: Date.now(),
        force,
        manual,
        wantToast: Boolean(force && !silent),
        primaryDone: false,
      };
      inflightMapRef.current.set(key, flight);
      lastWeatherSyncStartAtRef.current = flight.startedAt;
      setLoadingById((prev) => ({ ...prev, [city.id]: true }));

      const commitSnapshot = (data: WeatherBundle) => {
        if (!data.isLive) return;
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
            wxKey: data.current.wxKey,
            isDay: data.current.isDay,
            windSpeed: Math.round(data.current.windSpeed),
            windDir: Math.round(data.current.windDir),
            humidity: Math.round(data.current.humidity),
            todayCode: d0?.code ?? data.current.code,
            todayWxKey: d0?.wxKey,
            tomCode: d1?.code ?? data.current.code,
            tomWxKey: d1?.wxKey,
            tomTmax: Math.round(d1?.tmax ?? data.current.temp),
            tomTmin: Math.round(d1?.tmin ?? data.current.temp),
            updatedAt: data.updatedAt || Date.now(),
          },
        }));
      };

      const finishPrimaryUi = () => {
        if (flight.primaryDone) return;
        flight.primaryDone = true;
        if (reqSeqByIdRef.current[city.id] !== seq) return;
        setLoadingById((prev) => (prev[city.id] ? { ...prev, [city.id]: false } : prev));
        if (flight.wantToast) {
          flight.wantToast = false;
          setGeoNotice(`已同步 ${city.name} 实时气象`);
        }
      };

      try {
        const data = await loadWeatherBundle(city, settings, force, undefined, {
          manualRefresh: manual,
          existingBundle: bundlesRef.current[city.id] ?? null,
          onPrimaryReady: (primary) => {
            if (reqSeqByIdRef.current[city.id] !== seq) return;
            const syncedTs = Date.now();
            setBundlesById((prev) => ({ ...prev, [city.id]: primary }));
            commitSnapshot(primary);
            lastWeatherSyncAtRef.current = syncedTs;
            lastWeatherSyncByIdRef.current[city.id] = syncedTs;
            finishPrimaryUi();
          },
        });
        if (reqSeqByIdRef.current[city.id] !== seq) return;
        const syncedTs = Date.now();
        setBundlesById((prev) => ({ ...prev, [city.id]: data }));
        commitSnapshot(data);
        lastWeatherSyncAtRef.current = syncedTs;
        lastWeatherSyncByIdRef.current[city.id] = syncedTs;
        finishPrimaryUi();
      } finally {
        if (inflightMapRef.current.get(key) === flight) {
          inflightMapRef.current.delete(key);
        }
        if (reqSeqByIdRef.current[city.id] === seq) {
          setLoadingById((prev) => (prev[city.id] ? { ...prev, [city.id]: false } : prev));
        }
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
      if (silent) {
        const hasSavedLocation = cities.some((c) => c.isCurrentGps || c.id !== DEFAULT_SEED_ID);
        const allowSilent = await canAutoLocateSilently(hasSavedLocation);
        if (!allowSilent) return;
      }
      setLocating(true);
      if (!silent) setGeoNotice(null);
      try {
        const pos = await requestBrowserPosition();
        const place = await reverseGeocode(pos.lat, pos.lon, settings.amapKey, pos.accuracy);
        const syncedAt = Date.now();
        lastGpsSyncAtRef.current = syncedAt;
        writeLastGpsSyncAt(syncedAt);
        markIosStandaloneGeoSessionGranted();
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
        const lastSyncActivity = Math.max(lastWeatherSyncAtRef.current, lastWeatherSyncStartAtRef.current);
        const recentlySynced = Date.now() - lastSyncActivity < 30 * 1000;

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

  // 打开页面即刷新最新天气；静默定位受权限与持久化冷却守卫保护，避免 iOS Web App 每次打开反复弹窗
  useEffect(() => {
    if (autoSyncedOnce.current) return;
    autoSyncedOnce.current = true;
    const hasSharedUrl = Boolean(parseSharedCitiesFromUrl());
    void fetchCityBundle(activeCity, true, true);
    if (!hasSharedUrl) {
      const hasSavedLocation = cities.some((c) => c.isCurrentGps || c.id !== DEFAULT_SEED_ID);
      const lastGps = Math.max(lastGpsSyncAtRef.current, readLastGpsSyncAt());
      const coldGpsCooldownMs = 5 * 60 * 1000;
      if (!hasSavedLocation || Date.now() - lastGps >= coldGpsCooldownMs) {
        void locateCurrentPosition(true, { switchToGps: true, forceRefreshAfter: true });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 后置按需加载 16–40 天延伸趋势（首屏加载完空闲 1.8s 后、点开「40天」Tab 或手动强刷时触发） */
  const ensureExtended40Days = useCallback(
    async (city: CityLocation, force = false) => {
      const current = bundlesRef.current[city.id];
      if (!current?.isLive) return;
      const key = `${city.id}:${city.lat.toFixed(2)},${city.lon.toFixed(2)}:${force ? 'force' : 'auto'}`;
      if (extendedInflightRef.current.has(key)) return;
      extendedInflightRef.current.add(key);
      try {
        const enriched = await loadExtended40Days(city, current, settings, force);
        if (enriched) {
          setBundlesById((prev) => {
            const latest = prev[city.id];
            if (!latest) return prev;
            return {
              ...prev,
              [city.id]: {
                ...latest,
                daily40: enriched.daily40,
                stats40: enriched.stats40,
                sourceHealth: [
                  ...latest.sourceHealth.filter((s) => s.id !== 'seasonal'),
                  ...enriched.sourceHealth.filter((s) => s.id === 'seasonal'),
                ],
              },
            };
          });
        }
      } finally {
        extendedInflightRef.current.delete(key);
      }
    },
    [settings]
  );

  const refreshWeather = useCallback(
    async (force = true) => {
      await fetchCityBundle(activeCity, force, false, force);
      if (force) {
        void ensureExtended40Days(activeCity, true);
      }
    },
    [activeCity, ensureExtended40Days, fetchCityBundle]
  );

  const lastInteractionRef = useRef<number>(Date.now());
  const pollSleepingRef = useRef<boolean>(false);
  const scheduleForegroundPollRef = useRef<(() => void) | null>(null);
  const lastResumeDispatchByIdRef = useRef<Record<string, number>>({});

  /** 打开城市抽屉或后台唤醒时，静默刷新所有超过 3 分钟未同步的关注城市，彻底消灭抽屉列表展示旧温度 */
  const refreshSavedCitiesIfStale = useCallback(() => {
    for (const c of cities.slice(0, 8)) {
      if (!isBundleFresh(bundlesRef.current[c.id])) {
        void fetchCityBundle(c, true, true);
      }
    }
  }, [cities, fetchCityBundle]);

  // 轻量交互活跃度追踪：仅在 passive 交互事件中节流更新时间戳，连续 2 小时无交互休眠后再次交互自动恢复前台轮询
  useEffect(() => {
    const onUserActivity = () => {
      const now = Date.now();
      if (!pollSleepingRef.current && now - lastInteractionRef.current < 10_000) return;
      lastInteractionRef.current = now;
      if (pollSleepingRef.current) {
        pollSleepingRef.current = false;
        scheduleForegroundPollRef.current?.();
      }
    };
    const opts: AddEventListenerOptions = { passive: true };
    window.addEventListener('pointerdown', onUserActivity, opts);
    window.addEventListener('keydown', onUserActivity, opts);
    window.addEventListener('touchstart', onUserActivity, opts);
    window.addEventListener('wheel', onUserActivity, opts);
    return () => {
      window.removeEventListener('pointerdown', onUserActivity);
      window.removeEventListener('keydown', onUserActivity);
      window.removeEventListener('touchstart', onUserActivity);
      window.removeEventListener('wheel', onUserActivity);
    };
  }, []);

  // 前台恢复自动同步最新天气（按当前城市独立计算 30s 冷却 + window.focus 补齐 + 1.5s 静默预热过期邻城，2.5s 单飞合并防双发）
  useEffect(() => {
    let resumeNbTimer: number | null = null;
    const syncOnResume = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      lastInteractionRef.current = now;
      if (pollSleepingRef.current) {
        pollSleepingRef.current = false;
        scheduleForegroundPollRef.current?.();
      }
      const activeBundle = bundlesRef.current[activeCity.id];
      const dayRolledOver = Boolean(activeBundle && !isBundleAlignedToToday(activeBundle));
      const cityLastSync = lastWeatherSyncByIdRef.current[activeCity.id] || 0;
      const lastResumeDispatch = lastResumeDispatchByIdRef.current[activeCity.id] || 0;
      // visibilitychange 与 window.focus 可能在毫秒级连续触发，共用 2.5s 单飞防双发窗口
      if (now - lastResumeDispatch >= 2500 && (dayRolledOver || now - cityLastSync >= CLIENT_RESUME_COOLDOWN_MS)) {
        lastResumeDispatchByIdRef.current[activeCity.id] = now;
        void fetchCityBundle(activeCity, true, true);
      }

      if (cities.length > 1) {
        if (resumeNbTimer !== null) window.clearTimeout(resumeNbTimer);
        const idx = cities.findIndex((c) => c.id === activeCity.id);
        const neighborCities = [idx - 1, idx + 1]
          .filter((i) => i >= 0 && i < cities.length && i !== idx)
          .map((i) => cities[i]);
        if (neighborCities.length > 0) {
          resumeNbTimer = window.setTimeout(() => {
            resumeNbTimer = null;
            if (document.visibilityState !== 'visible') return;
            for (const nb of neighborCities) {
              if (!isBundleFresh(bundlesRef.current[nb.id])) {
                void fetchCityBundle(nb, true, true);
              }
            }
          }, CLIENT_RESUME_NEIGHBOR_DELAY_MS);
        }
      }

      const lastGps = Math.max(lastGpsSyncAtRef.current, readLastGpsSyncAt());
      const shouldRelocate =
        now - lastGps >= 90 * 1000 &&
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
    window.addEventListener('focus', syncOnResume);
    return () => {
      if (resumeNbTimer !== null) window.clearTimeout(resumeNbTimer);
      document.removeEventListener('visibilitychange', syncOnResume);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('focus', syncOnResume);
    };
  }, [activeCity, cities, fetchCityBundle, locateCurrentPosition]);

  // 前台可见态自适应静默轮询（雨雪/回波/预警态 3m、晴好常态 10m、hidden 立即停表、连续 2h 无交互自动休眠，不带 fresh=1）
  useEffect(() => {
    let pollTimer: number | null = null;
    let disposed = false;

    const clearPollTimer = () => {
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    const scheduleNext = () => {
      clearPollTimer();
      if (disposed) return;
      const nowMs = Date.now();
      const visible = document.visibilityState === 'visible';
      const currentBundle = bundlesRef.current[activeCity.id];
      const intervalMs = resolveForegroundPollIntervalMs({
        visible,
        nowMs,
        lastInteractionMs: lastInteractionRef.current,
        bundle: currentBundle,
      });
      if (intervalMs === null) {
        if (visible && currentBundle && nowMs - lastInteractionRef.current >= CLIENT_IDLE_SLEEP_MS) {
          pollSleepingRef.current = true;
        }
        return;
      }
      pollSleepingRef.current = false;
      const lastSync = Math.max(
        lastWeatherSyncByIdRef.current[activeCity.id] || 0,
        currentBundle?.updatedAt || 0
      );
      const elapsed = Math.max(0, nowMs - lastSync);
      const waitMs = elapsed >= intervalMs ? 1000 : Math.max(1000, intervalMs - elapsed);

      pollTimer = window.setTimeout(async () => {
        pollTimer = null;
        if (disposed) return;
        const fireNow = Date.now();
        const latestBundle = bundlesRef.current[activeCity.id];
        const targetInterval = resolveForegroundPollIntervalMs({
          visible: document.visibilityState === 'visible',
          nowMs: fireNow,
          lastInteractionMs: lastInteractionRef.current,
          bundle: latestBundle,
        });
        if (targetInterval === null) {
          if (
            document.visibilityState === 'visible' &&
            latestBundle &&
            fireNow - lastInteractionRef.current >= CLIENT_IDLE_SLEEP_MS
          ) {
            pollSleepingRef.current = true;
          }
          return;
        }
        const latestSync = Math.max(
          lastWeatherSyncByIdRef.current[activeCity.id] || 0,
          latestBundle?.updatedAt || 0
        );
        if (fireNow - latestSync >= targetInterval - 1000) {
          await fetchCityBundle(activeCity, true, true);
        }
        if (!disposed) {
          scheduleNext();
        }
      }, waitMs);
    };

    const onVisibility = () => {
      if (document.visibilityState !== 'visible') {
        clearPollTimer();
      } else {
        lastInteractionRef.current = Date.now();
        pollSleepingRef.current = false;
        scheduleNext();
      }
    };

    scheduleForegroundPollRef.current = scheduleNext;
    scheduleNext();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      clearPollTimer();
      document.removeEventListener('visibilitychange', onVisibility);
      if (scheduleForegroundPollRef.current === scheduleNext) {
        scheduleForegroundPollRef.current = null;
      }
    };
  }, [
    activeCity,
    bundle?.updatedAt,
    bundle?.current?.code,
    bundle?.current?.precip,
    bundle?.alerts?.length,
    bundle?.minutelyRain,
    fetchCityBundle,
  ]);

  // 1. 当前城市立即走国内极速通道；首屏就绪空闲 1.8s 后再后台静默补齐 16–40 天；3.5s 后静默预热相邻城
  useEffect(() => {
    void fetchCityBundle(activeCity, false);

    const extTimer = window.setTimeout(() => {
      void ensureExtended40Days(activeCity);
    }, 1800);

    let nbTimer: number | null = null;
    if (cities.length > 1) {
      const idx = cities.findIndex((c) => c.id === activeCity.id);
      const neighborIds = [idx - 1, idx + 1]
        .filter((i) => i >= 0 && i < cities.length && i !== idx)
        .map((i) => cities[i]);

      nbTimer = window.setTimeout(() => {
        for (const nb of neighborIds) {
          if (!isBundleFresh(bundlesRef.current[nb.id])) {
            void fetchCityBundle(nb, true, true);
          }
        }
      }, 2800);
    }

    return () => {
      window.clearTimeout(extTimer);
      if (nbTimer !== null) window.clearTimeout(nbTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCity.id, activeCity.lat, activeCity.lon, settings.qweatherKey, settings.qweatherHost]);

  useEffect(() => {
    if (!geoNotice) return;
    const t = setTimeout(() => setGeoNotice(null), geoNotice.length > 22 ? 4800 : 3000);
    return () => clearTimeout(t);
  }, [geoNotice]);

  return {
    settings,
    updateSettings,
    themeMode,
    systemScheme,
    resolvedTheme,
    dataTheme,
    setThemeMode,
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
    refreshSavedCitiesIfStale,
    locateCurrentPosition,
    ensureExtended40Days,
  };
}
