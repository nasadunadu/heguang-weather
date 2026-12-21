#!/usr/bin/env node
/**
 * 和光天气 · 同源楼宇级逆地理编码、地标搜索与 1km 气象数据代理服务（零外部依赖，Node 18+）
 *
 * 部署到服务器（默认 127.0.0.1:3891）并由 Nginx 反代 /api/regeo、/api/geo-search、/api/qweather：
 * - 支持 高德地图 Web 服务 (AMAP_KEY) 与 腾讯位置服务 (TENCENT_MAP_KEY) 双引擎热备
 * - 支持 和风天气 1km 格点实况 / 2h 雷达分钟降水 / 24h 逐时 / 官方预警 / 国控 AQI
 * - 自动完成浏览器 WGS-84 ↔ 国内 GCJ-02 坐标系精准互转
 * - 多层空间网格缓存 + 晴朗态省额节流 + 每日硬熔断，保护免费额度与零账单风险
 * - 内置安全防护：反代真实 IP 限流防伪造、SSRF 域名校验、最小权限健康探针与安全响应头
 *
 * 环境变量示例见 server/.env.example（生产环境存放于 600 权限的私有 env 文件，严禁入库）：
 *   PORT=3891
 *   HOST=127.0.0.1
 *   AMAP_KEY=<高德 Web 服务 Key>
 *   TENCENT_MAP_KEY=<腾讯位置服务 Key>
 *   QWEATHER_KEY=<和风天气 API Key>
 *   QWEATHER_HOST=<和风天气专属 API Host>
 *   PRIMARY_GEO_PROVIDER=amap       # 可选 tencent | amap
 *   TRUST_PROXY=true                # 经 Nginx 反代时开启（配合 proxy_set_header X-Real-IP $remote_addr）
 *   HEALTH_TOKEN=                   # 可选：公网查询详细配额/缓存状态时的 X-Health-Token
 *   ALLOWED_ORIGINS=                # 可选：逗号分隔的 CORS 白名单，留空为严格同源
 */

import http from 'node:http';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';

function sanitizeHost(raw) {
  const cleaned = String(raw || '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (!cleaned || cleaned.length > 253 || cleaned.includes('..') || !/^[a-z0-9.-]+$/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function parsePositiveInt(raw, fallback, min = 1, max = 1000000) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

const PORT = parsePositiveInt(process.env.PORT, 3891, 1, 65535);
const HOST = process.env.HOST || '127.0.0.1';
const AMAP_KEY = (process.env.AMAP_KEY || '').trim();
const TENCENT_KEY = (process.env.TENCENT_MAP_KEY || '').trim();
const QWEATHER_KEY = (process.env.QWEATHER_KEY || '').trim();
const QWEATHER_HOST = sanitizeHost(process.env.QWEATHER_HOST);
const PRIMARY = (process.env.PRIMARY_GEO_PROVIDER || (TENCENT_KEY ? 'tencent' : 'amap')).toLowerCase();
const TRUST_PROXY = (process.env.TRUST_PROXY || 'true').toLowerCase() !== 'false';
const ENFORCE_SAME_ORIGIN = (process.env.ENFORCE_SAME_ORIGIN || 'true').toLowerCase() !== 'false';
const SITE_ORIGIN = (process.env.SITE_ORIGIN || '').trim().replace(/\/$/, '');
const HEALTH_TOKEN = (process.env.HEALTH_TOKEN || '').trim();
const ALLOWED_ORIGINS = new Set(
  String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);
const BOT_UA_RE =
  /(curl|wget|python-requests|python-urllib|httpx|aiohttp|scrapy|go-http-client|java\/|okhttp|axios|node-fetch|undici|libwww|postman|insomnia|headless|phantomjs|selenium|playwright|puppeteer|gptbot|claudebot|bytespider|ccbot|bingbot|googlebot|yandexbot|baiduspider|semrush|ahrefs|mj12bot|dotbot|crawler|spider|\bbot\b)/i;

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const SEARCH_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const QW_OBS_TTL_MS = 3 * 60 * 1000;                    // 1km 实况（0.01°）：3 分钟（对齐上游实况刷新物理极限）
const QW_MANUAL_FRESH_FLOOR_MS = 30 * 1000;             // 手动刷新实况/雷达软冷底线：30 秒（下拉即刻穿透）
const QW_MIN_ACTIVE_TTL_MS = 3 * 60 * 1000;             // 1km 雷达短临（阴雨/多云潜在降雨态）：3 分钟（与 3m 实况同频消除相位滞后）
const QW_MIN_ECO_TTL_MS = 6 * 60 * 1000;                // 1km 雷达短临（晴朗态）：6 分钟（常态全天候实拉真雷达；仅 1400 节流态启用晴干省额跳过）
const QW_MIN_FIRST_RAIN_BREAK_AGE_MS = 3 * 60 * 1000;   // 初雨联动破锁：实况突发降水且晴天零回波雷达缓存超 3 分钟时自动作废重拉
const QW_HOURLY_TTL_MS = 10 * 60 * 1000;                // 1km 24h 逐时（0.01°）：10 分钟（及时同步整点/半点逐时订正）
const QW_HOURLY_MANUAL_FRESH_FLOOR_MS = 60 * 1000;      // 手动刷新 24h 逐时软冷底线：60 秒
const QW_DAILY_TTL_MS = 2 * 60 * 60 * 1000;             // 15 天日预报（0.15° ≈ 16km）：2 小时（及时跟进早/中/晚气象台订正，且跨零点硬失效）
const QW_DAILY_MANUAL_FRESH_FLOOR_MS = 3 * 60 * 1000;   // 手动刷新 15 天日预报软冷底线：3 分钟
const QW_DAILY_ROLLOVER_RETRY_MS = 5 * 60 * 1000;       // 零点上游暂未翻日时的短退避窗口：5 分钟（避免雪崩且对外已剔除昨日）
const QW_ALERT_ACTIVE_TTL_MS = 3 * 60 * 1000;           // 官方预警（0.05° ≈ 5.5km · 当前有预警）：3 分钟
const QW_ALERT_WET_TTL_MS = 4 * 60 * 1000;              // 官方预警（0.05° ≈ 5.5km · 阴雨态）：4 分钟
const QW_ALERT_ECO_TTL_MS = 6 * 60 * 1000;              // 官方预警（0.05° ≈ 5.5km · 晴朗态）：6 分钟
const QW_ALERT_MANUAL_FRESH_FLOOR_MS = 60 * 1000;       // 手动刷新官方预警软冷底线：60 秒
const QW_ALERT_HARD_TTL_MS = 20 * 60 * 1000;            // 官方预警硬过期上限：20 分钟（保留上游故障旧有效预警兜底窗口）
const QW_AQI_TTL_MS = 30 * 60 * 1000;                   // 国控 AQI（0.20° ≈ 22km）：30 分钟
const QW_AQI_MANUAL_FRESH_FLOOR_MS = 3 * 60 * 1000;     // 手动刷新国控 AQI 软冷底线：3 分钟
const QW_CACHE_FLUSH_INTERVAL_MS = 60 * 1000;  // 网格缓存快照节流落盘周期：60 秒
const QW_DAILY_THROTTLE_LIMIT = parsePositiveInt(process.env.QW_DAILY_THROTTLE_LIMIT, 1400, 10, 500000);
const QW_DAILY_HARD_LIMIT = parsePositiveInt(process.env.QW_DAILY_HARD_LIMIT, 1550, 20, 500000);
const RATE_LIMIT_PER_MIN = parsePositiveInt(process.env.RATE_LIMIT_PER_MIN, 40, 5, 600);
const MAX_CACHE_ENTRIES = 10000;
const MAX_URL_LENGTH = 512;
const STATS_DIR = (process.env.STATS_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'stats')).trim();
const FEISHU_ALERT_FILE = (
  process.env.FEISHU_ALERT_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), 'feishu-alert.json')
).trim();
const CAIYUN_SECRET_FILE = (
  process.env.CAIYUN_SECRET_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), 'caiyun-secret.json')
).trim();
const ENV_CAIYUN_APP_KEY = (process.env.CAIYUN_APP_KEY || '').trim();
const ENV_CAIYUN_APP_SECRET = (process.env.CAIYUN_APP_SECRET || '').trim();
const CAIYUN_BUNDLE_TTL_MS = 10 * 60 * 1000;      // 彩云 1km 接力整合缓存：10 分钟（手动刷新 30 秒软冷地板）
const QW_UPSTREAM_LIMIT_COOLDOWN_MS = 5 * 60 * 1000; // 和风上游报 402/429 时短暂切彩云接力 5 分钟后自动探测恢复
const ENV_FEISHU_WEBHOOK_URL = (process.env.FEISHU_WEBHOOK_URL || '').trim();
const ENV_FEISHU_WEBHOOK_SECRET = (process.env.FEISHU_WEBHOOK_SECRET || '').trim();
const ENV_FEISHU_APP_ID = (process.env.FEISHU_APP_ID || '').trim();
const ENV_FEISHU_APP_SECRET = (process.env.FEISHU_APP_SECRET || '').trim();
const ENV_FEISHU_RECEIVE_ID = (process.env.FEISHU_RECEIVE_ID || '').trim();
const ENV_FEISHU_RECEIVE_ID_TYPE = (process.env.FEISHU_RECEIVE_ID_TYPE || 'open_id').trim();
const STATS_MAX_FILE_BYTES = 50 * 1024 * 1024;
const TELEMETRY_EVENTS = new Set([
  'dl_view',
  'dl_apk_click',
  'dl_web_click',
  'dl_wx_copy',
  'app_dau',
  'app_open',
  'pwa_install',
  'app_crash',
]);
const TELEMETRY_ORIGIN_RE = /^https?:\/\/(weather\.mykkai\.com|k\.mykkai\.com|localhost(:\d+)?|127\.0\.0\.1(:\d+)?)(\/|\?|$)|^capacitor:\/\/localhost(\/|$)/i;
let statsDirReady = false;

function sanitizeToken(raw, maxLen = 24) {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '')
    .slice(0, maxLen);
}

function checkTelemetryOrigin(req) {
  if (!ENFORCE_SAME_ORIGIN || isLocalDirectRequest(req)) return true;
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].trim() : '';
  if (!ua || ua.length < 12 || BOT_UA_RE.test(ua)) return false;
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
  const secFetchSite = typeof req.headers['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'].trim().toLowerCase() : '';
  const xrw = typeof req.headers['x-requested-with'] === 'string' ? req.headers['x-requested-with'].trim() : '';
  if (origin && !TELEMETRY_ORIGIN_RE.test(origin)) return false;
  if (referer && !TELEMETRY_ORIGIN_RE.test(referer)) return false;
  return Boolean(
    (origin && TELEMETRY_ORIGIN_RE.test(origin)) ||
      (referer && TELEMETRY_ORIGIN_RE.test(referer)) ||
      secFetchSite === 'same-origin' ||
      secFetchSite === 'same-site' ||
      xrw === 'HeguangWeather'
  );
}

async function appendTelemetryEvent(req, url, ip) {
  const e = sanitizeToken(url.searchParams.get('e'), 20);
  if (!TELEMETRY_EVENTS.has(e)) return false;

  const bj = new Date(Date.now() + 8 * 3600 * 1000);
  const iso = bj.toISOString();
  const day = iso.slice(0, 10);
  const month = iso.slice(0, 7);
  const h = Number(iso.slice(11, 13));

  const rec = {
    day,
    h,
    e,
    d: sanitizeToken(url.searchParams.get('d'), 16) || 'anon',
    p: sanitizeToken(url.searchParams.get('p'), 16) || 'other',
    ch: sanitizeToken(url.searchParams.get('ch'), 16) || 'other',
    v: sanitizeToken(url.searchParams.get('v'), 16) || '',
    ip: crypto.createHash('sha256').update(`hg:${ip}`).digest('hex').slice(0, 10),
  };

  try {
    if (!statsDirReady) {
      await fs.mkdir(STATS_DIR, { recursive: true });
      statsDirReady = true;
    }
    const filePath = path.join(STATS_DIR, `${month}.jsonl`);
    try {
      const st = await fs.stat(filePath);
      if (st.size >= STATS_MAX_FILE_BYTES) return true;
    } catch {
      // file does not exist yet
    }
    await fs.appendFile(filePath, `${JSON.stringify(rec)}\n`, 'utf8');
  } catch {
    // 统计写入异常绝不影响主服务
  }
  return true;
}

const regeoCache = new Map();
const searchCache = new Map();
const qwObsCache = new Map();       // 0.01° (~1.1km) 1km 实况
const qwMinutelyCache = new Map();  // 0.01° (~1.1km) 1km 雷达短临
const qwHourlyCache = new Map();    // 0.01° (~1.1km) 1km 24h 逐时
const qwDailyCache = new Map();     // 0.15° (~16km) 市辖区级 15 天日预报
const qwAlertCache = new Map();     // 0.05° (~5.5km) 街道/镇级官方突发预警
const qwAqiCache = new Map();       // 0.20° (~22km) 市辖区级国控 AQI
const qwInflight = new Map();
const caiyunBundleCache = new Map(); // 0.01° (~1.1km) 彩云 1km 接力缓存（独立存储，不污染和风 15 天日预报缓存）
const caiyunInflight = new Map();
const rateMap = new Map();

const QW_CACHE_SNAPSHOT_VERSION = 2;
const QW_LEGACY_V1_GRID_DEGS = {
  obs: 0.01,
  minutely: 0.01,
  hourly: 0.03,
  daily: 0.15,
  alert: 0.15,
  aqi: 0.2,
  caiyun: 0.01,
};
const QW_CACHE_SNAPSHOT_SPECS = [
  { name: 'obs', gridDeg: 0.01, map: qwObsCache, maxTtlMs: QW_OBS_TTL_MS * 2, maxEntries: 500 },
  { name: 'minutely', gridDeg: 0.01, map: qwMinutelyCache, maxTtlMs: QW_MIN_ECO_TTL_MS * 2, maxEntries: 500 },
  { name: 'hourly', gridDeg: 0.01, map: qwHourlyCache, maxTtlMs: QW_HOURLY_TTL_MS * 2, maxEntries: 500 },
  { name: 'daily', gridDeg: 0.15, map: qwDailyCache, maxTtlMs: QW_DAILY_TTL_MS * 2, maxEntries: 300 },
  { name: 'alert', gridDeg: 0.05, map: qwAlertCache, maxTtlMs: QW_ALERT_HARD_TTL_MS, maxEntries: 400 },
  { name: 'aqi', gridDeg: 0.2, map: qwAqiCache, maxTtlMs: QW_AQI_TTL_MS * 2, maxEntries: 300 },
  { name: 'caiyun', gridDeg: 0.01, map: caiyunBundleCache, maxTtlMs: CAIYUN_BUNDLE_TTL_MS * 2, maxEntries: 300 },
];
const QW_PERSISTED_CACHE_MAPS = new Set(QW_CACHE_SNAPSHOT_SPECS.map((s) => s.map));
let qwCacheDirty = false;
let qwCacheRestoredEntries = 0;
let qwCacheLastSavedAt = 0;
let qwMinutelyEcoSkips = 0;

// 按北京时间自然日统计穿透到和风与彩云接力的上游请求量（仅有人访问且未命中缓存时计数，并跨重启持久化）
let qwQuotaDay = '';
let qwDailyCalls = 0;
let caiyunDailyCalls = 0;
let qwAlertsSent = { throttle: false, hard: false, upstreamLimit: false };
let qwQuotaLoaded = false;
let lastQwUpstreamLimitAt = 0;
let lastArchivedSummaryDay = '';

export function getBjDayKey(tsMs = Date.now()) {
  return new Date(tsMs + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

/** 将任意时间戳或含时区/UTC 的 ISO 字符串统一格式化为北京时间 +08:00（彻底杜绝前端直切少 8 小时） */
export function toBjIsoString(input) {
  if (input == null || input === '') return '';
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) return '';
    return `${new Date(input + 8 * 3600 * 1000).toISOString().slice(0, 19)}+08:00`;
  }
  const str = String(input).trim();
  if (!str) return '';
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(str)) {
    const ms = Date.parse(str);
    if (Number.isFinite(ms)) {
      return `${new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 19)}+08:00`;
    }
  }
  return str;
}

/** 实时过滤已过 expireTime 的失效预警，杜绝已解除预警在缓存期内继续展示 */
export function filterActiveAlerts(alerts, nowMs = Date.now()) {
  if (!Array.isArray(alerts)) return [];
  return alerts.filter((a) => {
    if (!a || typeof a !== 'object') return false;
    if (a.expireTime) {
      const expMs = Date.parse(String(a.expireTime));
      if (Number.isFinite(expMs) && expMs <= nowMs) return false;
    }
    return true;
  });
}

