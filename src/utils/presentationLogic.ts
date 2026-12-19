import { getPrecipPhase, isPrecipWmoCode } from '../constants/weather';
import type {
  AirQuality,
  CoolingEvent,
  CurrentWeather,
  Daily40Point,
  DailyForecast,
  WeatherStats40,
} from '../types/weather';

/** 统一 40 天判降水门槛（曲线水滴、统计、日历模式三处同源） */
export function isRainDay40(d: Daily40Point): boolean {
  return d.tier === 'deterministic' ? d.precip >= 1.0 || d.prob >= 55 : d.prob >= 45 || d.precip >= 1.2;
}

/**
 * 首屏中腰悬浮通知槽位裁决（最多同屏 2 条通知，且关闭晚霞开关时绝不静默吞掉寒潮/变天横幅 P1-06）
 */
export function computeHomeFloatingBanners(params: {
  isPendingLive: boolean;
  isVisibleSlide: boolean;
  hasImpendingRain: boolean;
  isRainDismissed: boolean;
  showSunGlowSetting: boolean;
  hasSunHeroAlert: boolean;
  isSunDismissed: boolean;
}): {
  showRainBanner: boolean;
  showSunBanner: boolean;
  showChangeBanner: boolean;
} {
  const showRainBanner = Boolean(
    !params.isPendingLive &&
      params.isVisibleSlide &&
      params.hasImpendingRain &&
      !params.isRainDismissed
  );
  const showSunBanner = Boolean(
    !params.isPendingLive &&
      params.isVisibleSlide &&
      params.showSunGlowSetting &&
      params.hasSunHeroAlert &&
      !params.isSunDismissed
  );
  const showChangeBanner = !params.isPendingLive && !(showRainBanner && showSunBanner);
  return { showRainBanner, showSunBanner, showChangeBanner };
}

/**
 * 40 天日历「降温」紫色角标集合：100% 消费 stats40.coolingEvents 单一真相源（P1-04），
 * 严禁私设单日跌幅阈值导致顶部写「温度平稳 / 0次降温」下方却出现多枚降温角标。
 */
export function buildDay40CoolingDateSet(
  daily40: ReadonlyArray<Pick<Daily40Point, 'date'>>,
  coolingEvents: ReadonlyArray<CoolingEvent>
): Set<string> {
  const set = new Set<string>();
  if (!daily40.length || !coolingEvents.length) return set;
  for (const ev of coolingEvents) {
    for (const d of daily40) {
      if (d.date >= ev.startDate && d.date <= ev.endDate) {
        set.add(d.date);
      }
    }
  }
  return set;
}

export interface DropCallout {
  idx: number;
  temp: number;
  label: string;
  accent: string;
}

/**
 * 40 天温度曲线核心降温骤降节点标注（P2-02）：
 * 降幅与到达温度严格在同一条序列（tmean 均温主线；若均温平稳但最高温骤降则锚定 tmax 线）上同源计算，
 * 杜绝拿最高温跌幅拼均温终点造成算术矛盾。
 */
