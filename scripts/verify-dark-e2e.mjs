#!/usr/bin/env node
/**
 * 和光天气 · 玄砚秘色全站暗夜模式零依赖 Headless Chrome CDP 端到端验收门禁（E1–E7）
 * - 零外部新增依赖：Node 原生 http 静态服务 + mock 气象接口 + 本机 Chrome --headless=new 原生 WebSocket CDP
 * - 零物理删除命令：临时目录与高清截图均落在 os.tmpdir() 新建随机后缀子目录并保留供盲测抽检
 * - 严格防假通过：每次关弹窗强断言 dialog[open] 与 [role="dialog"][aria-modal="true"] 归零，
 *   每次主视图扫屏与截图前强断言目标 Tab 特征 DOM 可见且视口中心 elementFromPoint 命中主视图
 * - 覆盖 E1(冷启 Zero-FOUC)、E2(老用户迁移)、E3(system 动态翻转)、E4(设置三宫格)、
 *        E5(深色全视图与六大弹窗真暴露扫描 + 零纯白漏网块 + 零横向溢出)、
 *        E6(晴昼/晴夜与秋分/冬至非空过节气天气胶囊零双日月 DOM 实证)、
 *        E7(浅色宣纸宋瓷五屏回归实渲染与零退化核验)
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Solar } from 'lunar-javascript';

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

function findSolarTermDateParts(year, termName) {
  for (let month = 1; month <= 12; month += 1) {
    const daysInMonth = new Date(year, month, 0).getDate();
    for (let day = 1; day <= daysInMonth; day += 1) {
      const lunar = Solar.fromYmd(year, month, day).getLunar();
      if (lunar.getJieQi() === termName) {
        return {
          year,
          month,
          day,
          dateKey: `${year}-${pad2(month)}-${pad2(day)}`,
          noonUtcMs: Date.UTC(year, month - 1, day, 4, 0, 0),
        };
      }
    }
  }
  throw new Error(`Could not resolve solar term date for ${termName}`);
}

function findChromeBinary() {
  for (const bin of CHROME_CANDIDATES) {
    if (bin && fs.existsSync(bin)) return bin;
  }
  throw new Error('Google Chrome binary not found for verify:dark-e2e');
}

function buildMockQWeatherPayload(scenario = 'rainy_day', baseNowMs = Date.now()) {
  const now = baseNowMs;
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

function buildMockOpenMeteoResponse(urlStr, baseNowMs = Date.now()) {
  const now = baseNowMs;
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
  let mockNowMs = null;

  const getNowMs = () => (mockNowMs === null ? Date.now() : mockNowMs);

  const server = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = decodeURIComponent(u.pathname);

    if (pathname === '/api/qweather') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(buildMockQWeatherPayload(scenario, getNowMs())));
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
    setClockNowMs(ms) {
      mockNowMs = ms;
    },
    getClockNowMs: getNowMs,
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

/** 严格断言关闭当前打开的所有模态框/抽屉（绝不静默吞错） */
async function closeOpenDialogsAndAssert(cdp, contextLabel) {
  const before = await cdp.eval(`({
    nativeOpen: document.querySelectorAll('dialog[open]').length,
    roleOpen: document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
  })`);
  assert.ok(
    before.nativeOpen > 0 || before.roleOpen > 0,
    `[${contextLabel}] Expected an open dialog/drawer before closing, got ${JSON.stringify(before)}`
  );

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const state = await cdp.eval(`(() => {
      const nativeDialogs = [...document.querySelectorAll('dialog[open]')];
      const roleDialogs = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')];
      const topLayer = nativeDialogs[nativeDialogs.length - 1] || roleDialogs[roleDialogs.length - 1];
      if (!topLayer) return { done: true };
      const closeBtn = topLayer.querySelector(
        'button[aria-label="关闭窗口"], button[aria-label="关闭城市列表"], button[aria-label="退出全屏"], button[aria-label="关闭壁纸预览"], button[aria-label="关闭"], button[aria-label="返回"]'
      );
      if (!closeBtn) {
        return {
          done: false,
          error: 'No close button found in open modal: ' + (topLayer.getAttribute('aria-label') || topLayer.className),
        };
      }
      closeBtn.click();
      return { done: false, clickedLabel: closeBtn.getAttribute('aria-label') };
    })()`);

    if (state.error) {
      throw new Error(`[${contextLabel}] ${state.error}`);
    }
    if (state.done) break;
    await sleep(260);
  }

  const after = await cdp.eval(`({
    nativeOpen: document.querySelectorAll('dialog[open]').length,
    roleOpen: document.querySelectorAll('[role="dialog"][aria-modal="true"]').length,
  })`);
  assert.equal(
    after.nativeOpen,
    0,
    `[${contextLabel}] dialog[open] must be 0 after closing, still ${after.nativeOpen}`
  );
  assert.equal(
    after.roleOpen,
    0,
    `[${contextLabel}] [role="dialog"][aria-modal="true"] must be 0 after closing, still ${after.roleOpen}`
  );
}

