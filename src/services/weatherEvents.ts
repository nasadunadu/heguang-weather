import { getWmoInfo } from '../constants/weather';
import type { CoolingEvent, Daily40Point, DailyForecast, HourlyPoint, MinutelyRainData } from '../types/weather';

export type WeatherChangeKind = 'cooling' | 'warming' | 'rain-streak';

export interface WeatherChangeAlert {
  kind: WeatherChangeKind;
  /** 距离今天还有几天：1 = 明天，2..3 = 提前 2-3 天提醒，0 = 当天（自动消失） */
  daysAway: number;
  startDate: string;
  dateLabel: string;
  /** 顶栏提醒短标签（如「降温提醒」「升温提醒」「连雨提醒」） */
  alertTag: string;
  /** 顶栏紧凑胶囊标签（如「12月7日 降9°」） */
  badgeLabel: string;
  /** 顶栏完整一行精简摘要（如「12月7日(下周一) 降温 9° · 降至 19°/11°」） */
  compactSummary: string;
  /** 首屏动态提示条精炼主文案（绝不截断、绝不与体感矛盾） */
  headline: string;
  /** 辅助数值与行动建议 */
  detail: string;
  priority: number;
}

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** 按中国自然周（周一至周日）格式化日期为「12月8日 下周二」 */
export function formatZhWeekdayDate(targetDate: string, todayDate: string): {
  full: string;
  shortWeek: string;
  isTomorrow: boolean;
} {
  const todayDt = parseYmd(todayDate);
  const targetDt = parseYmd(targetDate);
  const diffDays = Math.round((targetDt.getTime() - todayDt.getTime()) / 86400000);

  const mondayOf = (dt: Date) => {
    const day = dt.getDay();
    const offset = day === 0 ? -6 : 1 - day;
    const m = new Date(dt);
    m.setDate(dt.getDate() + offset);
    m.setHours(0, 0, 0, 0);
    return m.getTime();
  };

  const [, sm, sd] = targetDate.split('-').map(Number);
  const weekChars = ['日', '一', '二', '三', '四', '五', '六'];
  const wChar = weekChars[targetDt.getDay()];
  const weekDiff = Math.round((mondayOf(targetDt) - mondayOf(todayDt)) / (7 * 86400000));
  const weekText = weekDiff === 0 ? `本周${wChar}` : weekDiff === 1 ? `下周${wChar}` : `周${wChar}`;

  return {
    full: `${sm}月${sd}日 ${weekText}`,
    shortWeek: weekText,
    isTomorrow: diffDays === 1,
  };
}

/**
 * 经过 20 城 × 40 天（260 城日滑动窗口）实盘回测校准的「明显降温 / 寒潮」识别算法：
 * 1. 先爬升到真实局部峰值 peakIdx，若未达标只步进 peakIdx+1（严禁跳过次级峰值如西安 D4）
 * 2. 峰后 5 天内寻找真正波谷，中途明显回升 (>2°C 或回到距峰 1°C 以内) 即终止本段
 * 3. 过滤 Day16 确定性 → Day17 次季节 EC46 拼接处的夜间辐射温差假降温（北京 12-17 伪信号）
 * 4. 强约束：起降日 onsetIdx 较前日必须真下跌 >= 3.0°C（优先锁定单日骤降 >= 5.0°C 的主跌日）
 * 5. 彻底杜绝「今天 15° 明天 16° 却提示明日大幅降温至 16°」的逻辑悖论！
 */
