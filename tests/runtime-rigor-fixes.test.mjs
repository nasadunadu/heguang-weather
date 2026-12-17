import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.env.HEGUANG_TEST_DIST;
if (!DIST) {
  throw new Error('HEGUANG_TEST_DIST missing — please run via `npm test`');
}

const TMP_BASE = path.join(os.tmpdir(), 'heguang-rigor-fixes-suite');
const PROXY_FILE_URL = pathToFileURL(path.join(ROOT, 'server', 'regeo-proxy.mjs')).href;
const BJ_OFFSET_MS = 8 * 3600_000;
const DAY_MS = 86_400_000;

function computeBjDayKey(tsMs = Date.now()) {
  return new Date(tsMs + BJ_OFFSET_MS).toISOString().slice(0, 10);
}

function buildQwDailyFixture(baseMs, count = 15) {
  return Array.from({ length: count }, (_, i) => ({
    fxDate: computeBjDayKey(baseMs + i * DAY_MS),
    tempMax: String(18 + (i % 4)),
    tempMin: String(8 + (i % 3)),
    iconDay: '101',
    iconNight: '151',
    precip: '0.0',
    windSpeedDay: '10',
    wind360Day: '90',
    uvIndex: '4',
    humidity: '56',
  }));
}

function buildSeededDailyList(baseMs, count = 15) {
  return Array.from({ length: count }, (_, i) => ({
    date: computeBjDayKey(baseMs + i * DAY_MS),
    tmax: 17,
    tmin: 7,
    code: 2,
    nightCode: 2,
    precip: 0,
    prob: 12,
    windMax: 10,
    windDir: 90,
    uvMax: 4,
    humidity: 55,
    sunrise: '',
    sunset: '',
  }));
}

function httpGetJson(port, pathname) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: pathname,
        method: 'GET',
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

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function createIsolatedProxyHarness({
  caseTag,
  qwCalls = 0,
  caiyunCalls = 0,
  enableCaiyun = false,
  seededCaches = {},
  fetchHandler,
}) {
  const caseDir = path.join(TMP_BASE, caseTag);
  const statsDir = path.join(caseDir, 'stats');
  fs.mkdirSync(statsDir, { recursive: true });

  const now = Date.now();
  const todayBj = computeBjDayKey(now);
  const feishuPath = path.join(caseDir, 'feishu-alert.json');
  const caiyunPath = path.join(caseDir, 'caiyun-secret.json');
  const cachePath = path.join(statsDir, 'qw-cache.json');

  fs.writeFileSync(
    path.join(statsDir, 'qw-quota.json'),
    JSON.stringify({ day: todayBj, calls: qwCalls, caiyunCalls, alerts: {} }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(statsDir, 'api-uv-state.json'),
    JSON.stringify({ version: 1, day: todayBj, reqs: 0, ipHashes: [], devHashes: [], platDevs: {} }),
    'utf8'
  );
  fs.writeFileSync(feishuPath, '{}', 'utf8');
  fs.writeFileSync(
    caiyunPath,
    enableCaiyun
      ? JSON.stringify({ appKey: 'mock-cy-key', appSecret: 'mock-cy-secret', authMode: 'v3_signature' })
      : '{}',
    'utf8'
  );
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
    throw new Error(`Unexpected outbound fetch in unit test: ${u.hostname}`);
  };

  const proxy = await import(`${PROXY_FILE_URL}?case=${encodeURIComponent(caseTag)}_${now}`);
  proxy.loadQwCacheSnapshotSync(cachePath);
  const server = proxy.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  const close = async () => {
    globalThis.fetch = origFetch;
    await new Promise((resolve) => server.close(resolve));
  };

  return { proxy, port, statsDir, cachePath, close };
}

