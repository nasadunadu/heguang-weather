import { Snowflake, Umbrella } from 'lucide-react';
import { useId } from 'react';
import { getPrecipPhase, getWeatherInfo } from '../../constants/weather';
import type { DailyForecast } from '../../types/weather';
import {
  aqiTagFromValue,
  formatDateParts,
  getRelativeDayLabel,
  getTodayYmdInTz,
  windDirToZh,
  windSpeedToLevel,
} from '../../utils/format';
import { WeatherIcon } from '../common/WeatherIcon';

export type Day15ChartMode = 'line' | 'bar';

interface Day15MultiColumnProps {
  yesterday: DailyForecast | null;
  daily16: DailyForecast[];
  selectedDate: string;
  onSelectDate: (date: string, indexIn16: number) => void;
  timezone?: string;
  mode?: Day15ChartMode;
  compact?: boolean;
}

function buildSmoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const midX = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${midX} ${p0.y.toFixed(1)}, ${midX} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

/**
 * 100% 吸收墨迹天气 15 天「折线 | 柱状」黄金排版比例 + 和光同尘宣纸青黛配色：
 * - 折线模式：暖橙/冰青柔和温带渐变 + 昼夜活态图标坐落折线节点 + 黄金 12–15px 清晰字号
 * - 柱状模式：每日高低温度圆角渐变竖柱（顶标最高温、底标最低温）+ 降水概率柱
 * - 无雨日干净留白，有雨日清晰标注 ☂ XX%
 */
