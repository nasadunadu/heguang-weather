import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.env.HEGUANG_TEST_DIST;
if (!DIST) {
  throw new Error('HEGUANG_TEST_DIST missing — please run via `npm test`');
}

const TMP_BASE = path.join(os.tmpdir(), 'heguang-refresh-cadence-tests');
const BJ_OFFSET_MS = 8 * 3600_000;
const DAY_MS = 86_400_000;

function computeBjDayKey(tsMs = Date.now()) {
  return new Date(tsMs + BJ_OFFSET_MS).toISOString().slice(0, 10);
}

function allocateFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function httpGetJson(port, pathname) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: pathname, method: 'GET', timeout: 5000 },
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
    req.on('timeout', () => req.destroy(new Error(`HTTP timeout on ${pathname}`)));
    req.on('error', reject);
    req.end();
  });
}

function buildSeededDaily(baseMs, count = 15) {
  return Array.from({ length: count }, (_, i) => ({
    date: computeBjDayKey(baseMs + i * DAY_MS),
    tmax: 19,
    tmin: 9,
    code: 1,
    nightCode: 1,
    precip: 0,
    prob: 5,
    windMax: 10,
    windDir: 90,
    uvMax: 5,
    humidity: 52,
    sunrise: '',
    sunset: '',
  }));
}

function buildUpstreamDaily(baseMs, count = 15) {
  return Array.from({ length: count }, (_, i) => ({
    fxDate: computeBjDayKey(baseMs + i * DAY_MS),
    tempMax: String(21 + (i % 3)),
    tempMin: String(11 + (i % 2)),
    iconDay: '101',
    iconNight: '151',
    precip: '0.0',
    windSpeedDay: '11',
    wind360Day: '90',
    uvIndex: '5',
    humidity: '55',
  }));
}

function buildSeededHourly(nowMs, rainy = false) {
  return Array.from({ length: 6 }, (_, idx) => ({
    time: new Date(nowMs + (idx + 9) * 3600_000).toISOString().slice(0, 16),
    temp: 18,
    humidity: rainy ? 82 : 50,
    wind: 8,
    windDir: 90,
    precip: rainy ? 0.5 : 0,
    prob: rainy ? 70 : 5,
    wmoCode: rainy ? 61 : 1,
    text: rainy ? '小雨' : '晴',
  }));
}

function buildZeroMinutely(nowMs) {
  return {
    summary: '未来两小时无明显降水',
    points: Array.from({ length: 24 }, (_, idx) => ({
      fxTime: new Date(nowMs + idx * 5 * 60_000).toISOString(),
      precip: 0,
    })),
    source: 'qweather',
  };
}

function makeSeedObs(temp, { precip = 0, wmoCode = 0, cloud = 10, text = '晴' } = {}) {
  return {
    temp,
    apparent: temp - 0.5,
    humidity: precip > 0 ? 85 : 48,
    windSpeed: 8,
    windGust: null,
    windDir: 90,
    pressure: 1016,
    cloud,
    precip,
    wmoCode,
    text,
    obsTime: '',
    resolutionKm: 1,
  };
}

