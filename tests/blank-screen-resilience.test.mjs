import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.env.HEGUANG_TEST_DIST;
if (!DIST) {
  throw new Error('HEGUANG_TEST_DIST missing — please run via `npm test`');
}

const formatMod = await import(pathToFileURL(path.join(DIST, 'utils', 'format.js')).href);
const cacheMod = await import(pathToFileURL(path.join(DIST, 'services', 'cache.js')).href);
const weatherApiMod = await import(pathToFileURL(path.join(DIST, 'services', 'weatherApi.js')).href);
const fusionMod = await import(pathToFileURL(path.join(DIST, 'services', 'fusionEngine.js')).href);

const { getTodayYmdInTz, shiftYmd } = formatMod;
const { getStaleCache, setCache, coordBucket } = cacheMod;
const { realignBundleDatesToToday, getCachedWeatherBundle } = weatherApiMod;
const { analyzeDaily40 } = fusionMod;

const DAY_MS = 24 * 60 * 60 * 1000;

function createMockLocalStorage() {
  const store = new Map();
  return {
    get length() {
      return store.size;
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(String(key));
    },
    clear() {
      store.clear();
    },
    _dump() {
      return Object.fromEntries(store.entries());
    },
  };
}

function makeDailyForecast(date, offset = 0) {
  return {
    date,
    tmax: 14 + (offset % 5),
    tmin: 4 + (offset % 4),
    appMax: 13 + (offset % 5),
    appMin: 3 + (offset % 4),
    code: 1,
    nightCode: 0,
    precip: 0,
    prob: 10,
    windMax: 12,
    windDir: 90,
    uvMax: 4,
    sunrise: '06:30',
    sunset: '17:30',
    aqiEstimate: 45,
    spreadMax: 1.2,
    fusedFromCount: 3,
  };
}

function makeDaily40Point(date, dayIndex, tier = 'deterministic') {
  const tmax = 15 + (dayIndex % 6);
  const tmin = 5 + (dayIndex % 4);
  return {
    date,
    dayIndex,
    tier,
    tmax,
    tmin,
    tmean: +((tmax + tmin) / 2).toFixed(1),
    p10: tmin - 1.5,
    p90: tmax + 1.5,
    precip: 0,
    prob: 15,
    code: 2,
  };
}

function buildCompleteBundle(startYmd, daily16Count = 15, daily40Count = 40, updatedAt = Date.now()) {
  const daily16 = Array.from({ length: daily16Count }, (_, i) =>
    makeDailyForecast(shiftYmd(startYmd, i), i)
  );
  const daily40 = Array.from({ length: daily40Count }, (_, i) =>
    makeDaily40Point(shiftYmd(startYmd, i), i + 1, i < 16 ? 'deterministic' : 'seasonal')
  );
  return {
    location: { id: 'city-test', name: '测试城', lat: 30.27, lon: 120.15 },
    timezone: 'Asia/Shanghai',
    elevation: 10,
    updatedAt,
    isLive: true,
    fromCache: false,
    current: {
      temp: 12,
      apparent: 11,
      humidity: 58,
      windSpeed: 10,
      windGust: 15,
      windDir: 90,
      pressure: 1018,
      cloudCover: 20,
      precip: 0,
      code: 1,
      isDay: true,
    },
    aqi: {
      cnAqi: 42,
      usAqi: 42,
      level: '优',
      colorKey: 'jade',
      desc: '空气清润',
      pm25: 14,
      pm10: 24,
      ozone: 48,
      no2: 12,
      source: 'qweather',
    },
    hourly48: [],
    yesterday: makeDailyForecast(shiftYmd(startYmd, -1), 0),
    daily16,
    daily40,
    stats40: analyzeDaily40(daily40),
    models: {},
    calibration: [],
    consensus: { avgSpread7d: 1, level: '高', summary: '一致' },
    minutelyRain: null,
    alerts: [],
    sourceHealth: [
      { id: 'qweather', name: '和风', org: '和风', status: 'ok', ms: 80, note: 'ok' },
      { id: 'seasonal', name: 'EC46', org: 'ECMWF', status: 'ok', ms: 0, note: 'ok' },
    ],
  };
}

