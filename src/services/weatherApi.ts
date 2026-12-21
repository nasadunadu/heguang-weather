import {
  getPrecipPhase,
  isPrecipWmoCode,
  MODEL_LIST,
  upgradePrecipCodeInPhase,
} from '../constants/weather';
import type {
  AirQuality,
  CityLocation,
  CurrentWeather,
  Daily40Point,
  DailyForecast,
  HourlyPoint,
  ModelDailySeries,
  ModelKey,
  PrecipPhase,
  SourceHealthItem,
  UserSettings,
  WeatherBundle,
  WxKey,
} from '../types/weather';
import { clamp, computeCnAqi, getTodayYmdInTz, shiftYmd } from '../utils/format';
import { CLIENT_TTL_MAIN_MS } from '../utils/refreshPolicy';
import { coordBucket, getCache, getStaleCache, removeCache, setCache } from './cache';
import { buildFallbackBundle } from './fallbackSnapshot';
import {
  analyzeDaily40,
  buildDaily40WithAnchoring,
  fuseHourlyForecasts,
  reconcileDailyWithHourly,
  reconcileMinutelyToHourly,
} from './fusionEngine';
import { fetchQWeatherOverlay, type QWeatherOverlay } from './qweatherApi';
import { evaluateMinutelyRainBand } from './weatherEvents';

const TTL_MAIN = CLIENT_TTL_MAIN_MS;  // 3 分钟：对齐服务端 3 分钟 1km 实况/活跃雷达，多城切屏与重开即拉最新
const TTL_LONG = 3 * 60 * 60 * 1000;  // 3 小时：16–40 天延展趋势（后置静默拉取，跨日或手动强刷自动穿透）

export interface LoadWeatherOptions {
  /** 是否用户主动点按刷新按钮（国内 1km 实况/雷达按服务端 2 分钟软冷刷新） */
  manualRefresh?: boolean;
  /** 内存中当前同城缓存骨架，用于无缝保留 40 天/潮汐/昨日数据防闪烁 */
  existingBundle?: WeatherBundle | null;
  /** 首屏核心就绪回调（中国城市直走国内通道 ~70~300ms 触发，UI 即刻停转圈上屏） */
  onPrimaryReady?: (primary: WeatherBundle) => void;
}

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
  timeoutMs = 8000,
  persist = true
): Promise<{ json: T; ms: number; cached: boolean }> {
  if (!forceRefresh) {
    const hit = getCache<T>(cacheKey);
    if (hit) return { json: hit, ms: 0, cached: true };
  }
  const res = await fetchJsonTimed<T>(url, timeoutMs);
  setCache(cacheKey, res.json, ttlMs, { persist });
  return { ...res, cached: false };
}

function getChinaNowParts(): { date: string; hhmm: string; hourIso: string } {
  const now = new Date();
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    const date = `${get('year')}-${get('month')}-${get('day')}`;
    const hour = get('hour').padStart(2, '0');
    const minute = get('minute').padStart(2, '0');
    if (date.length === 10) {
      return { date, hhmm: `${hour}:${minute}`, hourIso: `${date}T${hour}` };
    }
  } catch {
    // fallback to device clock
  }
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const h = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  return { date: `${y}-${m}-${d}`, hhmm: `${h}:${mi}`, hourIso: `${y}-${m}-${d}T${h}` };
}

function buildEmptyModelsMap(): Record<ModelKey, ModelDailySeries> {
  return Object.fromEntries(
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
}

function buildDefaultCalibration() {
  return MODEL_LIST.map((m) => ({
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
  }));
}

/**
 * 计算某个 YYYY-MM-DD 的严格前一天日期，用于校验昨日缓存是否过期
 */
export function getPreviousDateStr(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - 1));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

/**
 * 上方当下实况天气码裁决（对齐墨迹 / 彩云主预报原则）：
 * 1. 尊重上游主实况：只要上游报雨（含 0.1~0.35mm 毛毛雨或高湿细雨），默认直接显示降雨；
 *    仅在「极端干空气高空悬雨」（实测 0mm 且湿度 < 65% 且雷达首两格均 < 0.05mm）时降级为云量。
 * 2. 雷达实测补位：若上游实况尚停留在阴/雾/多云，但 1km 实测/雷达已确证当下正在落雨，
 *    同步升级为对应雨强（小雨/中雨/大雨），保证上方主实况、雷达卡与 24h「现在」三处同源一致。
 */
export function resolveSurfaceWeatherCode(
  code: number,
  precip: number,
  humidity: number,
  cloud: number,
  minutely: WeatherBundle['minutelyRain'],
  nowMs: number = Date.now(),
  wxKey?: WxKey,
  tempC?: number
): number {
  const band = evaluateMinutelyRainBand(minutely, precip, nowMs, humidity, code, wxKey, tempC);
  const p0 = band.activePts[0]?.p.precip ?? 0;
  const p1 = band.activePts[1]?.p.precip ?? 0;
  const isPrecipCode = isPrecipWmoCode(code, wxKey);

  if (isPrecipCode) {
    const isDryAirVirga = precip <= 0 && humidity < 65 && p0 < 0.05 && p1 < 0.05;
    if (isDryAirVirga) {
      return cloud >= 75 ? 3 : cloud >= 40 ? 2 : 1;
    }
    return code;
  }

  if (band.isSurfaceRainingNow) {
    const rawPhase = getPrecipPhase(code <= 3 ? code : 2, wxKey, tempC);
    const phase: Exclude<PrecipPhase, 'none'> = rawPhase === 'none' ? 'rain' : rawPhase;
    const intensity = precip >= 8 || p0 >= 0.7 ? 'heavy' : precip >= 2.5 || p0 >= 0.25 ? 'moderate' : 'light';
    return upgradePrecipCodeInPhase(phase, intensity, code, wxKey).code;
  }

  return code;
}

/**
 * 构造 24h 预报独立首点「现在」：100% 镜像上方主实况 `current`，
 * 全相态保留雨/雪/雨夹雪/冻雨/冰雹降水信号；在零回波 residual 余雨态下压平高置信概率避免误触临期蓝框。
 */