export function detectAccurateCoolingEvents(days: Daily40Point[]): CoolingEvent[] {
  const events: CoolingEvent[] = [];
  if (days.length < 3) return events;

  let i = 0;
  while (i < days.length - 1) {
    // 严格爬升到局部最高温峰值
    while (i + 1 < days.length && days[i + 1].tmax >= days[i].tmax) {
      i += 1;
    }
    const peakIdx = i;
    if (peakIdx >= days.length - 1) break;

    // 从峰值往后寻找真正落底的波谷（基础 5 天，若第 5 天后仍在继续下跌则顺延追踪至真正谷底，最多 8 天）
    let troughIdx = peakIdx + 1;
    let lowestTmax = days[troughIdx].tmax;
    let lowestTmin = days[troughIdx].tmin;
    const hardEnd = Math.min(days.length - 1, peakIdx + 8);

    for (let j = peakIdx + 1; j <= hardEnd; j++) {
      // 超过 5 天且已经不再刷新低温，停止延伸
      if (j > peakIdx + 5 && days[j].tmax >= lowestTmax) {
        break;
      }
      // 中途回暖 > 2.0°C，或重新反弹回到距峰值 1.0°C 以内，说明主跌段尚未开始或已结束
      if (j > troughIdx && (days[j].tmax > lowestTmax + 2.0 || days[j].tmax >= days[peakIdx].tmax - 1.0)) {
        break;
      }
      if (days[j].tmax < lowestTmax) {
        lowestTmax = days[j].tmax;
        troughIdx = j;
      }
      if (days[j].tmin < lowestTmin) {
        lowestTmin = days[j].tmin;
      }
    }

    // 防止 Day16(确定性) → Day17(次季节集合中位数) 跨模型拼接产生伪降温
    const crossesModelSeam = days[peakIdx].tier !== days[troughIdx].tier;

    const maxDrop = +(days[peakIdx].tmax - lowestTmax).toFixed(1);
    const minDrop = +(days[peakIdx].tmin - lowestTmin).toFixed(1);
    const meanDrop = +(days[peakIdx].tmean - days[troughIdx].tmean).toFixed(1);

    // 达标门槛：
    // - 国标寒潮：最低温降 >= 8°C 且谷底最低温 <= 4°C，同时白天最高温也必须实降 >= 5°C（过滤纯夜间辐射温差与拼接假信号）
    // - 明显/大幅降温：过程最高温降 >= 7.0°C 且均温降 >= 4.5°C
    const isColdWave = minDrop >= 8.0 && lowestTmin <= 4.0 && maxDrop >= 5.0 && !crossesModelSeam;
    const isSignificant =
      isColdWave || (maxDrop >= 7.0 && meanDrop >= 4.5 && (!crossesModelSeam || maxDrop >= 9.0));

    if (isSignificant) {
      // 1. 优先锁定首个单日最高温骤降 >= 5°C 的主跌日
      let onsetIdx = -1;
      for (let k = peakIdx + 1; k <= troughIdx; k++) {
        if (days[k - 1].tmax - days[k].tmax >= 5.0) {
          onsetIdx = k;
          break;
        }
      }
      // 2. 其次找首个单日最高温降 >= 3.0°C 的实质下跌日（绝不选中持平或反涨的日子）
      if (onsetIdx === -1) {
        for (let k = peakIdx + 1; k <= troughIdx; k++) {
          if (days[k - 1].tmax - days[k].tmax >= 3.0) {
            onsetIdx = k;
            break;
          }
        }
      }
      // 3. 若多日阴跌无单日 >= 3°，锁定最大单日跌幅日且必须 >= 2.5°C
      if (onsetIdx === -1) {
        let maxStep = 0;
        for (let k = peakIdx + 1; k <= troughIdx; k++) {
          const step = days[k - 1].tmax - days[k].tmax;
          if (step > maxStep) {
            maxStep = step;
            onsetIdx = k;
          }
        }
        if (maxStep < 2.5) onsetIdx = -1;
      }

      if (onsetIdx >= 1) {
        // 如果峰值比真正的起跌日早 3 天以上（中间缓慢平台阴跌），以起跌前一日为展示起点更贴合图表视觉
        const effectivePeakIdx = onsetIdx - peakIdx >= 3 ? onsetIdx - 1 : peakIdx;
        const effectiveDrop = +(days[effectivePeakIdx].tmax - days[troughIdx].tmax).toFixed(1);
        events.push({
          startDate: days[onsetIdx].date,
          endDate: days[troughIdx].date,
          startTemp: days[effectivePeakIdx].tmax,
          endTemp: days[troughIdx].tmax,
          drop: Math.max(effectiveDrop, maxDrop),
        });
        i = troughIdx + 1;
        continue;
      }
    }

    // 关键修复：未达标时只向前推进 1 天，绝不跳到 troughIdx 导致漏掉中间次级峰值（如西安 12-05）！
    i = peakIdx + 1;
  }

  return events;
}

/**
 * 经过 20 城 × 40 天全周期回测校准的三大重要天气变化研判引擎：
 * 1. 明显降温 / 寒潮 / 转凉：起降日必真降（>=3°），明日提醒必比今日冷 >=3.5°，谷底必比今日冷 >=3°；
 *    按谷底体感温度分级措辞（绝不对 23° 暖天喊“注意保暖”）
 * 2. 明显升温：目标最高温 >= 8°（滤哈尔滨零下假回暖）、真比今日暖 >= 5°、次日不暴跌 >= 5°（滤沈阳过山车）、文案数字严格匹配
 * 3. 连续降雨：单日有效降雨 >= 2.5mm（滤毛毛雨），连续 >=3天且>=15mm 或 >=2天中大雨且>=20mm；
 *    若今天已经在下雨（已处于过程当天），不再错报「明起连雨」
 */