test('B1: buildDay40XTickIndices 对任意长度与双屏模式均严格不越界且去重升序', async () => {
  const safetyPath = path.join(DIST, 'utils', 'day40ChartSafety.js');
  assert.equal(fs.existsSync(safetyPath), true, 'src/utils/day40ChartSafety.ts 必须存在并纳入单测编译入口');
  const safetyMod = await import(pathToFileURL(safetyPath).href);
  assert.equal(typeof safetyMod.buildDay40XTickIndices, 'function');

  const lengths = [0, 1, 5, 10, 28, 29, 30, 33, 34, 40];
  for (const fullscreen of [false, true]) {
    for (const len of lengths) {
      const ticks = safetyMod.buildDay40XTickIndices(len, fullscreen);
      assert.equal(Array.isArray(ticks), true);
      if (len === 0) {
        assert.deepEqual(ticks, []);
        continue;
      }
      assert.ok(ticks.length >= 1, `len=${len} fullscreen=${fullscreen} 应至少包含 1 个刻度`);
      assert.equal(ticks[0], 0);
      assert.equal(ticks[ticks.length - 1], len - 1);
      const unique = new Set(ticks);
      assert.equal(unique.size, ticks.length, `len=${len} 刻度索引必须去重: ${JSON.stringify(ticks)}`);
      for (let i = 0; i < ticks.length; i += 1) {
        const ti = ticks[i];
        assert.equal(Number.isInteger(ti) && ti >= 0 && ti < len, true, `索引 ${ti} 越界 (len=${len})`);
        if (i > 0) {
          assert.ok(ticks[i] > ticks[i - 1], `索引必须严格升序: ${JSON.stringify(ticks)}`);
        }
      }
    }
  }

  // 40 天常态/横屏保持原有核心锚点
  assert.deepEqual(safetyMod.buildDay40XTickIndices(40, false), [0, 9, 19, 29, 39]);
  assert.deepEqual(safetyMod.buildDay40XTickIndices(40, true), [0, 5, 10, 15, 21, 27, 33, 39]);

  const chartSrc = fs.readFileSync(path.join(ROOT, 'src/components/day40/Day40Chart.tsx'), 'utf8');
  assert.match(chartSrc, /buildDay40XTickIndices/, 'Day40Chart.tsx 必须消费 buildDay40XTickIndices');
});

test('B2: realignBundleDatesToToday 对跨 11 天旧缓存自动补齐至 40 天并重算合法 stats40', () => {
  const now = new Date();
  const todayYmd = getTodayYmdInTz('Asia/Shanghai', now);
  const elevenDaysAgoYmd = shiftYmd(todayYmd, -11);

  const stale11d = buildCompleteBundle(elevenDaysAgoYmd, 15, 40, now.getTime() - 11 * DAY_MS);
  const aligned = realignBundleDatesToToday(stale11d, now);

  assert.ok(aligned, '仍有未来 4 天 daily16 时应成功对齐而非报错');
  assert.equal(aligned.daily16[0].date, todayYmd);
  assert.equal(aligned.daily40.length, 40, '跨 11 天裁剪后必须自动补齐回完整 40 天，杜绝 29 天越界');
  assert.equal(aligned.daily40[0].date, todayYmd);
  assert.equal(aligned.daily40[0].dayIndex, 1);
  assert.equal(aligned.daily40[39].dayIndex, 40);
  for (let i = 1; i < aligned.daily40.length; i += 1) {
    assert.ok(aligned.daily40[i].date > aligned.daily40[i - 1].date, '补齐后的 40 天日期必须严格升序');
  }
  assert.ok(aligned.stats40?.maxDay && Number.isFinite(aligned.stats40.maxDay.tmax), 'stats40.maxDay 必须合法');
  assert.ok(aligned.stats40?.minDay && Number.isFinite(aligned.stats40.minDay.tmin), 'stats40.minDay 必须合法');

  // 全部过期的 20 天前缓存（无任何 >= today 的日预报）应返回 null 触发降级/重拉
  const expired20d = buildCompleteBundle(shiftYmd(todayYmd, -20), 15, 40, now.getTime() - 20 * DAY_MS);
  assert.equal(realignBundleDatesToToday(expired20d, now), null, '全过期骨架应返回 null');
});

