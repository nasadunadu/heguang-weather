import { ChevronRight, CloudRain, Flame, Snowflake } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { WeatherChangeAlert } from '../../services/weatherEvents';

interface WeatherChangeBannerProps {
  alerts: WeatherChangeAlert[];
  isDarkText: boolean;
  onSelectDate: (date: string) => void;
}

/**
 * 首屏红框位「重要天气变化动态提示条」：
 * - 降温、升温、连续降雨前一天（daysAway === 1）自动触发「明日预警」强动画提示
 * - 近期（2–8天内）重大变温/连阴雨过程优雅轮播预告，点击直达 15 天对应日期
 * - 极轻透毛玻璃 + 细腻扫光微动效，融入东方水墨天景而不抢画
 */
export function WeatherChangeBanner({
  alerts,
  isDarkText,
  onSelectDate,
}: WeatherChangeBannerProps) {
  const [idx, setIdx] = useState(0);

  // 严格克制：仅在重要变化「提前 1–3 天」出现提醒；距离超过 3 天不常挂，到触发当天（daysAway === 0）自动消失！
  const displayList = alerts.filter((a) => a.daysAway >= 1 && a.daysAway <= 3);

  useEffect(() => {
    setIdx(0);
    if (displayList.length <= 1) return;
    const timer = window.setInterval(() => {
      setIdx((v) => (v + 1) % displayList.length);
    }, 4600);
    return () => window.clearInterval(timer);
  }, [displayList.length]);

  if (!displayList.length) return null;

  const current = displayList[idx % displayList.length];
  const isTomorrow = current.daysAway === 1;

  const accent =
    current.kind === 'cooling'
      ? {
          icon: Snowflake,
          dot: 'bg-[#2677B5]',
          badgeBg: isTomorrow ? 'bg-[#1D6FA8] text-white' : 'bg-[#2677B5]/15 text-[#175582]',
          iconWrap: 'bg-[#1F74B0] text-white',
          darkBadge: 'bg-[#3A95D6]/85 text-white',
        }
      : current.kind === 'warming'
        ? {
            icon: Flame,
            dot: 'bg-[#D66B38]',
            badgeBg: isTomorrow ? 'bg-[#CF612D] text-white' : 'bg-[#D66B38]/15 text-[#9C4218]',
            iconWrap: 'bg-[#D66B38] text-white',
            darkBadge: 'bg-[#E37A46]/85 text-white',
          }
        : {
            icon: CloudRain,
            dot: 'bg-[#1E88E5]',
            badgeBg: isTomorrow ? 'bg-[#1976D2] text-white' : 'bg-[#1E88E5]/15 text-[#13599E]',
            iconWrap: 'bg-[#1E88E5] text-white',
            darkBadge: 'bg-[#2B94EB]/85 text-white',
          };

  const Icon = accent.icon;

  return (
    <div className="pointer-events-auto relative z-10 px-4">
      <button
        type="button"
        onClick={() => onSelectDate(current.startDate)}
        className={`group relative flex w-full items-center justify-between gap-2.5 overflow-hidden rounded-2xl border px-3.5 py-2.5 text-left backdrop-blur-md transition active:scale-[0.985] ${
          isDarkText
            ? 'border-white/75 bg-[rgba(255,253,248,0.68)] text-[#192D3A] shadow-[0_8px_24px_-12px_rgba(24,48,66,0.22)]'
            : 'border-white/25 bg-[#0e2030]/54 text-[#F8F6F1] shadow-[0_10px_26px_-12px_rgba(0,0,0,0.4)]'
        }`}
      >
        {/* 细腻柔光扫过动画（明日强提醒时更灵动） */}
        <motion.span
          aria-hidden="true"
          initial={{ x: '-120%' }}
          animate={{ x: '240%' }}
          transition={{
            repeat: Infinity,
            repeatDelay: isTomorrow ? 2.6 : 4.8,
            duration: 1.8,
            ease: 'easeInOut',
          }}
          className="pointer-events-none absolute inset-y-0 left-0 w-1/3 -skew-x-12 bg-gradient-to-r from-transparent via-white/35 to-transparent"
        />

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${current.kind}-${current.startDate}`}
            initial={{ opacity: 0, y: 7 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -7 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-w-0 flex-1 items-center gap-2.5"
          >
            {/* 呼吸脉动动态图标 */}
            <span className="relative flex h-8 w-8 shrink-0 items-center justify-center">
              {isTomorrow && (
                <span
                  className={`absolute inset-0 animate-ping rounded-xl opacity-35 ${accent.dot}`}
                  aria-hidden="true"
                />
              )}
              <span
                className={`relative flex h-8 w-8 items-center justify-center rounded-xl shadow-xs ${accent.iconWrap}`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span
                  className={`shrink-0 rounded-full px-1.5 py-[1px] text-[10.5px] font-semibold ${
                    isDarkText ? accent.badgeBg : accent.darkBadge
                  }`}
                >
                  {isTomorrow ? '明日提醒' : `${current.daysAway}天后`}
                </span>
                <span className="truncate text-[13.5px] font-semibold leading-tight">
                  {current.headline}
                </span>
              </div>
              <p
                className={`mt-0.5 truncate text-[11.5px] leading-tight ${
                  isDarkText ? 'text-[#425B69]' : 'text-[#D3E2EE]'
                }`}
              >
                {current.detail}
              </p>
            </div>
          </motion.div>
        </AnimatePresence>

        <div className="flex shrink-0 items-center gap-1">
          {displayList.length > 1 && (
            <div className="mr-0.5 flex flex-col gap-1">
              {displayList.map((item, i) => (
                <span
                  key={`${item.kind}-${item.startDate}`}
                  className={`h-1 w-1 rounded-full transition-opacity ${
                    i === idx % displayList.length
                      ? isDarkText
                        ? 'bg-[#245B7A] opacity-100'
                        : 'bg-white opacity-100'
                      : isDarkText
                        ? 'bg-[#245B7A] opacity-30'
                        : 'bg-white opacity-30'
                  }`}
                />
              ))}
            </div>
          )}
          <ChevronRight
            className={`h-4 w-4 ${isDarkText ? 'text-[#4B6877]' : 'text-white/75'}`}
            aria-hidden="true"
          />
        </div>
      </button>
    </div>
  );
}