export function detectUpcomingWeatherChanges(
  daily16: DailyForecast[],
  coolingEvents: CoolingEvent[]
): WeatherChangeAlert[] {
  if (daily16.length < 2) return [];
  const today = daily16[0];
  const todayDate = today.date;
  const alerts: WeatherChangeAlert[] = [];

  // 1. 明显降温 / 寒潮 / 转凉（未来 1–12 天）
  for (const ev of coolingEvents) {
    const idx = daily16.findIndex((d) => d.date === ev.startDate);
    if (idx < 1 || idx > 12) continue;

    const target = daily16[idx];
    const prev = daily16[idx - 1];
    const singleDrop = +(prev.tmax - target.tmax).toFixed(1);
    const troughDropFromToday = +(today.tmax - ev.endTemp).toFixed(1);

    // 铁律 1：起降日当天必须真的在明显降温
    if (singleDrop < 3.0) continue;
    // 铁律 2：若是明日提醒，明天最高温必须明显低于今天至少 3.5°C（彻底杜绝 15°->16° 报降温）
    if (idx === 1 && today.tmax - target.tmax < 3.5) continue;
    // 铁律 3：整轮降温后的谷底必须比今天至少冷 3.0°C（先大涨再回落但仍比今天暖和，不对今天用户喊降温）
    if (troughDropFromToday < 3.0) continue;

    const totalDrop = Math.round(ev.drop);
    const troughIdx = daily16.findIndex((d) => d.date === ev.endDate);
    const troughTmin = troughIdx >= 0 ? daily16[troughIdx].tmin : target.tmin;
    const destTemp = Math.round(ev.endTemp);

    const isColdWave = ev.drop >= 8 && troughTmin <= 4 && destTemp <= 10;
    const isWarmCoolDown = destTemp >= 20 && troughTmin >= 14;
    // 暖区回落（如广州 30°→23°）只有降幅 >= 8°C 才提示「明显转凉」
    if (isWarmCoolDown && ev.drop < 8.0) continue;

    const fmt = formatZhWeekdayDate(ev.startDate, todayDate);
    const [, sm, sd] = ev.startDate.split('-').map(Number);
    const mdText = `${sm}月${sd}日`;
    const levelWord = isColdWave
      ? '寒潮降温'
      : isWarmCoolDown
        ? '明显转凉'
        : totalDrop >= 10
          ? '大幅降温'
          : '明显降温';
    const actionWord = isWarmCoolDown ? '转凉' : '降温';
    const roundedTmin = Math.round(troughTmin);

    const advice = isColdWave
      ? '注意防寒保暖'
      : isWarmCoolDown
        ? '暑热缓解，早晚微凉'
        : destTemp <= 12
          ? '注意添衣保暖'
          : '早晚偏凉，适时添衣';

    alerts.push({
      kind: 'cooling',
      daysAway: idx,
      startDate: ev.startDate,
      dateLabel: fmt.isTomorrow ? '明日' : fmt.full,
      alertTag: isColdWave ? '寒潮提醒' : isWarmCoolDown ? '转凉提醒' : '降温提醒',
      badgeLabel: fmt.isTomorrow
        ? `明日降${totalDrop}°`
        : `${mdText} 降${totalDrop}°`,
      compactSummary: fmt.isTomorrow
        ? `明日${actionWord} ${totalDrop}° · 降至 ${destTemp}°/${roundedTmin}°`
        : `${mdText}(${fmt.shortWeek}) ${actionWord} ${totalDrop}° · 降至 ${destTemp}°/${roundedTmin}°`,
      headline: fmt.isTomorrow
        ? `明日${levelWord} ${totalDrop}°（至 ${destTemp}°）`
        : `${mdText} ${actionWord} ${totalDrop}°（至 ${destTemp}°）`,
      detail:
        singleDrop >= 5 && Math.round(singleDrop) < totalDrop - 1
          ? `首日直降 ${Math.round(singleDrop)}° · 最低 ${roundedTmin}° · ${advice}`
          : `最低 ${roundedTmin}° · ${advice}`,
      priority: idx === 1 ? 1 : 10 + idx,
    });
    break;
  }

  // 2. 明显升温（未来 1–7 天）
  for (let i = 1; i <= Math.min(7, daily16.length - 1); i++) {
    const prev = daily16[i - 1];
    const cur = daily16[i];
    const next = daily16[i + 1];
    const dayRise = cur.tmax - prev.tmax;
    const base2 = daily16[Math.max(0, i - 2)];
    const rise48 = cur.tmax - base2.tmax;
    const riseFromToday = cur.tmax - today.tmax;

    // 铁律 1：升温后最高温必须 >= 8°C（严寒零下波动不算回暖）
    if (cur.tmax < 8.0) continue;
    // 铁律 2：必须真的比今天暖和至少 5°C（排除先跌后反弹）
    if (riseFromToday < 5.0) continue;
    // 铁律 3：次日不能立刻断崖暴跌 >= 5°C（排除一日过山车）
    if (next && cur.tmax - next.tmax >= 5.0) continue;

    if (dayRise >= 5.0 || (rise48 >= 6.5 && dayRise >= 3.0)) {
      const fmt = formatZhWeekdayDate(cur.date, todayDate);
      const [, wm, wd] = cur.date.split('-').map(Number);
      const wMdText = `${wm}月${wd}日`;
      const todayGain = Math.round(riseFromToday);
      const dayGain = Math.round(dayRise);
      const detailPrefix =
        dayGain >= todayGain + 2
          ? `单日升 +${dayGain}°（较今日 +${todayGain}°）`
          : `较今日回暖 +${todayGain}°`;

      alerts.push({
        kind: 'warming',
        daysAway: i,
        startDate: cur.date,
        dateLabel: fmt.isTomorrow ? '明日' : fmt.full,
        alertTag: '升温提醒',
        badgeLabel: fmt.isTomorrow ? `明日升+${todayGain}°` : `${wMdText} 升+${todayGain}°`,
        compactSummary: fmt.isTomorrow
          ? `明日升温 +${todayGain}° · 最高 ${Math.round(cur.tmax)}°`
          : `${wMdText}(${fmt.shortWeek}) 升温 +${todayGain}° · 最高 ${Math.round(cur.tmax)}°`,
        headline: fmt.isTomorrow
          ? `明日升温 +${todayGain}°（至 ${Math.round(cur.tmax)}°）`
          : `${wMdText} 升温 +${todayGain}°（至 ${Math.round(cur.tmax)}°）`,
        detail: `${detailPrefix} · 昼夜温差 ${Math.round(cur.tmax - cur.tmin)}°`,
        priority: i === 1 ? 2 : 12 + i,
      });
      break;
    }
  }

  // 3. 连续降雨 / 强降水过程（有效降雨日 precip >= 2.5mm，且前一日无有效降雨才算新一轮开启）
  const isEffectiveRain = (d: DailyForecast) => d.precip >= 2.5;
  let i = 1;
  while (i < Math.min(13, daily16.length)) {
    if (!isEffectiveRain(daily16[i])) {
      i += 1;
      continue;
    }
    const rStart = i;
    // 如果今天已经在下有效雨且明天紧接连续，说明本轮连雨“今天已触发”，跳过不报“明起连雨”
    const alreadyStartedToday = rStart === 1 && isEffectiveRain(today);

    let rLen = 0;
    let rMm = 0;
    let allMediumOrHeavy = true;
    while (i < Math.min(14, daily16.length) && isEffectiveRain(daily16[i])) {
      rLen += 1;
      rMm += daily16[i].precip;
      if (daily16[i].precip < 5.0) allMediumOrHeavy = false;
      i += 1;
    }

    if (alreadyStartedToday) continue;

    const qualifies = (rLen >= 3 && rMm >= 15) || (rLen >= 2 && allMediumOrHeavy && rMm >= 20);
    if (qualifies && rStart <= 10) {
      const startDay = daily16[rStart];
      const fmt = formatZhWeekdayDate(startDay.date, todayDate);
      const [, rm, rd] = startDay.date.split('-').map(Number);
      const rMdText = `${rm}月${rd}日`;
      alerts.push({
        kind: 'rain-streak',
        daysAway: rStart,
        startDate: startDay.date,
        dateLabel: fmt.isTomorrow ? '明日' : fmt.full,
        alertTag: '连雨提醒',
        badgeLabel: fmt.isTomorrow ? `明起连雨${rLen}天` : `${rMdText} 连雨${rLen}天`,
        compactSummary: fmt.isTomorrow
          ? `明起连雨 ${rLen} 天 · 累计约 ${Math.round(rMm)}mm`
          : `${rMdText}(${fmt.shortWeek}) 起连雨 ${rLen} 天 · 约 ${Math.round(rMm)}mm`,
        headline: fmt.isTomorrow ? `明起连雨 ${rLen} 天` : `${rMdText} 起连雨 ${rLen} 天`,
        detail: `累计雨量约 ${Math.round(rMm)}mm · 出行注意备伞`,
        priority: rStart === 1 ? 1.5 : 11 + rStart,
      });
      break;
    }
  }

  // 防冷暖互搏：若未来 1-3 天内同时出现降温与升温，仅保留体感风险更高的降温（不左右互搏）
  const hasNearCooling = alerts.some((a) => a.kind === 'cooling' && a.daysAway <= 3);
  const filtered = hasNearCooling
    ? alerts.filter((a) => !(a.kind === 'warming' && a.daysAway <= 3))
    : alerts;

  filtered.sort((a, b) => a.priority - b.priority);
  return filtered;
}