/** 硬断言主视图真实无遮挡且目标特征 DOM 渲染在视口中心 */
async function assertMainViewUnobstructed(cdp, label, signatureExpr) {
  const probe = await cdp.eval(`(() => {
    const nativeOpen = document.querySelectorAll('dialog[open]').length;
    const roleOpen = document.querySelectorAll('[role="dialog"][aria-modal="true"]').length;
    const hit = document.elementFromPoint(195, 260);
    const hitInModal = Boolean(hit && hit.closest('dialog, [role="dialog"][aria-modal="true"]'));
    const sigOk = Boolean(${signatureExpr});
    return {
      nativeOpen,
      roleOpen,
      hitTag: hit ? hit.tagName : null,
      hitInModal,
      sigOk,
    };
  })()`);
  assert.equal(probe.nativeOpen, 0, `[${label}] dialog[open] must be 0 before capturing main view`);
  assert.equal(probe.roleOpen, 0, `[${label}] role=dialog modal must be 0 before capturing main view`);
  assert.equal(probe.hitInModal, false, `[${label}] viewport center (195,260) is obstructed by a modal layer`);
  assert.equal(probe.sigOk, true, `[${label}] expected main view signature DOM not visible: ${JSON.stringify(probe)}`);
}

async function assertModalOpened(cdp, label, expectedTitleSubstring) {
  const probe = await cdp.eval(`(() => {
    const nativeDialogs = [...document.querySelectorAll('dialog[open]')];
    const roleDialogs = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')];
    const target = nativeDialogs[nativeDialogs.length - 1] || roleDialogs[roleDialogs.length - 1];
    if (!target) return { open: false, text: '', aria: '' };
    return {
      open: true,
      aria: target.getAttribute('aria-label') || '',
      text: (target.textContent || '').slice(0, 300),
    };
  })()`);
  assert.equal(probe.open, true, `[${label}] expected modal/drawer to be open`);
  if (expectedTitleSubstring) {
    assert.ok(
      probe.aria.includes(expectedTitleSubstring) || probe.text.includes(expectedTitleSubstring),
      `[${label}] modal text/aria missing "${expectedTitleSubstring}", got aria="${probe.aria}" text="${probe.text.slice(0, 80)}"`
    );
  }
}

