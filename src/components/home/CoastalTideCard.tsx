import { AlertTriangle, Anchor, ArrowDownRight, ArrowUpRight, Thermometer, Waves } from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import type { CoastalTideData, TideDayForecast } from '../../types/weather';

interface CoastalTideCardProps {
  tide: CoastalTideData;
}

function buildSmoothSvgPath(pts: { x: number; y: number }[]): string {
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function foragingBadgeCls(grade: 'great' | 'good' | 'caution' | 'night'): string {
  switch (grade) {
    case 'great':
      return 'bg-[#dceee5] text-[#26614c] dark:bg-[var(--accent-jade-soft)] dark:text-[var(--accent-jade)]';
    case 'good':
      return 'bg-[#e6f0f3] text-[#1e4d5e] dark:bg-[var(--accent-celadon-soft)] dark:text-[var(--accent-celadon-deep)]';
    case 'caution':
      return 'bg-[#fae3dc] text-[#b53d22] dark:bg-[var(--accent-terracotta-soft)] dark:text-[var(--accent-terracotta)]';
    default:
      return 'bg-[#ece9f4] text-[#5e4d7a] dark:bg-[var(--accent-plum-soft)] dark:text-[var(--accent-plum)]';
  }
}

/**
 * 沿海专属「潮汐曲线 · 赶海指南」卡片：
 * - 仅在当前地理坐标命中海岸/近海海洋网格时自动显示，内陆城市完全不出现
 * - 展示 3 日平滑潮汐波浪图、满潮/干潮精确时刻、最佳赶海低潮窗口、潮差/浪高/海水温度与涨潮安全提醒
 */
export function CoastalTideCard({ tide }: CoastalTideCardProps) {
  const [dayIdx, setDayIdx] = useState(0);
  const activeDay: TideDayForecast = tide.days[dayIdx] || tide.days[0];
  if (!activeDay || activeDay.points.length < 4) return null;

  const isToday = dayIdx === 0;
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  // SVG 坐标系参数
  const W = 320;
  const H = 122;
  const padL = 12;
  const padR = 12;
  const padT = 26;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const yMin = Math.max(0, activeDay.minHeightM - 0.25);
  const yMax = Math.max(yMin + 0.8, activeDay.maxHeightM + 0.3);

  const mapX = (minutes: number) => padL + (Math.max(0, Math.min(1440, minutes)) / 1440) * plotW;
  const mapY = (heightM: number) => padT + (1 - (heightM - yMin) / (yMax - yMin)) * plotH;

  const curvePts = activeDay.points.map((p) => ({
    x: mapX(p.hour * 60),
    y: mapY(p.heightM),
  }));
  // 补齐 24:00 端点使曲线满宽
  const lastP = activeDay.points[activeDay.points.length - 1];
  if (lastP && lastP.hour < 24) {
    curvePts.push({ x: mapX(1440), y: mapY(lastP.heightM) });
  }

  const linePath = buildSmoothSvgPath(curvePts);
  const areaPath =
    curvePts.length >= 2
      ? `${linePath} L ${curvePts[curvePts.length - 1].x.toFixed(1)} ${(H - padB).toFixed(1)} L ${curvePts[0].x.toFixed(1)} ${(H - padB).toFixed(1)} Z`
      : '';

  const fw = activeDay.foragingWindow;
  const fwX1 = fw ? mapX(fw.startMin) : 0;
  const fwX2 = fw ? mapX(fw.endMin) : 0;

  const nowX = mapX(nowMin);
  const nowY = mapY(tide.currentHeightM);

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="paper-card rounded-[22px] p-4"
    >
      {/* 顶栏：标题 + 实时涨退潮状态 + 3 日切换 */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Waves className="h-4 w-4 shrink-0 text-[var(--accent-celadon)]" aria-hidden="true" />
            <h2 className="text-[14.5px] font-semibold text-[var(--ink-primary)]">沿海潮汐 · 赶海指南</h2>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] leading-snug text-[var(--ink-secondary)]">
            <span
              className={`inline-flex shrink-0 items-center gap-0.5 font-semibold ${
                tide.trend === 'falling' ? 'text-[var(--accent-jade)]' : 'text-[var(--accent-celadon)]'
              }`}
            >
              {tide.trend === 'falling' ? (
                <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {tide.trend === 'falling' ? '退潮中' : '涨潮中'} {tide.currentHeightM.toFixed(1)}m
            </span>
            {tide.nextTurnLabel && (
              <>
                <span className="opacity-40">·</span>
                <span>{tide.nextTurnLabel}</span>
              </>
            )}
          </div>
        </div>

        <div className="inline-flex shrink-0 rounded-lg bg-[var(--seg-track)] p-0.5 text-[11.5px]">
          {tide.days.map((d, idx) => (
            <button
              key={d.date}
              type="button"
              onClick={() => setDayIdx(idx)}
              className={`rounded-md px-2 py-1 font-medium transition ${
                idx === dayIdx
                  ? 'bg-[var(--seg-thumb)] text-[var(--accent-celadon)] shadow-xs'
                  : 'text-[var(--ink-secondary)]'
              }`}
            >
              {d.dayLabel}
            </button>
          ))}
        </div>
      </div>

      {/* 最佳赶海窗口高亮区 */}
      {fw && (
        <div className="mt-3 rounded-2xl border border-[#d6e5e9] bg-[#eef5f7]/85 px-3 py-2.5 dark:border-[var(--border-hairline)] dark:bg-[var(--bg-card-tint)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              {fw.grade === 'caution' ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#c84b2a]" aria-hidden="true" />
              ) : (
                <Anchor className="h-3.5 w-3.5 shrink-0 text-[var(--accent-celadon)]" aria-hidden="true" />
              )}
              <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                推荐赶海 <span className="tabular-nums text-[var(--accent-celadon-deep)]">{fw.label}</span>
              </span>
            </div>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${foragingBadgeCls(fw.grade)}`}>
              {fw.gradeLabel}
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-[var(--ink-secondary)]">
            {fw.tip}
          </p>
        </div>
      )}

      {/* 24 小时平滑潮汐波浪图 */}
      <div className="mt-3">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible" role="img" aria-label={`${activeDay.dayLabel}潮汐曲线`}>
          <defs>
            <linearGradient id="tideAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent-celadon)" stopOpacity="0.28" />
              <stop offset="100%" stopColor="var(--accent-celadon)" stopOpacity="0.02" />
            </linearGradient>
          </defs>

          {/* 赶海低潮窗口高亮带 */}
          {fw && fwX2 > fwX1 && (
            <rect
              x={fwX1}
              y={padT - 6}
              width={fwX2 - fwX1}
              height={plotH + 6}
              rx={6}
              fill={fw.grade === 'caution' ? 'var(--accent-terracotta)' : 'var(--accent-jade)'}
              fillOpacity={0.14}
            />
          )}

          {/* 底部时间基线 */}
          <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} stroke="var(--chart-axis)" strokeWidth="1" />

          {/* 潮位曲线与海面渐变填充 */}
          {areaPath && <path d={areaPath} fill="url(#tideAreaGrad)" />}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="var(--accent-celadon)"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          )}

          {/* 满潮 / 干潮极值标注点 */}
          {activeDay.extrema.slice(0, 4).map((ext) => {
            const ex = mapX(ext.minutesInDay);
            const ey = mapY(ext.heightM);
            const isLow = ext.type === 'low';
            const labelY = isLow ? Math.max(padT + 8, ey - 8) : Math.max(11, ey - 8);
            const clampedX = Math.max(padL + 22, Math.min(W - padR - 22, ex));
            return (
              <g key={`${ext.type}-${ext.hhmm}`}>
                <circle
                  cx={ex}
                  cy={ey}
                  r="3.2"
                  fill={isLow ? 'var(--accent-jade)' : 'var(--accent-celadon)'}
                  stroke="var(--chart-node-core)"
                  strokeWidth="1.4"
                />
                <text
                  x={clampedX}
                  y={labelY}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="600"
                  fill={isLow ? 'var(--accent-jade)' : 'var(--accent-celadon-deep)'}
                >
                  {isLow ? '干' : '满'} {ext.hhmm}
                </text>
              </g>
            );
          })}

          {/* 今日当前时刻指示线 */}
          {isToday && (
            <g>
              <line
                x1={nowX}
                y1={padT - 6}
                x2={nowX}
                y2={H - padB}
                stroke="var(--accent-terracotta)"
                strokeWidth="1.2"
                strokeDasharray="2.5 2.5"
              />
              <circle cx={nowX} cy={nowY} r="4.2" fill="var(--accent-terracotta)" stroke="var(--chart-node-core)" strokeWidth="1.6" />
            </g>
          )}

          {/* X 轴整点刻度 */}
          {[0, 6, 12, 18, 24].map((hr) => (
            <text
              key={hr}
              x={mapX(hr * 60)}
              y={H - 6}
              textAnchor={hr === 0 ? 'start' : hr === 24 ? 'end' : 'middle'}
              fontSize="9.5"
              fill="var(--ink-muted)"
            >
              {String(hr).padStart(2, '0')}:00
            </text>
          ))}
        </svg>
      </div>

      {/* 当日满潮 / 干潮明细胶囊 */}
      {activeDay.extrema.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {activeDay.extrema.slice(0, 4).map((ext) => (
            <span
              key={`pill-${ext.type}-${ext.hhmm}`}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium tabular-nums ${
                ext.type === 'low'
                  ? 'bg-[#e7f3ee] text-[#28634d] dark:bg-[var(--accent-jade-soft)] dark:text-[var(--accent-jade)]'
                  : 'bg-[#e8f1f4] text-[#1e4d5e] dark:bg-[var(--accent-celadon-soft)] dark:text-[var(--accent-celadon-deep)]'
              }`}
            >
              <span>{ext.type === 'low' ? '干潮' : '满潮'}</span>
              <strong>{ext.hhmm}</strong>
              <span className="opacity-75">{ext.heightM.toFixed(1)}m</span>
            </span>
          ))}
        </div>
      )}

      {/* 潮差 / 浪高 / 海温底栏 */}
      <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[var(--bg-card-soft)] px-3 py-2 text-center text-[11.5px]">
        <div>
          <div className="text-[var(--ink-muted)]">当日潮差</div>
          <div className="mt-0.5 font-semibold tabular-nums text-[var(--ink-primary)]">
            {activeDay.rangeM.toFixed(1)} m
          </div>
        </div>
        <div className="border-x border-[var(--border-hairline)]">
          <div className="text-[var(--ink-muted)]">海面浪高</div>
          <div className="mt-0.5 font-semibold tabular-nums text-[var(--ink-primary)]">
            {activeDay.avgWaveM != null ? `${activeDay.avgWaveM.toFixed(1)} m` : '平稳'}
          </div>
        </div>
        <div>
          <div className="inline-flex items-center justify-center gap-0.5 text-[var(--ink-muted)]">
            <Thermometer className="h-3 w-3" aria-hidden="true" />
            <span>海水温度</span>
          </div>
          <div className="mt-0.5 font-semibold tabular-nums text-[var(--ink-primary)]">
            {activeDay.seaTempC != null ? `${activeDay.seaTempC.toFixed(1)}°C` : '--'}
          </div>
        </div>
      </div>

      <p className="mt-2 text-[10.5px] text-[var(--ink-muted)]">
        潮位基于全球天文潮与海洋动力模式推演，赶海涉水请以现场实测水位与安全警示为准。
      </p>
    </motion.section>
  );
}