export interface ImpendingRainNotice {
  urgency: 'now' | 'radar' | 'soon12h' | 'within24h';
  hourIndex: number;
  hoursAway: number;
  minutesAway?: number;
  startTimeLabel: string;
  clockLabel: string;
  rainText: string;
  badgeLabel: string;
  headline: string;
  detail: string;
  prob: number;
  precip: number;
}

/** 单一判雨口径：供 24h 逐时条与临期下雨播报共享 */
export function isHourlyRainPoint(h: HourlyPoint): boolean {
  const { kind } = getWmoInfo(h.code);
  const rainCode = kind === 'drizzle' || kind === 'rain' || kind === 'heavy-rain' || kind === 'thunder';
  return rainCode || h.precip >= 0.25 || h.prob >= 48;
}

function normalizeRainWord(code: number, precip: number): string {
  const { kind, shortText } = getWmoInfo(code);
  if (kind === 'thunder') return '雷阵雨';
  if (kind === 'heavy-rain' || precip >= 8) return '大雨';
  if (kind === 'rain' && precip >= 2.5) return '中雨';
  if (kind === 'drizzle' || kind === 'rain') return shortText.includes('雨') ? shortText : '小雨';
  if (precip >= 2.5) return '中雨';
  return '小雨';
}

/**
 * 将逐小时 ISO 时间转成中国人口语化临期时间：
 * - 当前 21:00，目标次日 00:00 →「今晚 12 点」
 * - 当前 21:00，目标次日 02:00 →「明日凌晨 2 点」
 * - 当前 21:00，目标次日 07:00 →「明早 7 点」
 * - 当前 10:00，目标当日 15:00 →「今天下午 15 点」
 */