export function buildNowHourlyPoint(
  current: Pick<
    CurrentWeather,
    'temp' | 'apparent' | 'humidity' | 'windSpeed' | 'windDir' | 'precip' | 'code' | 'wxKey' | 'isDay'
  >,
  aqiValue: number,
  currentHourIso: string,
  isResidualPrecip = false
): HourlyPoint {
  const precipNow = isPrecipWmoCode(current.code, current.wxKey);
  const safeHourIso = currentHourIso.length >= 13 ? currentHourIso.slice(0, 13) : getChinaNowParts().hourIso;
  const prob = !precipNow ? 0 : isResidualPrecip ? 55 : current.precip >= 0.1 ? 85 : 65;
  return {
    time: `${safeHourIso}:00`,
    hourLabel: '现在',
    dateLabel: safeHourIso.slice(5, 10),
    temp: current.temp,
    apparent: current.apparent,
    humidity: current.humidity,
    wind: current.windSpeed,
    windDir: current.windDir,
    prob,
    precip: precipNow ? Math.max(0, current.precip) : 0,
    code: current.code,
    wxKey: current.wxKey,
    isDay: current.isDay,
    aqi: aqiValue,
  };
}

/**
 * 今日高低温与体感边界保底封顶：确保实况温度/体感超出预报 [tmin, tmax] / [appMin, appMax] 时同屏不倒挂。
 */
export function clampTodayTempBounds(
  daily16: DailyForecast[],
  currentTemp: number,
  currentApparent?: number
): void {
  const today = daily16[0];
  if (!today) return;
  if (Number.isFinite(currentTemp)) {
    if (currentTemp > today.tmax) today.tmax = currentTemp;
    if (currentTemp < today.tmin) today.tmin = currentTemp;
  }
  if (typeof currentApparent === 'number' && Number.isFinite(currentApparent)) {
    if (currentApparent > today.appMax) today.appMax = currentApparent;
    if (currentApparent < today.appMin) today.appMin = currentApparent;
  }
}

/**
 * 校验缓存或内存中的 WeatherBundle 首日是否仍与当前自然日对齐（跨零点立即判定失效）
 */
export function isBundleAlignedToToday(bundle: WeatherBundle | null | undefined, now = new Date()): boolean {
  const firstDate = bundle?.daily16?.[0]?.date;
  if (!firstDate) return false;
  const todayDate = getTodayYmdInTz(bundle.timezone || 'Asia/Shanghai', now);
  return firstDate >= todayDate;
}

/**
 * 校验某个 Bundle 是否真实新鲜（既非占位假数据、未跨零点，且距上次网络同步不超过 maxAgeMs）：
 * 彻底杜绝把 localStorage 里保留 7 天的陈旧缓存误判为“当前已实时同步”，从而跳过邻城预热或在城市抽屉展示数天前旧温度。
 */
export function isBundleFresh(
  bundle: WeatherBundle | null | undefined,
  maxAgeMs = TTL_MAIN,
  now = new Date()
): boolean {
  if (!bundle?.isLive || !isBundleAlignedToToday(bundle, now)) return false;
  const age = now.getTime() - (bundle.updatedAt || 0);
  return age >= 0 && age < maxAgeMs;
}

/**
 * 校验缓存反序列化后的 WeatherBundle 核心结构完整性，阻断损坏或残缺缓存进入首帧渲染。
 */
export function isValidWeatherBundle(value: unknown): value is WeatherBundle {
  if (!value || typeof value !== 'object') return false;
  const b = value as Partial<WeatherBundle>;
  if (
    !b.current ||
    typeof b.current !== 'object' ||
    typeof b.current.temp !== 'number' ||
    !Number.isFinite(b.current.temp) ||
    typeof b.current.code !== 'number'
  ) {
    return false;
  }
  if (!b.aqi || typeof b.aqi !== 'object' || typeof b.aqi.cnAqi !== 'number') {
    return false;
  }
  if (
    !Array.isArray(b.daily16) ||
    b.daily16.length === 0 ||
    !b.daily16[0] ||
    typeof b.daily16[0].date !== 'string' ||
    typeof b.daily16[0].tmax !== 'number' ||
    typeof b.daily16[0].tmin !== 'number'
  ) {
    return false;
  }
  if (!Array.isArray(b.hourly48)) {
    return false;
  }
  if (
    !Array.isArray(b.daily40) ||
    b.daily40.length === 0 ||
    !b.daily40[0] ||
    typeof b.daily40[0].date !== 'string'
  ) {
    return false;
  }
  if (
    !b.stats40 ||
    typeof b.stats40 !== 'object' ||
    !b.stats40.maxDay ||
    typeof b.stats40.maxDay.tmax !== 'number' ||
    !Number.isFinite(b.stats40.maxDay.tmax) ||
    !b.stats40.minDay ||
    typeof b.stats40.minDay.tmin !== 'number' ||
    !Number.isFinite(b.stats40.minDay.tmin)
  ) {
    return false;
  }
  return true;
}

/**
 * 将不足 40 天的 daily40 数组平稳阻尼补齐至完整 40 天，杜绝任何短数组落盘或上屏越界。
 */
