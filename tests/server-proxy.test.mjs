import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'heguang-server-tests-'));

// 必须在动态 import 服务端模块前隔离环境变量，确保零外网、零工作区写入
process.env.STATS_DIR = path.join(TMP_DIR, 'stats');
process.env.FEISHU_ALERT_FILE = path.join(TMP_DIR, 'feishu-alert.json');
process.env.CAIYUN_SECRET_FILE = path.join(TMP_DIR, 'caiyun-secret.json');
process.env.QWEATHER_KEY = '';
process.env.QWEATHER_HOST = '';
process.env.AMAP_KEY = '';
process.env.TENCENT_MAP_KEY = '';
process.env.CAIYUN_APP_KEY = '';
process.env.CAIYUN_APP_SECRET = '';
process.env.FEISHU_WEBHOOK_URL = '';
process.env.FEISHU_WEBHOOK_SECRET = '';
process.env.HEALTH_TOKEN = '';
process.env.TRUST_PROXY = 'true';

const proxy = await import(pathToFileURL(path.join(ROOT, 'server', 'regeo-proxy.mjs')).href);

test.after(() => new Promise((resolve) => {
  setTimeout(() => {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
    resolve();
  }, 80);
}));

test('wgs84ToGcj02 / gcj02ToWgs84: 国内纠偏方向、海外恒等与往返误差', () => {
  const wgs = { lat: 39.908722, lon: 116.397499 };
  const gcj = proxy.wgs84ToGcj02(wgs.lat, wgs.lon);
  assert.ok(gcj.lat > wgs.lat && gcj.lat - wgs.lat < 0.01);
  assert.ok(gcj.lon > wgs.lon && gcj.lon - wgs.lon < 0.01);
  assert.ok(Math.abs(gcj.lat - 39.91009) < 0.0005);
  assert.ok(Math.abs(gcj.lon - 116.40369) < 0.0007);

  const back = proxy.gcj02ToWgs84(gcj.lat, gcj.lon);
  assert.ok(Math.abs(back.lat - wgs.lat) < 0.0002);
  assert.ok(Math.abs(back.lon - wgs.lon) < 0.0002);

  assert.deepEqual(proxy.wgs84ToGcj02(40.7128, -74.006), { lat: 40.7128, lon: -74.006 });
  assert.deepEqual(proxy.gcj02ToWgs84(51.5074, -0.1278), { lat: 51.5074, lon: -0.1278 });
});

test('getQWeatherGridKeys: obs/minutely/hourly 0.01° (~1km) 网格及 alert 0.05° (~5.5km) / 外围网格量化', () => {
  const a = proxy.getQWeatherGridKeys(30.2741, 120.1551);
  assert.equal(a.lat1, 30.27);
  assert.equal(a.lon1, 120.16);
  assert.equal(a.key1km, '30.27,120.16');
  assert.equal(Math.abs(30.2741 - a.lat1) <= 0.01, true);
  assert.equal(Math.abs(120.1551 - a.lon1) <= 0.01, true);

  // 同一 0.01° 格点内的两个坐标必须共享缓存 key；跨格点则分离
  assert.equal(proxy.getQWeatherGridKeys(30.2701, 120.1601).key1km, a.key1km);
  assert.equal(proxy.getQWeatherGridKeys(30.2749, 120.1649).key1km, a.key1km);
  assert.notEqual(proxy.getQWeatherGridKeys(30.276, 120.1551).key1km, a.key1km);

  // 四层网格键均保持两位小数输出，且粒度分别为 0.01°/0.05°/0.15°/0.20°
  for (const key of [a.key1km, a.key5km, a.key16km, a.key22km]) {
    assert.match(key, /^\d+\.\d{2},\d+\.\d{2}$/);
  }
  assert.equal(Number(a.lat5.toFixed(2)), 30.25);
  assert.equal(Number(a.lon5.toFixed(2)), 120.15);
  assert.equal(a.key5km, '30.25,120.15');
  assert.equal(Math.abs(a.lat5 * 20 - Math.round(a.lat5 * 20)) < 1e-6, true);
  assert.equal(Math.abs(a.lat15 * 100 - Math.round(a.lat15 * 100)) < 1e-6, true);
  assert.equal(Math.abs(a.lat20 * 5 - Math.round(a.lat20 * 5)) < 1e-6, true);
  assert.ok(Math.abs(a.lat5 - 30.2741) <= 0.025 + 1e-9);
  assert.ok(Math.abs(a.lat15 - 30.2741) <= 0.075 + 1e-9);
  assert.ok(Math.abs(a.lat20 - 30.2741) <= 0.1 + 1e-9);
});

