import { ChevronRight, History, Maximize2, Umbrella } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getWmoInfo } from '../../constants/weather';
import { fetchLastYearPeriod, type HistoricalDayPoint } from '../../services/historicalApi';
import type { Daily40Point, WeatherBundle } from '../../types/weather';
import { formatDateParts } from '../../utils/format';
import { BrandHeader } from '../common/BrandHeader';
import { WeatherIcon } from '../common/WeatherIcon';
import { Day40Chart } from './Day40Chart';
import { Day40FullscreenModal } from './Day40FullscreenModal';

interface Day40ViewProps {
  bundle: WeatherBundle;
  canGoBack: boolean;
  loading: boolean;
  onBack: () => void;
  onOpenCities: () => void;
  onOpenSettings: () => void;
  onRefresh: () => void;
}

const WEEK_SUN_HEADS = ['日', '一', '二', '三', '四', '五', '六'];

function isRainDay(d: Daily40Point): boolean {
  return d.tier === 'deterministic' ? d.precip >= 1.0 || d.prob >= 55 : d.prob >= 45 || d.precip >= 1.2;
}

function parseYmd(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function formatYmd(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 40 天降水雨滴点阵交互条 */
function Rain40Strip({
  days,
  selectedIdx,
  onSelectIdx,
}: {
  days: Daily40Point[];
  selectedIdx: number;
  onSelectIdx: (idx: number) => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const W = 360;
  const H = 84;
  const padL = 12;
  const padR = 12;
  const plotW = W - padL - padR;

  const safeIdx = Math.max(0, Math.min(days.length - 1, selectedIdx));
  const selDay = days[safeIdx] || days[0];
  const selFp = formatDateParts(selDay.date);
  const selWmo = getWmoInfo(selDay.code);
  const selRain = isRainDay(selDay);

  const pickIdx = useCallback(
    (clientX: number) => {
      if (!svgRef.current || !days.length) return;
      const rect = svgRef.current.getBoundingClientRect();
      if (!rect.width) return;
      const svgX = ((clientX - rect.left) / rect.width) * W;
      const clamped = Math.max(padL, Math.min(W - padR, svgX));
      const idx = Math.round(((clamped - padL) / plotW) * (days.length - 1));
      onSelectIdx(Math.max(0, Math.min(days.length - 1, idx)));
    },
    [days.length, onSelectIdx, plotW]
  );

  if (!days.length) return null;

  const xOf = (i: number) => padL + (i / Math.max(1, days.length - 1)) * plotW;
  const xTickIndices = [0, 14, 27, days.length - 1];
  const selX = xOf(safeIdx);

  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div
          className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-medium ${
            selRain ? 'bg-[#1E88E5] text-white' : 'bg-[#eef2f4] text-[var(--ink-primary)]'
          }`}
        >
          <span className="truncate">
            {selFp.zhDate} {selWmo.shortText}
            {selRain
              ? ` · 概率 ${selDay.prob}%${selDay.precip >= 0.5 ? ` · ${selDay.precip}mm` : ''}`
              : ' · 无明显降水'}
          </span>
        </div>
        <span className="shrink-0 text-[11.5px] text-[var(--ink-muted)]">左右滑看每日</span>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          pickIdx(e.clientX);
        }}
        onPointerMove={(e) => {
          if (dragging || e.pointerType === 'mouse') pickIdx(e.clientX);
        }}
        onPointerUp={(e) => {
          if (dragging) {
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            setDragging(false);
          }
        }}
        onPointerCancel={() => setDragging(false)}
        style={{ touchAction: 'none' }}
        className="w-full cursor-ew-resize select-none overflow-visible"
        role="img"
        aria-label="未来40天降水点阵交互条"
      >
        <line
          x1={selX}
          y1={6}
          x2={selX}
          y2={56}
          stroke={selRain ? '#1E88E5' : '#8A9CA6'}
          strokeWidth="1.2"
          strokeDasharray="2 2"
          strokeOpacity="0.65"
        />

        {days.map((d, i) => {
          const cx = xOf(i);
          const rain = isRainDay(d);
          const active = i === safeIdx;
          const heavy = d.precip >= 8 || d.prob >= 75;

          if (rain) {
            const s = active ? 1.32 : heavy ? 1.08 : 0.92;
            const cy = 28;
            return (
              <g key={d.date} transform={`translate(${cx.toFixed(1)}, ${cy}) scale(${s})`}>
                <path
                  d="M0 -6.2 C2.8 -1.8, 3.8 1.2, 3.8 2.8 A3.8 3.8 0 1 1 -3.8 2.8 C-3.8 1.2, -2.8 -1.8, 0 -6.2 Z"
                  fill={active ? '#1665A3' : heavy ? '#1E88E5' : '#58A8E0'}
                />
                {active && <circle cx="0" cy="2.8" r="7.2" fill="none" stroke="#1E88E5" strokeWidth="1.1" strokeOpacity="0.45" />}
              </g>
            );
          }

          return (
            <g key={d.date}>
              <circle cx={cx} cy={30} r={active ? 3.8 : 2.3} fill={active ? '#5E7482' : '#D3DBDF'} />
              {active && <circle cx={cx} cy={30} r="6.8" fill="none" stroke="#5E7482" strokeWidth="1" strokeOpacity="0.35" />}
            </g>
          );
        })}

        <line x1={xOf(15.5)} y1={12} x2={xOf(15.5)} y2={52} stroke="#D5DCE0" strokeWidth="0.9" strokeDasharray="2 2" />

        {xTickIndices.map((ti) => (
          <text
            key={ti}
            x={xOf(ti)}
            y={74}
            textAnchor={ti === 0 ? 'start' : ti === days.length - 1 ? 'end' : 'middle'}
            fontSize="11.5"
            fill="#83929B"
          >
            {formatDateParts(days[ti].date).mdDot}
          </text>
        ))}
      </svg>
    </div>
  );
}

interface CalendarCell {
  dateStr: string;
  dayNum: number;
  monthNum: number;
  kind: 'past' | 'forecast' | 'history';
  dayIdx: number;
  point?: Daily40Point;
  isCooling?: boolean;
}

interface CalendarPage {
  key: string;
  label: string;
  cells: CalendarCell[];
}

export function Day40View({
  bundle,
  canGoBack,
  loading,
  onBack,
  onOpenCities,
  onOpenSettings,
  onRefresh,
}: Day40ViewProps) {
  const { location, daily40, stats40 } = bundle;
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [selectedHistDate, setSelectedHistDate] = useState<string | null>(null);
  const [historicalMap, setHistoricalMap] = useState<Record<string, HistoricalDayPoint>>({});
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [calPageIdx, setCalPageIdx] = useState(0);

  const calendarSectionRef = useRef<HTMLElement | null>(null);
  const calTrackRef = useRef<HTMLDivElement | null>(null);
  const calSuppressRef = useRef(0);

  const safeIdx = Math.max(0, Math.min(daily40.length - 1, selectedIdx));
  const selDay = daily40[safeIdx] || daily40[0];
  const selParts = formatDateParts(selDay.date);
  const selWmo = getWmoInfo(selDay.code);

  const coolingDateSet = useMemo(() => {
    const s = new Set<string>();
    for (let i = 1; i < daily40.length; i++) {
      const dropMax = daily40[i - 1].tmax - daily40[i].tmax;
      const dropMean = daily40[i - 1].tmean - daily40[i].tmean;
      if (dropMax >= 4.2 || dropMean >= 3.6) {
        s.add(daily40[i].date);
      }
    }
    return s;
  }, [daily40]);

  /**
   * 精确 2 页 × 4 周 = 56 格完美对齐日历（彻底消灭第 2 页拉长畸形 + 40 天后自动补齐去年历史同期！）：
   * - 第 1 页：4 周 28 格（首行前导非 40 天日期浅灰占位）
   * - 第 2 页：同样整整 4 周 28 格（前段为第 27–40 天预报，后段自动拉取「去年历史同期」真实实况补满！）
   */
  const { calendarPages, trailingHistoryDates } = useMemo(() => {
    if (!daily40.length) return { calendarPages: [] as CalendarPage[], trailingHistoryDates: [] as string[] };
    const byDate = new Map<string, { idx: number; point: Daily40Point }>();
    daily40.forEach((p, idx) => byDate.set(p.date, { idx, point: p }));

    const firstDt = parseYmd(daily40[0].date);
    const lastDt = parseYmd(daily40[daily40.length - 1].date);

    // 起始回退到当周周日
    const gridStart = new Date(firstDt);
    gridStart.setDate(gridStart.getDate() - gridStart.getDay());

    // 固定 56 格（刚好 2 页 × 4 周），确保第 1 页与第 2 页行高、视觉结构 1:1 严丝合缝！
    const allCells: CalendarCell[] = [];
    const histDates: string[] = [];
    const cur = new Date(gridStart);
    for (let k = 0; k < 56; k++) {
      const ds = formatYmd(cur);
      const hit = byDate.get(ds);
      if (hit) {
        allCells.push({
          dateStr: ds,
          dayNum: cur.getDate(),
          monthNum: cur.getMonth() + 1,
          kind: 'forecast',
          dayIdx: hit.idx,
          point: hit.point,
          isCooling: coolingDateSet.has(ds),
        });
      } else if (cur < firstDt) {
        allCells.push({
          dateStr: ds,
          dayNum: cur.getDate(),
          monthNum: cur.getMonth() + 1,
          kind: 'past',
          dayIdx: -1,
        });
      } else if (cur > lastDt) {
        histDates.push(ds);
        allCells.push({
          dateStr: ds,
          dayNum: cur.getDate(),
          monthNum: cur.getMonth() + 1,
          kind: 'history',
          dayIdx: -1,
        });
      }
      cur.setDate(cur.getDate() + 1);
    }

    const pages: CalendarPage[] = [
      { key: 'p-0', label: '第1页', cells: allCells.slice(0, 28) },
      { key: 'p-1', label: '第2页', cells: allCells.slice(28, 56) },
    ];
    return { calendarPages: pages, trailingHistoryDates: histDates };
  }, [daily40, coolingDateSet]);

  // 自动拉取 40 天后的「去年历史同期」真实天气（Open-Meteo ERA5，7 天缓存）
  useEffect(() => {
    if (!trailingHistoryDates.length) return;
    let alive = true;
    fetchLastYearPeriod(location.lat, location.lon, trailingHistoryDates).then((map) => {
      if (alive) setHistoricalMap(map);
    });
    return () => {
      alive = false;
    };
  }, [location.lat, location.lon, trailingHistoryDates]);

  const scrollCalendarToPage = useCallback((pageIdx: number) => {
    setCalPageIdx(pageIdx);
    const el = calTrackRef.current;
    if (el && el.clientWidth) {
      calSuppressRef.current = Date.now() + 450;
      el.scrollTo({ left: pageIdx * el.clientWidth, behavior: 'smooth' });
    }
  }, []);

  const handleSelectDay = useCallback(
    (idx: number) => {
      setSelectedHistDate(null);
      setSelectedIdx(idx);
      const target = daily40[idx];
      if (!target) return;
      const pIdx = calendarPages.findIndex((p) => p.cells.some((c) => c.dateStr === target.date));
      if (pIdx >= 0 && pIdx !== calPageIdx) {
        scrollCalendarToPage(pIdx);
      }
    },
    [daily40, calendarPages, calPageIdx, scrollCalendarToPage]
  );

  useEffect(() => {
    const el = calTrackRef.current;
    if (!el) return;
    let timer: number | null = null;
    const sync = () => {
      if (Date.now() < calSuppressRef.current || !el.clientWidth) return;
      const next = Math.max(0, Math.min(calendarPages.length - 1, Math.round(el.scrollLeft / el.clientWidth)));
      setCalPageIdx(next);
    };
    const onScroll = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(sync, 90);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('scrollend', sync);
    return () => {
      if (timer) window.clearTimeout(timer);
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('scrollend', sync);
    };
  }, [calendarPages.length]);

  const rainWindowSummary = useMemo(() => {
    const rainy = daily40.filter(isRainDay);
    if (!rainy.length) return '未来40天整体偏干爽，无显著连续降水过程';
    const first = formatDateParts(rainy[0].date).zhDate;
    const last = formatDateParts(rainy[rainy.length - 1].date).zhDate;
    if (rainy.length === 1) return `预计未来40天有 1 天降水，集中在 ${first} 前后`;
    return `预计未来40天将出现 ${stats40.rainDays} 天降雨，主要分布在 ${first} 至 ${last} 期间`;
  }, [daily40, stats40.rainDays]);

  const selectedHist = selectedHistDate ? historicalMap[selectedHistDate] : null;
  const selectedHistWmo = selectedHist ? getWmoInfo(selectedHist.code) : null;

  return (
    <div className="pb-content-safe">
      <BrandHeader
        bundle={bundle}
        mode="compact"
        pageTag="40天趋势"
        canGoBack={canGoBack}
        loading={loading}
        onBack={onBack}
        onOpenCities={onOpenCities}
        onOpenSettings={onOpenSettings}
        onRefresh={onRefresh}
      />

      <div className="space-y-4 px-3.5 pt-3.5">
        {/* ==================== 卡片 1：40 天温度趋势 ==================== */}
        <section className="paper-card rounded-[24px] p-4">
          <div className="flex items-center justify-between">
            <span className="text-[15px] font-semibold text-[var(--ink-primary)]">温度趋势</span>
            <button
              type="button"
              onClick={() => setFullscreenOpen(true)}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-celadon-soft)] px-3 py-1 text-[12.5px] font-medium text-[var(--accent-celadon)] transition hover:bg-[#d8e8ed]"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>全屏横看</span>
            </button>
          </div>

          <div className="mt-3 mb-4 px-2 text-center">
            <div className="font-serif-editorial flex items-baseline justify-center gap-1 text-[var(--ink-primary)]">
              {stats40.coolingCount > 0 ? (
                <>
                  <span className="text-[40px] leading-none font-semibold tracking-tight text-[var(--accent-celadon)]">
                    {stats40.coolingCount}
                  </span>
                  <span className="text-[20px] font-medium">次降温</span>
                </>
              ) : (
                <span className="text-[28px] leading-none font-semibold text-[var(--accent-celadon)]">温度平稳</span>
              )}
            </div>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--ink-secondary)]">
              预计未来40天
              {stats40.coolingCount > 0 ? `有 ${stats40.coolingCount} 次明显降温，` : '冷暖起伏较缓，'}
              最低温出现在 <strong className="font-semibold text-[var(--ink-primary)]">{formatDateParts(stats40.minDay.date).zhDate}</strong>
              前后（{Math.round(stats40.minDay.tmin)}°），最高温{' '}
              <strong className="font-semibold text-[var(--accent-terracotta)]">{Math.round(stats40.maxDay.tmax)}°</strong>（
              {formatDateParts(stats40.maxDay.date).zhDate}）
            </p>
          </div>

          <Day40Chart
            days={daily40}
            stats={stats40}
            selectedIdx={safeIdx}
            onSelectIdx={handleSelectDay}
          />
        </section>

        {/* ==================== 卡片 2：40 天降水趋势 ==================== */}
        <section className="paper-card rounded-[24px] p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-semibold text-[var(--ink-primary)]">降水趋势</span>
              <span className="rounded-full bg-[#e4f0f3] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-celadon)]">
                全40天畅看
              </span>
            </div>
            <button
              type="button"
              onClick={() => calendarSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="inline-flex items-center gap-0.5 text-[13px] font-medium text-[var(--accent-celadon)]"
            >
              <span>降水日期</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-3 px-2 text-center">
            <div className="font-serif-editorial flex items-baseline justify-center gap-1 text-[var(--ink-primary)]">
              <span className="text-[40px] leading-none font-semibold tracking-tight text-[#1E88E5]">
                {stats40.rainDays}
              </span>
              <span className="text-[20px] font-medium">天降水</span>
            </div>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--ink-secondary)]">{rainWindowSummary}</p>
          </div>

          <Rain40Strip days={daily40} selectedIdx={safeIdx} onSelectIdx={handleSelectDay} />
        </section>

        {/* ==================== 卡片 3：1:1 复刻墨迹极简 4×7 滑页日历 + 40天后去年历史同期 ==================== */}
        <section ref={calendarSectionRef} className="paper-card rounded-[24px] px-4 pt-4 pb-4">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-[16px] font-semibold text-[var(--ink-primary)]">日历模式</h2>
              <span className="rounded-full bg-[#e5f1f8] px-2 py-0.5 text-[11px] font-medium text-[#1E88E5]">
                40天预报 + 去年同期
              </span>
            </div>
            <span className="text-[12px] text-[var(--ink-muted)]">左右滑翻页</span>
          </div>

          {/* 星期表头：日 一 二 三 四 五 六 */}
          <div className="mb-3 grid grid-cols-7 text-center text-[14px] font-normal text-[#4D5D68]">
            {WEEK_SUN_HEADS.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>

          {/* 严格固定 2 页 × 4 行等高网格（items-start content-start 彻底杜绝任何拉长变形！） */}
          <div
            ref={calTrackRef}
            className="no-scrollbar flex items-start snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            {calendarPages.map((page) => (
              <div
                key={page.key}
                className="grid w-full shrink-0 snap-start snap-always content-start items-start grid-cols-7 gap-y-3.5 py-1"
              >
                {page.cells.map((cell) => {
                  // 过去前导占位日期（浅灰数字）
                  if (cell.kind === 'past') {
                    return (
                      <div
                        key={cell.dateStr}
                        className="flex h-[74px] flex-col items-center justify-start pt-[21px] text-center"
                      >
                        <span className="text-[16px] leading-none font-normal text-[#C2C9CE] tabular-nums">
                          {cell.dayNum === 1 ? `${cell.monthNum}月` : cell.dayNum}
                        </span>
                      </div>
                    );
                  }

                  // 40 天之后补齐的「去年历史同期」真实天气（带暖杏色「去年」标）
                  if (cell.kind === 'history') {
                    const hist = historicalMap[cell.dateStr];
                    const isSel = selectedHistDate === cell.dateStr;
                    const isFirstOfMonth = cell.dayNum === 1;
                    return (
                      <button
                        key={cell.dateStr}
                        type="button"
                        onClick={() => setSelectedHistDate(cell.dateStr)}
                        className={`flex h-[74px] flex-col items-center justify-start rounded-2xl py-1 transition-colors ${
                          isSel ? 'bg-[#f6eee0] ring-1 ring-[#c49245]/60' : 'active:bg-[#f4f1e8]'
                        }`}
                      >
                        <div className="mb-1 flex h-[17px] items-center justify-center">
                          <span className="inline-flex h-[16px] items-center justify-center rounded-full bg-[#e8d7bc] px-1.5 text-[10px] leading-none font-medium text-[#7b5822]">
                            去年
                          </span>
                        </div>
                        <span className="text-[16px] leading-tight font-normal text-[#6f675b] tabular-nums">
                          {isFirstOfMonth ? `${cell.monthNum}月` : cell.dayNum}
                        </span>
                        <div className="mt-1.5 flex h-[28px] items-center justify-center opacity-85">
                          {hist ? (
                            <WeatherIcon code={hist.code} size={25} />
                          ) : (
                            <span className="text-[11px] text-[var(--ink-muted)]">·</span>
                          )}
                        </div>
                      </button>
                    );
                  }

                  // 今年 1–40 天正式预报
                  const d = cell.point!;
                  const rain = isRainDay(d);
                  const cool = !rain && cell.isCooling;
                  const isSel = !selectedHistDate && cell.dayIdx === safeIdx;
                  const isFirstOfMonth = cell.dayNum === 1;

                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      onClick={() => {
                        setSelectedHistDate(null);
                        setSelectedIdx(cell.dayIdx);
                      }}
                      className={`flex h-[74px] flex-col items-center justify-start rounded-2xl py-1 transition-colors ${
                        isSel ? 'bg-[#e7f3fa] ring-1 ring-[#1E88E5]/50' : 'active:bg-[#f4f1e8]'
                      }`}
                    >
                      <div className="mb-1 flex h-[17px] items-center justify-center">
                        {rain ? (
                          <span className="inline-flex h-[16px] items-center justify-center rounded-full bg-[#1E88E5] px-1.5 text-[10px] leading-none font-medium text-white">
                            降水
                          </span>
                        ) : cool ? (
                          <span className="inline-flex h-[16px] items-center justify-center rounded-full bg-[#7A6898] px-1.5 text-[10px] leading-none font-medium text-white">
                            降温
                          </span>
                        ) : null}
                      </div>

                      <span
                        className={`text-[16px] leading-tight tabular-nums ${
                          isFirstOfMonth
                            ? 'font-medium text-[var(--ink-primary)]'
                            : 'font-normal text-[var(--ink-primary)]'
                        }`}
                      >
                        {isFirstOfMonth ? `${cell.monthNum}月` : cell.dayNum}
                      </span>

                      <div className="mt-1.5 flex h-[28px] items-center justify-center">
                        <WeatherIcon code={d.code} size={26} />
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {/* 经典双分页小圆点 */}
          <div className="mt-3 flex items-center justify-center gap-2">
            {calendarPages.map((p, idx) => (
              <button
                key={p.key}
                type="button"
                onClick={() => scrollCalendarToPage(idx)}
                aria-label={`切换到${p.label}`}
                className="p-1"
              >
                <span
                  className={`block h-1.5 w-1.5 rounded-full transition-colors ${
                    idx === calPageIdx ? 'bg-[#647480]' : 'bg-[#D3DCE2]'
                  }`}
                />
              </button>
            ))}
          </div>

          {/* 底部详情卡：自动区分「今年40天预报」vs「去年历史同期参考」 */}
          {selectedHist && selectedHistWmo ? (
            <div className="mt-4 rounded-2xl border border-[#e6d6bc] bg-[#faf4e8] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <WeatherIcon code={selectedHist.code} size={28} />
                  <div>
                    <div className="flex items-center gap-1.5 text-[15px] font-semibold text-[#5f4318]">
                      <span>
                        {formatDateParts(selectedHist.targetDate).zhDate} · {selectedHistWmo.shortText}
                      </span>
                      <span className="rounded-full bg-[#e8d4b0] px-2 py-0.5 text-[11px] font-semibold text-[#6f4d18]">
                        去年同期实况
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-[12px] text-[#8a6a38]">
                      <History className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>参考去年今日（{selectedHist.sourceDate}）真实观测</span>
                    </div>
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-[15px] font-bold text-[#7c561d]">
                    均温 {selectedHist.tmean.toFixed(1)}°
                  </div>
                  <div className="text-[12.5px] text-[#8a6a38]">
                    {Math.round(selectedHist.tmax)}° / {Math.round(selectedHist.tmin)}°
                  </div>
                </div>
              </div>
              <div className="mt-2.5 flex items-center justify-between border-t border-[#ebd9bd] pt-2.5 text-[12.5px] text-[#7b5d2f]">
                <span>去年当日降水：{selectedHist.precip >= 0.4 ? `${selectedHist.precip}mm` : '基本无雨'}</span>
                <span>40天预报之外的历史参考</span>
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-2xl border border-[#dce6e9] bg-[var(--bg-card-tint)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <WeatherIcon code={selDay.code} size={28} />
                  <div>
                    <div className="text-[15px] font-semibold text-[var(--ink-primary)]">
                      {selParts.zhDate} {selParts.weekday} · {selWmo.shortText}
                    </div>
                    <div className="text-[12px] text-[var(--ink-muted)]">
                      第 {selDay.dayIndex} 天 ·{' '}
                      {selDay.tier === 'deterministic' ? '6模型融合确定性精报' : 'EC46 51成员集合趋势'}
                    </div>
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-[15px] font-bold text-[var(--accent-celadon)]">
                    均温 {selDay.tmean.toFixed(1)}°
                  </div>
                  <div className="text-[12.5px] text-[var(--ink-secondary)]">
                    {Math.round(selDay.tmax)}° / {Math.round(selDay.tmin)}°
                  </div>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#d8e4e8] pt-2.5 text-[12.5px] text-[var(--ink-secondary)]">
                <span className="inline-flex items-center gap-1">
                  <Umbrella className="h-3.5 w-3.5 text-[#1E88E5]" aria-hidden="true" />
                  <span>
                    降水概率 <strong>{selDay.prob}%</strong>
                    {selDay.precip >= 0.4 ? ` · 约 ${selDay.precip}mm` : ' · 基本无雨'}
                  </span>
                </span>
                <span>
                  P10–P90：<strong>{selDay.p10}° ~ {selDay.p90}°</strong>
                </span>
              </div>
            </div>
          )}
        </section>

        <p className="pb-2 text-center text-[12px] text-[var(--ink-muted)]">
          1–16天 6模型精报 · 17–40天 EC46 集合趋势 · 第41天起展示去年历史同期实况（ERA5）
        </p>
      </div>

      <Day40FullscreenModal
        open={fullscreenOpen}
        cityName={location.name}
        days={daily40}
        stats={stats40}
        selectedIdx={safeIdx}
        onSelectIdx={handleSelectDay}
        onClose={() => setFullscreenOpen(false)}
      />
    </div>
  );
}
