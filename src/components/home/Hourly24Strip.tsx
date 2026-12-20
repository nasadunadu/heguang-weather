import { CloudRain, Droplets, Snowflake } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { getWeatherInfo } from '../../constants/weather';
import {
  getHourlyPrecipTag,
  isHourlyRainPoint,
  type ImpendingRainNotice,
} from '../../services/weatherEvents';
import type { HourlyPoint } from '../../types/weather';
import { WeatherIcon } from '../common/WeatherIcon';

interface Hourly24StripProps {
  hours: HourlyPoint[];
  activeIdx: number;
  onSelectIdx: (idx: number) => void;
  impendingRain?: ImpendingRainNotice | null;
  focusTrigger?: number;
}

function buildSmoothPath(pts: { x: number; y: number }[]): string {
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

/**
 * 未来 24 小时逐时预报横滑条：
 * - 大号清晰温度（16px 粗体）+ 大号天气图标（26px）+ 明确中文天象状态（晴/多云/阴/小雨 13.5px）
 * - 自动扫描未来 24 小时「首次出现降雨」的小时，顶部弹出醒目蓝色预警横条 + 该小时列超大 36px 脉冲雨云 +「首雨」高亮提醒！
 */
export function Hourly24Strip({
  hours,
  activeIdx,
  onSelectIdx,
  impendingRain,
  focusTrigger = 0,
}: Hourly24StripProps) {
  const uid = useId().replace(/:/g, '');
  const strokeId = `h24Stroke-${uid}`;
  const fillId = `h24Fill-${uid}`;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const list = hours.slice(0, 24);
  const colW = 72;

  useEffect(() => {
    if (!focusTrigger || !scrollRef.current) return;
    const targetLeft = Math.max(0, activeIdx * colW - scrollRef.current.clientWidth / 2 + colW / 2);
    scrollRef.current.scrollTo({ left: targetLeft, behavior: 'smooth' });
  }, [activeIdx, focusTrigger]);

  if (!list.length) return null;

  const firstRainIdx = list.findIndex(isHourlyRainPoint);
  const firstRainHour = firstRainIdx >= 0 ? list[firstRainIdx] : null;
  const firstRainWmo = firstRainHour ? getWeatherInfo(firstRainHour.code, firstRainHour.wxKey) : null;
  const firstRainTag = firstRainHour ? getHourlyPrecipTag(firstRainHour) : null;
  // 24小时卡片内的首场降水条：
  // - 若首格为「现在」(firstRainIdx === 0)，严格只认 detectImpendingRain 同源裁决 (alignedNotice)，杜绝零回波 residual 余雨态下蓝框与雷达卡互搏；
  // - 若为未来整点 (firstRainIdx >= 1)，满足高确定性门槛（>=80% 或 >=0.8mm/h 或命中顶部高置信提醒）时展示。
  const alignedNotice =
    impendingRain && Math.abs(impendingRain.hourIndex - firstRainIdx) <= 1 ? impendingRain : null;
  const showStripRainBanner = Boolean(
    firstRainHour &&
      firstRainWmo &&
      (alignedNotice || (firstRainIdx > 0 && (firstRainHour.prob >= 80 || firstRainHour.precip >= 0.8)))
  );
  const totalW = list.length * colW;
  const svgH = 92;
  const padTop = 32;
  const padBottom = 16;

  const temps = list.map((h) => h.temp);
  const maxT = Math.max(...temps);
  const minT = Math.min(...temps);
  const spanT = Math.max(4, maxT - minT);

  const pts = list.map((h, i) => ({
    x: i * colW + colW / 2,
    y: padTop + ((maxT - h.temp) / spanT) * (svgH - padTop - padBottom),
    temp: h.temp,
  }));

  const curvePath = buildSmoothPath(pts);
  const areaPath =
    pts.length > 1
      ? `${curvePath} L ${pts[pts.length - 1].x.toFixed(1)} ${svgH} L ${pts[0].x.toFixed(1)} ${svgH} Z`
      : '';

  return (
    <div>
      {/* 未来 24 小时高确定性首场降水醒目横幅提醒（与下方逐时曲线及雷达卡严格同口径） */}
      {showStripRainBanner && firstRainHour && firstRainWmo && firstRainTag && (
        <button
          type="button"
          onClick={() => {
            onSelectIdx(firstRainIdx);
            if (scrollRef.current) {
              const targetLeft = Math.max(
                0,
                firstRainIdx * colW - scrollRef.current.clientWidth / 2 + colW / 2
              );
              scrollRef.current.scrollTo({ left: targetLeft, behavior: 'smooth' });
            }
          }}
          className={`mx-3.5 mb-2.5 flex w-[calc(100%-28px)] items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-left shadow-2xs ${
            firstRainTag.isSnowLike
              ? 'border-[#88c4df] bg-gradient-to-r from-[#dff2fa] via-[#ebf6fb] to-[#f4fafd] dark:border-[#CCDDF2]/30 dark:from-[#1B2A38] dark:via-[#192634] dark:to-[#17222D]'
              : 'border-[#88c4df] bg-gradient-to-r from-[#dff2fa] via-[#ebf6fb] to-[#f4fafd] dark:border-[#6DB8EE]/32 dark:from-[#172B3B] dark:via-[#192D3E] dark:to-[#152431]'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#F2F8FF] shadow-sm ${
                firstRainTag.isSnowLike
                  ? 'bg-[#1E88E5] dark:bg-[var(--first-snow-badge)]'
                  : 'bg-[#1E88E5] dark:bg-[var(--first-rain-badge)]'
              }`}
            >
              {firstRainTag.isSnowLike ? (
                <Snowflake className="h-5 w-5" aria-hidden="true" />
              ) : (
                <CloudRain className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div
                className={`flex flex-wrap items-center gap-1.5 text-[14.5px] font-bold leading-snug ${
                  firstRainTag.isSnowLike
                    ? 'text-[#114A78] dark:text-[var(--first-snow-ink)]'
                    : 'text-[#114A78] dark:text-[var(--first-rain-ink)]'
                }`}
              >
                <span>
                  {alignedNotice
                    ? alignedNotice.headline
                    : `预计 ${firstRainHour.hourLabel} 首次${
                        firstRainTag.phase === 'snow'
                          ? '降雪'
                          : firstRainTag.phase === 'sleet'
                            ? '雨夹雪'
                            : firstRainTag.phase === 'freezing_rain'
                              ? '冻雨'
                              : '降雨'
                      }`}
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold text-[#F2F8FF] ${
                    firstRainTag.isSnowLike
                      ? 'bg-[#1E88E5] dark:bg-[var(--first-snow-badge)]'
                      : 'bg-[#1E88E5] dark:bg-[var(--first-rain-badge)]'
                  }`}
                >
                  {alignedNotice?.rainText || firstRainWmo.shortText}
                </span>
              </div>
              <div className="mt-0.5 text-[13px] leading-snug text-[#2B6488] dark:text-[var(--ink-secondary)]">
                {alignedNotice
                  ? alignedNotice.detail
                  : `降水概率 ${firstRainHour.prob}%${firstRainHour.precip >= 0.2 ? ` · 约 ${firstRainHour.precip.toFixed(1)}mm/h` : ''} · ${
                      firstRainTag.isSnowLike ? '注意防滑保暖' : '记得带伞'
                    }`}
              </div>
            </div>
          </div>
          <span
            className={`shrink-0 text-[13px] font-semibold ${
              firstRainTag.isSnowLike
                ? 'text-[#1E88E5] dark:text-[var(--first-snow-ink)]'
                : 'text-[#1E88E5] dark:text-[var(--first-rain-ink)]'
            }`}
          >
            {firstRainIdx <= 12 ? '12h临期' : `${firstRainTag.firstBadge}提醒`}
          </span>
        </button>
      )}

      <div
        ref={scrollRef}
        data-horizontal-scroll="true"
        role="region"
        aria-label="未来24小时逐时气温与降水横滑预报"
        tabIndex={0}
        className="no-scrollbar overflow-x-auto overscroll-x-contain focus:outline-none"
      >
        <div className="relative select-none" style={{ width: `${totalW}px` }}>
          <svg width={totalW} height={svgH} className="block overflow-visible" aria-hidden="true">
            <defs>
              <linearGradient id={strokeId} x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="var(--temp-high)" />
                <stop offset="50%" stopColor="var(--accent-ochre)" />
                <stop offset="100%" stopColor="var(--accent-celadon)" />
              </linearGradient>
              <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent-ochre)" stopOpacity="0.16" />
                <stop offset="100%" stopColor="var(--accent-ochre)" stopOpacity="0" />
              </linearGradient>
            </defs>

            {areaPath && <path d={areaPath} fill={`url(#${fillId})`} />}
            {curvePath && (
              <path
                d={curvePath}
                fill="none"
                stroke={`url(#${strokeId})`}
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            )}

            {pts.map((p, idx) => {
              const isAct = idx === activeIdx;
              const isFirstRain = idx === firstRainIdx;
              const isFirstSnow = Boolean(isFirstRain && firstRainTag?.isSnowLike);
              const firstBadgeColor = isFirstSnow ? 'var(--first-snow-badge)' : 'var(--first-rain-badge)';
              const firstInkColor = isFirstSnow ? 'var(--first-snow-ink)' : 'var(--first-rain-ink)';
              return (
                <g key={idx} className="cursor-pointer" onClick={() => onSelectIdx(idx)}>
                  <line
                    x1={p.x}
                    y1={p.y + 6}
                    x2={p.x}
                    y2={svgH}
                    stroke={isFirstRain ? firstBadgeColor : isAct ? 'var(--accent-celadon)' : 'var(--chart-grid)'}
                    strokeOpacity={isFirstRain || isAct ? 0.7 : 0.9}
                    strokeWidth={isFirstRain ? 1.8 : isAct ? 1.3 : 0.9}
                    strokeDasharray="2 2"
                  />
                  {(isAct || isFirstRain) && (
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isFirstRain ? 9 : 7.5}
                      fill={isFirstRain ? firstBadgeColor : 'var(--accent-celadon)'}
                      fillOpacity="0.18"
                    />
                  )}
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={isFirstRain ? 5 : isAct ? 4.5 : 3.5}
                    fill={isFirstRain ? firstBadgeColor : 'var(--chart-node-core)'}
                    stroke={
                      isFirstRain
                        ? 'var(--chart-node-core)'
                        : idx < 10
                          ? 'var(--accent-terracotta)'
                          : 'var(--accent-celadon)'
                    }
                    strokeWidth={isFirstRain || isAct ? 2.4 : 2}
                  />
                  {/* 大号清晰每小时温度（16px） */}
                  <text
                    x={p.x}
                    y={p.y - 11}
                    textAnchor="middle"
                    fontSize={isFirstRain || isAct ? '17' : '16'}
                    fontWeight="700"
                    fill={isFirstRain ? firstInkColor : isAct ? 'var(--accent-celadon)' : 'var(--ink-primary)'}
                  >
                    {Math.round(p.temp)}°
                  </text>
                </g>
              );
            })}
          </svg>

          <div className="mt-1 flex items-stretch px-1">
            {list.map((h, idx) => {
              const isAct = idx === activeIdx;
              const isFirstRain = idx === firstRainIdx;
              const wmo = getWeatherInfo(h.code, h.wxKey);
              const precipTag = getHourlyPrecipTag(h);
              const rain = precipTag.show;
              const label =
                idx === 0
                  ? '现在'
                  : h.hourLabel === '00:00'
                    ? `${h.dateLabel.slice(3)}日`
                    : h.hourLabel;

              return (
                <button
                  key={h.time}
                  type="button"
                  onClick={() => onSelectIdx(idx)}
                  style={{ width: `${colW}px` }}
                  className={`relative flex shrink-0 flex-col items-center justify-between gap-1 rounded-2xl px-1 py-2 transition ${
                    isFirstRain
                      ? precipTag.isSnowLike
                        ? 'border border-[#5EB1E5] bg-gradient-to-b from-[#dcf1fc] to-[#eef8fd] shadow-xs dark:border-[#CCDDF2]/38 dark:from-[#1E2E3E] dark:to-[#16222E]'
                        : 'border border-[#5EB1E5] bg-gradient-to-b from-[#dcf1fc] to-[#eef8fd] shadow-xs dark:border-[#6DB8EE]/42 dark:from-[#192F42] dark:to-[#152431]'
                      : isAct
                        ? 'bg-[var(--bg-card-tint)]'
                        : ''
                  }`}
                >
                  {/* 首次降水特别徽标（按相态渲染首雪/雨雪/冻雨/冰雹/首雨） */}
                  {isFirstRain ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10.5px] leading-none font-bold text-[#F2F8FF] shadow-2xs ${
                        precipTag.isSnowLike
                          ? 'bg-[#1E88E5] dark:bg-[var(--first-snow-badge)]'
                          : 'bg-[#1E88E5] dark:bg-[var(--first-rain-badge)]'
                      }`}
                    >
                      {precipTag.firstBadge || '首雨'}
                    </span>
                  ) : (
                    <span className="h-[15px]" />
                  )}

                  {/* 超大 36px 首次降水图标 vs 大号 27px 常规天气图标 */}
                  <div className="flex h-[36px] items-center justify-center">
                    <WeatherIcon
                      code={h.code}
                      wxKey={h.wxKey}
                      isNight={!h.isDay}
                      size={isFirstRain ? 36 : 27}
                    />
                  </div>

                  {/* 大号明确中文天气状态（晴 / 多云 / 阴 / 小雪 / 雨夹雪 / 小雨） */}
                  <span
                    className={`max-w-[68px] truncate leading-tight ${
                      isFirstRain
                        ? precipTag.isSnowLike
                          ? 'text-[15.5px] font-bold text-[var(--first-snow-ink)]'
                          : 'text-[15.5px] font-bold text-[var(--first-rain-ink)]'
                        : rain
                          ? precipTag.isSnowLike
                            ? 'text-[14.5px] font-semibold text-[var(--snow)]'
                            : 'text-[14.5px] font-semibold text-[#1E75A8] dark:text-[var(--precip)]'
                          : 'text-[14.5px] font-medium text-[var(--ink-primary)]'
                    }`}
                  >
                    {wmo.shortText}
                  </span>

                  {/* 仅降水槽位显示对应相态副标签，无降水保持留白清爽 */}
                  <div className="flex h-[18px] items-center justify-center">
                    {rain && (
                      <span
                        className={`inline-flex items-center gap-0.5 text-[12.5px] tabular-nums ${
                          isFirstRain
                            ? precipTag.isSnowLike
                              ? 'font-bold text-[var(--first-snow-ink)]'
                              : 'font-bold text-[var(--first-rain-ink)]'
                            : precipTag.isSnowLike
                              ? 'font-medium text-[var(--snow)]'
                              : 'font-medium text-[#2A7FA8] dark:text-[var(--precip)]'
                        }`}
                      >
                        {precipTag.isSnowLike ? (
                          <Snowflake className="h-3.5 w-3.5 opacity-85" aria-hidden="true" />
                        ) : (
                          <Droplets className="h-3.5 w-3.5 opacity-85" aria-hidden="true" />
                        )}
                        {precipTag.label}
                      </span>
                    )}
                  </div>

                  {/* 时间刻度 */}
                  <span
                    className={`text-[14px] tabular-nums ${
                      isFirstRain
                        ? precipTag.isSnowLike
                          ? 'font-bold text-[#114A78] dark:text-[var(--first-snow-ink)]'
                          : 'font-bold text-[#114A78] dark:text-[var(--first-rain-ink)]'
                        : isAct
                          ? 'font-semibold text-[var(--accent-celadon)]'
                          : 'text-[var(--ink-secondary)]'
                    }`}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
