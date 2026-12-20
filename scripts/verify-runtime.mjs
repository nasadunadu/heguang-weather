#!/usr/bin/env node
/**
 * 和光天气 · 零外部依赖一键 L4/L5 全链路实跑验收门禁（纯 Node 20 原生模块）
 * - Stage 1：顺序执行 npm run verify:release（版本同步、类型检查、生产构建、离线单测、代理语法、秘钥扫描）
 * - Stage 2：校验 dist 构建产物与六端版本真相源一致性 + 在空闲高端口与 os.tmpdir() 固定隔离目录拉起真实代理子进程，
 *            通过 Doctor 就绪探针与本地模拟上游实测 HTTP 守卫、埋点落盘、1km 网格缓存命中、过期预警剔除及 fresh=1 软冷穿透，
 *            最终在 finally 中仅对自身子进程发送 SIGTERM 并确认优雅退出（零外部配额消耗、零物理删文件）。
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP_ROOT = path.join(os.tmpdir(), 'heguang-verify-runtime');
const TMP_STATS_DIR = path.join(TMP_ROOT, 'stats');
const MOCK_PRELOAD_PATH = path.join(TMP_ROOT, 'mock-fetch.mjs');

const BROWSER_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';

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

function httpRequest({ port, pathname, method = 'GET', headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: pathname,
        method,
        headers,
        timeout: 4000,
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let json = null;
          if (raw) {
            try {
              json = JSON.parse(raw);
            } catch {
              json = null;
            }
          }
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            raw,
            json,
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error(`HTTP timeout on ${method} ${pathname}`));
    });
    req.on('error', reject);
    req.end();
  });
}

function getBjDayKey(tsMs = Date.now()) {
  return new Date(tsMs + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function buildDailyFixtures(baseMs = Date.now(), count = 15) {
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const date = getBjDayKey(baseMs + i * 24 * 3600 * 1000);
    out.push({
      fxDate: date,
      tempMax: String(18 + (i % 4)),
      tempMin: String(9 + (i % 3)),
      iconDay: '101',
      iconNight: '151',
      precip: '0.0',
      windSpeedDay: '12',
      wind360Day: '90',
      uvIndex: '5',
      humidity: '58',
    });
  }
  return out;
}

function buildSeededDailyPoints(baseMs = Date.now(), count = 15) {
  const out = [];
  for (let i = 0; i < count; i += 1) {
    out.push({
      date: getBjDayKey(baseMs + i * 24 * 3600 * 1000),
      tmax: 15,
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
    });
  }
  return out;
}

function verifyBuildAndVersionArtifacts() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const version = String(pkg.version || '').trim();
  assert.ok(version.length > 0, 'package.json version must be non-empty');

  const swSrc = fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');
  const swCache = swSrc.match(/const\s+CACHE_NAME\s*=\s*'([^']+)'/)?.[1] || '';
  assert.match(swCache, /^hgtc-shell-v\d+$/, 'public/sw.js CACHE_NAME must match hgtc-shell-vN');

  const ota = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'deploy', 'download-page', 'version.json'), 'utf8')
  );
  assert.equal(ota.version, version, 'OTA version.json version must match package.json');
  assert.ok(String(ota.apkUrl || '').includes(`v${version}`), 'OTA apkUrl must include current version');

  const gradle = fs.readFileSync(path.join(ROOT, 'android', 'app', 'build.gradle'), 'utf8');
  const gradleVer = gradle.match(/versionName\s+"([^"]+)"/)?.[1] || '';
  const gradleCode = Number(gradle.match(/versionCode\s+(\d+)/)?.[1] || 0);
  assert.equal(gradleVer, version, 'Android versionName must match package.json');
  assert.equal(Number(ota.versionCode), gradleCode, 'OTA versionCode must match Android versionCode');

  const distDir = path.join(ROOT, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const distSwPath = path.join(distDir, 'sw.js');
  const distThemeInitPath = path.join(distDir, 'theme-init.js');
  const distManifestPath = path.join(distDir, 'manifest.webmanifest');
  const distVerJsonPath = path.join(distDir, 'version.json');
  assert.ok(fs.existsSync(distIndexPath), 'dist/index.html must exist');
  assert.ok(fs.existsSync(distSwPath), 'dist/sw.js must exist');
  assert.ok(fs.existsSync(distThemeInitPath), 'dist/theme-init.js must exist');
  assert.ok(fs.statSync(distThemeInitPath).size > 0, 'dist/theme-init.js must be non-empty');
  assert.ok(fs.existsSync(distManifestPath), 'dist/manifest.webmanifest must exist');
  assert.ok(fs.existsSync(distVerJsonPath), 'dist/version.json must exist');

  const distVer = JSON.parse(fs.readFileSync(distVerJsonPath, 'utf8'));
  assert.equal(distVer.version, version, 'dist/version.json version must match package.json');
  assert.equal(distVer.swCache, swCache, 'dist/version.json swCache must match public/sw.js');
  assert.ok(
    typeof distVer.buildId === 'string' && distVer.buildId.startsWith(`${version}-${swCache}-`),
    'dist/version.json buildId must prefix with version and swCache'
  );

  const distSw = fs.readFileSync(distSwPath, 'utf8');
  assert.ok(distSw.includes(`'${swCache}'`), 'dist/sw.js must embed active CACHE_NAME');
  assert.ok(distSw.includes("'./theme-init.js'"), 'dist/sw.js PRECACHE_URLS must include ./theme-init.js');

  const distHtml = fs.readFileSync(distIndexPath, 'utf8');
  assert.ok(
    /<script\s+src="\.\/theme-init\.js"\s*><\/script>/.test(distHtml),
    'dist/index.html must load ./theme-init.js synchronously before stylesheets'
  );
  const inlineScripts = [...distHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(
    (m) => m[2].trim().length > 0
  );
  assert.equal(
    inlineScripts.length,
    0,
    'dist/index.html must contain zero inline <script> blocks to comply with script-src self CSP'
  );
  const assetRefs = [...distHtml.matchAll(/(?:src|href)="\.?\/(assets\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(assetRefs.length >= 2, 'dist/index.html must reference built JS and CSS assets');

  let jsBundleMatchedVersion = false;
  for (const rel of assetRefs) {
    const full = path.join(distDir, rel);
    assert.ok(fs.existsSync(full), `Referenced dist asset missing: ${rel}`);
    const stat = fs.statSync(full);
    assert.ok(stat.size > 0, `Referenced dist asset is empty: ${rel}`);
    if (rel.endsWith('.js')) {
      const content = fs.readFileSync(full, 'utf8');
      if (content.includes(version) && content.includes(swCache)) {
        jsBundleMatchedVersion = true;
      }
    }
  }
  assert.ok(
    jsBundleMatchedVersion,
    `Built JS bundle in dist/assets must embed version (${version}) and SW cache (${swCache})`
  );

  return { version, swCache, versionCode: gradleCode, assetCount: assetRefs.length };
}

function createLocalMockUpstream() {
  const hits = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    hits.push(url.pathname);
    const now = Date.now();

    const respond = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
    };

    if (url.pathname.startsWith('/weather/v1/current/')) {
      respond(200, {
        validTime: new Date(now).toISOString(),
        temperature: { value: 19.6 },
        feelsLike: { value: 18.9 },
        humidity: 62,
        pressure: { value: 1016.2 },
        cloudCover: 35,
        precipitation: { amount: { value: 0 } },
        wind: { speed: { value: 3.0, unit: 'm/s' }, direction: { degree: 110 } },
        condition: { code: '101', text: '多云' },
      });
      return;
    }

    if (url.pathname === '/v7/minutely/5m') {
      const points = Array.from({ length: 24 }, (_, idx) => ({
        fxTime: new Date(now + idx * 5 * 60 * 1000).toISOString(),
        precip: '0.0',
      }));
      respond(200, {
        code: '200',
        summary: '未来两小时无明显降水',
        minutely: points,
      });
      return;
    }

    if (url.pathname.startsWith('/weather/v1/hourly/')) {
      const hours = Array.from({ length: 24 }, (_, idx) => ({
        forecastTime: new Date(now + (idx + 9) * 3600 * 1000).toISOString(),
        temperature: { value: 18 + (idx % 5) },
        humidity: 60,
        wind: { speed: { value: 2.5, unit: 'm/s' }, direction: { degree: 100 } },
        precipitation: { probability: 10, amount: { value: 0 } },
        condition: { code: '101', text: '多云' },
      }));
      respond(200, { hours });
      return;
    }

    if (url.pathname === '/v7/weather/15d') {
      respond(200, { code: '200', daily: buildDailyFixtures(now, 15) });
      return;
    }

    if (url.pathname.startsWith('/weatheralert/v1/current/')) {
      respond(200, {
        alerts: [
          {
            id: 'expired-alert-1',
            headline: '已解除大风蓝色预警',
            color: { code: 'blue' },
            eventType: { name: '大风' },
            description: '该预警已到期，应由代理层实时过滤',
            issuedTime: new Date(now - 3 * 3600 * 1000).toISOString(),
            expireTime: new Date(now - 60 * 1000).toISOString(),
          },
          {
            id: 'active-alert-1',
            headline: '大风蓝色预警',
            color: { code: 'blue' },
            eventType: { name: '大风' },
            description: '请注意防范阵风影响',
            issuedTime: new Date(now - 15 * 60 * 1000).toISOString(),
            expireTime: new Date(now + 2 * 3600 * 1000).toISOString(),
          },
        ],
      });
      return;
    }

    if (url.pathname.startsWith('/airquality/v1/current/')) {
      respond(200, {
        indexes: [{ code: 'cn-mee', aqi: 38, category: '优' }],
        pollutants: [
          { code: 'pm2p5', concentration: { value: 16 } },
          { code: 'pm10', concentration: { value: 28 } },
          { code: 'o3', concentration: { value: 52 } },
          { code: 'no2', concentration: { value: 14 } },
        ],
      });
      return;
    }

    respond(404, { error: 'mock_route_not_found', path: url.pathname });
  });

  return { server, hits };
}

function prepareIsolatedTmpState() {
  fs.mkdirSync(TMP_STATS_DIR, { recursive: true });

  // 写入预加载拦截脚本：将 https://mock.qweather.local 重定向至本地模拟 HTTP 上游，并阻断任何意外公网出站请求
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
    '    throw new Error(`Blocked unexpected outbound fetch in verify:runtime -> ${u.hostname}`);',
    '  }',
    '  return origFetch(input, init);',
    '};',
    '',
  ].join('\n');
  fs.writeFileSync(MOCK_PRELOAD_PATH, preloadCode, 'utf8');

  const now = Date.now();
  const todayBj = getBjDayKey(now);
  const monthKey = todayBj.slice(0, 7);
  const softFreshSeedTs = now - 45 * 1000; // 45s：大于 30s 手刷软冷底线，小于 3min 常态 TTL

  // 固定单文件覆写（零物理删除操作），确保每次实跑初始态完全干净确定
  fs.writeFileSync(
    path.join(TMP_STATS_DIR, 'qw-quota.json'),
    JSON.stringify({ day: todayBj, calls: 0, caiyunCalls: 0, alerts: {} }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(TMP_STATS_DIR, 'api-uv-state.json'),
    JSON.stringify({ version: 1, day: todayBj, reqs: 0, ipHashes: [], devHashes: [], platDevs: {} }),
    'utf8'
  );
  fs.writeFileSync(path.join(TMP_STATS_DIR, `${monthKey}.jsonl`), '', 'utf8');
  fs.writeFileSync(path.join(TMP_ROOT, 'feishu-alert.json'), '{}', 'utf8');
  fs.writeFileSync(path.join(TMP_ROOT, 'caiyun-secret.json'), '{}', 'utf8');

  // 预置 1 个距今 45s 的上海网格缓存（31.23,121.47），用于零等待实测「自动请求命中缓存 vs fresh=1 穿透 30s 软冷底线」
  const seededSnapshot = {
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
      obs: [
        [
          '31.23,121.47',
          {
            ts: softFreshSeedTs,
            val: {
              temp: 11.5,
              apparent: 10.8,
              humidity: 58,
              windSpeed: 9,
              windGust: null,
              windDir: 90,
              pressure: 1018,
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
          '31.23,121.47',
          {
            ts: softFreshSeedTs,
            val: {
              summary: '预置缓存无降水',
              points: Array.from({ length: 24 }, (_, idx) => ({
                fxTime: new Date(now + idx * 5 * 60 * 1000).toISOString(),
                precip: 0,
              })),
              source: 'qweather',
            },
          },
        ],
      ],
      hourly: [
        [
          '31.23,121.47',
          {
            ts: softFreshSeedTs,
            val: [
              {
                time: new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 16),
                temp: 12,
                humidity: 60,
                wind: 8,
                windDir: 90,
                precip: 0,
                prob: 5,
                wmoCode: 2,
                text: '多云',
              },
            ],
          },
        ],
      ],
      daily: [['31.20,121.50', { ts: softFreshSeedTs, val: buildSeededDailyPoints(now, 15) }]],
      alert: [['31.25,121.45', { ts: softFreshSeedTs, val: [] }]],
      aqi: [['31.20,121.40', { ts: softFreshSeedTs, val: { cnAqi: 32, category: '优', source: 'qweather' } }]],
      caiyun: [],
    },
  };
  fs.writeFileSync(
    path.join(TMP_STATS_DIR, 'qw-cache.json'),
    JSON.stringify(seededSnapshot),
    'utf8'
  );

  return { monthJsonlPath: path.join(TMP_STATS_DIR, `${monthKey}.jsonl`) };
}

async function waitForProxyReady(port, childState) {
  const deadline = Date.now() + 6000;
  let lastErr = null;
  while (Date.now() < deadline) {
    if (childState.exited) {
      throw new Error(
        `Proxy child exited prematurely (code=${childState.code}, signal=${childState.signal}): ${childState.stderr}`
      );
    }
    try {
      const res = await httpRequest({ port, pathname: '/api/health' });
      if (res.status === 200 && res.json?.ok === true) {
        return res.json;
      }
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`Doctor readiness probe timed out on port ${port}: ${lastErr ? lastErr.message : 'no response'}`);
}

async function terminateChildGracefully(child, childState) {
  if (!child || childState.exited) return;
  const exitPromise = new Promise((resolve) => {
    child.once('exit', () => resolve());
  });
  child.kill('SIGTERM');
  await Promise.race([
    exitPromise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Proxy child did not exit within 3s after SIGTERM')), 3000)
    ),
  ]);
}

async function main() {
  const t0 = performance.now();

  // ==================== Stage 1: 静态检查 + 生产构建 + 全量单测基线 ====================
  console.log('[verify:runtime] Stage 1/2 — Running npm run verify:release ...');
  const stage1T0 = performance.now();
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const rel = spawnSync(npmCmd, ['run', 'verify:release'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (rel.status !== 0) {
    console.error(`[verify:runtime] FAILED at Stage 1 (verify:release exited with ${rel.status ?? 1})`);
    process.exit(rel.status ?? 1);
  }
  const stage1Sec = ((performance.now() - stage1T0) / 1000).toFixed(2);

  // ==================== Stage 2: 构建产物核验 + 隔离实例 L5 实跑探针 ====================
  console.log('[verify:runtime] Stage 2/2 — Verifying dist artifacts & isolated L5 proxy contracts ...');
  const stage2T0 = performance.now();
  const artifactInfo = verifyBuildAndVersionArtifacts();
  const { monthJsonlPath } = prepareIsolatedTmpState();

  const { server: mockServer, hits: mockHits } = createLocalMockUpstream();
  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const mockAddr = mockServer.address();
  const mockPort = typeof mockAddr === 'object' && mockAddr ? mockAddr.port : 0;
  assert.ok(mockPort > 0, 'Mock upstream must bind an ephemeral port');

  let proxyPort = await allocateFreePort();
  if (proxyPort === 3891) {
    proxyPort = await allocateFreePort();
  }
  assert.notEqual(proxyPort, 3891, 'Isolated proxy port must never use default port 3891');

  let proxyChild = null;
  const childState = { exited: false, code: null, signal: null, stderr: '' };

  try {
    proxyChild = spawn(
      process.execPath,
      ['--import', pathToFileURL(MOCK_PRELOAD_PATH).href, path.join(ROOT, 'server', 'regeo-proxy.mjs')],
      {
        cwd: ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          HOST: '127.0.0.1',
          PORT: String(proxyPort),
          STATS_DIR: TMP_STATS_DIR,
          FEISHU_ALERT_FILE: path.join(TMP_ROOT, 'feishu-alert.json'),
          CAIYUN_SECRET_FILE: path.join(TMP_ROOT, 'caiyun-secret.json'),
          QWEATHER_KEY: 'mock-placeholder',
          QWEATHER_HOST: 'mock.qweather.local',
          AMAP_KEY: 'mock-placeholder',
          TENCENT_MAP_KEY: '',
          CAIYUN_APP_KEY: '',
          CAIYUN_APP_SECRET: '',
          FEISHU_WEBHOOK_URL: '',
          FEISHU_WEBHOOK_SECRET: '',
          HEALTH_TOKEN: '',
          ENFORCE_SAME_ORIGIN: 'true',
          TRUST_PROXY: 'true',
          HEGUANG_MOCK_PORT: String(mockPort),
        },
      }
    );

    proxyChild.stdout?.on('data', () => {});
    proxyChild.stderr?.on('data', (chunk) => {
      childState.stderr += String(chunk);
    });
    proxyChild.on('exit', (code, signal) => {
      childState.exited = true;
      childState.code = code;
      childState.signal = signal;
    });

    // 1. Doctor 就绪探针
    const initialHealth = await waitForProxyReady(proxyPort, childState);
    assert.equal(initialHealth.qweather, true);
    assert.equal(initialHealth.qwQuota?.mode, 'normal');
    assert.equal(initialHealth.qwQuota?.calls, 0);
    assert.equal(initialHealth.qwCacheSnapshot?.version, 2);
    assert.equal(initialHealth.qwCacheSnapshot?.restoredEntries, 6);

    // 2. HTTP 方法 / 非法路由 / 参数越界 / 反爬同源守卫契约
    const badMethod = await httpRequest({ port: proxyPort, pathname: '/api/health', method: 'POST' });
    assert.equal(badMethod.status, 405);
    assert.equal(badMethod.json?.error, 'method_not_allowed');
    assert.equal(badMethod.headers['cache-control'], 'no-store');
    assert.equal(badMethod.headers['x-content-type-options'], 'nosniff');
    assert.equal(badMethod.headers['x-frame-options'], 'DENY');

    const unknownRoute = await httpRequest({ port: proxyPort, pathname: '/api/not-a-route' });
    assert.equal(unknownRoute.status, 404);
    assert.equal(unknownRoute.json?.error, 'not_found');

    const outsideRegeo = await httpRequest({
      port: proxyPort,
      pathname: '/api/regeo?lat=40.7128&lon=-74.006',
    });
    assert.equal(outsideRegeo.status, 404);
    assert.equal(outsideRegeo.json?.error, 'outside_china');

    const shortGeoSearch = await httpRequest({
      port: proxyPort,
      pathname: '/api/geo-search?q=a',
    });
    assert.equal(shortGeoSearch.status, 200);
    assert.deepEqual(shortGeoSearch.json?.results, []);

    const badCoords = await httpRequest({
      port: proxyPort,
      pathname: '/api/qweather?lat=120&lon=120',
    });
    assert.equal(badCoords.status, 400);
    assert.equal(badCoords.json?.error, 'invalid_coords');

    const botBlocked = await httpRequest({
      port: proxyPort,
      pathname: '/api/qweather?lat=30.2741&lon=120.1551',
      headers: {
        'X-Real-IP': '198.51.100.20',
        'User-Agent': 'curl/8.6.0',
      },
    });
    assert.equal(botBlocked.status, 403);
    assert.equal(botBlocked.json?.error, 'forbidden_client');

    // 3. /api/t 埋点守卫与落盘契约
    const botTelemetry = await httpRequest({
      port: proxyPort,
      pathname: '/api/t?e=app_dau&d=bot1',
      headers: {
        'X-Real-IP': '198.51.100.20',
        'User-Agent': 'python-requests/2.31.0',
      },
    });
    assert.equal(botTelemetry.status, 403);
    assert.equal(botTelemetry.json?.error, 'telemetry_forbidden');

    const okTelemetry = await httpRequest({
      port: proxyPort,
      pathname: `/api/t?e=app_dau&d=verifydev01&p=ios_pwa&ch=pwa&v=${artifactInfo.version}`,
      headers: {
        'X-Real-IP': '198.51.100.21',
        'User-Agent': BROWSER_UA,
        Origin: 'https://weather.mykkai.com',
      },
    });
    assert.equal(okTelemetry.status, 204);
    assert.equal(okTelemetry.headers['cache-control'], 'no-store');

    const jsonlLines = fs
      .readFileSync(monthJsonlPath, 'utf8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    assert.ok(
      jsonlLines.some((r) => r.e === 'app_dau' && r.d === 'verifydev01' && r.p === 'ios_pwa'),
      'Telemetry app_dau event must be persisted to isolated monthly jsonl'
    );

    // 4. /api/qweather 冷拉回源 → 同 1km 网格命中 → 过期预警实时剔除 → fresh=1 软冷穿透契约
    const clientHeaders = {
      'X-Real-IP': '198.51.100.21',
      'User-Agent': BROWSER_UA,
      'X-Requested-With': 'HeguangWeather',
    };

    const coldRes = await httpRequest({
      port: proxyPort,
      pathname: '/api/qweather?lat=30.2741&lon=120.1551',
      headers: clientHeaders,
    });
    assert.equal(coldRes.status, 200);
    assert.equal(coldRes.json?.available, true);
    assert.equal(coldRes.json?.cached, false);
    assert.equal(coldRes.json?.obs?.temp, 19.6);
    assert.equal(coldRes.json?.minutely?.points?.length, 24);
    assert.equal(coldRes.json?.hourly24?.length, 24);
    assert.equal(coldRes.json?.daily15?.length, 15);
    assert.equal(coldRes.json?.aqi?.cnAqi, 38);
    assert.deepEqual(
      coldRes.json?.alerts?.map((a) => a.id),
      ['active-alert-1'],
      'Expired alert must be filtered out on live response'
    );
    assert.equal(mockHits.length, 6, 'Cold grid request must fetch all 6 QWeather sub-endpoints concurrently');

    // 同一 0.01° 网格内相邻坐标：必须 100% 命中网格缓存，零上游请求
    const gridHitRes = await httpRequest({
      port: proxyPort,
      pathname: '/api/qweather?lat=30.2712&lon=120.1628',
      headers: clientHeaders,
    });
    assert.equal(gridHitRes.status, 200);
    assert.equal(gridHitRes.json?.available, true);
    assert.equal(gridHitRes.json?.cached, true);
    assert.equal(gridHitRes.json?.obs?.temp, 19.6);
    assert.equal(mockHits.length, 6, 'Same 1km grid hit must consume zero upstream calls');

    // 预置 45s 缓存网格（31.23,121.47）：非手刷自动请求命中 3min 常态缓存（11.5°C，零回源）
    const seededHitRes = await httpRequest({
      port: proxyPort,
      pathname: '/api/qweather?lat=31.2304&lon=121.4737',
      headers: clientHeaders,
    });
    assert.equal(seededHitRes.status, 200);
    assert.equal(seededHitRes.json?.cached, true);
    assert.equal(seededHitRes.json?.obs?.temp, 11.5);
    assert.equal(mockHits.length, 6);

    // 同一 45s 网格携带 fresh=1 手刷：穿透 30s 实况/雷达软冷底线更新为 19.6°C，其余 2min~5min 软冷层继续护额不回源
    const freshPenetrateRes = await httpRequest({
      port: proxyPort,
      pathname: '/api/qweather?lat=31.2304&lon=121.4737&fresh=1',
      headers: clientHeaders,
    });
    assert.equal(freshPenetrateRes.status, 200);
    assert.equal(freshPenetrateRes.json?.available, true);
    assert.equal(freshPenetrateRes.json?.cached, false);
    assert.equal(freshPenetrateRes.json?.obs?.temp, 19.6);
    assert.equal(
      mockHits.length,
      8,
      'fresh=1 at 45s age must penetrate obs + minutely (30s floor) while keeping hourly/daily/alert/aqi cached'
    );

    const finalHealth = await httpRequest({ port: proxyPort, pathname: '/api/health' });
    assert.equal(finalHealth.status, 200);
    assert.equal(finalHealth.json?.qwQuota?.calls, 8);
    assert.equal(finalHealth.json?.apiTrafficToday?.reqs, 4);
    assert.equal(finalHealth.json?.apiTrafficToday?.uniqueDevs, 1);

    // 5. 触发优雅退出并校验快照落盘
    await terminateChildGracefully(proxyChild, childState);
    assert.equal(childState.code, 0, 'Proxy child must exit cleanly with code 0 on SIGTERM');

    const persistedQuota = JSON.parse(
      fs.readFileSync(path.join(TMP_STATS_DIR, 'qw-quota.json'), 'utf8')
    );
    assert.equal(persistedQuota.calls, 8, 'Graceful shutdown must persist qw-quota.json call count');
  } finally {
    await terminateChildGracefully(proxyChild, childState).catch((err) => {
      console.error(`[verify:runtime] Warning during proxy child cleanup: ${err.message}`);
    });
    await new Promise((resolve) => mockServer.close(() => resolve()));
  }

  const stage2Sec = ((performance.now() - stage2T0) / 1000).toFixed(2);
  const totalSec = ((performance.now() - t0) / 1000).toFixed(2);
  console.log(
    `[verify:runtime] PASS — v${artifactInfo.version} (code ${artifactInfo.versionCode}, ${artifactInfo.swCache}, ${artifactInfo.assetCount} dist assets) | L5 port=${proxyPort} upstreamHits=${mockHits.length} | stage1=${stage1Sec}s stage2=${stage2Sec}s total=${totalSec}s`
  );
}

main().catch((err) => {
  console.error(`[verify:runtime] FAILED — ${err instanceof Error ? err.stack || err.message : String(err)}`);
  process.exit(1);
});