function padDaily40To40(
  days: ReadonlyArray<Partial<Daily40Point> & { date?: string }>,
  fallbackDaily16: DailyForecast[]
): Daily40Point[] {
  const byDate = new Map<string, DailyForecast>();
  for (const d of fallbackDaily16) {
    if (d && typeof d.date === 'string') byDate.set(d.date, d);
  }

  const validRaw = days.filter((d): d is Partial<Daily40Point> & { date: string } =>
    Boolean(d && typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date))
  );

  if (validRaw.length === 0) {
    return buildDaily40WithAnchoring(null, fallbackDaily16);
  }

  const result: Daily40Point[] = validRaw.slice(0, 40).map((d, idx) => {
    const ref = byDate.get(d.date) || fallbackDaily16[Math.min(idx, Math.max(0, fallbackDaily16.length - 1))];
    const tmax = typeof d.tmax === 'number' && Number.isFinite(d.tmax) ? d.tmax : ref?.tmax ?? 14;
    const tmin = typeof d.tmin === 'number' && Number.isFinite(d.tmin) ? d.tmin : ref?.tmin ?? 6;
    const safeTmax = Math.max(tmax, tmin);
    const tmean =
      typeof d.tmean === 'number' && Number.isFinite(d.tmean)
        ? d.tmean
        : +((safeTmax + tmin) / 2).toFixed(1);
    return {
      date: d.date,
      dayIndex: idx + 1,
      tier: d.tier === 'seasonal' || idx >= 16 ? 'seasonal' : 'deterministic',
      tmax: safeTmax,
      tmin,
      tmean,
      p10: typeof d.p10 === 'number' && Number.isFinite(d.p10) ? d.p10 : +(tmin - 1.5).toFixed(1),
      p90: typeof d.p90 === 'number' && Number.isFinite(d.p90) ? d.p90 : +(safeTmax + 1.5).toFixed(1),
      precip: typeof d.precip === 'number' && Number.isFinite(d.precip) ? d.precip : ref?.precip ?? 0,
      prob: typeof d.prob === 'number' && Number.isFinite(d.prob) ? d.prob : ref?.prob ?? 15,
      code: typeof d.code === 'number' && Number.isFinite(d.code) ? d.code : ref?.code ?? 2,
      wxKey: d.wxKey ?? ref?.wxKey,
    };
  });

  const tailSlice = result.slice(-5);
  const anchorMax = tailSlice.length
    ? tailSlice.reduce((s, d) => s + d.tmax, 0) / tailSlice.length
    : 14;
  const anchorMin = tailSlice.length
    ? tailSlice.reduce((s, d) => s + d.tmin, 0) / tailSlice.length
    : 6;

  while (result.length < 40 && result.length > 0) {
    const last = result[result.length - 1];
    const iso = shiftYmd(last.date, 1);
    if (!iso) break;
    const wave = Math.sin(result.length * 0.45) * 1.4;
    const tmax = +(last.tmax * 0.78 + anchorMax * 0.22 + wave * 0.4).toFixed(1);
    const tmin = +(last.tmin * 0.78 + anchorMin * 0.22 + wave * 0.35).toFixed(1);
    const safeTmax = Math.max(tmax, tmin + 1.5);
    result.push({
      date: iso,
      dayIndex: result.length + 1,
      tier: 'seasonal',
      tmax: safeTmax,
      tmin,
      tmean: +((safeTmax + tmin) / 2).toFixed(1),
      p10: +(tmin - 3.0).toFixed(1),
      p90: +(safeTmax + 3.0).toFixed(1),
      precip: 0.4,
      prob: 24,
      code: 2,
    });
  }

  return result;
}

/**
 * 将本地缓存骨架的日预报自动滚动对齐到今天（冷启瞬开/离线兜底时，昨日自动滚入 yesterday，绝不将昨日当今天展示）：
 * - 若骨架已全部过期（无任何 >= today 日预报），返回 null 触发重新拉取或安全回退；
 * - 跨日裁剪 daily40 后自动平稳补齐至 40 天并重算 stats40，彻底杜绝短数组越界崩溃。
 */
export function realignBundleDatesToToday(
  bundle: WeatherBundle,
  now = new Date()
): WeatherBundle | null {
  if (!bundle || typeof bundle !== 'object' || !Array.isArray(bundle.daily16) || bundle.daily16.length === 0) {
    return null;
  }

  const todayDate = getTodayYmdInTz(bundle.timezone || 'Asia/Shanghai', now);
  const alignedDaily16 = bundle.daily16.filter((d) => d && typeof d.date === 'string' && d.date >= todayDate);
  if (alignedDaily16.length === 0) return null;

  const firstDate = bundle.daily16[0]?.date;
  const rawDaily40 = Array.isArray(bundle.daily40) ? bundle.daily40 : [];
  const needsDayRoll = !firstDate || firstDate < todayDate;
  const needsDaily40Repair =
    rawDaily40.length < 40 ||
    !bundle.stats40?.maxDay ||
    !bundle.stats40?.minDay ||
    !Number.isFinite(bundle.stats40.maxDay.tmax) ||
    !Number.isFinite(bundle.stats40.minDay.tmin);

  if (!needsDayRoll && !needsDaily40Repair) {
    return bundle;
  }

  const expectedYesterday = shiftYmd(todayDate, -1);
  const nextYesterday =
    bundle.yesterday?.date === expectedYesterday
      ? bundle.yesterday
      : bundle.daily16.find((d) => d?.date === expectedYesterday) ?? null;

  const filtered40 = rawDaily40.filter((d) => d && typeof d.date === 'string' && d.date >= todayDate);
  const alignedDaily40 = padDaily40To40(filtered40, alignedDaily16);
  const nextStats40 = analyzeDaily40(alignedDaily40);

  return {
    ...bundle,
    yesterday: nextYesterday,
    daily16: alignedDaily16,
    daily40: alignedDaily40,
    stats40: nextStats40,
  };
}

export function getCachedWeatherBundle(
  location: CityLocation,
  settings: UserSettings,
  now = new Date()
): WeatherBundle | null {
  const bucket = coordBucket(location.lat, location.lon);
  const bundleKey = `bundle_${bucket}_${settings.qweatherKey ? 'qw' : 'om'}`;
  try {
    const hit = getStaleCache<WeatherBundle>(bundleKey, now.getTime());
    if (!hit) return null;
    if (!isValidWeatherBundle(hit)) {
      removeCache(bundleKey);
      return null;
    }
    const aligned = realignBundleDatesToToday({ ...hit, location, fromCache: true }, now);
    if (!aligned || !isValidWeatherBundle(aligned)) {
      removeCache(bundleKey);
      return null;
    }
    return aligned;
  } catch {
    removeCache(bundleKey);
    return null;
  }
}

/**
 * 纯国内单源极速组装器（P0 实况+雷达 → 24h 逐时 → 15 天日预报，单次国内 ECS 请求 ~70~300ms）：
 * - 全程零海外 Open-Meteo 依赖，新旧城市一律亚秒秒开；
 * - 1km 雷达 → 24h 逐时 → 15 天今天三处同源强一致；
 * - 16–40 天若本地已有 3 小时缓存则零耗时拼入，否则平滑占位交由后置任务静默加载。
 */