export function detectKeyDropCallouts(
  days: ReadonlyArray<Daily40Point>,
  maxIdx: number,
  minIdx: number
): DropCallout[] {
  const result: DropCallout[] = [];
  if (days.length < 16) return result;

  let peakMeanIdx = 0;
  let peakMean = days[0].tmean;
  let bestMeanDrop = 0;
  let meanDropEndIdx = -1;

  for (let i = 1; i < Math.min(16, days.length); i++) {
    if (days[i].tmean > peakMean && bestMeanDrop < 3.5) {
      peakMean = days[i].tmean;
      peakMeanIdx = i;
    }
    const dropFromPeak = peakMean - days[i].tmean;
    if (dropFromPeak >= 3.8 && dropFromPeak > bestMeanDrop) {
      bestMeanDrop = dropFromPeak;
      meanDropEndIdx = i;
    } else if (bestMeanDrop >= 3.8 && days[i].tmean > days[i - 1].tmean + 0.6) {
      break;
    }
  }

  if (meanDropEndIdx > peakMeanIdx && bestMeanDrop >= 3.8) {
    const startMeanRounded = Math.round(days[peakMeanIdx].tmean);
    const arriveMean = Math.round(days[meanDropEndIdx].tmean);
    const dropDeg = Math.max(4, startMeanRounded - arriveMean);
    result.push({
      idx: meanDropEndIdx,
      temp: days[meanDropEndIdx].tmean,
      label: `降${dropDeg}°→${arriveMean}°`,
      accent: '#2B6787',
    });
  } else {
    let peakMaxIdx = 0;
    let peakHigh = days[0].tmax;
    let bestMaxDrop = 0;
    let maxDropEndIdx = -1;
    for (let i = 1; i < Math.min(16, days.length); i++) {
      if (days[i].tmax > peakHigh && bestMaxDrop < 4) {
        peakHigh = days[i].tmax;
        peakMaxIdx = i;
      }
      const dropFromPeak = peakHigh - days[i].tmax;
      if (dropFromPeak >= 5.0 && dropFromPeak > bestMaxDrop) {
        bestMaxDrop = dropFromPeak;
        maxDropEndIdx = i;
      } else if (bestMaxDrop >= 5.0 && days[i].tmax > days[i - 1].tmax + 0.6) {
        break;
      }
    }
    if (maxDropEndIdx > peakMaxIdx && bestMaxDrop >= 5.0) {
      const startMaxRounded = Math.round(days[peakMaxIdx].tmax);
      const arriveMax = Math.round(days[maxDropEndIdx].tmax);
      const dropDeg = Math.max(5, startMaxRounded - arriveMax);
      result.push({
        idx: maxDropEndIdx,
        temp: days[maxDropEndIdx].tmax,
        label: `高降${dropDeg}°→${arriveMax}°`,
        accent: '#2B6787',
      });
    }
  }

  const pivotIdx = Math.min(15, days.length - 1);
  const nearExisting = result.some((r) => Math.abs(r.idx - pivotIdx) < 4);
  const nearExtreme = Math.abs(pivotIdx - maxIdx) < 3 || Math.abs(pivotIdx - minIdx) < 3;
  if (!nearExisting && !nearExtreme) {
    const prevRefMean = result.length ? days[result[0].idx].tmean : days[0].tmean;
    const curMean = Math.round(days[pivotIdx].tmean);
    const diff = Math.round(prevRefMean) - curMean;
    result.push({
      idx: pivotIdx,
      temp: days[pivotIdx].tmean,
      label: diff >= 4 ? `再降${diff}°·${curMean}°` : `转折 ${curMean}°`,
      accent: '#4F6C82',
    });
  }

  return result;
}

/**
 * 40 天与多源页、分享海报统一相态/降水统计文案（P1-03）
 */
export function resolve40dPrecipSummary(
  daily40: ReadonlyArray<Daily40Point>,
  stats40: WeatherStats40
): {
  isAllSnow: boolean;
  hasWinterPrecip: boolean;
  homeDaysLabel: string;
  streakShortLabel: string;
  streakOngoingLabel: string;
  streakLongestLabel: string;
  totalDaysShareLabel: string;
} {
  const wetDays = daily40.filter(isRainDay40);
  const phases = wetDays.map((d) => getPrecipPhase(d.code, d.wxKey, d.tmean));
  const snowCount = phases.filter((p) => p === 'snow').length;
  const winterCount = phases.filter((p) => p === 'snow' || p === 'sleet' || p === 'freezing_rain').length;
  const isAllSnow = wetDays.length > 0 && snowCount === wetDays.length;
  const hasWinterPrecip = winterCount > 0;

  const homeDaysLabel = isAllSnow ? `${stats40.rainDays}天雪` : `${stats40.rainDays}天降水`;
  const totalDaysShareLabel = isAllSnow
    ? `共 ${stats40.rainDays} 天有雪`
    : hasWinterPrecip
      ? `共 ${stats40.rainDays} 天降水`
      : `共 ${stats40.rainDays} 天有雨`;

  let streakAllSnow = false;
  let streakHasWinter = false;
  const lr = stats40.longestRain;
  if (lr) {
    const sIdx = daily40.findIndex((d) => d.date === lr.startDate);
    const slice = sIdx >= 0 ? daily40.slice(sIdx, sIdx + lr.length) : wetDays;
    const sPhases = slice.map((d) => getPrecipPhase(d.code, d.wxKey, d.tmean));
    const sSnow = sPhases.filter((p) => p === 'snow').length;
    const sWinter = sPhases.filter((p) => p === 'snow' || p === 'sleet' || p === 'freezing_rain').length;
    streakAllSnow = slice.length > 0 && sSnow === slice.length;
    streakHasWinter = sWinter > 0;
  }

  const len = lr?.length ?? 0;
  const streakShortLabel = !lr
    ? '近期少雨雪'
    : streakAllSnow
      ? `连雪 ${len} 天`
      : streakHasWinter
        ? `雨雪 ${len} 天`
        : `连雨 ${len} 天`;
  const streakOngoingLabel = streakAllSnow
    ? `连续降雪 ${len} 天`
    : streakHasWinter
      ? `连续雨雪 ${len} 天`
      : `连续下雨 ${len} 天`;
  const streakLongestLabel = streakAllSnow
    ? `最长连雪 ${len} 天`
    : streakHasWinter
      ? `最长雨雪 ${len} 天`
      : `最长连雨 ${len} 天`;

  return {
    isAllSnow,
    hasWinterPrecip,
    homeDaysLabel,
    streakShortLabel,
    streakOngoingLabel,
    streakLongestLabel,
    totalDaysShareLabel,
  };
}

