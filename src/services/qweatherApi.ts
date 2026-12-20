import type { AirQuality, MinutelyRainData, WeatherAlert, WxKey } from '../types/weather';
import { computeCnAqi } from '../utils/format';
import { fetchAppApiJson } from './nativeBridge';

export interface QWeatherObs {
  temp: number;
  apparent: number;
  humidity: number | null;
  windSpeed: number | null;
  windGust?: number | null;
  windDir: number | null;
  pressure: number | null;
  cloud: number | null;
  precip: number;
  wmoCode: number;
  wxKey?: WxKey;
  icon?: number;
  text: string;
  obsTime: string;
  resolutionKm?: number;
}

export interface QWeatherHourlyPoint {
  time: string; // YYYY-MM-DDTHH:00
  temp: number;
  humidity: number | null;
  wind: number | null;
  windDir: number | null;
  precip: number;
  prob: number;
  wmoCode: number;
  wxKey?: WxKey;
  icon?: number;
  text: string;
}

export interface QWeatherDailyPoint {
  date: string; // YYYY-MM-DD
  tmax: number;
  tmin: number;
  code: number;
  wxKey?: WxKey;
  nightCode: number;
  nightWxKey?: WxKey;
  iconDay?: number;
  iconNight?: number;
  precip: number;
  prob: number;
  windMax: number;
  windDir: number;
  uvMax: number;
  humidity: number;
  sunrise: string;
  sunset: string;
}

export interface QWeatherOverlay {
  obs: QWeatherObs | null;
  obsTemp: number | null;
  hourly24: QWeatherHourlyPoint[];
  daily15: QWeatherDailyPoint[];
  minutely: MinutelyRainData | null;
  alerts: WeatherAlert[];
  aqi: AirQuality | null;
  resolutionKm?: number;
  radarMode?: 'active' | 'eco';
  ms: number;
  cached?: boolean;
}

export function inChinaBounds(lat: number, lon: number): boolean {
  return lat >= 15 && lat <= 55 && lon >= 72 && lon <= 137;
}

export function aqiDescFromLevel(level: AirQuality['level']): string {
  switch (level) {
    case '优':
      return '空气清透，适宜开窗与户外慢跑';
    case '良':
      return '空气良好，极少数敏感人群适度减少久留';
    case '轻度':
      return '轻度污染，儿童及呼吸道敏感者减少户外剧烈活动';
    case '中度':
      return '中度污染，建议减少高强度户外停留';
    case '重度':
      return '重度污染，外出建议佩戴防护口罩并关闭门窗';
    default:
      return '严重污染，尽量留在室内并开启空气净化';
  }
}

export function buildCnAqiFromRaw(raw: {
  cnAqi?: number;
  pm25?: number | null;
  pm10?: number | null;
  ozone?: number | null;
  no2?: number | null;
} | null): AirQuality | null {
  if (!raw || !Number.isFinite(Number(raw.cnAqi))) return null;
  const pm25 = typeof raw.pm25 === 'number' && Number.isFinite(raw.pm25) ? raw.pm25 : 18;
  const pm10 = typeof raw.pm10 === 'number' && Number.isFinite(raw.pm10) ? raw.pm10 : 30;
  const ozone = typeof raw.ozone === 'number' && Number.isFinite(raw.ozone) ? raw.ozone : 50;
  const no2 = typeof raw.no2 === 'number' && Number.isFinite(raw.no2) ? raw.no2 : 16;
  const cn = computeCnAqi(pm25, pm10, ozone, no2);
  const exactAqi = Math.round(Number(raw.cnAqi));
  const finalAqi = exactAqi > 0 ? exactAqi : cn.cnAqi;
  const level: AirQuality['level'] =
    finalAqi <= 50
      ? '优'
      : finalAqi <= 100
        ? '良'
        : finalAqi <= 150
          ? '轻度'
          : finalAqi <= 200
            ? '中度'
            : finalAqi <= 300
              ? '重度'
              : '严重';
  const colorKey: AirQuality['colorKey'] =
    finalAqi <= 50
      ? 'jade'
      : finalAqi <= 100
        ? 'ochre'
        : finalAqi <= 150
          ? 'amber'
          : finalAqi <= 200
            ? 'rose'
            : finalAqi <= 300
              ? 'purple'
              : 'maroon';
  return {
    cnAqi: finalAqi,
    usAqi: finalAqi,
    level,
    colorKey,
    desc: aqiDescFromLevel(level),
    pm25: +pm25.toFixed(1),
    pm10: +pm10.toFixed(1),
    ozone: Math.round(ozone),
    no2: Math.round(no2),
    source: 'qweather',
  };
}