export function Day15MultiColumn({
  yesterday,
  daily16,
  selectedDate,
  onSelectDate,
  timezone = 'Asia/Shanghai',
  mode = 'line',
  compact = false,
}: Day15MultiColumnProps) {
  const todayYmd = getTodayYmdInTz(timezone);
  const uid = useId().replace(/:/g, '');
  const warmId = `d15Warm-${uid}`;
  const coolId = `d15Cool-${uid}`;
  const days15 = daily16.slice(0, 15);
  const columns: { item: DailyForecast; isYesterday: boolean; idx16: number }[] = [
    ...(yesterday ? [{ item: yesterday, isYesterday: true, idx16: -1 }] : []),
    ...days15.map((item, idx) => ({ item, isYesterday: false, idx16: idx })),
  ];

  const colW = compact ? 70 : 74;
  const totalW = columns.length * colW;
  const chartH = compact ? 148 : 160;
  const padTop = 32;
  const padBottom = 30;

  const allTemps = columns.flatMap((c) => [c.item.tmax, c.item.tmin]);
  const maxT = Math.max(...allTemps);
  const minT = Math.min(...allTemps);
  const spanT = Math.max(5, maxT - minT);

  const yOf = (t: number) => padTop + ((maxT - t) / spanT) * (chartH - padTop - padBottom);

  const highPts = columns.map((c, i) => ({ x: i * colW + colW / 2, y: yOf(c.item.tmax), t: c.item.tmax }));
  const lowPts = columns.map((c, i) => ({ x: i * colW + colW / 2, y: yOf(c.item.tmin), t: c.item.tmin }));

  const highPath = buildSmoothPath(highPts);
  const lowPath = buildSmoothPath(lowPts);

  const highBand =
    highPts.length > 1
      ? `${highPath} L ${highPts[highPts.length - 1].x.toFixed(1)} ${(
          Math.max(...highPts.map((p) => p.y)) + 26
        ).toFixed(1)} L ${highPts[0].x.toFixed(1)} ${(Math.max(...highPts.map((p) => p.y)) + 26).toFixed(1)} Z`
      : '';

  const lowBand =
    lowPts.length > 1
      ? `${lowPath} L ${lowPts[lowPts.length - 1].x.toFixed(1)} ${chartH} L ${lowPts[0].x.toFixed(1)} ${chartH} Z`
      : '';

  return (
    <div
      data-horizontal-scroll="true"
      role="region"
      aria-label="15天逐日气温折线与柱状预报横滑区域"
      tabIndex={0}
      className="no-scrollbar overflow-x-auto overscroll-x-contain focus:outline-none"
    >
      <div className="relative select-none" style={{ width: `${totalW}px` }}>
        {/* 选中日柔和立柱高亮（无全局 layoutId，多城并存零飞跳） */}
        <div className="pointer-events-none absolute inset-y-1 left-0 right-0 flex">
          {columns.map((col) => {
            const isSel = col.item.date === selectedDate;
            return (
              <div key={`bg-${col.item.date}`} style={{ width: `${colW}px` }} className="relative h-full">
                {isSel && (
                  <div className="absolute inset-x-0.5 inset-y-0 rounded-2xl border border-[#d7e5e9] bg-[var(--bg-card-tint)]/85 shadow-[0_6px_18px_-10px_rgba(36,91,122,0.22)] dark:border-[#76B8C7]/45 dark:bg-[var(--bg-card-tint)]" />
                )}
              </div>
            );
          })}
        </div>

        {/* 1. 顶部：星期(15px) + 日期(12px) + 白天天气(14.5px) */}
        <div className="relative flex pt-3 pb-1">
          {columns.map((col) => {
            const fp = formatDateParts(col.item.date);
            const wmo = getWeatherInfo(col.item.code, col.item.wxKey);
            const isToday = !col.isYesterday && col.item.date === todayYmd;
            const dayLabel = col.isYesterday ? '昨天' : getRelativeDayLabel(col.item.date, timezone);
            const isSel = col.item.date === selectedDate;

            return (
              <button
                key={`top-${col.item.date}`}
                type="button"
                onClick={() => !col.isYesterday && onSelectDate(col.item.date, col.idx16)}
                style={{ width: `${colW}px` }}
                className={`flex shrink-0 flex-col items-center gap-0.5 text-center ${
                  col.isYesterday ? 'cursor-default opacity-50' : 'cursor-pointer'
                }`}
              >
                <span
                  className={`text-[15.5px] leading-tight ${
                    isSel || isToday
                      ? 'font-semibold text-[var(--accent-celadon)]'
                      : 'font-medium text-[var(--ink-primary)]'
                  }`}
                >
                  {dayLabel}
                </span>
                <span className="text-[13px] text-[var(--ink-muted)]">{fp.md}</span>
                <span className="mt-1.5 max-w-[68px] truncate text-[16.5px] font-semibold text-[var(--ink-primary)]">
                  {wmo.shortText}
                </span>
              </button>
            );
          })}
        </div>

        {/* 2. 中段核心区：折线模式（双线+渐变温带+图标坐落节点） vs 柱状模式（渐变温差竖柱） */}
        {mode === 'line' ? (
          <div className="relative" style={{ height: `${chartH}px` }}>
            <svg width={totalW} height={chartH} className="block overflow-visible" aria-hidden="true">
              <defs>
                <linearGradient id={warmId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#E49B58" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#E49B58" stopOpacity="0" />
                </linearGradient>
                <linearGradient id={coolId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#66A6BE" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#66A6BE" stopOpacity="0" />
                </linearGradient>
              </defs>

              {highBand && <path d={highBand} fill={`url(#${warmId})`} />}
              {lowBand && <path d={lowBand} fill={`url(#${coolId})`} />}

              <path
                d={highPath}
                fill="none"
                stroke="var(--temp-high)"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d={lowPath}
                fill="none"
                stroke="var(--temp-low)"
                strokeWidth="2"
                strokeLinecap="round"
              />

              {highPts.map((p, idx) => (
                <text
                  key={`ht-${idx}`}
                  x={p.x}
                  y={p.y - 16}
                  textAnchor="middle"
                  fontSize="14"
                  fontWeight="600"
                  fill={columns[idx].isYesterday ? '#8D9BA3' : 'var(--ink-primary)'}
                >
                  {Math.round(p.t)}°
                </text>
              ))}
              {lowPts.map((p, idx) => (
                <text
                  key={`lt-${idx}`}
                  x={p.x}
                  y={p.y + 26}
                  textAnchor="middle"
                  fontSize="14"
                  fontWeight="500"
                  fill={columns[idx].isYesterday ? '#8D9BA3' : 'var(--ink-secondary)'}
                >
                  {Math.round(p.t)}°
                </text>
              ))}
            </svg>

            {/* 昼夜活态图标精准坐落在折线节点上（1:1 复刻墨迹干净高级布局） */}
            {columns.map((col, idx) => (
              <button
                key={`nodes-${col.item.date}`}
                type="button"
                onClick={() => !col.isYesterday && onSelectDate(col.item.date, col.idx16)}
                aria-label={`${formatDateParts(col.item.date).zhDate} 最高${Math.round(col.item.tmax)}度 最低${Math.round(col.item.tmin)}度`}
                className={`pointer-events-auto absolute top-0 h-full ${
                  col.isYesterday ? 'cursor-default opacity-50' : 'cursor-pointer'
                }`}
                style={{ left: `${idx * colW}px`, width: `${colW}px` }}
              >
                <span
                  className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2"
                  style={{ top: `${highPts[idx].y}px` }}
                >
                  <WeatherIcon code={col.item.code} wxKey={col.item.wxKey} size={24} />
                </span>
                <span
                  className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2"
                  style={{ top: `${lowPts[idx].y}px` }}
                >
                  <WeatherIcon code={col.item.nightCode} wxKey={col.item.nightWxKey} isNight size={22} />
                </span>
              </button>
            ))}
          </div>
        ) : (
          /* 柱状模式：高低温度竖柱（暖橙→青黛渐变圆角柱 + 图标） */
          <div className="relative flex" style={{ height: `${chartH}px` }}>
            {columns.map((col, idx) => {
              const topY = highPts[idx].y;
              const botY = lowPts[idx].y;
              const barH = Math.max(16, botY - topY);
              return (
                <button
                  key={`bar-${col.item.date}`}
                  type="button"
                  onClick={() => !col.isYesterday && onSelectDate(col.item.date, col.idx16)}
                  style={{ width: `${colW}px` }}
                  className={`relative h-full shrink-0 ${
                    col.isYesterday ? 'cursor-default opacity-50' : 'cursor-pointer'
                  }`}
                >
                  <span
                    className="absolute left-1/2 -translate-x-1/2 text-[14px] font-semibold text-[var(--ink-primary)]"
                    style={{ top: `${Math.max(4, topY - 22)}px` }}
                  >
                    {Math.round(col.item.tmax)}°
                  </span>
                  <span
                    className="absolute left-1/2 w-3.5 -translate-x-1/2 rounded-full bg-gradient-to-b from-[#df894b] via-[#8ab3bd] to-[#2e6f88] transition-all duration-300"
                    style={{ top: `${topY}px`, height: `${barH}px` }}
                  />
                  <span
                    className="absolute left-1/2 -translate-x-1/2 text-[14px] font-medium text-[var(--ink-secondary)]"
                    style={{ top: `${Math.min(chartH - 20, topY + barH + 5)}px` }}
                  >
                    {Math.round(col.item.tmin)}°
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* 3. 底部：降水概率（仅降雨日显示，无雨干净留白） + 夜间天气 + 风向风级 + 优/良胶囊 */}
        <div className="relative flex pt-1 pb-3.5">
          {columns.map((col) => {
            const prob = col.item.prob;
            const showRain = prob >= 25 || col.item.precip >= 0.5;
            const dayPhase = getPrecipPhase(
              col.item.code,
              col.item.wxKey,
              (col.item.tmax + col.item.tmin) / 2
            );
            const isSnowCol =
              dayPhase === 'snow' || dayPhase === 'sleet' || dayPhase === 'freezing_rain';
            const nightWmo = getWeatherInfo(col.item.nightCode, col.item.nightWxKey);
            const windDir = windDirToZh(col.item.windDir);
            const windLv = windSpeedToLevel(col.item.windMax);
            const aqiTag = aqiTagFromValue(col.item.aqiEstimate);
            const pillStyle =
              aqiTag.colorKey === 'jade'
                ? 'bg-[#4f9a79] text-white dark:bg-[#243B3A] dark:text-[#75D2A8] dark:border dark:border-[#365B52]'
                : aqiTag.colorKey === 'ochre'
                  ? 'bg-[#d8a748] text-white dark:bg-[#363830] dark:text-[#E4C068] dark:border dark:border-[#5B553C]'
                  : aqiTag.colorKey === 'amber'
                    ? 'bg-[#cf7249] text-white dark:bg-[#38322F] dark:text-[#EF9D63] dark:border dark:border-[#5F493A]'
                    : aqiTag.colorKey === 'rose'
                      ? 'bg-[#b54938] text-white dark:bg-[#382D31] dark:text-[#EF7A6E] dark:border dark:border-[#5F3D3E]'
                      : aqiTag.colorKey === 'purple'
                        ? 'bg-[#7e4c92] text-white dark:bg-[#333142] dark:text-[#CE93DC] dark:border dark:border-[#544663]'
                        : 'bg-[#7a2e3e] text-white dark:bg-[#4B222F] dark:text-[#EA95A1] dark:border dark:border-[#5D464F]';

            return (
              <button
                key={`bot-${col.item.date}`}
                type="button"
                onClick={() => !col.isYesterday && onSelectDate(col.item.date, col.idx16)}
                style={{ width: `${colW}px` }}
                className={`flex shrink-0 flex-col items-center gap-1 text-center ${
                  col.isYesterday ? 'cursor-default opacity-50' : 'cursor-pointer'
                }`}
              >
                <div className="flex h-[20px] items-center justify-center">
                  {showRain ? (
                    <span className="inline-flex items-center gap-0.5 text-[13px] font-medium text-[#2d7ea4] dark:text-[var(--precip)]">
                      {isSnowCol ? (
                        <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Umbrella className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {prob}%
                    </span>
                  ) : null}
                </div>

                <span className="max-w-[68px] truncate text-[16.5px] font-semibold text-[var(--ink-primary)]">
                  {nightWmo.shortText}
                </span>

                <div className="mt-0.5 leading-[1.35]">
                  <div className="text-[13.5px] text-[var(--ink-secondary)]">{windDir}</div>
                  <div className="text-[13px] text-[var(--ink-muted)]">{windLv}级</div>
                </div>

                <span
                  className={`mt-1 inline-block min-w-[46px] rounded-full px-2.5 py-0.5 text-[13px] font-medium ${pillStyle}`}
                >
                  {aqiTag.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