test('修复项 1: 预警上游失败禁止写入空数组负缓存，有旧有效预警时优先回退，上游正常无预警照常缓存 []', async () => {
  const now = Date.now();
  let alertMode = 'http_503';
  let alertHits = 0;

  const mockStandardQw = (u) => {
    const curNow = Date.now();
    if (u.pathname.startsWith('/weather/v1/current/')) {
      return jsonResponse(200, {
        validTime: new Date(curNow).toISOString(),
        temperature: { value: 16.4 },
        feelsLike: { value: 15.8 },
        humidity: 60,
        pressure: { value: 1015 },
        cloudCover: 30,
        precipitation: { amount: { value: 0 } },
        wind: { speed: { value: 2.5, unit: 'm/s' }, direction: { degree: 90 } },
        condition: { code: '101', text: '多云' },
      });
    }
    if (u.pathname === '/v7/minutely/5m') {
      return jsonResponse(200, {
        code: '200',
        summary: '未来两小时无明显降水',
        minutely: Array.from({ length: 24 }, (_, idx) => ({
          fxTime: new Date(curNow + idx * 5 * 60_000).toISOString(),
          precip: '0.0',
        })),
      });
    }
    if (u.pathname.startsWith('/weather/v1/hourly/')) {
      return jsonResponse(200, {
        hours: Array.from({ length: 24 }, (_, idx) => ({
          forecastTime: new Date(curNow + (idx + 9) * 3600_000).toISOString(),
          temperature: { value: 15 + (idx % 4) },
          humidity: 58,
          wind: { speed: { value: 2.2, unit: 'm/s' }, direction: { degree: 90 } },
          precipitation: { probability: 5, amount: { value: 0 } },
          condition: { code: '101', text: '多云' },
        })),
      });
    }
    if (u.pathname === '/v7/weather/15d') {
      return jsonResponse(200, { code: '200', daily: buildQwDailyFixture(curNow, 15) });
    }
    if (u.pathname.startsWith('/airquality/v1/current/')) {
      return jsonResponse(200, {
        indexes: [{ code: 'cn-mee', aqi: 36, category: '优' }],
        pollutants: [],
      });
    }
    if (u.pathname.startsWith('/weatheralert/v1/current/')) {
      alertHits += 1;
      if (alertMode === 'http_503') {
        return jsonResponse(503, { error: { status: 503, title: 'Service Unavailable' } });
      }
      if (alertMode === 'biz_error_200') {
        return jsonResponse(200, { code: '500', error: { status: 500, title: 'Upstream Error' } });
      }
      if (alertMode === 'throw_timeout') {
        throw new Error('AbortError: alert upstream timed out');
      }
      if (alertMode === 'ok_active') {
        return jsonResponse(200, {
          metadata: { zeroResult: false },
          alerts: [
            {
              id: 'rainstorm-orange-1',
              headline: '暴雨橙色预警',
              color: { code: 'orange' },
              eventType: { name: '暴雨' },
              description: '强降水即将影响本网格',
              issuedTime: new Date(curNow - 10 * 60_000).toISOString(),
              expireTime: new Date(curNow + 2 * 3600_000).toISOString(),
            },
          ],
        });
      }
      if (alertMode === 'ok_empty') {
        return jsonResponse(200, { metadata: { zeroResult: true } });
      }
    }
    return jsonResponse(404, { error: 'not_found' });
  };

  // 1A. 冷缓存下上游报错（HTTP 503 / 200 业务错误 / 网络超时）：降级返回 []，绝不写入 qwAlertCache；恢复后下次立即重试拿到真预警
  const h1 = await createIsolatedProxyHarness({
    caseTag: 'fix1-cold-fail',
    qwCalls: 0,
    fetchHandler: async (u) => mockStandardQw(u),
  });
  try {
    const rFail503 = await httpGetJson(h1.port, '/api/qweather?lat=30.2741&lon=120.1551');
    assert.equal(rFail503.status, 200);
    assert.equal(rFail503.json.available, true);
    assert.deepEqual(rFail503.json.alerts, []);
    assert.equal(alertHits, 1);

    const dumpAfter503 = path.join(h1.statsDir, 'dump-after-503.json');
    h1.proxy.saveQwCacheSnapshotSync(dumpAfter503);
    const snap503 = JSON.parse(fs.readFileSync(dumpAfter503, 'utf8'));
    assert.equal(
      snap503.caches.alert.length,
      0,
      '预警上游 HTTP 503 失败时严禁把 [] 写入 qwAlertCache 负缓存'
    );

    alertMode = 'biz_error_200';
    const rFailBiz = await httpGetJson(h1.port, '/api/qweather?lat=30.2741&lon=120.1551');
    assert.deepEqual(rFailBiz.json.alerts, []);
    assert.equal(alertHits, 2, '前次未落负缓存，下一次请求必须立即重试预警接口');

    alertMode = 'throw_timeout';
    const rFailThrow = await httpGetJson(h1.port, '/api/qweather?lat=30.2741&lon=120.1551');
    assert.deepEqual(rFailThrow.json.alerts, []);
    assert.equal(alertHits, 3);

    const dumpAfterThrow = path.join(h1.statsDir, 'dump-after-throw.json');
    h1.proxy.saveQwCacheSnapshotSync(dumpAfterThrow);
    const snapThrow = JSON.parse(fs.readFileSync(dumpAfterThrow, 'utf8'));
    assert.equal(snapThrow.caches.alert.length, 0, '业务异常与超时抛错后 qwAlertCache 仍须保持为空');

    // 上游恢复：无需客户端带 fresh=1，下一次常规请求立即重拉并成功缓存活跃预警
    alertMode = 'ok_active';
    const rRecovered = await httpGetJson(h1.port, '/api/qweather?lat=30.2741&lon=120.1551');
    assert.equal(alertHits, 4);
    assert.deepEqual(
      rRecovered.json.alerts.map((a) => a.id),
      ['rainstorm-orange-1'],
      '上游恢复后下一次请求必须立刻拿到活跃预警而非被空数组负缓存吞掉'
    );

    // 紧接着再请求应命中新鲜预警缓存，不再穿透上游
    const rCachedActive = await httpGetJson(h1.port, '/api/qweather?lat=30.2741&lon=120.1551');
    assert.equal(rCachedActive.json.cached, true);
    assert.deepEqual(rCachedActive.json.alerts.map((a) => a.id), ['rainstorm-orange-1']);
    assert.equal(alertHits, 4);
  } finally {
    await h1.close();
  }

  // 1B. 已有尚未硬过期（6 分钟前写入，超 5 分钟软 TTL 但未超 20 分钟硬过期）的旧活跃预警时：上游失败必须回退旧有效预警且不覆写缓存
  const staleSeedTs = now - 6 * 60_000;
  alertMode = 'http_503';
  alertHits = 0;
  const h2 = await createIsolatedProxyHarness({
    caseTag: 'fix1-stale-fallback',
    qwCalls: 0,
    seededCaches: {
      alert: [
        [
          '30.25,120.15',
          {
            ts: staleSeedTs,
            val: [
              {
                id: 'gale-yellow-valid',
                title: '大风黄色预警',
                level: 'yellow',
                typeName: '大风',
                text: '阵风较大请注意防范',
                pubTime: new Date(now - 30 * 60_000).toISOString(),
                expireTime: new Date(now + 90 * 60_000).toISOString(),
              },
              {
                id: 'frost-blue-expired',
                title: '霜冻蓝色预警',
                level: 'blue',
                typeName: '霜冻',
                text: '已过有效期应被过滤',
                pubTime: new Date(now - 4 * 3600_000).toISOString(),
                expireTime: new Date(now - 60_000).toISOString(),
              },
            ],
          },
        ],
      ],
    },
    fetchHandler: async (u) => mockStandardQw(u),
  });
  try {
    const rFallback = await httpGetJson(h2.port, '/api/qweather?lat=30.2741&lon=120.1551');
    assert.equal(alertHits, 1);
    assert.deepEqual(
      rFallback.json.alerts.map((a) => a.id),
      ['gale-yellow-valid'],
      '上游失败且存在未硬过期旧预警时，必须过滤失效项后回退旧有效预警'
    );

    const dumpFallback = path.join(h2.statsDir, 'dump-fallback.json');
    h2.proxy.saveQwCacheSnapshotSync(dumpFallback);
    const snapFb = JSON.parse(fs.readFileSync(dumpFallback, 'utf8'));
    assert.equal(snapFb.caches.alert.length, 1, '回退时不得删除或用 [] 覆写旧有效预警缓存');
    assert.equal(snapFb.caches.alert[0][1].ts, staleSeedTs, '旧预警缓存时间戳不得被失败请求刷新');

    // 上游正常返回「当前无活跃预警」时，照常缓存 [] 省配额
    alertMode = 'ok_empty';
    const rNormalEmpty = await httpGetJson(h2.port, '/api/qweather?lat=30.2741&lon=120.1551');
    assert.equal(alertHits, 2);
    assert.deepEqual(rNormalEmpty.json.alerts, []);

    const rHitEmpty = await httpGetJson(h2.port, '/api/qweather?lat=30.2741&lon=120.1551');
    assert.equal(rHitEmpty.json.cached, true);
    assert.deepEqual(rHitEmpty.json.alerts, []);
    assert.equal(alertHits, 2, '上游正常无预警缓存 [] 后应正常命中缓存省配额');

    // 直接校验纯解析函数 parseQwAlertResponse 对各类正常/异常载荷的严格区分
    assert.equal(h2.proxy.parseQwAlertResponse(null).ok, false);
    assert.equal(h2.proxy.parseQwAlertResponse({}).ok, false);
    assert.equal(h2.proxy.parseQwAlertResponse({ error: { status: 500 } }).ok, false);
    assert.equal(h2.proxy.parseQwAlertResponse({ code: '429' }).ok, false);
    assert.deepEqual(h2.proxy.parseQwAlertResponse({ alerts: [] }), { ok: true, alerts: [] });
    assert.deepEqual(h2.proxy.parseQwAlertResponse({ metadata: { zeroResult: true } }), {
      ok: true,
      alerts: [],
    });
    assert.deepEqual(h2.proxy.parseQwAlertResponse({ code: '204' }), { ok: true, alerts: [] });
  } finally {
    await h2.close();
  }
});