async function clickTabAndWait(cdp, tabLabel) {
  const clicked = await cdp.eval(`(() => {
    const btn = [...document.querySelectorAll('nav[aria-label="主视图切换"] button')].find((b) =>
      (b.textContent || '').includes(${JSON.stringify(tabLabel)})
    );
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  assert.equal(clicked, true, `Failed to locate bottom nav button "${tabLabel}"`);
  await sleep(420);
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

  const currentYear = new Date().getFullYear();
  const qiufenTerm = findSolarTermDateParts(currentYear, '秋分');
  const dongzhiTerm = findSolarTermDateParts(currentYear, '冬至');

  const runSuffix = crypto.randomBytes(4).toString('hex');
  const runRoot = path.join(os.tmpdir(), `heguang-dark-e2e-${runSuffix}`);
  const screenshotDir = path.join(runRoot, 'screenshots');
  const profileDir = path.join(runRoot, 'chrome-profile');
  fs.mkdirSync(screenshotDir, { recursive: true });
  fs.mkdirSync(profileDir, { recursive: true });

  const { server, setScenario, setClockNowMs, getClockNowMs } = createStaticAndApiServer();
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
        const mockPayload = buildMockOpenMeteoResponse(params.request.url, getClockNowMs());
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

    // 注入首帧探针 + 可选 URL 时钟偏移（仅供 E6/E7 精准对齐秋分/冬至正日实测天气胶囊）
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        (() => {
          const clockMsParam = new URLSearchParams(location.search).get('clock_ms');
          if (clockMsParam) {
            const fixedNow = Number(clockMsParam);
            if (Number.isFinite(fixedNow)) {
              const RealDate = Date;
              const offset = fixedNow - RealDate.now();
              class ShiftedDate extends RealDate {
                constructor(...args) {
                  if (args.length === 0) super(RealDate.now() + offset);
                  else super(...args);
                }
                static now() {
                  return RealDate.now() + offset;
                }
              }
              window.Date = ShiftedDate;
            }
          }
          window.__firstFrameProbe = null;
          document.addEventListener('DOMContentLoaded', () => {
            const cs = getComputedStyle(document.documentElement);
            window.__firstFrameProbe = {
              theme: document.documentElement.dataset.theme,
              colorScheme: document.documentElement.style.colorScheme,
              bg: cs.backgroundColor,
            };
          });
        })();
      `,
    });

    // ==================== E1: 系统 prefers-color-scheme: dark 冷启 Zero-FOUC ====================
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'dark' }],
    });
    await reloadAndWait(cdp, baseUrl);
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
    assert.equal(e1.probe?.bg, 'rgb(14, 20, 25)', 'E1: DOMContentLoaded root backgroundColor must be #0E1419 rgb(14, 20, 25)');
    assert.equal(e1.theme, 'xuanmi', 'E1: live data-theme must stay xuanmi');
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

    // ==================== E4: 设置页三宫格切换 light -> dark -> system + 严格关窗断言 ====================
    const openedSettings = await cdp.eval(`(() => {
      const btn = document.querySelector('button[aria-label="设置"]');
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert.equal(openedSettings, true, 'E4: settings trigger button must exist');
    await waitForSelector(cdp, '[data-theme-option="light"]');
    await assertModalOpened(cdp, 'E4-settings', '界面皮肤');
    await sleep(250);
    await saveScreenshot(cdp, screenshotDir, '06-settings-dark');

    await cdp.eval(`document.querySelector('[data-theme-option="light"]').click()`);
    await sleep(300);
    const e4Light = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      checked: document.querySelector('[data-theme-option="light"]').getAttribute('aria-checked'),
      mode: JSON.parse(localStorage.getItem('hgtc_settings_v1') || '{}').themeMode,
    })`);
    assert.equal(e4Light.theme, 'xuanzhi');
    assert.equal(e4Light.checked, 'true');
    assert.equal(e4Light.mode, 'light');

    await cdp.eval(`document.querySelector('[data-theme-option="dark"]').click()`);
    await sleep(300);
    const e4Dark = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      checked: document.querySelector('[data-theme-option="dark"]').getAttribute('aria-checked'),
      mode: JSON.parse(localStorage.getItem('hgtc_settings_v1') || '{}').themeMode,
    })`);
    assert.equal(e4Dark.theme, 'xuanmi');
    assert.equal(e4Dark.checked, 'true');
    assert.equal(e4Dark.mode, 'dark');

    await cdp.eval(`document.querySelector('[data-theme-option="system"]').click()`);
    await sleep(300);
    const e4System = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      checked: document.querySelector('[data-theme-option="system"]').getAttribute('aria-checked'),
      mode: JSON.parse(localStorage.getItem('hgtc_settings_v1') || '{}').themeMode,
    })`);
    assert.equal(e4System.theme, 'xuanmi');
    assert.equal(e4System.checked, 'true');
    assert.equal(e4System.mode, 'system');

    await closeOpenDialogsAndAssert(cdp, 'E4-settings-close');
    console.log('[E4] PASS — Settings 3-card radio cycle & strict dialog close verified');

    // ==================== E5: 深色全视图与弹窗真暴露遍历、零纯白漏网块与零横向溢出 ====================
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
    await assertMainViewUnobstructed(
      cdp,
      'home-top',
      `Boolean(document.querySelector('button[aria-label="打开城市列表抽屉"]'))`
    );
    await sleep(300);
    await saveScreenshot(cdp, screenshotDir, '01-home-top-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'home-top'));

    await cdp.eval(`(() => {
      const scroller = document.querySelector('.overflow-y-auto') || document.scrollingElement;
      if (scroller) scroller.scrollTop = 640;
      window.scrollTo(0, 640);
    })()`);
    await sleep(350);
    await assertMainViewUnobstructed(
      cdp,
      'home-scrolled',
      `Boolean(document.querySelector('button[aria-label="打开城市列表抽屉"]'))`
    );
    await saveScreenshot(cdp, screenshotDir, '02-home-scrolled-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'home-scrolled'));
    await cdp.eval(`(() => {
      const scroller = document.querySelector('.overflow-y-auto') || document.scrollingElement;
      if (scroller) scroller.scrollTop = 0;
      window.scrollTo(0, 0);
    })()`);
    await sleep(220);

    // 1b. 打开城市抽屉
    await cdp.eval(`document.querySelector('button[aria-label="打开城市列表抽屉"]').click()`);
    await sleep(320);
    await assertModalOpened(cdp, 'city-drawer', '城市列表');
    await saveScreenshot(cdp, screenshotDir, '07-city-drawer-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'city-drawer'));
    await closeOpenDialogsAndAssert(cdp, 'city-drawer-close');

    // 1c. 打开分享卡片弹窗（仅审壳层，明信片预览图按契约保留宣纸）
    await cdp.eval(`document.querySelector('button[aria-label="生成天气分享卡片"]').click()`);
    await sleep(350);
    await assertModalOpened(cdp, 'share-modal', '分享');
    await saveScreenshot(cdp, screenshotDir, '08-share-modal-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'share-modal'));
    await closeOpenDialogsAndAssert(cdp, 'share-modal-close');

    // 1d. 打开 24h 逐时详情弹窗
    const openedHourly = await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('详情'));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert.equal(openedHourly, true, 'E5: expected hourly detail trigger button');
    await sleep(320);
    await assertModalOpened(cdp, 'hourly-detail-modal', '逐时');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'hourly-detail-modal'));
    await closeOpenDialogsAndAssert(cdp, 'hourly-detail-close');

    // 1e. 打开观景志弹窗（朝晚霞与潮汐）
    const openedScenic = await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('详报'));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert.equal(openedScenic, true, 'E5: expected Scenic detail trigger button');
    await sleep(340);
    await assertModalOpened(cdp, 'scenic-modal', '观景志');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'scenic-modal'));
    await closeOpenDialogsAndAssert(cdp, 'scenic-modal-close');

    // 2. 15天 Tab（折线 + 柱状）
    await clickTabAndWait(cdp, '15天');
    await assertMainViewUnobstructed(
      cdp,
      'day15-view',
      `document.body.innerText.includes('未来 15 天') || document.body.innerText.includes('15天')`
    );
    await saveScreenshot(cdp, screenshotDir, '03-day15-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'day15-view'));

    const switchedBar = await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').trim() === '柱状');
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert.equal(switchedBar, true, 'E5: expected Day15 bar-chart toggle button');
    await sleep(260);
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'day15-bar'));

    // 3. 40天 Tab（图表 + 单日卡 + 全屏横看）
    await clickTabAndWait(cdp, '40天');
    await assertMainViewUnobstructed(
      cdp,
      'day40-view',
      `document.body.innerText.includes('40天') || document.body.innerText.includes('趋势')`
    );
    await saveScreenshot(cdp, screenshotDir, '04-day40-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'day40-view'));

    const openedFullscreen = await cdp.eval(`(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('全屏'));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    assert.equal(openedFullscreen, true, 'E5: expected Day40 fullscreen button');
    await sleep(320);
    await assertModalOpened(cdp, 'day40-fullscreen', '40天');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'day40-fullscreen'));
    await closeOpenDialogsAndAssert(cdp, 'day40-fullscreen-close');

    // 4. 日历 Tab（节气头 + 黄历 + 月历 + 灵符）
    await clickTabAndWait(cdp, '日历');
    await assertMainViewUnobstructed(
      cdp,
      'calendar-view',
      `document.body.innerText.includes('月历') && document.body.innerText.includes('单日')`
    );
    await saveScreenshot(cdp, screenshotDir, '05-calendar-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'calendar-view'));

    await cdp.eval(`(() => {
      const scroller = document.querySelector('.overflow-y-auto') || document.scrollingElement;
      if (scroller) scroller.scrollTop = 620;
      window.scrollTo(0, 620);
    })()`);
    await sleep(320);
    await assertMainViewUnobstructed(
      cdp,
      'calendar-lower',
      `document.body.innerText.includes('月历') && document.body.innerText.includes('单日')`
    );
    await saveScreenshot(cdp, screenshotDir, '09-calendar-lower-dark');
    assertCleanScan(await scanWhiteLeaksAndOverflow(cdp, 'calendar-lower'));

    console.log(`[E5] PASS — Scanned ${scans.length} truly unobstructed dark screens/modals with 0 pure-white leaks and 0px overflow`);

    // ==================== E6: 晴昼/晴夜 + 秋分/冬至非空过天气胶囊零双日月 DOM 实证 ====================
    async function verifySolarTermHeaderNonVacuous(termSpec, expectedSlug, screenshotName) {
      setScenario('clear_day');
      setClockNowMs(termSpec.noonUtcMs);
      await cdp.eval(`(() => {
        for (const k of Object.keys(localStorage)) {
          if (k.startsWith('wgfy_cache_v1_')) localStorage.removeItem(k);
        }
      })()`);
      await reloadAndWait(cdp, `${baseUrl}?clock_ms=${termSpec.noonUtcMs}`);
      await waitForSelector(cdp, 'nav[aria-label="主视图切换"]');
      await sleep(500);
      await clickTabAndWait(cdp, '日历');
      await assertMainViewUnobstructed(
        cdp,
        `e6-${expectedSlug}`,
        `Boolean(document.querySelector('[data-solar-term-slug]'))`
      );
      const probe = await cdp.eval(`(() => {
        const header = document.querySelector('[data-solar-term-slug]');
        const pill = document.querySelector('[data-solar-term-weather-pill="true"]');
        return {
          slug: header?.getAttribute('data-solar-term-slug') || null,
          pillExists: Boolean(pill),
          pillText: pill ? (pill.textContent || '').trim() : '',
          pillSvgCount: pill ? pill.querySelectorAll('svg').length : -1,
        };
      })()`);
      assert.equal(probe.slug, expectedSlug, `E6: expected ${expectedSlug}, got ${JSON.stringify(probe)}`);
      assert.equal(probe.pillExists, true, `E6 [${expectedSlug}]: weather pill MUST render (no vacuous truth)`);
      assert.ok(probe.pillText.length > 0, `E6 [${expectedSlug}]: weather pill text must be non-empty`);
      assert.equal(probe.pillSvgCount, 0, `E6 [${expectedSlug}]: weather pill must hide icon SVG`);
      if (screenshotName) {
        await saveScreenshot(cdp, screenshotDir, screenshotName);
      }
      return probe;
    }

    const qiufen = await verifySolarTermHeaderNonVacuous(qiufenTerm, '16-qiufen', '10-calendar-qiufen-dark');
    const dongzhi = await verifySolarTermHeaderNonVacuous(dongzhiTerm, '22-dongzhi', null);

    // 恢复真实时钟，实测首页晴日 (sunny-01.jpg) 与晴夜 (night-01.jpg) 零双日月圆盘
    setClockNowMs(null);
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
      await assertMainViewUnobstructed(
        cdp,
        `e6-${sceneMode}`,
        `Boolean(document.querySelector('button[aria-label="打开城市列表抽屉"]'))`
      );

      const probe = await cdp.eval(`(() => {
        const discs = document.querySelectorAll('[data-emblem-disc-count="1"]').length;
        const heroScene = document.querySelector('.hero-scene');
        const artShift = heroScene?.getAttribute('data-art-shift') === 'true';
        const bgImage = heroScene ? getComputedStyle(heroScene).backgroundImage : '';
        return { discs, artShift, bgImage };
      })()`);
      assert.equal(probe.discs, 0, `E6 [${sceneMode}]: celestial scene must render 0 emblem disc SVGs`);
      if (sceneMode === 'clear_night') {
        assert.equal(probe.artShift, true, 'E6 [clear_night]: night-01 must activate data-art-shift="true"');
        assert.ok(
          probe.bgImage.includes('/scenes/night-01.jpg') && !probe.bgImage.includes('/assets/scenes/'),
          `E6 [clear_night]: night-01.jpg must resolve to /scenes/night-01.jpg, got ${probe.bgImage}`
        );
        await saveScreenshot(cdp, screenshotDir, '11-home-night01-dark');
      } else {
        assert.ok(
          probe.bgImage.includes('/scenes/sunny-01.jpg') && !probe.bgImage.includes('/assets/scenes/'),
          `E6 [clear_day]: sunny-01.jpg must resolve to /scenes/sunny-01.jpg, got ${probe.bgImage}`
        );
        await saveScreenshot(cdp, screenshotDir, '12-home-sunny01-dark');
      }
    }
    console.log(
      '[E6] PASS — Zero dual celestial verified (non-vacuous):',
      JSON.stringify({ qiufen: qiufen.pillText, dongzhi: dongzhi.pillText })
    );

    // ==================== E7: 浅色模式（宣纸宋瓷）五屏回归实渲染与零退化核验 ====================
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'light' }],
    });
    setScenario('clear_day');
    setClockNowMs(null);
    await cdp.eval(`(() => {
      const s = JSON.parse(localStorage.getItem('hgtc_settings_v1') || '{}');
      localStorage.setItem('hgtc_settings_v1', JSON.stringify({ ...s, theme: 'xuanzhi', themeMode: 'light' }));
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith('wgfy_cache_v1_')) localStorage.removeItem(k);
      }
    })()`);
    await reloadAndWait(cdp, `${baseUrl}?light_e7=sunny`);
    await waitForSelector(cdp, 'nav[aria-label="主视图切换"]');
    await sleep(550);

    await assertMainViewUnobstructed(
      cdp,
      'e7-light-home-sunny',
      `document.documentElement.dataset.theme === 'xuanzhi'`
    );
    const lightSunnyProbe = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      discs: document.querySelectorAll('[data-emblem-disc-count="1"]').length,
      overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
    })`);
    assert.equal(lightSunnyProbe.theme, 'xuanzhi');
    assert.equal(lightSunnyProbe.discs, 0);
    assert.equal(lightSunnyProbe.overflow, 0);
    await saveScreenshot(cdp, screenshotDir, '13-light-home-sunny01');

    // 浅色 night-01 星夜单月 + 60px 下移羽化
    setScenario('clear_night');
    await cdp.eval(`(() => {
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith('wgfy_cache_v1_')) localStorage.removeItem(k);
      }
    })()`);
    await reloadAndWait(cdp, `${baseUrl}?light_e7=night01`);
    await waitForSelector(cdp, 'nav[aria-label="主视图切换"]');
    await sleep(550);
    await assertMainViewUnobstructed(
      cdp,
      'e7-light-home-night01',
      `document.documentElement.dataset.theme === 'xuanzhi'`
    );
    const lightNightProbe = await cdp.eval(`({
      theme: document.documentElement.dataset.theme,
      discs: document.querySelectorAll('[data-emblem-disc-count="1"]').length,
      artShift: document.querySelector('[data-art-shift="true"]') !== null,
      overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
    })`);
    assert.equal(lightNightProbe.theme, 'xuanzhi');
    assert.equal(lightNightProbe.discs, 0);
    assert.equal(lightNightProbe.artShift, true);
    assert.equal(lightNightProbe.overflow, 0);
    await saveScreenshot(cdp, screenshotDir, '14-light-home-night01');

    // 浅色 15天
    await clickTabAndWait(cdp, '15天');
    await assertMainViewUnobstructed(
      cdp,
      'e7-light-day15',
      `document.documentElement.dataset.theme === 'xuanzhi' && (document.body.innerText.includes('未来 15 天') || document.body.innerText.includes('15天'))`
    );
    assert.equal(
      await cdp.eval(`Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))`),
      0
    );
    await saveScreenshot(cdp, screenshotDir, '15-light-day15');

    // 浅色 40天
    await clickTabAndWait(cdp, '40天');
    await assertMainViewUnobstructed(
      cdp,
      'e7-light-day40',
      `document.documentElement.dataset.theme === 'xuanzhi' && (document.body.innerText.includes('40天') || document.body.innerText.includes('趋势'))`
    );
    assert.equal(
      await cdp.eval(`Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))`),
      0
    );
    await saveScreenshot(cdp, screenshotDir, '16-light-day40');

    // 浅色 日历（冬至正日 + 非空过天气胶囊无图标）
    const lightDongzhi = await verifySolarTermHeaderNonVacuous(
      dongzhiTerm,
      '22-dongzhi',
      '17-light-calendar-dongzhi'
    );
    assert.equal(await cdp.eval(`document.documentElement.dataset.theme`), 'xuanzhi');
    assert.equal(
      await cdp.eval(`Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))`),
      0
    );
    console.log(
      '[E7] PASS — Light mode (xuanzhi) 5-screen regression verified:',
      JSON.stringify({ dongzhiPill: lightDongzhi.pillText })
    );

    // ==================== E8: 设置弹窗内亮↔暗往返切换顶部状态栏与根背景同步断言 ====================
    function hexToRgbString(hex) {
      const clean = hex.replace(/^#/, '');
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      return `rgb(${r}, ${g}, ${b})`;
    }

    async function toggleThemeViaSettingsAndAssertTopChrome(mode, expectedHex, stepLabel) {
      const opened = await cdp.eval(`(() => {
        const btn = document.querySelector('button[aria-label="设置"], button[aria-label="打开设置"], button[aria-label="设置与数据源"]');
        if (!btn) return false;
        btn.click();
        return true;
      })()`);
      assert.equal(opened, true, `E8 [${stepLabel}]: settings trigger button must exist`);
      await waitForSelector(cdp, `[data-theme-option="${mode}"]`);
      await assertModalOpened(cdp, `E8-${stepLabel}`, '界面皮肤');
      await cdp.eval(`document.querySelector('[data-theme-option="${mode}"]').click()`);
      await sleep(160);
      await closeOpenDialogsAndAssert(cdp, `E8-${stepLabel}-close`);
      await sleep(340);

      const state = await cdp.eval(`(() => {
        const metas = [...document.querySelectorAll('meta[name="theme-color"]')];
        const root = document.documentElement;
        return {
          theme: root.dataset.theme,
          metaCount: metas.length,
          metaContent: metas[0]?.getAttribute('content') || '',
          metaHasMedia: metas.some((m) => m.hasAttribute('media')),
          topVar: getComputedStyle(root).getPropertyValue('--top-theme-color').trim(),
          rootBg: getComputedStyle(root).backgroundColor,
        };
      })()`);
      assert.equal(state.metaCount, 1, `E8 [${stepLabel}]: head must contain exactly 1 meta[name="theme-color"], got ${state.metaCount}`);
      assert.equal(state.metaHasMedia, false, `E8 [${stepLabel}]: meta[name="theme-color"] must not retain media attr`);
      assert.equal(state.metaContent.toUpperCase(), expectedHex.toUpperCase(), `E8 [${stepLabel}]: meta content mismatch -> ${JSON.stringify(state)}`);
      assert.equal(state.topVar.toUpperCase(), expectedHex.toUpperCase(), `E8 [${stepLabel}]: --top-theme-color mismatch -> ${JSON.stringify(state)}`);
      assert.equal(state.rootBg, hexToRgbString(expectedHex), `E8 [${stepLabel}]: root backgroundColor mismatch -> ${JSON.stringify(state)}`);
      return state;
    }

    // E8a: 二级页（15天）light -> dark -> light 往返切换
    setClockNowMs(null);
    setScenario('clear_day');
    await reloadAndWait(cdp, `${baseUrl}?e8=day15`);
    await waitForSelector(cdp, 'nav[aria-label="主视图切换"]');
    await sleep(450);
    await clickTabAndWait(cdp, '15天');
    await assertMainViewUnobstructed(cdp, 'e8-day15', `document.body.innerText.includes('15天')`);
    await toggleThemeViaSettingsAndAssertTopChrome('light', '#F5F2EB', 'day15-light-1');
    await toggleThemeViaSettingsAndAssertTopChrome('dark', '#0E1419', 'day15-dark');
    await toggleThemeViaSettingsAndAssertTopChrome('light', '#F5F2EB', 'day15-light-2');

    // E8b: 首页白昼晴（sunny-01.jpg）dark -> light 往返切换
    await clickTabAndWait(cdp, '今日');
    await assertMainViewUnobstructed(cdp, 'e8-home-sunny', `Boolean(document.querySelector('button[aria-label="打开城市列表抽屉"]'))`);
    await toggleThemeViaSettingsAndAssertTopChrome('dark', '#2A302D', 'home-sunny-dark');
    await toggleThemeViaSettingsAndAssertTopChrome('light', '#C5CAA0', 'home-sunny-light');

    // E8c: 首页星夜（night-01.jpg）light -> dark 往返切换，严禁出现 #182b45 水平色差断层
    setScenario('clear_night');
    await cdp.eval(`(() => {
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith('wgfy_cache_v1_')) localStorage.removeItem(k);
      }
    })()`);
    await reloadAndWait(cdp, `${baseUrl}?e8=night01`);
    await waitForSelector(cdp, 'nav[aria-label="主视图切换"]');
    await sleep(500);
    await assertMainViewUnobstructed(cdp, 'e8-home-night01', `Boolean(document.querySelector('button[aria-label="打开城市列表抽屉"]'))`);
    const e8NightLight = await toggleThemeViaSettingsAndAssertTopChrome('light', '#283466', 'home-night01-light');
    assert.notEqual(e8NightLight.metaContent.toLowerCase(), '#182b45');
    await toggleThemeViaSettingsAndAssertTopChrome('dark', '#283466', 'home-night01-dark');
    console.log('[E8] PASS — Settings modal round-trip top-chrome sync verified on day15 (#F5F2EB<->#0E1419), sunny-01 (#2A302D<->#C5CAA0), and night-01 (#283466 seamless)');

    assert.equal(consoleErrors.length, 0, `Unexpected console.error: ${JSON.stringify(consoleErrors)}`);
    assert.equal(pageErrors.length, 0, `Unexpected pageerror: ${JSON.stringify(pageErrors)}`);

    console.log(`[verify:dark-e2e] PASS — All E1-E8 gates passed | screenshots: ${screenshotDir}`);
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