test('resolveQwQuotaMode: 每日节流阈值与硬上限切换彩云接力状态', () => {
  assert.deepEqual(proxy.resolveQwQuotaMode(0), { mode: 'normal', ttlMult: 1 });
  assert.deepEqual(proxy.resolveQwQuotaMode(1399), { mode: 'normal', ttlMult: 1 });
  assert.deepEqual(proxy.resolveQwQuotaMode(1400), { mode: 'throttle', ttlMult: 2 });
  assert.deepEqual(proxy.resolveQwQuotaMode(1549), { mode: 'throttle', ttlMult: 2 });
  assert.deepEqual(proxy.resolveQwQuotaMode(1550), { mode: 'guarded', ttlMult: 1 });
  assert.deepEqual(proxy.resolveQwQuotaMode(9999), { mode: 'guarded', ttlMult: 1 });
  assert.deepEqual(proxy.resolveQwQuotaMode(3, 3, 10), { mode: 'throttle', ttlMult: 2 });
  assert.deepEqual(proxy.resolveQwQuotaMode(10, 3, 10), { mode: 'guarded', ttlMult: 1 });
});

test('shouldSkipSunnyMinutely: 常态 normal 全天候关闭跳过，仅 1400 节流态 throttle 启用六项保守门槛', () => {
  const sunnyObs = {
    temp: 20,
    apparent: 20,
    humidity: 40,
    windSpeed: 2,
    windDir: 90,
    pressure: 1015,
    cloud: 10,
    precip: 0,
    wmoCode: 0,
    text: '晴',
    obsTime: '',
  };
  const dryHourly = [
    { precip: 0, prob: 0, wmoCode: 0 },
    { precip: 0, prob: 5, wmoCode: 2 },
    { precip: 0, prob: 0, wmoCode: 0 },
    { precip: 5, prob: 90, wmoCode: 61 },
  ];
  const zeroMinutely = { points: [{ precip: 0 }, { precip: 0 }] };

  // 常态（normal，默认）及熔断态（guarded）一律不跳过，确保全天候实拉 1km 真雷达
  assert.equal(proxy.shouldSkipSunnyMinutely(sunnyObs, dryHourly, zeroMinutely), false);
  assert.equal(proxy.shouldSkipSunnyMinutely(sunnyObs, dryHourly, zeroMinutely, false, 'normal'), false);
  assert.equal(proxy.shouldSkipSunnyMinutely(sunnyObs, dryHourly, zeroMinutely, false, 'guarded'), false);

  // 仅节流态（throttle）按 6 项晴干指标保守跳过，且手动刷新仍强制不跳过
  assert.equal(proxy.shouldSkipSunnyMinutely(sunnyObs, dryHourly, zeroMinutely, false, 'throttle'), true);
  assert.equal(proxy.shouldSkipSunnyMinutely(sunnyObs, dryHourly, zeroMinutely, true, 'throttle'), false);
  assert.equal(proxy.shouldSkipSunnyMinutely(null, dryHourly, zeroMinutely, false, 'throttle'), false);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, precip: 0.1 }, dryHourly, zeroMinutely, false, 'throttle'), false);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, wmoCode: 2 }, dryHourly, zeroMinutely, false, 'throttle'), true);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, wmoCode: 3 }, dryHourly, zeroMinutely, false, 'throttle'), false);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, wmoCode: 45 }, dryHourly, zeroMinutely, false, 'throttle'), false);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, cloud: 44 }, dryHourly, zeroMinutely, false, 'throttle'), true);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, cloud: 45 }, dryHourly, zeroMinutely, false, 'throttle'), false);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, humidity: 74 }, dryHourly, zeroMinutely, false, 'throttle'), true);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, humidity: 75 }, dryHourly, zeroMinutely, false, 'throttle'), false);
  assert.equal(proxy.shouldSkipSunnyMinutely(sunnyObs, [], zeroMinutely, false, 'throttle'), false);
  assert.equal(proxy.shouldSkipSunnyMinutely(sunnyObs, dryHourly.slice(0, 2), zeroMinutely, false, 'throttle'), true);
  assert.equal(
    proxy.shouldSkipSunnyMinutely(
      sunnyObs,
      [dryHourly[0], dryHourly[1], { precip: 0.05, prob: 0, wmoCode: 0 }],
      zeroMinutely,
      false,
      'throttle'
    ),
    false
  );
  assert.equal(
    proxy.shouldSkipSunnyMinutely(
      sunnyObs,
      [dryHourly[0], dryHourly[1], { precip: 0, prob: 10, wmoCode: 0 }],
      zeroMinutely,
      false,
      'throttle'
    ),
    false
  );
  assert.equal(
    proxy.shouldSkipSunnyMinutely(
      sunnyObs,
      [dryHourly[0], dryHourly[1], { precip: 0, prob: 0, wmoCode: 51 }],
      zeroMinutely,
      false,
      'throttle'
    ),
    false
  );
  assert.equal(
    proxy.shouldSkipSunnyMinutely(sunnyObs, dryHourly, { points: [{ precip: 0.01 }] }, false, 'throttle'),
    false
  );
});