/** 仅保留北京时间今日及之后的日预报，彻底杜绝服务端下发昨日作为首日 */
export function sanitizeDailyForDay(daily15, todayBj = getBjDayKey()) {
  if (!Array.isArray(daily15)) return [];
  return daily15.filter((d) => d && typeof d.date === 'string' && d.date >= todayBj);
}

/**
 * 读取 15 天日预报缓存（强制北京时间自然日校验）：
 * - 只要写入日期早于今天（跨过 00:00），立即判定未命中缓存，必须回源拉取今日起算的新 15 天；
 * - 若零点刚过上游暂未翻日，仅用 5 分钟短退避且对外仍剔除昨日条目；
 * - 同时返回剔除昨日后的 fallback（仅在配额熔断或上游全挂时降级兜底，绝不下发过期昨日）。
 */
export function getFreshDailyCacheEntry(map, key, ttlMs, todayBj = getBjDayKey(), nowMs = Date.now()) {
  const hit = map.get(key);
  if (!hit || !Array.isArray(hit.val) || hit.val.length === 0) {
    return { fresh: null, fallback: [] };
  }
  const aligned = sanitizeDailyForDay(hit.val, todayBj);
  const cachedDay = getBjDayKey(hit.ts);
  const ageMs = nowMs - hit.ts;
  const firstDate = hit.val[0]?.date || '';

  if (cachedDay !== todayBj) {
    if (ageMs > QW_DAILY_TTL_MS * 2) map.delete(key);
    return { fresh: null, fallback: aligned };
  }
  if (firstDate < todayBj) {
    if (ageMs <= QW_DAILY_ROLLOVER_RETRY_MS && aligned.length >= 7) {
      return { fresh: aligned, fallback: aligned };
    }
    return { fresh: null, fallback: aligned };
  }
  if (ageMs > ttlMs) {
    return { fresh: null, fallback: aligned };
  }
  return { fresh: aligned, fallback: aligned };
}

function getQwQuotaFilePath() {
  return path.join(STATS_DIR, 'qw-quota.json');
}

function getQwCacheFilePath() {
  return path.join(STATS_DIR, 'qw-cache.json');
}

function getApiUvStateFilePath() {
  return path.join(STATS_DIR, 'api-uv-state.json');
}

function readSavedJsonSafe(filePath) {
  try {
    if (!filePath || !fsSync.existsSync(filePath)) return null;
    return JSON.parse(fsSync.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * 跨北京时间自然日清零前，自动将前一日和风穿透调用量、彩云接力量与客户端 API 请求总量
 * 幂等归档一条 `api_day_summary` 到对应月份 JSONL，彻底解决跨天后昨日调用总量无法回溯的问题。
 */
export function archiveDaySummarySync(
  prevDay,
  today = getBjDayKey(),
  hints = {},
  options = {}
) {
  if (!prevDay || typeof prevDay !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(prevDay)) return false;
  if (prevDay >= today) return false;
  if (lastArchivedSummaryDay === prevDay && !options.forceTest) return false;

  const dir = options.statsDir || STATS_DIR;
  const quotaFile = options.quotaFile || path.join(dir, 'qw-quota.json');
  const apiUvFile = options.apiUvFile || path.join(dir, 'api-uv-state.json');

  const savedQuota = readSavedJsonSafe(quotaFile);
  if (!options.forceTest && savedQuota?.lastArchivedDay === prevDay) {
    lastArchivedSummaryDay = prevDay;
    return false;
  }
  const savedUv = readSavedJsonSafe(apiUvFile);

  const qwCalls =
    typeof hints.qwCalls === 'number'
      ? Math.max(0, Math.floor(hints.qwCalls))
      : qwQuotaLoaded && qwQuotaDay === prevDay
        ? qwDailyCalls
        : savedQuota?.day === prevDay && Number.isFinite(Number(savedQuota.calls))
          ? Math.max(0, Math.floor(Number(savedQuota.calls)))
          : 0;

  const cyCalls =
    typeof hints.caiyunCalls === 'number'
      ? Math.max(0, Math.floor(hints.caiyunCalls))
      : qwQuotaLoaded && qwQuotaDay === prevDay
        ? caiyunDailyCalls
        : savedQuota?.day === prevDay && Number.isFinite(Number(savedQuota.caiyunCalls))
          ? Math.max(0, Math.floor(Number(savedQuota.caiyunCalls)))
          : 0;

  const apiReqs =
    typeof hints.apiReqs === 'number'
      ? Math.max(0, Math.floor(hints.apiReqs))
      : apiUvLoaded && apiUvDay === prevDay
        ? apiDailyReqs
        : savedUv?.day === prevDay && Number.isFinite(Number(savedUv.reqs))
          ? Math.max(0, Math.floor(Number(savedUv.reqs)))
          : 0;

  lastArchivedSummaryDay = prevDay;
  if (qwCalls <= 0 && cyCalls <= 0 && apiReqs <= 0) return false;

  try {
    fsSync.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `${prevDay.slice(0, 7)}.jsonl`);
    try {
      const st = fsSync.statSync(filePath);
      if (st.size >= STATS_MAX_FILE_BYTES) return false;
    } catch {
      // file does not exist yet
    }
    const rec = {
      ts: Date.now(),
      day: prevDay,
      e: 'api_day_summary',
      qwCalls,
      caiyunCalls: cyCalls,
      apiReqs,
    };
    fsSync.appendFileSync(filePath, `${JSON.stringify(rec)}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}

const API_PLAT_KEYS = ['android_app', 'ios_pwa', 'ios_web', 'android_web', 'desktop', 'other'];
const API_UV_MAX_SET_SIZE = 50000;
let apiUvDay = '';
let apiUvLoaded = false;
let apiUvDirty = false;
let apiDailyReqs = 0;
let apiUniqueIps = new Set();
let apiUniqueDevs = new Set();
let apiPlatDevs = Object.fromEntries(API_PLAT_KEYS.map((k) => [k, new Set()]));

function resetApiUvMemory(day) {
  apiUvDay = day;
  apiDailyReqs = 0;
  apiUniqueIps = new Set();
  apiUniqueDevs = new Set();
  apiPlatDevs = Object.fromEntries(API_PLAT_KEYS.map((k) => [k, new Set()]));
}

export function loadApiUvStateSync(filePath = getApiUvStateFilePath()) {
  const today = getBjDayKey();
  apiUvLoaded = true;
  resetApiUvMemory(today);
  try {
    if (!fsSync.existsSync(filePath)) return 0;
    const raw = fsSync.readFileSync(filePath, 'utf8');
    const saved = JSON.parse(raw);
    if (!saved || saved.day !== today) {
      if (saved?.day && typeof saved.day === 'string' && saved.day < today) {
        const dir = path.dirname(filePath);
        archiveDaySummarySync(
          saved.day,
          today,
          { apiReqs: Number.isFinite(Number(saved.reqs)) ? Math.max(0, Math.floor(Number(saved.reqs))) : 0 },
          { statsDir: dir, quotaFile: path.join(dir, 'qw-quota.json'), apiUvFile: filePath }
        );
      }
      return 0;
    }
    apiDailyReqs = Number.isFinite(Number(saved.reqs)) ? Math.max(0, Math.floor(Number(saved.reqs))) : 0;
    if (Array.isArray(saved.ipHashes)) {
      for (const h of saved.ipHashes) {
        if (typeof h === 'string' && h && apiUniqueIps.size < API_UV_MAX_SET_SIZE) apiUniqueIps.add(h);
      }
    }
    if (Array.isArray(saved.devHashes)) {
      for (const h of saved.devHashes) {
        if (typeof h === 'string' && h && apiUniqueDevs.size < API_UV_MAX_SET_SIZE) apiUniqueDevs.add(h);
      }
    }
    if (saved.platDevs && typeof saved.platDevs === 'object') {
      for (const k of API_PLAT_KEYS) {
        const arr = saved.platDevs[k];
        if (!Array.isArray(arr)) continue;
        for (const h of arr) {
          if (typeof h === 'string' && h && apiPlatDevs[k].size < API_UV_MAX_SET_SIZE) {
            apiPlatDevs[k].add(h);
          }
        }
      }
    }
    apiUvDirty = false;
    return apiUniqueDevs.size;
  } catch {
    return 0;
  }
}

function ensureApiUvDay() {
  const today = getBjDayKey();
  if (!apiUvLoaded) {
    loadApiUvStateSync();
    return today;
  }
  if (apiUvDay !== today) {
    if (apiUvDay && apiUvDay < today) {
      archiveDaySummarySync(apiUvDay, today, { apiReqs: apiDailyReqs });
    }
    resetApiUvMemory(today);
    apiUvDirty = true;
  }
  return today;
}

function getApiTrafficToday() {
  const day = ensureApiUvDay();
  const byPlat = {};
  for (const k of API_PLAT_KEYS) {
    byPlat[k] = apiPlatDevs[k].size;
  }
  return {
    day,
    reqs: apiDailyReqs,
    uniqueIps: apiUniqueIps.size,
    uniqueDevs: apiUniqueDevs.size,
    byPlat,
  };
}

export function saveApiUvStateSync(filePath = getApiUvStateFilePath()) {
  try {
    const day = ensureApiUvDay();
    const byPlat = {};
    const platDevs = {};
    for (const k of API_PLAT_KEYS) {
      byPlat[k] = apiPlatDevs[k].size;
      platDevs[k] = Array.from(apiPlatDevs[k]);
    }
    const payload = JSON.stringify({
      version: 1,
      day,
      savedAt: Date.now(),
      reqs: apiDailyReqs,
      uniqueIps: apiUniqueIps.size,
      uniqueDevs: apiUniqueDevs.size,
      byPlat,
      ipHashes: Array.from(apiUniqueIps),
      devHashes: Array.from(apiUniqueDevs),
      platDevs,
    });
    fsSync.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    fsSync.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
    fsSync.renameSync(tmpPath, filePath);
    try {
      fsSync.chmodSync(filePath, 0o600);
    } catch {
      // ignore chmod fallback
    }
    apiUvDirty = false;
    return apiUniqueDevs.size;
  } catch {
    return 0;
  }
}

function detectApiClientPlatform(req) {
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim().toLowerCase() : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim().toLowerCase() : '';
  const xrw = typeof req.headers['x-requested-with'] === 'string' ? req.headers['x-requested-with'].trim() : '';

  if (/Android/i.test(ua)) {
    if (
      /;\s*wv\)/i.test(ua) ||
      /Capacitor/i.test(ua) ||
      xrw === 'HeguangWeather' ||
      origin === 'capacitor://localhost' ||
      origin === 'https://localhost'
    ) {
      return 'android_app';
    }
    return 'android_web';
  }
  if (/iPhone|iPad|CPU OS/i.test(ua)) {
    return referer.includes('?pwa=') || referer.includes('&pwa=') ? 'ios_pwa' : 'ios_web';
  }
  if (/Macintosh|Windows NT|X11;\s*Linux/i.test(ua)) {
    return 'desktop';
  }
  return 'other';
}

function recordApiTraffic(req, clientIp) {
  if (!clientIp || isLocalDirectRequest(req)) return;
  const day = ensureApiUvDay();
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].trim() : '';
  const ipHash = crypto.createHash('sha256').update(clientIp).digest('hex').slice(0, 12);
  const devHash = crypto.createHash('sha256').update(`${clientIp}|${ua}`).digest('hex').slice(0, 12);
  const plat = detectApiClientPlatform(req);

  apiDailyReqs += 1;
  if (apiUniqueIps.size < API_UV_MAX_SET_SIZE) apiUniqueIps.add(ipHash);
  const isFirstDevToday = !apiUniqueDevs.has(devHash);
  if (isFirstDevToday && apiUniqueDevs.size < API_UV_MAX_SET_SIZE) {
    apiUniqueDevs.add(devHash);
  }
  if (apiPlatDevs[plat] && apiPlatDevs[plat].size < API_UV_MAX_SET_SIZE) {
    apiPlatDevs[plat].add(devHash);
  }
  apiUvDirty = true;

  if (!isFirstDevToday) return;

  const bj = new Date(Date.now() + 8 * 3600 * 1000);
  const iso = bj.toISOString();
  const month = iso.slice(0, 7);
  const h = Number(iso.slice(11, 13));
  const rec = { day, h, e: 'api_uv', ip: ipHash, d: devHash, p: plat };

  void (async () => {
    try {
      if (!statsDirReady) {
        await fs.mkdir(STATS_DIR, { recursive: true });
        statsDirReady = true;
      }
      const filePath = path.join(STATS_DIR, `${month}.jsonl`);
      try {
        const st = await fs.stat(filePath);
        if (st.size >= STATS_MAX_FILE_BYTES) return;
      } catch {
        // file does not exist yet
      }
      await fs.appendFile(filePath, `${JSON.stringify(rec)}\n`, 'utf8');
    } catch {
      // 底层去重统计写入异常绝不影响主业务
    }
  })();
}

function isValidGridKeyForDeg(key, gridDeg) {
  if (typeof key !== 'string') return false;
  const m = /^(-?\d+\.\d{2}),(-?\d+\.\d{2})$/.exec(key);
  if (!m) return false;
  const latCents = Math.round(Number(m[1]) * 100);
  const lonCents = Math.round(Number(m[2]) * 100);
  const stepCents = Math.round(gridDeg * 100);
  if (!Number.isFinite(latCents) || !Number.isFinite(lonCents) || stepCents <= 0) return false;
  return Math.abs(latCents % stepCents) === 0 && Math.abs(lonCents % stepCents) === 0;
}

export function loadQwCacheSnapshotSync(filePath = getQwCacheFilePath()) {
  let restored = 0;
  try {
    if (!fsSync.existsSync(filePath)) return 0;
    const raw = fsSync.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.caches) return 0;
    const now = Date.now();
    const todayBj = getBjDayKey(now);
    const quotaMode = getQwQuotaState().mode;
    const snapVersion = Number(parsed.version || 1);
    const savedGridDegs =
      parsed.gridDegs && typeof parsed.gridDegs === 'object' ? parsed.gridDegs : null;

    for (const spec of QW_CACHE_SNAPSHOT_SPECS) {
      spec.map.clear();
      const entries = parsed.caches[spec.name];
      if (!Array.isArray(entries)) continue;
      // 平滑丢弃旧空间粒度（如 v1 hourly 0.03° / 3km、alert 0.15° / 16km），杜绝网格升级后缓存 key 错位读取
      const sourceGridDeg =
        savedGridDegs && typeof savedGridDegs[spec.name] === 'number'
          ? savedGridDegs[spec.name]
          : snapVersion < 2
            ? QW_LEGACY_V1_GRID_DEGS[spec.name]
            : spec.gridDeg;
      if (typeof sourceGridDeg !== 'number' || Math.abs(sourceGridDeg - spec.gridDeg) > 1e-6) {
        continue;
      }
      const valid = entries
        .filter((item) => {
          if (
            !Array.isArray(item) ||
            typeof item[0] !== 'string' ||
            !isValidGridKeyForDeg(item[0], spec.gridDeg) ||
            !item[1] ||
            typeof item[1].ts !== 'number' ||
            now - item[1].ts > spec.maxTtlMs
          ) {
            return false;
          }
          if (spec.name === 'minutely' && item[1].val?.ecoSkipped && quotaMode !== 'throttle') {
            return false;
          }
          if (spec.name === 'daily') {
            return (
              getBjDayKey(item[1].ts) === todayBj &&
              Array.isArray(item[1].val) &&
              item[1].val.length > 0 &&
              typeof item[1].val[0]?.date === 'string' &&
              item[1].val[0].date >= todayBj
            );
          }
          return true;
        })
        .slice(-spec.maxEntries);
      for (const [k, rec] of valid) {
        spec.map.set(k, { ts: rec.ts, val: normalizeSnapshotCacheValue(spec.name, rec.val) });
        restored += 1;
      }
    }
    qwCacheRestoredEntries = restored;
  } catch {
    // 快照损坏或不可读时安全冷启，绝不阻塞主服务
  }
  return restored;
}

export function saveQwCacheSnapshotSync(filePath = getQwCacheFilePath()) {
  try {
    const now = Date.now();
    const todayBj = getBjDayKey(now);
    const caches = {};
    const gridDegs = {};
    let totalSaved = 0;
    for (const spec of QW_CACHE_SNAPSHOT_SPECS) {
      gridDegs[spec.name] = spec.gridDeg;
      const fresh = [];
      for (const [k, rec] of spec.map.entries()) {
        if (
          !rec ||
          typeof rec.ts !== 'number' ||
          now - rec.ts > spec.maxTtlMs ||
          !isValidGridKeyForDeg(k, spec.gridDeg)
        ) {
          spec.map.delete(k);
          continue;
        }
        if (
          spec.name === 'daily' &&
          (getBjDayKey(rec.ts) !== todayBj ||
            !Array.isArray(rec.val) ||
            rec.val.length === 0 ||
            typeof rec.val[0]?.date !== 'string' ||
            rec.val[0].date < todayBj)
        ) {
          spec.map.delete(k);
          continue;
        }
        fresh.push([k, rec]);
      }
      const trimmed = fresh.length > spec.maxEntries ? fresh.slice(-spec.maxEntries) : fresh;
      caches[spec.name] = trimmed;
      totalSaved += trimmed.length;
    }
    fsSync.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    fsSync.writeFileSync(
      tmpPath,
      JSON.stringify({ version: QW_CACHE_SNAPSHOT_VERSION, gridDegs, savedAt: now, caches }),
      { encoding: 'utf8', mode: 0o600 }
    );
    fsSync.renameSync(tmpPath, filePath);
    try {
      fsSync.chmodSync(filePath, 0o600);
    } catch {
      // ignore chmod fallback
    }
    qwCacheDirty = false;
    qwCacheLastSavedAt = now;
    return totalSaved;
  } catch {
    return 0;
  }
}

function persistQwQuotaStateSync() {
  try {
    ensureQwQuotaDay();
    fsSync.mkdirSync(STATS_DIR, { recursive: true });
    const payload = JSON.stringify({
      day: qwQuotaDay,
      calls: qwDailyCalls,
      caiyunCalls: caiyunDailyCalls,
      alerts: qwAlertsSent,
      lastArchivedDay: lastArchivedSummaryDay || undefined,
    });
    fsSync.writeFileSync(getQwQuotaFilePath(), payload, 'utf8');
  } catch {
    // ignore
  }
}

function ensureQwQuotaDay() {
  const today = getBjDayKey();
  if (!qwQuotaLoaded) {
    qwQuotaLoaded = true;
    try {
      const raw = fsSync.readFileSync(getQwQuotaFilePath(), 'utf8');
      const saved = JSON.parse(raw);
      if (typeof saved?.lastArchivedDay === 'string' && saved.lastArchivedDay) {
        lastArchivedSummaryDay = saved.lastArchivedDay;
      }
      if (saved && saved.day === today) {
        qwQuotaDay = today;
        qwDailyCalls = Number.isFinite(Number(saved.calls)) ? Math.max(0, Math.floor(Number(saved.calls))) : 0;
        caiyunDailyCalls = Number.isFinite(Number(saved.caiyunCalls))
          ? Math.max(0, Math.floor(Number(saved.caiyunCalls)))
          : 0;
        qwAlertsSent = {
          throttle: Boolean(saved.alerts?.throttle),
          hard: Boolean(saved.alerts?.hard),
          upstreamLimit: Boolean(saved.alerts?.upstreamLimit),
        };
      } else if (saved?.day && typeof saved.day === 'string' && saved.day < today) {
        archiveDaySummarySync(saved.day, today, {
          qwCalls: Number.isFinite(Number(saved.calls)) ? Math.max(0, Math.floor(Number(saved.calls))) : 0,
          caiyunCalls: Number.isFinite(Number(saved.caiyunCalls))
            ? Math.max(0, Math.floor(Number(saved.caiyunCalls)))
            : 0,
        });
      }
    } catch {
      // ignore first run
    }
  }
  if (qwQuotaDay !== today) {
    const prevDay = qwQuotaDay;
    if (prevDay && prevDay < today) {
      archiveDaySummarySync(prevDay, today, { qwCalls: qwDailyCalls, caiyunCalls: caiyunDailyCalls });
    }
    qwQuotaDay = today;
    qwDailyCalls = 0;
    caiyunDailyCalls = 0;
    qwAlertsSent = { throttle: false, hard: false, upstreamLimit: false };
    if (prevDay) persistQwQuotaState();
  }
  return today;
}

function persistQwQuotaState() {
  const payload = JSON.stringify({
    day: qwQuotaDay,
    calls: qwDailyCalls,
    caiyunCalls: caiyunDailyCalls,
    alerts: qwAlertsSent,
    lastArchivedDay: lastArchivedSummaryDay || undefined,
  });
  void fs
    .mkdir(STATS_DIR, { recursive: true })
    .then(() => fs.writeFile(getQwQuotaFilePath(), payload, 'utf8'))
    .catch(() => {});
}

function recordCaiyunRelayCall() {
  ensureQwQuotaDay();
  caiyunDailyCalls += 1;
  persistQwQuotaState();
}

function loadCaiyunConfig() {
  let appKey = ENV_CAIYUN_APP_KEY;
  let appSecret = ENV_CAIYUN_APP_SECRET;
  let authMode = 'v3_signature';

  if (CAIYUN_SECRET_FILE) {
    try {
      const raw = fsSync.readFileSync(CAIYUN_SECRET_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (!appKey && typeof parsed?.appKey === 'string') appKey = parsed.appKey.trim();
      if (!appSecret && typeof parsed?.appSecret === 'string') appSecret = parsed.appSecret.trim();
      if (typeof parsed?.authMode === 'string' && parsed.authMode.trim()) {
        authMode = parsed.authMode.trim();
      }
    } catch {
      // not configured yet
    }
  }

  if (appKey && appSecret) {
    return { appKey, appSecret, authMode };
  }
  return null;
}

function loadFeishuConfig() {
  let webhookUrl = ENV_FEISHU_WEBHOOK_URL;
  let secret = ENV_FEISHU_WEBHOOK_SECRET;
  let appId = ENV_FEISHU_APP_ID;
  let appSecret = ENV_FEISHU_APP_SECRET;
  let receiveId = ENV_FEISHU_RECEIVE_ID;
  let receiveIdType = ENV_FEISHU_RECEIVE_ID_TYPE || 'open_id';

  if (FEISHU_ALERT_FILE) {
    try {
      const raw = fsSync.readFileSync(FEISHU_ALERT_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (!appId && typeof parsed?.appId === 'string') appId = parsed.appId.trim();
      if (!appSecret && typeof parsed?.appSecret === 'string') appSecret = parsed.appSecret.trim();
      if (!receiveId && typeof parsed?.receiveId === 'string') receiveId = parsed.receiveId.trim();
      if (typeof parsed?.receiveIdType === 'string' && parsed.receiveIdType.trim()) {
        receiveIdType = parsed.receiveIdType.trim();
      }
      if (!webhookUrl && typeof parsed?.webhookUrl === 'string') webhookUrl = parsed.webhookUrl.trim();
      if (!secret && typeof parsed?.secret === 'string') secret = parsed.secret.trim();
    } catch {
      // not configured yet
    }
  }

  if (appId && appSecret && receiveId && /^(open_id|chat_id|user_id|union_id)$/.test(receiveIdType)) {
    return { mode: 'app', appId, appSecret, receiveId, receiveIdType };
  }
  if (/^https:\/\/open\.(feishu\.cn|larksuite\.com)\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9_-]+$/.test(webhookUrl)) {
    return { mode: 'webhook', webhookUrl, secret };
  }
  return null;
}

async function sendFeishuAlert(title, lines) {
  const cfg = loadFeishuConfig();
  if (!cfg) return { ok: false, reason: 'feishu_not_configured' };

  const text = [title, ...lines].join('\n');

  try {
    if (cfg.mode === 'app') {
      const tokenRes = await fetch('https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ app_id: cfg.appId, app_secret: cfg.appSecret }),
        signal: AbortSignal.timeout(5000),
      });
      const tokenJson = await tokenRes.json().catch(() => ({}));
      const tenantToken = typeof tokenJson?.tenant_access_token === 'string' ? tokenJson.tenant_access_token : '';
      if (!tokenRes.ok || !tenantToken) {
        return { ok: false, stage: 'token', status: tokenRes.status, code: tokenJson?.code ?? null };
      }
      const msgRes = await fetch(
        `https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=${encodeURIComponent(cfg.receiveIdType)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            Authorization: `Bearer ${tenantToken}`,
          },
          body: JSON.stringify({
            receive_id: cfg.receiveId,
            msg_type: 'text',
            content: JSON.stringify({ text }),
          }),
          signal: AbortSignal.timeout(5000),
        }
      );
      const msgJson = await msgRes.json().catch(() => ({}));
      const ok = msgRes.ok && msgJson?.code === 0;
      return { ok, mode: 'app', status: msgRes.status, code: msgJson?.code ?? null };
    }

    const body = { msg_type: 'text', content: { text } };
    if (cfg.secret) {
      const ts = String(Math.floor(Date.now() / 1000));
      body.timestamp = ts;
      body.sign = crypto
        .createHmac('sha256', `${ts}\n${cfg.secret}`)
        .update('')
        .digest('base64');
    }
    const res = await fetch(cfg.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    const data = await res.json().catch(() => ({}));
    const ok = res.ok && (data.code === 0 || data.StatusCode === 0);
    return { ok, mode: 'webhook', status: res.status, code: data.code ?? data.StatusCode ?? null };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'network_error' };
  }
}

