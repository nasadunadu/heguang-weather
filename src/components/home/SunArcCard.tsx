import { ChevronRight, Compass, Flame, Gauge, Sunrise, Sunset } from 'lucide-react';
import { motion } from 'motion/react';
import type { SunGlowForecast } from '../../services/sunGlowEngine';
import type { CurrentWeather, DailyForecast } from '../../types/weather';
import { windDirToZh, windSpeedToLevel } from '../../utils/format';

interface SunArcCardProps {
  today: DailyForecast;
  current: CurrentWeather;
  sunGlow: SunGlowForecast;
  onGoScenic: () => void;
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * 首页轻雅「日照轨迹 + 风向气压」微动效卡（底部附极简直达「观景」朝晚霞/火烧云入口）
 */
export function SunArcCard({ today, current, sunGlow, onGoScenic }: SunArcCardProps) {
  const riseMin = parseMinutes(today.sunrise);
  const setMin = parseMinutes(today.sunset);
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const totalDaylight = Math.max(1, setMin - riseMin);
  const progress = Math.max(0, Math.min(1, (nowMin - riseMin) / totalDaylight));
  const isSunUp = nowMin >= riseMin && nowMin <= setMin;

  const remainMin = isSunUp ? setMin - nowMin : 0;
  const remainLabel = isSunUp
    ? `距日落 ${Math.floor(remainMin / 60)}时${remainMin % 60}分`
    : nowMin < riseMin
      ? `距日出 ${Math.floor((riseMin - nowMin) / 60)}时${(riseMin - nowMin) % 60}分`
      : '已入暮色';

  const cx = 110;
  const cy = 84;
  const r = 74;
  const theta = Math.PI * (1 - progress);
  const sunX = cx + r * Math.cos(theta);
  const sunY = cy - r * Math.sin(theta);

  const arcBg = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;
  const arcActive = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${sunX.toFixed(1)} ${sunY.toFixed(1)}`;
  const nextGlow = sunGlow.defaultFocus;

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="paper-card rounded-[22px] p-4"
    >
      <div className="grid grid-cols-12 gap-3">
        {/* 左侧 7 列：日出日落太阳动态轨线 */}
        <div className="col-span-7 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[var(--ink-primary)]">日照轨迹</span>
            <span className="text-[12px] text-[var(--accent-terracotta)]">{remainLabel}</span>
          </div>

          <svg viewBox="0 0 220 98" className="my-1 w-full overflow-visible" aria-hidden="true">
            <defs>
              <linearGradient id="sunArcGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#E4A95B" />
                <stop offset="100%" stopColor="#C86D44" />
              </linearGradient>
            </defs>
            <line x1="20" y1={cy} x2="200" y2={cy} stroke="#E4DDD0" strokeWidth="1" strokeDasharray="3 3" />
            <path d={arcBg} fill="none" stroke="#E5DEC9" strokeWidth="2" strokeDasharray="4 4" />
            {progress > 0 && (
              <motion.path
                initial={{ pathLength: 0 }}
                whileInView={{ pathLength: 1 }}
                viewport={{ once: true }}
                transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                d={arcActive}
                fill="none"
                stroke="url(#sunArcGrad)"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            )}
            <motion.circle
              cx={sunX}
              cy={sunY}
              r="9"
              fill="#E9AE58"
              fillOpacity={isSunUp ? 0.25 : 0.12}
              animate={isSunUp ? { r: [7.5, 11.5, 7.5], opacity: [0.35, 0.12, 0.35] } : undefined}
              transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
            />
            <circle
              cx={sunX}
              cy={sunY}
              r="4.5"
              fill={isSunUp ? '#E69D45' : '#8BA4B4'}
              stroke="#FFFFFF"
              strokeWidth="1.6"
            />
          </svg>

          <div className="flex items-center justify-between text-[12.5px] text-[var(--ink-secondary)]">
            <span className="inline-flex items-center gap-1">
              <Sunrise className="h-3.5 w-3.5 text-[var(--accent-ochre)]" aria-hidden="true" />
              {today.sunrise}
            </span>
            <span className="inline-flex items-center gap-1">
              <Sunset className="h-3.5 w-3.5 text-[var(--accent-terracotta)]" aria-hidden="true" />
              {today.sunset}
            </span>
          </div>
        </div>

        {/* 右侧 5 列：旋转风向罗盘 + 海平面气压 */}
        <div className="col-span-5 flex flex-col justify-between border-l border-[var(--border-hairline)] pl-3">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">风向气压</span>
            <Compass className="h-3.5 w-3.5 text-[var(--accent-celadon)]" aria-hidden="true" />
          </div>

          <div className="my-1 flex items-center gap-2.5">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#d8e3e6] bg-[var(--bg-card-tint)]">
              <span className="absolute top-0.5 text-[8px] font-semibold text-[var(--ink-muted)]">北</span>
              <motion.div
                animate={{ rotate: current.windDir }}
                transition={{ type: 'spring', stiffness: 120, damping: 16 }}
                className="flex h-7 w-7 items-center justify-center"
                aria-hidden="true"
              >
                <svg width="20" height="20" viewBox="0 0 20 20">
                  <polygon points="10,2 13,11 10,9.2 7,11" fill="#C86D44" />
                  <polygon points="10,18 12.2,11 10,12.2 7.8,11" fill="#2A6478" fillOpacity="0.65" />
                  <circle cx="10" cy="10" r="1.6" fill="#FFFFFF" stroke="#1C2E3A" strokeWidth="1" />
                </svg>
              </motion.div>
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[var(--ink-primary)]">
                {windDirToZh(current.windDir)}
              </div>
              <div className="text-[12.5px] text-[var(--ink-muted)]">
                {windSpeedToLevel(current.windSpeed)}级 · {current.windSpeed}km/h
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-[var(--bg-card-soft)] px-2.5 py-1.5 text-[12.5px]">
            <span className="inline-flex items-center gap-1 text-[var(--ink-muted)]">
              <Gauge className="h-3 w-3 text-[var(--accent-celadon)]" aria-hidden="true" />
              气压
            </span>
            <strong className="text-[var(--ink-primary)]">{Math.round(current.pressure)} hPa</strong>
          </div>
        </div>
      </div>

      {/* 极简一行直达第 4 Tab「观景」朝晚霞与赶海预报 */}
      {nextGlow && (
        <button
          type="button"
          onClick={onGoScenic}
          className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl border border-[#ebdfd0] bg-[var(--bg-card-soft)] px-3 py-2 text-[12.5px] text-[var(--ink-primary)] transition active:scale-[0.99]"
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {nextGlow.tier === 'firecloud' ? (
              <Flame className="h-3.5 w-3.5 shrink-0 text-[#DC4D2B]" aria-hidden="true" />
            ) : nextGlow.kind === 'sunrise' ? (
              <Sunrise className="h-3.5 w-3.5 shrink-0 text-[var(--accent-ochre)]" aria-hidden="true" />
            ) : (
              <Sunset className="h-3.5 w-3.5 shrink-0 text-[var(--accent-terracotta)]" aria-hidden="true" />
            )}
            <span className="truncate">
              {nextGlow.title} <strong>{nextGlow.score}%</strong>（{nextGlow.tierLabel}）
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-[var(--accent-celadon)]">
            <span>观景详报</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </button>
      )}
    </motion.section>
  );
}
