import { ChevronRight, CloudRain, Umbrella, X } from 'lucide-react';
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
    <AnimatePresence>
      {show && notice && (
        <motion.div
          key={`${notice.urgency}-${notice.clockLabel}-${notice.hourIndex}`}
          initial={{ opacity: 0, y: -14, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -10, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 360, damping: 28, delay: 0.16 }}
          className="pointer-events-auto relative z-10 px-4"
        >
          <div
            className={`relative flex items-center gap-2 overflow-hidden rounded-2xl border px-3 py-2.5 backdrop-blur-md ${
              isDarkText
                ? isUrgent
                  ? 'border-[#6eb6e6]/85 bg-[rgba(232,246,255,0.88)] text-[#0E3F69] shadow-[0_10px_28px_-12px_rgba(18,92,158,0.34)]'
                  : 'border-[#8dc5e8]/80 bg-[rgba(241,249,255,0.82)] text-[#16476E] shadow-[0_8px_22px_-12px_rgba(18,92,158,0.22)]'
                : isUrgent
                  ? 'border-[#7bc3f5]/45 bg-[#0c2742]/76 text-[#F4F9FF] shadow-[0_12px_28px_-10px_rgba(0,0,0,0.52)]'
                  : 'border-white/25 bg-[#0f2438]/62 text-[#F2F7FC] shadow-[0_10px_24px_-12px_rgba(0,0,0,0.42)]'
            }`}
          >
            {/* 12 小时内临期降雨柔和扫光动效 */}
            {isUrgent && (
              <motion.span
                aria-hidden="true"
                initial={{ x: '-120%' }}
                animate={{ x: '240%' }}
                transition={{ repeat: Infinity, repeatDelay: 3.2, duration: 1.7, ease: 'easeInOut' }}
                className="pointer-events-none absolute inset-y-0 left-0 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-white/30 to-transparent"
              />
            )}

            <button
              type="button"
              onClick={() => onJumpToHourly(notice.hourIndex)}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left active:scale-[0.99]"
            >
              <span className="relative flex h-8 w-8 shrink-0 items-center justify-center">
                {isUrgent && (
                  <span
                    className="absolute inset-0 animate-ping rounded-xl bg-[#1E88E5] opacity-30"
                    aria-hidden="true"
                  />
                )}
                <span className="relative flex h-8 w-8 items-center justify-center rounded-xl bg-[#1E88E5] text-white shadow-xs">
                  {notice.urgency === 'now' || notice.urgency === 'radar' ? (
                    <Umbrella className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <CloudRain className="h-4 w-4" aria-hidden="true" />
                  )}
                </span>
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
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
                  <span className="truncate text-[13.5px] font-bold leading-tight">
                    {notice.headline}
                  </span>
                </div>
                <p
                  className={`mt-0.5 truncate text-[11.5px] leading-tight ${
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
              aria-label="关闭临期降雨播报"
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition ${
                isDarkText ? 'text-[#4A7596] hover:bg-black/5' : 'text-white/65 hover:bg-white/15'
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
