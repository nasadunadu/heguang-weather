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
    <section className="paper-card rounded-[18px] px-2 pt-1.5 pb-2">
      {/* 精巧左置月份切换栏：右上自然留白给缝隙处的悬浮纳福气泡，零遮挡 */}
      {(onPrevMonth || onNextMonth) && (
        <div className="mb-1 flex items-center gap-1.5 px-1">
          <button
            type="button"
            disabled={disabled}
            onClick={onPrevMonth}
            aria-label="上一月"
            className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--bg-card-soft)] text-[var(--ink-secondary)] ring-1 ring-[var(--border-hairline)] active:scale-95 disabled:opacity-50"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="px-1 text-[13px] font-bold tabular-nums text-[var(--ink-primary)]">
            {grid.year}年{grid.month}月
          </span>
          <button
            type="button"
            disabled={disabled}
            onClick={onNextMonth}
            aria-label="下一月"
            className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--bg-card-soft)] text-[var(--ink-secondary)] ring-1 ring-[var(--border-hairline)] active:scale-95 disabled:opacity-50"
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
            className={i === 0 || i === 6 ? 'text-[var(--term-today-red)]/85' : 'text-[var(--ink-muted)]'}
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

          let cellTone = 'text-[var(--ink-primary)] hover:bg-[var(--bg-card-soft)]';
          if (cell.isToday) {
            cellTone =
              'bg-[var(--accent-seal-solid)] text-[#FFF1E6] shadow-[0_3px_10px_-4px_rgba(194,66,48,0.45)]';
          } else if (selected) {
            cellTone = 'bg-[var(--accent-celadon-soft)] text-[var(--ink-primary)] ring-1 ring-[var(--accent-celadon)]/65';
          } else if (!cell.inCurrentMonth) {
            cellTone = 'text-[var(--ink-tertiary)] opacity-55';
          }

          let subCls = 'text-[var(--ink-muted)]';
          if (cell.isToday) {
            subCls = 'text-[#FFF1E6]/90';
          } else if (cell.lunarKind === 'term') {
            subCls = 'font-semibold text-[var(--accent-ochre)]';
          } else if (cell.lunarKind === 'first') {
            subCls = 'font-semibold text-[var(--accent-celadon)]';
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
                      ? 'bg-[#FFF1E6]/25 text-[#FFF1E6]'
                      : cell.holiday.kind === 'rest'
                        ? 'bg-[#faebe7] text-[#c24230] dark:bg-[#3D2F33] dark:text-[#F0806E]'
                        : 'bg-[#eceff1] text-[#5b6870] dark:bg-[var(--bg-card-soft)] dark:text-[var(--ink-muted)]'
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
                className={`font-serif-editorial pointer-events-none absolute -top-1 -right-0.5 z-10 flex h-[15px] w-[15px] items-center justify-center rounded-full border border-[var(--bg-card)] text-[8.5px] font-bold ${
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