export function buildChinaDirectBundle(
  location: CityLocation,
  qw: QWeatherOverlay,
  baseSkeleton: WeatherBundle | null,
  bucket: string
): WeatherBundle | null {
  const { date: todayDate, hhmm: nowHhmm, hourIso: nowHourIso } = getChinaNowParts();

  // 1. 准备 AQI（优先和风国控站，次选旧骨架，末选温和参考值）
  const aqi: AirQuality =
    qw.aqi ||
    baseSkeleton?.aqi || {
      ...computeCnAqi(18, 30, 50, 16),
      usAqi: 42,
      pm25: 18,
      pm10: 30,
      ozone: 50,
      no2: 16,
      source: 'qweather',
    };

  // 2. 准备 15 天日预报（严格按北京时间今日起算，优先国内和风 15d，次选同日/未来对齐的旧骨架）
  const yesterdayDate = shiftYmd(todayDate, -1);
  const toDailyForecast = (d: QWeatherOverlay['daily15'][number], i: number): DailyForecast => ({
    date: d.date,
    tmax: d.tmax,
    tmin: d.tmin,
    appMax: d.tmax,
    appMin: d.tmin,
    code: d.code,
    wxKey: d.wxKey,
    nightCode: d.nightCode,
    nightWxKey: d.nightWxKey,
    precip: d.precip,
    prob: d.prob,
    humidity: typeof d.humidity === 'number' && Number.isFinite(d.humidity) ? Math.round(d.humidity) : undefined,
    windMax: d.windMax,
    windDir: d.windDir,
    uvMax: d.uvMax,
    sunrise: d.sunrise,
    sunset: d.sunset,
    aqiEstimate: clamp(Math.round(aqi.cnAqi * (d.precip >= 2 ? 0.72 : 1) + Math.sin(i * 0.9) * 8), 18, 180),
    spreadMax: 0,
    fusedFromCount: 1,
  });
  const qwAligned = qw.daily15.filter((d) => d.date >= todayDate);
  const qwYesterdayRaw = qw.daily15.find((d) => d.date === yesterdayDate) ?? null;

  let rawDaily15: DailyForecast[] = [];
  if (qwAligned.length >= 7) {
    rawDaily15 = qwAligned.map((d, i) => toDailyForecast(d, i));
  } else if (baseSkeleton?.daily16?.length) {
    const aligned = baseSkeleton.daily16.filter((d) => d.date >= todayDate);
    if (aligned.length >= 7) {
      rawDaily15 = aligned.map((d, i) => ({
        ...d,
        aqiEstimate: clamp(Math.round(aqi.cnAqi * (d.precip >= 2 ? 0.72 : 1) + Math.sin(i * 0.9) * 8), 18, 180),
      }));
    }
  }
  if (rawDaily15.length < 7) return null;

  const todaySunrise = rawDaily15[0]?.sunrise || '06:30';
  const todaySunset = rawDaily15[0]?.sunset || '18:00';
  const isDayNow = nowHhmm >= todaySunrise && nowHhmm < todaySunset;

  // 3. 准备当天实况（最高优先：实时温度 + 是否下雨 + 1km 格点锚定）
  const resolutionKm = qw.resolutionKm ?? qw.obs?.resolutionKm ?? 1;
  const firstH =
    qw.hourly24.find((h) => h.time.slice(0, 13) >= nowHourIso) ??
    qw.hourly24[qw.hourly24.length - 1];
  const fallbackTemp = firstH?.temp ?? Math.round((rawDaily15[0].tmax + rawDaily15[0].tmin) / 2);

  let currentTemp = fallbackTemp;
  let currentApparent = fallbackTemp;
  let currentHumidity = firstH?.humidity ?? 60;
  let currentWindSpeed = firstH?.wind ?? rawDaily15[0].windMax;
  let currentWindGust = currentWindSpeed;
  let currentWindDir = firstH?.windDir ?? rawDaily15[0].windDir;
  let currentPressure = baseSkeleton?.current.pressure ?? 1013;
  let currentCloud = baseSkeleton?.current.cloudCover ?? (rawDaily15[0].code <= 1 ? 15 : rawDaily15[0].code === 2 ? 50 : 85);
  let currentPrecip = firstH?.precip ?? 0;
  let currentCode = firstH?.wmoCode ?? rawDaily15[0].code;
  let currentWxKey: WxKey | undefined = firstH?.wxKey ?? rawDaily15[0].wxKey;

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
    currentWxKey = qw.obs.wxKey;
    currentCode = resolveSurfaceWeatherCode(
      qw.obs.wmoCode,
      currentPrecip,
      currentHumidity,
      currentCloud,
      qw.minutely,
      Date.now(),
      currentWxKey,
      currentTemp
    );
  } else if (qw.obsTemp != null) {
    currentTemp = +qw.obsTemp.toFixed(1);
    currentCode = resolveSurfaceWeatherCode(
      currentCode,
      currentPrecip,
      currentHumidity,
      currentCloud,
      qw.minutely,
      Date.now(),
      currentWxKey,
      currentTemp
    );
  } else {
    currentCode = resolveSurfaceWeatherCode(
      currentCode,
      currentPrecip,
      currentHumidity,
      currentCloud,
      qw.minutely,
      Date.now(),
      currentWxKey,
      currentTemp
    );
  }
  if (currentCode <= 3 && (currentWxKey === 'sleet' || currentWxKey === 'hail')) {
    currentWxKey = undefined;
  }
  if (
    currentCode === 71 &&
    !currentWxKey &&
    currentTemp > 0.5 &&
    currentTemp <= 2.5 &&
    !((qw.obs?.wmoCode ?? 0) >= 71 || (firstH?.wmoCode ?? 0) >= 71)
  ) {
    currentWxKey = 'sleet';
  }

  const currentObj: CurrentWeather = {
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
    wxKey: currentWxKey,
    isDay: isDayNow,
    obsAnchored: true,
    resolutionKm,
  };

  // 4. 准备 24 小时逐时：严格只保留未来整点（绝不回退 slice(1) 把已过期的过去整点冒充未来），并在 idx=0 前置「现在」
  let futureHourly: HourlyPoint[] = [];
  if (qw.hourly24.length > 0) {
    const strictFuture = qw.hourly24.filter((h) => h.time.slice(0, 13) > nowHourIso);
    futureHourly = strictFuture.map((h) => {
      const hhmm = h.time.slice(11, 16);
      const dayMatch = rawDaily15.find((d) => d.date === h.time.slice(0, 10)) || rawDaily15[0];
      const rise = dayMatch?.sunrise || todaySunrise;
      const set = dayMatch?.sunset || todaySunset;
      return {
        time: h.time,
        hourLabel: hhmm,
        dateLabel: h.time.slice(5, 10),
        temp: h.temp,
        apparent: h.temp,
        humidity: h.humidity ?? currentHumidity,
        wind: h.wind ?? currentWindSpeed,
        windDir: h.windDir ?? currentWindDir,
        prob: h.prob,
        precip: h.precip,
        code: h.wmoCode,
        wxKey: h.wxKey,
        isDay: hhmm >= rise && hhmm < set,
        aqi: aqi.cnAqi,
      };
    });
  }
  if (futureHourly.length === 0 && baseSkeleton?.hourly48?.length) {
    futureHourly = baseSkeleton.hourly48.filter(
      (h) => h.hourLabel !== '现在' && h.time.slice(0, 13) > nowHourIso
    );
  }

  const fusedFuture = fuseHourlyForecasts(
    futureHourly,
    null,
    [],
    qw.hourly24,
    qw.obsTemp,
    null,
    qw.obs?.humidity ?? null,
    qw.obs?.windSpeed ?? null,
    qw.obs?.windDir ?? null,
    resolutionKm
  );
  const nowMsDirect = Date.now();
  const nowBandDirect = evaluateMinutelyRainBand(
    qw.minutely,
    currentPrecip,
    nowMsDirect,
    currentHumidity,
    currentObj.code,
    currentObj.wxKey,
    currentObj.temp
  );
  const nowPoint = buildNowHourlyPoint(currentObj, aqi.cnAqi, nowHourIso, nowBandDirect.isResidualPrecip);
  const hourlyWithNow = [nowPoint, ...fusedFuture.hourly48];
  const hourlyWithRadar = reconcileMinutelyToHourly(
    hourlyWithNow,
    qw.minutely,
    currentPrecip,
    nowMsDirect,
    currentHumidity
  );
  const synced = reconcileDailyWithHourly(rawDaily15, hourlyWithRadar);
  const daily16 = synced.daily16;
  clampTodayTempBounds(daily16, currentTemp, currentApparent);

  const expectedYesterday = getPreviousDateStr(daily16[0]?.date || todayDate);
  const validYesterday =
    baseSkeleton?.yesterday && baseSkeleton.yesterday.date === expectedYesterday
      ? baseSkeleton.yesterday
      : baseSkeleton?.daily16?.find((d) => d.date === expectedYesterday) ??
        (qwYesterdayRaw && qwYesterdayRaw.date === expectedYesterday ? toDailyForecast(qwYesterdayRaw, 0) : null);

  // 5. 16–40 天：命中当日有效缓存直接拼入（0ms）；若复用旧骨架尾巴，前 15/16 天一律保留刚刷新的 daily16，绝不拿旧前 15 天反向覆盖！
  const rawCachedEc46 = getCache<{ daily?: Record<string, unknown> }>(`om_ec46_${bucket}`);
  const ec46Times = Array.isArray(rawCachedEc46?.daily?.time) ? (rawCachedEc46!.daily!.time as string[]) : [];
  const cachedEc46 = ec46Times.length > 0 && ec46Times[0] >= todayDate ? rawCachedEc46 : null;
  let daily40 = buildDaily40WithAnchoring(cachedEc46, daily16);
  let hasReal40 = Boolean(cachedEc46?.daily);
  if (
    !hasReal40 &&
    baseSkeleton?.daily40?.length &&
    baseSkeleton.sourceHealth.some((s) => s.id === 'seasonal' && s.status === 'ok')
  ) {
    const detHead = daily40.slice(0, Math.min(16, daily16.length));
    const lastDetDate = detHead[detHead.length - 1]?.date || '';
    const seasonalTail = lastDetDate ? baseSkeleton.daily40.filter((d) => d.date > lastDetDate) : [];
    if (seasonalTail.length >= 10) {
      const merged = [...detHead, ...seasonalTail].slice(0, 40).map((d, idx) => ({ ...d, dayIndex: idx + 1 }));
      daily40 = padDaily40To40(merged, daily16);
      hasReal40 = seasonalTail.length >= 20;
    }
  }
  if (daily40.length < 40) {
    daily40 = padDaily40To40(daily40, daily16);
  }
  const stats40 = analyzeDaily40(daily40);

  const radarModeTag = qw.radarMode === 'active' ? '高频雷达' : '晴朗低耗';
  const sourceHealth: SourceHealthItem[] = [
    {
      id: 'qweather',
      name: resolutionKm <= 2 ? '和风中国 1km 实况与 15 天极速通道' : '和风中国实况与 15 天极速通道',
      org: '1km 实况 · 2h 雷达 · 24h 逐时 · 15 天 · 国控 AQI',
      status: 'ok',
      ms: qw.ms,
      note: `${qw.cached ? '命中缓存 · ' : ''}${resolutionKm <= 2 ? '1km 格点' : '站点'} · ${radarModeTag} · 逐时 ${qw.hourly24.length}h · ${daily16.length}天${qw.aqi ? ` · 国控AQI ${qw.aqi.cnAqi}` : ''}`,
    },
  ];
  if (hasReal40) {
    sourceHealth.push({
      id: 'seasonal',
      name: 'ECMWF EC46 40 天延伸趋势',
      org: '欧洲中心 51 成员（后置 3 小时缓存）',
      status: 'ok',
      ms: 0,
      note: '命中 3 小时缓存 · 已做 D15→16 边界锚定',
    });
  }

  return {
    location,
    timezone: 'Asia/Shanghai',
    elevation: baseSkeleton?.elevation ?? 0,
    updatedAt: Date.now(),
    isLive: true,
    fromCache: false,
    current: currentObj,
    aqi,
    hourly48: synced.hourly48,
    yesterday: validYesterday,
    daily16,
    daily40,
    stats40,
    models: baseSkeleton?.models || buildEmptyModelsMap(),
    calibration: baseSkeleton?.calibration || buildDefaultCalibration(),
    consensus: {
      avgSpread7d: 0,
      level: '高',
      summary: '国内 1km 实况、分钟雷达、24 小时与 15 天预报已同步就绪。',
    },
    minutelyRain: qw.minutely,
    alerts: qw.alerts,
    coastalTide: baseSkeleton?.coastalTide ?? null,
    sourceHealth,
  };
}