test('buildEcoSkippedMinutely: 24 格 5 分钟对齐零回波雷达对象', () => {
  const nowMs = Date.UTC(2026, 11, 16, 2, 7, 30); // 北京时间 2026-12-16 10:07:30
  const eco = proxy.buildEcoSkippedMinutely(nowMs);
  assert.equal(eco.ecoSkipped, true);
  assert.equal(eco.source, 'qweather');
  assert.equal(eco.points.length, 24);
  assert.equal(eco.points[0].fxTime, '2026-12-16T10:05+08:00');
  assert.equal(eco.points[23].fxTime, '2026-12-16T12:00+08:00');
  assert.ok(eco.points.every((p) => p.precip === 0));
  for (let i = 1; i < eco.points.length; i++) {
    assert.equal(Date.parse(eco.points[i].fxTime) - Date.parse(eco.points[i - 1].fxTime), 5 * 60 * 1000);
  }
});

test('彩云接力映射: skycon 转 WMO 与实时解析兜底', () => {
  assert.deepEqual(proxy.caiyunSkyconToWmo('LIGHT_RAIN'), { wmo: 61, text: '小雨' });
  assert.deepEqual(proxy.caiyunSkyconToWmo('heavy_rain'), { wmo: 65, text: '大雨' });
  assert.deepEqual(proxy.caiyunSkyconToWmo('UNKNOWN'), { wmo: 2, text: '多云' });
  assert.equal(proxy.parseCaiyunWeather({ status: 'error' }), null);

  const parsed = proxy.parseCaiyunWeather({
    status: 'ok',
    result: {
      realtime: {
        status: 'ok',
        temperature: 18.4,
        apparent_temperature: 17.8,
        skycon: 'LIGHT_RAIN',
        humidity: 0.82,
        wind: { speed: 12.3, direction: 90 },
        pressure: 1012.5,
        precipitation: { local: { status: 'ok', intensity: 0.4 } },
        cloudrate: 0.9,
      },
    },
  });
  assert.ok(parsed);
  assert.equal(parsed.obs.temp, 18.4);
  assert.equal(parsed.obs.precip, 0.4);
  assert.equal(parsed.obs.wmoCode, 61);
  assert.equal(parsed.obs.text, '小雨');
  assert.deepEqual(parsed.hourly24, []);
  assert.deepEqual(parsed.daily15, []);
});