function parseHmMinutes(hhmm: string): number {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function getCurrentMinutesInTz(timezone: string | undefined, now: Date): number {
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(now);
      const hh = Number(parts.find((p) => p.type === 'hour')?.value);
      const mm = Number(parts.find((p) => p.type === 'minute')?.value);
      if (Number.isFinite(hh) && Number.isFinite(mm)) {
        return hh * 60 + mm;
      }
    } catch {
      // fall through to local clock
    }
  }
  return now.getHours() * 60 + now.getMinutes();
}

/**
 * 日照弧线倒计时与进度计算（P2-06）：
 * - 严格按城市目标时区 bundle.timezone 取当前分钟数；
 * - 日出前 < 60 分钟显示「距日出X分」（绝不出现「距日出0时」），满小时显示「距日出X时Y分」（整点「距日出X时」）；
 * - 日落前 < 60 分钟显示「剩X分」，满小时显示「剩X时Y分」。
 */
export function computeSunArcStatus(params: {
  sunrise: string;
  sunset: string;
  timezone?: string;
  now?: Date;
}): {
  riseMin: number;
  setMin: number;
  nowMin: number;
  progress: number;
  isSunUp: boolean;
  remainLabel: string;
} {
  const riseMin = parseHmMinutes(params.sunrise);
  const setMin = parseHmMinutes(params.sunset);
  const nowMin = getCurrentMinutesInTz(params.timezone, params.now ?? new Date());

  const totalDaylight = Math.max(1, setMin - riseMin);
  const progress = Math.max(0, Math.min(1, (nowMin - riseMin) / totalDaylight));
  const isSunUp = nowMin >= riseMin && nowMin <= setMin;

  let remainLabel = '已日落';
  if (isSunUp) {
    const remainMin = Math.max(0, setMin - nowMin);
    const hrs = Math.floor(remainMin / 60);
    const mins = remainMin % 60;
    remainLabel = hrs <= 0 ? `剩${mins}分` : mins === 0 ? `剩${hrs}时` : `剩${hrs}时${mins}分`;
  } else if (nowMin < riseMin) {
    const diff = Math.max(1, riseMin - nowMin);
    const hrs = Math.floor(diff / 60);
    const mins = diff % 60;
    remainLabel = hrs <= 0 ? `距日出${mins}分` : mins === 0 ? `距日出${hrs}时` : `距日出${hrs}时${mins}分`;
  }

  return { riseMin, setMin, nowMin, progress, isSunUp, remainLabel };
}

export type DressKind = 'down' | 'tee' | 'layer' | 'jacket';
export type GearArtMode = 'clear' | 'rain' | 'snow';

/**
 * 生活指数四格纯函数裁决（P2-08）：
 * - 雪 / 雨夹雪 / 冻雨时雨具格切换防雪防冻防滑提示与冰雪插画态；
 * - 降雪 / 雨夹雪 / 冻雨 / 雷暴冰雹 / 浓雾冻雾 / 霾与沙尘天气强制判「宜室内运动」。
 */
