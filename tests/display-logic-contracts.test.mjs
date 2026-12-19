import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadCompiledService } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP_BASE = path.join(os.tmpdir(), 'heguang-display-contracts-suite');
const PROXY_FILE_URL = pathToFileURL(path.join(ROOT, 'server', 'regeo-proxy.mjs')).href;

const BJ_OFFSET_MS = 8 * 3600_000;
const MIN_MS = 60_000;
const HOUR_MS = 3600_000;
const DAY_MS = 24 * HOUR_MS;

const pad2 = (n) => String(n).padStart(2, '0');
const hm = (h, m = 0) => `${pad2(h)}:${pad2(m)}`;
const bjDayFloorUtcMs = (tsMs = Date.now()) =>
  Math.floor((tsMs + BJ_OFFSET_MS) / DAY_MS) * DAY_MS - BJ_OFFSET_MS;
const bjYmd = (utcMs) => new Date(utcMs + BJ_OFFSET_MS).toISOString().slice(0, 10);
const bjHourSlot = (utcMs) => new Date(utcMs + BJ_OFFSET_MS).toISOString().slice(0, 16);
const bjHourKey = (utcMs) => new Date(utcMs + BJ_OFFSET_MS).toISOString().slice(0, 13);
const bjFxTime = (utcMs) => `${bjHourSlot(utcMs)}+${hm(8, 0)}`;

const BASE_DAY_UTC = bjDayFloorUtcMs();
const NOW_UTC = BASE_DAY_UTC + 10 * HOUR_MS;

const weatherConstants = await loadCompiledService('constants/weather.js');
const atmosphereConstants = await loadCompiledService('constants/atmosphere.js');
const weatherEvents = await loadCompiledService('services/weatherEvents.js');
const fusionEngine = await loadCompiledService('services/fusionEngine.js');
const weatherApi = await loadCompiledService('services/weatherApi.js');
const qweatherApi = await loadCompiledService('services/qweatherApi.js');
const presentationLogic = await loadCompiledService('utils/presentationLogic.js');

function makeHourlyPoint(idxOffsetHours, overrides = {}) {
  const ts = NOW_UTC + idxOffsetHours * HOUR_MS;
  const iso = bjHourSlot(ts);
  return {
    time: iso,
    hourLabel: idxOffsetHours === 0 ? '现在' : iso.slice(11, 16),
    dateLabel: iso.slice(5, 10),
    temp: 2,
    apparent: 0,
    humidity: 82,
    wind: 8,
    windDir: 45,
    prob: 15,
    precip: 0,
    code: 2,
    isDay: true,
    aqi: 35,
    ...overrides,
  };
}

function makeDailyForecast(dayOffset, overrides = {}) {
  return {
    date: bjYmd(BASE_DAY_UTC + dayOffset * DAY_MS),
    tmax: 4,
    tmin: -1,
    appMax: 3,
    appMin: -2,
    code: 2,
    nightCode: 2,
    precip: 0,
    prob: 15,
    windMax: 10,
    windDir: 45,
    uvMax: 3,
    sunrise: hm(6, 50),
    sunset: hm(17, 20),
    aqiEstimate: 40,
    spreadMax: 1,
    fusedFromCount: 3,
    ...overrides,
  };
}

function makeMinuteSeries(values, startUtc = NOW_UTC, summary = '未来两小时无降水') {
  return {
    summary,
    source: 'qweather',
    points: values.map((precip, idx) => ({
      fxTime: bjFxTime(startUtc + idx * 5 * MIN_MS),
      precip,
    })),
  };
}

function httpGetJson(port, pathname) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: pathname,
        method: 'GET',
        headers: { 'X-Requested-With': 'HeguangWeather' },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            json: raw ? JSON.parse(raw) : null,
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function createProxyHarness({ caseTag, seededCaches = {}, fetchHandler }) {
  const caseDir = path.join(TMP_BASE, caseTag);
  const statsDir = path.join(caseDir, 'stats');
  fs.mkdirSync(statsDir, { recursive: true });

  const now = Date.now();
  const todayKey = bjYmd(now);
  const feishuPath = path.join(caseDir, 'feishu-alert.json');
  const caiyunPath = path.join(caseDir, 'caiyun-secret.json');
  const cachePath = path.join(statsDir, 'qw-cache.json');

  fs.writeFileSync(
    path.join(statsDir, 'qw-quota.json'),
    JSON.stringify({ day: todayKey, calls: 0, caiyunCalls: 0, alerts: {} }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(statsDir, 'api-uv-state.json'),
    JSON.stringify({ version: 1, day: todayKey, reqs: 0, ipHashes: [], devHashes: [], platDevs: {} }),
    'utf8'
  );
  fs.writeFileSync(feishuPath, '{}', 'utf8');
  fs.writeFileSync(caiyunPath, '{}', 'utf8');
  fs.writeFileSync(
    cachePath,
    JSON.stringify({
      version: 2,
      gridDegs: {
        obs: 0.01,
        minutely: 0.01,
        hourly: 0.01,
        daily: 0.15,
        alert: 0.05,
        aqi: 0.2,
        caiyun: 0.01,
      },
      savedAt: now,
      caches: {
        obs: [],
        minutely: [],
        hourly: [],
        daily: [],
        alert: [],
        aqi: [],
        caiyun: [],
        ...seededCaches,
      },
    }),
    'utf8'
  );

  process.env.STATS_DIR = statsDir;
  process.env.FEISHU_ALERT_FILE = feishuPath;
  process.env.CAIYUN_SECRET_FILE = caiyunPath;
  process.env.QWEATHER_KEY = 'mock-qw-key';
  process.env.QWEATHER_HOST = 'mock.qweather.local';
  process.env.AMAP_KEY = '';
  process.env.TENCENT_MAP_KEY = '';
  process.env.CAIYUN_APP_KEY = '';
  process.env.CAIYUN_APP_SECRET = '';
  process.env.FEISHU_WEBHOOK_URL = '';
  process.env.FEISHU_WEBHOOK_SECRET = '';
  process.env.HEALTH_TOKEN = '';
  process.env.ENFORCE_SAME_ORIGIN = 'false';
  process.env.TRUST_PROXY = 'true';

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const u = new URL(raw);
    if (u.hostname === 'mock.qweather.local' || u.hostname === 'api.caiyunapp.com') {
      return fetchHandler(u, init);
    }
    throw new Error(`Unexpected outbound fetch: ${u.hostname}`);
  };

  const proxy = await import(`${PROXY_FILE_URL}?contract=${encodeURIComponent(caseTag)}_${now}`);
  proxy.loadQwCacheSnapshotSync(cachePath);
  const server = proxy.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  const close = async () => {
    globalThis.fetch = origFetch;
    await new Promise((resolve) => server.close(resolve));
  };

  return { proxy, port, cachePath, close };
}

