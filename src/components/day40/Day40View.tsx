import { Maximize2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchLastYearPeriod, type HistoricalDayPoint } from '../../services/historicalApi';
import type { Daily40Point, ResolvedTheme, WeatherBundle } from '../../types/weather';
import { formatDateParts } from '../../utils/format';
import { buildDay40CoolingDateSet } from '../../utils/presentationLogic';
import { BrandHeader } from '../common/BrandHeader';
import { WeatherIcon } from '../common/WeatherIcon';
import { Day40Chart, isRainDay40 } from './Day40Chart';
import { Day40FeaturedCard } from './Day40FeaturedCard';
import { Day40FullscreenModal } from './Day40FullscreenModal';

interface Day40ViewProps {
  bundle: WeatherBundle;
  canGoBack: boolean;
  loading: boolean;
  resolvedTheme?: ResolvedTheme;
  onBack: () => void;
  onOpenCities: () => void;
  onOpenSettings: () => void;
  onRefresh: () => void;
}

const WEEK_SUN_HEADS = ['日', '一', '二', '三', '四', '五', '六'];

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
  resolvedTheme = 'light',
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

  const calTrackRef = useRef<HTMLDivElement | null>(null);
  const calSuppressRef = useRef(0);

  const safeIdx = Math.max(0, Math.min(daily40.length - 1, selectedIdx));
  const selDay = daily40[safeIdx] || daily40[0];

  const coolingDateSet = useMemo(
    () => buildDay40CoolingDateSet(daily40, stats40.coolingEvents),
    [daily40, stats40.coolingEvents]
  );

  const firstRainIdx = useMemo(() => daily40.findIndex(isRainDay40), [daily40]);

  /**
   * 精确 2 页 × 4 周 = 56 格对齐日历：
   * - 第 1 页：4 周 28 格（首行前导非 40 天日期浅灰占位）
   * - 第 2 页：4 周 28 格（前段为第 27–40 天预报，后段自动补齐「去年历史同期」真实实况）
   */
  const { calendarPages, trailingHistoryDates } = useMemo(() => {
    if (!daily40.length) return { calendarPages: [] as CalendarPage[], trailingHistoryDates: [] as string[] };
    const byDate = new Map<string, { idx: number; point: Daily40Point }>();
    daily40.forEach((p, idx) => byDate.set(p.date, { idx, point: p }));

    const firstDt = parseYmd(daily40[0].date);
    const lastDt = parseYmd(daily40[daily40.length - 1].date);

    const gridStart = new Date(firstDt);
    gridStart.setDate(gridStart.getDate() - gridStart.getDay());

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

  const rainRangeNote = useMemo(() => {
    const rainy = daily40.filter(isRainDay40);
    if (!rainy.length) return '整体偏干爽';
    const first = formatDateParts(rainy[0].date).mdDot;
    const last = formatDateParts(rainy[rainy.length - 1].date).mdDot;
    if (rainy.length === 1) return `降水集中在 ${first}`;
    return `降水分布 ${first}–${last}`;
  }, [daily40]);

  const selectedHist = selectedHistDate ? historicalMap[selectedHistDate] : null;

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

      <div className="space-y-3.5 px-3.5 pt-3">
        {/* ==================== 卡片 1：40 天温雨一体趋势（气温曲线 + 正下方降雨水滴点行） ==================== */}
        <section className="paper-card rounded-[24px] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-[15.5px] font-semibold text-[var(--ink-primary)]">温雨趋势</span>
              <span className="rounded-full bg-[var(--accent-celadon-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-celadon)]">
                全40天畅看
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFullscreenOpen(true)}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-celadon-soft)] px-3 py-1 text-[12px] font-medium text-[var(--accent-celadon)] transition hover:opacity-90"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>全屏横看</span>
            </button>
          </div>

          {/* 温雨双 KPI 紧凑抬头 */}
          <div className="paper-card-soft mt-2.5 mb-3 rounded-2xl px-3 py-2.5">
            <div className="flex items-center justify-around gap-2">
              <div className="flex items-baseline gap-1 text-[var(--ink-primary)]">
                {stats40.coolingCount > 0 ? (
                  <>
                    <span className="font-serif-editorial text-[30px] leading-none font-bold tracking-tight tabular-nums text-[var(--accent-celadon)]">
                      {stats40.coolingCount}
                    </span>
                    <span className="text-[15px] font-semibold">次降温</span>
                  </>
                ) : (
                  <span className="font-serif-editorial text-[22px] leading-none font-bold text-[var(--accent-celadon)]">
                    温度平稳
                  </span>
                )}
              </div>

              <span className="h-6 w-px bg-[var(--border-strong)]" aria-hidden="true" />

              <button
                type="button"
                onClick={() => {
                  if (firstRainIdx >= 0) handleSelectDay(firstRainIdx);
                }}
                disabled={firstRainIdx < 0}
                className="flex items-baseline gap-1 text-[var(--ink-primary)] transition active:scale-95 disabled:opacity-80"
                title={firstRainIdx >= 0 ? '点击跳转至首个降水日' : undefined}
              >
                <span className="font-serif-editorial text-[30px] leading-none font-bold tracking-tight tabular-nums text-[#1E88E5] dark:text-[var(--precip)]">
                  {stats40.rainDays}
                </span>
                <span className="text-[15px] font-semibold">天降水</span>
              </button>
            </div>

            <p className="mt-1.5 text-center text-[12px] leading-relaxed text-[var(--ink-secondary)]">
              最高 <strong className="font-semibold text-[var(--accent-terracotta)]">{Math.round(stats40.maxDay.tmax)}°</strong>
              （{formatDateParts(stats40.maxDay.date).mdDot}）· 最低{' '}
              <strong className="font-semibold text-[var(--ink-primary)]">{Math.round(stats40.minDay.tmin)}°</strong>
              （{formatDateParts(stats40.minDay.date).mdDot}）· {rainRangeNote}
            </p>
          </div>

          <Day40Chart
            days={daily40}
            stats={stats40}
            selectedIdx={safeIdx}
            onSelectIdx={handleSelectDay}
            resolvedTheme={resolvedTheme}
          />
        </section>

        {/* ==================== 卡片 2：置顶高颜值天气卡 + 4×7 滑页日历（40天预报 + 去年同期） ==================== */}
        <section className="paper-card rounded-[24px] px-4 pt-4 pb-3.5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-[15.5px] font-semibold text-[var(--ink-primary)]">日历模式</h2>
              <span className="rounded-full bg-[#e5f1f8] px-2 py-0.5 text-[11px] font-medium text-[#1E88E5] dark:bg-[var(--precip-soft)] dark:text-[var(--precip)]">
                40天预报 + 去年同期
              </span>
            </div>
            <span className="text-[12px] text-[var(--ink-muted)]">左右滑翻页</span>
          </div>

          {/* 置顶精美单日天气卡（点击下方任意日期，此卡即时换肤更新） */}
          <div className="mb-3.5">
            <Day40FeaturedCard
              day={selDay}
              stats={stats40}
              isCooling={coolingDateSet.has(selDay.date)}
              historical={selectedHist}
              resolvedTheme={resolvedTheme}
            />
          </div>

          {/* 星期表头：日 一 二 三 四 五 六 */}
          <div className="mb-2 grid grid-cols-7 text-center text-[13px] font-medium text-[var(--ink-muted)]">
            {WEEK_SUN_HEADS.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>

          {/* 严格固定 2 页 × 4 行等高网格 */}
          <div
            ref={calTrackRef}
            className="no-scrollbar flex items-start snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            {calendarPages.map((page) => (
              <div
                key={page.key}
                className="grid w-full shrink-0 snap-start snap-always content-start items-start grid-cols-7 gap-y-2 py-0.5"
              >
                {page.cells.map((cell) => {
                  // 过去前导占位日期
                  if (cell.kind === 'past') {
                    return (
                      <div
                        key={cell.dateStr}
                        className="flex h-[68px] flex-col items-center justify-start pt-[19px] text-center"
                      >
                        <span className="text-[15.5px] leading-none font-normal text-[#C2C9CE] tabular-nums dark:text-[var(--ink-tertiary)]">
                          {cell.dayNum === 1 ? `${cell.monthNum}月` : cell.dayNum}
                        </span>
                      </div>
                    );
                  }

                  // 40 天之后补齐的「去年历史同期」真实天气
                  if (cell.kind === 'history') {
                    const hist = historicalMap[cell.dateStr];
                    const isSel = selectedHistDate === cell.dateStr;
                    const isFirstOfMonth = cell.dayNum === 1;
                    return (
                      <button
                        key={cell.dateStr}
                        type="button"
                        onClick={() => setSelectedHistDate(cell.dateStr)}
                        className={`flex h-[68px] flex-col items-center justify-start rounded-2xl py-1 transition-colors ${
                          isSel
                            ? 'bg-[#f6eee0] ring-1.5 ring-[#c49245]/65 dark:bg-[var(--accent-ochre-soft)] dark:ring-[var(--accent-ochre)]/65'
                            : 'active:bg-[var(--bg-card-soft)]'
                        }`}
                      >
                        <div className="mb-0.5 flex h-[16px] items-center justify-center">
                          <span className="inline-flex h-[15px] items-center justify-center rounded-full bg-[#e8d7bc] px-1.5 text-[9.5px] leading-none font-medium text-[#7b5822] dark:bg-[var(--accent-ochre-soft)] dark:text-[var(--accent-ochre)]">
                            去年
                          </span>
                        </div>
                        <span className="text-[15.5px] leading-tight font-normal text-[#6f675b] tabular-nums dark:text-[var(--ink-secondary)]">
                          {isFirstOfMonth ? `${cell.monthNum}月` : cell.dayNum}
                        </span>
                        <div className="mt-1 flex h-[24px] items-center justify-center opacity-85">
                          {hist ? (
                            <WeatherIcon code={hist.code} size={23} />
                          ) : (
                            <span className="text-[11px] text-[var(--ink-muted)]">·</span>
                          )}
                        </div>
                      </button>
                    );
                  }

                  // 今年 1–40 天正式预报
                  const d = cell.point!;
                  const rain = isRainDay40(d);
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
                      className={`flex h-[68px] flex-col items-center justify-start rounded-2xl py-1 transition-colors ${
                        isSel
                          ? 'bg-[#e7f3fa] ring-1.5 ring-[#1E88E5]/55 dark:bg-[var(--accent-celadon-soft)] dark:ring-[var(--accent-celadon)]/65'
                          : 'active:bg-[var(--bg-card-soft)]'
                      }`}
                    >
                      <div className="mb-0.5 flex h-[16px] items-center justify-center">
                        {rain ? (
                          <span className="inline-flex h-[15px] items-center justify-center rounded-full bg-[#1E88E5] px-1.5 text-[9.5px] leading-none font-medium text-[#F2F8FF] dark:bg-[var(--first-rain-badge)]">
                            降水
                          </span>
                        ) : cool ? (
                          <span className="inline-flex h-[15px] items-center justify-center rounded-full bg-[#7A6898] px-1.5 text-[9.5px] leading-none font-medium text-[#F4F0FA] dark:bg-[#5B4D75]">
                            降温
                          </span>
                        ) : null}
                      </div>

                      <span
                        className={`text-[15.5px] leading-tight tabular-nums ${
                          isSel
                            ? 'font-semibold text-[#155E9C] dark:text-[var(--accent-celadon-deep)]'
                            : isFirstOfMonth
                              ? 'font-medium text-[var(--ink-primary)]'
                              : 'font-normal text-[var(--ink-primary)]'
                        }`}
                      >
                        {isFirstOfMonth ? `${cell.monthNum}月` : cell.dayNum}
                      </span>

                      <div className="mt-1 flex h-[24px] items-center justify-center">
                        <WeatherIcon code={d.code} wxKey={d.wxKey} size={24} />
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {/* 经典双分页小圆点 */}
          <div className="mt-2 flex items-center justify-center gap-2">
            {calendarPages.map((p, idx) => (
              <button
                key={p.key}
                type="button"
                onClick={() => scrollCalendarToPage(idx)}
                aria-label={`切换到${p.label}`}
                className="p-1"
              >
                <span
                  className={`block h-1.5 rounded-full transition-all ${
                    idx === calPageIdx
                      ? 'w-4 bg-[#4A7084] dark:bg-[var(--accent-celadon)]'
                      : 'w-1.5 bg-[#D3DCE2] dark:bg-[var(--border-strong)]'
                  }`}
                />
              </button>
            ))}
          </div>
        </section>

        <p className="pb-2 text-center text-[12px] text-[var(--ink-muted)]">
          1–16天 近期精准预报 · 17–40天 远期趋势参考 · 第41天起参考去年同期实况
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
        resolvedTheme={resolvedTheme}
      />
    </div>
  );
}