test('修复项 2: guarded 彩云接力态支持受 30s 冷却地板保护的 fresh=1 手刷穿透，throttle 节流态保持原省流保护', async () => {
  const now = Date.now();
  const age45s = now - 45_000;
  let qwUpstreamHits = 0;
  let caiyunUpstreamHits = 0;

  // 2A. guarded 态（calls=1550）+ 彩云 1km 接力：45s 旧缓存自动请求命中缓存，fresh=1 穿透刷新彩云，连刷受 30s 地板拦截
  const hGuarded = await createIsolatedProxyHarness({
    caseTag: 'fix2-guarded-caiyun',
    qwCalls: 1550,
    enableCaiyun: true,
    seededCaches: {
      daily: [['30.30,120.15', { ts: age45s, val: buildSeededDailyList(now, 15) }]],
      aqi: [['30.20,120.20', { ts: age45s, val: { cnAqi: 33, category: '优', source: 'qweather' } }]],
      caiyun: [
        [
          '30.27,120.16',
          {
            ts: age45s,
            val: {
              obs: {
                temp: 13.2,
                apparent: 12.5,
                humidity: 60,
                windSpeed: 8,
                windGust: null,
                windDir: 90,
                pressure: 1016,
                cloud: 25,
                precip: 0,
                wmoCode: 2,
                text: '多云',
                obsTime: '',
                resolutionKm: 1,
              },
              hourly24: [],
              daily15: buildSeededDailyList(now, 7),
              alerts: [],
              aqi: { cnAqi: 33, category: '优', source: 'caiyun' },
            },
          },
        ],
      ],
    },
    fetchHandler: async (u) => {
      if (u.hostname === 'mock.qweather.local') {
        qwUpstreamHits += 1;
        return jsonResponse(500, { error: 'should_not_call_qweather_in_guarded' });
      }
      if (u.hostname === 'api.caiyunapp.com') {
        caiyunUpstreamHits += 1;
        return jsonResponse(200, {
          status: 'ok',
          result: {
            realtime: {
              status: 'ok',
              temperature: 22.8,
              apparent_temperature: 22.1,
              skycon: 'CLEAR_DAY',
              humidity: 0.48,
              wind: { speed: 9.6, direction: 120 },
              pressure: 1014.2,
              precipitation: { local: { status: 'ok', intensity: 0 } },
              cloudrate: 0.15,
              air_quality: { aqi: { chn: 29 }, description: { chn: '优' } },
            },
          },
        });
      }
      return jsonResponse(404, {});
    },
  });

  try {
    // 非手刷自动请求：命中 10min 彩云缓存（13.2°C），零上游消耗
    const rAuto = await httpGetJson(hGuarded.port, '/api/qweather?lat=30.2741&lon=120.1551');
    assert.equal(rAuto.status, 200);
    assert.equal(rAuto.json.available, true);
    assert.equal(rAuto.json.cached, true);
    assert.equal(rAuto.json.obs.temp, 13.2);
    assert.equal(caiyunUpstreamHits, 0);
    assert.equal(qwUpstreamHits, 0);

    // 45s (>30s 冷却地板) 携带 fresh=1 手刷：在 guarded 彩云接力态必须穿透刷新至 22.8°C，且零和风请求
    const rFreshPenetrate = await httpGetJson(
      hGuarded.port,
      '/api/qweather?lat=30.2741&lon=120.1551&fresh=1'
    );
    assert.equal(rFreshPenetrate.status, 200);
    assert.equal(rFreshPenetrate.json.available, true);
    assert.equal(
      rFreshPenetrate.json.cached,
      false,
      'guarded 彩云接力态下超过 30s 冷却地板的 fresh=1 手刷必须穿透缓存'
    );
    assert.equal(rFreshPenetrate.json.obs.temp, 22.8);
    assert.equal(rFreshPenetrate.json.gridMeta?.provider, 'caiyun');
    assert.equal(rFreshPenetrate.json.gridMeta?.quotaMode, 'guarded');
    assert.equal(caiyunUpstreamHits, 1);
    assert.equal(qwUpstreamHits, 0);

    // 紧接着 (<30s 冷却地板内) 再次连刷 fresh=1：必须被 30s 最短冷却地板严格拦住，防打爆彩云配额
    const rCooldownHit = await httpGetJson(
      hGuarded.port,
      '/api/qweather?lat=30.2741&lon=120.1551&fresh=1'
    );
    assert.equal(rCooldownHit.status, 200);
    assert.equal(rCooldownHit.json.cached, true, '30s 冷却地板内连续 fresh=1 必须命中缓存保护彩云配额');
    assert.equal(rCooldownHit.json.obs.temp, 22.8);
    assert.equal(caiyunUpstreamHits, 1);
    assert.equal(qwUpstreamHits, 0);
  } finally {
    await hGuarded.close();
  }

  // 2B. throttle 态（1400~1549）保持原省流保护设计不变：90s 旧和风缓存即使带 fresh=1 也不穿透
  const age90s = now - 90_000;
  let throttleQwHits = 0;
  const hThrottle = await createIsolatedProxyHarness({
    caseTag: 'fix2-throttle-preserve',
    qwCalls: 1450,
    enableCaiyun: true,
    seededCaches: {
      obs: [
        [
          '30.27,120.16',
          {
            ts: age90s,
            val: {
              temp: 15.1,
              apparent: 14.5,
              humidity: 55,
              windSpeed: 7,
              windGust: null,
              windDir: 90,
              pressure: 1017,
              cloud: 20,
              precip: 0,
              wmoCode: 2,
              text: '多云',
              obsTime: '',
              resolutionKm: 1,
            },
          },
        ],
      ],
      minutely: [
        [
          '30.27,120.16',
          {
            ts: age90s,
            val: {
              summary: '无降水',
              points: Array.from({ length: 24 }, (_, idx) => ({
                fxTime: new Date(now + idx * 5 * 60_000).toISOString(),
                precip: 0,
              })),
              source: 'qweather',
            },
          },
        ],
      ],
      hourly: [
        [
          '30.27,120.16',
          {
            ts: age90s,
            val: [
              {
                time: new Date(now + 9 * 3600_000).toISOString().slice(0, 16),
                temp: 15,
                humidity: 55,
                wind: 7,
                windDir: 90,
                precip: 0,
                prob: 0,
                wmoCode: 2,
                text: '多云',
              },
            ],
          },
        ],
      ],
      daily: [['30.30,120.15', { ts: age90s, val: buildSeededDailyList(now, 15) }]],
      alert: [['30.25,120.15', { ts: age90s, val: [] }]],
      aqi: [['30.20,120.20', { ts: age90s, val: { cnAqi: 30, category: '优', source: 'qweather' } }]],
    },
    fetchHandler: async () => {
      throttleQwHits += 1;
      return jsonResponse(500, {});
    },
  });

  try {
    const rThrottleFresh = await httpGetJson(
      hThrottle.port,
      '/api/qweather?lat=30.2741&lon=120.1551&fresh=1'
    );
    assert.equal(rThrottleFresh.status, 200);
    assert.equal(rThrottleFresh.json.cached, true, 'throttle 区间必须维持省流保护不放行 fresh=1 软冷穿透');
    assert.equal(rThrottleFresh.json.obs.temp, 15.1);
    assert.equal(rThrottleFresh.json.gridMeta?.quotaMode, 'throttle');
    assert.equal(throttleQwHits, 0);
  } finally {
    await hThrottle.close();
  }
});

