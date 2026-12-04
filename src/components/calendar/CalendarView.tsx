import { ChevronDown, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DailyCalendarTheme } from '../../data/dailyCalendarCatalog';
import {
  getAlmanacDetail,
  getMonthCalendar,
  parseDateKey,
  shiftLocalDateKey,
} from '../../services/calendarEngine';
import type { DailyForecast, WeatherBundle } from '../../types/weather';
import { AlmanacDetailCard } from './AlmanacDetailCard';
import { TalismanBlessingCard } from './ArtCalendarCard';
import { MonthGridCard } from './MonthGridCard';
import { TalismanWallpaperDialog } from './TalismanWallpaperDialog';

export type CalendarMode = 'art' | 'month';

interface CalendarViewProps {
  bundle: WeatherBundle;
  mode: CalendarMode;
  viewYear: number;
  viewMonth: number;
  selectedDateKey: string;
  todayKey: string;
  streakDays: number;
  animRunning: boolean;
  replayingToday: boolean;
  isBlessed: (dateKey: string) => boolean;
  onChangeMode: (mode: CalendarMode) => void;
  onChangeMonth: (year: number, month: number) => void;
  onSelectDate: (dateKey: string) => void;
  onScrollTop: () => void;
  onJumpToday: () => void;
  onTriggerBlessing: (theme: DailyCalendarTheme, todayKey: string) => void;
  registerBackHandler?: (fn: (() => boolean) | null) => void;
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export function CalendarView({
  bundle,
  mode,
  viewYear,
  viewMonth,
  selectedDateKey,
  todayKey,
  streakDays,
  animRunning,
  replayingToday,
  isBlessed,
  onChangeMode,
  onChangeMonth,
  onSelectDate,
  onScrollTop,
  onJumpToday,
  onTriggerBlessing,
  registerBackHandler,
}: CalendarViewProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(viewYear);
  const [previewTheme, setPreviewTheme] = useState<DailyCalendarTheme | null>(null);
  const blessingRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPickerYear(viewYear);
  }, [viewYear]);

  // 接入安卓原生返回键：仅按层关闭浮层（灵符壁纸弹窗 > 年月面板）
  useEffect(() => {
    if (!registerBackHandler) return;
    registerBackHandler(() => {
      if (previewTheme) {
        setPreviewTheme(null);
        return true;
      }
      if (pickerOpen) {
        setPickerOpen(false);
        return true;
      }
      return false;
    });
    return () => registerBackHandler(null);
  }, [pickerOpen, previewTheme, registerBackHandler]);

  const weatherByDate = useMemo(() => {
    const map = new Map<string, DailyForecast>();
    for (const d of bundle.daily16) {
      map.set(d.date, d);
    }
    return map;
  }, [bundle.daily16]);

  const monthGrid = useMemo(
    () => getMonthCalendar(viewYear, viewMonth, todayKey),
    [viewYear, viewMonth, todayKey]
  );

  const selectedDetail = useMemo(
    () => getAlmanacDetail(selectedDateKey),
    [selectedDateKey]
  );

  const todayDetail = useMemo(() => getAlmanacDetail(todayKey), [todayKey]);
  const selectedDayWeather = weatherByDate.get(selectedDateKey) ?? null;

  const isSelectedToday = selectedDateKey === todayKey;
  const isTodayBlessedRaw = isBlessed(todayKey);
  const isTodayBlessedVisual = isTodayBlessedRaw && !replayingToday;

  const visualIsBlessed = (dateKey: string): boolean => {
    if (dateKey === todayKey) return isTodayBlessedVisual;
    return isBlessed(dateKey);
  };

  const stepMonth = (delta: number) => {
    if (animRunning) return;
    const dt = new Date(viewYear, viewMonth - 1 + delta, 1);
    onChangeMonth(dt.getFullYear(), dt.getMonth() + 1);
  };

  const stepSelectedDay = (delta: number) => {
    if (animRunning) return;
    const nextKey = shiftLocalDateKey(selectedDateKey, delta);
    const { year, month } = parseDateKey(nextKey);
    if (year !== viewYear || month !== viewMonth) {
      onChangeMonth(year, month);
    }
    onSelectDate(nextKey);
  };

  // 点击月历任意一天：原地切换所选日期，绝不乱切模式（两板块已在同一屏内，所见即所得）
  const handleSelectCell = (dateKey: string) => {
    if (animRunning) return;
    const { year, month } = parseDateKey(dateKey);
    if (year !== viewYear || month !== viewMonth) {
      onChangeMonth(year, month);
    }
    onSelectDate(dateKey);
    setPickerOpen(false);
    if (mode === 'art') {
      onScrollTop();
    }
  };

  const handleStartTodayBlessing = () => {
    if (animRunning) return;
    setPreviewTheme(null);
    onTriggerBlessing(todayDetail.theme, todayKey);
  };

  const handleScrollToBlessing = () => {
    blessingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const cityShortName = bundle.location.name.split('·')[0]?.trim() || bundle.location.name;

  // 板块 A：单日详细内容（单日态含精巧 68px 雪景小头饰；月历态为紧凑公历天气头，均与月历同屏完整显示）
  const dayDetailCard = (
    <AlmanacDetailCard
      key={`${mode}-${selectedDetail.dateKey}`}
      detail={selectedDetail}
      dayWeather={selectedDayWeather}
      cityName={cityShortName}
      isToday={isSelectedToday}
      showSceneHeader={mode === 'art'}
      onPrevDay={mode === 'art' ? () => stepSelectedDay(-1) : undefined}
      onNextDay={mode === 'art' ? () => stepSelectedDay(1) : undefined}
      defaultExpandShichen={false}
    />
  );

  // 板块 B：紧凑整月月历（内嵌上月/下月，不占额外行高）
  const monthCard = (
    <MonthGridCard
      grid={monthGrid}
      selectedDateKey={selectedDateKey}
      daily16={bundle.daily16}
      isBlessed={visualIsBlessed}
      onSelectDate={handleSelectCell}
      onPrevMonth={() => stepMonth(-1)}
      onNextMonth={() => stepMonth(1)}
      disabled={animRunning}
    />
  );

  return (
    <div className="relative min-h-full bg-[#f6f3ec] pb-content-safe text-[#1c2e3a]">
      {/* 统一稳定顶栏（pt-safe 彻底避开状态栏）：左 年月，右 [月历 | 单日] + 今 */}
      <header className="pt-safe sticky top-0 z-20 border-b border-[#e6e0d4]/80 bg-[#f6f3ec]/95 px-3.5 backdrop-blur-md">
        <div className="flex h-[42px] items-center justify-between gap-2">
          <button
            type="button"
            disabled={animRunning}
            onClick={() => setPickerOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full py-1 pr-1 text-[16.5px] font-bold tracking-tight text-[#1c2e3a] transition active:opacity-70"
          >
            <span className="tabular-nums">
              {viewYear}年{viewMonth}月
            </span>
            <ChevronDown
              className={`h-4 w-4 text-[#50626e] transition-transform ${pickerOpen ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>

          <div className="flex items-center gap-2">
            <div
              role="tablist"
              aria-label="日历展示模式"
              className="inline-flex rounded-full border border-[#e3dccf] bg-[#ece7db]/85 p-[2.5px]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'month'}
                disabled={animRunning}
                onClick={() => {
                  setPickerOpen(false);
                  onChangeMode('month');
                }}
                className={`rounded-full px-3 py-1 text-[12.5px] font-semibold transition ${
                  mode === 'month'
                    ? 'bg-white text-[#1c2e3a] shadow-xs'
                    : 'text-[#62727d]'
                }`}
              >
                月历
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'art'}
                disabled={animRunning}
                onClick={() => {
                  setPickerOpen(false);
                  onChangeMode('art');
                }}
                className={`rounded-full px-3 py-1 text-[12.5px] font-semibold transition ${
                  mode === 'art'
                    ? 'bg-white text-[#1c2e3a] shadow-xs'
                    : 'text-[#62727d]'
                }`}
              >
                单日
              </button>
            </div>

            <button
              type="button"
              disabled={animRunning}
              onClick={() => {
                setPickerOpen(false);
                onJumpToday();
              }}
              aria-label="回到今日"
              className={`flex h-[30px] w-[30px] items-center justify-center rounded-full border text-[13px] font-bold transition active:scale-90 ${
                isSelectedToday && viewYear === todayDetail.year && viewMonth === todayDetail.month
                  ? 'border-[#c24230]/30 bg-[#faebe7] text-[#c24230]'
                  : 'border-[#e6e0d4] bg-white text-[#1c2e3a] shadow-xs'
              }`}
            >
              今
            </button>
          </div>
        </div>

        {/* 轻量年月快速切换面板 */}
        {pickerOpen && (
          <div className="mb-2.5 rounded-2xl border border-[#e6e0d4] bg-white p-3 shadow-md">
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setPickerYear((y) => Math.max(1901, y - 1))}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#faf8f3] text-[#1c2e3a]"
                aria-label="上一年"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-[15px] font-bold tabular-nums text-[#1c2e3a]">
                {pickerYear}年
              </span>
              <button
                type="button"
                onClick={() => setPickerYear((y) => Math.min(2099, y + 1))}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#faf8f3] text-[#1c2e3a]"
                aria-label="下一年"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {MONTHS.map((m) => {
                const active = pickerYear === viewYear && m === viewMonth;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      onChangeMonth(pickerYear, m);
                      setPickerOpen(false);
                    }}
                    className={`rounded-xl py-1.5 text-[13px] font-semibold transition ${
                      active
                        ? 'bg-[#2a6478] text-white'
                        : 'bg-[#faf8f3] text-[#1c2e3a] hover:bg-[#e6f0f3]'
                    }`}
                  >
                    {m}月
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {/* 核心主体：严格 1-2-3 排序，两卡之间仅保留紧致 10px 缝隙，纳福气泡绝对定位于缝隙右侧不占文档流高度 */}
      <div className="space-y-2.5 px-3 pt-1.5">
        <div className="relative">
          {mode === 'art' ? dayDetailCard : monthCard}

          {/* 悬浮纳福小气泡：零文档流占位，稳稳骑跨在单日卡与月历卡 10px 缝隙的右侧 */}
          <button
            type="button"
            onClick={handleScrollToBlessing}
            aria-label="前往今日纳福灵符与壁纸详情"
            className={`absolute right-1.5 -bottom-[21px] z-20 inline-flex items-center gap-1.5 rounded-full border-2 py-1 pr-3.5 pl-1.5 text-[13px] font-bold shadow-[0_8px_22px_-6px_rgba(168,42,28,0.58)] backdrop-blur-md transition active:scale-95 ${
              isTodayBlessedVisual
                ? 'border-[#f0cf7b]/85 bg-[#1d2d37]/94 text-[#ffedb8]'
                : 'border-[#fae09b]/90 bg-gradient-to-br from-[#cf4430] to-[#9f2416] text-[#fff8e6]'
            }`}
          >
            <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full border border-[#ffe8ad]/85 bg-black/20 shadow-xs">
              <img
                src={selectedDetail.theme.talismanSrc}
                alt=""
                className="h-full w-full object-cover"
              />
            </span>
            <span>{isTodayBlessedVisual ? '福 · 壁纸' : '今日纳福'}</span>
            <Sparkles className="h-3.5 w-3.5 opacity-90" aria-hidden="true" />
          </button>
        </div>

        {mode === 'art' ? monthCard : dayDetailCard}

        {/* 3：纳福灵符大展台（位于首屏下方第 3 位，支持签到与存壁纸） */}
        <div ref={blessingRef} className="scroll-mt-[112px] pt-1">
          <TalismanBlessingCard
            detail={selectedDetail}
            isToday={isSelectedToday}
            isTodayBlessed={isTodayBlessedVisual}
            isSelectedBlessed={visualIsBlessed(selectedDateKey)}
            streakDays={streakDays}
            animRunning={animRunning}
            onTriggerBlessing={handleStartTodayBlessing}
            onPreviewTalisman={() => setPreviewTheme(selectedDetail.theme)}
            onJumpToday={onJumpToday}
          />
        </div>
      </div>

      {/* 全屏灵符壁纸鉴赏与一键下载弹窗 */}
      <TalismanWallpaperDialog
        theme={previewTheme}
        subtitle={selectedDetail.lunarFullText}
        onClose={() => setPreviewTheme(null)}
      />
    </div>
  );
}
