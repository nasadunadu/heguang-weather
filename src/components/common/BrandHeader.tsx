import { ChevronLeft, ChevronRight, MapPin, RefreshCw, Search, Settings } from 'lucide-react';
import { detectUpcomingWeatherChanges, type WeatherChangeAlert } from '../../services/weatherEvents';
import type { WeatherBundle } from '../../types/weather';
import { WeatherIcon } from './WeatherIcon';

interface BrandHeaderProps {
  bundle: WeatherBundle;
  mode: 'editorial' | 'compact';
  pageTag?: string;
  canGoBack: boolean;
  loading: boolean;
  onBack: () => void;
  onOpenCities: () => void;
  onOpenSettings: () => void;
  onRefresh: () => void;
  onSelectAlertDate?: (date: string) => void;
}

/**
 * 宋韵「微光浮云」品牌题头 + 青瓷实况胶囊栏（完整保留 PWA 站内返回、切城、刷新、设置闭环）
 */
export function BrandHeader({
  bundle,
  mode,
  pageTag,
  canGoBack,
  loading,
  onBack,
  onOpenCities,
  onOpenSettings,
  onRefresh,
  onSelectAlertDate,
}: BrandHeaderProps) {
  const { location, current, daily16, stats40 } = bundle;

  // 统一走国标气象变化识别引擎（精准定位起降/升温/连雨日，绝不张冠李戴）
  const { activeAlert, pillLabel } = ((): { activeAlert: WeatherChangeAlert | null; pillLabel: string } => {
    if (pageTag) return { activeAlert: null, pillLabel: pageTag };
    const changes = detectUpcomingWeatherChanges(daily16, stats40.coolingEvents);
    // 15 天页优先突出即将到来的大幅降温，其次升温/连雨
    const cooling = changes.find((c) => c.kind === 'cooling');
    const top = changes[0];
    if (top && top.daysAway === 1) {
      return { activeAlert: top, pillLabel: top.badgeLabel };
    }
    if (cooling) {
      return { activeAlert: cooling, pillLabel: cooling.badgeLabel };
    }
    if (top) {
      return { activeAlert: top, pillLabel: top.badgeLabel };
    }
    return { activeAlert: null, pillLabel: '近期平稳' };
  })();

  if (mode === 'compact') {
    return (
      <header className="sticky top-0 z-20 border-b border-[var(--border-hairline)] bg-[var(--bg-header-glass)] pt-safe backdrop-blur-md">
        <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="返回上一页"
            className="icon-hit shrink-0 gap-0.5 rounded-full px-2 text-xs font-medium text-[var(--accent-celadon)] hover:bg-[var(--accent-celadon-soft)]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>{canGoBack ? '返回' : '今日'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenCities}
            aria-label="切换城市"
            className="flex min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-2 py-1 text-[13px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-card)]/70"
          >
            <span className="min-w-0 truncate">{location.name}</span>
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--accent-celadon)]" aria-hidden="true" />
            <WeatherIcon code={current.code} wxKey={current.wxKey} isNight={!current.isDay} size={16} />
            <span className="shrink-0 font-semibold">{Math.round(current.temp)}°</span>
          </button>

          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={onRefresh}
              aria-label="刷新天气数据"
              className="icon-hit rounded-full text-[var(--ink-secondary)] hover:bg-[var(--bg-card)]/70"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="打开设置"
              className="icon-hit rounded-full text-[var(--ink-secondary)] hover:bg-[var(--bg-card)]/70"
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
    );
  }

  return (
    <header className="relative overflow-hidden border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] pt-safe">
      {/* 极淡东方远山与枝影氛围装饰 */}
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full opacity-55 dark:opacity-35"
        viewBox="0 0 400 120"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="mistHill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent-celadon)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--bg-canvas)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d="M0 64 Q88 26 176 54 T360 40 L400 48 L400 120 L0 120 Z" fill="url(#mistHill)" />
        <path d="M18 14 C38 22 52 16 68 28" stroke="var(--accent-jade)" strokeOpacity="0.55" strokeWidth="1.3" fill="none" strokeLinecap="round" />
        <circle cx="44" cy="18" r="3" fill="var(--accent-ochre-soft)" stroke="var(--accent-ochre)" strokeWidth="0.7" />
        <circle cx="58" cy="23" r="2.2" fill="var(--accent-ochre-soft)" stroke="var(--accent-ochre)" strokeWidth="0.7" />
        <path d="M336 22 C356 14 372 24 388 15" stroke="var(--accent-jade)" strokeOpacity="0.55" strokeWidth="1.2" fill="none" strokeLinecap="round" />
        <circle cx="364" cy="18" r="2.6" fill="var(--accent-ochre-soft)" stroke="var(--accent-ochre)" strokeWidth="0.7" />
      </svg>

      {/* 品牌题头行：左侧返回按钮 + 居中「和光天气」 */}
      <div className="relative flex items-center justify-between px-3 pb-2 pt-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="返回上一页"
          className="icon-hit gap-0.5 rounded-full px-2 text-xs font-medium text-[var(--accent-celadon)] hover:bg-[var(--bg-card)]/60"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          <span>{canGoBack ? '返回' : '今日'}</span>
        </button>

        <div className="flex flex-col items-center">
          <div className="flex items-center gap-2">
            <img
              src="./icon-192.png"
              alt=""
              className="h-6 w-6 rounded-[7px] shadow-xs ring-1 ring-black/5 dark:ring-[#EAE5DA]/15"
              aria-hidden="true"
            />
            <span className="font-serif-editorial text-[20px] font-semibold tracking-[0.12em] text-[var(--ink-primary)]">
              和光天气
            </span>
          </div>
          <span className="mt-0.5 text-[10px] tracking-[0.22em] text-[var(--ink-muted)]">
            观云知晴 · 四时和光
          </span>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          aria-label="刷新实时数据"
          className="icon-hit rounded-full text-[var(--ink-secondary)] hover:bg-[var(--bg-card)]/60"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </div>

      {/* 底部青瓷实况胶囊栏：有重要变温/连雨提醒时采用双行展示，完整露出日期、降温幅度与地点，零截断 */}
      <div className="relative px-3.5 pb-2.5">
        <div className="overflow-hidden rounded-2xl border border-[#d6e4e8] bg-[#e5eff1]/92 dark:border-[var(--border-hairline)] dark:bg-[var(--bg-card-tint)]">
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
            {!activeAlert && (
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--accent-celadon-solid)] px-2.5 py-0.5 text-[11.5px] font-medium text-[#F2EDE3]">
                {pillLabel}
              </span>
            )}

            <button
              type="button"
              onClick={onOpenCities}
              aria-label="切换监测城市"
              className={`flex min-w-0 flex-1 items-center gap-1.5 text-[13.5px] font-medium text-[var(--ink-primary)] ${
                activeAlert ? 'pl-1 text-left' : 'justify-center'
              }`}
            >
              {activeAlert && (
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--accent-celadon)]" aria-hidden="true" />
              )}
              <span className="min-w-0 truncate">{location.name}</span>
              <WeatherIcon code={current.code} wxKey={current.wxKey} isNight={!current.isDay} size={17} />
              <span className="shrink-0 font-semibold tabular-nums">{Math.round(current.temp)}°</span>
            </button>

            <div className="flex shrink-0 items-center">
              <button
                type="button"
                onClick={onOpenCities}
                aria-label="搜索城市"
                className="icon-hit rounded-full text-[var(--ink-secondary)] hover:bg-[var(--bg-card)]/60"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="设置与数据源"
                className="icon-hit rounded-full text-[var(--ink-secondary)] hover:bg-[var(--bg-card)]/60"
              >
                <Settings className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {activeAlert && (
            <button
              type="button"
              onClick={() => onSelectAlertDate?.(activeAlert.startDate)}
              disabled={!onSelectAlertDate}
              className="flex w-full items-center justify-between gap-2 border-t border-[#d1e1e6] bg-[#f4efe7]/85 px-2.5 py-1.5 text-left transition active:opacity-90 dark:border-[var(--border-hairline)] dark:bg-[var(--accent-terracotta-soft)]"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--accent-terracotta)] px-2 py-0.5 text-[11px] font-semibold text-white dark:text-[var(--ink-inverse)]">
                  {activeAlert.alertTag}
                </span>
                <span className="text-[12.5px] font-semibold leading-snug text-[#7A351E] tabular-nums dark:text-[var(--accent-terracotta)]">
                  {activeAlert.compactSummary}
                </span>
              </div>
              {onSelectAlertDate && (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#9B5B44] dark:text-[var(--accent-terracotta)]" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