function maybeNotifyQwQuota(triggerKind, extra = '') {
  ensureQwQuotaDay();
  if (triggerKind === 'throttle') {
    if (qwAlertsSent.throttle) return;
    qwAlertsSent.throttle = true;
    persistQwQuotaState();
    void sendFeishuAlert('【和光天气 · 和风配额预警】已进入省额节流态', [
      `当前调用：${qwDailyCalls} / ${QW_DAILY_HARD_LIMIT}（触发 ${QW_DAILY_THROTTLE_LIMIT} 预警线）`,
      `缓存网格：实况 ${qwObsCache.size} · 逐时 ${qwHourlyCache.size} · 15天 ${qwDailyCache.size}`,
      '系统动作：缓存有效期已自动翻倍延长，减缓上游消耗。',
      '建议：若晚间流量持续增长，可考虑扩容和风配额。',
    ]);
  } else if (triggerKind === 'hard') {
    if (qwAlertsSent.hard) return;
    qwAlertsSent.hard = true;
    persistQwQuotaState();
    const hasCaiyun = Boolean(loadCaiyunConfig());
    void sendFeishuAlert('【和光天气 · 和风配额顶格告警】已达每日硬上限', [
      `当前调用：${qwDailyCalls} / ${QW_DAILY_HARD_LIMIT}（100% 顶格）`,
      `缓存网格：实况 ${qwObsCache.size} · 逐时 ${qwHourlyCache.size} · 15天 ${qwDailyCache.size}`,
      hasCaiyun
        ? '系统动作：已自动切入彩云 1km 引擎无缝接力（优先命中已有和风缓存，新点位由彩云 1km 实况/24h/预警/AQI 承接）。'
        : '系统动作：已自动切入保护模式（优先命中已有网格缓存，新点位由前端 Open-Meteo 兜底）。',
      '待决策：请决定是否扩容和风配额，或继续由彩云无缝接力。',
    ]);
  } else if (triggerKind === 'upstreamLimit') {
    if (qwAlertsSent.upstreamLimit) return;
    qwAlertsSent.upstreamLimit = true;
    persistQwQuotaState();
    const hasCaiyun = Boolean(loadCaiyunConfig());
    void sendFeishuAlert('【和光天气 · 和风上游限流告警】平台返回配额/欠费错误', [
      `上游响应：HTTP ${extra || '402/429'}`,
      `本地计数：${qwDailyCalls} / ${QW_DAILY_HARD_LIMIT}`,
      hasCaiyun
        ? '系统动作：已自动切入彩云 1km 引擎无缝接力，保障用户无感访问。'
        : '待决策：和风平台侧可能已触达额度上限或账单限制，请检查控制台决定是否扩容或切源。',
    ]);
  }
}

export function resolveQwQuotaMode(
  calls,
  throttleLimit = QW_DAILY_THROTTLE_LIMIT,
  hardLimit = QW_DAILY_HARD_LIMIT
) {
  const mode =
    calls >= hardLimit
      ? 'guarded'
      : calls >= throttleLimit
        ? 'throttle'
        : 'normal';
  return { mode, ttlMult: mode === 'throttle' ? 2 : 1 };
}

function getQwQuotaState() {
  const today = ensureQwQuotaDay();
  const { mode, ttlMult } = resolveQwQuotaMode(qwDailyCalls);
  return { day: today, calls: qwDailyCalls, mode, ttlMult };
}

function recordQwUpstreamCall() {
  ensureQwQuotaDay();
  qwDailyCalls += 1;
  if (qwDailyCalls >= QW_DAILY_HARD_LIMIT) {
    maybeNotifyQwQuota('hard');
  } else if (qwDailyCalls >= QW_DAILY_THROTTLE_LIMIT) {
    maybeNotifyQwQuota('throttle');
  } else if (qwDailyCalls % 10 === 0) {
    persistQwQuotaState();
  }
}

// ==================== WGS-84 <-> GCJ-02 坐标系转换 ====================
const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

