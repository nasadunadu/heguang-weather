import { ChevronDown, ChevronUp, Radar, Snowflake, Umbrella } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getPrecipPhase } from '../../constants/weather';
import { evaluateMinutelyRainBand } from '../../services/weatherEvents';
import type { CurrentWeather, HourlyPoint, MinutelyRainData, PrecipPhase } from '../../types/weather';
import { windSpeedToLevel } from '../../utils/format';

interface MinutelyRadarCardProps {
  locationName: string;
  elevation: number;
  current: CurrentWeather;
  hourly48: HourlyPoint[];
  minutely: MinutelyRainData;
  nowMs?: number;
  forceExpandSignal?: number;
  highlighted?: boolean;
}

function classifyPrecip5m(mm5: number, phase: PrecipPhase): { label: string; barColor: string } {
  if (mm5 <= 0) return { label: '无降水', barColor: 'bg-[var(--accent-celadon)]/18 dark:bg-[#76B8C7]/16' };
  const isSnow = phase === 'snow';
  const isSleet = phase === 'sleet';
  const isFreeze = phase === 'freezing_rain';
  if (mm5 < 0.08) {
    return {
      label: isSnow ? '微雪' : isSleet ? '微雨雪' : isFreeze ? '微冻雨' : '微雨',
      barColor: 'bg-[#7db5c4] dark:bg-[#4F8E9E]',
    };
  }
  if (mm5 < 0.25) {
    return {
      label: isSnow ? '小雪' : isSleet ? '雨夹雪' : isFreeze ? '冻雨' : '小雨',
      barColor: 'bg-[var(--accent-celadon)] dark:bg-[#6FB3C3]',
    };
  }
  if (mm5 < 0.7) {
    return {
      label: isSnow ? '中雪' : isSleet ? '雨夹雪' : isFreeze ? '强冻雨' : '中雨',
      barColor: 'bg-[#2a7394] dark:bg-[#9AD3E0]',
    };
  }
  return {
    label: isSnow ? '大雪' : isSleet ? '强雨雪' : isFreeze ? '强冻雨' : '大雨',
    barColor: 'bg-[var(--accent-terracotta)] dark:bg-[#E4976E]',
  };
}

function formatFxClock(fxTime: string, idx: number): string {
  if (idx === 0) return '现在';
  const m = fxTime.match(/T(\d{2}:\d{2})/);
  return m ? m[1] : `+${idx * 5}分`;
}