test('B3: buildChinaDirectBundle 复用仅剩 12 天 seasonalTail 的旧骨架时仍保证输出完整 40 天', () => {
  assert.equal(
    typeof weatherApiMod.buildChinaDirectBundle,
    'function',
    'weatherApi.ts 需导出 buildChinaDirectBundle 以便回归验证'
  );
  const now = new Date();
  const todayYmd = getTodayYmdInTz('Asia/Shanghai', now);
  const location = { id: 'city-tail', name: '尾城', lat: 31.23, lon: 121.47 };

  // 旧骨架总长 40 天，从 13 天前起算 -> 今天往后 15 天之后仅剩 12 天 seasonalTail
  const skeletonStart = shiftYmd(todayYmd, -13);
  const baseSkeleton = buildCompleteBundle(skeletonStart, 15, 40, now.getTime() - 2 * DAY_MS);

  const qwOverlay = {
    obs: {
      temp: 16,
      apparent: 15,
      humidity: 55,
      windSpeed: 9,
      windGust: 14,
      windDir: 120,
      pressure: 1016,
      cloud: 20,
      precip: 0,
      wmoCode: 1,
      text: '晴',
      obsTime: '',
      resolutionKm: 1,
    },
    obsTemp: 16,
    hourly24: [],
    daily15: Array.from({ length: 15 }, (_, i) => ({
      date: shiftYmd(todayYmd, i),
      tmax: 18 + (i % 3),
      tmin: 8 + (i % 2),
      code: 1,
      nightCode: 0,
      precip: 0,
      prob: 10,
      windMax: 11,
      windDir: 90,
      uvMax: 5,
      humidity: 55,
      sunrise: '06:30',
      sunset: '17:30',
    })),
    minutely: null,
    alerts: [],
    aqi: null,
    resolutionKm: 1,
    radarMode: 'eco',
    ms: 60,
    cached: false,
  };

  const result = weatherApiMod.buildChinaDirectBundle(location, qwOverlay, baseSkeleton, '31.23_121.47');
  assert.ok(result, 'buildChinaDirectBundle 应返回有效 WeatherBundle');
  assert.equal(result.daily40.length, 40, '复用仅剩 12 天尾巴时绝不能产出 27 天短数组，必须补齐至 40 天');
  assert.ok(result.stats40?.maxDay && result.stats40?.minDay);
});

test('B4: getStaleCache 7 天止损、getCachedWeatherBundle 坏结构自愈清键且不将原始 om_ec46 写入 localStorage', () => {
  const prevStorage = globalThis.localStorage;
  const mockLs = createMockLocalStorage();
  globalThis.localStorage = mockLs;

  try {
    const now = new Date();
    const todayYmd = getTodayYmdInTz('Asia/Shanghai', now);
    const city = { id: 'city-cache', name: '缓存城', lat: 30.12, lon: 120.34 };
    const settings = {
      theme: 'xuanzhi',
      themeMode: 'system',
      qweatherKey: '',
      qweatherHost: 'devapi.qweather.com',
      amapKey: '',
      showDesktopFrame: true,
      showSunGlowBanner: false,
    };
    const bucket = coordBucket(city.lat, city.lon);
    const bundleKey = `bundle_${bucket}_om`;
    const lsBundleKey = `wgfy_cache_v1_${bundleKey}`;

    // 1. 超过 7 天（9 天前）的陈旧缓存：getStaleCache 必须淘汰并删除键
    const expiredRec = {
      ts: now.getTime() - 9 * DAY_MS,
      ttlMs: 3 * 60 * 1000,
      data: buildCompleteBundle(shiftYmd(todayYmd, -9), 15, 40, now.getTime() - 9 * DAY_MS),
    };
    mockLs.setItem(lsBundleKey, JSON.stringify(expiredRec));
    const staleHit = getStaleCache(bundleKey);
    assert.equal(staleHit, null, '超过 7 天的过期缓存 getStaleCache 必须返回 null');
    assert.equal(mockLs.getItem(lsBundleKey), null, '超过 7 天的过期缓存应自动从 localStorage 删除');

    // 2. 损坏缓存（缺 stats40 且 daily40: null）：getCachedWeatherBundle 绝不抛错，自动清理坏键并返回 null
    const brokenBundle = buildCompleteBundle(todayYmd, 15, 40, now.getTime() - 60_000);
    delete brokenBundle.stats40;
    brokenBundle.daily40 = null;
    mockLs.setItem(lsBundleKey, JSON.stringify({ ts: now.getTime() - 60_000, ttlMs: 180_000, data: brokenBundle }));
    const recovered = getCachedWeatherBundle(city, settings);
    assert.equal(recovered, null, '损坏结构缓存应返回 null 回退安全路径');
    assert.equal(mockLs.getItem(lsBundleKey), null, '损坏结构缓存键应被自动移除防止反复崩溃');

    // 3. 大体积 om_ec46_* 仅走内存缓存不落 localStorage
    setCache(`om_ec46_${bucket}`, { daily: { time: [todayYmd] } }, 3 * 3600_000, { persist: false });
    assert.equal(
      mockLs.getItem(`wgfy_cache_v1_om_ec46_${bucket}`),
      null,
      'persist: false 的大体积缓存不应写入 localStorage'
    );
    const weatherApiSrc = fs.readFileSync(path.join(ROOT, 'src/services/weatherApi.ts'), 'utf8');
    assert.match(
      weatherApiSrc,
      /setCache\(`om_ec46_\$\{bucket\}`[^)]*persist:\s*false[^)]*\)/,
      'weatherApi.ts 写入 om_ec46 备源时必须显式声明 persist: false（仅内存缓存）'
    );
    assert.match(
      weatherApiSrc,
      /cachedFetch<[\s\S]{0,40}>\(\s*`om_ec46_\$\{bucket\}`[\s\S]{0,180},\s*false\s*\)/,
      'weatherApi.ts 拉取 om_ec46 主源时必须传 persist=false（仅内存缓存）'
    );
  } finally {
    globalThis.localStorage = prevStorage;
  }
});

