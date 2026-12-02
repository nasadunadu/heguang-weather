import type { CoastalTideData, DailyForecast, TideDayForecast, TideExtremum, TideHourlyPoint } from '../types/weather';
import { clamp } from '../utils/format';
import { coordBucket, getCache, setCache } from './cache';

const TTL_MARINE_OK = 30 * 60 * 1000;       // 沿海潮汐缓存 30 分钟
const TTL_MARINE_INLAND = 6 * 60 * 60 * 1000; // 内陆无海判定缓存 6 小时，免重复请求

interface MarineCacheBox {
  coastal: boolean;
  data: CoastalTideData | null;
}

function parseHHMM(hhmm: string): number {
  const [h, m] = (hhmm || '06:30').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatMinutes(totalMin: number): string {
  const norm = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * 沿海潮汐与赶海引擎（基于 Open-Meteo Marine 全球天文潮 + 海洋动力实测融合接口，免 Key 零费用）：
 * - 内陆坐标自动返回 null（绝不向内陆城市展示赶海卡片）
 * - 对沿海坐标按 3 点抛物线插值精确定位满潮/干潮时刻（精度 ~5 分钟），自动计算最佳赶海低潮窗口与风浪安全提示
 */
export async function fetchCoastalTide(
  lat: number,
  lon: number,
  daily16: DailyForecast[],
  forceRefresh = false
): Promise<CoastalTideData | null> {
  const bucket = coordBucket(lat, lon);
  const cacheKey = `om_marine_v1_${bucket}`;

  if (!forceRefresh) {
    const cached = getCache<MarineCacheBox>(cacheKey);
    if (cached) {
      return cached.coastal ? cached.data : null;
    }
  }

  try {
    const url =
      `https://marine-api.open-meteo.com/v1/marine?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&hourly=sea_level_height_msl,wave_height,sea_surface_temperature&forecast_days=3&timezone=auto`;
    const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      hourly?: {
        time?: string[];
        sea_level_height_msl?: (number | null)[];
        wave_height?: (number | null)[];
        sea_surface_temperature?: (number | null)[];
      };
    };

    const times = json.hourly?.time;
    const rawLevels = json.hourly?.sea_level_height_msl;
    const rawWaves = json.hourly?.wave_height || [];
    const rawTemps = json.hourly?.sea_surface_temperature || [];

    if (!Array.isArray(times) || !Array.isArray(rawLevels)) {
      setCache<MarineCacheBox>(cacheKey, { coastal: false, data: null }, TTL_MARINE_INLAND);
      return null;
    }

    const validLevels = rawLevels.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (validLevels.length < 20) {
      // 非沿海区域（无有效海平面数据）
      setCache<MarineCacheBox>(cacheKey, { coastal: false, data: null }, TTL_MARINE_INLAND);
      return null;
    }

    // 换算至贴近中国沿海潮汐表习惯的正值潮高基准面（3日最低潮约 0.35m）
    const minMsl = Math.min(...validLevels);
    const datumShift = -minMsl + 0.35;

    const allPoints: {
      time: string;
      date: string;
      hour: number;
      heightM: number;
      waveM: number | null;
      seaTempC: number | null;
    }[] = [];

    for (let i = 0; i < times.length; i++) {
      const lv = rawLevels[i];
      if (typeof lv !== 'number' || !Number.isFinite(lv)) continue;
      const t = times[i];
      const wv = rawWaves[i];
      const st = rawTemps[i];
      allPoints.push({
        time: t,
        date: t.slice(0, 10),
        hour: Number(t.slice(11, 13)) || 0,
        heightM: +(lv + datumShift).toFixed(2),
        waveM: typeof wv === 'number' && Number.isFinite(wv) ? +wv.toFixed(2) : null,
        seaTempC: typeof st === 'number' && Number.isFinite(st) ? +st.toFixed(1) : null,
      });
    }

    // 用三点抛物线插值提取全部高潮/低潮极值
    const allExtrema: (TideExtremum & { date: string; minutesInDay: number; absHour: number })[] = [];
    for (let i = 1; i < allPoints.length - 1; i++) {
      const prev = allPoints[i - 1].heightM;
      const curr = allPoints[i].heightM;
      const next = allPoints[i + 1].heightM;
      const isHigh = curr >= prev && curr > next;
      const isLow = curr <= prev && curr < next;
      if (!isHigh && !isLow) continue;

      const denom = prev - 2 * curr + next;
      let offsetHours = 0;
      let vertexHeight = curr;
      if (Math.abs(denom) > 1e-5) {
        offsetHours = clamp((0.5 * (prev - next)) / denom, -0.48, 0.48);
        vertexHeight = curr - 0.25 * (prev - next) * offsetHours;
      }

      const baseMinutes = allPoints[i].hour * 60;
      const exactMin = baseMinutes + offsetHours * 60;
      let date = allPoints[i].date;
      let minutesInDay = exactMin;
      if (minutesInDay < 0) {
        date = allPoints[i - 1].date;
        minutesInDay += 1440;
      } else if (minutesInDay >= 1440) {
        date = allPoints[i + 1].date;
        minutesInDay -= 1440;
      }

      allExtrema.push({
        date,
        type: isHigh ? 'high' : 'low',
        hhmm: formatMinutes(minutesInDay),
        minutesInDay: Math.round(minutesInDay),
        heightM: +Math.max(0.05, vertexHeight).toFixed(2),
        absHour: i + offsetHours,
      });
    }

    // 按日期组装 3 天潮汐预报与赶海窗口
    const uniqueDates = Array.from(new Set(allPoints.map((p) => p.date))).slice(0, 3);
    const days: TideDayForecast[] = uniqueDates.map((date, dIdx) => {
      const dayPts: TideHourlyPoint[] = allPoints
        .filter((p) => p.date === date)
        .map((p) => ({
          hour: p.hour,
          hhmm: `${String(p.hour).padStart(2, '0')}:00`,
          heightM: p.heightM,
          waveM: p.waveM,
          seaTempC: p.seaTempC,
        }));

      const dayExtrema = allExtrema
        .filter((e) => e.date === date)
        .sort((a, b) => a.minutesInDay - b.minutesInDay)
        .map(({ type, hhmm, minutesInDay, heightM }) => ({ type, hhmm, minutesInDay, heightM }));

      const heights = dayPts.map((p) => p.heightM);
      const minH = heights.length ? Math.min(...heights) : 0.4;
      const maxH = heights.length ? Math.max(...heights) : 2.2;
      const rangeM = +(maxH - minH).toFixed(2);

      const dayWaves = dayPts.map((p) => p.waveM).filter((v): v is number => v !== null);
      const dayTemps = dayPts.map((p) => p.seaTempC).filter((v): v is number => v !== null);
      const avgWaveM = dayWaves.length
        ? +(dayWaves.reduce((a, b) => a + b, 0) / dayWaves.length).toFixed(2)
        : null;
      const maxWaveM = dayWaves.length ? +Math.max(...dayWaves).toFixed(2) : null;
      const seaTempC = dayTemps.length
        ? +(dayTemps.reduce((a, b) => a + b, 0) / dayTemps.length).toFixed(1)
        : null;

      // 选择当日最佳赶海低潮窗口（优先白天 05:30–19:30 干潮，其次最低干潮）
      const matchingDay = daily16.find((d) => d.date === date) || daily16[dIdx];
      const riseMin = matchingDay ? parseHHMM(matchingDay.sunrise) : 390;
      const setMin = matchingDay ? parseHHMM(matchingDay.sunset) : 1080;

      const lows = dayExtrema.filter((e) => e.type === 'low');
      const daytimeLows = lows.filter((l) => l.minutesInDay >= riseMin - 30 && l.minutesInDay <= setMin + 30);
      const pickedLow =
        (daytimeLows.length
          ? daytimeLows.slice().sort((a, b) => a.heightM - b.heightM)[0]
          : lows.slice().sort((a, b) => a.heightM - b.heightM)[0]) || null;

      let foragingWindow: TideDayForecast['foragingWindow'] = null;
      if (pickedLow) {
        const startMin = clamp(pickedLow.minutesInDay - 120, 0, 1435);
        const endMin = clamp(pickedLow.minutesInDay + 30, startMin + 30, 1439);
        const isDaytime = pickedLow.minutesInDay >= riseMin - 30 && pickedLow.minutesInDay <= setMin + 30;
        const highWaves = (maxWaveM ?? 0) >= 1.5;
        const stormy = Boolean(matchingDay && matchingDay.code >= 95);

        let grade: 'great' | 'good' | 'caution' | 'night' = 'good';
        let gradeLabel = '适宜赶海';
        let tip = `干潮前 2 小时下滩最佳，${pickedLow.hhmm} 最低潮后开始涨潮，请提前撤离`;

        if (stormy || highWaves) {
          grade = 'caution';
          gradeLabel = stormy ? '雷雨禁下海' : '风浪偏大慎行';
          tip = stormy
            ? '时段内可能有雷电强风，严禁下海赶海'
            : `浪高可达 ${maxWaveM?.toFixed(1)}m，礁石湿滑谨防拍岸浪`;
        } else if (!isDaytime) {
          grade = 'night';
          gradeLabel = '夜间低潮';
          tip = '低潮落在夜间，若夜赶海务必结伴并备强光头灯、留意涨潮退路';
        } else if (rangeM >= 2.0 && pickedLow.heightM <= 0.75) {
          grade = 'great';
          gradeLabel = '大潮极佳';
          tip = `今日潮差 ${rangeM.toFixed(1)}m 滩涂露出面积大，建议 ${formatMinutes(startMin)} 进场，涨潮前撤离`;
        }

        foragingWindow = {
          startMin,
          endMin,
          label: `${formatMinutes(startMin)}–${formatMinutes(endMin)}`,
          lowTideTime: pickedLow.hhmm,
          lowTideHeightM: pickedLow.heightM,
          grade,
          gradeLabel,
          tip,
        };
      }

      return {
        date,
        dayLabel: dIdx === 0 ? '今天' : dIdx === 1 ? '明天' : '后天',
        points: dayPts,
        extrema: dayExtrema,
        minHeightM: minH,
        maxHeightM: maxH,
        rangeM,
        avgWaveM,
        maxWaveM,
        seaTempC,
        foragingWindow,
      };
    });

    // 计算当前实时潮态（涨潮中 / 退潮中 + 距下一满/干潮倒计时）
    const now = new Date();
    const nowDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const todayTide = days.find((d) => d.date === nowDateStr) || days[0];

    let currentHeightM = todayTide?.points[Math.min(now.getHours(), (todayTide?.points.length || 1) - 1)]?.heightM ?? 1.0;
    let trend: 'rising' | 'falling' = 'rising';
    let nextTurnLabel = '';

    if (todayTide && todayTide.points.length >= 2) {
      const h0 = clamp(now.getHours(), 0, todayTide.points.length - 1);
      const h1 = clamp(h0 + 1, 0, todayTide.points.length - 1);
      const frac = now.getMinutes() / 60;
      const p0 = todayTide.points[h0].heightM;
      const p1 = todayTide.points[h1].heightM;
      currentHeightM = +(p0 + (p1 - p0) * frac).toFixed(2);
      trend = p1 >= p0 ? 'rising' : 'falling';

      const nextExt = todayTide.extrema.find((e) => e.minutesInDay > nowMin);
      if (nextExt) {
        const diff = nextExt.minutesInDay - nowMin;
        const hrs = Math.floor(diff / 60);
        const mins = diff % 60;
        const turnName = nextExt.type === 'low' ? '最低潮' : '最高潮';
        nextTurnLabel = `距${turnName} ${hrs > 0 ? `${hrs}时` : ''}${mins}分`;
      }
    }

    const result: CoastalTideData = {
      currentHeightM,
      trend,
      nextTurnLabel,
      currentWaveM: todayTide?.points[now.getHours()]?.waveM ?? todayTide?.avgWaveM ?? null,
      currentSeaTempC: todayTide?.points[now.getHours()]?.seaTempC ?? todayTide?.seaTempC ?? null,
      days,
    };

    setCache<MarineCacheBox>(cacheKey, { coastal: true, data: result }, TTL_MARINE_OK);
    return result;
  } catch {
    return null;
  }
}
