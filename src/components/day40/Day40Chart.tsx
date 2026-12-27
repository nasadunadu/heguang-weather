import { ChevronLeft, ChevronRight, Droplets } from 'lucide-react';
import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { getWeatherInfo } from '../../constants/weather';
import type { Daily40Point, ResolvedTheme, WeatherStats40 } from '../../types/weather';
import {
  computeDay40CalloutLayout,
  computeDay40PlotMetrics,
  computeDay40XAxisLayout,
  day40XOf,
  pickDay40IndexFromSvgX,
} from '../../utils/day40AnchorLayout';
import { buildDay40XTickIndices } from '../../utils/day40ChartSafety';
import { formatDateParts } from '../../utils/format';
import {
  detectKeyDropCallouts,
  isRainDay40,
} from '../../utils/presentationLogic';
import { WeatherIcon } from '../common/WeatherIcon';

export { isRainDay40 };

interface Day40ChartProps {
  days: Daily40Point[];
  stats: WeatherStats40;
  selectedIdx?: number;
  onSelectIdx?: (idx: number) => void;
  compact?: boolean;
  fullscreen?: boolean;
  showRainBars?: boolean;
  resolvedTheme?: ResolvedTheme;
}

export function Day40Chart({
  days,
  stats,
  selectedIdx = 0,
  onSelectIdx,
  compact = false,
  fullscreen = false,
  showRainBars = true,
  resolvedTheme,
}: Day40ChartProps) {
  const isDark =
    resolvedTheme !== undefined
      ? resolvedTheme === 'dark'
      : typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'xuanmi';
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const uid = useId().replace(/:/g, '');
  const fillGradId = `d40MeanFill-${uid}`;

  const safeDays = useMemo(
    () => (Array.isArray(days) ? days.filter((d): d is Daily40Point => Boolean(d && typeof d.date === 'string')) : []),
    [days]
  );

  const safeIdx = safeDays.length > 0 ? Math.max(0, Math.min(safeDays.length - 1, selectedIdx)) : 0;
  const activeDay = safeDays[safeIdx] || safeDays[0];

  const showRainTrack = showRainBars && !compact;
  const metrics = useMemo(
    () => computeDay40PlotMetrics({ fullscreen, compact, showRainTrack }),
    [fullscreen, compact, showRainTrack]
  );
  const {
    W,
    H,
    padL,
    padR,
    padT,
    rainBandH,
    tempH,
    plotW,
    plotPadLeft,
    plotStartX,
    plotEndX,
    baseLineY,
    rainBottomY,
    rainDropY,
  } = metrics;

  const safeMaxDay = useMemo(() => {
    if (!safeDays.length) return null;
    if (stats?.maxDay && typeof stats.maxDay.tmax === 'number' && Number.isFinite(stats.maxDay.tmax)) {
      return stats.maxDay;
    }
    return safeDays.reduce((a, b) => (b.tmax > a.tmax ? b : a), safeDays[0]);
  }, [safeDays, stats?.maxDay]);

  const safeMinDay = useMemo(() => {
    if (!safeDays.length) return null;
    if (stats?.minDay && typeof stats.minDay.tmin === 'number' && Number.isFinite(stats.minDay.tmin)) {
      return stats.minDay;
    }
    return safeDays.reduce((a, b) => (b.tmin < a.tmin ? b : a), safeDays[0]);
  }, [safeDays, stats?.minDay]);

  const maxIdx = safeMaxDay ? Math.max(0, safeDays.findIndex((d) => d.date === safeMaxDay.date)) : 0;
  const minIdx = safeMinDay ? Math.max(0, safeDays.findIndex((d) => d.date === safeMinDay.date)) : 0;

  const dropCallouts = useMemo(() => detectKeyDropCallouts(safeDays, maxIdx, minIdx), [safeDays, maxIdx, minIdx]);

  const rainIndices = useMemo(() => {
    const list: number[] = [];
    safeDays.forEach((d, idx) => {
      if (isRainDay40(d)) list.push(idx);
    });
    return list;
  }, [safeDays]);

  const xOf = useCallback(
    (idx: number) => day40XOf(idx, safeDays.length, metrics),
    [safeDays.length, metrics]
  );

  const pickIndexFromClient = useCallback(
    (clientX: number, clientY: number, snapToRainDrop: boolean) => {
      if (!svgRef.current || !onSelectIdx || !safeDays.length) return;
      const rect = svgRef.current.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const isRotated = fullscreen && rect.height > rect.width * 1.1;
      const xRatio = isRotated
        ? (clientY - rect.top) / rect.height
        : (clientX - rect.left) / rect.width;
      const yRatio = isRotated
        ? 1 - (clientX - rect.left) / rect.width
        : (clientY - rect.top) / rect.height;

      const svgX = xRatio * W;
      const svgY = yRatio * H;
      const clampedX = Math.max(plotStartX, Math.min(plotEndX, svgX));

      // 点击下方降雨水滴行时，若落点在某下雨点附近，优先磁吸命中最近的雨滴点，手点超精准！
      if (snapToRainDrop && showRainTrack && svgY >= baseLineY - 8 && rainIndices.length > 0) {
        const snapRadius = fullscreen ? 18 : 11;
        let nearestRain = -1;
        let minDist = Infinity;
        for (const rIdx of rainIndices) {
          const dist = Math.abs(xOf(rIdx) - clampedX);
          if (dist < minDist) {
            minDist = dist;
            nearestRain = rIdx;
          }
        }
        if (nearestRain >= 0 && minDist <= snapRadius) {
          onSelectIdx(nearestRain);
          return;
        }
      }

      const idx = pickDay40IndexFromSvgX(svgX, safeDays.length, metrics);
      onSelectIdx(idx);
    },
    [W, H, plotStartX, plotEndX, safeDays.length, metrics, onSelectIdx, fullscreen, showRainTrack, baseLineY, rainIndices, xOf]
  );

  if (!safeDays.length || !activeDay || !safeMaxDay || !safeMinDay) {
    return (
      <div className="flex items-center justify-center rounded-xl bg-[var(--bg-card-soft)] py-7 text-[13px] text-[var(--ink-muted)]">
        正在同步未来40天趋势…
      </div>
    );
  }

  const allT = safeDays.flatMap((d) => [d.p90, d.p10, d.tmax, d.tmin, d.tmean]);
  const rawMax = Math.max(...allT);
  const rawMin = Math.min(...allT);
  const step = rawMax - rawMin > 28 ? 8 : rawMax - rawMin > 16 ? 6 : 4;
  const maxT = Math.ceil((rawMax + 1.5) / step) * step;
  const minT = Math.floor((rawMin - 1.5) / step) * step;
  const spanT = Math.max(step * 2, maxT - minT);

  const yTicks: number[] = [];
  for (let v = maxT; v >= minT; v -= step) {
    yTicks.push(v);
  }
  if (yTicks.length > 6) {
    const mid = Math.round((maxT + minT) / 2);
    yTicks.splice(0, yTicks.length, maxT, Math.round((maxT + mid) / 2), mid, Math.round((mid + minT) / 2), minT);
  }

  const yOf = (t: number) => padT + ((maxT - t) / spanT) * tempH;

  const detDays = safeDays.slice(0, 16);
  const seaDays = safeDays.slice(15);

  const detMaxPath = detDays.map((d, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(d.tmax).toFixed(1)}`).join(' ');
  const detMeanPath = detDays.map((d, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(d.tmean).toFixed(1)}`).join(' ');
  const detMinPath = detDays.map((d, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(d.tmin).toFixed(1)}`).join(' ');

  const seaMeanPath = seaDays
    .map((d, k) => `${k === 0 ? 'M' : 'L'} ${xOf(15 + k).toFixed(1)} ${yOf(d.tmean).toFixed(1)}`)
    .join(' ');
  const seaMaxPath = seaDays
    .map((d, k) => `${k === 0 ? 'M' : 'L'} ${xOf(15 + k).toFixed(1)} ${yOf(d.tmax).toFixed(1)}`)
    .join(' ');

  const upperBand = seaDays.map((d, k) => `${xOf(15 + k).toFixed(1)},${yOf(d.p90).toFixed(1)}`).join(' ');
  const lowerBand = [...seaDays]
    .reverse()
    .map((d, revK) => {
      const idx = 15 + (seaDays.length - 1 - revK);
      return `${xOf(idx).toFixed(1)},${yOf(d.p10).toFixed(1)}`;
    })
    .join(' ');
  const bandPolygon = `${upperBand} ${lowerBand}`;

  const fullMeanTop = safeDays.map((d, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(d.tmean).toFixed(1)}`).join(' ');
  const meanAreaPath = `${fullMeanTop} L ${xOf(safeDays.length - 1).toFixed(1)} ${baseLineY.toFixed(1)} L ${xOf(0).toFixed(1)} ${baseLineY.toFixed(1)} Z`;

  const calloutLayout = computeDay40CalloutLayout({
    days: safeDays,
    dropCallouts,
    maxIdx,
    minIdx,
    maxTemp: safeMaxDay.tmax,
    minTemp: safeMinDay.tmin,
    metrics,
    yOf,
    fullscreen,
  });

  const dividerX = xOf(Math.min(15.5, Math.max(0, safeDays.length - 1)));
  const maxRain = Math.max(15, ...safeDays.map((d) => d.precip));

  const xTickIndices = buildDay40XTickIndices(safeDays.length, fullscreen);
  const xAxisLayout = computeDay40XAxisLayout({
    daysLength: safeDays.length,
    selectedIdx: safeIdx,
    xTickIndices,
    metrics,
    fullscreen,
    compact,
  });

  const todayX = xOf(0);
  const isTodaySelected = safeIdx === 0;
  const selX = xOf(safeIdx);
  const selMeanY = yOf(activeDay.tmean);
  const selMaxY = yOf(activeDay.tmax);
  const selMinY = yOf(activeDay.tmin);
  const surfaceBg = fullscreen ? (isDark ? 'var(--bg-canvas)' : '#faf8f2') : 'var(--bg-card)';

  const fp = formatDateParts(activeDay.date);
  const wmo = getWeatherInfo(activeDay.code, activeDay.wxKey);
  const activeIsRain = isRainDay40(activeDay);
  const activeRainPos = rainIndices.indexOf(safeIdx);

  const jumpRainDay = (dir: -1 | 1) => {
    if (!onSelectIdx || !rainIndices.length) return;
    if (dir === 1) {
      const next = rainIndices.find((idx) => idx > safeIdx);
      onSelectIdx(next !== undefined ? next : rainIndices[0]);
    } else {
      const prev = [...rainIndices].reverse().find((idx) => idx < safeIdx);
      onSelectIdx(prev !== undefined ? prev : rainIndices[rainIndices.length - 1]);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!onSelectIdx || compact) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    setDragging(true);
    pickIndexFromClient(e.clientX, e.clientY, true);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!onSelectIdx || compact) return;
    if (dragging) {
      const start = pointerStartRef.current;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) {
        return;
      }
      pickIndexFromClient(e.clientX, e.clientY, false);
    } else if (e.pointerType === 'mouse') {
      pickIndexFromClient(e.clientX, e.clientY, false);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointerStartRef.current = null;
    if (dragging) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      setDragging(false);
    }
  };

  return (
    <div className={`w-full ${fullscreen ? 'flex h-full flex-col justify-between' : ''}`}>
      {/* 顶部选中日实时联动温度读数栏（固定三行等高布局，切换有雨/无雨零抖动） */}
      {!compact && !fullscreen && (
        <div
          className={`mb-2.5 flex items-center justify-between gap-2 rounded-2xl border px-3 py-2 transition-colors ${
            activeIsRain
              ? 'border-[#c4dff4] bg-[#f1f8fe] dark:border-[#6DB8EE]/28 dark:bg-[var(--precip-soft)]'
              : isTodaySelected
                ? 'border-[var(--day40-today-border)] bg-[#faf8f2] dark:border-[var(--day40-today-border)] dark:bg-[var(--bg-card-soft)] dark:shadow-[var(--well-inset)]'
                : 'border-[#e6dfd2] bg-[#faf8f2] dark:border-[rgba(190,214,226,0.06)] dark:bg-[var(--bg-card-soft)] dark:shadow-[var(--well-inset)]'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <WeatherIcon code={activeDay.code} wxKey={activeDay.wxKey} size={24} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 whitespace-nowrap text-[14px] leading-[19px] font-semibold text-[var(--ink-primary)]">
                {isTodaySelected && (
                  <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--day40-today-main)] px-1.5 py-[1px] text-[10px] leading-[14px] font-bold text-[var(--day40-today-on-solid)]">
                    今天
                  </span>
                )}
                <span className="tabular-nums">
                  {fp.zhDate} {fp.weekday}
                </span>
                <span className="text-[12.5px] font-medium text-[var(--ink-secondary)]">{wmo.shortText}</span>
              </div>
              <div className="mt-0.5 whitespace-nowrap text-[11.5px] leading-[16px] text-[var(--ink-muted)] tabular-nums">
                第{activeDay.dayIndex}天 · {activeDay.tier === 'deterministic' ? '近期精准预报' : '远期趋势参考'}
              </div>
              <div
                className={`mt-0.5 whitespace-nowrap text-[11.5px] leading-[16px] tabular-nums ${
                  activeIsRain ? 'font-medium text-[#1674C9] dark:text-[var(--precip)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                {activeIsRain
                  ? `降水 ${activeDay.prob}%${activeDay.precip >= 0.4 ? ` · ${activeDay.precip}mm` : ''}`
                  : '无明显降水'}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
            <div className="rounded-xl bg-[#e0eff3] px-2.5 py-1 text-center dark:bg-[var(--accent-celadon-soft)]">
              <div className="text-[10px] leading-tight text-[#3d6b7d] dark:text-[var(--ink-secondary)]">均温</div>
              <div className="text-[15.5px] leading-tight font-bold tabular-nums text-[#1d546d] dark:text-[var(--temp-mean)]">
                {activeDay.tmean.toFixed(1)}°
              </div>
            </div>
            <div className="text-right text-[12px] leading-snug tabular-nums">
              <div className="font-semibold text-[var(--accent-terracotta)]">高 {Math.round(activeDay.tmax)}°</div>
              <div className="font-medium text-[var(--accent-celadon)]">低 {Math.round(activeDay.tmin)}°</div>
            </div>
          </div>
        </div>
      )}

      {/* 合并后的 40 天温雨一体交互曲线图 */}
      <div className={`relative ${fullscreen ? 'flex-1' : ''}`}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio={fullscreen ? 'xMidYMid meet' : undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={!compact && onSelectIdx ? { touchAction: 'none' } : undefined}
          className={`w-full select-none overflow-visible ${fullscreen ? 'h-full' : ''} ${
            !compact && onSelectIdx ? 'cursor-ew-resize' : ''
          }`}
          role="img"
          aria-label="未来40天温度曲线与下方降水点阵同步联动图"
        >
          <defs>
            <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--temp-mean)" stopOpacity={isDark ? '0.18' : '0.2'} />
              <stop offset="100%" stopColor="var(--temp-mean)" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Y 轴温度网格线 */}
          {yTicks.map((tv) => {
            const yy = yOf(tv);
            return (
              <g key={tv}>
                <line
                  x1={padL}
                  y1={yy}
                  x2={W - padR}
                  y2={yy}
                  stroke={tv === 0 ? 'var(--chart-axis)' : 'var(--chart-grid)'}
                  strokeWidth={tv === 0 ? '1.1' : '0.85'}
                  strokeDasharray={tv === 0 ? '3 2' : undefined}
                />
                <text x={padL - 6} y={yy + 4} textAnchor="end" fontSize={fullscreen ? 13 : 11.5} fill="var(--ink-muted)">
                  {tv}°
                </text>
              </g>
            );
          })}

          {/* 1-16天精报 vs 17-40天集合分隔线（贯通气温区与降雨区） */}
          <line
            x1={dividerX}
            y1={padT - 8}
            x2={dividerX}
            y2={showRainTrack ? rainBottomY - 4 : baseLineY}
            stroke="var(--chart-axis)"
            strokeWidth="1.1"
            strokeDasharray="4 3"
          />
          {!compact && (
            <>
              <text x={padL + plotPadLeft + 8} y={padT - 11} fontSize={fullscreen ? 12 : 10.5} fontWeight="500" fill="var(--ink-muted)">
                1–16天 近期精准预报
              </text>
              <text x={dividerX + 8} y={padT - 11} fontSize={fullscreen ? 12 : 10.5} fontWeight="500" fill="var(--ink-muted)">
                17–40天 远期趋势参考
              </text>
            </>
          )}

          {/* 温度面积与 P10-P90 区间 */}
          <path d={meanAreaPath} fill={`url(#${fillGradId})`} />
          <polygon points={bandPolygon} fill="var(--temp-band)" />

          {/* 最高 / 最低 / 均温折线（深色下 #A4D3DF 天青月白均温主线最亮 = 主角） */}
          <path
            d={detMaxPath}
            fill="none"
            stroke="var(--temp-high)"
            strokeWidth={fullscreen ? 2.1 : 1.6}
            strokeOpacity="0.82"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <path
            d={seaMaxPath}
            fill="none"
            stroke="var(--temp-high)"
            strokeWidth={fullscreen ? 1.4 : 1.15}
            strokeOpacity="0.48"
            strokeDasharray="3 3"
          />
          <path
            d={detMinPath}
            fill="none"
            stroke="var(--temp-low)"
            strokeWidth={fullscreen ? 1.9 : 1.45}
            strokeOpacity="0.84"
            strokeLinejoin="round"
          />
          <path
            d={detMeanPath}
            fill="none"
            stroke="var(--temp-mean)"
            strokeWidth={fullscreen ? 3.2 : 2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
            style={isDark ? { filter: 'drop-shadow(0 0 4px rgba(164,211,223,0.35))' } : undefined}
          />
          <path
            d={seaMeanPath}
            fill="none"
            stroke="var(--temp-mean)"
            strokeWidth={fullscreen ? 2.8 : 2.25}
            strokeDasharray="6 3.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* 合并在气温曲线正下方的 40 天降雨水滴行（置于锚线/游标之下，确保贯通锚线完整可见） */}
          {showRainTrack && (
            <g>
              {/* 轻柔降雨带底衬 */}
              <rect
                x={padL - 2}
                y={baseLineY + 4}
                width={plotW + 4}
                height={rainBandH - 8}
                rx="9"
                fill={isDark ? '#10181E' : '#F2F8FC'}
                fillOpacity={isDark ? '0.95' : '0.88'}
                stroke={isDark ? 'rgba(190,214,226,0.08)' : '#DFECF5'}
                strokeWidth="0.75"
              />
              <text
                x={padL - 6}
                y={rainDropY + 3.5}
                textAnchor="end"
                fontSize={fullscreen ? 11.5 : 10.5}
                fontWeight="600"
                fill={isDark ? '#6DB8EE' : '#357AB2'}
              >
                降水
              </text>

              {/* 淡蓝降水量微柱（深色更强更亮：普通 #5AA9E6 / 大 #8CC9F5 / 选中 #C3E3FB） */}
              {safeDays.map((d, idx) => {
                if (d.precip < 0.4) return null;
                const bh = Math.max(4, (Math.min(d.precip, maxRain) / maxRain) * (rainBandH - 14));
                const bw = fullscreen ? 10 : 5.2;
                const heavy = d.precip >= 8 || d.prob >= 75;
                const fill = isDark
                  ? idx === safeIdx
                    ? '#C3E3FB'
                    : heavy
                      ? '#8CC9F5'
                      : '#5AA9E6'
                  : idx === safeIdx
                    ? '#1E88E5'
                    : '#85C1EB';
                return (
                  <rect
                    key={`rb-${d.date}`}
                    x={xOf(idx) - bw / 2}
                    y={rainBottomY - 5 - bh}
                    width={bw}
                    height={bh}
                    rx="2"
                    fill={fill}
                    fillOpacity={isDark ? (idx === safeIdx ? 0.62 : 0.42) : idx === safeIdx ? 0.34 : 0.28}
                  />
                );
              })}

              {/* 40 天雨滴 / 晴日微点（点击任意雨滴点，上方气温同步联动） */}
              {safeDays.map((d, idx) => {
                const cx = xOf(idx);
                const rain = isRainDay40(d);
                const active = idx === safeIdx;
                const heavy = d.precip >= 8 || d.prob >= 75;

                if (rain) {
                  const baseScale = fullscreen ? 1.08 : 0.86;
                  const s = active ? baseScale * 1.38 : heavy ? baseScale * 1.1 : baseScale;
                  const dropFill = isDark
                    ? active
                      ? '#C3E3FB'
                      : heavy
                        ? '#8CC9F5'
                        : '#5AA9E6'
                    : active
                      ? '#0F5EA8'
                      : heavy
                        ? '#1A7FD9'
                        : '#4BA3E3';
                  return (
                    <g
                      key={`rd-${d.date}`}
                      transform={`translate(${cx.toFixed(1)}, ${(rainDropY - 0.5).toFixed(1)}) scale(${s.toFixed(2)})`}
                    >
                      {active && (
                        <circle
                          cx="0"
                          cy="2.2"
                          r="8.2"
                          fill={isDark ? '#8CC9F5' : '#1E88E5'}
                          fillOpacity="0.18"
                          stroke={isDark ? '#8CC9F5' : '#1E88E5'}
                          strokeWidth="1.2"
                          strokeOpacity="0.65"
                        />
                      )}
                      <path
                        d="M0 -6.4 C2.9 -1.8, 3.9 1.3, 3.9 2.9 A3.9 3.9 0 1 1 -3.9 2.9 C-3.9 1.3, -2.9 -1.8, 0 -6.4 Z"
                        fill={dropFill}
                      />
                    </g>
                  );
                }

                const useTodayAccent = idx === 0 && active;
                const dotStroke = useTodayAccent ? 'var(--day40-today-main)' : 'var(--ink-muted)';
                const dotFill = useTodayAccent
                  ? 'var(--day40-today-main)'
                  : active
                    ? 'var(--ink-secondary)'
                    : 'var(--chart-axis)';
                return (
                  <g key={`rd-${d.date}`}>
                    {active && (
                      <circle
                        cx={cx}
                        cy={rainDropY + 0.5}
                        r={fullscreen ? 7.2 : 5.8}
                        fill={dotStroke}
                        fillOpacity="0.16"
                        stroke={dotStroke}
                        strokeWidth="1.1"
                        strokeOpacity="0.52"
                      />
                    )}
                    <circle
                      cx={cx}
                      cy={rainDropY + 0.5}
                      r={active ? (fullscreen ? 3.8 : 3.1) : fullscreen ? 2.4 : 1.85}
                      fill={dotFill}
                    />
                  </g>
                );
              })}
            </g>
          )}

          {/* 常驻「今天」实线青釉锚标 + 选中日游标竖虚线（置于降雨轨道之上、标注胶囊与峰谷护字光晕之下） */}
          {!compact && (
            <g pointerEvents="none">
              {isTodaySelected && (
                <rect
                  x={todayX - 4.5}
                  y={padT - 2}
                  width={9}
                  height={(showRainTrack ? rainBottomY : baseLineY) - padT - 2}
                  rx="4.5"
                  fill="var(--day40-today-main)"
                  fillOpacity={isDark ? '0.13' : '0.09'}
                />
              )}
              <line
                x1={todayX}
                y1={padT - 4}
                x2={todayX}
                y2={showRainTrack ? rainBottomY - 4 : baseLineY}
                stroke="var(--day40-today-main)"
                strokeWidth="1.8"
                strokeOpacity={isTodaySelected ? '1' : '0.48'}
                strokeLinecap="round"
              />
              <circle
                cx={todayX}
                cy={padT - 4}
                r={fullscreen ? 3.8 : 3.2}
                fill={isTodaySelected ? 'var(--day40-today-main)' : 'var(--chart-node-core)'}
                stroke="var(--day40-today-main)"
                strokeWidth={isTodaySelected ? '1.2' : '1.6'}
                fillOpacity={isTodaySelected ? '1' : '0.92'}
                strokeOpacity={isTodaySelected ? '1' : '0.58'}
              />
              {!isTodaySelected && (
                <line
                  x1={selX}
                  y1={padT - 4}
                  x2={selX}
                  y2={showRainTrack ? rainBottomY - 4 : baseLineY}
                  stroke={activeIsRain ? 'var(--precip)' : 'var(--temp-mean)'}
                  strokeWidth="1.5"
                  strokeDasharray="3.5 2.5"
                  strokeOpacity="0.88"
                />
              )}
            </g>
          )}

          {/* 降温骤降拐点标注（2D 碰撞盒避让 + 虚线引线 + 深色玄砚暗底） */}
          <g pointerEvents="none">
            {calloutLayout.drops.map((d) => {
              const pillAccent = isDark ? (d.label.includes('降') ? '#8EC1E0' : '#E8A37E') : d.accent;

              return (
                <g key={`drop-${d.idx}`}>
                  <line
                    x1={d.leaderX1}
                    y1={d.leaderY1}
                    x2={d.leaderX2}
                    y2={d.leaderY2}
                    stroke={pillAccent}
                    strokeWidth="1.1"
                    strokeDasharray="2 2"
                    strokeOpacity="0.72"
                  />
                  <circle
                    cx={d.cx}
                    cy={d.cy}
                    r={fullscreen ? 4.2 : 3.5}
                    fill="var(--chart-node-core)"
                    stroke={pillAccent}
                    strokeWidth="2"
                  />
                  <rect
                    x={d.pillX}
                    y={d.pillY}
                    width={d.pillW}
                    height={d.pillH}
                    rx={d.pillH / 2}
                    fill={isDark ? '#1C2730' : '#ffffff'}
                    fillOpacity="0.96"
                    stroke={pillAccent}
                    strokeWidth="1.1"
                    strokeOpacity={isDark ? '0.68' : '0.62'}
                  />
                  <text
                    x={d.pillX + d.pillW / 2}
                    y={d.pillY + d.pillH * 0.72}
                    textAnchor="middle"
                    fontSize={fullscreen ? 11.5 : 10}
                    fontWeight="700"
                    fill={pillAccent}
                  >
                    {d.label}
                  </text>
                </g>
              );
            })}
          </g>

          {/* 极值峰谷微标（配细底色护字光晕，彻底隔断背后游标虚线） */}
          <g pointerEvents="none">
            <circle
              cx={calloutLayout.peak.x}
              cy={calloutLayout.peak.y}
              r={fullscreen ? 4 : 3.3}
              fill="var(--chart-node-core)"
              stroke="var(--temp-high)"
              strokeWidth="2"
            />
            <text
              x={calloutLayout.peak.labelX}
              y={calloutLayout.peak.labelY}
              textAnchor="middle"
              fontSize={fullscreen ? 13 : 11.2}
              fontWeight="600"
              fill="var(--temp-high)"
              style={{
                paintOrder: 'stroke',
                stroke: surfaceBg,
                strokeWidth: '3.5px',
                strokeLinejoin: 'round',
              }}
            >
              峰 {Math.round(safeMaxDay.tmax)}°
            </text>
            <circle
              cx={calloutLayout.valley.x}
              cy={calloutLayout.valley.y}
              r={fullscreen ? 4 : 3.3}
              fill="var(--chart-node-core)"
              stroke="var(--accent-plum)"
              strokeWidth="2"
            />
            <text
              x={calloutLayout.valley.labelX}
              y={calloutLayout.valley.labelY}
              textAnchor="middle"
              fontSize={fullscreen ? 13 : 11.2}
              fontWeight="600"
              fill="var(--accent-plum)"
              style={{
                paintOrder: 'stroke',
                stroke: surfaceBg,
                strokeWidth: '3.5px',
                strokeLinejoin: 'round',
              }}
            >
              谷 {Math.round(safeMinDay.tmin)}°
            </text>
          </g>

          {/* 选中日高亮节点（置于最顶层确保拖动跟手节点清晰可见） */}
          {!compact && (
            <g pointerEvents="none">
              <circle cx={selX} cy={selMaxY} r={fullscreen ? 4.2 : 3.4} fill="var(--temp-high)" stroke="var(--chart-node-core)" strokeWidth="1.5" />
              <circle cx={selX} cy={selMinY} r={fullscreen ? 4.2 : 3.4} fill="var(--temp-low)" stroke="var(--chart-node-core)" strokeWidth="1.5" />
              <circle
                cx={selX}
                cy={selMeanY}
                r={dragging ? (fullscreen ? 12 : 10) : fullscreen ? 9.2 : 7.8}
                fill={isTodaySelected ? 'var(--day40-today-main)' : activeIsRain ? 'var(--precip)' : 'var(--temp-mean)'}
                fillOpacity={isTodaySelected ? '0.22' : '0.2'}
              />
              <circle
                cx={selX}
                cy={selMeanY}
                r={fullscreen ? 5.6 : 4.7}
                fill={isTodaySelected ? 'var(--day40-today-main)' : activeIsRain ? 'var(--precip)' : 'var(--temp-mean)'}
                stroke="var(--chart-node-core)"
                strokeWidth="2"
              />
            </g>
          )}

          {/* X 轴「今天」双态胶囊 + 防擦边日期刻度 + 滑走选中日气泡 */}
          {xAxisLayout.todayPill && (
            <g pointerEvents="none">
              <rect
                x={xAxisLayout.todayPill.x}
                y={xAxisLayout.todayPill.y}
                width={xAxisLayout.todayPill.width}
                height={xAxisLayout.todayPill.height}
                rx={xAxisLayout.todayPill.height / 2}
                fill={xAxisLayout.todayPill.isTodaySelected ? 'var(--day40-today-main)' : 'var(--day40-today-soft)'}
                stroke={xAxisLayout.todayPill.isTodaySelected ? 'var(--day40-today-main)' : 'var(--day40-today-border)'}
                strokeWidth="1"
              />
              <text
                x={xAxisLayout.todayPill.cx}
                y={xAxisLayout.todayPill.cy}
                textAnchor="middle"
                fontSize={fullscreen ? 11.2 : 10.2}
                fontWeight="700"
                fill={xAxisLayout.todayPill.isTodaySelected ? 'var(--day40-today-on-solid)' : 'var(--day40-today-main)'}
              >
                今天
              </text>
            </g>
          )}

          {xAxisLayout.visibleTickIndices.map((ti) => {
            const tickDay = safeDays[ti];
            if (!tickDay) return null;
            return (
              <text
                key={ti}
                x={xOf(ti)}
                y={H - 4}
                textAnchor={ti === 0 ? 'start' : ti === safeDays.length - 1 ? 'end' : 'middle'}
                fontSize={fullscreen ? 12.5 : 11}
                fill="var(--ink-muted)"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {formatDateParts(tickDay.date).mdDot}
              </text>
            );
          })}

          {xAxisLayout.selectedPill && (
            <g pointerEvents="none">
              <rect
                x={xAxisLayout.selectedPill.x}
                y={xAxisLayout.selectedPill.y}
                width={xAxisLayout.selectedPill.width}
                height={xAxisLayout.selectedPill.height}
                rx={xAxisLayout.selectedPill.height / 2}
                fill={surfaceBg}
                stroke={activeIsRain ? 'var(--precip)' : 'var(--temp-mean)'}
                strokeWidth="1.15"
              />
              <text
                x={xAxisLayout.selectedPill.cx}
                y={xAxisLayout.selectedPill.cy}
                textAnchor="middle"
                fontSize={fullscreen ? 10.8 : 10}
                fontWeight="700"
                fill={activeIsRain ? 'var(--precip)' : 'var(--temp-mean)'}
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {fp.mdDot}
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* 曲线正下方的「降雨联动行」：固定双行等高，点击雨日或日历格子零抖动 */}
      {showRainTrack && !fullscreen && (
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-2xl border border-[#dceaf4] bg-[#f4f9fd] px-2.5 py-2 dark:border-[#6DB8EE]/22 dark:bg-[var(--precip-soft)]">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                activeIsRain
                  ? 'bg-[#1E88E5] text-[#F2F8FF] dark:bg-[var(--first-rain-badge)]'
                  : 'bg-[#dfe9ef] text-[#5c7482] dark:bg-[var(--bg-control-active)] dark:text-[var(--ink-muted)]'
              }`}
            >
              <Droplets className="h-3 w-3" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div
                className={`flex items-center gap-1.5 whitespace-nowrap text-[12px] leading-[17px] font-semibold tabular-nums ${
                  activeIsRain ? 'text-[#135DA0] dark:text-[var(--first-rain-ink)]' : 'text-[var(--ink-primary)]'
                }`}
              >
                {isTodaySelected && (
                  <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--day40-today-main)] px-1.5 py-[1px] text-[9.5px] leading-[13px] font-bold text-[var(--day40-today-on-solid)]">
                    今天
                  </span>
                )}
                <span>
                  {fp.zhDate} · {wmo.shortText}
                </span>
              </div>
              <div
                className={`mt-0.5 whitespace-nowrap text-[11.5px] leading-[16px] tabular-nums ${
                  activeIsRain ? 'font-medium text-[#1674C9] dark:text-[var(--precip)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                {activeIsRain
                  ? `降水概率 ${activeDay.prob}%${activeDay.precip >= 0.4 ? ` · ${activeDay.precip}mm` : ''}`
                  : '无明显降水'}
              </div>
            </div>
          </div>

          {rainIndices.length > 0 && onSelectIdx ? (
            <div className="flex shrink-0 items-center gap-0.5 rounded-full border border-[#c8e0f2] bg-[var(--bg-control-active)] px-1 py-0.5 text-[11.5px] font-semibold text-[#186DBB] dark:border-[var(--border-strong)] dark:text-[var(--precip-heavy)]">
              <button
                type="button"
                onClick={() => jumpRainDay(-1)}
                aria-label="上一个降水日"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full transition hover:bg-[#e8f3fc] active:scale-95 dark:hover:bg-[var(--accent-celadon-soft)]"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => jumpRainDay(1)}
                className="min-w-[74px] px-1 text-center whitespace-nowrap tabular-nums"
                title="点击切换下一个降水日"
              >
                {activeRainPos >= 0 ? `降水日 ${activeRainPos + 1}/${rainIndices.length}` : `${rainIndices.length}天降水`}
              </button>
              <button
                type="button"
                onClick={() => jumpRainDay(1)}
                aria-label="下一个降水日"
                className="inline-flex h-5 w-5 items-center justify-center rounded-full transition hover:bg-[#e8f3fc] active:scale-95 dark:hover:bg-[var(--accent-celadon-soft)]"
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <span className="shrink-0 whitespace-nowrap text-[11.5px] text-[var(--ink-muted)]">未来40天偏干爽</span>
          )}
        </div>
      )}

      {/* 图例行 */}
      {!compact && (
        <div className="mt-2 flex items-center justify-between gap-2 text-[12px] text-[var(--ink-muted)]">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1">
              <span className="h-[2.5px] w-3 rounded-full bg-[var(--temp-mean)]" />
              <strong className="font-medium text-[var(--ink-primary)]">均温</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-[2px] w-2.5 rounded-full bg-[var(--temp-high)]" />
              最高
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-[2px] w-2.5 rounded-full bg-[var(--temp-low)]" />
              最低
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs bg-[var(--temp-band)]" />
              可能温区
            </span>
            {showRainTrack && (
              <span className="inline-flex items-center gap-1 text-[#1E75C4] dark:text-[var(--precip)]">
                <span className="h-2 w-2 rounded-full bg-[#1E88E5] dark:bg-[var(--precip)]" />
                降水点
              </span>
            )}
            <span className="inline-flex items-center gap-1 font-medium text-[var(--day40-today-main)]">
              <span className="h-2 w-2 rounded-full bg-[var(--day40-today-main)]" />
              今天锚点
            </span>
          </div>
          <span className="shrink-0 text-[11.5px]">点击水滴或滑动</span>
        </div>
      )}
    </div>
  );
}