function formatNaturalRainTime(nowIso: string, targetIso: string): { spoken: string; clock: string } {
  const nowDate = nowIso.slice(0, 10);
  const targetDate = targetIso.slice(0, 10);
  const hh = Number(targetIso.slice(11, 13));
  const clock = targetIso.slice(11, 16) || `${String(hh).padStart(2, '0')}:00`;
  const isSameDay = nowDate === targetDate;

  if (isSameDay) {
    if (hh < 6) return { spoken: `凌晨 ${hh} 点`, clock };
    if (hh < 9) return { spoken: `今早 ${hh} 点`, clock };
    if (hh < 12) return { spoken: `今天上午 ${hh} 点`, clock };
    if (hh === 12) return { spoken: '今天中午 12 点', clock };
    if (hh < 18) return { spoken: `今天下午 ${hh} 点`, clock };
    return { spoken: `今晚 ${hh} 点`, clock };
  }

  // 次日 00:00 在中文语境下最自然表达为「今晚 12 点」
  if (hh === 0) return { spoken: '今晚 12 点', clock: '00:00' };
  if (hh <= 5) return { spoken: `明日凌晨 ${hh} 点`, clock };
  if (hh <= 8) return { spoken: `明早 ${hh} 点`, clock };
  if (hh <= 11) return { spoken: `明天上午 ${hh} 点`, clock };
  if (hh === 12) return { spoken: '明天中午 12 点', clock };
  if (hh <= 17) return { spoken: `明天下午 ${hh} 点`, clock };
  return { spoken: `明晚 ${hh} 点`, clock };
}

export interface MinutelyRainBandEval {
  /** A 档：本点位确证稳态降雨（实测 >=0.4mm 且高湿/强回波，或 >=1.2mm） */
  isSteadyLocalRain: boolean;
  /** B 档：周边 1km 格点当前有局地降雨，但尚未达到全格点稳态覆盖（避免武断宣称本点位正下大雨） */
  isNearby1kmRaining: boolean;
  /** L1: 地面实况或当前雷达格已有落雨信号（含 A 档与 B 档） */
  isSurfaceRainingNow: boolean;
  /** L1/L2: 达到高置信连续雨带（或已落雨）门槛，可驱动顶部提醒并回写 24h / 15 天 */
  isHighConfidenceBand: boolean;
  /** L4: 存在零星弱回波但未形成稳定连续雨带 */
  hasWeakEchoOnly: boolean;
  /** 过滤过期点后的有效 5 分钟点集 */
  activePts: Array<{ p: MinutelyRainData['points'][number]; fxMs: number }>;
  /** 高置信雨带起雨索引（在 activePts 内），-1 表示无高置信雨带 */
  onsetIdx: number;
  /** 预计渐停索引（在 activePts 内），-1 表示 2h 内未见明显停雨 */
  stopIdx: number;
  /** 起雨后 15 分钟窗口内峰值 (mm/5min) */
  onsetPeak: number;
  /** 2h 峰值 (mm/5min) */
  maxMm: number;
  /** 2h 累计估算雨量 (mm) */
  totalMm: number;
  /** 距起雨剩余分钟（按真实墙钟 nowMs） */
  remainMin: number;
  /** 距渐停剩余分钟（-1 表示未知） */
  stopRemainMin: number;
  /** 起雨时刻 HH:mm */
  fxClock: string;
  /** 预计渐停时刻 HH:mm */
  stopClock: string;
  /** 起雨雨强中文词：小雨 / 中雨 / 大雨 */
  rainWord: string;
  /** 高置信雨带覆盖的小时偏移（0/1/2）及每小时累计雨量与峰值，供回写 24h 逐时使用 */
  hourImpacts: Map<number, { sumMm: number; max5m: number }>;
}

