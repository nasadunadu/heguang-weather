import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { getWmoInfo } from '../../constants/weather';
import type { Daily40Point, WeatherStats40 } from '../../types/weather';
import { formatDateParts } from '../../utils/format';
import { WeatherIcon } from '../common/WeatherIcon';

interface Day40ChartProps {
  days: Daily40Point[];
  stats: WeatherStats40;
  selectedIdx?: number;
  onSelectIdx?: (idx: number) => void;
  compact?: boolean;
  fullscreen?: boolean;
  showRainBars?: boolean;
}

interface DropCallout {
  idx: number;
  temp: number;
  label: string;
  accent: string;
}

/**
 * 自动识别 40 天温度曲线中的核心降温骤降节点与衔接低谷：
 * - 第一波从高位显著跌落时，直接标出「骤降几度 + 跌到几度」（如 ↓11° · 11°）
 * - 第 16 天精报衔接处（或次级明显拐点）标出到达温度与降幅，彻底解决曲线无关键数字的问题
 */
function detectKeyDropCallouts(days: Daily40Point[], maxIdx: number, minIdx: number): DropCallout[] {
  const result: DropCallout[] = [];
  if (days.length < 16) return result;

  // 1. 寻找 1–16 天中从高点开始的首次显著降温谷底（按最高温或均温）
  let peakIdx = 0;
  let peakHigh = days[0].tmax;
  let bestDrop = 0;
  let dropEndIdx = -1;

  for (let i = 1; i < Math.min(16, days.length); i++) {
    if (days[i].tmax > peakHigh && bestDrop < 4) {
      peakHigh = days[i].tmax;
      peakIdx = i;
    }
    const dropFromPeak = peakHigh - days[i].tmax;
    // 找到第一波明显骤降落底（当天温度比前一天降幅最大后趋缓）
    if (dropFromPeak >= 4.5 && dropFromPeak > bestDrop) {
      bestDrop = dropFromPeak;
      dropEndIdx = i;
    } else if (bestDrop >= 4.5 && days[i].tmax > days[i - 1].tmax + 0.6) {
      // 第一波降温触底回弹，锁定该拐点
      break;
    }
  }

  if (dropEndIdx > peakIdx && bestDrop >= 4.5) {
    // 计算该波降温中单日最大跌落或首日跌落，优先展示直观的总降温幅 + 到达均温
    const dropDeg = Math.round(bestDrop);
    const arriveTemp = Math.round(days[dropEndIdx].tmean);
    result.push({
      idx: dropEndIdx,
      temp: days[dropEndIdx].tmean,
      label: `降${dropDeg}°→${arriveTemp}°`,
      accent: '#2B6787',
    });
  }

  // 2. 第 16 天（idx = 15，1–16 天精报末端衔接 17–40 天集合趋势的关键转折）
  const pivotIdx = Math.min(15, days.length - 1);
  const nearExisting = result.some((r) => Math.abs(r.idx - pivotIdx) < 4);
  const nearExtreme = Math.abs(pivotIdx - maxIdx) < 3 || Math.abs(pivotIdx - minIdx) < 3;
  if (!nearExisting && !nearExtreme) {
    const prevRef = result.length ? days[result[0].idx].tmean : days[0].tmean;
    const diff = Math.round(prevRef - days[pivotIdx].tmean);
    const curMean = Math.round(days[pivotIdx].tmean);
    result.push({
      idx: pivotIdx,
      temp: days[pivotIdx].tmean,
      label: diff >= 4 ? `再降${diff}°·${curMean}°` : `转折 ${curMean}°`,
      accent: '#4F6C82',
    });
  }

  return result;
}