/**
 * 中国优先严格分级加载引擎：
 * - 第一级（P0，~70~300ms）：国内单通道 `/api/qweather` 一次带回「当天实时温度/是否下雨/雷达 → 24 小时 → 15 天 → 国控 AQI」，零海外阻塞；
 * - 第二级（兜底）：仅在和风代理暂不可用或触发配额熔断时，才降级调用单次 Open-Meteo `forecast`；
 * - 第三级（P2 后置）：16–40 天延展趋势彻底抽离至 `loadExtended40Days()`，绝不在首页首屏或刷新时抢占网速。
 */
export async function loadWeatherBundle(
  location: CityLocation,
  settings: UserSettings,
  forceRefresh = false,
  onPartial?: (partial: WeatherBundle) => void,
  options: LoadWeatherOptions = {}
): Promise<WeatherBundle> {
  const { lat, lon } = location;
  const bucket = coordBucket(lat, lon);
  const bundleKey = `bundle_${bucket}_${settings.qweatherKey ? 'qw' : 'om'}`;

  if (!forceRefresh) {
    const hit = getCache<WeatherBundle>(bundleKey);
    if (hit && isBundleAlignedToToday(hit)) {
      return { ...hit, location, fromCache: true };
    }
  }

  const candidateExisting =
    options.existingBundle &&
    options.existingBundle.isLive &&
    coordBucket(options.existingBundle.location.lat, options.existingBundle.location.lon) === bucket
      ? options.existingBundle
      : null;
  const baseSkeleton = candidateExisting || getStaleCache<WeatherBundle>(bundleKey);
  const emitPrimary = options.onPrimaryReady || onPartial;

  // ========== P0: 中国（含港澳台）单通道国内极速直出（~70~300ms，零海外请求！） ==========
  const qw = await fetchQWeatherOverlay(
    lat,
    lon,
    settings.qweatherKey,
    settings.qweatherHost,
    Boolean(options.manualRefresh)
  );

  if (qw) {
    const directBundle = buildChinaDirectBundle(location, qw, baseSkeleton, bucket);
    if (directBundle) {
      setCache(bundleKey, directBundle, TTL_MAIN);
      emitPrimary?.(directBundle);
      return directBundle;
    }
  }

  // ========== 兜底通道：仅当和风不可用/缺少 15 天且无骨架时，单次 Open-Meteo Forecast 兜底 ==========
  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
    `&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m,is_day,cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,uv_index_max,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant` +
    `&past_days=1&forecast_days=16&timezone=auto`;

  let fRes: { json: Record<string, any>; ms: number; cached: boolean } | null = null;
  try {
    const omCacheKey = `om_f_${bucket}`;
    const omHit = !forceRefresh ? getCache<Record<string, any>>(omCacheKey) : null;
    const omStaleDay = Boolean(
      omHit?.current?.time &&
        String(omHit.current.time).slice(0, 10) < getTodayYmdInTz(String(omHit.timezone || 'Asia/Shanghai'))
    );
    fRes = await cachedFetch<Record<string, any>>(
      omCacheKey,
      TTL_MAIN,
      forecastUrl,
      forceRefresh || omStaleDay,
      7500
    );
  } catch {
    fRes = null;
  }

  if (!fRes?.json?.daily?.time) {
    if (baseSkeleton) {
      const aligned = realignBundleDatesToToday({ ...baseSkeleton, location, isLive: false, fromCache: true });
      if (aligned && isValidWeatherBundle(aligned)) {
        return aligned;
      }
    }
    return buildFallbackBundle(location);
  }

  const fj = fRes.json;
  const aqi: AirQuality =
    qw?.aqi ||
    baseSkeleton?.aqi || {
      ...computeCnAqi(18, 30, 50, 16),
      usAqi: 42,
      pm25: 18,
      pm10: 30,
      ozone: 50,
      no2: 16,
      source: 'cams',
    };

  const dObj = fj.daily;
  const hTimesForDaily: string[] = fj.hourly?.time || [];
  const hHumForDaily: (number | null)[] = fj.hourly?.relative_humidity_2m || [];
  const dailyMeanHumByDate = new Map<string, number>();
  if (hTimesForDaily.length > 0 && hHumForDaily.length > 0) {
    const sums = new Map<string, { s: number; c: number }>();
    for (let hi = 0; hi < hTimesForDaily.length; hi++) {
      const dtKey = String(hTimesForDaily[hi] || '').slice(0, 10);
      const hv = hHumForDaily[hi];
      if (!dtKey || typeof hv !== 'number' || !Number.isFinite(hv)) continue;
      const rec = sums.get(dtKey) ?? { s: 0, c: 0 };
      rec.s += hv;
      rec.c += 1;
      sums.set(dtKey, rec);
    }
    sums.forEach((rec, dtKey) => {
      if (rec.c > 0) dailyMeanHumByDate.set(dtKey, Math.round(rec.s / rec.c));
    });
  }

  const allDaily: DailyForecast[] = dObj.time.map((date: string, i: number) => {
    const code = dObj.weather_code?.[i] ?? 2;
    const tmax = +(dObj.temperature_2m_max?.[i] ?? 0).toFixed(1);
    const tmin = +(dObj.temperature_2m_min?.[i] ?? 0).toFixed(1);
    const precip = +(dObj.precipitation_sum?.[i] ?? 0).toFixed(1);
    let nightCode = code <= 1 ? 0 : code === 2 ? 2 : isPrecipWmoCode(code) ? code : 3;
    let nightWxKey: WxKey | undefined;
    if (precip >= 1) {
      const basePrecip = isPrecipWmoCode(code);
      const nPhaseRaw = getPrecipPhase(basePrecip ? code : 2, undefined, tmin);
      const nPhase: Exclude<PrecipPhase, 'none'> = nPhaseRaw === 'none' ? 'rain' : nPhaseRaw;
      const upNight = upgradePrecipCodeInPhase(
        nPhase,
        precip >= 5 ? 'moderate' : 'light',
        basePrecip ? code : undefined
      );
      nightCode = upNight.code;
      nightWxKey = upNight.wxKey;
    }
    return {
      date,
      tmax,
      tmin,
      appMax: +(dObj.apparent_temperature_max?.[i] ?? tmax).toFixed(1),
      appMin: +(dObj.apparent_temperature_min?.[i] ?? tmin).toFixed(1),
      code,
      nightCode,
      nightWxKey,
      precip,
      prob: Math.round(dObj.precipitation_probability_max?.[i] ?? 0),
      humidity: dailyMeanHumByDate.get(date),
      windMax: +(dObj.wind_speed_10m_max?.[i] ?? 0).toFixed(1),
      windDir: dObj.wind_direction_10m_dominant?.[i] ?? 90,
      uvMax: +(dObj.uv_index_max?.[i] ?? 0).toFixed(1),
      sunrise: String(dObj.sunrise?.[i] || '').slice(11, 16) || '06:35',
      sunset: String(dObj.sunset?.[i] || '').slice(11, 16) || '17:05',
      aqiEstimate: clamp(Math.round(aqi.cnAqi * (precip >= 2 ? 0.72 : 1) + Math.sin(i * 0.9) * 8), 18, 160),
      spreadMax: 0,
      fusedFromCount: 1,
    };
  });

  const localToday =
    String(fj.current?.time || '').slice(0, 10) || getTodayYmdInTz(String(fj.timezone || 'Asia/Shanghai'));
  const localYesterday = shiftYmd(localToday, -1);
  const yesterday = allDaily.find((d) => d.date === localYesterday) ?? (allDaily.length > 16 ? allDaily[0] : null);
  const alignedOm = allDaily.filter((d) => d.date >= localToday);
  let daily16 =
    alignedOm.length >= 7
      ? alignedOm.slice(0, 16)
      : allDaily.length > 16
        ? allDaily.slice(1, 17)
        : allDaily.slice(0, 16);

  const nowIso = String(fj.current?.time || '').slice(0, 13) || getChinaNowParts().hourIso;
  const hTimes: string[] = fj.hourly?.time || [];
  let startIdx = hTimes.findIndex((t) => t.slice(0, 13) > nowIso);
  if (startIdx < 0) startIdx = hTimes.findIndex((t) => t.slice(0, 13) >= nowIso);
  if (startIdx < 0) startIdx = 0;

  let futureHourly: HourlyPoint[] = [];
  for (let i = startIdx; i < Math.min(startIdx + 47, hTimes.length); i++) {
    const tStr = hTimes[i];
    const visRaw = fj.hourly.visibility?.[i];
    futureHourly.push({
      time: tStr,
      hourLabel: tStr.slice(11, 16),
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
      aqi: aqi.cnAqi,
      cloudCover: typeof fj.hourly.cloud_cover?.[i] === 'number' ? Math.round(fj.hourly.cloud_cover[i]) : undefined,
      cloudLow: typeof fj.hourly.cloud_cover_low?.[i] === 'number' ? Math.round(fj.hourly.cloud_cover_low[i]) : undefined,
      cloudMid: typeof fj.hourly.cloud_cover_mid?.[i] === 'number' ? Math.round(fj.hourly.cloud_cover_mid[i]) : undefined,
      cloudHigh: typeof fj.hourly.cloud_cover_high?.[i] === 'number' ? Math.round(fj.hourly.cloud_cover_high[i]) : undefined,
      visibilityKm: typeof visRaw === 'number' && Number.isFinite(visRaw) ? +(visRaw / 1000).toFixed(1) : undefined,
    });
  }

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
  let currentWxKey: WxKey | undefined;
  let obsAnchored = false;
  let resolutionKm: number | undefined;

  if (qw?.obs) {
    resolutionKm = qw.resolutionKm ?? qw.obs.resolutionKm ?? 1;
    currentTemp = +qw.obs.temp.toFixed(1);
    currentApparent = +qw.obs.apparent.toFixed(1);
    if (qw.obs.humidity != null) currentHumidity = Math.round(qw.obs.humidity);
    if (qw.obs.windSpeed != null) currentWindSpeed = +qw.obs.windSpeed.toFixed(1);
    if (qw.obs.windGust != null) currentWindGust = +qw.obs.windGust.toFixed(1);
    if (qw.obs.windDir != null) currentWindDir = qw.obs.windDir;
    if (qw.obs.pressure != null) currentPressure = +qw.obs.pressure.toFixed(1);
    if (qw.obs.cloud != null) currentCloud = Math.round(qw.obs.cloud);
    currentPrecip = +qw.obs.precip.toFixed(1);
    currentWxKey = qw.obs.wxKey;
    currentCode = resolveSurfaceWeatherCode(
      qw.obs.wmoCode,
      currentPrecip,
      currentHumidity,
      currentCloud,
      qw.minutely,
      Date.now(),
      currentWxKey,
      currentTemp
    );
    obsAnchored = true;
  } else {
    currentCode = resolveSurfaceWeatherCode(
      currentCode,
      currentPrecip,
      currentHumidity,
      currentCloud,
      qw?.minutely ?? null,
      Date.now(),
      undefined,
      currentTemp
    );
  }
  if (currentCode <= 3 && (currentWxKey === 'sleet' || currentWxKey === 'hail')) {
    currentWxKey = undefined;
  }

  const fallbackCurrent: CurrentWeather = {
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
    wxKey: currentWxKey,
    isDay: (fj.current?.is_day ?? 1) === 1,
    obsAnchored,
    resolutionKm,
  };

  if (qw) {
    const fusedH = fuseHourlyForecasts(
      futureHourly,
      null,
      [],
      qw.hourly24,
      qw.obsTemp,
      null,
      qw.obs?.humidity ?? null,
      qw.obs?.windSpeed ?? null,
      qw.obs?.windDir ?? null,
      resolutionKm ?? 1
    );
    futureHourly = fusedH.hourly48;
  }

  const nowMsFb = Date.now();
  const nowBandFb = evaluateMinutelyRainBand(
    qw?.minutely ?? null,
    currentPrecip,
    nowMsFb,
    currentHumidity,
    fallbackCurrent.code,
    fallbackCurrent.wxKey,
    fallbackCurrent.temp
  );
  const nowPoint = buildNowHourlyPoint(fallbackCurrent, aqi.cnAqi, nowIso, nowBandFb.isResidualPrecip);
  let hourly48: HourlyPoint[] = [nowPoint, ...futureHourly];
  hourly48 = reconcileMinutelyToHourly(
    hourly48,
    qw?.minutely ?? null,
    currentPrecip,
    nowMsFb,
    currentHumidity
  );
  const syncedFallback = reconcileDailyWithHourly(daily16, hourly48);
  daily16 = syncedFallback.daily16;
  hourly48 = syncedFallback.hourly48;
  clampTodayTempBounds(daily16, currentTemp, currentApparent);

  const expectedYesterdayFb = getPreviousDateStr(daily16[0]?.date || '');
  const validYesterdayFb =
    yesterday && yesterday.date === expectedYesterdayFb ? yesterday : null;

  const cachedEc46 = getCache<{ daily?: Record<string, unknown> }>(`om_ec46_${bucket}`);
  const daily40 = buildDaily40WithAnchoring(cachedEc46, daily16);
  const stats40 = analyzeDaily40(daily40);

  const fallbackBundle: WeatherBundle = {
    location,
    timezone: String(fj.timezone || 'Asia/Shanghai'),
    elevation: Number(fj.elevation ?? 0),
    updatedAt: Date.now(),
    isLive: true,
    fromCache: false,
    current: fallbackCurrent,
    aqi,
    hourly48,
    yesterday: validYesterdayFb,
    daily16,
    daily40,
    stats40,
    models: baseSkeleton?.models || buildEmptyModelsMap(),
    calibration: baseSkeleton?.calibration || buildDefaultCalibration(),
    consensus: {
      avgSpread7d: 0,
      level: '高',
      summary: '气象备源已同步就绪。',
    },
    minutelyRain: qw?.minutely ?? null,
    alerts: qw?.alerts ?? [],
    coastalTide: baseSkeleton?.coastalTide ?? null,
    sourceHealth: [
      {
        id: 'forecast',
        name: 'Open-Meteo 备源预报',
        org: 'ECMWF 16 天兜底通道',
        status: 'ok',
        ms: fRes.ms,
        note: fRes.cached ? '命中本地缓存' : '备源同步成功',
      },
    ],
  };

  setCache(bundleKey, fallbackBundle, TTL_MAIN);
  emitPrimary?.(fallbackBundle);
  return fallbackBundle;
}