test('B5: main.tsx 挂载 AppErrorBoundary、清缓存自愈保留用户城市/主题、proxy 放行 app_crash 且 CityPager 懒挂载', async () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.tsx'), 'utf8');
  assert.match(mainSrc, /AppErrorBoundary/, 'src/main.tsx 必须引入并挂载 AppErrorBoundary');

  const ebPath = path.join(ROOT, 'src/components/common/AppErrorBoundary.tsx');
  assert.equal(fs.existsSync(ebPath), true, 'src/components/common/AppErrorBoundary.tsx 必须存在');
  const ebSrc = fs.readFileSync(ebPath, 'utf8');
  assert.equal(/\bbg-white\b/.test(ebSrc), false, 'AppErrorBoundary 严禁使用裸 bg-white，必须使用语义令牌');
  assert.match(ebSrc, /清理天气缓存并恢复/, 'AppErrorBoundary 必须提供主按钮「清理天气缓存并恢复」');

  const safetyPath = path.join(DIST, 'utils', 'day40ChartSafety.js');
  assert.equal(fs.existsSync(safetyPath), true);
  const safetyMod = await import(pathToFileURL(safetyPath).href);
  assert.equal(typeof safetyMod.clearWeatherCachesOnly, 'function', '需导出纯函数 clearWeatherCachesOnly');

  const mockLs = createMockLocalStorage();
  mockLs.setItem('wgfy_cache_v1_bundle_30.27_120.15_om', '{"stale":1}');
  mockLs.setItem('wgfy_cache_v1_om_ec46_30.27_120.15', '{"big":1}');
  mockLs.setItem('hgtc_hist_v1_30.27_120.15', '{"hist":1}');
  mockLs.setItem('hgtc_cities_v1', '[{"id":"city-1","name":"杭州"}]');
  mockLs.setItem('hgtc_active_city_v1', 'city-1');
  mockLs.setItem('hgtc_settings_v1', '{"themeMode":"dark"}');
  mockLs.setItem('hgtc_blessing_records_v1', '{}');
  mockLs.setItem('hgtc_did_v1', 'abc123456789');

  const removed = safetyMod.clearWeatherCachesOnly(mockLs);
  assert.equal(removed, 3, '应仅清理 3 条天气缓存键');
  assert.equal(mockLs.getItem('wgfy_cache_v1_bundle_30.27_120.15_om'), null);
  assert.equal(mockLs.getItem('wgfy_cache_v1_om_ec46_30.27_120.15'), null);
  assert.equal(mockLs.getItem('hgtc_hist_v1_30.27_120.15'), null);
  assert.equal(mockLs.getItem('hgtc_cities_v1'), '[{"id":"city-1","name":"杭州"}]', '严禁删除用户城市列表');
  assert.equal(mockLs.getItem('hgtc_active_city_v1'), 'city-1', '严禁删除当前选中城');
  assert.equal(mockLs.getItem('hgtc_settings_v1'), '{"themeMode":"dark"}', '严禁删除用户主题与设置');
  assert.equal(mockLs.getItem('hgtc_blessing_records_v1'), '{}', '严禁删除祈福记录');
  assert.equal(mockLs.getItem('hgtc_did_v1'), 'abc123456789', '严禁删除设备 ID');

  const proxySrc = fs.readFileSync(path.join(ROOT, 'server/regeo-proxy.mjs'), 'utf8');
  assert.match(proxySrc, /'app_crash'/, 'server/regeo-proxy.mjs TELEMETRY_EVENTS 需放行 app_crash');

  const pagerSrc = fs.readFileSync(path.join(ROOT, 'src/components/home/CityPager.tsx'), 'utf8');
  assert.ok(
    pagerSrc.includes('const shouldMountFull = isActive || isNearby;') &&
      /\{shouldMountFull\s*\?\s*\(\s*<HomeView/.test(pagerSrc),
    'CityPager.tsx 必须仅对当前城与左右相邻城完整挂载 HomeView'
  );
});
