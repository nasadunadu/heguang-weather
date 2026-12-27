import { RotateCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getWeatherInfo } from '../../constants/weather';
import type { Daily40Point, ResolvedTheme, WeatherStats40 } from '../../types/weather';
import { formatDateParts } from '../../utils/format';
import { WeatherIcon } from '../common/WeatherIcon';
import { Day40Chart } from './Day40Chart';

interface Day40FullscreenModalProps {
  open: boolean;
  cityName: string;
  days: Daily40Point[];
  stats: WeatherStats40;
  selectedIdx: number;
  onSelectIdx: (idx: number) => void;
  onClose: () => void;
  resolvedTheme?: ResolvedTheme;
}

/**
 * 真·满屏横屏 40 天温雨长曲线全景视图：
 * - 修复 Flexbox 挤压问题：采用 position:fixed 居中 + rotate(90deg) + 强制 width:100dvh / height:100dvw，
 *   让 40 天长曲线 100% 铺满整个手机竖屏高度（横过来即是一整屏超长精细大图表！）
 * - 顶栏精简至单行 46px，把 84% 整块屏幕面积全部交给 40 天曲线与降水柱！
 */
export function Day40FullscreenModal({
  open,
  cityName,
  days,
  stats,
  selectedIdx,
  onSelectIdx,
  onClose,
  resolvedTheme,
}: Day40FullscreenModalProps) {
  const [rotateLandscape, setRotateLandscape] = useState(false);

  useEffect(() => {
    if (!open) return;
    const isPortraitPhone = window.innerWidth < 680 && window.innerHeight > window.innerWidth;
    setRotateLandscape(isPortraitPhone);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !days.length) return null;

  const safeIdx = Math.max(0, Math.min(days.length - 1, selectedIdx));
  const active = days[safeIdx] || days[0];
  const fp = formatDateParts(active.date);
  const wmo = getWeatherInfo(active.code, active.wxKey);

  const containerStyle: React.CSSProperties = rotateLandscape
    ? {
        position: 'fixed',
        top: '50%',
        left: '50%',
        width: '100dvh',
        height: '100dvw',
        maxWidth: 'none',
        maxHeight: 'none',
        transform: 'translate(-50%, -50%) rotate(90deg)',
        transformOrigin: 'center center',
        paddingTop: 'max(14px, env(safe-area-inset-right))',
        paddingBottom: 'max(14px, env(safe-area-inset-left))',
        paddingLeft: 'max(22px, env(safe-area-inset-top))',
        paddingRight: 'max(22px, env(safe-area-inset-bottom))',
      }
    : {
        position: 'fixed',
        inset: 0,
        padding: '16px 20px',
      };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="40天温度与降雨全屏横看图"
      className="fixed inset-0 z-[75] overflow-hidden bg-[#faf8f2] dark:bg-[var(--bg-canvas)]"
    >
      <div style={containerStyle} className="flex flex-col justify-between bg-[#faf8f2] dark:bg-[var(--bg-canvas)]">
        {/* 超精简一行顶栏：左城市 + 中实时滑动均温读数 + 右旋转与关闭 */}
        <div className="mb-2 flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="shrink-0 text-[15px] font-semibold text-[var(--ink-primary)]">
              {cityName} · 40天温雨全景
            </span>
            <span className="hidden whitespace-nowrap text-[12px] text-[var(--ink-muted)] lg:inline">
              {stats.coolingCount}次降温 · {stats.rainDays}天降水
            </span>
          </div>

          {/* 实时滑动跟手读数胶囊（一行呈现日期、均温、高/低、降水） */}
          <div className="flex shrink-0 items-center gap-2.5 rounded-full border border-[#dce6e9] bg-[var(--bg-card)] px-3 py-1 text-[12.5px] whitespace-nowrap shadow-2xs dark:border-[var(--border-hairline)]">
            <WeatherIcon code={active.code} wxKey={active.wxKey} size={18} />
            {safeIdx === 0 && (
              <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--day40-today-main)] px-1.5 py-0.5 text-[10.5px] leading-none font-bold text-[var(--day40-today-on-solid)]">
                今天
              </span>
            )}
            <span className="font-semibold text-[var(--ink-primary)]">
              {fp.zhDate} {fp.weekday} {wmo.shortText}
            </span>
            <span className="rounded-full bg-[#e0eff3] px-2 py-0.5 font-bold tabular-nums text-[#1B5674] dark:bg-[var(--accent-celadon-soft)] dark:text-[var(--temp-mean)]">
              均温 {active.tmean.toFixed(1)}°
            </span>
            <span className="tabular-nums text-[var(--accent-terracotta)]">高 {Math.round(active.tmax)}°</span>
            <span className="tabular-nums text-[var(--accent-celadon)]">低 {Math.round(active.tmin)}°</span>
            <span className="tabular-nums text-[var(--ink-secondary)]">
              降水 {active.prob}%{active.precip >= 0.4 ? ` (${active.precip}mm)` : ''}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRotateLandscape((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-card)] px-2.5 py-1 text-[12px] font-medium text-[var(--ink-secondary)]"
            >
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{rotateLandscape ? '竖屏' : '横屏'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="退出全屏"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#ece6d9] text-[var(--ink-primary)] dark:bg-[var(--bg-control-active)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* 铺满整个横屏的长幅 40 天温雨交互图 */}
        <div className="min-h-0 flex-1 overflow-x-auto">
          <div className={rotateLandscape ? 'h-full w-full' : 'h-full min-w-[680px] sm:min-w-0'}>
            <Day40Chart
              days={days}
              stats={stats}
              selectedIdx={safeIdx}
              onSelectIdx={onSelectIdx}
              fullscreen
              showRainBars
              resolvedTheme={resolvedTheme}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
