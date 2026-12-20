export function windDirToZh(deg: number): string {
  if (!Number.isFinite(deg)) return '微风';
  const dirs = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
  return dirs[Math.round(((deg % 360 + 360) % 360) / 45) % 8];
}

/** 风速 (km/h) → 蒲福风级 */
export function windSpeedToLevel(kmh: number): number {
  if (kmh < 1) return 0;
  if (kmh < 6) return 1;
  if (kmh < 12) return 2;
  if (kmh < 20) return 3;
  if (kmh < 29) return 4;
  if (kmh < 39) return 5;
  if (kmh < 50) return 6;
  if (kmh < 62) return 7;
  if (kmh < 75) return 8;
  if (kmh < 89) return 9;
  if (kmh < 103) return 10;
  if (kmh < 118) return 11;
  return 12;
}

export function uvLevelZh(uv: number): string {
  if (uv < 3) return '弱';
  if (uv < 6) return '中等';
  if (uv < 8) return '较强';
  if (uv < 11) return '强';
  return '极强';
}

export function formatDateParts(isoDate: string): {
  month: number;
  day: number;
  md: string;
  mdDot: string;
  zhDate: string;
  weekday: string;
  weekdayIndex: number; // 0=周一 .. 6=周日
} {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const weeks = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const mm = String(m).padStart(2, '0');
  const dd = String(d).padStart(2, '0');
  const jsDay = dt.getDay();
  return {
    month: m,
    day: d,
    md: `${mm}/${dd}`,
    mdDot: `${mm}.${dd}`,
    zhDate: `${mm}月${dd}日`,
    weekday: weeks[jsDay],
    weekdayIndex: jsDay === 0 ? 6 : jsDay - 1,
  };
}

/** 获取指定时区（默认北京时间）的当前自然日 YYYY-MM-DD */
export function getTodayYmdInTz(timeZone = 'Asia/Shanghai', now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value || '';
    const m = parts.find((p) => p.type === 'month')?.value || '';
    const d = parts.find((p) => p.type === 'day')?.value || '';
    if (y.length === 4 && m.length === 2 && d.length === 2) {
      return `${y}-${m}-${d}`;
    }
  } catch {
    // fallback to device local date
  }
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 计算 YYYY-MM-DD 偏移 deltaDays 后的日期（纯 UTC 算术，零时区漂移） */
export function shiftYmd(ymd: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

/** 严格按目标时区真实自然日返回「昨天 / 今天 / 明天 / 周X」，绝不把历史日期错标为今天 */
export function getRelativeDayLabel(isoDate: string, timeZone = 'Asia/Shanghai', now = new Date()): string {
  const today = getTodayYmdInTz(timeZone, now);
  if (isoDate === today) return '今天';
  if (isoDate === shiftYmd(today, 1)) return '明天';
  if (isoDate === shiftYmd(today, -1)) return '昨天';
  return formatDateParts(isoDate).weekday;
}

/** 国标 HJ 633-2012 分段线性插值计算 IAQI */
function calcIaqi(c: number, bps: [number, number, number, number][]): number {
  if (!Number.isFinite(c) || c <= 0) return 0;
  for (const [cLow, cHigh, iLow, iHigh] of bps) {
    if (c <= cHigh) {
      return Math.round(((iHigh - iLow) / (cHigh - cLow)) * (c - cLow) + iLow);
    }
  }
  return 500;
}

const PM25_BPS: [number, number, number, number][] = [
  [0, 35, 0, 50],
  [35, 75, 50, 100],
  [75, 115, 100, 150],
  [115, 150, 150, 200],
  [150, 250, 200, 300],
  [250, 350, 300, 400],
  [350, 500, 400, 500],
];

const PM10_BPS: [number, number, number, number][] = [
  [0, 50, 0, 50],
  [50, 150, 50, 100],
  [150, 250, 100, 150],
  [250, 350, 150, 200],
  [350, 420, 200, 300],
  [420, 500, 300, 400],
  [500, 600, 400, 500],
];

const O3_BPS: [number, number, number, number][] = [
  [0, 160, 0, 50],
  [160, 200, 50, 100],
  [200, 300, 100, 150],
  [300, 400, 150, 200],
  [400, 800, 200, 300],
];

const NO2_BPS: [number, number, number, number][] = [
  [0, 100, 0, 50],
  [100, 200, 50, 100],
  [200, 700, 100, 150],
  [700, 1200, 150, 200],
  [1200, 2340, 200, 300],
];

export function computeCnAqi(pm25: number, pm10: number, o3: number, no2: number): {
  cnAqi: number;
  level: '优' | '良' | '轻度' | '中度' | '重度' | '严重';
  colorKey: 'jade' | 'ochre' | 'amber' | 'rose' | 'purple' | 'maroon';
  desc: string;
} {
  const cnAqi = Math.max(
    1,
    calcIaqi(pm25, PM25_BPS),
    calcIaqi(pm10, PM10_BPS),
    calcIaqi(o3, O3_BPS),
    calcIaqi(no2, NO2_BPS)
  );
  if (cnAqi <= 50) return { cnAqi, level: '优', colorKey: 'jade', desc: '空气清润，适宜开窗与户外漫步' };
  if (cnAqi <= 100) return { cnAqi, level: '良', colorKey: 'ochre', desc: '空气质量良好，正常户外活动' };
  if (cnAqi <= 150) return { cnAqi, level: '轻度', colorKey: 'amber', desc: '轻度污染，敏感人群减少长时间外出' };
  if (cnAqi <= 200) return { cnAqi, level: '中度', colorKey: 'rose', desc: '中度污染，建议佩戴防护口罩' };
  if (cnAqi <= 300) return { cnAqi, level: '重度', colorKey: 'purple', desc: '重度污染，尽量减少室外停留' };
  return { cnAqi, level: '严重', colorKey: 'maroon', desc: '严重污染，建议留在室内并开启净化' };
}

export function aqiTagFromValue(aqi: number): {
  label: string;
  colorKey: 'jade' | 'ochre' | 'amber' | 'rose' | 'purple' | 'maroon';
} {
  if (aqi <= 50) return { label: '优', colorKey: 'jade' };
  if (aqi <= 100) return { label: '良', colorKey: 'ochre' };
  if (aqi <= 150) return { label: '轻度', colorKey: 'amber' };
  if (aqi <= 200) return { label: '中度', colorKey: 'rose' };
  if (aqi <= 300) return { label: '重度', colorKey: 'purple' };
  return { label: '严重', colorKey: 'maroon' };
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return quantile(s, 0.5);
}