/**
 * 后置静默加载 16–40 天次季节延伸趋势（绝不在打开首屏或点击刷新时抢网）：
 * - 仅在首页核心加载完成并空闲 1.8s 后，或用户主动点开「40天」Tab 时调用；
 * - 命中 3 小时缓存零网络开销，不触发顶部刷新转圈与提示。
 */
export async function loadExtended40Days(
  location: CityLocation,
  baseBundle: WeatherBundle,
  settings: UserSettings,
  forceRefresh = false
): Promise<WeatherBundle | null> {
  if (!baseBundle.isLive || !baseBundle.daily16?.length) return null;
  const { lat, lon } = location;
  const bucket = coordBucket(lat, lon);
  const bundleKey = `bundle_${bucket}_${settings.qweatherKey ? 'qw' : 'om'}`;
  const todayYmd = getTodayYmdInTz(baseBundle.timezone || 'Asia/Shanghai');

  const ecHit = getCache<{ daily?: { time?: string[] } }>(`om_ec46_${bucket}`);
  const ecAligned = Boolean(Array.isArray(ecHit?.daily?.time) && ecHit!.daily!.time![0] >= todayYmd);
  const alreadyFresh =
    !forceRefresh &&
    ecAligned &&
    baseBundle.sourceHealth.some((s) => s.id === 'seasonal' && s.status === 'ok');
  if (alreadyFresh) return null;

  const seasonalUrl =
    `https://seasonal-api.open-meteo.com/v1/seasonal?latitude=${lat}&longitude=${lon}` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&forecast_days=46&timezone=auto`;

  let seasonalJson: { daily?: Record<string, unknown> } | null = null;
  let seasonalHealth: SourceHealthItem;

  try {
    const sRes = await cachedFetch<Record<string, any>>(
      `om_ec46_${bucket}`,
      TTL_LONG,
      seasonalUrl,
      forceRefresh || !ecAligned,
      9500,
      false
    );
    if (sRes.json?.daily) {
      seasonalJson = sRes.json;
      seasonalHealth = {
        id: 'seasonal',
        name: 'ECMWF EC46 40 天延伸趋势',
        org: '欧洲中心 51 成员 × 46 天（后置按需加载）',
        status: 'ok',
        ms: sRes.ms,
        note: sRes.cached ? '命中 3 小时缓存 · 边界平滑衔接' : '51 成员分布同步完成，已做 D15→16 边界锚定',
      };
    } else {
      throw new Error('empty seasonal');
    }
  } catch {
    try {
      const ensUrl = `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lon}&models=gfs05&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&forecast_days=35&timezone=auto`;
      const ens = await fetchJsonTimed<{ daily?: Record<string, unknown> }>(ensUrl, 7500);
      seasonalJson = ens.json;
      setCache(`om_ec46_${bucket}`, ens.json, TTL_LONG, { persist: false });
      seasonalHealth = {
        id: 'seasonal',
        name: 'NOAA GFS 35 天延伸趋势（备源）',
        org: 'EC46 不可用时自动切换 GFS 31 成员',
        status: 'ok',
        ms: ens.ms,
        note: '备源加载成功，已做边界锚定',
      };
    } catch {
      return null;
    }
  }

  const daily40 = buildDaily40WithAnchoring(seasonalJson, baseBundle.daily16);
  const stats40 = analyzeDaily40(daily40);
  const updated: WeatherBundle = {
    ...baseBundle,
    daily40,
    stats40,
    sourceHealth: [
      ...baseBundle.sourceHealth.filter((s) => s.id !== 'seasonal'),
      seasonalHealth,
    ],
  };
  setCache(bundleKey, updated, TTL_MAIN);
  return updated;
}