test('契约靶标 1: 零上二摄氏度小雪在相态函数、实况裁决、首格镜像、雷达回写与近三日对齐中全程保持雪相态且不抹零降水', () => {
  assert.equal(typeof weatherConstants.getPrecipPhase, 'function', '需导出唯一相态真相源 getPrecipPhase');
  assert.equal(typeof weatherConstants.isPrecipWmoCode, 'function', '需导出全相态降水码判定 isPrecipWmoCode');

  // 2°C + code=71 必须 100% 保持为 snow，绝不被气温覆写成雨或雨夹雪
  assert.equal(weatherConstants.getPrecipPhase(71, undefined, 2), 'snow');
  assert.equal(weatherConstants.getPrecipPhase(71, 'sleet', -3), 'sleet');
  assert.equal(weatherConstants.getPrecipPhase(2, undefined, -1), 'snow');
  assert.equal(weatherConstants.getPrecipPhase(2, undefined, 1.5), 'sleet');
  assert.equal(weatherConstants.getPrecipPhase(2, undefined, 6), 'rain');
  assert.equal(weatherConstants.isPrecipWmoCode(71), true);

  const activeSnowRadar = makeMinuteSeries([0.15, 0.18, 0.22, 0.16, 0.12, 0, 0, 0], NOW_UTC, '附近正在下雪');
  const surfaceCode = weatherApi.resolveSurfaceWeatherCode(71, 0.4, 84, 90, activeSnowRadar, NOW_UTC);
  assert.equal(surfaceCode, 71, '实况小雪不得被雷达覆写为雨码');

  const nowPoint = weatherApi.buildNowHourlyPoint(
    {
      temp: 2,
      apparent: -1,
      humidity: 84,
      windSpeed: 10,
      windDir: 30,
      precip: 0.4,
      code: 71,
      isDay: true,
    },
    32,
    bjHourKey(NOW_UTC)
  );
  assert.equal(nowPoint.code, 71);
  assert.ok(nowPoint.prob >= 80, '实况降雪首格概率严禁被清零');
  assert.equal(nowPoint.precip, 0.4, '实况降雪首格降水量严禁被清零');

  const hourlyInput = [
    nowPoint,
    makeHourlyPoint(1, { temp: 2, code: 71, prob: 60, precip: 0.3 }),
    ...Array.from({ length: 16 }, (_, idx) =>
      makeHourlyPoint(idx + 2, { temp: 1.8, code: idx < 4 ? 71 : 3, prob: idx < 4 ? 65 : 20, precip: idx < 4 ? 0.5 : 0 })
    ),
  ];
  const afterRadar = fusionEngine.reconcileMinutelyToHourly(hourlyInput, activeSnowRadar, 0.4, NOW_UTC, 84);
  assert.ok(
    afterRadar[0].code >= 71 && afterRadar[0].code <= 86,
    `雷达回写首格必须在雪相态内调节，实际=${afterRadar[0].code}`
  );
  assert.ok(
    afterRadar[1].code >= 71 && afterRadar[1].code <= 86,
    `雷达回写未来格必须在雪相态内调节，实际=${afterRadar[1].code}`
  );

  const dailyInput = [
    makeDailyForecast(0, { tmax: 3, tmin: -1, code: 71, nightCode: 71, precip: 2.2, prob: 70 }),
    makeDailyForecast(1, { tmax: 3, tmin: -2, code: 2, nightCode: 2, precip: 0.1, prob: 20 }),
  ];
  const day1SnowHours = Array.from({ length: 18 }, (_, idx) => {
    const ts = BASE_DAY_UTC + DAY_MS + idx * HOUR_MS;
    const iso = bjHourSlot(ts);
    return {
      time: iso,
      hourLabel: iso.slice(11, 16),
      dateLabel: iso.slice(5, 10),
      temp: 1.8,
      apparent: -1,
      humidity: 85,
      wind: 9,
      windDir: 20,
      prob: idx < 5 ? 75 : 20,
      precip: idx < 5 ? 0.6 : 0,
      code: idx < 5 ? 71 : 3,
      isDay: true,
      aqi: 30,
    };
  });
  const synced = fusionEngine.reconcileDailyWithHourly(dailyInput, [...afterRadar, ...day1SnowHours]);
  assert.ok(
    synced.daily16[0].code >= 71 && synced.daily16[0].code <= 86,
    `雪日经逐时对齐后不得改写为雨或阴，实际=${synced.daily16[0].code}`
  );
  assert.ok(
    synced.daily16[1].code >= 71 && synced.daily16[1].code <= 86,
    `次日多格小雪在 2°C 下回写日预报必须升格为雪码而非雨码，实际=${synced.daily16[1].code}`
  );
});