/**
 * 1km 2 小时分钟级雷达统一评估器（单点真相源）：
 * 供 weatherApi(回写 24h/15天)、detectImpendingRain(顶部提醒)、MinutelyRadarCard(雷达卡) 三处共享，
 * 杜绝「上面提醒下雨、24h 显示多云、雷达卡标无回波」的口径割裂。
 *
 * 判定标准（不再用雨前干湿度误杀即将移入的连续真雨带）：
 * - L1 已落雨：地面实测 currentPrecip >= 0.1mm，或雷达首格 >=0.12mm 且次格 >=0.10mm
 * - L2 高置信连续雨带：
 *   1) 连续 >=3 格（>=15 分钟）均有回波 (>=0.08mm/5min)，且 2h 累计 >=0.50mm 或峰值 >=0.25mm/5min；或
 *   2) 连续 >=2 格（>=10 分钟）强回波 (>=0.20mm/5min) 且峰值 >=0.35mm/5min
 */
export function evaluateMinutelyRainBand(
  minutelyRain: MinutelyRainData | null,
  currentPrecip = 0,
  nowMs: number = Date.now(),
  currentHumidity = 75
): MinutelyRainBandEval {
  const steadyFallback =
    currentPrecip >= 0.4 || (currentPrecip >= 0.1 && currentHumidity >= 72);
  const empty: MinutelyRainBandEval = {
    isSteadyLocalRain: steadyFallback,
    isNearby1kmRaining: !steadyFallback && currentPrecip >= 0.1,
    isSurfaceRainingNow: currentPrecip >= 0.1,
    isHighConfidenceBand: currentPrecip >= 0.1,
    hasWeakEchoOnly: false,
    activePts: [],
    onsetIdx: currentPrecip >= 0.1 ? 0 : -1,
    stopIdx: -1,
    onsetPeak: currentPrecip >= 0.1 ? +(currentPrecip / 12).toFixed(2) : 0,
    maxMm: 0,
    totalMm: 0,
    remainMin: 0,
    stopRemainMin: -1,
    fxClock: '',
    stopClock: '',
    rainWord: currentPrecip >= 8 ? '大雨' : currentPrecip >= 2.5 ? '中雨' : '小雨',
    hourImpacts: new Map(),
  };

  if (!minutelyRain?.points?.length) return empty;

  const raw24 = minutelyRain.points.slice(0, 24).map((p) => {
    const parsedMs = p.fxTime ? Date.parse(p.fxTime) : NaN;
    return { p, fxMs: Number.isFinite(parsedMs) ? parsedMs : NaN };
  });
  const filtered = raw24.filter((item) => Number.isNaN(item.fxMs) || item.fxMs >= nowMs - 4 * 60 * 1000);
  const activePts = filtered.length >= 4 ? filtered : raw24;

  let maxMm = 0;
  let totalMm = 0;
  for (const item of activePts) {
    const v = Math.max(0, item.p.precip);
    if (v > maxMm) maxMm = v;
    totalMm += v;
  }

  const p0 = activePts[0]?.p.precip ?? 0;
  const p1 = activePts[1]?.p.precip ?? 0;
  // 与墨迹/彩云对齐：实测 >= 0.1mm 或 1km 雷达首两格持续回波（高湿 >=68% 且 >=0.08mm/5分，或强回波 >=0.2mm）即确认当下已落雨
  const radarNowActive = p0 >= 0.08 && p1 >= 0.08 && (currentHumidity >= 68 || p0 >= 0.2);
  const isSurfaceRainingNow = currentPrecip >= 0.1 || radarNowActive;
  const isSteadyLocalRain =
    currentPrecip >= 0.4 ||
    (currentPrecip >= 0.1 && (currentHumidity >= 72 || p0 >= 0.08)) ||
    (p0 >= 0.12 && p1 >= 0.1 && currentHumidity >= 72);
  const isNearby1kmRaining = !isSteadyLocalRain && isSurfaceRainingNow;

  // 扫描首个连续 >=3 格 (>=0.08mm/5min) 的稳定雨带，或连续 >=2 格 (>=0.20mm/5min) 强回波雨带
  const ECHO_FLOOR = 0.08;
  let bandStart = -1;
  let bandLen = 0;
  let strongStart = -1;
  for (let i = 0; i < activePts.length; i++) {
    if (activePts[i].p.precip >= ECHO_FLOOR) {
      let j = i;
      while (j < activePts.length && activePts[j].p.precip >= ECHO_FLOOR) j++;
      const len = j - i;
      if (len >= 3 && bandStart < 0) {
        bandStart = i;
        bandLen = len;
      }
      if (strongStart < 0 && len >= 2) {
        for (let k = i; k < j - 1; k++) {
          if (activePts[k].p.precip >= 0.2 && activePts[k + 1].p.precip >= 0.2) {
            strongStart = k;
            break;
          }
        }
      }
      i = j;
    }
  }

  const hasContinuousBand = bandStart >= 0 && bandLen >= 3 && (totalMm >= 0.5 || maxMm >= 0.25);
  const hasStrongShortBand = strongStart >= 0 && maxMm >= 0.35;
  const isHighConfidenceBand = isSurfaceRainingNow || hasContinuousBand || hasStrongShortBand;
  const hasWeakEchoOnly = !isHighConfidenceBand && maxMm > 0;

  let onsetIdx = -1;
  if (isSurfaceRainingNow) {
    onsetIdx = 0;
  } else if (hasContinuousBand) {
    onsetIdx = bandStart;
  } else if (hasStrongShortBand) {
    onsetIdx = strongStart;
  }

  let stopIdx = -1;
  if (onsetIdx >= 0) {
    for (let i = onsetIdx + 1; i < activePts.length; i++) {
      if (
        activePts[i].p.precip < ECHO_FLOOR &&
        (i + 1 >= activePts.length || activePts[i + 1].p.precip < ECHO_FLOOR)
      ) {
        stopIdx = i;
        break;
      }
    }
  }

  const onsetPeak =
    onsetIdx >= 0
      ? activePts.slice(onsetIdx, onsetIdx + 3).reduce((m, item) => Math.max(m, item.p.precip), 0)
      : 0;
  const effectivePeak = Math.max(onsetPeak, currentPrecip >= 0.1 ? currentPrecip / 12 : 0);
  const rainWord = effectivePeak >= 0.7 ? '大雨' : effectivePeak >= 0.25 ? '中雨' : '小雨';

  const firstItem = onsetIdx >= 0 ? activePts[onsetIdx] : null;
  const fxClock = firstItem?.p.fxTime?.match(/T(\d{2}:\d{2})/)?.[1] || '';
  const stopClock = stopIdx >= 0 ? activePts[stopIdx]?.p.fxTime?.match(/T(\d{2}:\d{2})/)?.[1] || '' : '';
  const remainMin =
    onsetIdx <= 0 || isSurfaceRainingNow
      ? 0
      : firstItem && !Number.isNaN(firstItem.fxMs)
        ? Math.max(0, Math.round((firstItem.fxMs - nowMs) / 60000))
        : onsetIdx * 5;
  const stopRemainMin =
    stopIdx >= 0
      ? !Number.isNaN(activePts[stopIdx].fxMs)
        ? Math.max(5, Math.round((activePts[stopIdx].fxMs - nowMs) / 60000))
        : stopIdx * 5
      : -1;

  // 聚合高置信雨带落入的小时偏移（0/1/2）用于同步回写 24h 逐小时曲线
  const hourImpacts = new Map<number, { sumMm: number; max5m: number }>();
  if (isHighConfidenceBand) {
    activePts.forEach((item, idx) => {
      const v = Math.max(0, item.p.precip);
      if (v < ECHO_FLOOR) return;
      const offsetMin = !Number.isNaN(item.fxMs) ? Math.max(0, (item.fxMs - nowMs) / 60000) : idx * 5;
      const hOffset = Math.min(2, Math.floor(offsetMin / 60));
      const cur = hourImpacts.get(hOffset) ?? { sumMm: 0, max5m: 0 };
      cur.sumMm += v;
      if (v > cur.max5m) cur.max5m = v;
      hourImpacts.set(hOffset, cur);
    });
    if (isSurfaceRainingNow && !hourImpacts.has(0)) {
      hourImpacts.set(0, { sumMm: Math.max(0.2, currentPrecip), max5m: Math.max(0.12, currentPrecip / 12) });
    }
  }

  return {
    isSteadyLocalRain,
    isNearby1kmRaining,
    isSurfaceRainingNow,
    isHighConfidenceBand,
    hasWeakEchoOnly,
    activePts,
    onsetIdx,
    stopIdx,
    onsetPeak,
    maxMm,
    totalMm,
    remainMin,
    stopRemainMin,
    fxClock,
    stopClock,
    rainWord,
    hourImpacts,
  };
}

