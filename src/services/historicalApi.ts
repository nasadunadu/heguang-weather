import { getPrecipPhase, upgradePrecipCodeInPhase } from '../constants/weather';

export interface HistoricalDayPoint {
  /** 对应今年的日历日期（如 2027-01-10） */
  targetDate: string;
  /** 去年同期的真实历史日期（如 2026-01-10） */
  sourceDate: string;
  code: number;
  tmax: number;
  tmin: number;
  tmean: number;
  precip: number;
}

function shiftYear(ymd: string, deltaYear: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const ny = y + deltaYear;
  // 兼容闰年 2月29日
  const safeD = m === 2 && d === 29 ? 28 : d;
  return `${ny}-${String(m).padStart(2, '0')}-${String(safeD).padStart(2, '0')}`;
}

/**
 * 拉取 40 天预报之后的「去年历史同期」真实天气（Open-Meteo ERA5 全球历史再分析库，免 Key，7 天长缓存）
 * 用于填满 40 天日历第 2 页剩余日期，为用户提供去年同期冷暖与降雨参考。
 */
export async function fetchLastYearPeriod(
  lat: number,
  lon: number,
  targetDates: string[]
): Promise<Record<string, HistoricalDayPoint>> {
  if (!targetDates.length) return {};

  const startTarget = targetDates[0];
  const endTarget = targetDates[targetDates.length - 1];
  const startHist = shiftYear(startTarget, -1);
  const endHist = shiftYear(endTarget, -1);

  const cacheKey = `hgtc_hist_v1_${lat.toFixed(2)}_${lon.toFixed(2)}_${startHist}_${endHist}`;
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as { ts: number; data: Record<string, HistoricalDayPoint> };
      if (Date.now() - parsed.ts < 7 * 24 * 3600 * 1000) {
        return parsed.data;
      }
    }
  } catch {
    // ignore
  }

  try {
    const url =
      `https://archive-api.open-meteo.com/v1/archive?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&start_date=${startHist}&end_date=${endHist}` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum&timezone=auto`;
    const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!res.ok) return {};
    const json = await res.json();
    const d = json?.daily;
    if (!d || !Array.isArray(d.time)) return {};

    const out: Record<string, HistoricalDayPoint> = {};
    for (let i = 0; i < targetDates.length; i++) {
      const tDate = targetDates[i];
      const sDate = d.time[i];
      if (!sDate) continue;
      const tmax = Number(d.temperature_2m_max?.[i] ?? 10);
      const tmin = Number(d.temperature_2m_min?.[i] ?? 2);
      const tmean = Number(d.temperature_2m_mean?.[i] ?? (tmax + tmin) / 2);
      const precip = Number(d.precipitation_sum?.[i] ?? 0);
      const fallbackHistCode = (() => {
        if (precip < 1) return 2;
        const p = getPrecipPhase(2, undefined, tmean);
        return upgradePrecipCodeInPhase(p === 'none' ? 'rain' : p, precip >= 5 ? 'moderate' : 'light').code;
      })();
      const code = Number(d.weather_code?.[i] ?? fallbackHistCode);
      out[tDate] = {
        targetDate: tDate,
        sourceDate: sDate,
        code,
        tmax: +tmax.toFixed(1),
        tmin: +tmin.toFixed(1),
        tmean: +tmean.toFixed(1),
        precip: +precip.toFixed(1),
      };
    }

    try {
      localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), data: out }));
    } catch {
      // ignore
    }
    return out;
  } catch {
    return {};
  }
}