test('契约靶标 2: 服务端天象码百分百落在老表集合内并通过 wxKey 扩展雨夹雪霾沙尘冰雹，且无损兼容旧版缓存快照', async () => {
  const legacyCodeSet = new Set(Object.keys(weatherConstants.WMO_CODES).map(Number));
  const now = Date.now();
  const legacySeededObs = {
    temp: 1.2,
    apparent: -1.5,
    humidity: 86,
    windSpeed: 11,
    windGust: null,
    windDir: 40,
    pressure: 1020,
    cloud: 92,
    precip: 0.3,
    wmoCode: 71,
    text: '雨夹雪',
    obsTime: '',
    resolutionKm: 1,
  };
  const legacySeededHourly = [
    {
      time: bjHourSlot(now + HOUR_MS),
      temp: 1.0,
      humidity: 85,
      wind: 10,
      windDir: 45,
      precip: 0.2,
      prob: 60,
      wmoCode: 45,
      text: '中度霾',
    },
  ];
  const legacySeededDaily = Array.from({ length: 15 }, (_, idx) => ({
    date: bjYmd(now + idx * DAY_MS),
    tmax: 5,
    tmin: -1,
    code: idx === 0 ? 71 : 2,
    nightCode: idx === 0 ? 71 : 2,
    precip: idx === 0 ? 1.2 : 0,
    prob: idx === 0 ? 60 : 12,
    windMax: 10,
    windDir: 60,
    uvMax: 3,
    humidity: 70,
    sunrise: hm(6, 50),
    sunset: hm(17, 20),
  }));

  const harness = await createProxyHarness({
    caseTag: 'contract1-legacy-compat',
    seededCaches: {
      obs: [['30.27,120.16', { ts: now - 30_000, val: legacySeededObs }]],
      minutely: [['30.27,120.16', { ts: now - 30_000, val: makeMinuteSeries(new Array(24).fill(0), now) }]],
      hourly: [['30.27,120.16', { ts: now - 30_000, val: legacySeededHourly }]],
      daily: [['30.30,120.15', { ts: now - 30_000, val: legacySeededDaily }]],
      alert: [['30.25,120.15', { ts: now - 30_000, val: [] }]],
      aqi: [['30.20,120.20', { ts: now - 30_000, val: { cnAqi: 135, category: '轻度污染', source: 'qweather' } }]],
    },
    fetchHandler: async () => new Response('{}', { status: 500 }),
  });

  try {
    const { proxy, port, cachePath } = harness;

    // 和风已有老码修正与兼容码映射断言
    const qwCases = [
      { icon: 404, expectedWmo: 71, expectedWxKey: 'sleet', text: '雨夹雪' },
      { icon: 502, expectedWmo: 45, expectedWxKey: 'haze', text: '霾' },
      { icon: 504, expectedWmo: 45, expectedWxKey: 'dust', text: '浮尘' },
      { icon: 507, expectedWmo: 45, expectedWxKey: 'sandstorm', text: '沙尘暴' },
      { icon: 304, expectedWmo: 96, expectedWxKey: 'hail', text: '雷阵雨伴有冰雹' },
      { icon: 407, expectedWmo: 85, expectedWxKey: undefined, text: '阵雪' },
      { icon: 457, expectedWmo: 85, expectedWxKey: undefined, text: '阵雪' },
      { icon: 309, expectedWmo: 51, expectedWxKey: undefined, text: '毛毛雨' },
    ];

    for (const c of qwCases) {
      const wmo = proxy.qweatherIconToWmo(c.icon);
      assert.equal(wmo, c.expectedWmo, `和风 icon=${c.icon} 应映射为老表兼容码 ${c.expectedWmo}`);
      assert.equal(legacyCodeSet.has(wmo), true, `和风 icon=${c.icon} 输出码 ${wmo} 必须存在于老 WMO_CODES`);
      const v1Obs = proxy.parseQwV1Current({
        temperature: { value: 2.5 },
        condition: { code: String(c.icon), text: c.text },
      });
      assert.equal(v1Obs.wmoCode, c.expectedWmo);
      assert.equal(v1Obs.wxKey, c.expectedWxKey, `和风 icon=${c.icon} 实况 wxKey 不匹配`);
    }

    // 彩云 skycon 老码兼容与 wxKey 扩展断言
    const cyStorm = proxy.caiyunSkyconToWmo('STORM_RAIN');
    assert.equal(cyStorm.wmo, 82);
    assert.equal(legacyCodeSet.has(cyStorm.wmo), true);

    const cyHaze = proxy.caiyunSkyconToWmo('HEAVY_HAZE');
    assert.equal(cyHaze.wmo, 45);
    assert.equal(cyHaze.wxKey, 'haze');

    const cyDust = proxy.caiyunSkyconToWmo('DUST');
    assert.equal(cyDust.wmo, 45);
    assert.equal(cyDust.wxKey, 'dust');

    const cySand = proxy.caiyunSkyconToWmo('SAND');
    assert.equal(cySand.wmo, 45);
    assert.equal(cySand.wxKey, 'sandstorm');

    const cyWind = proxy.caiyunSkyconToWmo('WIND');
    assert.equal(cyWind.wmo, 2);

    // 旧版无 wxKey 的 qw-cache.json 快照可读、零报错、不升版本号，且能从历史 text/icon 动态恢复 wxKey
    const resp = await httpGetJson(port, '/api/qweather?lat=30.2741&lon=120.1551');
    assert.equal(resp.status, 200);
    assert.equal(resp.json.available, true);
    assert.equal(resp.json.obs.wmoCode, 71);
    assert.equal(resp.json.obs.wxKey, 'sleet', '无 wxKey 历史快照命中缓存输出时应从文本或图标动态恢复 sleet');
    assert.equal(resp.json.hourly24[0].wxKey, 'haze', '无 wxKey 历史逐时快照应动态恢复 haze');

    proxy.saveQwCacheSnapshotSync(cachePath);
    const savedSnap = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    assert.equal(savedSnap.version, 2, '严禁升级 qw-cache.json 快照版本号');

    // 前端 getWeatherInfo 与 resolveAtmosphere 扩展识别断言
    assert.equal(typeof weatherConstants.getWeatherInfo, 'function', '前端需导出 getWeatherInfo(code, wxKey?)');
    assert.equal(weatherConstants.getWeatherInfo(71, 'sleet').text, '雨夹雪');
    assert.equal(weatherConstants.getWeatherInfo(45, 'haze').text, '霾');
    assert.ok(weatherConstants.getWeatherInfo(45, 'dust').text.includes('沙') || weatherConstants.getWeatherInfo(45, 'dust').text.includes('尘'));
    assert.equal(weatherConstants.getWeatherInfo(45, 'sandstorm').text, '沙尘暴');
    assert.ok(weatherConstants.getWeatherInfo(96, 'hail').text.includes('雹'));
    assert.equal(weatherConstants.getWeatherInfo(71).text, '小雪', '缺省 wxKey 时完美兼容老逻辑');

    const sleetTheme = atmosphereConstants.resolveAtmosphere(71, true, 'sleet');
    const hazeTheme = atmosphereConstants.resolveAtmosphere(45, true, 'haze');
    const sandTheme = atmosphereConstants.resolveAtmosphere(45, true, 'sandstorm');
    assert.notEqual(sleetTheme.label, '雨幕', '雨夹雪顶栏氛围词严禁错显为雨幕');
    assert.notEqual(hazeTheme.label, '轻雾', '雾霾顶栏氛围词应与纯轻雾区分');
    assert.notEqual(sandTheme.label, '轻雾', '沙尘暴顶栏氛围词应与纯轻雾区分');
  } finally {
    await harness.close();
  }
});

