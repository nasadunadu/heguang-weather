import type { AirQuality, DailyForecast, HourlyPoint } from '../types/weather';
import { clamp } from '../utils/format';

export type SunEventKind = 'sunrise' | 'sunset';
export type SunGlowTier = 'firecloud' | 'glow' | 'clear' | 'cloudy' | 'poor';

export interface SunGlowEvent {
  id: string;
  date: string;
  dayIndex: number;        // 0 | 1 | 2
  dayLabel: string;        // '今日' | '明日' | '后日'
  kind: SunEventKind;
  title: string;           // '今日晚霞' | '明日朝霞'
  clock: string;           // '16:59'
  windowLabel: string;     // 最佳霞光窗口 '16:40–17:22'
  goldenHour: string;      // 黄金时刻 '16:21–16:59' / '06:39–07:17'
  blueHour: string;        // 蓝调时刻 '17:09–17:27' / '06:11–06:29'
  score: number;           // 综合霞光质量 8..96
  vividness: number;       // 色彩鲜艳度 10..98
  tier: SunGlowTier;
  tierLabel: string;       // '火烧云极佳' | '晚霞较佳' | '晴空金光' | '微晚霞可赏' | '云层偏厚' | '难见霞光'
  reason: string;
  cloudLow: number;        // 0..100
  cloudMid: number;        // 0..100
  cloudHigh: number;       // 0..100
  visibilityKm: number;
  humidity: number;
  pm25: number;
  isPostRainMagic: boolean;
  hoursAway: number;
}

export interface SunGlowDaySummary {
  date: string;
  dayIndex: number;
  dayLabel: string;
  sunrise: SunGlowEvent;
  sunset: SunGlowEvent;
}

export interface SunGlowForecast {
  featured: SunGlowEvent[];        // 最近即将到来的 2 场
  defaultFocus: SunGlowEvent | null; // 观景页默认聚焦场次（当前最临近的一场）
  heroAlert: SunGlowEvent | null;  // 未来 14h 内高分（>=70）火烧云/晚霞/朝霞首屏提醒
  days3: SunGlowDaySummary[];      // 未来 3 天完整朝霞/晚霞明细
}

