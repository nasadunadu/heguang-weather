#!/usr/bin/env node
/**
 * 和光天气极简埋点汇总查询脚本（零外部依赖，本地或 ECS 直接运行）
 * 用法：node query-stats.mjs [天数，默认 7] [stats目录，默认同级 stats/]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const daysLimit = Math.max(1, Math.min(90, Number(process.argv[2] || 7) || 7));
const statsDir = process.argv[3] || path.join(path.dirname(fileURLToPath(import.meta.url)), 'stats');

if (!fs.existsSync(statsDir)) {
  console.log(`暂无统计目录: ${statsDir}`);
  process.exit(0);
}

const files = fs
  .readdirSync(statsDir)
  .filter((f) => /^\d{4}-\d{2}\.jsonl$/.test(f))
  .sort();

const byDay = new Map();
const getBucket = (day) => {
  if (!byDay.has(day)) {
    byDay.set(day, {
      dlViewPv: 0,
      dlViewUv: new Set(),
      apkClickPv: 0,
      apkClickUv: new Set(),
      webClickUv: new Set(),
      wxCopyUv: new Set(),
      dauAll: new Set(),
      dauIosPwa: new Set(),
      dauIosWeb: new Set(),
      dauAndApp: new Set(),
      dauAndWeb: new Set(),
      dauDesktop: new Set(),
      openSessions: 0,
      pwaInstalls: new Set(),
      apiIps: new Set(),
      apiDevs: new Set(),
      apiAndApp: new Set(),
      apiByPlat: new Map(),
      apiReqs: 0,
      qwCalls: 0,
      caiyunCalls: 0,
      channels: new Map(),
      versions: new Map(),
    });
  }
  return byDay.get(day);
};

for (const f of files) {
  const content = fs.readFileSync(path.join(statsDir, f), 'utf8');
  for (const line of content.split('\n')) {
    if (!line.trim()) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    const b = getBucket(rec.day);
    const id = rec.d && rec.d !== 'anon' && rec.d !== 'ephemeral' ? `d:${rec.d}` : `i:${rec.ip || 'x'}`;
    if (rec.e === 'dl_view') {
      b.dlViewPv += 1;
      b.dlViewUv.add(id);
    } else if (rec.e === 'dl_apk_click') {
      b.apkClickPv += 1;
      b.apkClickUv.add(id);
    } else if (rec.e === 'dl_web_click') {
      b.webClickUv.add(id);
    } else if (rec.e === 'dl_wx_copy') {
      b.wxCopyUv.add(id);
    } else if (rec.e === 'app_dau' || rec.e === 'app_open') {
      b.dauAll.add(id);
      if (rec.p === 'ios_pwa') b.dauIosPwa.add(id);
      else if (rec.p === 'ios_web') b.dauIosWeb.add(id);
      else if (rec.p === 'android_app') b.dauAndApp.add(id);
      else if (rec.p === 'android_web' || rec.p === 'android_pwa') b.dauAndWeb.add(id);
      else b.dauDesktop.add(id);
      if (rec.e === 'app_open') b.openSessions += 1;
    } else if (rec.e === 'pwa_install') {
      b.pwaInstalls.add(id);
    } else if (rec.e === 'api_uv') {
      if (rec.ip) b.apiIps.add(rec.ip);
      const devId = rec.d || rec.ip || 'x';
      b.apiDevs.add(devId);
      if (rec.p === 'android_app') b.apiAndApp.add(devId);
      const plat = rec.p || 'other';
      if (!b.apiByPlat.has(plat)) b.apiByPlat.set(plat, new Set());
      b.apiByPlat.get(plat).add(devId);
    } else if (rec.e === 'api_day_summary') {
      if (Number.isFinite(Number(rec.apiReqs))) b.apiReqs = Math.max(b.apiReqs, Math.floor(Number(rec.apiReqs)));
      if (Number.isFinite(Number(rec.qwCalls))) b.qwCalls = Math.max(b.qwCalls, Math.floor(Number(rec.qwCalls)));
      if (Number.isFinite(Number(rec.caiyunCalls))) {
        b.caiyunCalls = Math.max(b.caiyunCalls, Math.floor(Number(rec.caiyunCalls)));
      }
    }
    if (rec.ch) {
      if (!b.channels.has(rec.ch)) b.channels.set(rec.ch, new Set());
      b.channels.get(rec.ch).add(id);
    }
    if (rec.v && (rec.e === 'app_dau' || rec.e === 'app_open')) {
      if (!b.versions.has(rec.v)) b.versions.set(rec.v, new Set());
      b.versions.get(rec.v).add(id);
    }
  }
}

// 补充合并今日尚未跨日归档的实时快照（qw-quota.json / api-uv-state.json）
try {
  const quotaPath = path.join(statsDir, 'qw-quota.json');
  if (fs.existsSync(quotaPath)) {
    const q = JSON.parse(fs.readFileSync(quotaPath, 'utf8'));
    if (q?.day) {
      const b = getBucket(q.day);
      if (Number.isFinite(Number(q.calls))) b.qwCalls = Math.max(b.qwCalls, Math.floor(Number(q.calls)));
      if (Number.isFinite(Number(q.caiyunCalls))) {
        b.caiyunCalls = Math.max(b.caiyunCalls, Math.floor(Number(q.caiyunCalls)));
      }
    }
  }
  const uvPath = path.join(statsDir, 'api-uv-state.json');
  if (fs.existsSync(uvPath)) {
    const u = JSON.parse(fs.readFileSync(uvPath, 'utf8'));
    if (u?.day && Number.isFinite(Number(u.reqs))) {
      const b = getBucket(u.day);
      b.apiReqs = Math.max(b.apiReqs, Math.floor(Number(u.reqs)));
    }
  }
} catch {
  // ignore snapshot merge errors
}

const sortedDays = Array.from(byDay.keys()).sort().slice(-daysLimit);
if (!sortedDays.length) {
  console.log('暂无埋点记录');
  process.exit(0);
}

console.log(
  'Day        | DL浏览(PV/UV) | APK点(次/人) | 点网页 | 总DAU | iOS桌面 | iOS网页 | 安卓App | 安卓网页 | 桌面 | 会话 | PWA新增 | 底层IP | 底层设备 | 底层安卓App | API请求 | 和风穿透'
);
console.log('-'.repeat(169));
const wauAll = new Set();
const wauApiIps = new Set();
const wauApiDevs = new Set();
const wauApiAndApp = new Set();
for (const day of sortedDays) {
  const b = byDay.get(day);
  for (const id of b.dauAll) wauAll.add(id);
  for (const ip of b.apiIps) wauApiIps.add(ip);
  for (const d of b.apiDevs) wauApiDevs.add(d);
  for (const d of b.apiAndApp) wauApiAndApp.add(d);
  console.log(
    [
      day.padEnd(10),
      `${b.dlViewPv}/${b.dlViewUv.size}`.padStart(13),
      `${b.apkClickPv}/${b.apkClickUv.size}`.padStart(12),
      String(b.webClickUv.size).padStart(6),
      String(b.dauAll.size).padStart(5),
      String(b.dauIosPwa.size).padStart(7),
      String(b.dauIosWeb.size).padStart(7),
      String(b.dauAndApp.size).padStart(7),
      String(b.dauAndWeb.size).padStart(8),
      String(b.dauDesktop.size).padStart(4),
      String(b.openSessions).padStart(4),
      String(b.pwaInstalls.size).padStart(7),
      String(b.apiIps.size).padStart(6),
      String(b.apiDevs.size).padStart(8),
      String(b.apiAndApp.size).padStart(11),
      (b.apiReqs > 0 ? String(b.apiReqs) : '-').padStart(7),
      (b.qwCalls > 0 || b.caiyunCalls > 0
        ? `${b.qwCalls}${b.caiyunCalls > 0 ? `+${b.caiyunCalls}cy` : ''}`
        : '-'
      ).padStart(8),
    ].join(' | ')
  );
}
console.log('-'.repeat(169));
console.log(`区间去重总活跃设备(${sortedDays.length}天 · 前端埋点): ${wauAll.size}`);
console.log(
  `区间底层全量去重(${sortedDays.length}天 · API层含老版本): 独立IP ${wauApiIps.size} / 设备指纹 ${wauApiDevs.size} (底层安卓App: ${wauApiAndApp.size})`
);

// 次日留存（最近两个有数据的相邻日）
if (sortedDays.length >= 2) {
  const prevDay = sortedDays[sortedDays.length - 2];
  const lastDay = sortedDays[sortedDays.length - 1];
  const prevSet = byDay.get(prevDay).dauAll;
  const lastSet = byDay.get(lastDay).dauAll;
  let retained = 0;
  for (const id of prevSet) if (lastSet.has(id)) retained += 1;
  const rate = prevSet.size ? ((retained / prevSet.size) * 100).toFixed(1) : '0.0';
  console.log(`相邻日留存(${prevDay} -> ${lastDay}): ${retained}/${prevSet.size} (${rate}%)`);
}

// 最新一天渠道分布
const latest = byDay.get(sortedDays[sortedDays.length - 1]);
const chSummary = Array.from(latest.channels.entries())
  .map(([k, s]) => `${k}:${s.size}`)
  .sort()
  .join(', ');
const verSummary = Array.from(latest.versions.entries())
  .map(([k, s]) => `v${k}:${s.size}`)
  .sort()
  .join(', ');
const apiPlatSummary = Array.from(latest.apiByPlat.entries())
  .map(([k, s]) => `${k}:${s.size}`)
  .sort()
  .join(', ');
console.log(`最新一日渠道(UV): ${chSummary || '-'}`);
console.log(`最新一日版本(DAU): ${verSummary || '-'}`);
console.log(`最新一日底层API端型(去重设备): ${apiPlatSummary || '-'}`);
