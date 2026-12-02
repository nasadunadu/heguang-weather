import { MODEL_LIST } from '../constants/weather';
import type {
  AirQuality,
  CityLocation,
  DailyForecast,
  HourlyPoint,
  ModelDailySeries,
  ModelKey,
  SourceHealthItem,
  UserSettings,
  WeatherBundle,
} from '../types/weather';
import { clamp, computeCnAqi } from '../utils/format';
import { coordBucket, getCache, getStaleCache, setCache } from './cache';
import { buildFallbackBundle } from './fallbackSnapshot';
import {
  analyzeDaily40,
  buildDaily40WithAnchoring,
  computeModelCalibration,
  fuseDailyForecasts,
  fuseHourlyForecasts,
  reconcileDailyWithHourly,
  reconcileMinutelyToHourly,
  type HourlyModelsRaw,
  type PreviousRunsRaw,
} from './fusionEngine';
import { fetchCoastalTide } from './marineApi';
import { fetchQWeatherOverlay, type QWeatherOverlay } from './qweatherApi';

const TTL_MAIN = 10 * 60 * 1000;      // 10 分钟：实况/逐时/AQI
const TTL_MODELS = 30 * 60 * 1000;    // 30 分钟：6模型合包
const TTL_LONG = 3 * 60 * 60 * 1000;  // 3 小时：40天 EC46 + 5天回测

async function fetchJsonTimed<T>(url: string, timeoutMs = 8000): Promise<{ json: T; ms: number }> {
  const t0 = performance.now();
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as T;
  return { json, ms: Math.round(performance.now() - t0) };
}

async function cachedFetch<T>(
  cacheKey: string,
  ttlMs: number,
  url: string,
  forceRefresh: boolean,
  timeoutMs = 8000
): Promise<{ json: T; ms: number; cached: boolean }> {
  if (!forceRefresh) {
    const hit = getCache<T>(cacheKey);
    if (hit) return { json: hit, ms: 0, cached: true };
  }
  const res = await fetchJsonTimed<T>(url, timeoutMs);
  setCache(cacheKey, res.json, ttlMs);
  return { ...res, cached: false };
}

export function getCachedWeatherBundle(
  location: CityLocation,
  settings: UserSettings
): WeatherBundle | null {
  const bucket = coordBucket(location.lat, location.lon);
  const bundleKey = `bundle_${bucket}_${settings.qweatherKey ? 'qw' : 'om'}`;
  const hit = getStaleCache<WeatherBundle>(bundleKey);
  return hit ? { ...hit, location, fromCache: true } : null;
}

/**
 * 两阶段渐进秒开拉取引擎：
 * - Phase 1（最快 ~1s）：先拉取主力 Forecast + CAMS AQI（+ 可选和风），立即通过 onPartial 上屏真实温度与24h/15天
 * - Phase 2（后台静默合并）：并发拉取 6 模型合包、Previous-Runs 5 日误差回测与 EC46 40天集合，回来后无缝精修
 */