test('契约靶标 3: 新鲜零回波雷达遇实况残余雨量判为 residual 态，严禁伪造五分钟渐停与冲突临期蓝框', () => {
  const zeroRadar = makeMinuteSeries(new Array(24).fill(0), NOW_UTC, '未来两小时无降水');
  const band = weatherEvents.evaluateMinutelyRainBand(zeroRadar, 0.2, NOW_UTC, 80);

  assert.equal(band.isResidualPrecip, true, '新鲜零回波雷达 + 实况微弱雨量必须判为 residual 余雨态');
  assert.equal(band.isHighConfidenceBand, false, 'residual 态不得冒充高置信雷达雨带');
  assert.equal(band.stopIdx, -1, '零回波下绝对禁止从次格伪造渐停索引');
  assert.equal(band.stopClock, '', '零回波下绝对禁止伪造渐停钟点');
  assert.equal(typeof band.summary, 'string', '需输出同源裁决摘要 band.summary');
  assert.ok(
    band.summary.includes('余') || band.summary.includes('微弱'),
    `residual 摘要需统一交代实况余雨与雷达无明显回波，实际=${band.summary}`
  );

  const nowSlot = weatherApi.buildNowHourlyPoint(
    {
      temp: 5,
      apparent: 3,
      humidity: 80,
      windSpeed: 6,
      windDir: 90,
      precip: 0.2,
      code: 80,
      isDay: true,
    },
    40,
    bjHourKey(NOW_UTC),
    band.isResidualPrecip
  );
  const hourlyList = [
    nowSlot,
    ...Array.from({ length: 12 }, (_, idx) => makeHourlyPoint(idx + 1, { temp: 5, code: 3, prob: 20, precip: 0 })),
  ];
  const notice = weatherEvents.detectImpendingRain(hourlyList, zeroRadar, 80, 0.2, NOW_UTC);
  assert.equal(notice, null, '新鲜零回波 residual 态不得弹出当前正在下小雨与渐停蓝框互搏');
});

test('契约靶标 4: 雷达缺失或全部过期时实况降水保护保持有效且不触发晴天跳过锁', async () => {
  const missingBand = weatherEvents.evaluateMinutelyRainBand(null, 0.2, NOW_UTC, 80);
  assert.equal(missingBand.isSurfaceRainingNow, true);
  assert.equal(missingBand.isHighConfidenceBand, true);

  const expiredRadar = makeMinuteSeries(new Array(24).fill(0), NOW_UTC - 3 * HOUR_MS, '过期雷达');
  const expiredBand = weatherEvents.evaluateMinutelyRainBand(expiredRadar, 0.2, NOW_UTC, 80);
  assert.equal(expiredBand.isResidualPrecip, false, '过期雷达不得误判为新鲜零回波 residual');
  assert.equal(expiredBand.isSurfaceRainingNow, true);
  assert.equal(expiredBand.isHighConfidenceBand, true);

  const proxy = await import(PROXY_FILE_URL);
  const skip = proxy.shouldSkipSunnyMinutely(
    { precip: 0.2, wmoCode: 0, cloud: 10, humidity: 50 },
    [
      { precip: 0, prob: 0, wmoCode: 0 },
      { precip: 0, prob: 0, wmoCode: 0 },
    ],
    { points: [{ precip: 0 }] },
    false,
    'throttle'
  );
  assert.equal(skip, false, '实况 precip >= 0.1 必须破除晴天雷达跳过锁 (Inv-2)');
});