/**
 * 国内高精实况 + 24h 逐小时 + 1km 雷达 2h 分钟级降水 + 官方灾害预警 + 国控站 AQI：
 * - 首选同源 ECS 代理 `/api/qweather`（全站零配置自动生效，Key 隐藏在服务端并按 5km 网格缓存）
 * - 海外坐标直接跳过，零无效请求
 */
export async function fetchQWeatherOverlay(
  lat: number,
  lon: number,
  apiKey?: string,
  host?: string,
  fresh = false
): Promise<QWeatherOverlay | null> {
  if (!inChinaBounds(lat, lon)) return null;

  const t0 = performance.now();

  // 1. 首选服务端 /api/qweather 代理（Web 同源 / Android 原生走 CapacitorHttp）
  try {
    const freshParam = fresh ? '&fresh=1' : '';
    const json = await fetchAppApiJson<{
      available?: boolean;
      obs?: QWeatherObs | null;
      hourly24?: QWeatherHourlyPoint[];
      daily15?: QWeatherDailyPoint[];
      minutely?: MinutelyRainData | null;
      alerts?: WeatherAlert[];
      aqi?: { cnAqi?: number; pm25?: number | null; pm10?: number | null; ozone?: number | null; no2?: number | null } | null;
      gridMeta?: { resolutionKm?: number; radarMode?: 'active' | 'eco' };
      cached?: boolean;
    }>(`/api/qweather?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}${freshParam}`, 4500);
    if (json?.available) {
      const obs = json.obs ?? null;
      const resolutionKm = json.gridMeta?.resolutionKm ?? obs?.resolutionKm ?? 1;
      const radarMode = json.gridMeta?.radarMode ?? json.minutely?.radarMode;
      return {
        obs,
        obsTemp: obs && Number.isFinite(obs.temp) ? obs.temp : null,
        hourly24: Array.isArray(json.hourly24) ? json.hourly24 : [],
        daily15: Array.isArray(json.daily15) ? json.daily15 : [],
        minutely: json.minutely ? { ...json.minutely, gridKm: json.minutely.gridKm ?? 1, radarMode } : null,
        alerts: Array.isArray(json.alerts) ? json.alerts : [],
        aqi: buildCnAqiFromRaw(json.aqi ?? null),
        resolutionKm,
        radarMode,
        ms: Math.round(performance.now() - t0),
        cached: Boolean(json.cached),
      };
    }
  } catch {
    // 代理不可用时静默降级
  }

  // 2. 兼容手动配置的个人 Key（仅在无服务端代理时）
  const key = apiKey?.trim();
  if (!key) return null;

  const baseHost = (host?.trim() || 'devapi.qweather.com').replace(/^https?:\/\//, '').replace(/\/$/, '');
  const loc = `${lon.toFixed(2)},${lat.toFixed(2)}`;
  const fetchQw = async (path: string) => {
    const res = await fetch(`https://${baseHost}${path}`, {
      headers: { 'X-QW-Api-Key': key },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };

  const [nowRes, minRes] = await Promise.allSettled([
    fetchQw(`/v7/weather/now?location=${loc}`),
    fetchQw(`/v7/minutely/5m?location=${loc}`),
  ]);

  let obsTemp: number | null = null;
  if (nowRes.status === 'fulfilled' && nowRes.value?.code === '200' && nowRes.value?.now?.temp != null) {
    const t = Number(nowRes.value.now.temp);
    if (Number.isFinite(t)) obsTemp = t;
  }

  let minutely: MinutelyRainData | null = null;
  if (minRes.status === 'fulfilled' && minRes.value?.code === '200' && Array.isArray(minRes.value?.minutely)) {
    minutely = {
      summary: String(minRes.value.summary || '未来2小时无明显降水'),
      points: minRes.value.minutely.map((p: Record<string, unknown>) => ({
        fxTime: String(p.fxTime || ''),
        precip: Number(p.precip || 0),
      })),
      source: 'qweather',
    };
  }

  return {
    obs: null,
    obsTemp,
    hourly24: [],
    daily15: [],
    minutely,
    alerts: [],
    aqi: null,
    ms: Math.round(performance.now() - t0),
  };
}