export async function loadWeatherBundle(
  location: CityLocation,
  settings: UserSettings,
  forceRefresh = false,
  onPartial?: (partial: WeatherBundle) => void
): Promise<WeatherBundle> {
  const { lat, lon } = location;
  const bucket = coordBucket(lat, lon);
  const bundleKey = `bundle_${bucket}_${settings.qweatherKey ? 'qw' : 'om'}`;

  if (!forceRefresh) {
    const hit = getCache<WeatherBundle>(bundleKey);
    if (hit) {
      return { ...hit, location, fromCache: true };
    }
  }

  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
    `&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m,is_day,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,uv_index_max,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant` +
    `&past_days=1&forecast_days=16&timezone=auto`;

  const modelIds = MODEL_LIST.map((m) => m.modelId).join(',');
  const modelsUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&models=${modelIds}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&forecast_days=15&timezone=auto`;

  const aqiUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}` +
    `&current=pm2_5,pm10,us_aqi,ozone,nitrogen_dioxide&hourly=pm2_5,pm10,ozone,nitrogen_dioxide,us_aqi&forecast_days=3&timezone=auto`;

  const seasonalUrl =
    `https://seasonal-api.open-meteo.com/v1/seasonal?latitude=${lat}&longitude=${lon}` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&forecast_days=46&timezone=auto`;

  const prevModels = ['ecmwf_ifs025', 'cma_grapes_global', 'jma_seamless', 'gfs_seamless', 'icon_seamless'].join(',');
  const hourlyModelsUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&models=${prevModels}&hourly=temperature_2m,precipitation&forecast_days=3&timezone=auto`;
  const prevUrl =
    `https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&models=${prevModels}&hourly=temperature_2m,temperature_2m_previous_day1&past_days=5&forecast_days=1&timezone=auto`;

  // 所有请求第一时间同时发出，但不互相阻塞
  const fPromise = cachedFetch<Record<string, any>>(`om_f_${bucket}`, TTL_MAIN, forecastUrl, forceRefresh, 7500);
  const aPromise = cachedFetch<Record<string, any>>(`om_aqi_${bucket}`, TTL_MAIN, aqiUrl, forceRefresh, 6500);
  const qwPromise = fetchQWeatherOverlay(lat, lon, settings.qweatherKey, settings.qweatherHost);
  const mPromise = cachedFetch<Record<string, any>>(`om_m6_${bucket}`, TTL_MODELS, modelsUrl, forceRefresh, 8500);
  const hmPromise = cachedFetch<HourlyModelsRaw>(`om_hm5_${bucket}`, TTL_MODELS, hourlyModelsUrl, forceRefresh, 8500);
  const sPromise = cachedFetch<Record<string, any>>(`om_ec46_${bucket}`, TTL_LONG, seasonalUrl, forceRefresh, 9500);
  const pPromise = cachedFetch<PreviousRunsRaw>(`om_prev_${bucket}`, TTL_LONG, prevUrl, forceRefresh, 9000);

  // ========== PHASE 1: 快速上屏实况 + 24h + 16天 + AQI ==========
  const [fRes, aRes, qwRes] = await Promise.allSettled([fPromise, aPromise, qwPromise]);

  if (fRes.status !== 'fulfilled' || !fRes.value.json?.daily?.time) {
    const stale = getStaleCache<WeatherBundle>(bundleKey);
    if (stale) {
      return { ...stale, location, isLive: false, fromCache: true };
    }
    return buildFallbackBundle(location);
  }

  const fj = fRes.value.json;
  const baseHealth: SourceHealthItem[] = [
    {
      id: 'forecast',
      name: 'Open-Meteo 主力高精预报',
      org: 'ECMWF + 东亚最优网格（16天）',
      status: 'ok',
      ms: fRes.value.ms,
      note: fRes.value.cached ? '命中 10 分钟本地缓存' : '实况、48h 逐时与 16 天同步成功',
    },
  ];

  // 解析 AQI（国标 HJ 633-2012）
  let aqi: AirQuality = {
    ...computeCnAqi(14, 24, 52, 16),
    usAqi: 48,
    pm25: 14,
    pm10: 24,
    ozone: 52,
    no2: 16,
    source: 'cams',
  };
  const hourlyAqiMap = new Map<string, number>();

  if (aRes.status === 'fulfilled' && aRes.value.json) {
    const aj = aRes.value.json;
    const c = aj.current || {};
    const pm25 = +(c.pm2_5 ?? 14).toFixed(1);
    const pm10 = +(c.pm10 ?? 24).toFixed(1);
    const ozone = Math.round(c.ozone ?? 52);
    const no2 = Math.round(c.nitrogen_dioxide ?? 16);
    const cn = computeCnAqi(pm25, pm10, ozone, no2);
    aqi = {
      ...cn,
      usAqi: Math.round(c.us_aqi ?? cn.cnAqi),
      pm25,
      pm10,
      ozone,
      no2,
      source: 'cams',
    };
    if (Array.isArray(aj.hourly?.time)) {
      aj.hourly.time.forEach((t: string, idx: number) => {
        const hPm25 = aj.hourly.pm2_5?.[idx];
        const hPm10 = aj.hourly.pm10?.[idx];
        const hO3 = aj.hourly.ozone?.[idx];
        const hNo2 = aj.hourly.nitrogen_dioxide?.[idx];
        if (typeof hPm25 === 'number') {
          hourlyAqiMap.set(t, computeCnAqi(hPm25, hPm10 ?? 0, hO3 ?? 0, hNo2 ?? 0).cnAqi);
        } else if (typeof aj.hourly.us_aqi?.[idx] === 'number') {
          hourlyAqiMap.set(t, Math.round(aj.hourly.us_aqi[idx]));
        }
      });
    }
    baseHealth.push({
      id: 'aqi',
      name: 'CAMS 空气质量（国标换算）',
      org: '欧盟 CAMS → 中国 HJ 633-2012',
      status: 'ok',
      ms: aRes.value.ms,
      note: aRes.value.cached ? '命中缓存' : `PM2.5 ${pm25} µg/m³ · 国标 AQI ${aqi.cnAqi}`,
    });
  } else {
    baseHealth.push({
      id: 'aqi',
      name: 'CAMS 空气质量',
      org: '欧盟 CAMS',
      status: 'degraded',
      ms: 0,
      note: '空气质量接口超时，使用参考值',
    });
  }

  // 解析基础 17 天（昨天 + 未来 16 天）
  const dObj = fj.daily;
  const allDaily: DailyForecast[] = dObj.time.map((date: string, i: number) => {
    const code = dObj.weather_code?.[i] ?? 2;
    const precip = +(dObj.precipitation_sum?.[i] ?? 0).toFixed(1);
    const estAqi = clamp(Math.round(aqi.cnAqi * (precip >= 2 ? 0.72 : 1) + Math.sin(i * 0.9) * 8), 18, 160);
    return {
      date,
      tmax: +(dObj.temperature_2m_max?.[i] ?? 0).toFixed(1),
      tmin: +(dObj.temperature_2m_min?.[i] ?? 0).toFixed(1),
      appMax: +(dObj.apparent_temperature_max?.[i] ?? dObj.temperature_2m_max?.[i] ?? 0).toFixed(1),
      appMin: +(dObj.apparent_temperature_min?.[i] ?? dObj.temperature_2m_min?.[i] ?? 0).toFixed(1),
      code,
      nightCode: precip >= 1 ? 61 : code <= 1 ? 0 : 2,
      precip,
      prob: Math.round(dObj.precipitation_probability_max?.[i] ?? 0),
      windMax: +(dObj.wind_speed_10m_max?.[i] ?? 0).toFixed(1),
      windDir: dObj.wind_direction_10m_dominant?.[i] ?? 90,
      uvMax: +(dObj.uv_index_max?.[i] ?? 0).toFixed(1),
      sunrise: String(dObj.sunrise?.[i] || '').slice(11, 16) || '06:35',
      sunset: String(dObj.sunset?.[i] || '').slice(11, 16) || '17:05',
      aqiEstimate: estAqi,
      spreadMax: 0,
      fusedFromCount: 1,
    };
  });

  const yesterday = allDaily.length > 16 ? allDaily[0] : null;
  let baseDaily16 = allDaily.length > 16 ? allDaily.slice(1, 17) : allDaily.slice(0, 16);

  // 解析 48h 逐时
  const nowIso = String(fj.current?.time || '').slice(0, 13);
  const hTimes: string[] = fj.hourly?.time || [];
  let startIdx = hTimes.findIndex((t) => t.slice(0, 13) >= nowIso);
  if (startIdx < 0) startIdx = 0;

  let hourly48: HourlyPoint[] = [];
  for (let i = startIdx; i < Math.min(startIdx + 48, hTimes.length); i++) {
    const tStr = hTimes[i];
    const visRaw = fj.hourly.visibility?.[i];
    hourly48.push({
      time: tStr,
      hourLabel: i === startIdx ? '现在' : tStr.slice(11, 16),
      dateLabel: tStr.slice(5, 10),
      temp: +(fj.hourly.temperature_2m?.[i] ?? 0).toFixed(1),
      apparent: +(fj.hourly.apparent_temperature?.[i] ?? fj.hourly.temperature_2m?.[i] ?? 0).toFixed(1),
      humidity: Math.round(fj.hourly.relative_humidity_2m?.[i] ?? 60),
      wind: +(fj.hourly.wind_speed_10m?.[i] ?? 0).toFixed(1),
      windDir: fj.hourly.wind_direction_10m?.[i] ?? 90,
      prob: Math.round(fj.hourly.precipitation_probability?.[i] ?? 0),
      precip: +(fj.hourly.precipitation?.[i] ?? 0).toFixed(1),
      code: fj.hourly.weather_code?.[i] ?? 2,
      isDay: (fj.hourly.is_day?.[i] ?? 1) === 1,
      aqi: hourlyAqiMap.get(tStr) ?? aqi.cnAqi,
      cloudCover: typeof fj.hourly.cloud_cover?.[i] === 'number' ? Math.round(fj.hourly.cloud_cover[i]) : undefined,
      cloudLow: typeof fj.hourly.cloud_cover_low?.[i] === 'number' ? Math.round(fj.hourly.cloud_cover_low[i]) : undefined,
      cloudMid: typeof fj.hourly.cloud_cover_mid?.[i] === 'number' ? Math.round(fj.hourly.cloud_cover_mid[i]) : undefined,
      cloudHigh: typeof fj.hourly.cloud_cover_high?.[i] === 'number' ? Math.round(fj.hourly.cloud_cover_high[i]) : undefined,
      visibilityKm: typeof visRaw === 'number' && Number.isFinite(visRaw) ? +(visRaw / 1000).toFixed(1) : undefined,
    });
  }

  // 和风国内高精实况站锚定 + 24h 国内逐小时 + 1km 雷达 2h 短临 + 官方预警 + 国控站 AQI
  const rawHourly48 = hourly48;
  const qw: QWeatherOverlay | null = qwRes.status === 'fulfilled' ? qwRes.value : null;
  let currentTemp = +(fj.current?.temperature_2m ?? 0).toFixed(1);
  let currentApparent = +(fj.current?.apparent_temperature ?? currentTemp).toFixed(1);
  let currentHumidity = Math.round(fj.current?.relative_humidity_2m ?? 60);
  let currentWindSpeed = +(fj.current?.wind_speed_10m ?? 0).toFixed(1);
  let currentWindGust = +(fj.current?.wind_gusts_10m ?? currentWindSpeed).toFixed(1);
  let currentWindDir = fj.current?.wind_direction_10m ?? 90;
  let currentPressure = +(fj.current?.pressure_msl ?? 1013).toFixed(1);
  let currentCloud = Math.round(fj.current?.cloud_cover ?? 0);
  let currentPrecip = +(fj.current?.precipitation ?? 0).toFixed(1);
  let currentCode = fj.current?.weather_code ?? 0;
  let obsAnchored = false;
  let resolutionKm: number | undefined = undefined;
  let minutelyRain = null;
  let alerts = [] as WeatherBundle['alerts'];
  let effectiveObsCode: number | null = null;

  /**
   * 物理地面实况 A/B 分档纠偏：
   * 1km 格点覆盖 100 万㎡，局地阵雨边界锐利（周边 400m 在下、本楼下可能滴雨未落）。
   * 仅在「A 档确证稳态降雨」（实测 precip >= 0.4mm 且 湿度 >= 75% 或雷达当前连续强回波，或 precip >= 1.2mm）时，
   * 才允许首屏播放满屏雨丝动画与雨景画境；
   * 其余「B 档周边 1km 局地阵雨」（如湿度 61% 或实测雨量微弱）降级为真实云量（阴/多云）沉静画境，
   * 由顶部横幅明确提示「附近 1km 正在下小雨 · 局地阵雨分布不均」，杜绝窗外无雨却满屏假雨丝。
   */
  const sanitizeSurfaceRainCode = (
    code: number,
    precip: number,
    humidity: number,
    cloud: number,
    minutely: WeatherBundle['minutelyRain']
  ): number => {
    const isRainCode = (code >= 51 && code <= 67) || (code >= 80 && code <= 82);
    if (!isRainCode) return code;
    const nowMm = minutely?.points?.[0]?.precip ?? 0;
    const nextMm = minutely?.points?.[1]?.precip ?? 0;
    const isSteadyLocalRain =
      precip >= 1.2 ||
      (precip >= 0.4 && (humidity >= 75 || (nowMm >= 0.2 && nextMm >= 0.2)));
    if (!isSteadyLocalRain) {
      return cloud >= 75 ? 3 : cloud >= 40 ? 2 : 1;
    }
    return code;
  };

  if (qw) {
    resolutionKm = qw.resolutionKm ?? qw.obs?.resolutionKm ?? 1;
    if (qw.obs) {
      currentTemp = +qw.obs.temp.toFixed(1);
      currentApparent = +qw.obs.apparent.toFixed(1);
      if (qw.obs.humidity != null) currentHumidity = Math.round(qw.obs.humidity);
      if (qw.obs.windSpeed != null) currentWindSpeed = +qw.obs.windSpeed.toFixed(1);
      if (qw.obs.windGust != null) currentWindGust = +qw.obs.windGust.toFixed(1);
      if (qw.obs.windDir != null) currentWindDir = qw.obs.windDir;
      if (qw.obs.pressure != null) currentPressure = +qw.obs.pressure.toFixed(1);
      if (qw.obs.cloud != null) currentCloud = Math.round(qw.obs.cloud);
      currentPrecip = +qw.obs.precip.toFixed(1);
      effectiveObsCode = sanitizeSurfaceRainCode(
        qw.obs.wmoCode,
        currentPrecip,
        currentHumidity,
        currentCloud,
        qw.minutely
      );
      currentCode = effectiveObsCode;
      obsAnchored = true;
    } else if (qw.obsTemp != null) {
      currentTemp = +qw.obsTemp.toFixed(1);
      obsAnchored = true;
    }

    // Phase 1 先用国内 1km 格点 24h + 实况锚定精修逐小时，保证首屏秒出即与小区实况一致
    const p1Hourly = fuseHourlyForecasts(
      rawHourly48,
      null,
      [],
      qw.hourly24,
      qw.obsTemp,
      effectiveObsCode,
      qw.obs?.humidity ?? null,
      qw.obs?.windSpeed ?? null,
      qw.obs?.windDir ?? null,
      resolutionKm
    );
    hourly48 = p1Hourly.hourly48;
    minutelyRain = qw.minutely;
    alerts = qw.alerts;
    if (qw.aqi) {
      aqi = qw.aqi;
      // 用国控站真实 AQI 重算今明与 15 天空气质量估算，避免 CAMS 偏高导致卡片误显「污染」
      baseDaily16 = baseDaily16.map((d, i) => ({
        ...d,
        aqiEstimate: clamp(Math.round(aqi.cnAqi * (d.precip >= 2 ? 0.72 : 1) + Math.sin(i * 0.9) * 8), 18, 180),
      }));
      if (yesterday) {
        yesterday.aqiEstimate = clamp(Math.round(aqi.cnAqi * 0.95), 18, 180);
      }
    }
    // Phase 1 先由高置信 1km 短临回写 24h，再做日/时一致性对齐（自动同步 15 天「今天」），三处同源不打架
    hourly48 = reconcileMinutelyToHourly(hourly48, minutelyRain, currentPrecip);
    const p1Synced = reconcileDailyWithHourly(baseDaily16, hourly48);
    baseDaily16 = p1Synced.daily16;
    hourly48 = p1Synced.hourly48;

    const radarModeTag = qw.radarMode === 'active' ? '高频雷达' : '晴朗低耗';
    baseHealth.push({
      id: 'qweather',
      name: resolutionKm <= 2 ? '和风 1km 小区格点与雷达增强' : '和风国内实况与 1km 雷达增强',
      org:
        resolutionKm <= 2
          ? '1km 格点实况 · 1km 24h 逐时 · 1km 2h 雷达 · 国控 AQI'
          : '中国气象局实况锚定 · 24h 高精 · 2h 分钟级雷达 · 国控 AQI',
      status: 'ok',
      ms: qw.ms,
      note: `${qw.cached ? '命中缓存 · ' : ''}${resolutionKm <= 2 ? '1km 格点' : '站点'}已锚定 · ${radarModeTag} · 逐时 ${qw.hourly24.length}h${qw.aqi ? ` · 国控AQI ${qw.aqi.cnAqi}` : ''}`,
    });
  } else if (settings.qweatherKey) {
    baseHealth.push({
      id: 'qweather',
      name: '和风天气国内增强层',
      org: 'QWeather API',
      status: 'degraded',
      ms: 0,
      note: 'Key 校验未通过或请求超时，已回退免费主力源',
    });
  }

  const baseCurrent = {
    temp: currentTemp,
    apparent: currentApparent,
    humidity: currentHumidity,
    windSpeed: currentWindSpeed,
    windGust: currentWindGust,
    windDir: currentWindDir,
    pressure: currentPressure,
    cloudCover: currentCloud,
    precip: currentPrecip,
    code: currentCode,
    isDay: (fj.current?.is_day ?? 1) === 1,
    obsAnchored,
    resolutionKm,
  };

  // Phase 1 立即发射部分真实结果（彻底告别手机端白等 40 天与回测！）
  if (onPartial) {
    const emptyModels = Object.fromEntries(
      MODEL_LIST.map((m) => [
        m.key,
        {
          key: m.key,
          modelId: m.modelId,
          label: m.label,
          shortLabel: m.shortLabel,
          color: m.color,
          dates: [],
          tmax: [],
          tmin: [],
          precip: [],
          available: false,
        } satisfies ModelDailySeries,
      ])
    ) as unknown as Record<ModelKey, ModelDailySeries>;

    const quickDaily40 = buildDaily40WithAnchoring(null, baseDaily16);
    onPartial({
      location,
      timezone: String(fj.timezone || 'Asia/Shanghai'),
      elevation: Number(fj.elevation ?? 0),
      updatedAt: Date.now(),
      isLive: true,
      fromCache: false,
      current: baseCurrent,
      aqi,
      hourly48,
      yesterday,
      daily16: baseDaily16,
      daily40: quickDaily40,
      stats40: analyzeDaily40(quickDaily40),
      models: emptyModels,
      calibration: MODEL_LIST.map((m) => ({
        key: m.key,
        label: m.label,
        shortLabel: m.shortLabel,
        color: m.color,
        priorWeight: m.priorWeight,
        dynamicWeight: m.priorWeight,
        bias: 0,
        mae: 0,
        rmse: 1,
        samples: 0,
        calibrated: false,
        outlierDays: 0,
      })),
      consensus: {
        avgSpread7d: 0,
        level: '高',
        summary: '主力预报已就绪，后台正在同步六大模型与 40 天集合校准...',
      },
      minutelyRain,
      alerts,
      sourceHealth: baseHealth,
    });
  }

  // ========== PHASE 2: 等待 6 模型合包、48h 5模型逐时、5日回测、EC46 与沿海潮汐完成并精修 ==========
  const marinePromise = fetchCoastalTide(lat, lon, baseDaily16, forceRefresh);
  const [mRes, hmRes, sRes, pRes, marineRes] = await Promise.allSettled([
    mPromise,
    hmPromise,
    sPromise,
    pPromise,
    marinePromise,
  ]);
  const coastalTide = marineRes.status === 'fulfilled' ? marineRes.value : null;
  const sourceHealth = [...baseHealth];

  const modelsMap = {} as Record<ModelKey, ModelDailySeries>;
  const availableMap = {} as Record<ModelKey, boolean>;
  let okModels = 0;

  const mjDaily = mRes.status === 'fulfilled' ? mRes.value.json?.daily : null;
  const mjDates: string[] = Array.isArray(mjDaily?.time) ? mjDaily.time : [];

  for (const meta of MODEL_LIST) {
    const rawMax = mjDaily?.[`temperature_2m_max_${meta.modelId}`] as (number | null)[] | undefined;
    const rawMin = mjDaily?.[`temperature_2m_min_${meta.modelId}`] as (number | null)[] | undefined;
    const rawPrec = mjDaily?.[`precipitation_sum_${meta.modelId}`] as (number | null)[] | undefined;
    const hasData = Array.isArray(rawMax) && rawMax.some((v) => typeof v === 'number');
    availableMap[meta.key] = hasData;
    if (hasData) okModels++;

    modelsMap[meta.key] = {
      key: meta.key,
      modelId: meta.modelId,
      label: meta.label,
      shortLabel: meta.shortLabel,
      color: meta.color,
      dates: mjDates,
      tmax: hasData ? rawMax!.map((v) => (typeof v === 'number' ? +v.toFixed(1) : null)) : [],
      tmin: Array.isArray(rawMin) ? rawMin.map((v) => (typeof v === 'number' ? +v.toFixed(1) : null)) : [],
      precip: Array.isArray(rawPrec) ? rawPrec.map((v) => (typeof v === 'number' ? +v.toFixed(1) : null)) : [],
      available: hasData,
    };
  }

  sourceHealth.push({
    id: 'models6',
    name: '六大物理+AI模型单包融合',
    org: 'ECMWF IFS / AIFS / ICON / JMA / CMA / GFS',
    status: okModels >= 3 ? 'ok' : 'degraded',
    ms: mRes.status === 'fulfilled' ? mRes.value.ms : 0,
    note:
      mRes.status === 'fulfilled' && mRes.value.cached
        ? `命中缓存 · 已接入 ${okModels}/6 模型`
        : `单次合包接入 ${okModels}/6 个独立气象模型`,
  });

  const prevJson = pRes.status === 'fulfilled' ? pRes.value.json : null;
  const rawCalibration = computeModelCalibration(prevJson, availableMap);
  const calibratedCount = rawCalibration.filter((c) => c.calibrated).length;

  sourceHealth.push({
    id: 'prev',
    name: 'Previous-Runs 5日误差回测',
    org: '滑动窗口递减平均偏差订正 (α=0.25)',
    status: calibratedCount >= 2 ? 'ok' : 'degraded',
    ms: pRes.status === 'fulfilled' ? pRes.value.ms : 0,
    note:
      calibratedCount >= 2
        ? `${pRes.status === 'fulfilled' && pRes.value.cached ? '命中缓存 · ' : ''}已校准 ${calibratedCount} 个模型实时 Bias 与权重`
        : '回测接口暂不可用，采用东亚先验权重',
  });

  const { fusedDaily16: rawFusedDaily16, updatedCalibration, consensus } = fuseDailyForecasts(
    baseDaily16,
    modelsMap,
    rawCalibration
  );

  // Stage 2C: 48h 逐小时 5 模型 BMA 融合 + 国内和风 24h 高精融合 + 中国气象局实况站锚定
  const hmJson = hmRes.status === 'fulfilled' ? hmRes.value.json : null;
  const hourlyFused = fuseHourlyForecasts(
    rawHourly48,
    hmJson,
    updatedCalibration,
    qw?.hourly24 ?? [],
    qw?.obsTemp ?? null,
    effectiveObsCode,
    qw?.obs?.humidity ?? null,
    qw?.obs?.windSpeed ?? null,
    qw?.obs?.windDir ?? null,
    resolutionKm ?? 10
  );
  // Stage 2D: 先用高置信 1km 短临/实况回写 24h 前两小时，再做日/时双向物理一致性对齐（同步 15 天「今天」）
  const hourlyWithRadar = reconcileMinutelyToHourly(hourlyFused.hourly48, minutelyRain, currentPrecip);
  const synced = reconcileDailyWithHourly(rawFusedDaily16, hourlyWithRadar);
  const fusedDaily16 = synced.daily16.map((d, i) => ({
    ...d,
    aqiEstimate: clamp(Math.round(aqi.cnAqi * (d.precip >= 2 ? 0.72 : 1) + Math.sin(i * 0.9) * 8), 18, 180),
  }));
  hourly48 = synced.hourly48;

  sourceHealth.push({
    id: 'hourly5',
    name: '48h 逐小时多源融合引擎',
    org: 'ECMWF / CMA / JMA / GFS / ICON + 国内高精逐时',
    status: hourlyFused.fusedModelsCount >= 3 || hourlyFused.domesticHoursUsed > 0 ? 'ok' : 'degraded',
    ms: hmRes.status === 'fulfilled' ? hmRes.value.ms : 0,
    note:
      hourlyFused.domesticHoursUsed > 0
        ? `5 模型 BMA 纠偏 + 国内高精 ${hourlyFused.domesticHoursUsed}h 实况锚定`
        : `已融合 ${hourlyFused.fusedModelsCount}/5 个物理模型逐小时曲线`,
  });

  if (fusedDaily16[0]) {
    if (currentTemp > fusedDaily16[0].tmax) fusedDaily16[0].tmax = currentTemp;
    if (currentTemp < fusedDaily16[0].tmin) fusedDaily16[0].tmin = currentTemp;
  }

  let seasonalJson: { daily?: Record<string, unknown> } | null = null;
  if (sRes.status === 'fulfilled' && sRes.value.json?.daily) {
    seasonalJson = sRes.value.json;
    sourceHealth.push({
      id: 'seasonal',
      name: 'ECMWF EC46 次季节集合',
      org: '欧洲中心 51 成员 × 46 天（36km）',
      status: 'ok',
      ms: sRes.value.ms,
      note: sRes.value.cached ? '命中 3 小时缓存 · 边界平滑衔接' : '51 成员原始分布同步成功，已做 D16→17 边界锚定',
    });
  } else {
    try {
      const ensUrl = `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lon}&models=gfs05&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&forecast_days=35&timezone=auto`;
      const ens = await fetchJsonTimed<{ daily?: Record<string, unknown> }>(ensUrl, 7500);
      seasonalJson = ens.json;
      sourceHealth.push({
        id: 'seasonal',
        name: 'NOAA GFS 35天集合（降级备源）',
        org: 'EC46 暂不可用，已无缝切换 GFS 31 成员',
        status: 'ok',
        ms: ens.ms,
        note: '自动降级成功，已做边界锚定',
      });
    } catch {
      sourceHealth.push({
        id: 'seasonal',
        name: '40 天次季节延伸源',
        org: 'ECMWF EC46',
        status: 'degraded',
        ms: 0,
        note: '延伸期接口超时，17–40天以末段气候平滑延续',
      });
    }
  }

  const daily40 = buildDaily40WithAnchoring(seasonalJson, fusedDaily16);
  const stats40 = analyzeDaily40(daily40);

  const bundle: WeatherBundle = {
    location,
    timezone: String(fj.timezone || 'Asia/Shanghai'),
    elevation: Number(fj.elevation ?? 0),
    updatedAt: Date.now(),
    isLive: true,
    fromCache: false,
    current: baseCurrent,
    aqi,
    hourly48,
    yesterday,
    daily16: fusedDaily16,
    daily40,
    stats40,
    models: modelsMap,
    calibration: updatedCalibration,
    consensus,
    minutelyRain,
    alerts,
    coastalTide,
    sourceHealth,
  };

  setCache(bundleKey, bundle, TTL_MAIN);
  return bundle;
}