test('契约靶标 5: 严寒零下次季节远期水量反推与多模型日夜融合保持雪码绝不出雨码', () => {
  const det16 = Array.from({ length: 16 }, (_, idx) =>
    makeDailyForecast(idx, {
      tmax: -10,
      tmin: -20,
      code: idx === 2 ? 73 : 2,
      nightCode: idx === 2 ? 73 : 2,
      precip: idx === 2 ? 6 : 0,
      prob: idx === 2 ? 75 : 10,
    })
  );
  const seasonalDates = Array.from({ length: 26 }, (_, idx) => bjYmd(BASE_DAY_UTC + (14 + idx) * DAY_MS));
  const seasonalJson = {
    daily: {
      time: seasonalDates,
      temperature_2m_max_member01: seasonalDates.map(() => -11),
      temperature_2m_max_member02: seasonalDates.map(() => -10),
      temperature_2m_max_member03: seasonalDates.map(() => -9),
      temperature_2m_min_member01: seasonalDates.map(() => -21),
      temperature_2m_min_member02: seasonalDates.map(() => -20),
      temperature_2m_min_member03: seasonalDates.map(() => -19),
      precipitation_sum_member01: seasonalDates.map(() => 3.5),
      precipitation_sum_member02: seasonalDates.map(() => 4.2),
      precipitation_sum_member03: seasonalDates.map(() => 5.0),
    },
  };
  const daily40 = fusionEngine.buildDaily40WithAnchoring(seasonalJson, det16);
  const seasonalDay = daily40.find((d) => d.tier === 'seasonal');
  assert.ok(seasonalDay, '应生成次季节延伸段');
  assert.ok(
    seasonalDay.code >= 71 && seasonalDay.code <= 86,
    `零下十五摄氏度远期有降水必须输出雪码而非雨码，实际=${seasonalDay.code}`
  );

  // 多模型日融合：暴雪日 precip >= 15 与夜间码必须保持雪码 71..75，严禁改写为大雨 65 / 63
  const snowBase = [
    makeDailyForecast(0, { tmax: -4, tmin: -12, code: 73, nightCode: 73, precip: 16, prob: 85 }),
  ];
  const modelKeys = ['ecmwf', 'aifs', 'icon', 'jma', 'cma', 'gfs'];
  const models = Object.fromEntries(
    modelKeys.map((k) => [
      k,
      {
        key: k,
        modelId: k,
        label: k,
        shortLabel: k,
        color: '#000',
        dates: [snowBase[0].date],
        tmax: [-4],
        tmin: [-12],
        precip: [18],
        available: true,
      },
    ])
  );
  const cal = modelKeys.map((k) => ({
    key: k,
    label: k,
    shortLabel: k,
    color: '#000',
    priorWeight: 1 / 6,
    dynamicWeight: 1 / 6,
    bias: 0,
    mae: 0.5,
    rmse: 0.8,
    samples: 48,
    calibrated: true,
    outlierDays: 0,
  }));
  const fused = fusionEngine.fuseDailyForecasts(snowBase, models, cal);
  assert.equal(fused.fusedDaily16[0].code, 75, '大暴雪量级融合后应升格为大雪 75 而非大雨 65');
  assert.ok(
    fused.fusedDaily16[0].nightCode >= 71 && fused.fusedDaily16[0].nightCode <= 86,
    `雪日夜间码必须保持雪码，实际=${fused.fusedDaily16[0].nightCode}`
  );
});

