import { ChevronRight, Flame, Sunrise, Sunset, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { SunGlowEvent } from '../../services/sunGlowEngine';

interface SunGlowBannerProps {
  event: SunGlowEvent | null;
  dismissed: boolean;
  isDarkText: boolean;
  onJumpToSunCard: () => void;
  onDismiss: () => void;
}

/**
 * 首屏「火烧云 / 晚霞 / 朝霞」高概率主动提醒浮出条：
 * - 仅在未来 14h 内日出或日落观赏评分 >= 70%（火烧云极佳 >= 82% / 朝晚霞较佳 >= 70%）时出现
 * - 置于首屏独立悬浮槽中，0px 布局位移，点击直达底部「日出日落 · 朝霞晚霞预测」卡片
 */
export function SunGlowBanner({
  event,
  dismissed,
  isDarkText,
  onJumpToSunCard,
  onDismiss,
}: SunGlowBannerProps) {
  const show = Boolean(event && !dismissed);
  const isFire = event?.tier === 'firecloud';
  const badgeText = isFire
    ? '火烧云预警'
    : event?.kind === 'sunrise'
      ? '朝霞提醒'
      : '晚霞提醒';

  const headline = event
    ? isFire
      ? `${event.dayLabel}${event.kind === 'sunrise' ? '日出' : '日落'}极易出火烧云 · ${event.score}%`
      : `${event.title}观赏较佳 · 指数 ${event.score}%`
    : '';

  const detail = event
    ? `黄金观赏 ${event.windowLabel} · ${event.reason}`
    : '';

  return (
    <AnimatePresence initial={false}>
      {show && event && (
        <motion.div
          key="sun-glow-banner"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="pointer-events-auto relative z-10 px-4"
        >
          <div
            className={`relative flex items-center gap-2 overflow-hidden rounded-2xl border px-3 py-2.5 backdrop-blur-md ${
              isDarkText
                ? isFire
                  ? 'border-[#e68a60]/85 bg-[rgba(255,242,235,0.88)] text-[#7A2711] shadow-[0_10px_28px_-12px_rgba(196,74,36,0.34)]'
                  : 'border-[#e8b482]/85 bg-[rgba(255,247,238,0.86)] text-[#6F3A16] shadow-[0_8px_24px_-12px_rgba(198,112,48,0.26)]'
                : isFire
                  ? 'border-[#f49368]/50 bg-[#3a1610]/76 text-[#FFF4EE] shadow-[0_12px_28px_-10px_rgba(0,0,0,0.5)]'
                  : 'border-[#f0b47c]/40 bg-[#2d1c12]/68 text-[#FFF6EC] shadow-[0_10px_24px_-12px_rgba(0,0,0,0.44)]'
            }`}
          >
            {/* 柔和晚霞微光扫过 */}
            <motion.span
              aria-hidden="true"
              initial={{ x: '-120%' }}
              animate={{ x: '240%' }}
              transition={{ repeat: Infinity, repeatDelay: 3.6, duration: 1.8, ease: 'easeInOut' }}
              className="pointer-events-none absolute inset-y-0 left-0 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-white/30 to-transparent"
            />

            <button
              type="button"
              onClick={onJumpToSunCard}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left active:scale-[0.99]"
            >
              <span
                className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-xs ${
                  isFire
                    ? 'bg-gradient-to-br from-[#E25432] to-[#F08C3A]'
                    : 'bg-gradient-to-br from-[#DF7636] to-[#E9A94B]'
                }`}
              >
                {isFire ? (
                  <Flame className="h-4 w-4" aria-hidden="true" />
                ) : event.kind === 'sunrise' ? (
                  <Sunrise className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Sunset className="h-4 w-4" aria-hidden="true" />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-[1px] text-[10.5px] font-semibold ${
                      isFire
                        ? 'bg-[#DC4D2B] text-white'
                        : isDarkText
                          ? 'bg-[#D96F32]/15 text-[#9C4415]'
                          : 'bg-[#E27B3B]/85 text-white'
                    }`}
                  >
                    {badgeText}
                  </span>
                  <span className="text-[13.5px] font-bold leading-snug">
                    {headline}
                  </span>
                </div>
                <p
                  className={`mt-0.5 text-[11.5px] leading-snug ${
                    isDarkText ? 'text-[#8C4D2D]' : 'text-[#F6D6C2]'
                  }`}
                >
                  {detail}
                </p>
              </div>

              <ChevronRight
                className={`h-4 w-4 shrink-0 ${isDarkText ? 'text-[#A9562C]' : 'text-white/75'}`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={onDismiss}
              aria-label="关闭晚霞提醒"
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition ${
                isDarkText ? 'text-[#9B5E3F] hover:bg-black/5' : 'text-[#FFF4EE]/65 hover:bg-[#FFF4EE]/15'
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