function outOfChina(lat, lon) {
  return lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLon(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

export function wgs84ToGcj02(lat, lon) {
  if (outOfChina(lat, lon)) return { lat, lon };
  let dLat = transformLat(lon - 105.0, lat - 35.0);
  let dLon = transformLon(lon - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLon = (dLon * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return { lat: lat + dLat, lon: lon + dLon };
}

export function gcj02ToWgs84(lat, lon) {
  if (outOfChina(lat, lon)) return { lat, lon };
  const g = wgs84ToGcj02(lat, lon);
  return { lat: lat * 2 - g.lat, lon: lon * 2 - g.lon };
}

// ==================== 楼宇名净化与防噪音规则 ====================
const GENERIC_RE =
  /^(综合楼|教学楼|办公楼|实验楼|宿舍楼|停车[场楼]|地下车库|大门|北门|南门|东门|西门|入口|出口|出入口|裙楼|门卫室|传达室|卫生间|公厕|\d+号楼|[A-Za-z0-9]+座|[A-Za-z0-9]+栋)$/;
const NOISE_NAME_RE =
  /(停车场|地下车库|出入口|充电站|公交站|地铁口|卫生间|洗手间|门卫|快递|菜鸟驿站|便利店|丰巢|自动取款机|ATM)/i;
const AMAP_BUILDING_TYPE_RE = /^(1201|1202|1203|0601|1412|0901|1501|1502|1101|1301)/;
const TENCENT_BUILDING_CAT_RE = /(写字楼|楼宇|商务|产业园|科技园|工业园|住宅|小区|公寓|别墅|商场|购物中心|综合体|酒店|学校|大学|医院|机场|火车站|公园|场馆|政府)/;

export function cleanSpot(raw) {
  if (typeof raw !== 'string') return '';
  let t = raw
    .replace(/\(.*?(出入口|停车场|地下车库|东门|西门|南门|北门|正门|地上|地下|不对外开放|建设中|装修中|暂停营业).*?\)$/g, '')
    .replace(/（.*?(出入口|停车场|地下车库|东门|西门|南门|北门|正门|地上|地下|不对外开放|建设中|装修中|暂停营业).*?）$/g, '')
    .trim();
  if (t.length < 2 || t.length > 20) return '';
  const zh = (t.match(/[\u4e00-\u9fa5]/g) || []).length;
  if (zh < 2) return '';
  if (GENERIC_RE.test(t) || NOISE_NAME_RE.test(t)) return '';
  return t;
}

function formatResult(district, fine, province, city, township, source) {
  const cleanDistrict = typeof district === 'string' ? district.trim() : '';
  const cleanCity = typeof city === 'string' && city.trim() ? city.trim() : typeof province === 'string' ? province.trim() : '';
  const cleanProvince = typeof province === 'string' ? province.trim() : '';
  const cleanTown = typeof township === 'string' ? township.trim() : '';

  const name =
    fine && cleanDistrict && !fine.includes(cleanDistrict)
      ? `${cleanDistrict} · ${fine}`
      : fine || cleanDistrict || cleanCity || '当前位置';

  const admin = [cleanProvince, cleanCity, cleanTown]
    .filter((v, i, arr) => v && !name.includes(v) && arr.indexOf(v) === i)
    .join(' · ');

  return { name, admin, spot: fine || cleanDistrict, source };
}

// ==================== 腾讯位置服务解析 ====================
export function parseTencentRegeo(json, allowBuilding, allowSuburb) {
  if (!json || json.status !== 0 || !json.result) return null;
  const r = json.result;
  const ac = r.address_component || {};
  const ref = r.address_reference || {};
  const fa = r.formatted_addresses || {};

  const province = ac.province || '';
  const city = ac.city || province;
  const district = ac.district || '';
  const township = ref.town?.title || '';

  let fine = '';
  if (allowBuilding) {
    // 1. 优先 landmark_l2（腾讯专门的楼宇/写字楼/小区级二级地标，150m 内极准）
    const l2Dist = Number(ref.landmark_l2?._distance ?? 999);
    const l2 = l2Dist <= 180 ? cleanSpot(ref.landmark_l2?.title) : '';

    // 2. 其次 pois 中精选楼宇/小区/产业园/综合体
    let bestPoi = '';
    let bestScore = Infinity;
    const pois = Array.isArray(r.pois) ? r.pois : [];
    for (const p of pois) {
      const dist = Number(p._distance ?? 999);
      if (dist > 200) continue;
      const title = cleanSpot(p.title);
      if (!title) continue;
      const cat = String(p.category || '');
      const isBldg = TENCENT_BUILDING_CAT_RE.test(cat);
      if (!isBldg && dist > 80) continue;
      const score = isBldg ? dist : dist + 140;
      if (score < bestScore) {
        bestScore = score;
        bestPoi = title;
      }
    }

    // 3. 其次 formatted_addresses.recommend（去除“附近/内/东侧”等方位词）
    const recRaw = typeof fa.recommend === 'string'
      ? fa.recommend
          .replace(/^.*?(区|县|镇|街道)/, '')
          .replace(/(附近|内|东侧|西侧|南侧|北侧|东北|西北|东南|西南|\d+米).*$/, '')
          .trim()
      : '';
    const rec = cleanSpot(recRaw);

    fine = l2 || bestPoi || rec || township;
  } else if (allowSuburb) {
    fine = township;
  }

  return formatResult(district, fine, province, city, township, 'tencent');
}

async function queryTencentRegeo(lat, lon, allowBuilding, allowSuburb) {
  if (!TENCENT_KEY) return null;
  const gcj = wgs84ToGcj02(lat, lon);
  const url = `https://apis.map.qq.com/ws/geocoder/v1/?location=${gcj.lat.toFixed(6)},${gcj.lon.toFixed(6)}&key=${encodeURIComponent(TENCENT_KEY)}&get_poi=1&poi_options=radius=250;policy=2;page_size=10`;
  const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
  if (!res.ok) return null;
  const json = await res.json();
  return parseTencentRegeo(json, allowBuilding, allowSuburb);
}

async function queryTencentSearch(q) {
  if (!TENCENT_KEY) return [];
  const url = `https://apis.map.qq.com/ws/place/v1/suggestion/?keyword=${encodeURIComponent(q)}&key=${encodeURIComponent(TENCENT_KEY)}&page_size=8`;
  const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
  if (!res.ok) return [];
  const json = await res.json();
  if (json?.status !== 0 || !Array.isArray(json.data)) return [];
  return json.data
    .filter((d) => d?.title && d?.location?.lat && d?.location?.lng)
    .map((d) => {
      const wgs = gcj02ToWgs84(Number(d.location.lat), Number(d.location.lng));
      const district = d.district || '';
      const city = d.city || '';
      const title = String(d.title).trim();
      const name = district && !title.includes(district) ? `${district} · ${title}` : title;
      const admin = [d.province, city, district].filter((v, i, a) => v && !name.includes(v) && a.indexOf(v) === i).join(' · ');
      return {
        id: `poi-qq-${wgs.lat.toFixed(4)}-${wgs.lon.toFixed(4)}`,
        name,
        admin: admin || d.address || '',
        lat: +wgs.lat.toFixed(5),
        lon: +wgs.lon.toFixed(5),
        levelTag: '楼宇',
      };
    });
}

// ==================== 高德地图 Web 服务解析 ====================
export function parseAmapRegeo(json, allowBuilding, allowSuburb) {
  if (!json || json.status !== '1' || !json.regeocode) return null;
  const regeo = json.regeocode;
  const comp = regeo.addressComponent || {};
  const district = typeof comp.district === 'string' ? comp.district : '';
  const township = typeof comp.township === 'string' ? comp.township : '';
  const province = typeof comp.province === 'string' ? comp.province : '';
  const city = typeof comp.city === 'string' && comp.city ? comp.city : province;

  let fine = '';
  if (allowBuilding) {
    // 1. 高德 AOI（写字楼/园区/小区面，<= 150m）
    const aois = Array.isArray(regeo.aois) ? regeo.aois : [];
    for (const a of aois) {
      const dist = Number(a.distance ?? 999);
      const nm = cleanSpot(a.name);
      if (nm && dist <= 150) {
        fine = nm;
        break;
      }
    }

    // 2. addressComponent.building.name
    if (!fine) {
      const bldg = cleanSpot(comp.building?.name);
      if (bldg) fine = bldg;
    }

    // 3. 精选楼宇/园区/小区/商场 POI
    if (!fine) {
      const pois = Array.isArray(regeo.pois) ? regeo.pois : [];
      let bestPoi = '';
      let bestScore = Infinity;
      for (const p of pois) {
        const dist = Number(p.distance ?? 999);
        if (dist > 200) continue;
        const nm = cleanSpot(p.name);
        if (!nm) continue;
        const tc = String(p.typecode || '');
        const isBldg = AMAP_BUILDING_TYPE_RE.test(tc);
        if (!isBldg && dist > 80) continue;
        const score = isBldg ? dist : dist + 140;
        if (score < bestScore) {
          bestScore = score;
          bestPoi = nm;
        }
      }
      fine = bestPoi || township;
    }
  } else if (allowSuburb) {
    fine = township;
  }

  return formatResult(district, fine, province, city, township, 'amap');
}

async function queryAmapRegeo(lat, lon, allowBuilding, allowSuburb) {
  if (!AMAP_KEY) return null;
  const gcj = wgs84ToGcj02(lat, lon);
  const poitype = '120201|120202|120203|120100|120300|120302|060101|141200|090100|150104|150200';
  const url = `https://restapi.amap.com/v3/geocode/regeo?output=json&location=${gcj.lon.toFixed(6)},${gcj.lat.toFixed(6)}&key=${encodeURIComponent(AMAP_KEY)}&extensions=all&radius=300&poitype=${encodeURIComponent(poitype)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
  if (!res.ok) return null;
  const json = await res.json();
  return parseAmapRegeo(json, allowBuilding, allowSuburb);
}

async function queryAmapSearch(q) {
  if (!AMAP_KEY) return [];
  const url = `https://restapi.amap.com/v3/assistant/inputtips?output=json&keywords=${encodeURIComponent(q)}&key=${encodeURIComponent(AMAP_KEY)}&datatype=poi`;
  const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
  if (!res.ok) return [];
  const json = await res.json();
  if (json?.status !== '1' || !Array.isArray(json.tips)) return [];
  return json.tips
    .filter((t) => t?.name && typeof t?.location === 'string' && t.location.includes(','))
    .slice(0, 8)
    .map((t) => {
      const [lngStr, latStr] = t.location.split(',');
      const wgs = gcj02ToWgs84(Number(latStr), Number(lngStr));
      const districtStr = typeof t.district === 'string' ? t.district : '';
      const shortDist = districtStr.match(/[^省市]+(区|县|旗)$/)?.[0] || '';
      const title = String(t.name)
        .replace(/\(.*?(不对外开放|建设中|装修中|暂停营业).*?\)$/g, '')
        .replace(/（.*?(不对外开放|建设中|装修中|暂停营业).*?）$/g, '')
        .trim();
      const name = shortDist && !title.includes(shortDist) ? `${shortDist} · ${title}` : title;
      const addr = typeof t.address === 'string' ? t.address : '';
      return {
        id: `poi-amap-${wgs.lat.toFixed(4)}-${wgs.lon.toFixed(4)}`,
        name,
        admin: [districtStr, addr].filter(Boolean).join(' · '),
        lat: +wgs.lat.toFixed(5),
        lon: +wgs.lon.toFixed(5),
        levelTag: '楼宇',
      };
    });
}

// ==================== 和风天气国内实况 / 24h / 1km雷达 / 预警 / 国控AQI ====================
const LEGACY_WMO_CODE_SET = new Set([
  0, 1, 2, 3, 45, 48, 51, 53, 55, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99,
]);

function clampToLegacyWmo(codeRaw) {
  const n = Number(codeRaw);
  return Number.isFinite(n) && LEGACY_WMO_CODE_SET.has(n) ? n : 2;
}

export function qweatherIconToWmo(iconRaw) {
  const icon = Number(iconRaw);
  if (icon === 100 || icon === 150) return 0; // 晴
  if (icon === 101 || icon === 102 || icon === 103 || icon === 151 || icon === 152 || icon === 153) return 2; // 多云
  if (icon === 104) return 3; // 阴
  if (icon === 300 || icon === 301 || icon === 350 || icon === 351) return 80; // 阵雨
  if (icon === 304) return 96; // 雷阵雨伴冰雹（老表准确码）
  if (icon === 302 || icon === 303) return 95; // 雷阵雨
  if (icon === 309) return 51; // 毛毛雨（老表准确码）
  if (icon === 305 || icon === 399) return 61; // 小雨
  if (icon === 306 || icon === 314) return 63; // 中雨
  if (icon === 313) return 66; // 冻雨
  if (icon === 307 || icon === 308 || (icon >= 310 && icon <= 318)) return 65; // 大暴雨
  if (icon === 407 || icon === 457) return 85; // 阵雪（老表准确码）
  if (icon === 400 || icon === 404 || icon === 405 || icon === 406 || icon === 456 || icon === 499) return 71; // 小雪/雨夹雪兼容码
  if (icon === 401 || icon === 408) return 73; // 中雪
  if (icon === 402 || icon === 403 || icon === 409 || icon === 410) return 75; // 大暴雪
  if (icon >= 500 && icon <= 515) return 45; // 雾/霾/沙尘兼容码
  return 2;
}

export function qweatherConditionWxKey(iconRaw, textRaw = '') {
  const icon = Number(iconRaw);
  if (icon === 404 || icon === 405 || icon === 406 || icon === 456) return 'sleet';
  if (icon === 304) return 'hail';
  if (icon === 502 || icon === 511 || icon === 512 || icon === 513) return 'haze';
  if (icon === 503 || icon === 504) return 'dust';
  if (icon === 507 || icon === 508) return 'sandstorm';

  const text = typeof textRaw === 'string' ? textRaw.trim() : '';
  if (!text) return undefined;
  if (text.includes('雨夹雪') || text.includes('雨雪')) return 'sleet';
  if (text.includes('冰雹')) return 'hail';
  if (text.includes('沙尘暴')) return 'sandstorm';
  if (text.includes('浮尘') || text.includes('扬沙') || text === '沙尘') return 'dust';
  if (text.includes('霾')) return 'haze';
  return undefined;
}

function normalizeCachedObs(obs) {
  if (!obs || typeof obs !== 'object') return obs;
  const wmoCode =
    Number.isFinite(Number(obs.icon)) && Number(obs.icon) > 0
      ? qweatherIconToWmo(obs.icon)
      : clampToLegacyWmo(obs.wmoCode);
  const wxKey = obs.wxKey || qweatherConditionWxKey(obs.icon, obs.text);
  return wxKey ? { ...obs, wmoCode, wxKey } : { ...obs, wmoCode };
}

function normalizeCachedHourlyList(list) {
  if (!Array.isArray(list)) return list;
  return list.map((h) => {
    if (!h || typeof h !== 'object') return h;
    const wmoCode =
      Number.isFinite(Number(h.icon)) && Number(h.icon) > 0
        ? qweatherIconToWmo(h.icon)
        : clampToLegacyWmo(h.wmoCode);
    const wxKey = h.wxKey || qweatherConditionWxKey(h.icon, h.text);
    return wxKey ? { ...h, wmoCode, wxKey } : { ...h, wmoCode };
  });
}

function normalizeCachedDailyList(list) {
  if (!Array.isArray(list)) return list;
  return list.map((d) => {
    if (!d || typeof d !== 'object') return d;
    const code =
      Number.isFinite(Number(d.iconDay)) && Number(d.iconDay) > 0
        ? qweatherIconToWmo(d.iconDay)
        : clampToLegacyWmo(d.code);
    const nightCode =
      Number.isFinite(Number(d.iconNight)) && Number(d.iconNight) > 0
        ? qweatherIconToWmo(d.iconNight)
        : clampToLegacyWmo(d.nightCode);
    const wxKey = d.wxKey || qweatherConditionWxKey(d.iconDay, d.textDay);
    const nightWxKey = d.nightWxKey || qweatherConditionWxKey(d.iconNight, d.textNight);
    return {
      ...d,
      code,
      nightCode,
      ...(wxKey ? { wxKey } : {}),
      ...(nightWxKey ? { nightWxKey } : {}),
    };
  });
}

function normalizeSnapshotCacheValue(specName, val) {
  if (!val) return val;
  if (specName === 'obs') return normalizeCachedObs(val);
  if (specName === 'hourly') return normalizeCachedHourlyList(val);
  if (specName === 'daily') return normalizeCachedDailyList(val);
  if (specName === 'caiyun' && typeof val === 'object') {
    return {
      ...val,
      obs: normalizeCachedObs(val.obs),
      hourly24: normalizeCachedHourlyList(val.hourly24),
      daily15: normalizeCachedDailyList(val.daily15),
    };
  }
  return val;
}

async function fetchQWeatherJson(path) {
  if (!QWEATHER_KEY || !QWEATHER_HOST) return null;
  if (getQwQuotaState().mode === 'guarded') return null;
  recordQwUpstreamCall();
  const res = await fetch(`https://${QWEATHER_HOST}${path}`, {
    headers: { 'X-QW-Api-Key': QWEATHER_KEY },
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) {
    if (res.status === 402 || res.status === 429) {
      lastQwUpstreamLimitAt = Date.now();
      maybeNotifyQwQuota('upstreamLimit', String(res.status));
    }
    return null;
  }
  if (res.status === 204) {
    return { code: '204', metadata: { zeroResult: true }, alerts: [] };
  }
  return res.json();
}

/**
 * 解析和风 /weatheralert/v1/current 响应，严格区分「上游正常成功但当前无活跃预警」与「请求失败/异常报文」：
 * - 仅当响应为合法对象、无 error/异常状态码，且包含 alerts 数组或 zeroResult=true / code=204 时判 ok=true；
 * - 网络报错、超时、HTTP 非 2xx（alertRes 为 null）或异常业务码一律判 ok=false，禁止将 [] 写入负缓存。
 */
export function parseQwAlertResponse(alertRes, nowMs = Date.now()) {
  if (!alertRes || typeof alertRes !== 'object' || Array.isArray(alertRes)) {
    return { ok: false, alerts: null };
  }
  if (alertRes.error) {
    return { ok: false, alerts: null };
  }
  if (typeof alertRes.status === 'number' && alertRes.status >= 400) {
    return { ok: false, alerts: null };
  }
  const rawCode = alertRes.code !== undefined && alertRes.code !== null ? String(alertRes.code) : '';
  if (rawCode && rawCode !== '200' && rawCode !== '204') {
    return { ok: false, alerts: null };
  }
  const hasAlertsArray = Array.isArray(alertRes.alerts);
  const isZeroResult = alertRes.metadata?.zeroResult === true || rawCode === '204';
  if (!hasAlertsArray && !isZeroResult) {
    return { ok: false, alerts: null };
  }

  const list = [];
  if (hasAlertsArray) {
    for (const a of alertRes.alerts.slice(0, 5)) {
      if (!a || typeof a !== 'object') continue;
      const title = String(a.headline || a.eventType?.name || '气象预警').trim();
      const text = String(a.description || a.instruction || '').trim();
      if (!title) continue;
      list.push({
        id: String(a.id || Math.random()),
        title,
        level: String(a.color?.code || a.severity || ''),
        typeName: String(a.eventType?.name || ''),
        text,
        pubTime: a.issuedTime ? toBjIsoString(a.issuedTime) : '',
        expireTime: a.expireTime ? toBjIsoString(a.expireTime) : '',
      });
    }
  }
  return {
    ok: true,
    alerts: filterActiveAlerts(list, nowMs).slice(0, 3),
  };
}

function toPercent(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return n >= 0 && n <= 1 ? Math.round(n * 100) : Math.round(n);
}

function toKmh(rawSpeedObj) {
  if (rawSpeedObj == null) return null;
  if (typeof rawSpeedObj === 'object') {
    const val = Number(rawSpeedObj.value);
    if (!Number.isFinite(val)) return null;
    const unit = String(rawSpeedObj.unit || 'm/s').toLowerCase();
    return unit.includes('m/s') ? +(val * 3.6).toFixed(1) : +val.toFixed(1);
  }
  const n = Number(rawSpeedObj);
  return Number.isFinite(n) ? +n.toFixed(1) : null;
}

export function parseQwV1Current(json) {
  if (!json || typeof json.temperature?.value !== 'number') return null;
  const temp = +Number(json.temperature.value).toFixed(1);
  if (!Number.isFinite(temp)) return null;
  const apparentRaw = Number(json.feelsLike?.value);
  const apparent = Number.isFinite(apparentRaw) ? +apparentRaw.toFixed(1) : temp;
  const windSpeed = toKmh(json.wind?.speed);
  const windGust = toKmh(json.windGust);
  const windDirRaw = Number(json.wind?.direction?.degree);
  const pressureRaw = Number(json.pressure?.value);
  const precipRaw = Number(json.precipitation?.amount?.value);
  const iconNum = Number(json.condition?.code);
  const text = typeof json.condition?.text === 'string' ? json.condition.text : '';
  const wxKey = qweatherConditionWxKey(json.condition?.code, text);
  return {
    temp,
    apparent,
    humidity: toPercent(json.humidity),
    windSpeed,
    windGust,
    windDir: Number.isFinite(windDirRaw) ? Math.round(windDirRaw) : null,
    pressure: Number.isFinite(pressureRaw) ? +pressureRaw.toFixed(1) : null,
    cloud: toPercent(json.cloudCover),
    precip: Number.isFinite(precipRaw) ? +Math.max(0, precipRaw).toFixed(2) : 0,
    wmoCode: qweatherIconToWmo(json.condition?.code),
    ...(Number.isFinite(iconNum) && iconNum > 0 ? { icon: iconNum } : {}),
    ...(wxKey ? { wxKey } : {}),
    text,
    obsTime: typeof json.validTime === 'string' ? json.validTime : '',
    resolutionKm: 1,
  };
}

export function parseQwV1Hourly(json) {
  if (!json || !Array.isArray(json.hours)) return [];
  const out = [];
  for (const h of json.hours) {
    const tempVal = Number(h?.temperature?.value);
    if (!Number.isFinite(tempVal) || typeof h?.forecastTime !== 'string') continue;
    const probRaw = Number(h?.precipitation?.probability);
    const prob = Number.isFinite(probRaw)
      ? probRaw > 0 && probRaw <= 1
        ? Math.round(probRaw * 100)
        : Math.round(Math.max(0, Math.min(100, probRaw)))
      : 0;
    const precipVal = Number(h?.precipitation?.amount?.value);
    const windDirRaw = Number(h?.wind?.direction?.degree);
    const iconNum = Number(h?.condition?.code);
    const text = typeof h?.condition?.text === 'string' ? h.condition.text : '';
    const wxKey = qweatherConditionWxKey(h?.condition?.code, text);
    out.push({
      time: h.forecastTime.slice(0, 16), // YYYY-MM-DDTHH:00
      temp: +tempVal.toFixed(1),
      humidity: toPercent(h?.humidity),
      wind: toKmh(h?.wind?.speed),
      windDir: Number.isFinite(windDirRaw) ? Math.round(windDirRaw) : null,
      precip: Number.isFinite(precipVal) ? +Math.max(0, precipVal).toFixed(2) : 0,
      prob,
      wmoCode: qweatherIconToWmo(h?.condition?.code),
      ...(Number.isFinite(iconNum) && iconNum > 0 ? { icon: iconNum } : {}),
      ...(wxKey ? { wxKey } : {}),
      text,
    });
  }
  return out;
}

function parseQwV7Current(json) {
  if (!json || json.code !== '200' || !json.now) return null;
  const n = json.now;
  const temp = Number(n.temp);
  if (!Number.isFinite(temp)) return null;
  const iconNum = Number(n.icon);
  const text = typeof n.text === 'string' ? n.text : '';
  const wxKey = qweatherConditionWxKey(n.icon, text);
  return {
    temp,
    apparent: Number.isFinite(Number(n.feelsLike)) ? Number(n.feelsLike) : temp,
    humidity: Number.isFinite(Number(n.humidity)) ? Number(n.humidity) : null,
    windSpeed: Number.isFinite(Number(n.windSpeed)) ? Number(n.windSpeed) : null,
    windGust: null,
    windDir: Number.isFinite(Number(n.wind360)) ? Number(n.wind360) : null,
    pressure: Number.isFinite(Number(n.pressure)) ? Number(n.pressure) : null,
    cloud: Number.isFinite(Number(n.cloud)) ? Number(n.cloud) : null,
    precip: Number.isFinite(Number(n.precip)) ? Number(n.precip) : 0,
    wmoCode: qweatherIconToWmo(n.icon),
    ...(Number.isFinite(iconNum) && iconNum > 0 ? { icon: iconNum } : {}),
    ...(wxKey ? { wxKey } : {}),
    text,
    obsTime: typeof n.obsTime === 'string' ? n.obsTime : '',
    resolutionKm: 10,
  };
}

function parseQwV7Hourly(json) {
  if (!json || json.code !== '200' || !Array.isArray(json.hourly)) return [];
  const out = [];
  for (const h of json.hourly) {
    const temp = Number(h.temp);
    if (!Number.isFinite(temp) || typeof h.fxTime !== 'string') continue;
    const iconNum = Number(h.icon);
    const text = typeof h.text === 'string' ? h.text : '';
    const wxKey = qweatherConditionWxKey(h.icon, text);
    out.push({
      time: h.fxTime.slice(0, 16),
      temp,
      humidity: Number.isFinite(Number(h.humidity)) ? Number(h.humidity) : null,
      wind: Number.isFinite(Number(h.windSpeed)) ? Number(h.windSpeed) : null,
      windDir: Number.isFinite(Number(h.wind360)) ? Number(h.wind360) : null,
      precip: Number.isFinite(Number(h.precip)) ? Number(h.precip) : 0,
      prob: Number.isFinite(Number(h.pop)) ? Number(h.pop) : 0,
      wmoCode: qweatherIconToWmo(h.icon),
      ...(Number.isFinite(iconNum) && iconNum > 0 ? { icon: iconNum } : {}),
      ...(wxKey ? { wxKey } : {}),
      text,
    });
  }
  return out;
}

function parseQwV7Daily(json) {
  if (!json || json.code !== '200' || !Array.isArray(json.daily)) return [];
  const out = [];
  for (const d of json.daily) {
    const date = typeof d.fxDate === 'string' ? d.fxDate.slice(0, 10) : '';
    const tmax = Number(d.tempMax);
    const tmin = Number(d.tempMin);
    if (!date || !Number.isFinite(tmax) || !Number.isFinite(tmin)) continue;
    const iconDayNum = Number(d.iconDay);
    const iconNightRaw = d.iconNight || d.iconDay;
    const iconNightNum = Number(iconNightRaw);
    const textDay = typeof d.textDay === 'string' ? d.textDay : '';
    const textNight = typeof d.textNight === 'string' ? d.textNight : textDay;
    const code = qweatherIconToWmo(d.iconDay);
    const nightCode = qweatherIconToWmo(iconNightRaw);
    const wxKey = qweatherConditionWxKey(d.iconDay, textDay);
    const nightWxKey = qweatherConditionWxKey(iconNightRaw, textNight);
    const precip = Number.isFinite(Number(d.precip)) ? +Math.max(0, Number(d.precip)).toFixed(1) : 0;
    const windMax = Number.isFinite(Number(d.windSpeedDay)) ? +Number(d.windSpeedDay).toFixed(1) : 8;
    const windDir = Number.isFinite(Number(d.wind360Day)) ? Math.round(Number(d.wind360Day)) : 90;
    const uvMax = Number.isFinite(Number(d.uvIndex)) ? +Number(d.uvIndex).toFixed(1) : 4;
    const humidity = Number.isFinite(Number(d.humidity)) ? Math.round(Number(d.humidity)) : 60;
    const isRainCode = (code >= 51 && code <= 77) || (code >= 80 && code <= 99);
    const prob =
      precip >= 10 ? 85 : precip >= 3 ? 72 : precip >= 0.5 ? 58 : precip >= 0.1 ? 42 : isRainCode ? 45 : 12;
    out.push({
      date,
      tmax: +tmax.toFixed(1),
      tmin: +tmin.toFixed(1),
      code,
      nightCode,
      ...(Number.isFinite(iconDayNum) && iconDayNum > 0 ? { iconDay: iconDayNum } : {}),
      ...(Number.isFinite(iconNightNum) && iconNightNum > 0 ? { iconNight: iconNightNum } : {}),
      ...(textDay ? { textDay } : {}),
      ...(textNight ? { textNight } : {}),
      ...(wxKey ? { wxKey } : {}),
      ...(nightWxKey ? { nightWxKey } : {}),
      precip,
      prob,
      windMax,
      windDir,
      uvMax,
      humidity,
      sunrise: typeof d.sunrise === 'string' && d.sunrise.length >= 5 ? d.sunrise.slice(0, 5) : '06:30',
      sunset: typeof d.sunset === 'string' && d.sunset.length >= 5 ? d.sunset.slice(0, 5) : '18:00',
    });
  }
  return out;
}

function shouldUseActiveRadar(obs, hourly24, prevMinutely) {
  if (prevMinutely?.points?.some((p) => p.precip > 0)) return true;
  if (obs) {
    if (obs.precip > 0) return true;
    if (obs.wmoCode >= 51) return true;
    if (typeof obs.cloud === 'number' && obs.cloud >= 65) return true;
  }
  if (Array.isArray(hourly24)) {
    for (const h of hourly24.slice(0, 3)) {
      if (h.precip >= 0.1 || h.prob >= 15 || h.wmoCode >= 51) return true;
    }
  }
  return false;
}

/**
 * 初雨破旧零回波雷达联动判定（常态非 throttle 下生效）：
 * 当最新 obs 已呈现实质降水（precip > 0 或雨/雪/雷/冰雹天象），而命中的 minutely 缓存
 * 为无回波零降水晴天缓存且年龄已超 3 分钟（180_000ms）时，自动作废该旧零回波缓存并联动重拉 1km 雷达，
 * 根除突发太阳雨初生期「实况已下雨 + 6m 旧空雷达未到期」误判 residual 余雨的窗口。
 */
export function shouldBreakStaleDryMinutelyOnFirstRain({
  obs,
  minutely,
  minutelyTs,
  nowMs = Date.now(),
  quotaMode = 'normal',
}) {
  if (quotaMode === 'throttle') return false;
  if (!obs || !minutely || minutely.ecoSkipped) return false;
  const obsPrecipitating =
    Number(obs.precip) > 0 ||
    (typeof obs.wmoCode === 'number' && obs.wmoCode >= 51) ||
    obs.wxKey === 'sleet' ||
    obs.wxKey === 'hail';
  if (!obsPrecipitating) return false;
  if (!Array.isArray(minutely.points)) return false;
  const hasAnyEcho = minutely.points.some((p) => Number(p?.precip || 0) > 0);
  if (hasAnyEcho) return false;
  if (!Number.isFinite(minutelyTs)) return false;
  return nowMs - minutelyTs > QW_MIN_FIRST_RAIN_BREAK_AGE_MS;
}

/**
 * 晴天按需跳过 1km 5 分钟雷达首拉（常态 `normal` 关闭，仅在 1400 节流态 `throttle` 启用护航）：
 * - 常态（`quotaMode === 'normal'`，即 `0 ~ 1399` 次）：全天候真实请求 `/v7/minutely/5m`，零漏报捕捉局地太阳雨/突发强对流；
 * - 节流态（`quotaMode === 'throttle'`）：仅在非手动刷新且全部 6 项晴干指标同时满足时跳过 `/v7/minutely/5m`。
 */
export function shouldSkipSunnyMinutely(
  obs,
  hourly24,
  prevMinutely,
  isManualFresh = false,
  quotaMode = 'normal'
) {
  if (quotaMode !== 'throttle') return false;
  if (isManualFresh) return false;
  if (!obs) return false;
  if (obs.precip > 0) return false;
  // 仅晴(0)/大部晴朗(1)/多云(2)才允许跳过；阴(3)、雾(45)及所有雨雪雷暴码均不跳过
  if (typeof obs.wmoCode !== 'number' || obs.wmoCode < 0 || obs.wmoCode > 2) return false;
  if (typeof obs.cloud !== 'number' || obs.cloud >= 45) return false;
  if (typeof obs.humidity !== 'number' || obs.humidity >= 75) return false;
  if (!Array.isArray(hourly24) || hourly24.length === 0) return false;
  for (const h of hourly24.slice(0, 3)) {
    if (!h) return false;
    if (h.precip >= 0.05 || h.prob >= 10 || h.wmoCode >= 51) return false;
  }
  if (prevMinutely?.points?.some((p) => p.precip > 0)) return false;
  return true;
}

/**
 * 构造与前端 MinutelyRadarCard / evaluateMinutelyRainBand 完全兼容的 24 格零回波晴朗雷达对象
 * （展开 5 分钟雷达图时完整呈现 24 根静默底柱，无空白框、无类型异常）。
 */
export function buildEcoSkippedMinutely(nowMs = Date.now()) {
  const bjNowMs = nowMs + 8 * 3600 * 1000;
  const baseBjMs = Math.floor(bjNowMs / (5 * 60 * 1000)) * (5 * 60 * 1000);
  const points = [];
  for (let i = 0; i < 24; i++) {
    const iso = new Date(baseBjMs + i * 5 * 60 * 1000).toISOString().slice(0, 16);
    points.push({ fxTime: `${iso}+08:00`, precip: 0 });
  }
  return {
    summary: '未来两小时无明显降水',
    points,
    source: 'qweather',
    ecoSkipped: true,
  };
}

/** 命中晴天合成零回波缓存时，零成本按当前墙钟刷新 24 格时间轴，杜绝时间戳老化被前端截断 */
export function refreshMinutelyIfEcoSkipped(minutely, nowMs = Date.now()) {
  if (!minutely) return null;
  if (!minutely.ecoSkipped) return minutely;
  return {
    ...minutely,
    ...buildEcoSkippedMinutely(nowMs),
  };
}

// ==================== 彩云天气 v2.6 (HMAC-SHA256) 自动无缝接力 ====================
const CAIYUN_SKYCON_MAP = {
  CLEAR_DAY: { wmo: 0, text: '晴' },
  CLEAR_NIGHT: { wmo: 0, text: '晴' },
  PARTLY_CLOUDY_DAY: { wmo: 2, text: '多云' },
  PARTLY_CLOUDY_NIGHT: { wmo: 2, text: '多云' },
  CLOUDY: { wmo: 3, text: '阴' },
  LIGHT_HAZE: { wmo: 45, text: '轻度雾霾', wxKey: 'haze' },
  MODERATE_HAZE: { wmo: 45, text: '中度雾霾', wxKey: 'haze' },
  HEAVY_HAZE: { wmo: 45, text: '重度雾霾', wxKey: 'haze' },
  FOG: { wmo: 45, text: '雾' },
  DUST: { wmo: 45, text: '浮尘', wxKey: 'dust' },
  SAND: { wmo: 45, text: '沙尘', wxKey: 'sandstorm' },
  LIGHT_RAIN: { wmo: 61, text: '小雨' },
  MODERATE_RAIN: { wmo: 63, text: '中雨' },
  HEAVY_RAIN: { wmo: 65, text: '大雨' },
  STORM_RAIN: { wmo: 82, text: '暴雨' },
  LIGHT_SNOW: { wmo: 71, text: '小雪' },
  MODERATE_SNOW: { wmo: 73, text: '中雪' },
  HEAVY_SNOW: { wmo: 75, text: '大雪' },
  STORM_SNOW: { wmo: 75, text: '暴雪' },
  WIND: { wmo: 2, text: '大风' },
};

export function caiyunSkyconToWmo(skycon) {
  return CAIYUN_SKYCON_MAP[String(skycon || '').toUpperCase()] || { wmo: 2, text: '多云' };
}

function decodeCaiyunAlertLevel(codeRaw) {
  const code = String(codeRaw || '').trim();
  const tail = code.slice(-2);
  if (tail === '01') return 'blue';
  if (tail === '02') return 'yellow';
  if (tail === '03') return 'orange';
  if (tail === '04') return 'red';
  return '';
}

export function parseCaiyunWeather(json) {
  const result = json?.result;
  if (!result || json?.status !== 'ok') return null;

  // 1. 1km 实况 (realtime)
  let obs = null;
  const rt = result.realtime;
  if (rt && rt.status === 'ok' && Number.isFinite(Number(rt.temperature))) {
    const temp = +Number(rt.temperature).toFixed(1);
    const apparentRaw = Number(rt.apparent_temperature);
    const apparent = Number.isFinite(apparentRaw) ? +apparentRaw.toFixed(1) : temp;
    const windSpeedRaw = Number(rt.wind?.speed);
    const windDirRaw = Number(rt.wind?.direction);
    const pressureRaw = Number(rt.pressure);
    const pressure = Number.isFinite(pressureRaw)
      ? +(pressureRaw > 2000 ? pressureRaw / 100 : pressureRaw).toFixed(1)
      : null;
    const localPrecip = rt.precipitation?.local;
    const intensityRaw = localPrecip?.status === 'ok' ? Number(localPrecip.intensity) : 0;
    const precip = Number.isFinite(intensityRaw) ? +Math.max(0, intensityRaw).toFixed(2) : 0;
    const sky = caiyunSkyconToWmo(rt.skycon);
    const obsTime =
      typeof json.server_time === 'number' && Number.isFinite(json.server_time)
        ? new Date(json.server_time * 1000).toISOString()
        : new Date().toISOString();
    obs = {
      temp,
      apparent,
      humidity: toPercent(rt.humidity),
      windSpeed: Number.isFinite(windSpeedRaw) ? +Math.max(0, windSpeedRaw).toFixed(1) : null,
      windGust: null,
      windDir: Number.isFinite(windDirRaw) ? Math.round(windDirRaw) : null,
      pressure,
      cloud: toPercent(rt.cloudrate),
      precip,
      wmoCode: sky.wmo,
      ...(sky.wxKey ? { wxKey: sky.wxKey } : {}),
      text: sky.text,
      obsTime,
      resolutionKm: 1,
    };
  }

  // 2. 24h 逐时 (hourly)
  const hourly24 = [];
  const hObj = result.hourly;
  if (hObj && hObj.status === 'ok' && Array.isArray(hObj.temperature)) {
    const temps = hObj.temperature;
    const skycons = Array.isArray(hObj.skycon) ? hObj.skycon : [];
    const precips = Array.isArray(hObj.precipitation) ? hObj.precipitation : [];
    const hums = Array.isArray(hObj.humidity) ? hObj.humidity : [];
    const winds = Array.isArray(hObj.wind) ? hObj.wind : [];
    const count = Math.min(24, temps.length);
    for (let i = 0; i < count; i++) {
      const tItem = temps[i];
      const tempVal = Number(tItem?.value);
      if (!Number.isFinite(tempVal) || typeof tItem?.datetime !== 'string') continue;
      const pItem = precips[i];
      const hItem = hums[i];
      const wItem = winds[i];
      const sItem = skycons[i];
      const sky = caiyunSkyconToWmo(sItem?.value);
      const precipRaw = Number(pItem?.value);
      const probRaw = Number(pItem?.probability);
      const windSpeedRaw = Number(wItem?.speed);
      const windDirRaw = Number(wItem?.direction);
      hourly24.push({
        time: tItem.datetime.slice(0, 16),
        temp: +tempVal.toFixed(1),
        humidity: toPercent(hItem?.value),
        wind: Number.isFinite(windSpeedRaw) ? +Math.max(0, windSpeedRaw).toFixed(1) : null,
        windDir: Number.isFinite(windDirRaw) ? Math.round(windDirRaw) : null,
        precip: Number.isFinite(precipRaw) ? +Math.max(0, precipRaw).toFixed(2) : 0,
        prob: Number.isFinite(probRaw) ? Math.round(Math.max(0, Math.min(100, probRaw))) : 0,
        wmoCode: sky.wmo,
        ...(sky.wxKey ? { wxKey: sky.wxKey } : {}),
        text: sky.text,
      });
    }
  }

  // 3. 日预报 (daily，当前档返回 3 天，由前端/和风缓存平滑补齐 4–15 天)
  const daily15 = [];
  const dObj = result.daily;
  if (dObj && dObj.status === 'ok' && Array.isArray(dObj.temperature)) {
    const dTemps = dObj.temperature;
    const dDaySky = Array.isArray(dObj.skycon_08h_20h) ? dObj.skycon_08h_20h : [];
    const dNightSky = Array.isArray(dObj.skycon_20h_32h) ? dObj.skycon_20h_32h : [];
    const dAllSky = Array.isArray(dObj.skycon) ? dObj.skycon : [];
    const dPrecips = Array.isArray(dObj.precipitation) ? dObj.precipitation : [];
    const dWinds = Array.isArray(dObj.wind) ? dObj.wind : [];
    const dHums = Array.isArray(dObj.humidity) ? dObj.humidity : [];
    const dAstros = Array.isArray(dObj.astro) ? dObj.astro : [];
    const dUvs = Array.isArray(dObj.life_index?.ultraviolet) ? dObj.life_index.ultraviolet : [];
    for (let i = 0; i < dTemps.length; i++) {
      const dt = dTemps[i];
      const date = typeof dt?.date === 'string' ? dt.date.slice(0, 10) : '';
      const tmax = Number(dt?.max);
      const tmin = Number(dt?.min);
      if (!date || !Number.isFinite(tmax) || !Number.isFinite(tmin)) continue;
      const daySky = caiyunSkyconToWmo(dDaySky[i]?.value || dAllSky[i]?.value);
      const nightSky = caiyunSkyconToWmo(dNightSky[i]?.value || dAllSky[i]?.value || dDaySky[i]?.value);
      const avgRate = Number(dPrecips[i]?.avg);
      const precip = Number.isFinite(avgRate) ? +Math.max(0, avgRate * 24).toFixed(1) : 0;
      const probRaw = Number(dPrecips[i]?.probability);
      const isRainCode = (daySky.wmo >= 51 && daySky.wmo <= 77) || (daySky.wmo >= 80 && daySky.wmo <= 99);
      const prob = Number.isFinite(probRaw)
        ? Math.round(Math.max(0, Math.min(100, probRaw)))
        : precip >= 10
          ? 85
          : precip >= 3
            ? 72
            : precip >= 0.5
              ? 58
              : isRainCode
                ? 45
                : 12;
      const windSpeedRaw = Number(dWinds[i]?.max?.speed);
      const windDirRaw = Number(dWinds[i]?.max?.direction);
      const uvRaw = Number(dUvs[i]?.index);
      const hum = toPercent(dHums[i]?.avg);
      const sunrise = typeof dAstros[i]?.sunrise?.time === 'string' ? dAstros[i].sunrise.time.slice(0, 5) : '06:30';
      const sunset = typeof dAstros[i]?.sunset?.time === 'string' ? dAstros[i].sunset.time.slice(0, 5) : '18:00';
      daily15.push({
        date,
        tmax: +tmax.toFixed(1),
        tmin: +tmin.toFixed(1),
        code: daySky.wmo,
        nightCode: nightSky.wmo,
        ...(daySky.wxKey ? { wxKey: daySky.wxKey } : {}),
        ...(nightSky.wxKey ? { nightWxKey: nightSky.wxKey } : {}),
        precip,
        prob,
        windMax: Number.isFinite(windSpeedRaw) ? +Math.max(0, windSpeedRaw).toFixed(1) : 8,
        windDir: Number.isFinite(windDirRaw) ? Math.round(windDirRaw) : 90,
        uvMax: Number.isFinite(uvRaw) ? +Math.max(0, uvRaw).toFixed(1) : 4,
        humidity: hum ?? 60,
        sunrise: sunrise.length === 5 ? sunrise : '06:30',
        sunset: sunset.length === 5 ? sunset : '18:00',
      });
    }
  }

  // 4. 官方预警 (alert.content)
  const alerts = [];
  if (Array.isArray(result.alert?.content)) {
    for (const a of result.alert.content.slice(0, 3)) {
      const title = String(a?.title || a?.source || '').trim();
      const text = String(a?.description || '').trim();
      if (!title) continue;
      const pubTs = Number(a?.pubtimestamp);
      alerts.push({
        id: String(a?.alertId || Math.random()),
        title,
        level: decodeCaiyunAlertLevel(a?.code),
        typeName: String(a?.source || '').trim(),
        text,
        pubTime: Number.isFinite(pubTs) && pubTs > 0 ? toBjIsoString(pubTs * 1000) : '',
      });
    }
  }

  // 5. 国控 AQI (realtime.air_quality)
  let aqi = null;
  const aq = rt?.air_quality;
  if (aq && Number.isFinite(Number(aq.aqi?.chn))) {
    const numOrNull = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
    aqi = {
      cnAqi: Math.round(Number(aq.aqi.chn)),
      category: String(aq.description?.chn || ''),
      pm25: numOrNull(aq.pm25),
      pm10: numOrNull(aq.pm10),
      ozone: numOrNull(aq.o3),
      no2: numOrNull(aq.no2),
      source: 'caiyun',
    };
  }

  if (!obs && hourly24.length === 0) return null;
  return { obs, hourly24, daily15, alerts, aqi };
}

async function fetchCaiyunWeather(lat, lon) {
  const cfg = loadCaiyunConfig();
  if (!cfg) return null;
  const gcj = wgs84ToGcj02(lat, lon);
  const lonStr = gcj.lon.toFixed(2);
  const latStr = gcj.lat.toFixed(2);
  const apiPath = `/v2.6/${cfg.appKey}/${lonStr},${latStr}/weather`;
  const qs = 'alert=true&dailysteps=7&hourlysteps=24';
  const nonce = crypto.randomBytes(12).toString('hex');
  const ts = String(Math.floor(Date.now() / 1000));
  const msg = `GET:${apiPath}:${qs}:${cfg.appKey}:${nonce}:${ts}`;
  // URL-safe Base64（保留 '=' 填充，与彩云 v3 HMAC-SHA256 验签规范一致）
  const sig = crypto
    .createHmac('sha256', cfg.appSecret)
    .update(msg)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  recordCaiyunRelayCall();
  try {
    const res = await fetch(`https://api.caiyunapp.com${apiPath}?${qs}`, {
      headers: {
        'x-cy-app-key': cfg.appKey,
        'x-cy-nonce': nonce,
        'x-cy-timestamp': ts,
        'x-cy-signature': sig,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    return parseCaiyunWeather(json);
  } catch {
    return null;
  }
}

async function queryCaiyunRelay(lat1, lon1, key1km, allowSoftFresh, fallbackParts = {}) {
  const cfg = loadCaiyunConfig();
  if (!cfg) return null;

  const todayBj = getBjDayKey();
  const ttl = allowSoftFresh ? QW_MANUAL_FRESH_FLOOR_MS : CAIYUN_BUNDLE_TTL_MS;
  const rawCyRec = caiyunBundleCache.get(key1km);
  const cachedCy =
    rawCyRec && getBjDayKey(rawCyRec.ts) === todayBj
      ? cacheGet(caiyunBundleCache, key1km, ttl, CAIYUN_BUNDLE_TTL_MS)
      : null;
  const safeFallbackDaily = sanitizeDailyForDay(fallbackParts.cachedDaily, todayBj);
  if (cachedCy) {
    const safeCyDaily = sanitizeDailyForDay(cachedCy.daily15, todayBj);
    const daily15 = safeFallbackDaily.length >= 7 ? safeFallbackDaily : safeCyDaily;
    return {
      available: true,
      obs: cachedCy.obs,
      minutely: null,
      alerts: filterActiveAlerts(cachedCy.alerts),
      hourly24: cachedCy.hourly24,
      daily15,
      aqi: cachedCy.aqi ?? fallbackParts.cachedAqi ?? null,
      gridMeta: {
        provider: 'caiyun',
        resolutionKm: 1,
        gridLat: lat1,
        gridLon: lon1,
        radarMode: 'eco',
        quotaMode: fallbackParts.quotaMode || 'relay',
      },
      cached: true,
    };
  }

  const cyInflightKey = `${key1km}:${allowSoftFresh ? 'fresh' : 'auto'}`;
  if (caiyunInflight.has(cyInflightKey)) {
    return caiyunInflight.get(cyInflightKey);
  }

  const relayTask = (async () => {
    const parsed = await fetchCaiyunWeather(lat1, lon1);
    if (!parsed) return null;
    cacheSet(caiyunBundleCache, key1km, parsed);
    const safeParsedDaily = sanitizeDailyForDay(parsed.daily15, todayBj);
    const daily15 = safeFallbackDaily.length >= 7 ? safeFallbackDaily : safeParsedDaily;
    return {
      available: true,
      obs: parsed.obs,
      minutely: null,
      alerts: filterActiveAlerts(parsed.alerts),
      hourly24: parsed.hourly24,
      daily15,
      aqi: parsed.aqi ?? fallbackParts.cachedAqi ?? null,
      gridMeta: {
        provider: 'caiyun',
        resolutionKm: 1,
        gridLat: lat1,
        gridLon: lon1,
        radarMode: 'eco',
        quotaMode: fallbackParts.quotaMode || 'relay',
      },
      cached: false,
    };
  })().finally(() => {
    caiyunInflight.delete(cyInflightKey);
  });

  caiyunInflight.set(cyInflightKey, relayTask);
  return relayTask;
}

/**
 * 四层空间网格解耦（核心实况 + 2h 雷达 + 24h 逐时全量拉满 1km 街道级精度，预警提速至 5.5km）：
 * - 1.1km 网格 (0.01° ≈ 1.1km): 1km 实况（3m）+ 1km 2h 雷达分钟降水（5m/12m，常态不跳过）+ 1km 24h 逐小时（15m）
 * - 5.5km 网格 (0.05° ≈ 5.5km): 官方突发预警（动态 5m/8m/10m）
 * - 16km 网格 (0.15° ≈ 16km): 市辖区级 15 天日预报（3h + 北京时间跨零点硬失效）
 * - 22km 网格 (0.20° ≈ 22km): 市辖区级国控 AQI（45m）
 */
export function getQWeatherGridKeys(lat, lon) {
  const lat1 = Math.round(lat * 100) / 100;
  const lon1 = Math.round(lon * 100) / 100;
  const key1km = `${lat1.toFixed(2)},${lon1.toFixed(2)}`;

  const lat5 = Math.round(lat * 20) / 20;
  const lon5 = Math.round(lon * 20) / 20;
  const key5km = `${lat5.toFixed(2)},${lon5.toFixed(2)}`;

  const lat15 = (Math.round((lat * 100) / 15) * 15) / 100;
  const lon15 = (Math.round((lon * 100) / 15) * 15) / 100;
  const key16km = `${lat15.toFixed(2)},${lon15.toFixed(2)}`;

  const lat20 = Math.round(lat * 5) / 5;
  const lon20 = Math.round(lon * 5) / 5;
  const key22km = `${lat20.toFixed(2)},${lon20.toFixed(2)}`;

  return { lat1, lon1, key1km, lat5, lon5, key5km, lat15, lon15, key16km, lat20, lon20, key22km };
}

async function queryQWeatherBundle(lat, lon, fresh = false) {
  if (outOfChina(lat, lon)) {
    return { available: false };
  }
  const hasQWeather = Boolean(QWEATHER_KEY && QWEATHER_HOST);
  const hasCaiyun = Boolean(loadCaiyunConfig());
  if (!hasQWeather && !hasCaiyun) {
    return { available: false };
  }

  const quota = getQwQuotaState();
  const mult = quota.ttlMult;
  // normal 态与已配彩云的 guarded 接力态放行 fresh=1 软冷穿透（继续受 30s/2min/5min 最短冷却地板保护）；
  // throttle (1400~1549) 保持省流保护不变，防止手刷加速打穿和风剩余 150 次缓冲。
  const allowSoftFresh = Boolean(
    fresh && (quota.mode === 'normal' || (quota.mode === 'guarded' && hasCaiyun))
  );

  const { lat1, lon1, key1km, lat5, lon5, key5km, lat15, lon15, key16km, lat20, lon20, key22km } =
    getQWeatherGridKeys(lat, lon);

  const todayBj = getBjDayKey();
  const obsBaseTtl = QW_OBS_TTL_MS * mult;
  const hourlyBaseTtl = QW_HOURLY_TTL_MS * mult;
  const dailyBaseTtl = QW_DAILY_TTL_MS * mult;
  const aqiBaseTtl = QW_AQI_TTL_MS * mult;
  const obsTtl = allowSoftFresh ? QW_MANUAL_FRESH_FLOOR_MS : obsBaseTtl;
  const hourlyTtl = allowSoftFresh ? QW_HOURLY_MANUAL_FRESH_FLOOR_MS : hourlyBaseTtl;
  const dailyTtl = allowSoftFresh ? QW_DAILY_MANUAL_FRESH_FLOOR_MS : dailyBaseTtl;
  const aqiTtl = allowSoftFresh ? QW_AQI_MANUAL_FRESH_FLOOR_MS : aqiBaseTtl;
  const cachedObs = cacheGet(qwObsCache, key1km, obsTtl, obsBaseTtl);
  const cachedHourly = cacheGet(qwHourlyCache, key1km, hourlyTtl, hourlyBaseTtl);
  const { fresh: cachedDaily, fallback: dailyFallback } = getFreshDailyCacheEntry(
    qwDailyCache,
    key16km,
    dailyTtl,
    todayBj
  );
  const cachedAqi = cacheGet(qwAqiCache, key22km, aqiTtl, aqiBaseTtl);
  const fallbackObs = cachedObs ?? cacheGet(qwObsCache, key1km, obsBaseTtl, obsBaseTtl);
  const fallbackHourly = cachedHourly ?? cacheGet(qwHourlyCache, key1km, hourlyBaseTtl, hourlyBaseTtl);
  const fallbackAqi = cachedAqi ?? cacheGet(qwAqiCache, key22km, aqiBaseTtl, aqiBaseTtl);

  // 先检查 1km 雷达缓存与 5.5km 动态预警缓存：按天象动态决定 TTL；手动刷新全部按软冷底线穿透
  const rawMinRec = qwMinutelyCache.get(key1km);
  const activeHint = shouldUseActiveRadar(cachedObs ?? fallbackObs, cachedHourly ?? fallbackHourly, rawMinRec?.val);
  const minBaseTtl = (activeHint ? QW_MIN_ACTIVE_TTL_MS : QW_MIN_ECO_TTL_MS) * mult;
  const minTtl = allowSoftFresh ? QW_MANUAL_FRESH_FLOOR_MS : minBaseTtl;
  const rawCachedMinutely = cacheGet(qwMinutelyCache, key1km, minTtl, minBaseTtl);
  // 常态（normal）下关闭晴天跳过，若残留历史 ecoSkipped 合成缓存直接视为未命中，立刻并发实拉真雷达
  const cachedMinutely =
    rawCachedMinutely?.ecoSkipped && quota.mode !== 'throttle' ? null : rawCachedMinutely;

  const nowAlertMs = Date.now();
  let rawAlertRec = qwAlertCache.get(key5km);
  if (rawAlertRec && nowAlertMs - rawAlertRec.ts > QW_ALERT_HARD_TTL_MS) {
    qwAlertCache.delete(key5km);
    rawAlertRec = undefined;
  }
  const activeCachedAlerts = Array.isArray(rawAlertRec?.val)
    ? filterActiveAlerts(rawAlertRec.val, nowAlertMs)
    : [];
  const hadActiveAlerts = activeCachedAlerts.length > 0;
  const alertBaseTtl =
    (hadActiveAlerts ? QW_ALERT_ACTIVE_TTL_MS : activeHint ? QW_ALERT_WET_TTL_MS : QW_ALERT_ECO_TTL_MS) * mult;
  const alertTtl = allowSoftFresh ? QW_ALERT_MANUAL_FRESH_FLOOR_MS : alertBaseTtl;
  let cachedAlerts = null;
  if (rawAlertRec && nowAlertMs - rawAlertRec.ts <= alertTtl) {
    cachedAlerts = activeCachedAlerts;
  } else if (rawAlertRec && !hadActiveAlerts && nowAlertMs - rawAlertRec.ts > alertBaseTtl) {
    qwAlertCache.delete(key5km);
  }

  // 节流态晴天 ecoSkipped 雷达转阴雨破锁 + 常态初雨 >3m 旧零回波雷达联动破锁
  const ecoMinutelyInvalid = Boolean(
    cachedMinutely?.ecoSkipped &&
      !shouldSkipSunnyMinutely(cachedObs, cachedHourly, null, Boolean(fresh), quota.mode)
  );
  const cachedFirstRainInvalid = Boolean(
    cachedObs &&
      cachedMinutely &&
      shouldBreakStaleDryMinutelyOnFirstRain({
        obs: cachedObs,
        minutely: cachedMinutely,
        minutelyTs: rawMinRec?.ts,
        nowMs: nowAlertMs,
        quotaMode: quota.mode,
      })
  );

  if (
    cachedObs &&
    cachedMinutely &&
    !ecoMinutelyInvalid &&
    !cachedFirstRainInvalid &&
    cachedHourly &&
    cachedDaily &&
    cachedAlerts !== null &&
    cachedAqi !== null
  ) {
    const liveMinutely = refreshMinutelyIfEcoSkipped(cachedMinutely);
    return {
      available: true,
      obs: cachedObs,
      minutely: { ...liveMinutely, gridKm: 1, radarMode: activeHint ? 'active' : 'eco' },
      alerts: cachedAlerts,
      hourly24: cachedHourly,
      daily15: cachedDaily,
      aqi: cachedAqi,
      gridMeta: {
        provider: 'qweather',
        resolutionKm: cachedObs.resolutionKm ?? 1,
        gridLat: lat1,
        gridLon: lon1,
        radarMode: activeHint ? 'active' : 'eco',
        quotaMode: quota.mode,
      },
      cached: true,
    };
  }

  // 若和风触发硬熔断、上游 402/429 冷却中或未配置和风：优先命中已有和风实况缓存，未命中则无缝切彩云 1km 接力
  const qwInUpstreamCooldown = Date.now() - lastQwUpstreamLimitAt < QW_UPSTREAM_LIMIT_COOLDOWN_MS;
  if (!hasQWeather || quota.mode === 'guarded' || qwInUpstreamCooldown) {
    if (cachedObs) {
      const safeMin = refreshMinutelyIfEcoSkipped(cachedMinutely);
      return {
        available: true,
        obs: cachedObs,
        minutely: safeMin ? { ...safeMin, gridKm: 1, radarMode: 'eco' } : null,
        alerts: cachedAlerts ?? activeCachedAlerts,
        hourly24: cachedHourly ?? fallbackHourly ?? [],
        daily15: cachedDaily ?? dailyFallback,
        aqi: cachedAqi ?? fallbackAqi ?? null,
        gridMeta: {
          provider: 'qweather',
          resolutionKm: cachedObs.resolutionKm ?? 1,
          gridLat: lat1,
          gridLon: lon1,
          radarMode: 'eco',
          quotaMode: quota.mode,
        },
        cached: true,
      };
    }
    if (hasCaiyun) {
      const relayed = await queryCaiyunRelay(lat1, lon1, key1km, allowSoftFresh, {
        cachedDaily: cachedDaily ?? dailyFallback,
        cachedAlerts: cachedAlerts ?? activeCachedAlerts,
        cachedAqi: cachedAqi ?? fallbackAqi,
        quotaMode: quota.mode === 'guarded' ? 'guarded' : 'relay',
      });
      if (relayed) return relayed;
    }
    if (fallbackObs) {
      const safeMin = refreshMinutelyIfEcoSkipped(cachedMinutely);
      return {
        available: true,
        obs: fallbackObs,
        minutely: safeMin ? { ...safeMin, gridKm: 1, radarMode: 'eco' } : null,
        alerts: cachedAlerts ?? activeCachedAlerts,
        hourly24: fallbackHourly ?? [],
        daily15: cachedDaily ?? dailyFallback,
        aqi: fallbackAqi ?? null,
        gridMeta: {
          provider: 'qweather',
          resolutionKm: fallbackObs.resolutionKm ?? 1,
          gridLat: lat1,
          gridLon: lon1,
          radarMode: 'eco',
          quotaMode: quota.mode,
        },
        cached: true,
      };
    }
    if (fallbackHourly && fallbackHourly.length > 0) {
      const safeMin = refreshMinutelyIfEcoSkipped(cachedMinutely);
      return {
        available: true,
        obs: null,
        minutely: safeMin ? { ...safeMin, gridKm: 1, radarMode: 'eco' } : null,
        alerts: cachedAlerts ?? activeCachedAlerts,
        hourly24: fallbackHourly,
        daily15: cachedDaily ?? dailyFallback,
        aqi: fallbackAqi ?? null,
        gridMeta: {
          provider: 'qweather',
          resolutionKm: 1,
          gridLat: lat1,
          gridLon: lon1,
          radarMode: 'eco',
          quotaMode: quota.mode,
        },
        cached: true,
      };
    }
    return { available: false, quotaGuarded: quota.mode === 'guarded' };
  }

  const inflightKey = `${key1km}:${allowSoftFresh ? 'fresh' : 'auto'}`;
  if (qwInflight.has(inflightKey)) {
    return qwInflight.get(inflightKey);
  }

  const task = (async () => {
    const lat1Str = lat1.toFixed(2);
    const lon1Str = lon1.toFixed(2);
    const loc1 = `${lon1Str},${lat1Str}`;
    const lat5Str = lat5.toFixed(2);
    const lon5Str = lon5.toFixed(2);
    const lat15Str = lat15.toFixed(2);
    const lon15Str = lon15.toFixed(2);
    const lat20Str = lat20.toFixed(2);
    const lon20Str = lon20.toFixed(2);

    let obs = cachedObs;
    let minutely = cachedMinutely;
    let hourly24 = cachedHourly;
    let daily15 = cachedDaily;
    let alerts = cachedAlerts;
    let aqi = cachedAqi;

    const reqs = [];
    const fetchMinutelyNow = async () => {
      try {
        const minRes = await fetchQWeatherJson(`/v7/minutely/5m?location=${loc1}`);
        if (minRes?.code === '200' && Array.isArray(minRes.minutely)) {
          minutely = {
            summary: String(minRes.summary || '未来两小时无明显降水'),
            points: minRes.minutely.map((p) => ({
              fxTime: String(p.fxTime || ''),
              precip: Number(p.precip || 0),
            })),
            source: 'qweather',
          };
          cacheSet(qwMinutelyCache, key1km, minutely);
        }
      } catch {
        // ignore
      }
    };

    // 1. 1km 格点实况（0.01° ≈ 1.1km 严守精度；/weather/v1/current 优先，失败自动回退 /v7/weather/now）
    if (!obs) {
      reqs.push(
        (async () => {
          const v1 = await fetchQWeatherJson(`/weather/v1/current/${lat1Str}/${lon1Str}?lang=zh`).catch(() => null);
          let parsed = parseQwV1Current(v1);
          if (!parsed) {
            const v7 = await fetchQWeatherJson(`/v7/weather/now?location=${loc1}`).catch(() => null);
            parsed = parseQwV7Current(v7);
          }
          if (parsed) {
            obs = parsed;
            cacheSet(qwObsCache, key1km, obs);
          }
        })()
      );
    }

    // 2. 1km 2 小时 5 分钟雷达短临（0.01° ≈ 1.1km）：
    //    - 常态（normal，0~1399 次）、手动下拉刷新或已知阴雨态（activeHint）直接并发首拉真雷达，零漏报、零串行等待；
    //    - 仅在 1400 节流态（throttle）且无降雨信号时，等本轮 obs + hourly24 就绪后按 6 项晴干条件决定跳过还是实拉。
    let deferredMinutely = false;
    if (!minutely) {
      if (quota.mode !== 'throttle' || fresh || activeHint) {
        reqs.push(fetchMinutelyNow());
      } else {
        deferredMinutely = true;
      }
    }

    // 3. 原生 1km 模型 24h 逐小时（0.01° ≈ 1.1km 街道级格点；/weather/v1/hourly 优先，失败回退 /v7/weather/24h）
    if (!hourly24) {
      reqs.push(
        (async () => {
          const v1h = await fetchQWeatherJson(
            `/weather/v1/hourly/${lat1Str}/${lon1Str}?hours=24&localTime=true&lang=zh`
          ).catch(() => null);
          let parsed = parseQwV1Hourly(v1h);
          if (parsed.length === 0) {
            const v7h = await fetchQWeatherJson(`/v7/weather/24h?location=${loc1}`).catch(() => null);
            parsed = parseQwV7Hourly(v7h);
          }
          if (parsed.length > 0) {
            hourly24 = parsed;
            cacheSet(qwHourlyCache, key1km, hourly24);
          }
        })()
      );
    }

    // 3b. 16km 市辖区级 15 天日预报（2 小时共享缓存 + 跨零点硬失效，优先 /v7/weather/15d，失败回退 /v7/weather/7d）
    if (!daily15) {
      reqs.push(
        (async () => {
          const loc15 = `${lon15Str},${lat15Str}`;
          const d15 = await fetchQWeatherJson(`/v7/weather/15d?location=${loc15}`).catch(() => null);
          let parsed = parseQwV7Daily(d15);
          if (parsed.length === 0) {
            const d7 = await fetchQWeatherJson(`/v7/weather/7d?location=${loc15}`).catch(() => null);
            parsed = parseQwV7Daily(d7);
          }
          if (parsed.length > 0) {
            daily15 = parsed;
            cacheSet(qwDailyCache, key16km, daily15);
          }
        })()
      );
    }

    // 4. 5.5km 街道/区县级官方突发预警（0.05°；动态 TTL：有预警 3m / 阴雨 4m / 晴朗 6m；仅上游正常响应落缓存，失败回退未硬过期旧有效预警且绝不写空数组负缓存）
    if (alerts === null) {
      reqs.push(
        fetchQWeatherJson(`/weatheralert/v1/current/${lat5Str}/${lon5Str}`)
          .then((alertRes) => {
            const parsedAlert = parseQwAlertResponse(alertRes);
            if (parsedAlert.ok) {
              alerts = parsedAlert.alerts;
              cacheSet(qwAlertCache, key5km, alerts);
            } else if (hadActiveAlerts) {
              alerts = activeCachedAlerts;
            } else {
              qwAlertCache.delete(key5km);
              alerts = [];
            }
          })
          .catch(() => {
            if (hadActiveAlerts) {
              alerts = activeCachedAlerts;
            } else {
              qwAlertCache.delete(key5km);
              alerts = [];
            }
          })
      );
    }

    // 5. 22km 市辖区级国控 AQI（30 分钟缓存）
    if (aqi === null) {
      reqs.push(
        fetchQWeatherJson(`/airquality/v1/current/${lat20Str}/${lon20Str}`)
          .then((airRes) => {
            if (Array.isArray(airRes?.indexes)) {
              const cnIdx = airRes.indexes.find((x) => x.code === 'cn-mee') || airRes.indexes[0];
              const pols = Array.isArray(airRes.pollutants) ? airRes.pollutants : [];
              const getPol = (code) => {
                const p = pols.find((x) => x.code === code);
                const v = Number(p?.concentration?.value);
                return Number.isFinite(v) ? v : null;
              };
              if (cnIdx && Number.isFinite(Number(cnIdx.aqi))) {
                aqi = {
                  cnAqi: Math.round(Number(cnIdx.aqi)),
                  category: String(cnIdx.category || ''),
                  pm25: getPol('pm2p5'),
                  pm10: getPol('pm10'),
                  ozone: getPol('o3'),
                  no2: getPol('no2'),
                  source: 'qweather',
                };
                cacheSet(qwAqiCache, key22km, aqi);
              }
            }
          })
          .catch(() => {})
      );
    }

    await Promise.all(reqs);
    if (!obs && !(hourly24 && hourly24.length > 0)) {
      if (hasCaiyun) {
        const relayed = await queryCaiyunRelay(lat1, lon1, key1km, allowSoftFresh, {
          cachedDaily: sanitizeDailyForDay(daily15 ?? cachedDaily ?? dailyFallback, todayBj),
          cachedAlerts: alerts ?? cachedAlerts,
          cachedAqi: aqi ?? cachedAqi,
          quotaMode: 'relay',
        });
        if (relayed) return relayed;
      }
      return { available: false };
    }

    // 延迟雷达裁决 & 突发变天破锁：
    // 1. 若先前命中节流态晴天合成 ecoSkipped 缓存，但当前非节流态或新实况/新逐时已转阴雨或手刷，立即作废并实拉 1km 雷达；
    // 2. 常态下若本轮新实况已呈现实质降水，而命中的旧雷达为超 3m 零回波晴天缓存，立即作废旧零回波并联动重拉 1km 雷达；
    // 3. 若节流态延迟裁决，6 项晴干条件全满足才合成零回波，否则立刻实拉 1km 雷达。
    if (minutely?.ecoSkipped && !shouldSkipSunnyMinutely(obs, hourly24, null, Boolean(fresh), quota.mode)) {
      minutely = null;
      await fetchMinutelyNow();
    } else if (
      cachedMinutely &&
      minutely === cachedMinutely &&
      shouldBreakStaleDryMinutelyOnFirstRain({
        obs,
        minutely,
        minutelyTs: rawMinRec?.ts,
        nowMs: Date.now(),
        quotaMode: quota.mode,
      })
    ) {
      qwMinutelyCache.delete(key1km);
      minutely = null;
      await fetchMinutelyNow();
    } else if (deferredMinutely && !minutely) {
      if (shouldSkipSunnyMinutely(obs, hourly24, rawMinRec?.val, Boolean(fresh), quota.mode)) {
        minutely = buildEcoSkippedMinutely();
        cacheSet(qwMinutelyCache, key1km, minutely);
        qwMinutelyEcoSkips += 1;
      } else {
        await fetchMinutelyNow();
      }
    }

    minutely = refreshMinutelyIfEcoSkipped(minutely);
    const finalRadarMode = shouldUseActiveRadar(obs, hourly24, minutely) ? 'active' : 'eco';
    const postQuota = getQwQuotaState();
    return {
      available: true,
      obs: obs ?? null,
      minutely: minutely ? { ...minutely, gridKm: 1, radarMode: finalRadarMode } : null,
      alerts: filterActiveAlerts(alerts ?? []),
      hourly24: hourly24 ?? [],
      daily15: sanitizeDailyForDay(daily15 ?? dailyFallback, todayBj),
      aqi: aqi ?? null,
      gridMeta: {
        provider: 'qweather',
        resolutionKm: obs?.resolutionKm ?? 1,
        gridLat: lat1,
        gridLon: lon1,
        radarMode: finalRadarMode,
        quotaMode: postQuota.mode,
      },
      cached: false,
    };
  })().finally(() => {
    qwInflight.delete(inflightKey);
  });

  qwInflight.set(inflightKey, task);
  return task;
}

// ==================== 缓存与防刷限流 ====================
function cacheGet(map, key, ttlMs, evictTtlMs = ttlMs) {
  const hit = map.get(key);
  if (!hit) return null;
  const age = Date.now() - hit.ts;
  if (age > evictTtlMs) {
    map.delete(key);
    return null;
  }
  if (age > ttlMs) {
    return null;
  }
  return hit.val;
}

function cacheSet(map, key, val) {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, { ts: Date.now(), val });
  if (QW_PERSISTED_CACHE_MAPS.has(map)) {
    qwCacheDirty = true;
  }
}

function checkRateLimit(ip) {
  const now = Date.now();
  const win = 60_000;
  const maxReq = RATE_LIMIT_PER_MIN;
  const rec = rateMap.get(ip) || [];
  const fresh = rec.filter((t) => now - t < win);
  if (fresh.length >= maxReq) return false;
  fresh.push(now);
  rateMap.set(ip, fresh);
  if (rateMap.size > 5000) rateMap.clear();
  return true;
}

function getClientIp(req) {
  const remote = String(req.socket.remoteAddress || 'unknown').trim();
  if (!TRUST_PROXY) return remote;
  // 优先读取由可信反代覆写的 X-Real-IP；若只有 X-Forwarded-For 则取最右一跳（防止客户端伪造首个 IP 绕过限流）
  const realIp = typeof req.headers['x-real-ip'] === 'string' ? req.headers['x-real-ip'].trim() : '';
  if (realIp) return realIp;
  const xff = typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'] : '';
  if (xff) {
    const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return remote;
}

function isLocalDirectRequest(req) {
  const remote = String(req.socket.remoteAddress || '');
  const isLoopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  const hasProxyHeaders = Boolean(req.headers['x-forwarded-for'] || req.headers['x-real-ip']);
  return isLoopback && !hasProxyHeaders;
}

function checkAntiBotAndOrigin(req) {
  if (!ENFORCE_SAME_ORIGIN || isLocalDirectRequest(req)) return { ok: true };

  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].trim() : '';
  if (!ua || ua.length < 12 || BOT_UA_RE.test(ua)) {
    return { ok: false, reason: 'forbidden_client' };
  }

  const secFetchSite = typeof req.headers['sec-fetch-site'] === 'string' ? req.headers['sec-fetch-site'].trim().toLowerCase() : '';
  if (secFetchSite === 'cross-site') {
    return { ok: false, reason: 'cross_site_blocked' };
  }

  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim().replace(/\/$/, '') : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
  const xrw = typeof req.headers['x-requested-with'] === 'string' ? req.headers['x-requested-with'].trim() : '';
  const host = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';

  const expectedOrigins = new Set();
  if (SITE_ORIGIN) expectedOrigins.add(SITE_ORIGIN);
  if (host) {
    expectedOrigins.add(`https://${host}`);
    expectedOrigins.add(`http://${host}`);
  }
  for (const allowed of ALLOWED_ORIGINS) {
    expectedOrigins.add(allowed.replace(/\/$/, ''));
  }

  const originAllowed = Boolean(origin && expectedOrigins.has(origin));
  if (origin && !originAllowed) {
    return { ok: false, reason: 'origin_not_allowed' };
  }

  const refererAllowed = Boolean(
    referer &&
      Array.from(expectedOrigins).some((base) => referer === base || referer.startsWith(`${base}/`) || referer.startsWith(`${base}?`))
  );
  if (referer && !refererAllowed) {
    return { ok: false, reason: 'referer_not_allowed' };
  }

  // 必须至少命中一项浏览器同源信号（Sec-Fetch-Site / 同源 Referer / 同源 Origin / 应用自定义头），拦截裸脚本直调
  if (secFetchSite === 'same-origin' || originAllowed || refererAllowed || xrw === 'HeguangWeather') {
    return { ok: true };
  }
  return { ok: false, reason: 'same_origin_required' };
}

function buildSecurityHeaders(req) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
  };
  const origin = typeof req?.headers?.origin === 'string' ? req.headers.origin.trim() : '';
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, HEAD, OPTIONS';
    headers['Vary'] = 'Origin';
  }
  return headers;
}

function sendJson(req, res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, buildSecurityHeaders(req));
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

function getProviderOrder() {
  const list = PRIMARY === 'amap' ? ['amap', 'tencent'] : ['tencent', 'amap'];
  return list.filter((p) => (p === 'amap' ? Boolean(AMAP_KEY) : Boolean(TENCENT_KEY)));
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      if ((req.url || '').length > MAX_URL_LENGTH) {
        return sendJson(req, res, 414, { error: 'uri_too_long' });
      }

      if (req.method === 'OPTIONS') {
        const headers = buildSecurityHeaders(req);
        res.writeHead(204, headers);
        res.end();
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendJson(req, res, 405, { error: 'method_not_allowed' });
      }

      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

      if (url.pathname === '/api/health') {
        const providers = getProviderOrder();
        const headerToken = typeof req.headers['x-health-token'] === 'string' ? req.headers['x-health-token'].trim() : '';
        const allowDetailed = isLocalDirectRequest(req) || (Boolean(HEALTH_TOKEN) && headerToken === HEALTH_TOKEN);
        if (!allowDetailed) {
          return sendJson(req, res, 200, {
            ok: true,
            capabilities: {
              geo: providers.length > 0,
              qweather: Boolean(QWEATHER_KEY && QWEATHER_HOST),
            },
          });
        }
        const quota = getQwQuotaState();
        let testAlertResult = null;
        if (isLocalDirectRequest(req) && url.searchParams.get('testAlert') === '1') {
          testAlertResult = await sendFeishuAlert('【和光天气 · 配额告警通道测试】', [
            `当前和风调用：${quota.calls} / ${QW_DAILY_HARD_LIMIT}（状态：${quota.mode}）`,
            `预警阈值：${QW_DAILY_THROTTLE_LIMIT}（节流提醒）/ ${QW_DAILY_HARD_LIMIT}（顶格告警）`,
            '说明：这是一条配置验收消息；后续仅在真正触达阈值或上游报 402/429 时触发，每日最多各推 1 条。',
          ]);
        }
        return sendJson(req, res, 200, {
          ok: true,
          providers,
          qweather: Boolean(QWEATHER_KEY && QWEATHER_HOST),
          qweatherResolutionKm: 1,
          caiyunConfigured: Boolean(loadCaiyunConfig()),
          caiyunRelayCalls: caiyunDailyCalls,
          feishuAlertConfigured: Boolean(loadFeishuConfig()),
          ...(testAlertResult ? { testAlertResult } : {}),
          qwQuota: {
            day: quota.day,
            calls: quota.calls,
            caiyunRelayCalls: caiyunDailyCalls,
            mode: quota.mode,
            throttleLimit: QW_DAILY_THROTTLE_LIMIT,
            hardLimit: QW_DAILY_HARD_LIMIT,
            alertsSent: qwAlertsSent,
          },
          regeoCacheSize: regeoCache.size,
          searchCacheSize: searchCache.size,
          qwCacheSizes: {
            obs1km: qwObsCache.size,
            min1km: qwMinutelyCache.size,
            hourly1km: qwHourlyCache.size,
            daily16km: qwDailyCache.size,
            alert5km: qwAlertCache.size,
            aqi22km: qwAqiCache.size,
            caiyun1km: caiyunBundleCache.size,
          },
          qwMinutelyEcoSkips,
          apiTrafficToday: getApiTrafficToday(),
          qwCacheSnapshot: {
            version: QW_CACHE_SNAPSHOT_VERSION,
            restoredEntries: qwCacheRestoredEntries,
            lastSavedAt: qwCacheLastSavedAt || null,
            dirty: qwCacheDirty,
          },
          qwCachePolicy: {
            obs: {
              gridDeg: 0.01,
              ttlMin: QW_OBS_TTL_MS / 60000,
              manualFreshFloorSec: QW_MANUAL_FRESH_FLOOR_MS / 1000,
            },
            minutely: {
              gridDeg: 0.01,
              activeTtlMin: QW_MIN_ACTIVE_TTL_MS / 60000,
              ecoTtlMin: QW_MIN_ECO_TTL_MS / 60000,
              manualFreshFloorSec: QW_MANUAL_FRESH_FLOOR_MS / 1000,
              ecoSkipEnabled: quota.mode === 'throttle',
              ecoSkipMode: 'throttle_only',
            },
            hourly: {
              gridDeg: 0.01,
              ttlMin: QW_HOURLY_TTL_MS / 60000,
              manualFreshFloorSec: QW_HOURLY_MANUAL_FRESH_FLOOR_MS / 1000,
            },
            daily: {
              gridDeg: 0.15,
              ttlMin: QW_DAILY_TTL_MS / 60000,
              manualFreshFloorSec: QW_DAILY_MANUAL_FRESH_FLOOR_MS / 1000,
            },
            alert: {
              gridDeg: 0.05,
              activeTtlMin: QW_ALERT_ACTIVE_TTL_MS / 60000,
              wetTtlMin: QW_ALERT_WET_TTL_MS / 60000,
              ecoTtlMin: QW_ALERT_ECO_TTL_MS / 60000,
              manualFreshFloorSec: QW_ALERT_MANUAL_FRESH_FLOOR_MS / 1000,
            },
            aqi: {
              gridDeg: 0.2,
              ttlMin: QW_AQI_TTL_MS / 60000,
              manualFreshFloorSec: QW_AQI_MANUAL_FRESH_FLOOR_MS / 1000,
            },
          },
        });
      }

      const ip = getClientIp(req);
      if (!checkRateLimit(ip)) {
        return sendJson(req, res, 429, { error: 'rate_limited' });
      }

      if (url.pathname === '/api/t') {
        if (!checkTelemetryOrigin(req)) {
          return sendJson(req, res, 403, { error: 'telemetry_forbidden' });
        }
        await appendTelemetryEvent(req, url, ip);
        res.writeHead(204, {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end();
        return;
      }

      const guard = checkAntiBotAndOrigin(req);
      if (!guard.ok) {
        return sendJson(req, res, 403, { error: guard.reason });
      }

      if (url.pathname === '/api/qweather') {
        const lat = Number(url.searchParams.get('lat'));
        const lon = Number(url.searchParams.get('lon'));
        const fresh = url.searchParams.get('fresh') === '1';
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          return sendJson(req, res, 400, { error: 'invalid_coords' });
        }
        recordApiTraffic(req, ip);
        const data = await queryQWeatherBundle(lat, lon, fresh);
        return sendJson(req, res, 200, data);
      }

      const providers = getProviderOrder();
      if (!providers.length) {
        return sendJson(req, res, 503, { error: 'no_map_provider_configured' });
      }

      if (url.pathname === '/api/regeo') {
        const lat = Number(url.searchParams.get('lat'));
        const lon = Number(url.searchParams.get('lon'));
        const accRaw = Number(url.searchParams.get('acc') || 100);
        const acc = Number.isFinite(accRaw) ? Math.max(1, Math.min(50000, accRaw)) : 100;
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
          return sendJson(req, res, 400, { error: 'invalid_coords' });
        }
        if (outOfChina(lat, lon)) {
          return sendJson(req, res, 404, { error: 'outside_china' });
        }

        const allowBuilding = acc <= 220;
        const allowSuburb = acc <= 900;
        const tier = allowBuilding ? 'b' : allowSuburb ? 's' : 'd';
        // ~55m 空间网格量化缓存
        const qLat = Math.round(lat * 2000) / 2000;
        const qLon = Math.round(lon * 2000) / 2000;
        const cacheKey = `${tier}:${qLat.toFixed(4)},${qLon.toFixed(4)}`;

        const cached = cacheGet(regeoCache, cacheKey, CACHE_TTL_MS);
        if (cached) {
          return sendJson(req, res, 200, { ...cached, cached: true });
        }

        for (const p of providers) {
          try {
            const result =
              p === 'tencent'
                ? await queryTencentRegeo(lat, lon, allowBuilding, allowSuburb)
                : await queryAmapRegeo(lat, lon, allowBuilding, allowSuburb);
            if (result) {
              cacheSet(regeoCache, cacheKey, result);
              return sendJson(req, res, 200, result);
            }
          } catch {
            // failover to next provider
          }
        }
        return sendJson(req, res, 502, { error: 'upstream_failed' });
      }

      if (url.pathname === '/api/geo-search') {
        const q = (url.searchParams.get('q') || '').trim();
        if (q.length < 2 || q.length > 40) {
          return sendJson(req, res, 200, { results: [] });
        }
        const cacheKey = q.toLowerCase();
        const cached = cacheGet(searchCache, cacheKey, SEARCH_CACHE_TTL_MS);
        if (cached) {
          return sendJson(req, res, 200, { results: cached, cached: true });
        }

        for (const p of providers) {
          try {
            const results = p === 'tencent' ? await queryTencentSearch(q) : await queryAmapSearch(q);
            if (results.length > 0) {
              cacheSet(searchCache, cacheKey, results);
              return sendJson(req, res, 200, { results });
            }
          } catch {
            // failover
          }
        }
        return sendJson(req, res, 200, { results: [] });
      }

      return sendJson(req, res, 404, { error: 'not_found' });
    } catch {
      return sendJson(req, res, 500, { error: 'internal_error' });
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const restored = loadQwCacheSnapshotSync();
  const restoredApiDevs = loadApiUvStateSync();
  const srv = createServer();
  const flushTimer = setInterval(() => {
    if (qwCacheDirty) {
      saveQwCacheSnapshotSync();
    }
    if (apiUvDirty) {
      saveApiUvStateSync();
    }
  }, QW_CACHE_FLUSH_INTERVAL_MS);
  flushTimer.unref();

  let shuttingDown = false;
  const gracefulExit = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(flushTimer);
    const saved = saveQwCacheSnapshotSync();
    const savedApiDevs = saveApiUvStateSync();
    persistQwQuotaStateSync();
    console.log(
      `[heguang-regeo] received ${signal}, persisted ${saved} cache entries & ${savedApiDevs} api_uv devs, exiting...`
    );
    srv.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGTERM', () => gracefulExit('SIGTERM'));
  process.on('SIGINT', () => gracefulExit('SIGINT'));

  srv.listen(PORT, HOST, () => {
    console.log(
      `[heguang-regeo] listening on http://${HOST}:${PORT} | providers=${getProviderOrder().join(',') || 'NONE'} | restoredCache=${restored} | restoredApiDevs=${restoredApiDevs}`
    );
  });
}