test('契约靶标 6: 降雪雨夹雪冻雨冰雹逐时判定、相态副标签、临期播报与连续降雪提醒严禁硬编码喊雨', () => {
  const snowPt = makeHourlyPoint(1, { code: 71, temp: -1, prob: 20, precip: 0 });
  const sleetPt = makeHourlyPoint(2, { code: 71, wxKey: 'sleet', temp: 1, prob: 60, precip: 0.5 });
  const freezePt = makeHourlyPoint(3, { code: 66, temp: -1, prob: 70, precip: 0.8 });
  const hailPt = makeHourlyPoint(4, { code: 96, wxKey: 'hail', temp: 12, prob: 80, precip: 3.0 });

  assert.equal(weatherEvents.isHourlyRainPoint(snowPt), true, '小雪槽位必须被识别为降水槽位');
  assert.equal(weatherEvents.isHourlyRainPoint(sleetPt), true);
  assert.equal(weatherEvents.isHourlyRainPoint(freezePt), true);
  assert.equal(weatherEvents.isHourlyRainPoint(hailPt), true);

  assert.equal(typeof weatherEvents.getHourlyPrecipTag, 'function', '需导出统一逐时相态副标签函数 getHourlyPrecipTag');
  assert.equal(weatherEvents.getHourlyPrecipTag(snowPt).label, '有雪');
  assert.equal(weatherEvents.getHourlyPrecipTag(snowPt).firstBadge, '首雪');
  assert.equal(weatherEvents.getHourlyPrecipTag(sleetPt).label, '雨夹雪');
  assert.equal(weatherEvents.getHourlyPrecipTag(freezePt).label, '冻雨');
  assert.equal(weatherEvents.getHourlyPrecipTag(hailPt).label, '冰雹');

  // 临期降雪播报：雷达连续回波 + 实况/逐时小雪 -> 必须报雪而非小雨
  const snowRadar = makeMinuteSeries([0, 0.14, 0.18, 0.15, 0.1, 0, 0], NOW_UTC, '即将下雪');
  const snowHourly = [
    makeHourlyPoint(0, { code: 3, temp: -1, prob: 30, precip: 0 }),
    makeHourlyPoint(1, { code: 71, temp: -1, prob: 85, precip: 1.2 }),
    makeHourlyPoint(2, { code: 73, temp: -2, prob: 85, precip: 2.0 }),
  ];
  const snowNotice = weatherEvents.detectImpendingRain(snowHourly, snowRadar, 78, 0, NOW_UTC);
  assert.ok(snowNotice, '应产出临期降雪通知');
  assert.ok(snowNotice.headline.includes('雪'), `降雪短临播报不得喊雨，实际=${snowNotice.headline}`);
  assert.equal(snowNotice.headline.includes('小雨'), false);

  // 连续 3 天中大雪提醒：必须报连雪而非连雨
  const snowStreakDays = [
    makeDailyForecast(0, { tmax: 0, tmin: -6, code: 2, precip: 0, prob: 10 }),
    makeDailyForecast(1, { tmax: -2, tmin: -8, code: 73, nightCode: 73, precip: 6.0, prob: 85 }),
    makeDailyForecast(2, { tmax: -3, tmin: -9, code: 75, nightCode: 75, precip: 8.5, prob: 90 }),
    makeDailyForecast(3, { tmax: -2, tmin: -8, code: 73, nightCode: 73, precip: 5.5, prob: 80 }),
    makeDailyForecast(4, { tmax: 1, tmin: -5, code: 2, precip: 0, prob: 10 }),
  ];
  const changes = weatherEvents.detectUpcomingWeatherChanges(snowStreakDays, []);
  const streakAlert = changes.find((c) => c.kind === 'rain-streak');
  assert.ok(streakAlert, '连续三天有效降雪应触发连续降水过程提醒');
  assert.ok(streakAlert.alertTag.includes('雪'), `连续降雪标签不得写连雨，实际=${streakAlert.alertTag}`);
  assert.equal(streakAlert.headline.includes('连雨'), false, `连续降雪标题不得写连雨，实际=${streakAlert.headline}`);
});