export function evaluateLifestyleIndices(input: {
  current: Pick<CurrentWeather, 'temp' | 'windSpeed' | 'precip' | 'code' | 'wxKey'>;
  aqi: Pick<AirQuality, 'cnAqi'>;
  today: Pick<DailyForecast, 'tmax' | 'tmin' | 'prob' | 'precip' | 'code' | 'wxKey'>;
  tomorrow?: Pick<DailyForecast, 'precip'>;
}): {
  dress: { kind: DressKind; label: string };
  gearMode: GearArtMode;
  umbrellaLabel: string;
  isGoodDry: boolean;
  dryLabel: string;
  isGoodOutdoor: boolean;
  sportLabel: string;
} {
  const { current, aqi, today } = input;
  const tomorrow = input.tomorrow ?? today;

  const dress: { kind: DressKind; label: string } =
    today.tmin <= 4
      ? { kind: 'down', label: '穿羽绒服' }
      : today.tmax >= 26
        ? { kind: 'tee', label: '短袖防晒' }
        : today.tmax >= 20
          ? { kind: 'layer', label: '薄外套叠穿' }
          : { kind: 'jacket', label: '加件外套' };

  const curPhase = getPrecipPhase(current.code, current.wxKey, current.temp);
  const todayPhase = getPrecipPhase(today.code, today.wxKey, (today.tmax + today.tmin) / 2);
  const todayHasPrecipSignal =
    today.prob >= 30 || today.precip >= 0.5 || isPrecipWmoCode(today.code, today.wxKey);

  const isFreezingNowOrToday =
    curPhase === 'freezing_rain' || (todayHasPrecipSignal && todayPhase === 'freezing_rain');
  const isSnowOrSleetNowOrToday =
    curPhase === 'snow' ||
    curPhase === 'sleet' ||
    (todayHasPrecipSignal && (todayPhase === 'snow' || todayPhase === 'sleet'));

  let gearMode: GearArtMode = 'clear';
  let umbrellaLabel = '免带伞';
  if (isFreezingNowOrToday) {
    gearMode = 'snow';
    umbrellaLabel = '防冻防滑';
  } else if (isSnowOrSleetNowOrToday) {
    gearMode = 'snow';
    umbrellaLabel =
      curPhase === 'snow' || curPhase === 'sleet' || today.prob >= 55 || today.precip >= 1.0
        ? '防雪防滑'
        : '备伞防雪';
  } else if (today.prob >= 55 || today.precip >= 1.0 || curPhase === 'rain' || curPhase === 'hail') {
    gearMode = 'rain';
    umbrellaLabel = '记得带伞';
  } else if (today.prob >= 30) {
    gearMode = 'rain';
    umbrellaLabel = '备把折伞';
  }

  const hasLowVisHazard =
    current.code === 45 ||
    current.code === 48 ||
    today.code === 45 ||
    today.code === 48 ||
    current.wxKey === 'haze' ||
    current.wxKey === 'dust' ||
    current.wxKey === 'sandstorm' ||
    today.wxKey === 'haze' ||
    today.wxKey === 'dust' ||
    today.wxKey === 'sandstorm';

  const isGoodDry =
    gearMode === 'clear' &&
    !hasLowVisHazard &&
    !isPrecipWmoCode(today.code, today.wxKey) &&
    today.precip < 0.5 &&
    tomorrow.precip < 0.5 &&
    today.prob < 35;
  const dryLabel = isGoodDry ? '宜晾晒' : '不宜晾晒';

  const hasSevereWeatherHazard =
    isFreezingNowOrToday ||
    isSnowOrSleetNowOrToday ||
    hasLowVisHazard ||
    curPhase === 'hail' ||
    todayPhase === 'hail' ||
    current.code >= 95 ||
    today.code >= 95 ||
    isPrecipWmoCode(current.code, current.wxKey);

  const isGoodOutdoor =
    !hasSevereWeatherHazard &&
    aqi.cnAqi <= 100 &&
    today.precip < 2 &&
    current.precip < 0.5 &&
    current.windSpeed < 28;
  const sportLabel = isGoodOutdoor ? '宜户外运动' : '宜室内运动';

  return {
    dress,
    gearMode,
    umbrellaLabel,
    isGoodDry,
    dryLabel,
    isGoodOutdoor,
    sportLabel,
  };
}
