import { ChevronRight, CloudRain, Snowflake, Umbrella, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ImpendingRainNotice } from '../../services/weatherEvents';

interface ImpendingRainBannerProps {
  notice: ImpendingRainNotice | null;
  dismissed: boolean;
  isDarkText: boolean;
  onJumpToHourly: (hourIdx: number) => void;
  onDismiss: () => void;
}

/**
 * 临期下雨播报浮出条：
 * - 打开/浏览页面时，若未来 24 小时（重点突出 12 小时内）有首次降雨，自动流畅弹出预告具体开始时间
 *   例：「预计今晚 12 点开始下小雨 · 约 3 小时后（00:00）· 降水概率 65%」
 * - 点击直达 24 小时预报并自动聚焦滚动到首雨时刻，支持轻点关闭
 */
export function ImpendingRainBanner({
  notice,
  dismissed,
  isDarkText,
  onJumpToHourly,
  onDismiss,
}: ImpendingRainBannerProps) {
  const show = Boolean(notice && !dismissed);
  const isUrgent = notice?.urgency === 'now' || notice?.urgency === 'radar' || notice?.urgency === 'soon12h';

  return (
    <AnimatePresence initial={false}>
      {show && notice && (
        <motion.div
          key="impending-rain-banner"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="pointer-events-auto relative z-10 px-4"
        >
          <div
            className={`relative flex items-center gap-2 overflow-hidden rounded-2xl border px-3 py-2.5 ${
              isDarkText
                ? isUrgent
                  ? 'border-[#6eb6e6]/85 bg-[rgba(232,246,255,0.94)] text-[#0E3F69] shadow-[0_10px_24px_-12px_rgba(18,92,158,0.3)]'
                  : 'border-[#8dc5e8]/80 bg-[rgba(241,249,255,0.9)] text-[#16476E] shadow-[0_8px_20px_-12px_rgba(18,92,158,0.2)]'
                : isUrgent
                  ? 'border-[#7bc3f5]/45 bg-[#0c2742]/86 text-[#F4F9FF] shadow-[0_12px_24px_-10px_rgba(0,0,0,0.48)]'
                  : 'border-white/25 bg-[#0f2438]/78 text-[#F2F7FC] shadow-[0_10px_22px_-12px_rgba(0,0,0,0.38)]'
            }`}
          >
            <button
              type="button"
              onClick={() => onJumpToHourly(notice.hourIndex)}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left active:scale-[0.99]"
            >
              <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#1E88E5] text-white shadow-xs">
                {notice.phase === 'snow' || notice.phase === 'sleet' || notice.phase === 'freezing_rain' ? (
                  <Snowflake className="h-4 w-4" aria-hidden="true" />
                ) : notice.urgency === 'now' || notice.urgency === 'radar' ? (
                  <Umbrella className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <CloudRain className="h-4 w-4" aria-hidden="true" />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-[1px] text-[10.5px] font-semibold ${
                      isUrgent
                        ? 'bg-[#1E88E5] text-white'
                        : isDarkText
                          ? 'bg-[#1E88E5]/15 text-[#13599E]'
                          : 'bg-[#3A9BE8]/80 text-white'
                    }`}
                  >
                    {notice.badgeLabel}
                  </span>
                  <span className="text-[13.5px] font-bold leading-snug">
                    {notice.headline}
                  </span>
                </div>
                <p
                  className={`mt-0.5 text-[11.5px] leading-snug ${
                    isDarkText ? 'text-[#2C5F85]' : 'text-[#CCE3F6]'
                  }`}
                >
                  {notice.detail}
                </p>
              </div>

              <ChevronRight
                className={`h-4 w-4 shrink-0 ${isDarkText ? 'text-[#2B6B9B]' : 'text-white/75'}`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={onDismiss}
              aria-label="关闭临期降水播报"
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition ${
                isDarkText ? 'text-[#4A7596] hover:bg-black/5' : 'text-[#F2F7FC]/65 hover:bg-[#F2F7FC]/15'
              }`}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