function parseHHMM(hhmm: string): number {
  const [h, m] = (hhmm || '06:30').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatMinToHHMM(totalMin: number): string {
  const norm = ((totalMin % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function findHourlyForEvent(
  hourly48: HourlyPoint[],
  date: string,
  targetMin: number
): { sample: HourlyPoint | null; prevPrecip: number } {
  const targetHour = Math.round(targetMin / 60);
  const targetKey = `${date}T${String(clamp(targetHour, 0, 23)).padStart(2, '0')}`;

  let idx = hourly48.findIndex((h) => h.time.slice(0, 13) === targetKey);
  if (idx < 0) {
    let bestDiff = 999;
    hourly48.forEach((h, i) => {
      if (!h.time.startsWith(date)) return;
      const hr = Number(h.time.slice(11, 13));
      const diff = Math.abs(hr - targetHour);
      if (diff < bestDiff) {
        bestDiff = diff;
        idx = i;
      }
    });
  }
  if (idx < 0) return { sample: null, prevPrecip: 0 };

  let prevPrecip = 0;
  for (let k = Math.max(0, idx - 4); k < idx; k++) {
    prevPrecip += hourly48[k]?.precip ?? 0;
  }
  return { sample: hourly48[idx], prevPrecip };
}

function evaluateSunGlow(
  day: DailyForecast,
  dayIdx: number,
  kind: SunEventKind,
  hourly48: HourlyPoint[],
  aqi: AirQuality,
  nowDate: Date
): SunGlowEvent {
  const clock = kind === 'sunrise' ? day.sunrise : day.sunset;
  const targetMin = parseHHMM(clock);
  const dayLabel = dayIdx === 0 ? '今日' : dayIdx === 1 ? '明日' : '后日';
  const noun = kind === 'sunrise' ? '朝霞' : '晚霞';
  const title = `${dayLabel}${noun}`;

  // 摄影光影三时段（对齐莉景天气：蓝调时刻 / 黄金时刻 / 最佳霞光窗口）
  const windowLabel =
    kind === 'sunrise'
      ? `${formatMinToHHMM(targetMin - 24)}–${formatMinToHHMM(targetMin + 12)}`
      : `${formatMinToHHMM(targetMin - 14)}–${formatMinToHHMM(targetMin + 24)}`;

  const goldenHour =
    kind === 'sunrise'
      ? `${formatMinToHHMM(targetMin)}–${formatMinToHHMM(targetMin + 38)}`
      : `${formatMinToHHMM(targetMin - 38)}–${formatMinToHHMM(targetMin)}`;

  const blueHour =
    kind === 'sunrise'
      ? `${formatMinToHHMM(targetMin - 28)}–${formatMinToHHMM(targetMin - 10)}`
      : `${formatMinToHHMM(targetMin + 10)}–${formatMinToHHMM(targetMin + 28)}`;

  const [y, mo, d] = day.date.split('-').map(Number);
  const eventTs = new Date(y, (mo || 1) - 1, d || 1, Math.floor(targetMin / 60), targetMin % 60).getTime();
  const hoursAway = +((eventTs - nowDate.getTime()) / 3600000).toFixed(2);

  const { sample, prevPrecip } = findHourlyForEvent(hourly48, day.date, targetMin);

  let cloudLow: number;
  let cloudMid: number;
  let cloudHigh: number;
  let visibilityKm: number;
  let humidity: number;
  let precip: number;
  let prob: number;
  let code: number;

  if (sample) {
    const fallbackCloud =
      sample.cloudCover ??
      (sample.code === 0 ? 5 : sample.code === 1 ? 25 : sample.code === 2 ? 52 : sample.code === 3 ? 88 : 92);
    cloudLow = sample.cloudLow ?? Math.round(fallbackCloud * (sample.code >= 51 ? 0.85 : 0.38));
    cloudMid = sample.cloudMid ?? Math.round(fallbackCloud * 0.42);
    cloudHigh = sample.cloudHigh ?? Math.round(fallbackCloud * 0.48);
    visibilityKm = sample.visibilityKm ?? (sample.code === 45 || sample.code === 48 ? 2.5 : 16);
    humidity = sample.humidity;
    precip = sample.precip;
    prob = sample.prob;
    code = sample.code;
  } else {
    code = day.code;
    precip = day.precip >= 2 ? 0.6 : 0;
    prob = day.prob;
    humidity = day.prob >= 60 ? 80 : 58;
    visibilityKm = day.code === 45 || day.code === 48 ? 3 : 16;
    if (day.code === 0) {
      cloudLow = 5; cloudMid = 8; cloudHigh = 12;
    } else if (day.code === 1 || day.code === 2) {
      cloudLow = 18; cloudMid = 36; cloudHigh = 46;
    } else if (day.code === 3) {
      cloudLow = 68; cloudMid = 55; cloudHigh = 40;
    } else {
      cloudLow = 85; cloudMid = 70; cloudHigh = 55;
    }
  }

  // 1. 高/中云霞光画布分（0..52）
  const canvas = Math.min(100, Math.round(cloudHigh * 0.72 + cloudMid * 0.85));
  let canvasScore = 26;
  if (canvas < 10) {
    canvasScore = 28;
  } else if (canvas < 25) {
    canvasScore = 28 + Math.round(((canvas - 10) / 15) * 14);
  } else if (canvas <= 72) {
    const dist = Math.abs(canvas - 50) / 25;
    canvasScore = Math.round(52 - dist * 8);
  } else {
    canvasScore = Math.max(24, Math.round(44 - ((canvas - 72) / 28) * 20));
  }

  // 2. 低云地平线遮挡修正
  let lowCloudDelta = 0;
  if (cloudLow <= 15) lowCloudDelta = 14;
  else if (cloudLow <= 32) lowCloudDelta = 7;
  else if (cloudLow <= 52) lowCloudDelta = -8;
  else if (cloudLow <= 74) lowCloudDelta = -22;
  else lowCloudDelta = -38;

  // 3. 大气通透度 + 湿度 + PM2.5
  let clarityScore = 0;
  if (visibilityKm >= 18) clarityScore += 14;
  else if (visibilityKm >= 10) clarityScore += 10;
  else if (visibilityKm >= 5) clarityScore += 4;
  else clarityScore -= 10;

  if (humidity >= 38 && humidity <= 74) clarityScore += 8;
  else if (humidity > 88) clarityScore -= 6;
  else clarityScore += 3;

  if (aqi.pm25 <= 35) clarityScore += 6;
  else if (aqi.pm25 <= 75) clarityScore += 2;
  else if (aqi.pm25 > 115) clarityScore -= 10;

  // 4. 降水与「雨后放晴火烧云」物理红利
  let rainDelta = 0;
  const isRainingAtEvent = precip >= 0.35 || (code >= 55 && code <= 99) || (prob >= 75 && precip >= 0.15);
  const isPostRainMagic = !isRainingAtEvent && prevPrecip >= 0.3 && cloudLow <= 52 && canvas >= 22;

  if (isRainingAtEvent) {
    rainDelta = -36;
  } else if (isPostRainMagic) {
    rainDelta = 11;
  } else if (prob >= 55) {
    rainDelta = -10;
  }

  let score = clamp(Math.round(canvasScore + lowCloudDelta + clarityScore + rainDelta), 8, 96);
  if (isRainingAtEvent) {
    score = Math.min(score, 26);
  }

  // 色彩鲜艳度（瑞利散射纯净度 + 高云反射饱和度 + 适度气溶胶增红效应）
  const aerosolGlow = aqi.pm25 >= 18 && aqi.pm25 <= 65 ? 8 : aqi.pm25 < 18 ? 4 : -10;
  const highCloudRichness = cloudHigh >= 20 && cloudHigh <= 80 ? 14 : cloudMid >= 20 && cloudMid <= 70 ? 10 : 0;
  const vividness = clamp(
    Math.round(score * 0.84 + highCloudRichness + aerosolGlow - (cloudLow > 60 ? 14 : 0) + (isPostRainMagic ? 8 : 0)),
    10,
    98
  );

  let tier: SunGlowTier;
  let tierLabel: string;
  if (score >= 82 && canvas >= 24) {
    tier = 'firecloud';
    tierLabel = '火烧云极佳';
  } else if (score >= 70) {
    tier = 'glow';
    tierLabel = `${noun}较佳`;
  } else if (score >= 52) {
    tier = 'clear';
    tierLabel = canvas < 18 ? '晴空金光' : `微${noun}可赏`;
  } else if (score >= 34) {
    tier = 'cloudy';
    tierLabel = '云层偏厚';
  } else {
    tier = 'poor';
    tierLabel = isRainingAtEvent ? '降水遮挡' : '难见霞光';
  }

  let reason = '';
  if (isRainingAtEvent) {
    reason = '时段内有降水，云幕较厚难见太阳';
  } else if (isPostRainMagic && score >= 70) {
    reason = `雨后放晴 · 高中云 ${canvas}% 极易出满天红霞`;
  } else if (tier === 'firecloud') {
    reason = `高中云 ${canvas}% 画布绝佳 · 低云少地平通透`;
  } else if (tier === 'glow') {
    reason = `云层配比理想 · 大气能见度 ${visibilityKm.toFixed(0)}km 透亮`;
  } else if (tier === 'clear') {
    if (canvas < 18) {
      reason = '万里少云，适合观金黄日轮与暖色天际';
    } else if (cloudHigh >= 75) {
      reason = '高空云幕较满，日落前后微透柔和暖光';
    } else if (cloudMid >= 20 && cloudHigh < 15) {
      reason = `中云 ${cloudMid}% 轻缀天际，有柔和暖霞`;
    } else {
      reason = `高中云 ${canvas}% 轻缀，有柔和暖霞`;
    }
  } else if (cloudLow > 60) {
    reason = `低云 ${cloudLow}% 偏厚，易遮挡地平低角光线`;
  } else if (visibilityKm < 5) {
    reason = '轻雾或能见度偏低，霞光饱和度偏淡';
  } else {
    reason = '云层结构一般，建议留意明后两天窗口';
  }

  return {
    id: `${day.date}-${kind}`,
    date: day.date,
    dayIndex: dayIdx,
    dayLabel,
    kind,
    title,
    clock,
    windowLabel,
    goldenHour,
    blueHour,
    score,
    vividness,
    tier,
    tierLabel,
    reason,
    cloudLow,
    cloudMid,
    cloudHigh,
    visibilityKm,
    humidity,
    pm25: aqi.pm25,
    isPostRainMagic,
    hoursAway,
  };
}

export function computeSunGlowForecast(
  daily16: DailyForecast[],
  hourly48: HourlyPoint[],
  aqi: AirQuality
): SunGlowForecast {
  const now = new Date();
  const days = daily16.slice(0, 3);
  if (!days.length) {
    return { featured: [], defaultFocus: null, heroAlert: null, days3: [] };
  }

  const allEvents: SunGlowEvent[] = [];
  const days3: SunGlowDaySummary[] = [];

  days.forEach((d, idx) => {
    const sunrise = evaluateSunGlow(d, idx, 'sunrise', hourly48, aqi, now);
    const sunset = evaluateSunGlow(d, idx, 'sunset', hourly48, aqi, now);
    allEvents.push(sunrise, sunset);
    days3.push({
      date: d.date,
      dayIndex: idx,
      dayLabel: idx === 0 ? '今天' : idx === 1 ? '明天' : '后天',
      sunrise,
      sunset,
    });
  });

  const upcoming = allEvents.filter((e) => e.hoursAway >= -0.45);
  const featured = upcoming.length >= 2 ? upcoming.slice(0, 2) : allEvents.slice(-2);
  const defaultFocus = upcoming[0] ?? allEvents[1] ?? allEvents[0] ?? null;
  const heroAlert = upcoming.find((e) => e.hoursAway <= 14 && e.score >= 70) ?? null;

  return { featured, defaultFocus, heroAlert, days3 };
}