test('契约靶标 7: 备源通道实况温度超当日高低界自动托底封顶且雪夜不落雨码，和风彩云雪日保底概率不低于四成五', async () => {
  // 1. Open-Meteo 兜底通道（海外坐标跳过和风，拦截 fetch 返回实况 9.5°C 超当日 tmax=6.0°C 且次日降雪）
  const origFetch = globalThis.fetch;
  const dates = Array.from({ length: 16 }, (_, idx) => bjYmd(BASE_DAY_UTC + (idx - 1) * DAY_MS));
  const hours = Array.from({ length: 48 }, (_, idx) => bjHourSlot(NOW_UTC + idx * HOUR_MS));
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        timezone: 'UTC',
        elevation: 50,
        current: {
          time: bjHourSlot(NOW_UTC),
          temperature_2m: 9.5,
          apparent_temperature: 8.2,
          relative_humidity_2m: 65,
          is_day: 1,
          precipitation: 0,
          weather_code: 1,
          cloud_cover: 20,
          pressure_msl: 1016,
          wind_speed_10m: 8,
          wind_direction_10m: 180,
          wind_gusts_10m: 11,
        },
        hourly: {
          time: hours,
          temperature_2m: hours.map((_, hi) => (hi >= 20 && hi <= 30 ? -4 : 4)),
          apparent_temperature: hours.map((_, hi) => (hi >= 20 && hi <= 30 ? -7 : 2)),
          relative_humidity_2m: hours.map(() => 65),
          precipitation_probability: hours.map((_, hi) => (hi >= 20 && hi <= 26 ? 80 : 15)),
          precipitation: hours.map((_, hi) => (hi >= 20 && hi <= 26 ? 0.7 : 0)),
          weather_code: hours.map((_, hi) => (hi >= 20 && hi <= 26 ? 73 : 2)),
          wind_speed_10m: hours.map(() => 8),
          wind_direction_10m: hours.map(() => 180),
          is_day: hours.map(() => 1),
        },
        daily: {
          time: dates,
          weather_code: dates.map((_, idx) => (idx === 2 ? 73 : 1)),
          temperature_2m_max: dates.map((_, idx) => (idx === 2 ? -2 : 6.0)),
          temperature_2m_min: dates.map((_, idx) => (idx === 2 ? -9 : 1.0)),
          apparent_temperature_max: dates.map((_, idx) => (idx === 2 ? -5 : 5.0)),
          apparent_temperature_min: dates.map((_, idx) => (idx === 2 ? -12 : 0.0)),
          sunrise: dates.map((d) => `${d}T${hm(6, 45)}`),
          sunset: dates.map((d) => `${d}T${hm(17, 15)}`),
          uv_index_max: dates.map(() => 3),
          precipitation_sum: dates.map((_, idx) => (idx === 2 ? 4.5 : 0)),
          precipitation_probability_max: dates.map((_, idx) => (idx === 2 ? 80 : 10)),
          wind_speed_10m_max: dates.map(() => 10),
          wind_direction_10m_dominant: dates.map(() => 90),
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  try {
    const bundle = await weatherApi.loadWeatherBundle(
      { id: 'overseas- contract-7', name: 'Reykjavik', lat: 64.1466, lon: -21.9426 },
      {
        theme: 'xuanzhi',
        qweatherKey: '',
        qweatherHost: '',
        amapKey: '',
        showDesktopFrame: false,
        showSunGlowBanner: true,
      },
      true
    );
    assert.ok(
      bundle.daily16[0].tmax >= 9.5,
      `备源通道实况温度高于预报最高温时必须自动封顶，实际 tmax=${bundle.daily16[0].tmax}`
    );
    assert.ok(
      bundle.daily16[1].nightCode >= 71 && bundle.daily16[1].nightCode <= 86,
      `备源通道雪日夜间码严禁硬编码为 61 小雨，实际 nightCode=${bundle.daily16[1].nightCode}`
    );
  } finally {
    globalThis.fetch = origFetch;
  }

  // 2. 和风与彩云雪日 (71..77) 无降水读数时保底概率 >= 45% (P2-05)
  const harness = await createProxyHarness({
    caseTag: 'contract7-snow-prob',
    fetchHandler: async (u) => {
      if (u.pathname.includes('/v7/weather/15d')) {
        return new Response(
          JSON.stringify({
            code: '200',
            daily: Array.from({ length: 15 }, (_, idx) => ({
              fxDate: bjYmd(NOW_UTC + idx * DAY_MS),
              tempMax: '1',
              tempMin: '-4',
              iconDay: idx === 0 ? '400' : '101',
              iconNight: idx === 0 ? '400' : '151',
              precip: '0.0',
              windSpeedDay: '10',
              wind360Day: '45',
              uvIndex: '2',
              humidity: '75',
            })),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.pathname.includes('/weather/v1/current')) {
        return new Response(
          JSON.stringify({
            temperature: { value: 0.5 },
            condition: { code: '400', text: '小雪' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.pathname.includes('/weather/v1/hourly')) {
        return new Response(
          JSON.stringify({
            hours: [
              {
                forecastTime: bjFxTime(NOW_UTC + HOUR_MS),
                temperature: { value: 0 },
                condition: { code: '400', text: '小雪' },
                precipitation: { probability: 60, amount: { value: 0.3 } },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (u.pathname.includes('/v7/minutely/5m')) {
        return new Response(
          JSON.stringify({ code: '200', summary: '无降水', minutely: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ code: '204', metadata: { zeroResult: true }, alerts: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  try {
    const r = await httpGetJson(harness.port, '/api/qweather?lat=31.2304&lon=121.4737');
    assert.equal(r.status, 200);
    assert.ok(
      r.json.daily15[0].prob >= 45,
      `和风小雪日无量级读数时保底概率应 >= 45%，实际=${r.json.daily15[0].prob}`
    );

    const cyParsed = harness.proxy.parseCaiyunWeather({
      status: 'ok',
      result: {
        realtime: { status: 'ok', temperature: -1, skycon: 'LIGHT_SNOW', humidity: 0.8 },
        daily: {
          status: 'ok',
          temperature: [{ date: bjYmd(NOW_UTC), max: 1, min: -5 }],
          skycon: [{ value: 'LIGHT_SNOW' }],
          precipitation: [{ avg: 0 }],
        },
      },
    });
    assert.ok(
      cyParsed.daily15[0].prob >= 45,
      `彩云小雪日无概率字段且零水量时保底概率应 >= 45%，实际=${cyParsed.daily15[0].prob}`
    );
  } finally {
    await harness.close();
  }
});

test('表现层契约 8: 四十天日历降温角标与 stats40 同源，且曲线降温标注降幅与终点同序列零算术矛盾', () => {
  const days = Array.from({ length: 20 }, (_, idx) => {
    const isPeak = idx === 2;
    const isTrough = idx === 5;
    const tmax = isPeak ? 22 : isTrough ? 11 : 16;
    const tmin = isPeak ? 10 : isTrough ? 9 : 8;
    const tmean = +((tmax + tmin) / 2).toFixed(1);
    return {
      date: bjYmd(BASE_DAY_UTC + idx * DAY_MS),
      dayIndex: idx + 1,
      tier: idx < 16 ? 'deterministic' : 'seasonal',
      tmax,
      tmin,
      tmean,
      p10: tmin - 2,
      p90: tmax + 2,
      precip: idx === 3 || idx === 4 ? 5 : 0,
      prob: idx === 3 || idx === 4 ? 75 : 10,
      code: idx === 3 || idx === 4 ? 73 : 2,
    };
  });

  // 当 coolingEvents 为空时，即使局部单日有波动，日历也绝不得私自标出紫色降温角标
  const emptySet = presentationLogic.buildDay40CoolingDateSet(days, []);
  assert.equal(emptySet.size, 0, '零降温过程时日历不得私自渲染紫色降温角标');

  const eventSet = presentationLogic.buildDay40CoolingDateSet(days, [
    {
      startDate: days[3].date,
      endDate: days[5].date,
      startTemp: 22,
      endTemp: 11,
      drop: 11,
    },
  ]);
  assert.equal(eventSet.has(days[3].date), true);
  assert.equal(eventSet.has(days[4].date), true);
  assert.equal(eventSet.has(days[5].date), true);
  assert.equal(eventSet.has(days[1].date), false);

  // 峰值 tmax=22/tmean=16 -> 谷值 tmax=11/tmean=10：均温跌幅为 6° 至 10°，绝不得标成「降11°→10°」
  const callouts = presentationLogic.detectKeyDropCallouts(days, 2, 5);
  assert.ok(callouts.length >= 1, '应生成核心降温节点标注');
  assert.equal(callouts[0].label, '降6°→10°');
  assert.equal(callouts[0].temp, 10);

  // 全雪过程下 40 天与多源页统一输出连雪/天雪文案
  const snowStats = {
    maxDay: days[2],
    minDay: days[5],
    rainDays: 2,
    coldDays: 0,
    coolingEvents: [],
    coolingCount: 0,
    longestRain: { startDate: days[3].date, length: 2, totalMm: 10 },
    longestDry: null,
  };
  const summary40 = presentationLogic.resolve40dPrecipSummary(days, snowStats);
  assert.equal(summary40.homeDaysLabel, '2天雪');
  assert.equal(summary40.streakShortLabel, '连雪 2 天');
  assert.equal(summary40.totalDaysShareLabel, '共 2 天有雪');
});

test('表现层契约 9: 空气质量高污染缺子项时不输出清透慢跑文案，且首屏关闭晚霞开关不误吞变天横幅', () => {
  const highPolluted = qweatherApi.buildCnAqiFromRaw({
    cnAqi: 168,
    pm25: null,
    pm10: null,
    ozone: null,
    no2: null,
  });
  assert.ok(highPolluted);
  assert.equal(highPolluted.level, '中度');
  assert.equal(highPolluted.colorKey, 'rose');
  assert.equal(
    highPolluted.desc.includes('清透') || highPolluted.desc.includes('慢跑'),
    false,
    `高 AQI 缺分项浓度时严禁输出优级清透慢跑文案，实际=${highPolluted.desc}`
  );
  assert.ok(highPolluted.desc.includes('中度污染'));

  // 关闭晚霞横幅开关时，即使晚霞引擎算出 heroAlert 且同时有临期降雨，变天横幅也必须正常展示
  const slotsOff = presentationLogic.computeHomeFloatingBanners({
    isPendingLive: false,
    isVisibleSlide: true,
    hasImpendingRain: true,
    isRainDismissed: false,
    showSunGlowSetting: false,
    hasSunHeroAlert: true,
    isSunDismissed: false,
  });
  assert.equal(slotsOff.showRainBanner, true);
  assert.equal(slotsOff.showSunBanner, false);
  assert.equal(slotsOff.showChangeBanner, true, '晚霞开关关闭时严禁占坑吞掉寒潮/变天横幅');

  const slotsOn = presentationLogic.computeHomeFloatingBanners({
    isPendingLive: false,
    isVisibleSlide: true,
    hasImpendingRain: true,
    isRainDismissed: false,
    showSunGlowSetting: true,
    hasSunHeroAlert: true,
    isSunDismissed: false,
  });
  assert.equal(slotsOn.showSunBanner, true);
  assert.equal(slotsOn.showChangeBanner, false, '双高优悬浮条同显时严格封顶两条通知');
});

test('表现层契约 10: 日照弧线日出前不足一小时精确显示分钟且跨时区对齐，生活指数冰雪雾霾天严判室内与防滑', () => {
  // 构造东八区清晨距日出 35 分钟场景
  const preSunrise35m = new Date(BASE_DAY_UTC + 6 * HOUR_MS + 10 * MIN_MS);
  const s35 = presentationLogic.computeSunArcStatus({
    sunrise: hm(6, 45),
    sunset: hm(17, 30),
    timezone: 'Asia/Shanghai',
    now: preSunrise35m,
  });
  assert.equal(s35.isSunUp, false);
  assert.equal(s35.remainLabel, '距日出35分', '不足一小时严禁截断为距日出零时');

  // 距日出 1 小时 25 分钟场景
  const preSunrise85m = new Date(BASE_DAY_UTC + 5 * HOUR_MS + 20 * MIN_MS);
  const s85 = presentationLogic.computeSunArcStatus({
    sunrise: hm(6, 45),
    sunset: hm(17, 30),
    timezone: 'Asia/Shanghai',
    now: preSunrise85m,
  });
  assert.equal(s85.remainLabel, '距日出1时25分');

  // 同一 UTC 时刻在零时区已过日落，验证跨时区不再读本机时钟
  const utcNight = presentationLogic.computeSunArcStatus({
    sunrise: hm(6, 45),
    sunset: hm(17, 30),
    timezone: 'UTC',
    now: preSunrise35m,
  });
  assert.equal(utcNight.remainLabel, '已日落');

  // 生活指数：小雪 / 冻雨 / 沙尘暴 / 浓雾下必须切换防雪防冻提示并强制判宜室内运动
  const snowLife = presentationLogic.evaluateLifestyleIndices({
    current: { temp: -1, windSpeed: 10, precip: 0.4, code: 71 },
    aqi: { cnAqi: 30 },
    today: { tmax: 1, tmin: -4, prob: 70, precip: 1.5, code: 71 },
  });
  assert.equal(snowLife.gearMode, 'snow');
  assert.equal(snowLife.umbrellaLabel, '防雪防滑');
  assert.equal(snowLife.isGoodOutdoor, false);
  assert.equal(snowLife.sportLabel, '宜室内运动');

  const freezeLife = presentationLogic.evaluateLifestyleIndices({
    current: { temp: -1, windSpeed: 8, precip: 0.2, code: 66 },
    aqi: { cnAqi: 28 },
    today: { tmax: 0, tmin: -3, prob: 65, precip: 1.2, code: 66 },
  });
  assert.equal(freezeLife.umbrellaLabel, '防冻防滑');
  assert.equal(freezeLife.sportLabel, '宜室内运动');

  const sandLife = presentationLogic.evaluateLifestyleIndices({
    current: { temp: 14, windSpeed: 18, precip: 0, code: 45, wxKey: 'sandstorm' },
    aqi: { cnAqi: 85 },
    today: { tmax: 16, tmin: 5, prob: 0, precip: 0, code: 45, wxKey: 'sandstorm' },
  });
  assert.equal(sandLife.isGoodOutdoor, false);
  assert.equal(sandLife.sportLabel, '宜室内运动');
});