export function Day40Chart({
  days,
  stats,
  selectedIdx = 0,
  onSelectIdx,
  compact = false,
  fullscreen = false,
  showRainBars = true,
}: Day40ChartProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const uid = useId().replace(/:/g, '');
  const fillGradId = `d40MeanFill-${uid}`;

  const safeIdx = Math.max(0, Math.min(days.length - 1, selectedIdx));
  const activeDay = days[safeIdx] || days[0];

  const W = fullscreen ? 920 : 372;
  const H = fullscreen ? 286 : compact ? 168 : 254;
  const padL = fullscreen ? 42 : 34;
  const padR = fullscreen ? 24 : 14;
  const padT = fullscreen ? 26 : compact ? 22 : 26;
  const rainAreaH = showRainBars && !compact ? (fullscreen ? 42 : 30) : 0;
  const padB = (fullscreen ? 26 : 24) + rainAreaH;

  const tempH = H - padT - padB;
  const plotW = W - padL - padR;

  const maxIdx = Math.max(0, days.findIndex((d) => d.date === stats.maxDay.date));
  const minIdx = Math.max(0, days.findIndex((d) => d.date === stats.minDay.date));

  const dropCallouts = useMemo(() => detectKeyDropCallouts(days, maxIdx, minIdx), [days, maxIdx, minIdx]);

  const pickIndexFromClient = useCallback(
    (clientX: number, clientY: number) => {
      if (!svgRef.current || !onSelectIdx || !days.length) return;
      const rect = svgRef.current.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const isRotated = fullscreen && rect.height > rect.width * 1.1;
      const ratio = isRotated
        ? (clientY - rect.top) / rect.height
        : (clientX - rect.left) / rect.width;

      const svgX = ratio * W;
      const clamped = Math.max(padL, Math.min(W - padR, svgX));
      const idx = Math.round(((clamped - padL) / plotW) * (days.length - 1));
      onSelectIdx(Math.max(0, Math.min(days.length - 1, idx)));
    },
    [W, padL, padR, plotW, days.length, onSelectIdx, fullscreen]
  );

  if (!days.length) return null;

  const allT = days.flatMap((d) => [d.p90, d.p10, d.tmax, d.tmin, d.tmean]);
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

  const xOf = (idx: number) => padL + (idx / Math.max(1, days.length - 1)) * plotW;
  const yOf = (t: number) => padT + ((maxT - t) / spanT) * tempH;

  const detDays = days.slice(0, 16);
  const seaDays = days.slice(15);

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

  const fullMeanTop = days.map((d, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(d.tmean).toFixed(1)}`).join(' ');
  const baseLineY = padT + tempH;
  const meanAreaPath = `${fullMeanTop} L ${xOf(days.length - 1).toFixed(1)} ${baseLineY.toFixed(1)} L ${xOf(0).toFixed(1)} ${baseLineY.toFixed(1)} Z`;

  const maxX = xOf(maxIdx);
  const maxY = yOf(stats.maxDay.tmax);
  const minX = xOf(minIdx);
  const minY = yOf(stats.minDay.tmin);

  const dividerX = xOf(15.5);
  const rainBaseY = H - (fullscreen ? 22 : 20);
  const maxRain = Math.max(15, ...days.map((d) => d.precip));

  const xTickIndices = fullscreen
    ? [0, 5, 10, 15, 21, 27, 33, days.length - 1]
    : [0, 9, 19, 29, days.length - 1];

  const selX = xOf(safeIdx);
  const selMeanY = yOf(activeDay.tmean);
  const selMaxY = yOf(activeDay.tmax);
  const selMinY = yOf(activeDay.tmin);

  const fp = formatDateParts(activeDay.date);
  const wmo = getWmoInfo(activeDay.code);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!onSelectIdx || compact) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    pickIndexFromClient(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!onSelectIdx || compact) return;
    if (dragging || e.pointerType === 'mouse') {
      pickIndexFromClient(e.clientX, e.clientY);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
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
      {!compact && !fullscreen && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-[#e6dfd2] bg-[#faf8f2] px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <WeatherIcon code={activeDay.code} size={22} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 truncate text-[14px] font-semibold text-[var(--ink-primary)]">
                <span>
                  {fp.zhDate} {fp.weekday}
                </span>
                <span className="text-[12.5px] font-normal text-[var(--ink-secondary)]">{wmo.shortText}</span>
              </div>
              <div className="truncate text-[11.5px] text-[var(--ink-muted)]">
                第{activeDay.dayIndex}天 · {activeDay.tier === 'deterministic' ? '6模型精报' : 'EC46集合'}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 whitespace-nowrap">
            <div className="rounded-xl bg-[#e0eff3] px-2.5 py-1 text-center">
              <div className="text-[10px] leading-tight text-[#3d6b7d]">均温</div>
              <div className="text-[15.5px] leading-tight font-bold tabular-nums text-[#1d546d]">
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
          aria-label="未来40天平均气温、降温幅度标注、最高最低温与P10-P90区间交互趋势图"
        >
          <defs>
            <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#226280" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#226280" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {yTicks.map((tv) => {
            const yy = yOf(tv);
            return (
              <g key={tv}>
                <line
                  x1={padL}
                  y1={yy}
                  x2={W - padR}
                  y2={yy}
                  stroke={tv === 0 ? '#C9D6DC' : '#ECE6DA'}
                  strokeWidth={tv === 0 ? '1.1' : '0.85'}
                  strokeDasharray={tv === 0 ? '3 2' : undefined}
                />
                <text x={padL - 6} y={yy + 4} textAnchor="end" fontSize={fullscreen ? 12.5 : 11} fill="#819099">
                  {tv}°
                </text>
              </g>
            );
          })}

          <line
            x1={dividerX}
            y1={padT - 8}
            x2={dividerX}
            y2={rainAreaH > 0 ? rainBaseY : baseLineY}
            stroke="#BBC7CD"
            strokeWidth="1.1"
            strokeDasharray="4 3"
          />
          {!compact && (
            <>
              <text x={padL + 6} y={padT - 10} fontSize={fullscreen ? 12 : 10.5} fontWeight="500" fill="#6F838E">
                1–16天 6模型融合精报
              </text>
              <text x={dividerX + 8} y={padT - 10} fontSize={fullscreen ? 12 : 10.5} fontWeight="500" fill="#6F838E">
                17–40天 EC46 集合趋势 (P10–P90)
              </text>
            </>
          )}

          <path d={meanAreaPath} fill={`url(#${fillGradId})`} />
          <polygon points={bandPolygon} fill="#88B9CA" fillOpacity="0.3" />

          <path
            d={detMaxPath}
            fill="none"
            stroke="#D1784D"
            strokeWidth={fullscreen ? 2.1 : 1.6}
            strokeOpacity="0.78"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <path
            d={seaMaxPath}
            fill="none"
            stroke="#D1784D"
            strokeWidth={fullscreen ? 1.4 : 1.15}
            strokeOpacity="0.45"
            strokeDasharray="3 3"
          />
          <path
            d={detMinPath}
            fill="none"
            stroke="#6AA4BC"
            strokeWidth={fullscreen ? 1.9 : 1.45}
            strokeOpacity="0.82"
            strokeLinejoin="round"
          />
          <path
            d={detMeanPath}
            fill="none"
            stroke="#1B5674"
            strokeWidth={fullscreen ? 3.2 : 2.5}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <path
            d={seaMeanPath}
            fill="none"
            stroke="#1B5674"
            strokeWidth={fullscreen ? 2.8 : 2.25}
            strokeDasharray="6 3.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {/* 降温骤降拐点 & 转折点数字清晰标注（直接写明“降几度→到几度”） */}
          <g pointerEvents="none">
            {dropCallouts.map((c, idx) => {
              const cx = xOf(c.idx);
              const cy = yOf(c.temp);
              const pillW = fullscreen ? 76 : 62;
              const pillH = fullscreen ? 20 : 17;
              const pillX = Math.max(padL + 2, Math.min(W - padR - pillW - 2, cx - pillW / 2));
              // 第 1 个标注在拐点下方，第 2 个在上方或错开，防止撞车
              const below = idx === 0 ? cy + 12 + pillH < baseLineY : cy - 10 - pillH < padT;
              const pillY = below ? Math.min(baseLineY - pillH - 2, cy + 10) : Math.max(padT + 2, cy - pillH - 10);

              return (
                <g key={`drop-${c.idx}`}>
                  <circle cx={cx} cy={cy} r={fullscreen ? 4.2 : 3.4} fill="#ffffff" stroke={c.accent} strokeWidth="2" />
                  <rect
                    x={pillX}
                    y={pillY}
                    width={pillW}
                    height={pillH}
                    rx={pillH / 2}
                    fill="#ffffff"
                    fillOpacity="0.94"
                    stroke={c.accent}
                    strokeWidth="1"
                    strokeOpacity="0.55"
                  />
                  <text
                    x={pillX + pillW / 2}
                    y={pillY + pillH * 0.72}
                    textAnchor="middle"
                    fontSize={fullscreen ? 11.5 : 10}
                    fontWeight="700"
                    fill={c.accent}
                  >
                    {c.label}
                  </text>
                </g>
              );
            })}
          </g>

          {/* 极值峰谷微标 */}
          <g pointerEvents="none">
            <circle cx={maxX} cy={maxY} r={fullscreen ? 4 : 3.2} fill="#fff" stroke="#C86D44" strokeWidth="2" />
            <text
              x={Math.max(padL + 26, Math.min(W - padR - 26, maxX))}
              y={Math.max(14, maxY - 8)}
              textAnchor="middle"
              fontSize={fullscreen ? 12.5 : 11}
              fontWeight="600"
              fill="#C86D44"
            >
              峰 {Math.round(stats.maxDay.tmax)}°
            </text>
            <circle cx={minX} cy={minY} r={fullscreen ? 4 : 3.2} fill="#fff" stroke="#6E5D84" strokeWidth="2" />
            <text
              x={Math.max(padL + 26, Math.min(W - padR - 26, minX))}
              y={Math.min(baseLineY - 4, minY + 15)}
              textAnchor="middle"
              fontSize={fullscreen ? 12.5 : 11}
              fontWeight="600"
              fill="#6E5D84"
            >
              谷 {Math.round(stats.minDay.tmin)}°
            </text>
          </g>

          {rainAreaH > 0 && (
            <g>
              <line x1={padL} y1={rainBaseY} x2={W - padR} y2={rainBaseY} stroke="#E4DDD0" strokeWidth="0.85" />
              <text x={padL - 6} y={rainBaseY - 4} textAnchor="end" fontSize={fullscreen ? 11 : 10} fill="#8A97A0">
                mm
              </text>
              {days.map((d, idx) => {
                if (d.precip < 0.3) return null;
                const bh = Math.max(3, (Math.min(d.precip, maxRain) / maxRain) * (rainAreaH - 6));
                const bw = fullscreen ? 10 : 4.8;
                return (
                  <rect
                    key={`rb-${d.date}`}
                    x={xOf(idx) - bw / 2}
                    y={rainBaseY - bh}
                    width={bw}
                    height={bh}
                    rx="2"
                    fill={idx === safeIdx ? '#1B5674' : '#5EA4BC'}
                    fillOpacity={idx === safeIdx ? 0.96 : 0.68}
                  />
                );
              })}
            </g>
          )}

          {!compact && (
            <g pointerEvents="none">
              <line
                x1={selX}
                y1={padT - 4}
                x2={selX}
                y2={rainAreaH > 0 ? rainBaseY : baseLineY}
                stroke="#1B5674"
                strokeWidth="1.4"
                strokeDasharray="3 2"
                strokeOpacity="0.7"
              />
              <circle cx={selX} cy={selMaxY} r={fullscreen ? 4.2 : 3.4} fill="#D1784D" stroke="#fff" strokeWidth="1.5" />
              <circle cx={selX} cy={selMinY} r={fullscreen ? 4.2 : 3.4} fill="#6AA4BC" stroke="#fff" strokeWidth="1.5" />
              <circle
                cx={selX}
                cy={selMeanY}
                r={dragging ? (fullscreen ? 12 : 10) : fullscreen ? 9 : 7.5}
                fill="#1B5674"
                fillOpacity="0.16"
              />
              <circle cx={selX} cy={selMeanY} r={fullscreen ? 5.5 : 4.6} fill="#1B5674" stroke="#fff" strokeWidth="2" />
            </g>
          )}

          {xTickIndices.map((ti) => (
            <text
              key={ti}
              x={xOf(ti)}
              y={H - 4}
              textAnchor={ti === 0 ? 'start' : ti === days.length - 1 ? 'end' : 'middle'}
              fontSize={fullscreen ? 12.5 : 11}
              fill="#7A8A94"
            >
              {formatDateParts(days[ti].date).mdDot}
            </text>
          ))}
        </svg>
      </div>

      {!compact && (
        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11.5px] text-[var(--ink-muted)]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="h-[2.5px] w-3.5 rounded-full bg-[#1B5674]" />
              <strong className="font-medium text-[var(--ink-primary)]">均温</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-[2px] w-3 rounded-full bg-[#D1784D]/85" />
              最高
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-[2px] w-3 rounded-full bg-[#6AA4BC]/85" />
              最低
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-3 rounded-xs bg-[#88B9CA]/45" />
              P10–P90
            </span>
          </div>
          <span className="shrink-0">手指左右滑动扫查</span>
        </div>
      )}
    </div>
  );
}