export function MinutelyRadarCard({
  elevation,
  current,
  hourly48,
  minutely,
  nowMs = Date.now(),
  forceExpandSignal = 0,
  highlighted = false,
}: MinutelyRadarCardProps) {
  const band = useMemo(
    () =>
      evaluateMinutelyRainBand(
        minutely,
        current.precip,
        nowMs,
        current.humidity,
        current.code,
        current.wxKey,
        current.temp
      ),
    [minutely, current.precip, nowMs, current.humidity, current.code, current.wxKey, current.temp]
  );
  const points = useMemo(() => band.activePts.map((item) => item.p), [band.activePts]);
  const hasRain = band.isHighConfidenceBand;
  const hasWeakEcho = band.hasWeakEchoOnly;
  const cardPhase = useMemo(
    () =>
      band.phase !== 'none'
        ? band.phase
        : getPrecipPhase(current.code, current.wxKey, current.temp),
    [band.phase, current.code, current.wxKey, current.temp]
  );
  const isSnowLikePhase =
    cardPhase === 'snow' || cardPhase === 'sleet' || cardPhase === 'freezing_rain';
  const [expanded, setExpanded] = useState<boolean>(hasRain);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const prevHasRainRef = useRef<boolean>(hasRain);

  useEffect(() => {
    if (!prevHasRainRef.current && hasRain) {
      setExpanded(true);
    }
    prevHasRainRef.current = hasRain;
  }, [hasRain]);

  useEffect(() => {
    if (forceExpandSignal > 0) {
      setExpanded(true);
    }
  }, [forceExpandSignal]);

  // 与顶部播报、24h 逐时共享同一 evaluateMinutelyRainBand 判定口径，核心结论前置（无冗长前缀、绝不截断「无降雨」）
  const analysis = useMemo(() => {
    const maxMm = band.maxMm;

    // 若 2h 无高置信雨带，按真实整点时间戳与当前墙钟差值检查未来 2–6 小时是否有高确定降水（绝不用下标冒充小时差）
    let laterRainHour: number | null = null;
    if (!hasRain) {
      for (let i = 1; i < Math.min(8, hourly48.length); i++) {
        const h = hourly48[i];
        if (h.precip >= 0.8 || h.prob >= 80) {
          const parsedMs = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(h.time)
            ? Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(h.time) ? h.time : `${h.time.slice(0, 16)}+08:00`)
            : NaN;
          const diffHours = Number.isFinite(parsedMs)
            ? Math.max(1, Math.round((parsedMs - nowMs) / 3600000))
            : i;
          if (diffHours >= 2 && diffHours <= 6) {
            laterRainHour = diffHours;
            break;
          }
        }
      }
    }

    if (band.isResidualPrecip) {
      const residualTitle =
        cardPhase === 'snow'
          ? '实况监测零星余雪 · 雷达无回波'
          : cardPhase === 'sleet'
            ? '实况监测微弱雨雪 · 雷达无回波'
            : cardPhase === 'freezing_rain'
              ? '实况监测微弱冻雨 · 雷达无回波'
              : '实况监测微弱余雨 · 雷达无回波';
      return {
        maxMm,
        headline: residualTitle,
        advice: laterRainHour
          ? `未来两小时无明显回波 · 约 ${laterRainHour} 小时后降水再起`
          : '未来两小时雷达无明显降水回波',
      };
    }

    if (!hasRain || band.onsetIdx < 0) {
      const curPhase = getPrecipPhase(current.code, current.wxKey, current.temp);
      if (curPhase !== 'none') {
        const lightNoun =
          curPhase === 'snow'
            ? '飘雪'
            : curPhase === 'sleet'
              ? '雨雪'
              : curPhase === 'freezing_rain'
                ? '冻雨'
                : '细雨';
        return {
          maxMm,
          headline: `当前有零星${lightNoun} · 雷达回波较弱`,
          advice: laterRainHour
            ? `${lightNoun}低于雷达阈值 · 约 ${laterRainHour} 小时后降水增强`
            : `${lightNoun}低于雷达回波阈值，体感偶有零星飘落`,
        };
      }
      return {
        maxMm,
        headline: hasWeakEcho ? '暂未降水 · 周边零星云团' : '2小时内无降水',
        advice: hasWeakEcho
          ? `局地变化快，点看 5 分钟雷达${laterRainHour ? ` · 约 ${laterRainHour} 小时后有降水` : ''}`
          : laterRainHour
            ? `约 ${laterRainHour} 小时后有降水可能`
            : '',
      };
    }

    const onsetLabel = band.rainWord;
    const liveStartMin = band.remainMin;
    const liveStopMin = band.stopRemainMin;
    const gearTip = isSnowLikePhase ? '注意防滑保暖' : '建议带伞';
    const steadyNoun = cardPhase === 'snow' ? '降雪' : '降水';

    if (band.isSteadyLocalRain) {
      return {
        maxMm,
        headline: `正在下${onsetLabel}`,
        advice: band.stopClock
          ? `预计 ${band.stopClock} 前后渐停 · ${gearTip}`
          : `1km 实况持续${steadyNoun} · ${gearTip}`,
      };
    }

    if (band.isNearby1kmRaining || liveStartMin <= 1) {
      return {
        maxMm,
        headline: `附近 1km 有${onsetLabel}`,
        advice: band.stopClock
          ? `约 ${band.stopClock} 渐弱 · 局地随时波及`
          : `局地${steadyNoun}随时波及 · ${gearTip}`,
      };
    }

    if (band.stopIdx > band.onsetIdx && liveStopMin > liveStartMin) {
      const durMin = Math.max(5, liveStopMin - liveStartMin);
      return {
        maxMm,
        headline: `约 ${liveStartMin} 分钟后有${onsetLabel}`,
        advice: `预计持续 ${durMin} 分 · 云团随时有变`,
      };
    }

    return {
      maxMm,
      headline: `约 ${liveStartMin} 分钟后有${onsetLabel}`,
      advice: '1km 雷达追踪，云团随时有变',
    };
  }, [band, cardPhase, current.code, current.temp, current.wxKey, hasRain, hasWeakEcho, hourly48, isSnowLikePhase, nowMs]);

  const activePoint = selectedIdx !== null ? points[selectedIdx] : null;
  const scaleMax = Math.max(0.45, analysis.maxMm * 1.15);
  const gridLabel = `${minutely.gridKm ?? current.resolutionKm ?? 1}km 格点`;
  const modeText = minutely.radarMode === 'active' ? '云雨高频扫描' : '晴朗低耗按需';
  const isOpen = expanded;

  return (
    <section
      className={`paper-card overflow-hidden rounded-2xl transition-all duration-300 ${
        hasRain ? 'border-l-4 border-l-[var(--accent-celadon)]' : ''
      } ${highlighted ? 'ring-2 ring-[var(--accent-celadon)]/65 shadow-md' : ''}`}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between gap-2.5 px-4 py-3 text-left transition active:bg-[var(--bg-card-soft)]"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {hasRain ? (
            isSnowLikePhase ? (
              <Snowflake className="h-4 w-4 shrink-0 text-[var(--accent-celadon)]" aria-hidden="true" />
            ) : (
              <Umbrella className="h-4 w-4 shrink-0 text-[var(--accent-celadon)]" aria-hidden="true" />
            )
          ) : (
            <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center" aria-hidden="true">
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--accent-celadon)]" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold leading-snug text-[var(--ink-primary)]">
              {analysis.headline}
            </div>
            {analysis.advice && (
              <div className="mt-0.5 text-[13px] leading-snug text-[var(--ink-secondary)]">
                {analysis.advice}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="rounded-full bg-[var(--accent-celadon-soft)] px-2.5 py-0.5 text-[12.5px] font-medium text-[var(--accent-celadon)]">
            {hasRain ? '1km 雷达' : gridLabel}
          </span>
          {isOpen ? (
            <ChevronUp className="h-4 w-4 text-[var(--ink-tertiary)]" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--ink-tertiary)]" aria-hidden="true" />
          )}
        </div>
      </button>

      {isOpen && (
        <div className="border-t border-[var(--border-hairline)] px-4 pt-3 pb-3.5">
          {/* 2 小时 5 分钟级 24 柱降水雷达走势图 */}
          <div className="mb-1.5 flex items-center justify-between text-[13px] text-[var(--ink-secondary)]">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--ink-primary)]">
              <Radar className="h-3.5 w-3.5 text-[var(--accent-celadon)]" aria-hidden="true" />
              <span>未来 2 小时 1km 雷达（每 5 分钟）</span>
            </span>
            <span className="tabular-nums text-[var(--accent-celadon)]">
              {activePoint && selectedIdx !== null
                ? `${formatFxClock(activePoint.fxTime, selectedIdx)} · ${classifyPrecip5m(activePoint.precip, cardPhase).label}${activePoint.precip > 0 ? ` ${activePoint.precip.toFixed(2)}mm` : ''}`
                : analysis.maxMm > 0
                  ? `峰值 ${analysis.maxMm.toFixed(2)}mm/5分`
                  : '无回波'}
            </span>
          </div>

          <div className="paper-card-soft relative mt-2 h-14 rounded-xl px-2 pt-2 pb-1.5">
            {/* 极淡小雨/中雨参考虚线 */}
            {hasRain && (
              <div
                className="pointer-events-none absolute right-2 left-2 border-t border-dashed border-[var(--accent-celadon)]/25 dark:border-[#76B8C7]/30"
                style={{ bottom: `${Math.min(82, (0.25 / scaleMax) * 100)}%` }}
                aria-hidden="true"
              />
            )}
            <div className="flex h-full items-end gap-[3px]">
              {points.map((pt, idx) => {
                const pct = pt.precip > 0 ? Math.max(18, Math.min(100, (pt.precip / scaleMax) * 100)) : 8;
                const { barColor } = classifyPrecip5m(pt.precip, cardPhase);
                const isSel = selectedIdx === idx;
                return (
                  <button
                    key={pt.fxTime || idx}
                    type="button"
                    onClick={() => setSelectedIdx(isSel ? null : idx)}
                    aria-label={`${formatFxClock(pt.fxTime, idx)} 降水 ${pt.precip} 毫米`}
                    className="group flex h-full flex-1 items-end focus:outline-none"
                  >
                    <span
                      className={`block w-full rounded-t-sm transition-all ${barColor} ${
                        isSel ? 'ring-2 ring-[var(--ink-primary)]/40' : 'opacity-90 group-hover:opacity-100'
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-1.5 flex justify-between px-0.5 text-[12px] tabular-nums text-[var(--ink-muted)]">
            <span>现在</span>
            <span>+30分</span>
            <span>+1小时</span>
            <span>+1.5小时</span>
            <span>+2小时</span>
          </div>

          {/* 1km 小区格点微气候四项实测 */}
          <div className="paper-card-soft mt-3 grid grid-cols-4 gap-2 rounded-xl px-2.5 py-2.5 text-center">
            <div>
              <div className="text-[12px] text-[var(--ink-muted)]">格点实温</div>
              <div className="mt-0.5 text-[14.5px] font-semibold tabular-nums text-[var(--ink-primary)]">
                {current.temp.toFixed(1)}°
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[var(--ink-muted)]">精细体感</div>
              <div className="mt-0.5 text-[14.5px] font-semibold tabular-nums text-[var(--ink-primary)]">
                {current.apparent.toFixed(1)}°
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[var(--ink-muted)]">局地阵风</div>
              <div className="mt-0.5 text-[14.5px] font-semibold tabular-nums text-[var(--ink-primary)]">
                {windSpeedToLevel(current.windGust)}级
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[var(--ink-muted)]">点位海拔</div>
              <div className="mt-0.5 text-[14.5px] font-semibold tabular-nums text-[var(--ink-primary)]">
                {Math.round(elevation)}m
              </div>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between text-[12.5px] text-[var(--ink-muted)]">
            <span>{band.summary}</span>
            <span className="shrink-0">{modeText}</span>
          </div>
        </div>
      )}
    </section>
  );
}
