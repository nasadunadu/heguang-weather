import { MODEL_LIST } from '../constants/weather';
import type {
  CityLocation,
  Daily40Point,
  DailyForecast,
  HourlyPoint,
  ModelCalibrationStat,
  ModelDailySeries,
  ModelKey,
  WeatherBundle,
} from '../types/weather';
import { computeCnAqi } from '../utils/format';
import { analyzeDaily40 } from './fusionEngine';

function isoOffset(base: Date, days: number): string {
  const d = new Date(base.getTime() + days * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function buildFallbackBundle(location: CityLocation): WeatherBundle {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const yesterday: DailyForecast = {
    date: isoOffset(today, -1),
    tmax: 21.0,
    tmin: 10.0,
    appMax: 20.1,
    appMin: 8.8,
    code: 0,
    nightCode: 0,
    precip: 0,
    prob: 5,
    windMax: 11,
    windDir: 225,
    uvMax: 4.5,
    sunrise: '06:38',
    sunset: '17:01',
    aqiEstimate: 54,
    spreadMax: 1.1,
    fusedFromCount: 6,
  };

  const seq = [
    { max: 24.0, min: 12.0, code: 2, rain: 0.0, prob: 10, wind: 13, dir: 90, uv: 4.8, aqi: 56 },
    { max: 22.0, min: 14.0, code: 61, rain: 3.6, prob: 65, wind: 16, dir: 225, uv: 2.9, aqi: 58 },
    { max: 20.0, min: 14.0, code: 2, rain: 0.4, prob: 20, wind: 14, dir: 45, uv: 3.8, aqi: 46 },
    { max: 22.0, min: 16.0, code: 0, rain: 0.0, prob: 10, wind: 12, dir: 135, uv: 4.6, aqi: 42 },
    { max: 18.0, min: 10.0, code: 61, rain: 5.8, prob: 75, wind: 18, dir: 225, uv: 2.2, aqi: 54 },
    { max: 16.0, min: 9.0, code: 2, rain: 0.2, prob: 20, wind: 15, dir: 315, uv: 3.5, aqi: 40 },
    { max: 15.0, min: 9.0, code: 61, rain: 6.4, prob: 80, wind: 19, dir: 0, uv: 2.1, aqi: 38 },
    { max: 12.0, min: 9.0, code: 63, rain: 14.2, prob: 90, wind: 22, dir: 45, uv: 1.5, aqi: 34 },
    { max: 12.0, min: 8.0, code: 61, rain: 8.5, prob: 85, wind: 20, dir: 0, uv: 1.8, aqi: 36 },
    { max: 11.0, min: 8.0, code: 61, rain: 5.2, prob: 75, wind: 24, dir: 315, uv: 1.6, aqi: 32 },
    { max: 10.0, min: 6.0, code: 3, rain: 0.5, prob: 25, wind: 21, dir: 315, uv: 2.2, aqi: 40 },
    { max: 8.0, min: 3.0, code: 3, rain: 0.0, prob: 15, wind: 17, dir: 0, uv: 3.4, aqi: 44 },
    { max: 9.0, min: 0.0, code: 2, rain: 0.0, prob: 10, wind: 14, dir: 45, uv: 3.9, aqi: 48 },
    { max: 10.0, min: 2.0, code: 2, rain: 0.0, prob: 15, wind: 12, dir: 90, uv: 3.5, aqi: 52 },
    { max: 12.0, min: 4.0, code: 2, rain: 0.0, prob: 15, wind: 11, dir: 135, uv: 3.8, aqi: 50 },
    { max: 13.0, min: 5.0, code: 2, rain: 0.2, prob: 20, wind: 12, dir: 135, uv: 3.6, aqi: 48 },
  ];

  const daily16: DailyForecast[] = seq.map((s, idx) => ({
    date: isoOffset(today, idx),
    tmax: s.max,
    tmin: s.min,
    appMax: +(s.max - 1.1).toFixed(1),
    appMin: +(s.min - 1.5).toFixed(1),
    code: s.code,
    nightCode: s.rain >= 1 ? 61 : s.code <= 1 ? 0 : 2,
    precip: s.rain,
    prob: s.prob,
    windMax: s.wind,
    windDir: s.dir,
    uvMax: s.uv,
    sunrise: '06:38',
    sunset: '17:01',
    aqiEstimate: s.aqi,
    spreadMax: +(1.2 + (idx % 3) * 0.4).toFixed(1),
    fusedFromCount: 6,
  }));

  const nowHour = new Date().getHours();
  const isDayNow = nowHour >= 6 && nowHour < 18;
  const hourly48: HourlyPoint[] = [];
  for (let i = 0; i < 48; i++) {
    const absH = nowHour + i;
    const dIdx = Math.min(2, Math.floor(absH / 24));
    const hr = absH % 24;
    const dayObj = daily16[dIdx];
    const wave = Math.sin(((hr - 8) / 24) * Math.PI * 2);
    const temp = +((dayObj.tmax + dayObj.tmin) / 2 + ((dayObj.tmax - dayObj.tmin) / 2) * wave).toFixed(1);
    hourly48.push({
      time: `${dayObj.date}T${String(hr).padStart(2, '0')}:00`,
      hourLabel: i === 0 ? '现在' : `${String(hr).padStart(2, '0')}:00`,
      dateLabel: dayObj.date.slice(5),
      temp,
      apparent: +(temp - 0.8).toFixed(1),
      humidity: Math.round(63 - wave * 14),
      wind: Math.round(9 + Math.max(0, wave) * 5),
      windDir: dayObj.windDir,
      prob: dayObj.prob,
      precip: dayObj.precip >= 1 ? +(dayObj.precip / 8).toFixed(1) : 0,
      code: dayObj.code,
      isDay: hr >= 6 && hr < 18,
      aqi: dayObj.aqiEstimate,
    });
  }

  const daily40: Daily40Point[] = [];
  for (let i = 0; i < 40; i++) {
    if (i < 16) {
      const d = daily16[i];
      daily40.push({
        date: d.date,
        dayIndex: i + 1,
        tier: 'deterministic',
        tmax: d.tmax,
        tmin: d.tmin,
        tmean: +((d.tmax + d.tmin) / 2).toFixed(1),
        p10: +(d.tmin - 0.9).toFixed(1),
        p90: +(d.tmax + 0.9).toFixed(1),
        precip: d.precip,
        prob: d.prob,
        code: d.code,
      });
    } else {
      const wave = Math.sin((i - 16) * 0.42);
      const tmean = +(9.5 + wave * 3.0).toFixed(1);
      const tmax = +(tmean + 4.2).toFixed(1);
      const tmin = +(tmean - 3.6).toFixed(1);
      const isWet = i === 19 || i === 20 || i === 28 || i === 34;
      daily40.push({
        date: isoOffset(today, i),
        dayIndex: i + 1,
        tier: 'seasonal',
        tmax,
        tmin,
        tmean,
        p10: +(tmin - 2.6 - (i - 16) * 0.06).toFixed(1),
        p90: +(tmax + 2.6 + (i - 16) * 0.06).toFixed(1),
        precip: isWet ? +(4.2 + (i % 3) * 1.8).toFixed(1) : 0.2,
        prob: isWet ? 62 : 20,
        code: isWet ? 61 : wave > 0.2 ? 2 : 3,
      });
    }
  }

  const dates15 = daily16.slice(0, 15).map((d) => d.date);
  const offsets: Record<ModelKey, number> = { ecmwf: 0.2, aifs: -0.1, icon: 0.1, jma: -0.4, cma: -0.9, gfs: -0.5 };
  const models = Object.fromEntries(
    MODEL_LIST.map((m) => [
      m.key,
      {
        key: m.key,
        modelId: m.modelId,
        label: m.label,
        shortLabel: m.shortLabel,
        color: m.color,
        dates: dates15,
        tmax: daily16.slice(0, 15).map((d, idx) => +(d.tmax + offsets[m.key] * Math.cos(idx * 0.6)).toFixed(1)),
        tmin: daily16.slice(0, 15).map((d, idx) => +(d.tmin + offsets[m.key] * 0.7 * Math.sin(idx * 0.6)).toFixed(1)),
        precip: daily16.slice(0, 15).map((d) => d.precip),
        available: true,
      } satisfies ModelDailySeries,
    ])
  ) as Record<ModelKey, ModelDailySeries>;

  const calibration: ModelCalibrationStat[] = MODEL_LIST.map((m) => ({
    key: m.key,
    label: m.label,
    shortLabel: m.shortLabel,
    color: m.color,
    priorWeight: m.priorWeight,
    dynamicWeight: m.priorWeight,
    bias: offsets[m.key],
    mae: +(Math.abs(offsets[m.key]) + 0.45).toFixed(2),
    rmse: +(Math.abs(offsets[m.key]) + 0.6).toFixed(2),
    samples: 0,
    calibrated: false,
    outlierDays: 0,
  }));

  const cn = computeCnAqi(14.2, 26.8, 62, 18);

  return {
    location,
    timezone: 'Asia/Shanghai',
    elevation: 4,
    updatedAt: Date.now(),
    isLive: false,
    fromCache: false,
    current: {
      temp: 17.0,
      apparent: 17.0,
      humidity: 63,
      windSpeed: 9.4,
      windGust: 15.2,
      windDir: 90,
      pressure: 1022.4,
      cloudCover: 16,
      precip: 0,
      code: isDayNow ? 2 : 0,
      isDay: isDayNow,
    },
    aqi: {
      ...cn,
      cnAqi: 56,
      usAqi: 56,
      level: '良',
      colorKey: 'ochre',
      pm25: 14.2,
      pm10: 26.8,
      ozone: 62,
      no2: 18,
      source: 'cams',
    },
    hourly48,
    yesterday,
    daily16,
    daily40,
    stats40: analyzeDaily40(daily40),
    models,
    calibration,
    consensus: {
      avgSpread7d: 1.4,
      level: '高',
      summary: '离线基准快照模式（网络恢复后点击刷新即可同步 6 大实时模型）',
    },
    minutelyRain: null,
    alerts: [],
    sourceHealth: [
      { id: 'forecast', name: 'Open-Meteo 主力高精预报', org: '多源融合基础场', status: 'offline', ms: 0, note: '离线兜底快照' },
      { id: 'models6', name: '六大物理+AI模型合包', org: 'IFS / AIFS / ICON / JMA / CMA / GFS', status: 'offline', ms: 0, note: '离线兜底快照' },
      { id: 'prev', name: 'Previous-Runs 5日误差回测', org: '滑动窗口递减平均偏差订正', status: 'offline', ms: 0, note: '离线兜底快照' },
      { id: 'seasonal', name: 'ECMWF EC46 次季节集合', org: '51 成员 40 天概率推演', status: 'offline', ms: 0, note: '离线兜底快照' },
      { id: 'aqi', name: 'CAMS 大气成分与国标 AQI', org: '欧盟 CAMS → 国标 HJ 633-2012', status: 'offline', ms: 0, note: '离线兜底快照' },
    ],
  };
}
