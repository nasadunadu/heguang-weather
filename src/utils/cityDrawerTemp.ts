import type { CitySnapshot } from '../services/cityStorage';
import { isBundleAlignedToToday } from '../services/weatherApi';
import type { WeatherBundle, WxKey } from '../types/weather';
import { getTodayYmdInTz } from './format';

/** 抽屉城市卡片允许将本地快照/缓存实况作为「当前实时温度」展示的最长保鲜上限：3 小时 */
export const CITY_DRAWER_LIVE_MAX_AGE_MS = 3 * 60 * 60 * 1000;

export interface CityDrawerTempDisplay {
  /** 是否拥有未跨自然日且未超保鲜上限的当前实时温度 */
  hasLiveTemp: boolean;
  /** 当前有效实时温度（四舍五入整数）；过期或缺失时严格为 null */
  liveTemp: number | null;
  /** 抽屉右侧主展示文案：有效实况为 "12°C"，过期但有今日对齐预报为 "4°~12°"，全无时为 "--°" */
  displayText: string;
  /** 已对齐至目标时区今日的预报高低温区间（若存在） */
  forecastRange: { tmin: number; tmax: number; code: number; wxKey?: WxKey } | null;
  /** 天气图标代码（无实况且无今日对齐预报时为 null） */
  code: number | null;
  /** 扩展天象键（雨夹雪/霾/浮尘/沙尘暴/雷雨冰雹） */
  wxKey?: WxKey;
  /** 昼夜图标态（回退今日预报区间时固定取日间态 true） */
  isDay: boolean;
}

/**
 * 校验单条实况采集毫秒时间在 nowMs 时刻是否仍可作为当前实时温度展示：
 * 1. 采集时间合法，距 nowMs 不超过 maxLiveAgeMs（默认 3 小时，容忍 1 分钟以内本机时钟微偏）；
 * 2. 未跨北京时间自然日分界，且未跨城市所属时区自然日分界。
 */
export function isDrawerLiveTimestampFresh(
  updatedAtMs: number | null | undefined,
  nowMs = Date.now(),
  maxLiveAgeMs = CITY_DRAWER_LIVE_MAX_AGE_MS,
  cityTimeZone = 'Asia/Shanghai'
): boolean {
  if (typeof updatedAtMs !== 'number' || !Number.isFinite(updatedAtMs) || updatedAtMs <= 0) {
    return false;
  }
  if (!Number.isFinite(nowMs)) return false;
  const ageMs = nowMs - updatedAtMs;
  if (ageMs < -60_000 || ageMs > maxLiveAgeMs) {
    return false;
  }
  const updatedDate = new Date(updatedAtMs);
  const nowDate = new Date(nowMs);
  if (getTodayYmdInTz('Asia/Shanghai', updatedDate) !== getTodayYmdInTz('Asia/Shanghai', nowDate)) {
    return false;
  }
  if (
    cityTimeZone &&
    cityTimeZone !== 'Asia/Shanghai' &&
    getTodayYmdInTz(cityTimeZone, updatedDate) !== getTodayYmdInTz(cityTimeZone, nowDate)
  ) {
    return false;
  }
  return true;
}

/**
 * 裁决抽屉城市卡片的温度与天象展示态（纯函数，支持注入 nowMs 单测）：
 * - 实况未超 3 小时且未跨自然日：展示当前实时温度（如 "12°C"）；
 * - 实况已超 3 小时或跨自然日：严禁把旧实况伪装成当前温度；若有已对齐至今日的日预报则回退展示今日高低温区间（如 "4°~12°"），否则展示占位 "--°"。
 */
export function resolveCityDrawerTempDisplay({
  bundle,
  snapshot,
  nowMs = Date.now(),
  maxLiveAgeMs = CITY_DRAWER_LIVE_MAX_AGE_MS,
}: {
  bundle?: WeatherBundle | null;
  snapshot?: CitySnapshot | null;
  nowMs?: number;
  maxLiveAgeMs?: number;
}): CityDrawerTempDisplay {
  const tz = bundle?.timezone || 'Asia/Shanghai';
  const nowDate = new Date(nowMs);
  const todayYmd = getTodayYmdInTz(tz, nowDate);

  const d0 = bundle?.isLive && isBundleAlignedToToday(bundle, nowDate) ? bundle.daily16?.[0] : undefined;
  const forecastRange =
    d0 && d0.date === todayYmd && Number.isFinite(d0.tmin) && Number.isFinite(d0.tmax)
      ? {
          tmin: Math.round(d0.tmin),
          tmax: Math.round(d0.tmax),
          code: d0.code,
          wxKey: d0.wxKey,
        }
      : null;

  const bundleLiveOk = Boolean(
    bundle?.isLive &&
      Number.isFinite(bundle.current?.temp) &&
      isBundleAlignedToToday(bundle, nowDate) &&
      isDrawerLiveTimestampFresh(bundle.updatedAt, nowMs, maxLiveAgeMs, tz)
  );
  const snapLiveOk = Boolean(
    snapshot &&
      Number.isFinite(snapshot.temp) &&
      isDrawerLiveTimestampFresh(snapshot.updatedAt, nowMs, maxLiveAgeMs, tz)
  );

  if (bundleLiveOk || snapLiveOk) {
    const useSnap =
      snapLiveOk && (!bundleLiveOk || (snapshot!.updatedAt ?? 0) > (bundle!.updatedAt ?? 0));
    const liveTemp = useSnap ? Math.round(snapshot!.temp) : Math.round(bundle!.current.temp);
    const code = useSnap ? snapshot!.code : bundle!.current.code;
    const wxKey = useSnap ? snapshot!.wxKey : bundle!.current.wxKey;
    const isDay = useSnap ? snapshot!.isDay : bundle!.current.isDay;
    return {
      hasLiveTemp: true,
      liveTemp,
      displayText: `${liveTemp}°C`,
      forecastRange,
      code,
      wxKey,
      isDay,
    };
  }

  if (forecastRange) {
    return {
      hasLiveTemp: false,
      liveTemp: null,
      displayText: `${forecastRange.tmin}°~${forecastRange.tmax}°`,
      forecastRange,
      code: forecastRange.code,
      wxKey: forecastRange.wxKey,
      isDay: true,
    };
  }

  return {
    hasLiveTemp: false,
    liveTemp: null,
    displayText: '--°',
    forecastRange: null,
    code: null,
    isDay: true,
  };
}