test('修复项 3: CityDrawer 实况温度保鲜纯函数拦截多日前、超 3h 与跨北京自然日旧快照，静默刷新后立即恢复', async () => {
  const weatherApi = await import(pathToFileURL(path.join(DIST, 'services', 'weatherApi.js')).href);
  const drawerTempUrl = pathToFileURL(path.join(DIST, 'utils', 'cityDrawerTemp.js')).href;
  const drawerTempMod = await import(drawerTempUrl).catch(() => null);

  assert.equal(
    typeof drawerTempMod?.resolveCityDrawerTempDisplay,
    'function',
    '必须抽离支持注入 nowMs 的纯函数 resolveCityDrawerTempDisplay 守卫抽屉城市卡片实况温度'
  );

  const { resolveCityDrawerTempDisplay, CITY_DRAWER_LIVE_MAX_AGE_MS } = drawerTempMod;
  assert.equal(CITY_DRAWER_LIVE_MAX_AGE_MS, 3 * 3600_000);

  // 用纯整数算术锚定当前北京自然日起点与日间时刻（零日期/时分秒字面量）
  const bjDayFloorMs = Math.floor((Date.now() + BJ_OFFSET_MS) / DAY_MS) * DAY_MS - BJ_OFFSET_MS;
  const middayNowMs = bjDayFloorMs + 14 * 3600_000;
  const postMidnightNowMs = bjDayFloorMs + 45 * 60_000;

  const makeMockBundle = (updatedAtMs, currentTemp, startBaseMs = updatedAtMs, count = 15) => ({
    location: { id: 'cn-luoyang', name: '洛阳市', admin: '河南省', lat: 34.62, lon: 112.45 },
    timezone: 'Asia/Shanghai',
    elevation: 140,
    updatedAt: updatedAtMs,
    isLive: true,
    fromCache: true,
    current: {
      temp: currentTemp,
      apparent: currentTemp - 1,
      humidity: 50,
      windSpeed: 8,
      windGust: 12,
      windDir: 90,
      pressure: 1016,
      cloudCover: 20,
      precip: 0,
      code: 1,
      isDay: true,
    },
    daily16: Array.from({ length: count }, (_, idx) => ({
      date: computeBjDayKey(startBaseMs + idx * DAY_MS),
      tmax: idx === 3 ? 12 : 16,
      tmin: idx === 3 ? 4 : 6,
      appMax: 16,
      appMin: 6,
      code: 2,
      nightCode: 2,
      precip: 0,
      prob: 10,
      windMax: 9,
      windDir: 90,
      uvMax: 4,
      sunrise: '',
      sunset: '',
      aqiEstimate: 35,
      spreadMax: 1,
      fusedFromCount: 3,
    })),
    daily40: [],
  });

  // 1. 复现多日前（3 天前）旧缓存经 realignBundleDatesToToday 滚日后的真实暗坑：isLive=true 且 alignedToToday=true
  const threeDaysAgoMs = middayNowMs - 3 * DAY_MS;
  const raw3dBundle = makeMockBundle(threeDaysAgoMs, 29.4, threeDaysAgoMs, 15);
  const realigned3dBundle = weatherApi.realignBundleDatesToToday(raw3dBundle, new Date(middayNowMs));
  assert.equal(realigned3dBundle.isLive, true);
  assert.equal(weatherApi.isBundleAlignedToToday(realigned3dBundle, new Date(middayNowMs)), true);

  const stale3dView = resolveCityDrawerTempDisplay({
    bundle: realigned3dBundle,
    snapshot: null,
    nowMs: middayNowMs,
  });
  assert.equal(stale3dView.hasLiveTemp, false, '3 天前旧快照严禁作为当前实时温度展示');
  assert.equal(stale3dView.liveTemp, null);
  assert.equal(stale3dView.displayText.includes('29'), false, '展示文案严禁泄露 3 天前 29°C 旧实况数字');
  assert.equal(stale3dView.displayText, '4°~12°', '已对齐至今日的旧骨架应优雅回退展示今日预报高低温区间');

  // 2. 同自然日但采集时间已超 3 小时（3 小时 1 分钟前）：同样禁止冒充当前实时温度
  const over3hMs = middayNowMs - (3 * 3600_000 + 60_000);
  const over3hView = resolveCityDrawerTempDisplay({
    bundle: makeMockBundle(over3hMs, 24.2, middayNowMs, 15),
    snapshot: {
      temp: 24,
      apparent: 23,
      tmax: 16,
      tmin: 6,
      code: 1,
      isDay: true,
      windSpeed: 8,
      windDir: 90,
      humidity: 45,
      todayCode: 2,
      tomCode: 2,
      tomTmax: 15,
      tomTmin: 5,
      updatedAt: over3hMs,
    },
    nowMs: middayNowMs,
  });
  assert.equal(over3hView.hasLiveTemp, false, '同日超过 3 小时保鲜上限的旧实况必须拦截');
  assert.equal(over3hView.liveTemp, null);

  // 3. 跨北京时间自然日（仅 90 分钟前 < 3h，但采集于昨夜分界前，当前已过北京时间新自然日）：严禁沿用昨夜实况温度
  const preMidnightMs = bjDayFloorMs - 45 * 60_000;
  const crossDayBundle = weatherApi.realignBundleDatesToToday(
    makeMockBundle(preMidnightMs, 19.8, preMidnightMs, 15),
    new Date(postMidnightNowMs)
  );
  const crossDayView = resolveCityDrawerTempDisplay({
    bundle: crossDayBundle,
    snapshot: null,
    nowMs: postMidnightNowMs,
  });
  assert.equal(crossDayView.hasLiveTemp, false, '跨北京时间自然日且无今日新鲜实况时必须拦截昨夜旧温度');
  assert.equal(crossDayView.liveTemp, null);

  // 4. 无任何有效今日预报对齐缓存时：优雅回退占位 --°
  const emptyView = resolveCityDrawerTempDisplay({
    bundle: null,
    snapshot: null,
    nowMs: middayNowMs,
  });
  assert.equal(emptyView.hasLiveTemp, false);
  assert.equal(emptyView.liveTemp, null);
  assert.equal(emptyView.displayText, '--°');

  // 5. 同自然日且 <= 3 小时（40 分钟前）的有效实况：正常展示实时温度
  const fresh40mView = resolveCityDrawerTempDisplay({
    bundle: makeMockBundle(middayNowMs - 40 * 60_000, 11.6, middayNowMs, 15),
    snapshot: null,
    nowMs: middayNowMs,
  });
  assert.equal(fresh40mView.hasLiveTemp, true);
  assert.equal(fresh40mView.liveTemp, 12);
  assert.equal(fresh40mView.displayText, '12°C');

  // 6. 静默刷新返回后（updatedAt 更新至当前时刻）：立即切换为最新真实实况温度
  const refreshedBundle = makeMockBundle(middayNowMs, 7.8, middayNowMs, 15);
  const refreshedView = resolveCityDrawerTempDisplay({
    bundle: refreshedBundle,
    snapshot: null,
    nowMs: middayNowMs,
  });
  assert.equal(refreshedView.hasLiveTemp, true);
  assert.equal(refreshedView.liveTemp, 8);
  assert.equal(refreshedView.displayText, '8°C');

  // 7. 非实况占位假包（isLive=false，即使 updatedAt 为当前时刻）绝不伪装成真实温度或今日区间
  const syntheticView = resolveCityDrawerTempDisplay({
    bundle: { ...makeMockBundle(middayNowMs, 20, middayNowMs, 15), isLive: false },
    snapshot: null,
    nowMs: middayNowMs,
  });
  assert.equal(syntheticView.hasLiveTemp, false);
  assert.equal(syntheticView.liveTemp, null);
  assert.equal(syntheticView.displayText, '--°');
});
