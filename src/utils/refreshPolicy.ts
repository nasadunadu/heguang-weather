import { isPrecipWmoCode } from '../constants/weather';
import { evaluateMinutelyRainBand } from '../services/weatherEvents';
import type { WeatherBundle } from '../types/weather';

/** 客户端主气象包本地缓存鲜活时长：3 分钟（对齐服务端 3m 1km 实况与活跃雷达） */
export const CLIENT_TTL_MAIN_MS = 3 * 60 * 1000;

/** 非强制请求内存免刷锁：45 秒 */
export const CLIENT_NON_FORCE_LOCK_MS = 45 * 1000;

/** 后台/锁屏/失焦切回前台单城自动唤醒冷却：30 秒（跨北京时间自然日仍无视冷却立即强刷） */
export const CLIENT_RESUME_COOLDOWN_MS = 30 * 1000;

/** 前台唤醒后静默预热左右相邻城市的延迟：1.5 秒 */
export const CLIENT_RESUME_NEIGHBOR_DELAY_MS = 1500;

/** 连续无用户交互自动休眠前台静默轮询的上限：2 小时（防止桌面挂机整夜空刷配额） */
export const CLIENT_IDLE_SLEEP_MS = 2 * 60 * 60 * 1000;

/** 前台可见态静默轮询：高关注雨雪/回波/预警态 3 分钟 */
export const CLIENT_FAST_POLL_MS = 3 * 60 * 1000;

/** 前台可见态静默轮询：晴好常态 10 分钟 */
export const CLIENT_CALM_POLL_MS = 10 * 60 * 1000;

export interface ForegroundPollContext {
  visible: boolean;
  nowMs: number;
  lastInteractionMs: number;
  bundle: WeatherBundle | null | undefined;
}

/**
 * 判定当前城市气象包是否处于高关注降水/预警态（需要 3 分钟高频静默推进雷达与实况）：
 * 1. 实况正在降水（precip > 0 或雨/雪/雷/冰雹天气码）或分钟雷达存在回波/降水/余雨态；
 * 2. 近 3 小时逐时预报（含当前槽位及未来 3 个整点）含雨雪点；
 * 3. 存在尚未过期的有效官方气象预警。
 */
export function isActiveWeatherForFastPoll(
  bundle: WeatherBundle | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!bundle) return false;

  const cur = bundle.current;
  if (cur) {
    if (Number(cur.precip) > 0) return true;
    if (isPrecipWmoCode(cur.code, cur.wxKey)) return true;
  }

  if (bundle.minutelyRain) {
    const band = evaluateMinutelyRainBand(
      bundle.minutelyRain,
      cur?.precip ?? 0,
      nowMs,
      cur?.humidity ?? 75,
      cur?.code ?? 0,
      cur?.wxKey,
      cur?.temp
    );
    if (
      band.isSurfaceRainingNow ||
      band.isHighConfidenceBand ||
      band.hasWeakEchoOnly ||
      band.isResidualPrecip ||
      band.maxMm > 0
    ) {
      return true;
    }
  }

  if (Array.isArray(bundle.hourly48) && bundle.hourly48.length > 0) {
    const nearWindow = bundle.hourly48.slice(0, 4);
    for (const h of nearWindow) {
      if (!h) continue;
      if (Number(h.precip) > 0 || isPrecipWmoCode(h.code, h.wxKey)) {
        return true;
      }
    }
  }

  if (Array.isArray(bundle.alerts) && bundle.alerts.length > 0) {
    for (const alert of bundle.alerts) {
      if (!alert) continue;
      if (!alert.expireTime) return true;
      const expMs = Date.parse(alert.expireTime);
      if (!Number.isFinite(expMs) || expMs > nowMs) {
        return true;
      }
    }
  }

  return false;
}

/**
 * 计算前台可见态静默轮询目标间隔：
 * - 页面不可见、无有效气象包或连续 2 小时无用户交互：返回 null（彻底停表零请求）；
 * - 高关注雨雪/回波/预警态：3 分钟；
 * - 晴好常态：10 分钟。
 */
export function resolveForegroundPollIntervalMs({
  visible,
  nowMs,
  lastInteractionMs,
  bundle,
}: ForegroundPollContext): number | null {
  if (!visible || !bundle) return null;
  if (!Number.isFinite(nowMs) || !Number.isFinite(lastInteractionMs)) return null;
  if (nowMs - lastInteractionMs >= CLIENT_IDLE_SLEEP_MS) return null;
  return isActiveWeatherForFastPoll(bundle, nowMs) ? CLIENT_FAST_POLL_MS : CLIENT_CALM_POLL_MS;
}
