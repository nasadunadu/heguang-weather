import { ChevronDown, ChevronUp, Radar, Umbrella } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { CurrentWeather, HourlyPoint, MinutelyRainData } from '../../types/weather';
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

function extractSpotShortName(name: string): string {
  const parts = name.split('·').map((s) => s.trim()).filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 1] : name.trim();
}

function classifyRain5m(mm5: number): { label: string; barColor: string } {
  if (mm5 <= 0) return { label: '无降水', barColor: 'bg-[var(--accent-celadon)]/18' };
  if (mm5 < 0.08) return { label: '微雨', barColor: 'bg-[#7db5c4]' };
  if (mm5 < 0.25) return { label: '小雨', barColor: 'bg-[var(--accent-celadon)]' };
  if (mm5 < 0.7) return { label: '中雨', barColor: 'bg-[#2a7394]' };
  return { label: '大雨', barColor: 'bg-[var(--accent-terracotta)]' };
}

function formatFxClock(fxTime: string, idx: number): string {
  if (idx === 0) return '现在';
  const m = fxTime.match(/T(\d{2}:\d{2})/);
  return m ? m[1] : `+${idx * 5}分`;
}

export function MinutelyRadarCard({
  locationName,
  elevation,
  current,
  hourly48,
  minutely,
  nowMs = Date.now(),
  forceExpandSignal = 0,
  highlighted = false,
}: MinutelyRadarCardProps) {
  const points = useMemo(() => {
    const filtered = minutely.points.slice(0, 24).filter((p) => {
      const ms = p.fxTime ? Date.parse(p.fxTime) : NaN;
      return Number.isNaN(ms) || ms >= nowMs - 4 * 60 * 1000;
    });
    return filtered.length >= 4 ? filtered : minutely.points.slice(0, 24);
  }, [minutely.points, nowMs]);
  const isDrySurface = current.humidity < 70 && current.precip <= 0.05;
  const effectiveThreshold = isDrySurface ? 0.35 : 0.25;
  // 需连续 >=2 个 5 分钟格点达标（>=10 分钟持续有效回波）才作为明确降雨提醒，避免单点雷达脉冲误导
  const firstSustainedIdx = useMemo(() => {
    for (let i = 0; i < points.length - 1; i++) {
      if (points[i].precip >= effectiveThreshold && points[i + 1].precip >= effectiveThreshold) {
        return i;
      }
    }
    return -1;
  }, [points, effectiveThreshold]);
  const hasRain = firstSustainedIdx >= 0;
  const hasWeakEcho = useMemo(
    () => !hasRain && points.some((p) => p.precip > 0),
    [hasRain, points]
  );
  const [expanded, setExpanded] = useState<boolean>(hasRain);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  useEffect(() => {
    if (forceExpandSignal > 0) {
      setExpanded(true);
    }
  }, [forceExpandSignal]);

  const spotName = extractSpotShortName(locationName);

  // 分析 2 小时 5 分钟雷达起止与行动建议（过滤单点脉冲与干空气悬雨杂波，起雨雨强按起雨 15 分钟窗口判定）
  const analysis = useMemo(() => {
    const maxMm = points.reduce((m, p) => Math.max(m, p.precip), 0);
    const firstRainIdx = firstSustainedIdx;

    // 若 2h 无高确定性降雨，检查未来 3–6 小时是否有明显降水
    let laterRainHour: number | null = null;
    if (!hasRain) {
      for (let i = 2; i < Math.min(7, hourly48.length); i++) {
        if (hourly48[i].precip >= 0.4 || hourly48[i].prob >= 60) {
          laterRainHour = i;
          break;
        }
      }
    }

    if (!hasRain || firstRainIdx < 0) {
      return {
        maxMm,
        headline: hasWeakEcho
          ? `${spotName} · 1km 内仅零星弱回波（降水不确定）`
          : `${spotName} · 1km 内未来 2 小时无降水`,
        advice: hasWeakEcho
          ? `当前湿度 ${current.humidity}%，暂未形成稳定落地雨${laterRainHour ? ` · 约 ${laterRainHour} 小时后有降水可能` : ''}`
          : laterRainHour
            ? `约 ${laterRainHour} 小时后有降水可能`
            : '',
      };
    }

    const onsetMax = points
      .slice(firstRainIdx, firstRainIdx + 3)
      .reduce((m, p) => Math.max(m, p.precip), 0);
    const onsetLabel = classifyRain5m(onsetMax).label;
    let stopIdx = -1;
    for (let i = firstRainIdx + 1; i < points.length; i++) {
      if (
        points[i].precip < effectiveThreshold &&
        (i + 1 >= points.length || points[i + 1].precip < effectiveThreshold)
      ) {
        stopIdx = i;
        break;
      }
    }

    const firstFxMs = points[firstRainIdx]?.fxTime ? Date.parse(points[firstRainIdx].fxTime) : NaN;
    const liveStartMin = !Number.isNaN(firstFxMs)
      ? Math.max(0, Math.round((firstFxMs - nowMs) / 60000))
      : firstRainIdx * 5;
    const stopFxMs = stopIdx >= 0 && points[stopIdx]?.fxTime ? Date.parse(points[stopIdx].fxTime) : NaN;
    const liveStopMin =
      stopIdx >= 0
        ? !Number.isNaN(stopFxMs)
          ? Math.max(5, Math.round((stopFxMs - nowMs) / 60000))
          : stopIdx * 5
        : -1;

    if (liveStartMin <= 1) {
      if (liveStopMin > 0) {
        return {
          maxMm,
          headline: `${spotName}正在下${onsetLabel}，预计约 ${liveStopMin} 分钟后渐停`,
          advice: liveStopMin <= 40 ? '可稍候片刻再出门' : '短时持续降水，出门请带伞',
        };
      }
      return {
        maxMm,
        headline: `${spotName} 1km 内未来 2 小时持续${onsetLabel}`,
        advice: '出门请备好雨具',
      };
    }

    if (stopIdx > firstRainIdx && liveStopMin > liveStartMin) {
      const durMin = Math.max(5, liveStopMin - liveStartMin);
      return {
        maxMm,
        headline: `${spotName}约 ${liveStartMin} 分钟后转${onsetLabel}，持续约 ${durMin} 分钟`,
        advice: liveStartMin >= 15 ? `建议 ${liveStartMin} 分钟内出发或带伞` : '降雨临近，出门请带伞',
      };
    }

    return {
      maxMm,
      headline: `${spotName}约 ${liveStartMin} 分钟后转${onsetLabel}`,
      advice: liveStartMin >= 20 ? `趁无雨窗口尽快出发，或随身带伞` : '降雨临近，出门请带伞',
    };
  }, [current.humidity, effectiveThreshold, hasRain, hasWeakEcho, hourly48, nowMs, points, spotName]);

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
            <Umbrella className="h-4 w-4 shrink-0 text-[var(--accent-celadon)]" aria-hidden="true" />
          ) : (
            <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--accent-celadon)] opacity-35" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--accent-celadon)]" />
            </span>
          )}
          <div className="min-w-0">
            <div className="truncate text-[13.5px] font-medium text-[var(--ink-primary)]">
              {analysis.headline}
            </div>
            {analysis.advice && (
              <div className="mt-0.5 truncate text-[12px] text-[var(--ink-secondary)]">
                {analysis.advice}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="rounded-full bg-[var(--accent-celadon-soft)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--accent-celadon)]">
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
          <div className="mb-1.5 flex items-center justify-between text-[11.5px] text-[var(--ink-secondary)]">
            <span className="inline-flex items-center gap-1 font-medium text-[var(--ink-primary)]">
              <Radar className="h-3.5 w-3.5 text-[var(--accent-celadon)]" aria-hidden="true" />
              <span>未来 2 小时 1km 雷达（每 5 分钟）</span>
            </span>
            <span className="tabular-nums text-[var(--accent-celadon)]">
              {activePoint && selectedIdx !== null
                ? `${formatFxClock(activePoint.fxTime, selectedIdx)} · ${classifyRain5m(activePoint.precip).label}${activePoint.precip > 0 ? ` ${activePoint.precip.toFixed(2)}mm` : ''}`
                : hasRain
                  ? `峰值 ${analysis.maxMm.toFixed(2)}mm/5分`
                  : '无回波'}
            </span>
          </div>

          <div className="relative mt-2 h-14 rounded-xl bg-[var(--bg-card-soft)]/75 px-2 pt-2 pb-1.5">
            {/* 极淡小雨/中雨参考虚线 */}
            {hasRain && (
              <div
                className="pointer-events-none absolute right-2 left-2 border-t border-dashed border-[var(--accent-celadon)]/25"
                style={{ bottom: `${Math.min(82, (0.25 / scaleMax) * 100)}%` }}
                aria-hidden="true"
              />
            )}
            <div className="flex h-full items-end gap-[3px]">
              {points.map((pt, idx) => {
                const pct = pt.precip > 0 ? Math.max(18, Math.min(100, (pt.precip / scaleMax) * 100)) : 8;
                const { barColor } = classifyRain5m(pt.precip);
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

          <div className="mt-1 flex justify-between px-0.5 text-[10.5px] tabular-nums text-[var(--ink-tertiary)]">
            <span>现在</span>
            <span>+30分</span>
            <span>+1小时</span>
            <span>+1.5小时</span>
            <span>+2小时</span>
          </div>

          {/* 1km 小区格点微气候四项实测 */}
          <div className="mt-3 grid grid-cols-4 gap-2 rounded-xl bg-[var(--bg-card-soft)]/65 px-2.5 py-2 text-center">
            <div>
              <div className="text-[10.5px] text-[var(--ink-tertiary)]">格点实温</div>
              <div className="mt-0.5 text-[13px] font-semibold tabular-nums text-[var(--ink-primary)]">
                {current.temp.toFixed(1)}°
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[var(--ink-tertiary)]">精细体感</div>
              <div className="mt-0.5 text-[13px] font-semibold tabular-nums text-[var(--ink-primary)]">
                {current.apparent.toFixed(1)}°
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[var(--ink-tertiary)]">局地阵风</div>
              <div className="mt-0.5 text-[13px] font-semibold tabular-nums text-[var(--ink-primary)]">
                {windSpeedToLevel(current.windGust)}级
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[var(--ink-tertiary)]">点位海拔</div>
              <div className="mt-0.5 text-[13px] font-semibold tabular-nums text-[var(--ink-primary)]">
                {Math.round(elevation)}m
              </div>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--ink-tertiary)]">
            <span>{minutely.summary}</span>
            <span className="shrink-0">{modeText}</span>
          </div>
        </div>
      )}
    </section>
  );
}
