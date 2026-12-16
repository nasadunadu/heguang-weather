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

test('getQWeatherGridKeys: obs/minutely 0.01° (~1km) 网格及外围市辖区网格量化', () => {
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

  // 四层网格键均保持两位小数输出，且外围网格粒度分别为 0.03°/0.15°/0.20°
  for (const key of [a.key1km, a.key3km, a.key16km, a.key22km]) {
    assert.match(key, /^\d+\.\d{2},\d+\.\d{2}$/);
  }
  assert.equal(Number(a.lat3.toFixed(2)), 30.27);
  assert.equal(Math.abs(a.lat15 * 100 - Math.round(a.lat15 * 100)) < 1e-6, true);
  assert.equal(Math.abs(a.lat20 * 5 - Math.round(a.lat20 * 5)) < 1e-6, true);
  assert.ok(Math.abs(a.lat15 - 30.2741) <= 0.075 + 1e-9);
  assert.ok(Math.abs(a.lat20 - 30.2741) <= 0.1 + 1e-9);
});

test('resolveQwQuotaMode: 每日节流阈值与硬上限切换彩云接力状态', () => {
  assert.deepEqual(proxy.resolveQwQuotaMode(0), { mode: 'normal', ttlMult: 1 });
  assert.deepEqual(proxy.resolveQwQuotaMode(1199), { mode: 'normal', ttlMult: 1 });
  assert.deepEqual(proxy.resolveQwQuotaMode(1200), { mode: 'throttle', ttlMult: 2 });
  assert.deepEqual(proxy.resolveQwQuotaMode(1549), { mode: 'throttle', ttlMult: 2 });
  assert.deepEqual(proxy.resolveQwQuotaMode(1550), { mode: 'guarded', ttlMult: 1 });
  assert.deepEqual(proxy.resolveQwQuotaMode(9999), { mode: 'guarded', ttlMult: 1 });
  assert.deepEqual(proxy.resolveQwQuotaMode(3, 3, 10), { mode: 'throttle', ttlMult: 2 });
  assert.deepEqual(proxy.resolveQwQuotaMode(10, 3, 10), { mode: 'guarded', ttlMult: 1 });
});

test('shouldSkipSunnyMinutely: 晴天 eco-skip 六项保守门槛与手动刷新豁免', () => {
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

  assert.equal(proxy.shouldSkipSunnyMinutely(sunnyObs, dryHourly, zeroMinutely), true);
  assert.equal(proxy.shouldSkipSunnyMinutely(sunnyObs, dryHourly, zeroMinutely, true), false);
  assert.equal(proxy.shouldSkipSunnyMinutely(null, dryHourly, zeroMinutely), false);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, precip: 0.1 }, dryHourly, zeroMinutely), false);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, wmoCode: 2 }, dryHourly, zeroMinutely), true);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, wmoCode: 3 }, dryHourly, zeroMinutely), false);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, wmoCode: 45 }, dryHourly, zeroMinutely), false);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, cloud: 44 }, dryHourly, zeroMinutely), true);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, cloud: 45 }, dryHourly, zeroMinutely), false);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, humidity: 74 }, dryHourly, zeroMinutely), true);
  assert.equal(proxy.shouldSkipSunnyMinutely({ ...sunnyObs, humidity: 75 }, dryHourly, zeroMinutely), false);
  assert.equal(proxy.shouldSkipSunnyMinutely(sunnyObs, [], zeroMinutely), false);
  assert.equal(proxy.shouldSkipSunnyMinutely(sunnyObs, dryHourly.slice(0, 2), zeroMinutely), true);
  assert.equal(
    proxy.shouldSkipSunnyMinutely(sunnyObs, [dryHourly[0], dryHourly[1], { precip: 0.05, prob: 0, wmoCode: 0 }], zeroMinutely),
    false
  );
  assert.equal(
    proxy.shouldSkipSunnyMinutely(sunnyObs, [dryHourly[0], dryHourly[1], { precip: 0, prob: 10, wmoCode: 0 }], zeroMinutely),
    false
  );
  assert.equal(
    proxy.shouldSkipSunnyMinutely(sunnyObs, [dryHourly[0], dryHourly[1], { precip: 0, prob: 0, wmoCode: 51 }], zeroMinutely),
    false
  );
  assert.equal(proxy.shouldSkipSunnyMinutely(sunnyObs, dryHourly, { points: [{ precip: 0.01 }] }), false);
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
