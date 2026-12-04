import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { MonthCalendarGrid } from '../../services/calendarEngine';
import type { DailyForecast } from '../../types/weather';

interface MonthGridCardProps {
  grid: MonthCalendarGrid;
  selectedDateKey: string;
  daily16?: DailyForecast[];
  isBlessed: (dateKey: string) => boolean;
  onSelectDate: (dateKey: string) => void;
  onPrevMonth?: () => void;
  onNextMonth?: () => void;
  disabled?: boolean;
}

const WEEK_HEADERS = ['日', '一', '二', '三', '四', '五', '六'] as const;

export function MonthGridCard({
  grid,
  selectedDateKey,
  isBlessed,
  onSelectDate,
  onPrevMonth,
  onNextMonth,
  disabled = false,
}: MonthGridCardProps) {
  return (
    <section className="rounded-[18px] border border-[#e6e0d4] bg-white px-2 pt-1.5 pb-2 shadow-[0_4px_14px_-10px_rgba(28,46,58,0.08)]">
      {/* 精巧左置月份切换栏：右上自然留白给缝隙处的悬浮纳福气泡，零遮挡 */}
      {(onPrevMonth || onNextMonth) && (
        <div className="mb-1 flex items-center gap-1.5 px-1">
          <button
            type="button"
            disabled={disabled}
            onClick={onPrevMonth}
            aria-label="上一月"
            className="flex h-6 w-6 items-center justify-center rounded-full bg-[#faf8f3] text-[#50626e] ring-1 ring-[#ece6da] active:scale-95 disabled:opacity-50"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="px-1 text-[13px] font-bold tabular-nums text-[#1c2e3a]">
            {grid.year}年{grid.month}月
          </span>
          <button
            type="button"
            disabled={disabled}
            onClick={onNextMonth}
            aria-label="下一月"
            className="flex h-6 w-6 items-center justify-center rounded-full bg-[#faf8f3] text-[#50626e] ring-1 ring-[#ece6da] active:scale-95 disabled:opacity-50"
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 周表头（周末柔和朱砂色） */}
      <div className="mb-0.5 grid grid-cols-7 text-center text-[11px] font-medium">
        {WEEK_HEADERS.map((w, i) => (
          <span
            key={w}
            className={i === 0 || i === 6 ? 'text-[#c24230]/80' : 'text-[#788690]'}
          >
            {w}
          </span>
        ))}
      </div>

      {/* 极简两行月历格（仅公历 + 农历/节气，去掉冗余迷你天气图标；每格 34px，整月更轻巧精致） */}
      <div className="grid grid-cols-7 gap-y-0.5">
        {grid.cells.map((cell) => {
          const blessed = isBlessed(cell.dateKey);
          const selected = cell.dateKey === selectedDateKey;

          let cellTone = 'text-[#1c2e3a] hover:bg-[#faf8f3]';
          if (cell.isToday) {
            cellTone =
              'bg-[#c24230] text-white shadow-[0_3px_10px_-4px_rgba(194,66,48,0.45)]';
          } else if (selected) {
            cellTone = 'bg-[#e6f0f3] text-[#1c2e3a] ring-1 ring-[#2a6478]/50';
          } else if (!cell.inCurrentMonth) {
            cellTone = 'opacity-35 text-[#50626e]';
          }

          let subCls = 'text-[#788690]';
          if (cell.isToday) {
            subCls = 'text-white/90';
          } else if (cell.lunarKind === 'term') {
            subCls = 'font-semibold text-[#b8842c]';
          } else if (cell.lunarKind === 'first') {
            subCls = 'font-semibold text-[#2a6478]';
          }

          return (
            <button
              key={cell.dateKey}
              type="button"
              data-calendar-today={cell.isToday ? 'true' : undefined}
              onClick={() => onSelectDate(cell.dateKey)}
              className={`relative mx-0.5 flex h-[34px] flex-col items-center justify-center rounded-[9px] transition-colors active:scale-95 ${cellTone}`}
            >
              {/* 法定休 / 班角标放左上 */}
              {cell.holiday && (
                <span
                  className={`absolute top-0.5 left-0.5 rounded-[3px] px-0.5 text-[8px] leading-[11px] font-bold ${
                    cell.isToday
                      ? 'bg-white/25 text-white'
                      : cell.holiday.kind === 'rest'
                        ? 'bg-[#faebe7] text-[#c24230]'
                        : 'bg-[#eceff1] text-[#5b6870]'
                  }`}
                >
                  {cell.holiday.kind === 'rest' ? '休' : '班'}
                </span>
              )}

              {/* 永久朱砂「福」印 */}
              <span
                style={{
                  transition:
                    'transform 0.36s cubic-bezier(0.22, 1.4, 0.36, 1), opacity 0.2s ease',
                }}
                className={`font-serif-editorial pointer-events-none absolute -top-1 -right-0.5 z-10 flex h-[15px] w-[15px] items-center justify-center rounded-full border border-white text-[8.5px] font-bold ${
                  cell.isToday
                    ? 'bg-[#f8d26b] text-[#9c1f13] shadow-[0_2px_6px_rgba(248,210,107,0.75)]'
                    : 'bg-[#c83322] text-[#fff7e2] shadow-[0_2px_5px_rgba(194,48,32,0.45)]'
                } ${blessed ? 'scale-100 opacity-100' : 'scale-0 opacity-0'}`}
                aria-hidden={!blessed}
              >
                福
              </span>

              <span className="text-[13.5px] leading-none font-semibold tabular-nums">
                {cell.day}
              </span>
              <span className={`mt-0.5 max-w-full truncate px-0.5 text-[9.5px] leading-none ${subCls}`}>
                {cell.lunarShort}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
