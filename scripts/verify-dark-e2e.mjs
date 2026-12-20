#!/usr/bin/env node
/**
 * 和光天气 · 玄砚秘色全站暗夜模式零依赖 Headless Chrome CDP 端到端验收门禁（E1–E6）
 * - 零外部 npm 依赖：Node 原生 http 静态服务 + mock 气象接口 + 本机 Chrome --headless=new 原生 WebSocket CDP
 * - 零物理删除命令：临时目录与高清截图均落在 os.tmpdir() 新建随机后缀子目录并保留供盲测抽检
 * - 覆盖 E1(冷启 Zero-FOUC)、E2(老用户迁移)、E3(system 动态翻转)、E4(设置三宫格)、
 *        E5(全视图遍历与零纯白块扫描 + 零横向溢出)、E6(场景与节气零双日月 DOM 实证)
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.join(ROOT, 'dist');
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
].filter(Boolean);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

function getBjDayKey(tsMs = Date.now()) {
  const d = new Date(tsMs + 8 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function getBjIsoHour(tsMs) {
  const d = new Date(tsMs + 8 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:00`;
}

function findChromeBinary() {
  for (const bin of CHROME_CANDIDATES) {
    if (bin && fs.existsSync(bin)) return bin;
  }
  throw new Error('Google Chrome binary not found for verify:dark-e2e');
}

function buildMockQWeatherPayload(scenario = 'rainy_day') {
  const now = Date.now();
  const isNight = scenario === 'clear_night';
  const isClear = scenario === 'clear_day' || scenario === 'clear_night';
  const sunrise = isNight ? `${pad2(23)}:${pad2(59)}` : `${pad2(0)}:${pad2(0)}`;
  const sunset = isNight ? `${pad2(0)}:${pad2(0)}` : `${pad2(23)}:${pad2(59)}`;
  const obsCode = isClear ? 0 : 61;
  const obsText = isClear ? '晴' : '小雨';

  const hourly24 = Array.from({ length: 24 }, (_, idx) => {
    const tMs = now + (idx + 1) * 3600 * 1000;
    const isWet = !isClear && (idx === 1 || idx === 2 || idx === 5);
    return {
      time: getBjIsoHour(tMs),
      temp: 19 + Math.round(Math.sin(idx / 3) * 3),
      humidity: isWet ? 84 : 58,
      wind: 11,
      windDir: 115,
      precip: isWet ? 1.4 : 0,
      prob: isWet ? 76 : 12,
      wmoCode: isWet ? 61 : (isClear ? 0 : 2),
      text: isWet ? '小雨' : (isClear ? '晴' : '多云'),
    };
  });

  const daily15 = Array.from({ length: 15 }, (_, idx) => ({
    date: getBjDayKey(now + idx * 86400 * 1000),
    tmax: 23 + (idx % 4) - (idx >= 5 ? 5 : 0),
    tmin: 13 + (idx % 3) - (idx >= 5 ? 4 : 0),
    code: idx === 0 ? obsCode : (idx % 3 === 1 ? 61 : idx % 3 === 2 ? 2 : 0),
    nightCode: idx % 3 === 1 ? 61 : 0,
    precip: idx % 3 === 1 ? 4.2 : 0,
    prob: idx % 3 === 1 ? 72 : 15,
    windMax: 14,
    windDir: 120,
    uvMax: 6,
    humidity: 66,
    sunrise,
    sunset,
  }));

  const minutelyPoints = Array.from({ length: 24 }, (_, idx) => ({
    fxTime: new Date(now + idx * 5 * 60 * 1000).toISOString(),
    precip: !isClear && idx >= 2 && idx <= 9 ? Number((0.45 + (idx % 4) * 0.28).toFixed(2)) : 0,
  }));

  return {
    available: true,
    cached: false,
    resolutionKm: 1,
    source: 'qweather',
    obs: {
      temp: isClear ? 21.4 : 18.6,
      apparent: isClear ? 20.8 : 17.9,
      humidity: isClear ? 52 : 78,
      windSpeed: 10,
      windGust: 15,
      windDir: 115,
      pressure: 1014,
      cloud: isClear ? 8 : 76,
      precip: isClear ? 0 : 0.6,
      wmoCode: obsCode,
      text: obsText,
      obsTime: new Date(now).toISOString(),
      resolutionKm: 1,
    },
    minutely: {
      summary: isClear ? '未来两小时无降水' : '10分钟后迎来阵雨，持续约40分钟',
      points: minutelyPoints,
      source: 'qweather',
    },
    hourly24,
    daily15,
    alerts: isClear
      ? []
      : [
          {
            id: 'e2e-alert-yellow',
            title: '杭州市余杭区气象台发布雷电黄色预警',
            level: 'Yellow',
            typeName: '雷电',
            text: '预计未来数小时局部地区将有雷阵雨活动，请注意防范。',
            pubTime: new Date(now - 600 * 1000).toISOString(),
            expireTime: new Date(now + 4 * 3600 * 1000).toISOString(),
            sender: '余杭区气象台',
          },
        ],
    aqi: {
      cnAqi: 42,
      category: '优',
      pm25: 19,
      pm10: 34,
      o3: 68,
      no2: 18,
      so2: 6,
      co: 0.5,
      source: 'qweather',
    },
  };
}

function buildMockOpenMeteoResponse(urlStr) {
  const now = Date.now();
  const u = new URL(urlStr);
  if (u.hostname.includes('marine-api')) {
    const hours = Array.from({ length: 72 }, (_, idx) => getBjIsoHour(now + idx * 3600 * 1000));
    return {
      hourly: {
        time: hours,
        wave_height: hours.map((_, i) => Number((0.6 + Math.sin(i / 4) * 0.35).toFixed(2))),
        wave_direction: hours.map(() => 110),
        wave_period: hours.map(() => 6.2),
        sea_surface_temperature: hours.map(() => 21.5),
      },
    };
  }
  if (u.hostname.includes('ensemble-api') || u.hostname.includes('seasonal-api') || urlStr.includes('ecmwf')) {
    const days = Array.from({ length: 42 }, (_, idx) => getBjDayKey(now + idx * 86400 * 1000));
    return {
      daily: {
        time: days,
        temperature_2m_max: days.map((_, i) => 22 + Math.round(Math.sin(i / 4) * 4)),
        temperature_2m_min: days.map((_, i) => 12 + Math.round(Math.cos(i / 4) * 3)),
        precipitation_sum: days.map((_, i) => (i % 4 === 1 ? 3.6 : 0)),
        weather_code: days.map((_, i) => (i % 4 === 1 ? 61 : 2)),
      },
    };
  }
  const days16 = Array.from({ length: 16 }, (_, idx) => getBjDayKey(now + idx * 86400 * 1000));
  const hours48 = Array.from({ length: 48 }, (_, idx) => getBjIsoHour(now + idx * 3600 * 1000));
  return {
    timezone: 'Asia/Shanghai',
    current: {
      time: hours48[0],
      temperature_2m: 19,
      apparent_temperature: 18,
      relative_humidity_2m: 65,
      wind_speed_10m: 10,
      wind_direction_10m: 110,
      surface_pressure: 1014,
      cloud_cover: 45,
      precipitation: 0,
      weather_code: 2,
      is_day: 1,
    },
    hourly: {
      time: hours48,
      temperature_2m: hours48.map((_, i) => 18 + Math.round(Math.sin(i / 4) * 3)),
      relative_humidity_2m: hours48.map(() => 64),
      wind_speed_10m: hours48.map(() => 10),
      wind_direction_10m: hours48.map(() => 110),
      precipitation: hours48.map((_, i) => (i === 2 ? 1.1 : 0)),
      precipitation_probability: hours48.map((_, i) => (i === 2 ? 68 : 12)),
      weather_code: hours48.map((_, i) => (i === 2 ? 61 : 2)),
      is_day: hours48.map((_, i) => (i % 24 < 12 ? 1 : 0)),
    },
    daily: {
      time: days16,
      temperature_2m_max: days16.map((_, i) => 23 + (i % 4)),
      temperature_2m_min: days16.map((_, i) => 13 + (i % 3)),
      precipitation_sum: days16.map((_, i) => (i % 3 === 1 ? 3.5 : 0)),
      precipitation_probability_max: days16.map((_, i) => (i % 3 === 1 ? 65 : 15)),
      weather_code: days16.map((_, i) => (i % 3 === 1 ? 61 : 2)),
      wind_speed_10m_max: days16.map(() => 14),
      wind_direction_10m_dominant: days16.map(() => 115),
      uv_index_max: days16.map(() => 6),
      sunrise: days16.map((d) => `${d}T${pad2(6)}:${pad2(15)}`),
      sunset: days16.map((d) => `${d}T${pad2(18)}:${pad2(25)}`),
    },
  };
}

function createStaticAndApiServer() {
  let scenario = 'rainy_day';
  const server = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(u.pathname);

    if (pathname === '/api/qweather') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(buildMockQWeatherPayload(scenario)));
      return;
    }
    if (pathname === '/api/regeo') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          name: '余杭区',
          admin: '浙江省 · 杭州市',
          spot: '西溪湿地',
          source: 'mock',
        })
      );
      return;
    }
    if (pathname === '/api/geo-search') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ results: [] }));
      return;
    }
    if (pathname === '/api/t') {
      res.writeHead(204);
      res.end();
      return;
    }

    const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
    let fullPath = path.join(DIST_DIR, safePath);
    if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      fullPath = path.join(DIST_DIR, 'index.html');
    }
    const ext = path.extname(fullPath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    const headers = {
      'Content-Type': mime,
      'Cache-Control': 'no-store',
    };
    if (ext === '.html') {
      headers['Content-Security-Policy'] =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https:; font-src 'self' data:;";
    }
    res.writeHead(200, headers);
    fs.createReadStream(fullPath).pipe(res);
  });

  return {
    server,
    setScenario(next) {
      scenario = next;
    },
  };
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8'));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method) {
        const set = this.listeners.get(msg.method);
        if (set) {
          for (const fn of set) fn(msg.params);
        }
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout on ${method}`));
        }
      }, 15000);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(fn);
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Page eval exception: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }

  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function launchChrome(chromeBin, userDataDir) {
  const proc = spawn(
    chromeBin,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-sync',
      '--disable-extensions',
      '--hide-scrollbars',
      '--mute-audio',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timeout = setTimeout(() => reject(new Error(`Chrome DevTools startup timeout: ${stderr}`)), 12000);
    proc.stderr.on('data', (chunk) => {
      stderr += String(chunk);
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timeout);
        resolve(m[1]);
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Chrome exited early (${code}): ${stderr}`));
    });
  });

  const debugOrigin = new URL(wsUrl).origin.replace('ws://', 'http://');
  const targetsRes = await fetch(`${debugOrigin}/json/list`);
  const targets = await targetsRes.json();
  const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  assert.ok(pageTarget, 'Expected an active Chrome page target');

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', (err) => reject(new Error(`CDP WS error: ${err.message || err}`)), { once: true });
  });

  return { proc, cdp: new CdpClient(ws) };
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function reloadAndWait(cdp, url) {
  const loaded = new Promise((resolve) => {
    const handler = () => {
      cdp.listeners.get('Page.loadEventFired')?.delete(handler);
      resolve();
    };
    cdp.on('Page.loadEventFired', handler);
  });
  await cdp.send('Page.navigate', { url });
  await Promise.race([loaded, sleep(4000)]);
}

async function waitForSelector(cdp, selector, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const ok = await cdp.eval(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
      if (ok) return true;
    } catch {}
    await sleep(100);
  }
  const diag = await cdp
    .eval(`({ url: location.href, ready: document.readyState, theme: document.documentElement.dataset.theme, text: (document.body?.innerText || '').slice(0, 200) })`)
    .catch(() => null);
  throw new Error(`Timed out waiting for selector: ${selector} | diag=${JSON.stringify(diag)}`);
}

async function saveScreenshot(cdp, outDir, name) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const filePath = path.join(outDir, `${name}.png`);
  fs.writeFileSync(filePath, Buffer.from(data, 'base64'));
  return filePath;
}

async function scanWhiteLeaksAndOverflow(cdp, screenLabel) {
  return cdp.eval(`(() => {
    const overflow = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));
    const leaks = [];
    const els = document.querySelectorAll('body *');
    for (const el of els) {
      if (el.tagName === 'IMG' || el.tagName === 'CANVAS' || el.tagName === 'SVG' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
      if (el.closest('[data-share-postcard-preview="true"]')) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity || '1') < 0.05) continue;
      const bg = style.backgroundColor;
      if (bg !== 'rgb(255, 255, 255)') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width >= 48 && rect.height >= 28 && rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth) {
        leaks.push({
          tag: el.tagName,
          cls: String(el.className || '').slice(0, 100),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          text: (el.textContent || '').trim().slice(0, 40),
        });
      }
    }
    return { screen: ${JSON.stringify(screenLabel)}, overflow, leakCount: leaks.length, leaks: leaks.slice(0, 8) };
  })()`);
}

async function main() {
  assert.ok(fs.existsSync(path.join(DIST_DIR, 'index.html')), 'dist/index.html missing — run npm run build first');
  const chromeBin = findChromeBinary();

  const runSuffix = crypto.randomBytes(4).toString('hex');
  const runRoot = path.join(os.tmpdir(), `heguang-dark-e2e-${runSuffix}`);
  const screenshotDir = path.join(runRoot, 'screenshots');
  const profileDir = path.join(runRoot, 'chrome-profile');
  fs.mkdirSync(screenshotDir, { recursive: true });
  fs.mkdirSync(profileDir, { recursive: true });

  const { server, setScenario } = createStaticAndApiServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/`;

  let chromeProc = null;
  let cdp = null;
  const consoleErrors = [];
  const pageErrors = [];

  try {
    const launched = await launchChrome(chromeBin, profileDir);
    chromeProc = launched.proc;
    cdp = launched.cdp;

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('DOM.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });

    // 拦截全部外网 https 请求（Open-Meteo / Marine 等），确保离线确定性零抖动
    await cdp.send('Fetch.enable', {
      patterns: [{ urlPattern: 'https://*' }],
    });
    cdp.on('Fetch.requestPaused', async (params) => {
      try {
        const mockPayload = buildMockOpenMeteoResponse(params.request.url);
        await cdp.send('Fetch.fulfillRequest', {
          requestId: params.requestId,
          responseCode: 200,
          responseHeaders: [
            { name: 'Content-Type', value: 'application/json; charset=utf-8' },
            { name: 'Access-Control-Allow-Origin', value: '*' },
          ],
          body: Buffer.from(JSON.stringify(mockPayload)).toString('base64'),
        });
      } catch {}
    });

    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        const text = (params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(text);
      }
    });
    cdp.on('Runtime.exceptionThrown', (params) => {
      const d = params.exceptionDetails;
      pageErrors.push(d?.exception?.description || d?.text || 'Unhandled page exception');
    });

    // ==================== E1: 系统 prefers-color-scheme: dark 冷启 Zero-FOUC ====================
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'dark' }],
    });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__firstFrameProbe = null;
        document.addEventListener('DOMContentLoaded', () => {
          const cs = getComputedStyle(document.documentElement);
          window.__firstFrameProbe = {
            theme: document.documentElement.dataset.theme,
            colorScheme: document.documentElement.style.colorScheme,
            bg: cs.backgroundColor,
          };
        });
      `,
    });
    await cdp.send('Page.navigate', { url: baseUrl });
    await waitForSelector(cdp, 'nav[aria-label="主视图切换"]');
    await sleep(600);

    const e1 = await cdp.eval(`({
      probe: window.__firstFrameProbe,
      theme: document.documentElement.dataset.theme,
      colorScheme: document.documentElement.style.colorScheme,
      bg: getComputedStyle(document.documentElement).backgroundColor,
    })`);
    assert.equal(e1.probe?.theme, 'xuanmi', 'E1: DOMContentLoaded data-theme must be xuanmi');
    assert.equal(e1.probe?.colorScheme, 'dark', 'E1: DOMContentLoaded colorScheme must be dark');
    assert.equal(e1.theme, 'xuanmi', 'E1: live data-theme must stay xuanmi');
    assert.equal(e1.bg, 'rgb(14, 20, 25)', 'E1: root backgroundColor must be #0E1419 rgb(14, 20, 25)');
    console.log('[E1] PASS — Zero-FOUC cold start dark:', JSON.stringify(e1.probe));

    // ==================== E2: 老用户 {"theme":"xuanzhi"} 迁移进入暗夜 ====================
    await cdp.eval(`(() => {
      localStorage.clear();
      localStorage.setItem('hgtc_settings_v1', JSON.stringify({
        theme: 'xuanzhi',
        refreshIntervalMinutes: 30,
        showSunGlowBanner: true,
        showAlertBanner: true,
      }));
    })()`);
    await reloadAndWait(cdp, `${baseUrl}?e2=1`);
    await waitForSelector(cdp, 'nav[aria-label="主视图切换"]');
    await sleep(550);

    const e2 = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      settings: JSON.parse(localStorage.getItem('hgtc_settings_v1') || '{}'),
      hintSeen: localStorage.getItem('hgtc_theme_hint_seen'),
    })`);
    assert.equal(e2.theme, 'xuanmi', 'E2: legacy xuanzhi user under dark OS must auto-enter xuanmi');
    assert.equal(e2.settings.theme, 'xuanzhi', 'E2: legacy theme key must remain xuanzhi');
    assert.equal(e2.settings.themeMode, 'system', 'E2: migrated themeMode must be system');
    assert.equal(e2.hintSeen, '1', 'E2: legacy user one-time dark hint must be recorded');
    console.log('[E2] PASS — Legacy user migration:', JSON.stringify(e2));

    // ==================== E3: themeMode=system 下动态 light <-> dark 免刷翻转 ====================
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'light' }],
    });
    await sleep(320);
    const e3Light = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    })`);
    assert.equal(e3Light.theme, 'xuanzhi', `E3: dynamic switch to light must set data-theme=xuanzhi, got ${JSON.stringify(e3Light)}`);

    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'dark' }],
    });
    await sleep(320);
    const e3Dark = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    })`);
    assert.equal(e3Dark.theme, 'xuanmi', 'E3: dynamic switch back to dark must set data-theme=xuanmi');
    assert.notEqual(e3Light.meta, e3Dark.meta, 'E3: meta[name="theme-color"] must flip between light and dark');
    console.log('[E3] PASS — Dynamic media flip:', JSON.stringify({ light: e3Light, dark: e3Dark }));

    // ==================== E4: 设置页三宫格切换 light -> dark -> system ====================
    await cdp.eval(`document.querySelector('button[aria-label="设置"]')?.click()`);
    await waitForSelector(cdp, '[data-theme-option="light"]');
    await sleep(250);
    await saveScreenshot(cdp, screenshotDir, '06-settings-dark');

    await cdp.eval(`document.querySelector('[data-theme-option="light"]')?.click()`);
    await sleep(300);
    const e4Light = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      checked: document.querySelector('[data-theme-option="light"]')?.getAttribute('aria-checked'),
      mode: JSON.parse(localStorage.getItem('hgtc_settings_v1') || '{}').themeMode,
    })`);
    assert.equal(e4Light.theme, 'xuanzhi');
    assert.equal(e4Light.checked, 'true');
    assert.equal(e4Light.mode, 'light');

    await cdp.eval(`document.querySelector('[data-theme-option="dark"]')?.click()`);
    await sleep(300);
    const e4Dark = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      checked: document.querySelector('[data-theme-option="dark"]')?.getAttribute('aria-checked'),
      mode: JSON.parse(localStorage.getItem('hgtc_settings_v1') || '{}').themeMode,
    })`);
    assert.equal(e4Dark.theme, 'xuanmi');
    assert.equal(e4Dark.checked, 'true');
    assert.equal(e4Dark.mode, 'dark');

    await cdp.eval(`document.querySelector('[data-theme-option="system"]')?.click()`);
    await sleep(300);
    const e4System = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      checked: document.querySelector('[data-theme-option="system"]')?.getAttribute('aria-checked'),
      mode: JSON.parse(localStorage.getItem('hgtc_settings_v1') || '{}').themeMode,
    })`);
    assert.equal(e4System.theme, 'xuanmi');
    assert.equal(e4System.checked, 'true');
    assert.equal(e4System.mode, 'system');

    // 关闭设置弹窗
    await cdp.eval(`document.querySelector('dialog[open] button[aria-label="关闭"]')?.click()`);
    await sleep(260);
    console.log('[E4] PASS — Settings 3-card radio cycle verified');

    // ==================== E5: 深色全视图遍历、零纯白漏网块与零横向溢出 + 高清截图 ====================
    const scans = [];
    const assertCleanScan = (scan) => {
      scans.push(scan);
      assert.equal(
        scan.leakCount,
        0,
        `E5 [${scan.screen}]: found ${scan.leakCount} pure-white blocks -> ${JSON.stringify(scan.leaks)}`
      );
      assert.equal(scan.overflow, 0, `E5 [${scan.screen}]: horizontal overflow ${scan.overflow}px`);
    };

    // 1. 今日首页（顶部 + 滚动吸顶）
    await sleep(350);
    await saveScreenshot(cdp, screenshotDir, '01-home-top-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'home-top'));

    await cdp.eval(`window.scrollTo(0, 560)`);
    await sleep(320);
    await saveScreenshot(cdp, screenshotDir, '02-home-scrolled-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'home-scrolled'));
    await cdp.eval(`window.scrollTo(0, 0)`);
    await sleep(200);

    // 1b. 打开城市抽屉
    await cdp.eval(`document.querySelector('button[aria-label="打开城市列表抽屉"]')?.click()`);
    await sleep(320);
    await saveScreenshot(cdp, screenshotDir, '07-city-drawer-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'city-drawer'));
    await cdp.eval(`document.querySelector('dialog[open] button[aria-label="关闭"]')?.click()`);
    await sleep(260);

    // 1c. 打开分享卡片弹窗（注意排除明信片导出预览图本身，仅审壳层）
    await cdp.eval(`document.querySelector('button[aria-label="生成天气分享卡片"]')?.click()`);
    await sleep(350);
    await saveScreenshot(cdp, screenshotDir, '08-share-modal-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'share-modal'));
    await cdp.eval(`document.querySelector('dialog[open] button[aria-label="关闭"]')?.click()`);
    await sleep(260);

    // 1d. 打开 24h 逐时详情弹窗
    await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('详情'));
      if (btn) btn.click();
    })()`);
    await sleep(320);
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'hourly-detail-modal'));
    await cdp.eval(`document.querySelector('dialog[open] button[aria-label="关闭"]')?.click()`);
    await sleep(240);

    // 2. 15天 Tab（曲线 + 列表）
    await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('nav[aria-label="主视图切换"] button')].find((b) => (b.textContent || '').includes('15天'));
      btn?.click();
    })()`);
    await sleep(400);
    await saveScreenshot(cdp, screenshotDir, '03-day15-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'day15-view'));

    await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === '列表');
      btn?.click();
    })()`);
    await sleep(260);
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'day15-list'));

    // 3. 40天 Tab（图表 + 单日卡 + 全屏横看）
    await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('nav[aria-label="主视图切换"] button')].find((b) => (b.textContent || '').includes('40天'));
      btn?.click();
    })()`);
    await sleep(450);
    await saveScreenshot(cdp, screenshotDir, '04-day40-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'day40-view'));

    const openedFullscreen = await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('全屏'));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    if (openedFullscreen) {
      await sleep(300);
      assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'day40-fullscreen'));
      await cdp.eval(`document.querySelector('button[aria-label="退出全屏"]')?.click()`);
      await sleep(240);
    }

    // 4. 日历 Tab（节气头 + 黄历 + 月历 + 灵符）
    await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('nav[aria-label="主视图切换"] button')].find((b) => (b.textContent || '').includes('日历'));
      btn?.click();
    })()`);
    await sleep(450);
    await saveScreenshot(cdp, screenshotDir, '05-calendar-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'calendar-view'));

    // 向下滚动展示黄历 + 月历 + 灵符
    await cdp.eval(`window.scrollTo(0, 620)`);
    await sleep(300);
    await saveScreenshot(cdp, screenshotDir, '09-calendar-lower-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'calendar-lower'));
    await cdp.eval(`window.scrollTo(0, 0)`);

    console.log(`[E5] PASS — Scanned ${scans.length} dark screens/modals with 0 pure-white leaks and 0px overflow`);

    // ==================== E6: 原画含日月场景 + 秋分/冬至节气零双日月 DOM 实证 ====================
    // 6a. 在日历页通过快捷月盘跳至 9 月 / 12 月并点选「秋分」「冬至」正日，检查节气头天气胶囊无 <svg>
    async function navigateCalendarToSolarTerm(targetMonth, termName) {
      await cdp.eval(`(() => {
        const pickerBtn = [...document.querySelectorAll('header button')].find((b) => /年.*月/.test(b.textContent || ''));
        pickerBtn?.click();
      })()`);
      await sleep(180);
      await cdp.eval(`(() => {
        const monthBtn = [...document.querySelectorAll('header button')].find((b) => (b.textContent || '').trim() === ${JSON.stringify(`${targetMonth}月`)});
        monthBtn?.click();
      })()`);
      await sleep(220);
      await cdp.eval(`(() => {
        const dayBtn = [...document.querySelectorAll('button')].find(
          (b) => (b.textContent || '').includes(${JSON.stringify(termName)}) && !b.className.includes('opacity-35')
        );
        dayBtn?.click();
      })()`);
      await sleep(280);
      return cdp.eval(`(() => {
        const header = document.querySelector('[data-solar-term-slug]');
        const pill = document.querySelector('[data-solar-term-weather-pill="true"]');
        return {
          slug: header?.getAttribute('data-solar-term-slug') || null,
          pillHasSvg: pill ? pill.querySelectorAll('svg').length : 0,
        };
      })()`);
    }

    const qiufen = await navigateCalendarToSolarTerm(9, '秋分');
    assert.equal(qiufen.slug, '16-qiufen', `E6: expected 16-qiufen header, got ${JSON.stringify(qiufen)}`);
    assert.equal(qiufen.pillHasSvg, 0, 'E6: 16-qiufen weather pill must hide icon SVG to avoid dual celestial');
    await saveScreenshot(cdp, screenshotDir, '10-calendar-qiufen-dark');

    const dongzhi = await navigateCalendarToSolarTerm(12, '冬至');
    assert.equal(dongzhi.slug, '22-dongzhi', `E6: expected 22-dongzhi header, got ${JSON.stringify(dongzhi)}`);
    assert.equal(dongzhi.pillHasSvg, 0, 'E6: 22-dongzhi weather pill must hide icon SVG to avoid dual celestial');

    // 6b. 切回首页并实测晴日 (sunny-01.jpg) 与晴夜 (night-01.jpg) 零双日月圆盘
    await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('nav[aria-label="主视图切换"] button')].find((b) => (b.textContent || '').includes('今日'));
      btn?.click();
    })()`);
    await sleep(240);

    for (const sceneMode of ['clear_day', 'clear_night']) {
      setScenario(sceneMode);
      await cdp.eval(`(() => {
        for (const k of Object.keys(localStorage)) {
          if (k.startsWith('wgfy_cache_v1_')) localStorage.removeItem(k);
        }
      })()`);
      await reloadAndWait(cdp, `${baseUrl}?scene=${sceneMode}`);
      await waitForSelector(cdp, 'nav[aria-label="主视图切换"]');
      await sleep(550);

      const probe = await cdp.eval(`(() => {
        const discs = document.querySelectorAll('[data-emblem-disc-count="1"]').length;
        const artShift = document.querySelector('[data-art-shift="true"]') !== null;
        return { discs, artShift };
      })()`);
      assert.equal(probe.discs, 0, `E6 [${sceneMode}]: celestial scene must render 0 emblem disc SVGs`);
      if (sceneMode === 'clear_night') {
        assert.equal(probe.artShift, true, 'E6 [clear_night]: night-01 must activate data-art-shift="true"');
        await saveScreenshot(cdp, screenshotDir, '11-home-night01-dark');
      } else {
        await saveScreenshot(cdp, screenshotDir, '12-home-sunny01-dark');
      }
    }

    assert.equal(consoleErrors.length, 0, `Unexpected console.error: ${JSON.stringify(consoleErrors)}`);
    assert.equal(pageErrors.length, 0, `Unexpected pageerror: ${JSON.stringify(pageErrors)}`);

    console.log('[E6] PASS — Zero dual celestial verified on sunny-01, night-01, 16-qiufen, 22-dongzhi');
    console.log(`[verify:dark-e2e] PASS — All E1-E6 gates passed | screenshots: ${screenshotDir}`);
  } finally {
    if (cdp) cdp.close();
    if (chromeProc && !chromeProc.killed) {
      chromeProc.kill('SIGTERM');
    }
    await new Promise((resolve) => server.close(() => resolve()));
  }
}

main().catch((err) => {
  console.error(`[verify:dark-e2e] FAILED — ${err instanceof Error ? err.stack || err.message : String(err)}`);
  process.exit(1);
});