/**
 * 临期下雨播报引擎（4 级置信度分层 · 写明来源/时间弹性/动态变化）：
 * - L1 已落雨（1km 实况）：地面已测得降雨或雷达首两格持续有效回波
 * - L2 雷达短临（1km 雷达连续雨带）：>=15 分钟连续有效雨带靠近，措辞采用「X分钟前后有中雨靠近」并交代云团动态变化
 * - L3 24h 高确定首雨（多源融合）：24h 逐时 prob >= 80% 或 precip >= 0.8mm/h
 * - L4 零星弱回波：不上顶部横幅，仅在雷达卡片内静默说明
 */
export function detectImpendingRain(
  hourly48: HourlyPoint[],
  minutelyRain: MinutelyRainData | null,
  currentHumidity = 75,
  currentPrecip = 0,
  nowMs: number = Date.now()
): ImpendingRainNotice | null {
  const list24 = hourly48.slice(0, 24);
  if (!list24.length) return null;

  const isDrySurface = currentHumidity < 70 && currentPrecip <= 0.05;
  const band = evaluateMinutelyRainBand(minutelyRain, currentPrecip, nowMs, currentHumidity);

  // L1 (A 档稳态实雨 / B 档周边 1km 局地有雨) & L2 (C 档雷达雨带移入)
  if (band.isHighConfidenceBand && band.onsetIdx >= 0) {
    const mappedHourIdx = band.isSurfaceRainingNow
      ? 0
      : Math.min(list24.length - 1, Math.max(1, Math.ceil(Math.max(1, band.remainMin) / 60)));

    if (band.isSteadyLocalRain) {
      return {
        urgency: 'now',
        hourIndex: 0,
        hoursAway: 0,
        minutesAway: 0,
        startTimeLabel: '当前',
        clockLabel: '现在',
        rainText: band.rainWord,
        badgeLabel: '1km 实况',
        headline: `当前正在下${band.rainWord}`,
        detail: `${band.stopClock ? `预计 ${band.stopClock} 前后渐停 · ` : ''}随云团移速微调`,
        prob: Math.max(90, list24[0]?.prob ?? 90),
        precip: Math.max(currentPrecip, +(band.onsetPeak * 12).toFixed(1)),
      };
    }

    if (band.isNearby1kmRaining || band.remainMin <= 1) {
      return {
        urgency: 'now',
        hourIndex: 0,
        hoursAway: 0,
        minutesAway: 0,
        startTimeLabel: '周边 1km',
        clockLabel: '附近',
        rainText: band.rainWord,
        badgeLabel: '周边 1km',
        headline: `附近 1km 正在下${band.rainWord}`,
        detail: `局地阵雨分布不均，随时可能波及`,
        prob: Math.max(82, list24[0]?.prob ?? 82),
        precip: Math.max(currentPrecip, +(band.onsetPeak * 12).toFixed(1)),
      };
    }

    const timeLabel =
      band.remainMin >= 60
        ? `约 ${Math.floor(band.remainMin / 60)} 小时${band.remainMin % 60 >= 5 ? ` ${band.remainMin % 60} 分` : ''}`
        : `${band.remainMin}分钟`;

    return {
      urgency: 'radar',
      hourIndex: mappedHourIdx,
      hoursAway: Math.max(1, Math.round(band.remainMin / 60)),
      minutesAway: band.remainMin,
      startTimeLabel: band.fxClock ? `${timeLabel}前后(${band.fxClock})` : `${timeLabel}前后`,
      clockLabel: band.fxClock || `+${band.remainMin}分`,
      rainText: band.rainWord,
      badgeLabel: '雷达短临',
      headline: band.remainMin <= 4 ? `附近即刻或有${band.rainWord}靠近` : `${timeLabel}前后附近有${band.rainWord}`,
      detail: `雷达动态追踪，云团随时有变`,
      prob: Math.max(82, list24[mappedHourIdx]?.prob ?? 82),
      precip: Math.max(list24[mappedHourIdx]?.precip ?? 0, +(band.onsetPeak * 12).toFixed(1)),
    };
  }

  // L3: 24 小时多源融合高确定性首雨（prob >= 80% 或 precip >= 0.8mm/h）
  const isHighConfHourlyRain = (h: HourlyPoint, idx: number): boolean => {
    if (!isHourlyRainPoint(h)) return false;
    if (idx === 0) {
      return currentPrecip >= 0.1 || (!isDrySurface && (h.prob >= 80 || h.precip >= 0.8));
    }
    return h.prob >= 80 || h.precip >= 0.8;
  };
  const firstIdx = list24.findIndex((h, idx) => isHighConfHourlyRain(h, idx));
  if (firstIdx < 0) return null;

  const target = list24[firstIdx];
  const nowIso = list24[0].time;
  const rainWord = normalizeRainWord(target.code, target.precip);
  const precipNote = target.precip >= 0.2 ? ` · 约 ${target.precip.toFixed(1)}mm/h` : '';

  if (firstIdx === 0) {
    return {
      urgency: 'now',
      hourIndex: 0,
      hoursAway: 0,
      startTimeLabel: '当前',
      clockLabel: '现在',
      rainText: rainWord,
      badgeLabel: '正在降雨',
      headline: `当前正在下${rainWord}`,
      detail: `多源概率 ${target.prob}%${precipNote} · 随云团动态微调`,
      prob: target.prob,
      precip: target.precip,
    };
  }

  const { spoken, clock } = formatNaturalRainTime(nowIso, target.time);
  const isWithin12h = firstIdx <= 12;

  return {
    urgency: isWithin12h ? 'soon12h' : 'within24h',
    hourIndex: firstIdx,
    hoursAway: firstIdx,
    startTimeLabel: spoken,
    clockLabel: clock,
    rainText: rainWord,
    badgeLabel: isWithin12h ? '临期降雨' : '24h首雨',
    headline: `预计${spoken}前后有${rainWord}`,
    detail: `概率 ${target.prob}%${precipNote} · 临近以雷达为准`,
    prob: target.prob,
    precip: target.precip,
  };
}