test('底层 API UV 去重聚合: 同 IP+UA 只计 1 开发设备，按平台分组并支持落盘恢复', async () => {
  const server = proxy.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const request = (pathname, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port, path: pathname, method: 'GET', headers },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => (body += chunk));
          res.on('end', () => {
            let json = null;
            try {
              json = body ? JSON.parse(body) : null;
            } catch {
              json = null;
            }
            resolve({ status: res.statusCode, json });
          });
        }
      );
      req.on('error', reject);
      req.end();
    });

  const androidUa =
    'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135 Mobile Safari/537.36';
  const androidHeaders = (ip) => ({
    'X-Forwarded-For': ip,
    'User-Agent': androidUa,
    'X-Requested-With': 'HeguangWeather',
  });
  const desktopUa =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135 Safari/537.36';

  try {
    const q = '/api/qweather?lat=30.27&lon=120.16';
    const r1 = await request(q, androidHeaders('198.51.100.10'));
    const r2 = await request(q, androidHeaders('198.51.100.10'));
    const r3 = await request(q, androidHeaders('198.51.100.11'));
    const r4 = await request(q, {
      'X-Forwarded-For': '198.51.100.10',
      'User-Agent': desktopUa,
      'X-Requested-With': 'HeguangWeather',
    });
    for (const r of [r1, r2, r3, r4]) {
      assert.equal(r.status, 200);
      assert.equal(r.json.available, false);
    }

    const health = await request('/api/health');
    assert.equal(health.status, 200);
    const traffic = health.json.apiTrafficToday;
    assert.equal(traffic.reqs, 4);
    assert.equal(traffic.uniqueIps, 2);
    assert.equal(traffic.uniqueDevs, 3);
    assert.equal(traffic.byPlat.android_app, 2);
    assert.equal(traffic.byPlat.desktop, 1);
    assert.equal(traffic.byPlat.ios_pwa, 0);
    assert.equal(health.json.qwQuota.mode, 'normal');
    assert.deepEqual(health.json.qwCachePolicy, {
      obs: { gridDeg: 0.01, ttlMin: 3, manualFreshFloorSec: 30 },
      minutely: {
        gridDeg: 0.01,
        activeTtlMin: 5,
        ecoTtlMin: 12,
        manualFreshFloorSec: 30,
        ecoSkipEnabled: false,
        ecoSkipMode: 'throttle_only',
      },
      hourly: { gridDeg: 0.01, ttlMin: 15, manualFreshFloorSec: 120 },
      daily: { gridDeg: 0.15, ttlMin: 180, manualFreshFloorSec: 300 },
      alert: { gridDeg: 0.05, activeTtlMin: 5, wetTtlMin: 8, ecoTtlMin: 10, manualFreshFloorSec: 120 },
      aqi: { gridDeg: 0.2, ttlMin: 45, manualFreshFloorSec: 300 },
    });
    assert.equal(typeof health.json.qwCacheSizes.hourly1km, 'number');
    assert.equal(typeof health.json.qwCacheSizes.alert5km, 'number');
    assert.equal('hourly3km' in health.json.qwCacheSizes, false);
    assert.equal('alert16km' in health.json.qwCacheSizes, false);

    const statePath = path.join(TMP_DIR, 'api-uv-state.json');
    assert.equal(proxy.saveApiUvStateSync(statePath), 3);
    const saved = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    assert.equal(saved.version, 1);
    assert.equal(saved.reqs, 4);
    assert.equal(saved.uniqueIps, 2);
    assert.equal(saved.uniqueDevs, 3);
    assert.equal(saved.ipHashes.length, 2);
    assert.equal(saved.devHashes.length, 3);
    assert.equal(saved.platDevs.android_app.length, 2);
    assert.equal(saved.platDevs.desktop.length, 1);

    assert.equal(proxy.loadApiUvStateSync(statePath), 3);
    const restoredHealth = await request('/api/health');
    assert.equal(restoredHealth.json.apiTrafficToday.reqs, 4);
    assert.equal(restoredHealth.json.apiTrafficToday.uniqueDevs, 3);

    const stalePath = path.join(TMP_DIR, 'api-uv-stale.json');
    fs.writeFileSync(
      stalePath,
      JSON.stringify({ version: 1, day: '2000-01-01', reqs: 999, ipHashes: ['a'], devHashes: ['b'], platDevs: {} }),
      'utf8'
    );
    assert.equal(proxy.loadApiUvStateSync(stalePath), 0);
    const resetHealth = await request('/api/health');
    assert.equal(resetHealth.json.apiTrafficToday.reqs, 0);
    assert.equal(resetHealth.json.apiTrafficToday.uniqueDevs, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('15天日预报跨日缓存失效、零点上游延迟防雪崩与快照启动清旧', () => {
  const makeDays = (startYmd, count = 15) => {
    const [y, m, d] = startYmd.split('-').map(Number);
    return Array.from({ length: count }, (_, i) => {
      const dt = new Date(Date.UTC(y, m - 1, d + i));
      const date = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
      return { date, tmax: 7, tmin: -4, code: 3, nightCode: 3, precip: 0, prob: 12 };
    });
  };

  // 1. 复现洛阳跨日 BUG：12/16 21:16 写入的 15 天缓存，在 12/17 09:13（仅 11h57m）必须严格判失效，绝不下发 12/16
  const dailyMap = new Map();
  const tsDec16Night = Date.parse('2026-12-16T21:16:00+08:00');
  const nowDec17Morning = Date.parse('2026-12-17T09:13:00+08:00');
  dailyMap.set('34.65,112.50', { ts: tsDec16Night, val: makeDays('2026-12-16', 15) });

  const staleHit = proxy.getFreshDailyCacheEntry(
    dailyMap,
    '34.65,112.50',
    12 * 60 * 60 * 1000,
    '2026-12-17',
    nowDec17Morning
  );
  assert.equal(staleHit.fresh, null);
  assert.equal(staleHit.fallback.length, 14);
  assert.equal(staleHit.fallback[0].date, '2026-12-17');

  // 2. 同日新鲜缓存：常规 6h 命中；手动刷新 30m 软冷底线超过 30m 强制回源，30m 内护额命中
  const tsDec17Early = Date.parse('2026-12-17T08:00:00+08:00');
  dailyMap.set('34.65,112.50', { ts: tsDec17Early, val: makeDays('2026-12-17', 15) });
  const autoHit = proxy.getFreshDailyCacheEntry(
    dailyMap,
    '34.65,112.50',
    6 * 60 * 60 * 1000,
    '2026-12-17',
    nowDec17Morning
  );
  assert.equal(autoHit.fresh?.length, 15);
  assert.equal(autoHit.fresh?.[0].date, '2026-12-17');

  const manualMiss = proxy.getFreshDailyCacheEntry(
    dailyMap,
    '34.65,112.50',
    30 * 60 * 1000,
    '2026-12-17',
    nowDec17Morning
  );
  assert.equal(manualMiss.fresh, null);

  const manualHit = proxy.getFreshDailyCacheEntry(
    dailyMap,
    '34.65,112.50',
    30 * 60 * 1000,
    '2026-12-17',
    Date.parse('2026-12-17T08:15:00+08:00')
  );
  assert.equal(manualHit.fresh?.length, 15);

  // 3. 零点上游短暂滞后：5 分钟内短退避且剔除昨日，超 5 分钟重新回源
  const tsJustAfterMidnight = Date.parse('2026-12-17T00:00:30+08:00');
  dailyMap.set('30.30,120.15', { ts: tsJustAfterMidnight, val: makeDays('2026-12-16', 15) });
  const backoffHit = proxy.getFreshDailyCacheEntry(
    dailyMap,
    '30.30,120.15',
    6 * 60 * 60 * 1000,
    '2026-12-17',
    Date.parse('2026-12-17T00:02:00+08:00')
  );
  assert.equal(backoffHit.fresh?.length, 14);
  assert.equal(backoffHit.fresh?.[0].date, '2026-12-17');
  const afterBackoff = proxy.getFreshDailyCacheEntry(
    dailyMap,
    '30.30,120.15',
    6 * 60 * 60 * 1000,
    '2026-12-17',
    Date.parse('2026-12-17T00:06:00+08:00')
  );
  assert.equal(afterBackoff.fresh, null);

  // 4. 快照恢复自动丢弃跨日旧 daily 条目（无论写入日过期还是首日过期），只保留今日有效条目
  const todayBj = proxy.getBjDayKey();
  const yesterdayMs = Date.now() - 24 * 60 * 60 * 1000;
  const yesterdayBj = proxy.getBjDayKey(yesterdayMs);
  const snapPath = path.join(TMP_DIR, 'qw-cache-rollover.json');
  fs.writeFileSync(
    snapPath,
    JSON.stringify({
      version: 1,
      savedAt: Date.now(),
      caches: {
        daily: [
          ['34.65,112.50', { ts: yesterdayMs, val: makeDays(yesterdayBj, 15) }],
          ['23.10,113.40', { ts: Date.now() - 60 * 1000, val: makeDays(yesterdayBj, 15) }],
          ['30.30,120.15', { ts: Date.now() - 60 * 1000, val: makeDays(todayBj, 15) }],
        ],
      },
    }),
    'utf8'
  );
  assert.equal(proxy.loadQwCacheSnapshotSync(snapPath), 1);
});

test('预警失效过滤、UTC 转北京时间 +08:00 与晴天 ecoSkipped 雷达时间轴动态续期', () => {
  const nowMs = Date.parse('2026-12-17T10:20:00+08:00');

  // 1. 彩云/和风 UTC 时间戳与 Z 字符串统一转换为 +08:00，消灭少 8 小时问题
  assert.equal(proxy.toBjIsoString('2026-12-17T01:10:00Z'), '2026-12-17T09:10:00+08:00');
  assert.equal(proxy.toBjIsoString(Date.parse('2026-12-17T01:10:00Z')), '2026-12-17T09:10:00+08:00');
  assert.equal(proxy.toBjIsoString('2026-12-17T09:10:00+08:00'), '2026-12-17T09:10:00+08:00');

  // 2. 已过 expireTime 的解除预警实时剔除
  const alerts = [
    { id: 'expired', title: '大风黄色预警', expireTime: '2026-12-17T09:30:00+08:00' },
    { id: 'active', title: '寒潮蓝色预警', expireTime: '2026-12-17T18:00:00+08:00' },
    { id: 'no-exp', title: '道路结冰预警', expireTime: '' },
  ];
  const active = proxy.filterActiveAlerts(alerts, nowMs);
  assert.deepEqual(
    active.map((a) => a.id),
    ['active', 'no-exp']
  );

  // 3. 50 分钟前生成的晴天 ecoSkipped 雷达命中缓存时，自动按当前墙钟续满 24 格，绝不截短；真雷达保持原样
  const oldEco = proxy.buildEcoSkippedMinutely(nowMs - 50 * 60 * 1000);
  assert.equal(oldEco.points[0].fxTime, '2026-12-17T09:30+08:00');
  const refreshedEco = proxy.refreshMinutelyIfEcoSkipped(oldEco, nowMs);
  assert.equal(refreshedEco.points.length, 24);
  assert.equal(refreshedEco.points[0].fxTime, '2026-12-17T10:20+08:00');

  const realRadar = { summary: '有雨', points: [{ fxTime: '2026-12-17T10:05+08:00', precip: 0.3 }], source: 'qweather' };
  assert.equal(proxy.refreshMinutelyIfEcoSkipped(realRadar, nowMs), realRadar);
});

test('跨天自动记账 api_day_summary: 幂等归档前一日和风穿透与客户端请求总量，零数据不空写', () => {
  const rollDir = path.join(TMP_DIR, 'rollover-stats');
  fs.mkdirSync(rollDir, { recursive: true });
  const quotaFile = path.join(rollDir, 'qw-quota.json');
  const apiUvFile = path.join(rollDir, 'api-uv-state.json');

  fs.writeFileSync(
    quotaFile,
    JSON.stringify({ day: '2026-12-15', calls: 842, caiyunCalls: 3, alerts: {} }),
    'utf8'
  );
  fs.writeFileSync(
    apiUvFile,
    JSON.stringify({ version: 1, day: '2026-12-15', reqs: 296, ipHashes: ['a'], devHashes: ['b'], platDevs: {} }),
    'utf8'
  );

  // 首次跨天归档成功写入 1 条 api_day_summary
  const archived = proxy.archiveDaySummarySync(
    '2026-12-15',
    '2026-12-16',
    {},
    { statsDir: rollDir, quotaFile, apiUvFile }
  );
  assert.equal(archived, true);

  // 同一 prevDay 再次触发（如双入口或重启重复检查）严格幂等不重复追加
  const dup = proxy.archiveDaySummarySync(
    '2026-12-15',
    '2026-12-16',
    { qwCalls: 842, apiReqs: 296 },
    { statsDir: rollDir, quotaFile, apiUvFile }
  );
  assert.equal(dup, false);

  // 全 0 日期不写入空垃圾记录
  const emptyDay = proxy.archiveDaySummarySync(
    '2026-12-14',
    '2026-12-16',
    { qwCalls: 0, caiyunCalls: 0, apiReqs: 0 },
    { statsDir: rollDir, quotaFile, apiUvFile }
  );
  assert.equal(emptyDay, false);

  const lines = fs
    .readFileSync(path.join(rollDir, '2026-12.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].e, 'api_day_summary');
  assert.equal(lines[0].day, '2026-12-15');
  assert.equal(lines[0].qwCalls, 842);
  assert.equal(lines[0].caiyunCalls, 3);
  assert.equal(lines[0].apiReqs, 296);
});

test('缓存快照 v1 -> v2 网格升级兼容: 平滑丢弃旧 3km hourly / 16km alert / 常态 ecoSkipped 雷达，保留同粒度有效缓存', () => {
  const now = Date.now();
  const todayBj = proxy.getBjDayKey(now);
  const v1Path = path.join(TMP_DIR, 'qw-cache-v1-legacy.json');
  fs.writeFileSync(
    v1Path,
    JSON.stringify({
      version: 1,
      savedAt: now,
      caches: {
        obs: [['30.27,120.16', { ts: now - 30 * 1000, val: { temp: 12 } }]],
        minutely: [
          ['30.27,120.16', { ts: now - 30 * 1000, val: { summary: '晴', ecoSkipped: true, points: [] } }],
          ['31.23,121.47', { ts: now - 30 * 1000, val: { summary: '实测无雨', points: [] } }],
        ],
        // 旧 v1 的 0.03° 逐时与 0.15° 预警即使坐标字符串看似合法，也必须整表丢弃防错位
        hourly: [['30.30,120.15', { ts: now - 30 * 1000, val: [{ temp: 12 }] }]],
        daily: [['30.30,120.15', { ts: now - 30 * 1000, val: [{ date: todayBj, tmax: 15, tmin: 5 }] }]],
        alert: [['30.30,120.15', { ts: now - 30 * 1000, val: [{ id: 'old-16km' }] }]],
        aqi: [['30.20,120.20', { ts: now - 30 * 1000, val: { cnAqi: 35 } }]],
      },
    }),
    'utf8'
  );

  // 仅恢复 obs(1) + 真雷达 minutely(1) + daily(1) + aqi(1) = 4 条；旧 hourly/alert 与常态 ecoSkipped 全部平滑丢弃
  assert.equal(proxy.loadQwCacheSnapshotSync(v1Path), 4);

  // v2 新快照带 gridDegs 元数据且网格对齐时，hourly(0.01°) 与 alert(0.05°) 正常恢复，错位网格 key 自动拒收
  const v2Path = path.join(TMP_DIR, 'qw-cache-v2.json');
  fs.writeFileSync(
    v2Path,
    JSON.stringify({
      version: 2,
      gridDegs: { obs: 0.01, minutely: 0.01, hourly: 0.01, daily: 0.15, alert: 0.05, aqi: 0.2, caiyun: 0.01 },
      savedAt: now,
      caches: {
        hourly: [['30.27,120.16', { ts: now - 20 * 1000, val: [{ temp: 13 }] }]],
        alert: [
          ['30.25,120.15', { ts: now - 20 * 1000, val: [] }],
          ['30.27,120.16', { ts: now - 20 * 1000, val: [] }], // 非 0.05° 整倍数，必须拒收
        ],
      },
    }),
    'utf8'
  );
  assert.equal(proxy.loadQwCacheSnapshotSync(v2Path), 2);

  const savedOut = path.join(TMP_DIR, 'qw-cache-v2-saved.json');
  assert.equal(proxy.saveQwCacheSnapshotSync(savedOut), 2);
  const savedJson = JSON.parse(fs.readFileSync(savedOut, 'utf8'));
  assert.equal(savedJson.version, 2);
  assert.equal(savedJson.gridDegs.hourly, 0.01);
  assert.equal(savedJson.gridDegs.alert, 0.05);
});