async function waitForProxyReady(port, childState) {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    if (childState.exited) {
      throw new Error(`Proxy child exited early (${childState.code}): ${childState.stderr}`);
    }
    try {
      const res = await httpGetJson(port, '/api/health');
      if (res.status === 200 && res.json?.ok === true) return res.json;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Proxy readiness probe timed out on port ${port}`);
}

async function spawnIsolatedProxy({ caseName, qwCalls = 0, seededCaches = {}, upstreamBehavior }) {
  const caseDir = path.join(TMP_BASE, caseName);
  const statsDir = path.join(caseDir, 'stats');
  const preloadPath = path.join(caseDir, 'mock-fetch.mjs');
  fs.mkdirSync(statsDir, { recursive: true });

  const preloadCode = [
    'const origFetch = globalThis.fetch;',
    'const mockPort = process.env.HEGUANG_MOCK_PORT;',
    'globalThis.fetch = async (input, init) => {',
    '  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;',
    '  const u = new URL(raw);',
    '  if (u.hostname === "mock.qweather.local") {',
    '    u.protocol = "http:";',
    '    u.host = `127.0.0.1:${mockPort}`;',
    '    return origFetch(u.href, init);',
    '  }',
    '  if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") {',
    '    throw new Error(`Unexpected outbound fetch: ${u.hostname}`);',
    '  }',
    '  return origFetch(input, init);',
    '};',
    '',
  ].join('\n');
  fs.writeFileSync(preloadPath, preloadCode, 'utf8');

  const now = Date.now();
  const todayBj = computeBjDayKey(now);
  fs.writeFileSync(
    path.join(statsDir, 'qw-quota.json'),
    JSON.stringify({ day: todayBj, calls: qwCalls, caiyunCalls: 0, alerts: {} }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(statsDir, 'api-uv-state.json'),
    JSON.stringify({ version: 1, day: todayBj, reqs: 0, ipHashes: [], devHashes: [], platDevs: {} }),
    'utf8'
  );
  fs.writeFileSync(path.join(caseDir, 'feishu-alert.json'), '{}', 'utf8');
  fs.writeFileSync(path.join(caseDir, 'caiyun-secret.json'), '{}', 'utf8');
  fs.writeFileSync(
    path.join(statsDir, 'qw-cache.json'),
    JSON.stringify({
      version: 2,
      gridDegs: { obs: 0.01, minutely: 0.01, hourly: 0.01, daily: 0.15, alert: 0.05, aqi: 0.2, caiyun: 0.01 },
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

  const hits = [];
  const mockServer = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    hits.push(u.pathname);
    const respond = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
    };
    const custom = upstreamBehavior?.(u);
    if (custom) {
      respond(custom.status ?? 200, custom.payload);
      return;
    }
    const curNow = Date.now();
    if (u.pathname.startsWith('/weather/v1/current/')) {
      respond(200, {
        validTime: new Date(curNow).toISOString(),
        temperature: { value: 22.5 },
        feelsLike: { value: 22.0 },
        humidity: 54,
        pressure: { value: 1015 },
        cloudCover: 20,
        precipitation: { amount: { value: 0 } },
        wind: { speed: { value: 2.5, unit: 'm/s' }, direction: { degree: 90 } },
        condition: { code: '100', text: '晴' },
      });
      return;
    }
    if (u.pathname === '/v7/minutely/5m') {
      respond(200, {
        code: '200',
        summary: '未来两小时无明显降水',
        minutely: Array.from({ length: 24 }, (_, idx) => ({
          fxTime: new Date(curNow + idx * 5 * 60_000).toISOString(),
          precip: '0.0',
        })),
      });
      return;
    }
    if (u.pathname.startsWith('/weather/v1/hourly/')) {
      respond(200, {
        hours: Array.from({ length: 24 }, (_, idx) => ({
          forecastTime: new Date(curNow + (idx + 9) * 3600_000).toISOString(),
          temperature: { value: 21 + (idx % 4) },
          humidity: 55,
          wind: { speed: { value: 2.0, unit: 'm/s' }, direction: { degree: 90 } },
          precipitation: { probability: 5, amount: { value: 0 } },
          condition: { code: '100', text: '晴' },
        })),
      });
      return;
    }
    if (u.pathname === '/v7/weather/15d') {
      respond(200, { code: '200', daily: buildUpstreamDaily(curNow, 15) });
      return;
    }
    if (u.pathname.startsWith('/weatheralert/v1/current/')) {
      respond(200, { metadata: { zeroResult: true } });
      return;
    }
    if (u.pathname.startsWith('/airquality/v1/current/')) {
      respond(200, { indexes: [{ code: 'cn-mee', aqi: 28, category: '优' }], pollutants: [] });
      return;
    }
    respond(404, { error: 'mock_not_found' });
  });

  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const mockPort = mockServer.address().port;
  let proxyPort = await allocateFreePort();
  if (proxyPort === 3891) proxyPort = await allocateFreePort();

  const childState = { exited: false, code: null, stderr: '' };
  const child = spawn(
    process.execPath,
    ['--import', pathToFileURL(preloadPath).href, path.join(ROOT, 'server', 'regeo-proxy.mjs')],
    {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(proxyPort),
        STATS_DIR: statsDir,
        FEISHU_ALERT_FILE: path.join(caseDir, 'feishu-alert.json'),
        CAIYUN_SECRET_FILE: path.join(caseDir, 'caiyun-secret.json'),
        QWEATHER_KEY: 'mock-qw-key',
        QWEATHER_HOST: 'mock.qweather.local',
        AMAP_KEY: '',
        TENCENT_MAP_KEY: '',
        CAIYUN_APP_KEY: '',
        CAIYUN_APP_SECRET: '',
        FEISHU_WEBHOOK_URL: '',
        FEISHU_WEBHOOK_SECRET: '',
        HEALTH_TOKEN: '',
        ENFORCE_SAME_ORIGIN: 'false',
        TRUST_PROXY: 'true',
        HEGUANG_MOCK_PORT: String(mockPort),
      },
    }
  );
  child.stdout?.on('data', () => {});
  child.stderr?.on('data', (chunk) => {
    childState.stderr += String(chunk);
  });
  child.on('exit', (code) => {
    childState.exited = true;
    childState.code = code;
  });

  const health = await waitForProxyReady(proxyPort, childState);

  const close = async () => {
    if (!childState.exited) {
      const exitP = new Promise((resolve) => child.once('exit', resolve));
      child.kill('SIGTERM');
      await Promise.race([exitP, new Promise((r) => setTimeout(r, 2500))]);
    }
    await new Promise((resolve) => mockServer.close(resolve));
  };

  return { port: proxyPort, health, hits, close };
}

test('R1: refreshPolicy.ts 刷新常量与前台可见态自适应静默轮询判定契约', async () => {
  const mod = await import(pathToFileURL(path.join(DIST, 'utils', 'refreshPolicy.js')).href);

  assert.equal(mod.CLIENT_TTL_MAIN_MS, 3 * 60 * 1000);
  assert.equal(mod.CLIENT_NON_FORCE_LOCK_MS, 45 * 1000);
  assert.equal(mod.CLIENT_RESUME_COOLDOWN_MS, 30 * 1000);
  assert.equal(mod.CLIENT_RESUME_NEIGHBOR_DELAY_MS, 1500);
  assert.equal(mod.CLIENT_IDLE_SLEEP_MS, 2 * 60 * 60 * 1000);

  const nowMs = Date.now();
  const makeBundle = (overrides = {}) => ({
    location: { id: 'cn-hz', name: '杭州市', lat: 30.27, lon: 120.16 },
    timezone: 'Asia/Shanghai',
    elevation: 20,
    updatedAt: nowMs - 60_000,
    isLive: true,
    fromCache: false,
    current: {
      temp: 20,
      apparent: 20,
      humidity: 50,
      windSpeed: 8,
      windGust: 12,
      windDir: 90,
      pressure: 1015,
      cloudCover: 15,
      precip: 0,
      code: 0,
      isDay: true,
    },
    hourly48: Array.from({ length: 8 }, (_, idx) => ({
      time: new Date(nowMs + idx * 3600_000).toISOString().slice(0, 16),
      hourLabel: idx === 0 ? '现在' : `${idx}h`,
      dateLabel: '今天',
      temp: 20,
      apparent: 20,
      humidity: 50,
      wind: 8,
      windDir: 90,
      prob: 5,
      precip: 0,
      code: 0,
      isDay: true,
      aqi: 30,
    })),
    minutelyRain: {
      summary: '未来两小时无明显降水',
      points: Array.from({ length: 24 }, (_, idx) => ({
        fxTime: new Date(nowMs + idx * 5 * 60_000).toISOString(),
        precip: 0,
      })),
      source: 'qweather',
    },
    alerts: [],
    ...overrides,
  });

  // 1. 晴好常态 → 10 分钟
  const calm = makeBundle();
  assert.equal(mod.isActiveWeatherForFastPoll(calm, nowMs), false);
  assert.equal(
    mod.resolveForegroundPollIntervalMs({
      visible: true,
      nowMs,
      lastInteractionMs: nowMs - 60_000,
      bundle: calm,
    }),
    10 * 60 * 1000
  );

  // 2. 实况正在降水（水量 > 0 或雨雪雷冰雹天气码）→ 3 分钟
  const rainObs = makeBundle({ current: { ...calm.current, precip: 0.3, code: 61 } });
  assert.equal(mod.isActiveWeatherForFastPoll(rainObs, nowMs), true);
  assert.equal(
    mod.resolveForegroundPollIntervalMs({
      visible: true,
      nowMs,
      lastInteractionMs: nowMs - 10_000,
      bundle: rainObs,
    }),
    3 * 60 * 1000
  );

  const snowCodeObs = makeBundle({ current: { ...calm.current, precip: 0, code: 71 } });
  assert.equal(mod.isActiveWeatherForFastPoll(snowCodeObs, nowMs), true);

  const hailWxKeyObs = makeBundle({ current: { ...calm.current, precip: 0, code: 2, wxKey: 'hail' } });
  assert.equal(mod.isActiveWeatherForFastPoll(hailWxKeyObs, nowMs), true);

  // 3. 分钟雷达有回波或余雨态 → 3 分钟
  const radarEcho = makeBundle({
    minutelyRain: {
      summary: '15分钟后有小雨',
      points: Array.from({ length: 24 }, (_, idx) => ({
        fxTime: new Date(nowMs + idx * 5 * 60_000).toISOString(),
        precip: idx >= 3 && idx <= 6 ? 0.3 : 0,
      })),
      source: 'qweather',
    },
  });
  assert.equal(mod.isActiveWeatherForFastPoll(radarEcho, nowMs), true);

  const residualRain = makeBundle({
    current: { ...calm.current, precip: 0.15, code: 3 },
  });
  assert.equal(mod.isActiveWeatherForFastPoll(residualRain, nowMs), true);

  // 4. 近 3 小时逐时预报含雨雪点 → 3 分钟；6 小时以后才有雨不算近 3h → 10 分钟
  const nearHourlyRain = makeBundle({
    hourly48: calm.hourly48.map((h, idx) => (idx === 3 ? { ...h, code: 61, precip: 0.4 } : h)),
  });
  assert.equal(mod.isActiveWeatherForFastPoll(nearHourlyRain, nowMs), true);

  const farHourlyRain = makeBundle({
    hourly48: calm.hourly48.map((h, idx) => (idx === 6 ? { ...h, code: 61, precip: 1.2 } : h)),
  });
  assert.equal(mod.isActiveWeatherForFastPoll(farHourlyRain, nowMs), false);

  // 5. 有效气象预警 → 3 分钟；已过期预警不算活跃 → 10 分钟
  const withActiveAlert = makeBundle({
    alerts: [
      {
        id: 'a1',
        title: '雷电黄色预警',
        level: 'yellow',
        typeName: '雷电',
        text: '注意防范雷电',
        pubTime: new Date(nowMs - 600_000).toISOString(),
        expireTime: new Date(nowMs + 3600_000).toISOString(),
      },
    ],
  });
  assert.equal(mod.isActiveWeatherForFastPoll(withActiveAlert, nowMs), true);
  assert.equal(
    mod.resolveForegroundPollIntervalMs({
      visible: true,
      nowMs,
      lastInteractionMs: nowMs - 10_000,
      bundle: withActiveAlert,
    }),
    3 * 60 * 1000
  );

  const withExpiredAlert = makeBundle({
    alerts: [
      {
        id: 'a-exp',
        title: '已解除大风预警',
        level: 'blue',
        typeName: '大风',
        text: '已过期',
        pubTime: new Date(nowMs - 7200_000).toISOString(),
        expireTime: new Date(nowMs - 60_000).toISOString(),
      },
    ],
  });
  assert.equal(mod.isActiveWeatherForFastPoll(withExpiredAlert, nowMs), false);

  // 6. 不可见态 / 空包 / 连续 >= 2 小时无交互休眠 → null（彻底停表零请求）
  assert.equal(
    mod.resolveForegroundPollIntervalMs({
      visible: false,
      nowMs,
      lastInteractionMs: nowMs,
      bundle: rainObs,
    }),
    null
  );
  assert.equal(
    mod.resolveForegroundPollIntervalMs({
      visible: true,
      nowMs,
      lastInteractionMs: nowMs,
      bundle: null,
    }),
    null
  );
  assert.equal(
    mod.resolveForegroundPollIntervalMs({
      visible: true,
      nowMs,
      lastInteractionMs: nowMs - 2 * 60 * 60 * 1000,
      bundle: rainObs,
    }),
    null
  );
  assert.equal(
    mod.resolveForegroundPollIntervalMs({
      visible: true,
      nowMs,
      lastInteractionMs: nowMs - (2 * 60 * 60 * 1000 - 1000),
      bundle: rainObs,
    }),
    3 * 60 * 1000
  );
});

test('R2: 隔离代理子进程实测 S1–S4 新 TTL/软冷穿透、初雨破旧零回波雷达联动与 throttle 节流护栏', async () => {
  const now = Date.now();
  const activeAlertFixture = [
    {
      id: 'active-gale',
      title: '大风蓝色预警',
      level: 'blue',
      typeName: '大风',
      text: '阵风明显',
      pubTime: new Date(now - 20 * 60_000).toISOString(),
      expireTime: new Date(now + 2 * 3600_000).toISOString(),
    },
  ];

  // 为多个互不重叠网格预置精确年龄缓存（零 sleep 实测全部新旧边界）
  // 网格 A (30.27,120.16 / 30.25,120.15 / 30.30,120.15 / 30.20,120.20)：晴天，全部低于新 TTL → 全命中
  // 网格 B (31.23,121.47 / 31.25,121.45 / 31.20,121.50 / 31.20,121.40)：晴天，obs 未过期，其余全介于新旧 TTL 之间 → 精准触发 5 路回源
  // 网格 C (32.06,118.80 / 32.05,118.80 / 32.10,118.80 / 32.00,118.80)：雨天，minutely 4m(>3m/<5m)、alert(阴雨无警) 5m(>4m/<8m) → 精准触发 2 路回源
  // 网格 D (33.06,117.80 / 33.05,117.80 / 33.00,117.85 / 33.00,117.80)：有活跃预警，alert 4m(>3m/<5m) → 精准触发预警回源
  // 网格 E (34.06,116.80 / 34.05,116.80 / 34.05,116.85 / 34.00,116.80)：fresh=1 70s 软冷穿透测试（穿透 obs/min/hourly/alert，保留 daily/aqi）
  // 网格 F (35.06,115.80 / 35.05,115.80 / 35.10,115.80 / 35.00,115.80)：fresh=1 200s 穿透 daily/aqi（>180s/<300s），保持 obs/min/hourly/alert 10s 新鲜
  // 网格 G (36.06,114.80 / 36.05,114.80 / 36.00,114.75 / 36.00,114.80)：初雨破锁实测（4m 旧零回波晴天雷达 + 过期 obs → 上游 obs 突变下雨 → 自动联动重拉新雨带雷达）

  const seededCaches = {
    obs: [
      ['30.27,120.16', { ts: now - 2 * 60_000, val: makeSeedObs(18.1) }],
      ['31.23,121.47', { ts: now - 2 * 60_000, val: makeSeedObs(19.2) }],
      ['32.06,118.80', { ts: now - 2 * 60_000, val: makeSeedObs(16.0, { precip: 0.5, wmoCode: 61, cloud: 90, text: '小雨' }) }],
      ['33.06,117.80', { ts: now - 2 * 60_000, val: makeSeedObs(20.0) }],
      ['34.06,116.80', { ts: now - 70_000, val: makeSeedObs(17.0) }],
      ['35.06,115.80', { ts: now - 10_000, val: makeSeedObs(17.5) }],
      // 网格 G 的 obs 故意超 3m（4m 前晴天），迫使本次普通请求回源拉新 obs
      ['36.06,114.80', { ts: now - 4 * 60_000, val: makeSeedObs(21.0) }],
    ],
    minutely: [
      ['30.27,120.16', { ts: now - 5 * 60_000, val: buildZeroMinutely(now) }],
      ['31.23,121.47', { ts: now - 7 * 60_000, val: buildZeroMinutely(now) }],
      ['32.06,118.80', { ts: now - 4 * 60_000, val: buildZeroMinutely(now) }],
      ['33.06,117.80', { ts: now - 2 * 60_000, val: buildZeroMinutely(now) }],
      ['34.06,116.80', { ts: now - 70_000, val: buildZeroMinutely(now) }],
      ['35.06,115.80', { ts: now - 10_000, val: buildZeroMinutely(now) }],
      // 网格 G：4 分钟前（>3m 且 <6m 晴天 TTL）的旧零回波雷达缓存
      ['36.06,114.80', { ts: now - 4 * 60_000, val: buildZeroMinutely(now) }],
    ],
    hourly: [
      ['30.27,120.16', { ts: now - 9 * 60_000, val: buildSeededHourly(now, false) }],
      ['31.23,121.47', { ts: now - 11 * 60_000, val: buildSeededHourly(now, false) }],
      ['32.06,118.80', { ts: now - 2 * 60_000, val: buildSeededHourly(now, true) }],
      ['33.06,117.80', { ts: now - 2 * 60_000, val: buildSeededHourly(now, false) }],
      ['34.06,116.80', { ts: now - 70_000, val: buildSeededHourly(now, false) }],
      ['35.06,115.80', { ts: now - 10_000, val: buildSeededHourly(now, false) }],
      ['36.06,114.80', { ts: now - 2 * 60_000, val: buildSeededHourly(now, false) }],
    ],
    daily: [
      ['30.30,120.15', { ts: now - 110 * 60_000, val: buildSeededDaily(now) }],
      ['31.20,121.50', { ts: now - 130 * 60_000, val: buildSeededDaily(now) }],
      ['32.10,118.80', { ts: now - 10 * 60_000, val: buildSeededDaily(now) }],
      ['33.00,117.75', { ts: now - 10 * 60_000, val: buildSeededDaily(now) }],
      ['34.05,116.85', { ts: now - 70_000, val: buildSeededDaily(now) }],
      ['35.10,115.80', { ts: now - 200_000, val: buildSeededDaily(now) }],
      ['36.00,114.75', { ts: now - 10 * 60_000, val: buildSeededDaily(now) }],
    ],
    alert: [
      ['30.25,120.15', { ts: now - 5 * 60_000, val: [] }],
      ['31.25,121.45', { ts: now - 7 * 60_000, val: [] }],
      ['32.05,118.80', { ts: now - 5 * 60_000, val: [] }],
      ['33.05,117.80', { ts: now - 4 * 60_000, val: activeAlertFixture }],
      ['34.05,116.80', { ts: now - 70_000, val: [] }],
      ['35.05,115.80', { ts: now - 10_000, val: [] }],
      ['36.05,114.80', { ts: now - 2 * 60_000, val: [] }],
    ],
    aqi: [
      ['30.20,120.20', { ts: now - 25 * 60_000, val: { cnAqi: 30, category: '优', source: 'qweather' } }],
      ['31.20,121.40', { ts: now - 35 * 60_000, val: { cnAqi: 31, category: '优', source: 'qweather' } }],
      ['32.00,118.80', { ts: now - 5 * 60_000, val: { cnAqi: 32, category: '优', source: 'qweather' } }],
      ['33.00,117.80', { ts: now - 5 * 60_000, val: { cnAqi: 33, category: '优', source: 'qweather' } }],
      ['34.00,116.80', { ts: now - 70_000, val: { cnAqi: 34, category: '优', source: 'qweather' } }],
      ['35.00,115.80', { ts: now - 200_000, val: { cnAqi: 35, category: '优', source: 'qweather' } }],
      ['36.00,114.80', { ts: now - 5 * 60_000, val: { cnAqi: 36, category: '优', source: 'qweather' } }],
    ],
  };

  const hNormal = await spawnIsolatedProxy({
    caseName: 'normal-ttl-and-first-rain',
    qwCalls: 0,
    seededCaches,
    upstreamBehavior: (u) => {
      const curNow = Date.now();
      // 网格 G (36.06, 114.80)：上游实况突发转雨 + 新雷达返回真实雨带回波
      if (u.pathname === '/weather/v1/current/36.06/114.80') {
        return {
          status: 200,
          payload: {
            validTime: new Date(curNow).toISOString(),
            temperature: { value: 19.5 },
            feelsLike: { value: 19.0 },
            humidity: 86,
            pressure: { value: 1012 },
            cloudCover: 92,
            precipitation: { amount: { value: 0.6 } },
            wind: { speed: { value: 3.1, unit: 'm/s' }, direction: { degree: 110 } },
            condition: { code: '305', text: '小雨' },
          },
        };
      }
      if (u.pathname === '/v7/minutely/5m' && u.searchParams.get('location') === '114.80,36.06') {
        return {
          status: 200,
          payload: {
            code: '200',
            summary: '未来两小时有小雨',
            minutely: Array.from({ length: 24 }, (_, idx) => ({
              fxTime: new Date(curNow + idx * 5 * 60_000).toISOString(),
              precip: idx < 6 ? '0.45' : '0.0',
            })),
          },
        };
      }
      return null;
    },
  });

  try {
    // 1. /api/health 策略报告精确对齐 S1–S4 新值
    assert.deepEqual(hNormal.health.qwCachePolicy, {
      obs: { gridDeg: 0.01, ttlMin: 3, manualFreshFloorSec: 30 },
      minutely: {
        gridDeg: 0.01,
        activeTtlMin: 3,
        ecoTtlMin: 6,
        manualFreshFloorSec: 30,
        ecoSkipEnabled: false,
        ecoSkipMode: 'throttle_only',
      },
      hourly: { gridDeg: 0.01, ttlMin: 10, manualFreshFloorSec: 60 },
      daily: { gridDeg: 0.15, ttlMin: 120, manualFreshFloorSec: 180 },
      alert: { gridDeg: 0.05, activeTtlMin: 3, wetTtlMin: 4, ecoTtlMin: 6, manualFreshFloorSec: 60 },
      aqi: { gridDeg: 0.2, ttlMin: 30, manualFreshFloorSec: 180 },
    });

    // 2. 网格 A：全部处于新 TTL 之内 → 零上游请求
    const rA = await httpGetJson(hNormal.port, '/api/qweather?lat=30.27&lon=120.16');
    assert.equal(rA.status, 200);
    assert.equal(rA.json.cached, true);
    assert.equal(hNormal.hits.length, 0);

    // 3. 网格 B：晴天 minutely(7m>6m)、alert(7m>6m)、hourly(11m>10m)、daily(130m>120m)、aqi(35m>30m) 精准过期回源，obs(2m<3m) 保持命中
    hNormal.hits.length = 0;
    const rB = await httpGetJson(hNormal.port, '/api/qweather?lat=31.23&lon=121.47');
    assert.equal(rB.status, 200);
    assert.equal(rB.json.cached, false);
    assert.equal(rB.json.obs.temp, 19.2, 'obs 仅 2m 未过期不得误回源');
    assert.equal(hNormal.hits.filter((p) => p === '/v7/minutely/5m').length, 1, '晴天 minutely 7m 须超新 6m TTL 回源');
    assert.equal(hNormal.hits.filter((p) => p.startsWith('/weatheralert/')).length, 1, '晴天 alert 7m 须超新 6m TTL 回源');
    assert.equal(hNormal.hits.filter((p) => p.startsWith('/weather/v1/hourly/')).length, 1, 'hourly 11m 须超新 10m TTL 回源');
    assert.equal(hNormal.hits.filter((p) => p === '/v7/weather/15d').length, 1, 'daily 130m 须超新 120m TTL 回源');
    assert.equal(hNormal.hits.filter((p) => p.startsWith('/airquality/')).length, 1, 'aqi 35m 须超新 30m TTL 回源');
    assert.equal(hNormal.hits.filter((p) => p.startsWith('/weather/v1/current/')).length, 0);

    // 4. 网格 C：雨天 minutely(4m>3m) 与阴雨 alert(5m>4m) 精准回源
    hNormal.hits.length = 0;
    const rC = await httpGetJson(hNormal.port, '/api/qweather?lat=32.06&lon=118.80');
    assert.equal(rC.status, 200);
    assert.equal(rC.json.cached, false);
    assert.equal(hNormal.hits.filter((p) => p === '/v7/minutely/5m').length, 1, '雨天 minutely 4m 须超新 3m TTL 回源');
    assert.equal(hNormal.hits.filter((p) => p.startsWith('/weatheralert/')).length, 1, '阴雨 alert 5m 须超新 4m TTL 回源');
    assert.equal(hNormal.hits.length, 2);

    // 5. 网格 D：有活跃预警 alert(4m>3m) 精准回源
    hNormal.hits.length = 0;
    const rD = await httpGetJson(hNormal.port, '/api/qweather?lat=33.06&lon=117.80');
    assert.equal(rD.status, 200);
    assert.equal(rD.json.cached, false);
    assert.equal(hNormal.hits.filter((p) => p.startsWith('/weatheralert/')).length, 1, '有警态 alert 4m 须超新 3m TTL 回源');
    assert.equal(hNormal.hits.length, 1);

    // 6. 网格 E：70s 缓存携带 fresh=1 → 穿透 obs(30s)、minutely(30s)、hourly(60s)、alert(60s)，继续缓存 daily(180s)、aqi(180s)
    hNormal.hits.length = 0;
    const rE = await httpGetJson(hNormal.port, '/api/qweather?lat=34.06&lon=116.80&fresh=1');
    assert.equal(rE.status, 200);
    assert.equal(rE.json.cached, false);
    assert.equal(hNormal.hits.filter((p) => p.startsWith('/weather/v1/current/')).length, 1);
    assert.equal(hNormal.hits.filter((p) => p === '/v7/minutely/5m').length, 1);
    assert.equal(hNormal.hits.filter((p) => p.startsWith('/weather/v1/hourly/')).length, 1, 'hourly 70s fresh=1 须穿透新 60s 软冷');
    assert.equal(hNormal.hits.filter((p) => p.startsWith('/weatheralert/')).length, 1, 'alert 70s fresh=1 须穿透新 60s 软冷');
    assert.equal(hNormal.hits.filter((p) => p === '/v7/weather/15d').length, 0, 'daily 70s 须受新 180s 软冷保护');
    assert.equal(hNormal.hits.filter((p) => p.startsWith('/airquality/')).length, 0, 'aqi 70s 须受新 180s 软冷保护');

    // 7. 网格 F：daily & aqi 200s (>180s/<300s) 携带 fresh=1 精准穿透 2 路，其余 10s 新鲜层全保留
    hNormal.hits.length = 0;
    const rF = await httpGetJson(hNormal.port, '/api/qweather?lat=35.06&lon=115.80&fresh=1');
    assert.equal(rF.status, 200);
    assert.equal(rF.json.cached, false);
    assert.equal(hNormal.hits.filter((p) => p === '/v7/weather/15d').length, 1, 'daily 200s fresh=1 须穿透新 3m 软冷');
    assert.equal(hNormal.hits.filter((p) => p.startsWith('/airquality/')).length, 1, 'aqi 200s fresh=1 须穿透新 3m 软冷');
    assert.equal(hNormal.hits.length, 2);

    // 8. 网格 G：初雨破锁实测（普通请求不带 fresh=1，4m 旧零回波晴天雷达 + 突发转雨 obs → 自动重拉最新雨带回波）
    hNormal.hits.length = 0;
    const rG = await httpGetJson(hNormal.port, '/api/qweather?lat=36.06&lon=114.80');
    assert.equal(rG.status, 200);
    assert.equal(rG.json.cached, false);
    assert.equal(rG.json.obs.precip, 0.6);
    assert.equal(hNormal.hits.filter((p) => p.startsWith('/weather/v1/current/')).length, 1);
    assert.equal(
      hNormal.hits.filter((p) => p === '/v7/minutely/5m').length,
      1,
      '初雨突发时必须作废 >3m 的晴天零回波雷达缓存并联动重拉 1km 真雷达'
    );
    assert.ok(
      rG.json.minutely?.points?.[0]?.precip >= 0.4,
      '联动重拉后必须返回最新雨带回波而非沿用旧零回波'
    );
  } finally {
    await hNormal.close();
  }

  // 9. throttle 节流态护栏实测：1450 次下 90s 旧缓存带 fresh=1 严禁穿透
  const hThrottle = await spawnIsolatedProxy({
    caseName: 'throttle-guard-fresh-blocked',
    qwCalls: 1450,
    seededCaches: {
      obs: [['30.27,120.16', { ts: now - 90_000, val: makeSeedObs(17.7) }]],
      minutely: [['30.27,120.16', { ts: now - 90_000, val: buildZeroMinutely(now) }]],
      hourly: [['30.27,120.16', { ts: now - 90_000, val: buildSeededHourly(now, false) }]],
      daily: [['30.30,120.15', { ts: now - 90_000, val: buildSeededDaily(now) }]],
      alert: [['30.25,120.15', { ts: now - 90_000, val: [] }]],
      aqi: [['30.20,120.20', { ts: now - 90_000, val: { cnAqi: 30, category: '优', source: 'qweather' } }]],
    },
  });

  try {
    const rT = await httpGetJson(hThrottle.port, '/api/qweather?lat=30.27&lon=120.16&fresh=1');
    assert.equal(rT.status, 200);
    assert.equal(rT.json.cached, true, 'throttle 态下 fresh=1 必须被拦截不穿透');
    assert.equal(rT.json.gridMeta?.quotaMode, 'throttle');
    assert.equal(rT.json.obs.temp, 17.7);
    assert.equal(hThrottle.hits.length, 0);
  } finally {
    await hThrottle.close();
  }
});

test('R3: 静态源码契约校验 App.tsx 三处抽屉刷旧、客户端刷新策略引用与 Android 小组件 30m UPDATE/manual_fresh 契约', () => {
  const appSrc = fs.readFileSync(path.join(ROOT, 'src', 'App.tsx'), 'utf8');
  const openCitiesMatches = [...appSrc.matchAll(/onOpenCities=\{([^}]+)\}/g)].map((m) => m[1].trim());
  assert.equal(openCitiesMatches.length, 3, 'App.tsx 首页/15天/40天应共有 3 处 onOpenCities 绑定');
  assert.ok(
    openCitiesMatches.every((expr) => expr === 'handleOpenCities'),
    `三处 onOpenCities 必须全部经由 handleOpenCities 触发刷旧，实际: ${openCitiesMatches.join(', ')}`
  );

  const weatherApiSrc = fs.readFileSync(path.join(ROOT, 'src', 'services', 'weatherApi.ts'), 'utf8');
  assert.match(weatherApiSrc, /CLIENT_TTL_MAIN_MS/, 'weatherApi.ts 必须引用 CLIENT_TTL_MAIN_MS');

  const hookSrc = fs.readFileSync(path.join(ROOT, 'src', 'hooks', 'useAppState.ts'), 'utf8');
  assert.match(hookSrc, /CLIENT_NON_FORCE_LOCK_MS/, 'useAppState.ts 必须引用 CLIENT_NON_FORCE_LOCK_MS');
  assert.match(hookSrc, /CLIENT_RESUME_COOLDOWN_MS/, 'useAppState.ts 必须引用 CLIENT_RESUME_COOLDOWN_MS');
  assert.match(hookSrc, /CLIENT_RESUME_NEIGHBOR_DELAY_MS/, 'useAppState.ts 必须引用 CLIENT_RESUME_NEIGHBOR_DELAY_MS');
  assert.match(hookSrc, /resolveForegroundPollIntervalMs/, 'useAppState.ts 必须使用 resolveForegroundPollIntervalMs');
  assert.match(hookSrc, /addEventListener\(['"]focus['"]/, 'useAppState.ts 必须监听 window focus 事件');

  const workerSrc = fs.readFileSync(
    path.join(ROOT, 'android/app/src/main/java/com/mykkai/heguangweather/widget/WidgetRefreshWorker.java'),
    'utf8'
  );
  assert.match(
    workerSrc,
    /new\s+PeriodicWorkRequest\.Builder\s*\(\s*WidgetRefreshWorker\.class\s*,\s*30\s*,\s*TimeUnit\.MINUTES\s*\)/,
    'WidgetRefreshWorker 周期必须为 30 分钟'
  );
  assert.match(
    workerSrc,
    /ExistingPeriodicWorkPolicy\.UPDATE/,
    'WidgetRefreshWorker 周期入队策略必须为 ExistingPeriodicWorkPolicy.UPDATE'
  );
  assert.match(workerSrc, /manual_fresh/, 'WidgetRefreshWorker 必须读取 manual_fresh 输入参数');
  assert.match(workerSrc, /&fresh=1/, 'WidgetRefreshWorker 必须在 manual_fresh 为真时追加 &fresh=1');
  assert.doesNotMatch(
    workerSrc,
    /PeriodicWorkRequest[\s\S]{0,200}manual_fresh/,
    '周期任务严禁携带 manual_fresh'
  );

  const provider4x2Src = fs.readFileSync(
    path.join(ROOT, 'android/app/src/main/java/com/mykkai/heguangweather/widget/HeguangWidget4x2Provider.java'),
    'utf8'
  );
  assert.match(
    provider4x2Src,
    /enqueueImmediateRefresh\s*\(\s*context\s*,\s*true\s*\)/,
    '4x2 手刷按钮必须调用 enqueueImmediateRefresh(context, true)'
  );

  const xml2x2 = fs.readFileSync(
    path.join(ROOT, 'android/app/src/main/res/xml/heguang_widget_2x2_info.xml'),
    'utf8'
  );
  const xml4x2 = fs.readFileSync(
    path.join(ROOT, 'android/app/src/main/res/xml/heguang_widget_4x2_info.xml'),
    'utf8'
  );
  assert.match(xml2x2, /android:updatePeriodMillis="1800000"/, '2x2 widget XML updatePeriodMillis 必须为 1800000');
  assert.match(xml4x2, /android:updatePeriodMillis="1800000"/, '4x2 widget XML updatePeriodMillis 必须为 1800000');
});
