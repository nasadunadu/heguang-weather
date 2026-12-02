import {
  AlertTriangle,
  ChevronRight,
  Crosshair,
  MapPin,
  Plus,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { resolveAtmosphere } from '../../constants/atmosphere';
import { getWmoInfo } from '../../constants/weather';
import { computeSunGlowForecast } from '../../services/sunGlowEngine';
import { detectImpendingRain, detectUpcomingWeatherChanges } from '../../services/weatherEvents';
import type { CityLocation, WeatherBundle } from '../../types/weather';
import {
  aqiTagFromValue,
  formatDateParts,
  windDirToZh,
  windSpeedToLevel,
} from '../../utils/format';
import { HeroWeatherEmblem } from '../common/HeroWeatherEmblem';
import { WeatherAtmosphereCanvas } from '../common/WeatherAtmosphereCanvas';
import { WeatherIcon } from '../common/WeatherIcon';
import { Day15MultiColumn, type Day15ChartMode } from '../day15/Day15MultiColumn';
import { Day40Chart } from '../day40/Day40Chart';
import { Hourly24Strip } from './Hourly24Strip';
import { ImpendingRainBanner } from './ImpendingRainBanner';
import { LifestyleCard } from './LifestyleCard';
import { MinutelyRadarCard } from './MinutelyRadarCard';
import { SunArcCard } from './SunArcCard';
import { SunGlowBanner } from './SunGlowBanner';
import { WeatherChangeBanner } from './WeatherChangeBanner';

interface HomeViewProps {
  bundle: WeatherBundle;
  cities: CityLocation[];
  cityIndex: number;
  isActive: boolean;
  isNearby?: boolean;
  loading: boolean;
  locating: boolean;
  showSunGlowBanner: boolean;
  onOpenCities: () => void;
  onOpenSettings: () => void;
  onLocate: () => void;
  onRefresh: () => void;
  onSelectCityId: (id: string) => void;
  onOpenHourlyDetail: () => void;
  onGoDay15: (date?: string) => void;
  onGoDay40: () => void;
  onGoScenic: () => void;
}

export const HomeView = memo(function HomeView({
  bundle,
  cities,
  cityIndex,
  isActive,
  isNearby = false,
  loading,
  locating,
  showSunGlowBanner,
  onOpenCities,
  onOpenSettings,
  onLocate,
  onRefresh,
  onSelectCityId,
  onOpenHourlyDetail,
  onGoDay15,
  onGoDay40,
  onGoScenic,
}: HomeViewProps) {
  const { location, current, aqi, daily16, hourly48, yesterday, daily40, stats40, minutelyRain, alerts } = bundle;
  const today = daily16[0];
  const tomorrow = daily16[1] || today;
  const curWmo = getWmoInfo(current.code);
  const todayWmo = getWmoInfo(today.code);
  const tomWmo = getWmoInfo(tomorrow.code);
  const atm = resolveAtmosphere(current.code, current.isDay, current.windSpeed, cityIndex);

  const [activeHourIdx, setActiveHourIdx] = useState<number>(0);
  const [hourlyFocusTrigger, setHourlyFocusTrigger] = useState<number>(0);
  const [radarExpandTrigger, setRadarExpandTrigger] = useState<number>(0);
  const [radarHighlighted, setRadarHighlighted] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [rainBannerDismissKey, setRainBannerDismissKey] = useState<string>('');
  const [sunBannerDismissKey, setSunBannerDismissKey] = useState<string>('');
  const [homeDay15Mode, setHomeDay15Mode] = useState<Day15ChartMode>('line');
  const [scrolled, setScrolled] = useState<boolean>(false);
  const radarSectionRef = useRef<HTMLDivElement | null>(null);
  const hourlySectionRef = useRef<HTMLElement | null>(null);

  // 每 30 秒同步一次墙钟，确保「20分钟后有小雨」倒计时实时递减且切回前台立即校准
  useEffect(() => {
    const syncClock = () => setNowMs(Date.now());
    const timer = window.setInterval(syncClock, 30 * 1000);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncClock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const impendingRain = useMemo(
    () => detectImpendingRain(hourly48, minutelyRain, current.humidity, current.precip, nowMs),
    [hourly48, minutelyRain, current.humidity, current.precip, nowMs]
  );
  const rainNoticeKey = impendingRain
    ? `${location.id}:${impendingRain.urgency}:${impendingRain.clockLabel}:${impendingRain.hourIndex}`
    : '';

  const sunGlow = useMemo(
    () => computeSunGlowForecast(daily16, hourly48, aqi),
    [daily16, hourly48, aqi]
  );
  const sunNoticeKey = sunGlow.heroAlert ? `${location.id}:${sunGlow.heroAlert.id}` : '';

  const smoothScrollToEl = (el: HTMLElement | null) => {
    if (!el) return;
    // 直接驱动当前城市列自己的垂直滚动容器，规避横向 scroll-snap 容器吞掉 scrollIntoView
    const scroller = el.closest('.overflow-y-auto') as HTMLElement | null;
    if (scroller) {
      const elRect = el.getBoundingClientRect();
      const scRect = scroller.getBoundingClientRect();
      const targetTop = Math.max(0, scroller.scrollTop + (elRect.top - scRect.top) - 72);
      scroller.scrollTo({ top: targetTop, behavior: 'smooth' });
    } else {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleJumpToRainHour = (hourIdx: number) => {
    setActiveHourIdx(hourIdx);
    setHourlyFocusTrigger((n) => n + 1);
    const isRadar = impendingRain?.urgency === 'radar' || impendingRain?.urgency === 'now';
    if (isRadar && radarSectionRef.current) {
      setRadarExpandTrigger((n) => n + 1);
      setRadarHighlighted(true);
      window.setTimeout(() => setRadarHighlighted(false), 1600);
      smoothScrollToEl(radarSectionRef.current);
      return;
    }
    smoothScrollToEl(hourlySectionRef.current);
  };

  const handleJumpToSunCard = () => {
    onGoScenic();
  };

  const upcomingChanges = useMemo(
    () => detectUpcomingWeatherChanges(daily16, stats40.coolingEvents),
    [daily16, stats40.coolingEvents]
  );

  const isVisibleSlide = isActive || isNearby;
  const isPendingLive = !bundle.isLive && loading;
  const showRainBanner = Boolean(!isPendingLive && isVisibleSlide && impendingRain && rainNoticeKey !== rainBannerDismissKey);
  const showSunBanner = Boolean(!isPendingLive && isVisibleSlide && sunGlow.heroAlert && sunNoticeKey !== sunBannerDismissKey);
  // 首屏悬浮槽严格最多同屏 2 条通知（降雨 / 火烧云晚霞优先），绝不堆叠挤压顶部图腾
  const showChangeBanner = !isPendingLive && !(showRainBanner && showSunBanner);

  const selectedHour = hourly48[activeHourIdx] || hourly48[0];

  const aqiRingColor =
    aqi.colorKey === 'jade'
      ? '#4E8C74'
      : aqi.colorKey === 'ochre'
        ? '#C69648'
        : aqi.colorKey === 'amber'
          ? '#C86D44'
          : '#B54938';

  const todayAqiTag = aqiTagFromValue(today.aqiEstimate);
  const tomAqiTag = aqiTagFromValue(tomorrow.aqiEstimate);
  const pillCls = (k: 'jade' | 'ochre' | 'amber' | 'rose') =>
    k === 'jade'
      ? 'bg-[#dceee5] text-[#356c57]'
      : k === 'ochre'
        ? 'bg-[#efe2c4] text-[#8a6525]'
        : 'bg-[#f4d8cb] text-[#9b492c]';

  // 首屏叠在水墨实景上的文字：字色加深/提亮 + hero-ink / hero-snow 贴字柔光，任何场景图下都不与背景融合
  const heroText = atm.isDarkText ? 'text-[#14232D] hero-ink' : 'text-white hero-snow';
  const heroSub = atm.isDarkText ? 'text-[#1E3341] hero-ink' : 'text-white hero-snow';
  const glassPill = atm.isDarkText
    ? 'border-white/75 bg-[var(--bg-pill-glass)] text-[var(--ink-primary)]'
    : 'border-white/25 bg-[#0f1f2e]/42 text-[#F6F4EE]';

  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* 独立置顶导航栏：位于垂直滚动容器外部，永不滚出视口、绝不受 Android WebView 142 滚动瓦片回收或 <canvas> 合成层影响 */}
      <header
        className={`absolute top-0 right-0 left-0 z-30 flex items-center justify-between gap-2 px-2.5 pt-safe-hero pb-2 transition-colors duration-200 ${
          scrolled
            ? 'border-b border-[var(--border-hairline)] bg-[rgba(245,242,235,0.95)] text-[#182B37] shadow-[0_2px_10px_-6px_rgba(24,43,55,0.12)]'
            : heroText
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-0.5">
          <button
            type="button"
            onClick={onOpenCities}
            aria-label="打开城市列表抽屉"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-white/20"
          >
            <Plus className="h-6 w-6" aria-hidden="true" />
          </button>

          <div className="flex min-w-0 flex-1 flex-col items-start">
            <button
              type="button"
              onClick={onOpenCities}
              className="flex max-w-full items-center gap-1 text-left"
            >
              <span className="min-w-0 truncate text-[17.5px] font-semibold tracking-tight">
                {location.name}
              </span>
              <MapPin className="h-3.5 w-3.5 shrink-0 opacity-85" aria-hidden="true" />
            </button>

            {/* 固定圆点指示器：仅在关注 >= 2 座城市时展示，单城时不显示多余圆点 */}
            <div className="mt-0.5 flex max-w-full items-center gap-1.5 overflow-hidden">
              {cities.length > 1 &&
                cities.slice(0, 8).map((c, idx) => {
                  const isDotAct = idx === cityIndex;
                  const darkMode = scrolled || atm.isDarkText;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSelectCityId(c.id)}
                      aria-label={`切换至 ${c.name}`}
                      className="shrink-0 py-1"
                    >
                      <span
                        className={`block h-1.5 rounded-full transition-colors ${
                          isDotAct
                            ? `w-4 ${darkMode ? 'bg-[#1D546E]' : 'bg-white'}`
                            : `w-1.5 ${darkMode ? 'bg-[#182B37]/32' : 'bg-white/45'}`
                        }`}
                      />
                    </button>
                  );
                })}
              <span
                className={`${cities.length > 1 ? 'ml-1' : ''} truncate text-[12px] font-medium ${
                  scrolled ? 'text-[#334B59]' : heroSub
                }`}
              >
                {atm.label} · 和光天气
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={onLocate}
            aria-label="GPS 重新定位"
            className="inline-flex h-10 w-9 items-center justify-center rounded-full hover:bg-white/20"
          >
            <Crosshair className={`h-[19px] w-[19px] ${locating ? 'animate-pulse' : ''}`} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onRefresh}
            aria-label="刷新实时气象"
            className="inline-flex h-10 w-9 items-center justify-center rounded-full hover:bg-white/20"
          >
            <RefreshCw className={`h-[18px] w-[18px] ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="设置"
            className="inline-flex h-10 w-9 items-center justify-center rounded-full hover:bg-white/20"
          >
            <Settings className="h-[19px] w-[19px]" aria-hidden="true" />
          </button>
        </div>
      </header>

      <div
        onScroll={(e) => {
          const next = e.currentTarget.scrollTop > 24;
          setScrolled((prev) => (prev === next ? prev : next));
        }}
        className="no-scrollbar relative h-full w-full overflow-y-auto overscroll-y-contain pb-content-safe"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        {/* ==================== 1. 黄金比例锁定高度首屏（0/1/2 条通知绝不撑高或跳动页面） ==================== */}
        <section
          className="relative flex h-[max(596px,calc(100vh+var(--ios-standalone-gap,0px)-232px))] flex-col justify-end sm:h-[684px]"
          style={{ backgroundColor: atm.solidBackdrop }}
        >
          {/* 背景层独立收纳在 z-0 容器内（固定硬件合成层，防止安卓 WebView 横滑瓦片重光栅闪烁） */}
          <div
            className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
            style={{ transform: 'translate3d(0,0,0)', backfaceVisibility: 'hidden' }}
            aria-hidden="true"
          >
            {/* 六大天象专属水墨实景背景（晴/多云/阴/雨/雪/大风/夜空截然不同） */}
            <div
              className="absolute inset-0 bg-cover bg-center"
              style={{
                backgroundImage: `url(${atm.sceneSrc})`,
                filter: atm.imageFilter,
              }}
            />

            {/* 当前页与相邻两页保持画布常驻（邻页仅绘静态首帧、0 rAF 开销），彻底消除横滑落页瞬间重建画布引发的天空亮度跳闪 */}
            {isVisibleSlide && (
              <WeatherAtmosphereCanvas
                code={current.code}
                isDay={current.isDay}
                windSpeed={current.windSpeed}
                precip={current.precip}
                paused={!isActive}
              />
            )}

            {/* 专属天象氛围渐变罩 */}
            <div
              className="absolute inset-0 z-[6]"
              style={{ background: atm.skyGradient }}
            />
          </div>

        {/* 单独高悬于右上方开阔天空的大号艺术天气 ICON 图腾（太阳/多云/阴云/下雨/雷电/下雪/大风/雾/星月） */}
        <div
          className="pointer-events-none absolute right-6 z-[9]"
          style={{ top: 'calc(var(--safe-top-offset, 12px) + var(--hero-emblem-top-extra, 64px))' }}
        >
          <HeroWeatherEmblem
            code={current.code}
            isDay={current.isDay}
            windSpeed={current.windSpeed}
            size={112}
          />
        </div>

        {/* 首屏中腰独立悬浮槽：脱离文档流且高于底层信息区（z-20），点击箭头绝不被吞或遮挡 */}
        <div className="pointer-events-none absolute inset-x-0 bottom-[284px] z-20 flex flex-col justify-end gap-2">
          {!isPendingLive && isVisibleSlide && (
            <ImpendingRainBanner
              notice={impendingRain}
              dismissed={Boolean(rainNoticeKey && rainBannerDismissKey === rainNoticeKey)}
              isDarkText={atm.isDarkText}
              onJumpToHourly={handleJumpToRainHour}
              onDismiss={() => setRainBannerDismissKey(rainNoticeKey)}
            />
          )}
          {!isPendingLive && isVisibleSlide && showSunGlowBanner && (
            <SunGlowBanner
              event={sunGlow.heroAlert}
              dismissed={Boolean(sunNoticeKey && sunBannerDismissKey === sunNoticeKey)}
              isDarkText={atm.isDarkText}
              onJumpToSunCard={handleJumpToSunCard}
              onDismiss={() => setSunBannerDismissKey(sunNoticeKey)}
            />
          )}
          {showChangeBanner && (
            <WeatherChangeBanner
              alerts={upcomingChanges}
              isDarkText={atm.isDarkText}
              onSelectDate={(dt) => onGoDay15(dt)}
            />
          )}
        </div>

        {/* 开阔大实况信息区：固定锚定在首屏底部，超大 116px 主温 + 32px 天气字 */}
        <div className="pointer-events-none relative z-10 mt-auto px-5 pt-2 pb-14 transition-opacity duration-200">
          <div>
            <div className="flex items-end gap-2">
              <div className="flex items-start leading-none">
                <span
                  className={`font-serif-editorial text-[116px] leading-[0.86] font-normal tracking-[-0.04em] tabular-nums ${heroText}`}
                >
                  {isPendingLive ? '--' : Math.round(current.temp)}
                </span>
                <span className={`mt-1 ml-0.5 font-sans text-[48px] leading-none font-light ${heroText}`}>°</span>
              </div>
              <span className={`font-serif-editorial mb-2.5 text-[32px] leading-none font-medium ${heroText}`}>
                {isPendingLive ? '同步中' : curWmo.text}
              </span>
            </div>

            <div className={`mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[16px] font-medium ${heroSub}`}>
              <span>最高 {isPendingLive ? '--' : Math.round(today.tmax)}°</span>
              <span>最低 {isPendingLive ? '--' : Math.round(today.tmin)}°</span>
              <span className="opacity-60">|</span>
              <span>体感 {isPendingLive ? '--' : Math.round(current.apparent)}°</span>
            </div>

            <div className={`mt-1.5 flex items-center gap-2.5 text-[15px] font-medium ${heroSub}`}>
              <span>
                {windDirToZh(current.windDir)} {windSpeedToLevel(current.windSpeed)}级
              </span>
              <span className="opacity-60">|</span>
              <span>湿度 {current.humidity}%</span>
              {current.obsAnchored && (
                <span className="rounded-full bg-white/90 px-2 py-0.5 text-[12px] font-medium text-[var(--accent-celadon-deep)] [text-shadow:none]">
                  {current.resolutionKm && current.resolutionKm <= 2 ? '1km 实况' : '实况校准'}
                </span>
              )}
            </div>
          </div>

          {/* 空气质量胶囊（干净留白，多源入口由底栏承接） */}
          <div className="pointer-events-auto mt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenHourlyDetail}
              className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-[14px] font-medium shadow-xs active:scale-95 ${glassPill}`}
            >
              <span
                className="h-3.5 w-3.5 rounded-full border-[2.5px]"
                style={{ borderColor: aqiRingColor }}
                aria-hidden="true"
              />
              <span>
                {aqi.level} {aqi.cnAqi}
              </span>
              <span className="opacity-50">·</span>
              <span>PM2.5 {aqi.pm25}</span>
            </button>
          </div>
        </div>
      </section>

      {/* ==================== 2. 暖玉宣纸主体纵向信息流 ==================== */}
      <div className="relative z-10 -mt-5 space-y-3.5 px-3.5">
        {/* 模块 A：紧凑单行「今天 / 明天」双栏卡（稳稳卡在第一屏底部，绝不折行） */}
        <section className="paper-card grid grid-cols-2 divide-x divide-[var(--border-hairline)] rounded-[20px]">
          <button
            type="button"
            onClick={() => onGoDay15(today.date)}
            className="flex flex-col justify-between px-3.5 py-3 text-left transition active:bg-[var(--bg-card-soft)]"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="shrink-0 text-[15.5px] font-semibold text-[var(--ink-primary)]">今天</span>
              <span className="flex min-w-0 items-center gap-1 text-[13.5px] text-[var(--ink-secondary)]">
                <WeatherIcon code={today.code} size={18} />
                <span className="truncate">{todayWmo.shortText}</span>
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-1.5">
              <span className="text-[16.5px] font-semibold whitespace-nowrap tabular-nums text-[var(--ink-primary)]">
                {Math.round(today.tmax)}°/{Math.round(today.tmin)}°
              </span>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${pillCls(todayAqiTag.colorKey)}`}
              >
                {todayAqiTag.label}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onGoDay15(tomorrow.date)}
            className="flex flex-col justify-between px-3.5 py-3 text-left transition active:bg-[var(--bg-card-soft)]"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="shrink-0 text-[15.5px] font-semibold text-[var(--ink-primary)]">明天</span>
              <span className="flex min-w-0 items-center gap-1 text-[13.5px] text-[var(--ink-secondary)]">
                <WeatherIcon code={tomorrow.code} size={18} />
                <span className="truncate">{tomWmo.shortText}</span>
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-1.5">
              <span className="text-[16.5px] font-semibold whitespace-nowrap tabular-nums text-[var(--ink-primary)]">
                {Math.round(tomorrow.tmax)}°/{Math.round(tomorrow.tmin)}°
              </span>
              <span
                className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${pillCls(tomAqiTag.colorKey)}`}
              >
                {tomAqiTag.label}
              </span>
            </div>
          </button>
        </section>

        {/* 气象预警 / 短临降水 / 离线提示 */}
        {alerts.length > 0 && (
          <div className="paper-card flex items-start gap-2.5 rounded-2xl border-l-4 border-l-[var(--accent-terracotta)] px-4 py-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-terracotta)]" aria-hidden="true" />
            <div className="min-w-0 text-[13px]">
              <div className="font-semibold text-[var(--ink-primary)]">{alerts[0].title}</div>
              <p className="mt-0.5 line-clamp-2 text-[12.5px] text-[var(--ink-secondary)]">{alerts[0].text}</p>
            </div>
          </div>
        )}

        {minutelyRain && (
          <div ref={radarSectionRef}>
            <MinutelyRadarCard
              locationName={location.name}
              elevation={bundle.elevation}
              current={current}
              hourly48={hourly48}
              minutely={minutelyRain}
              nowMs={nowMs}
              forceExpandSignal={radarExpandTrigger}
              highlighted={radarHighlighted}
            />
          </div>
        )}

        {!loading && !bundle.isLive && isActive && (
          <div className="flex items-center justify-between rounded-2xl border border-[#e6d5b8] bg-[#faf3e5] px-4 py-2.5 text-[12.5px] text-[#7c5a21]">
            <span>实时源暂不可达，当前展示基准快照</span>
            <button
              type="button"
              onClick={onRefresh}
              className="rounded-full bg-[#c69648] px-3 py-1 text-[12px] font-medium text-white"
            >
              重试
            </button>
          </div>
        )}

        {/* 模块 B：24 小时预报（位于第一屏下方，向上滑动即见） */}
        <section ref={hourlySectionRef} className="paper-card overflow-hidden rounded-[22px] pt-4 pb-3">
          <div className="mb-2 flex items-center justify-between px-4">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="shrink-0 text-[16px] font-semibold text-[var(--ink-primary)]">24小时预报</h2>
              {selectedHour && (
                <span className="truncate rounded-full bg-[var(--bg-card-soft)] px-2.5 py-0.5 text-[12px] text-[var(--ink-secondary)]">
                  {selectedHour.hourLabel} · {selectedHour.temp}° · {getWmoInfo(selectedHour.code).shortText}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenHourlyDetail}
              className="inline-flex shrink-0 items-center gap-0.5 text-[13px] font-medium text-[var(--accent-celadon)]"
            >
              <span>详情</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <Hourly24Strip
            hours={hourly48}
            activeIdx={activeHourIdx}
            onSelectIdx={setActiveHourIdx}
            impendingRain={impendingRain}
            focusTrigger={hourlyFocusTrigger}
          />
        </section>

        {/* 模块 C：15 天天气预报（内置「折线 | 柱状」切换） */}
        <section className="paper-card overflow-hidden rounded-[22px]">
          <div className="flex items-center justify-between px-4 pt-4 pb-1">
            <div className="flex items-center gap-2">
              <span className="h-4 w-1 rounded-full bg-[var(--accent-terracotta)]" aria-hidden="true" />
              <h2 className="text-[16px] font-semibold text-[var(--ink-primary)]">15天预报</h2>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center rounded-lg bg-[var(--bg-card-soft)] p-0.5 text-[12px]">
                <button
                  type="button"
                  onClick={() => setHomeDay15Mode('line')}
                  className={`rounded-md px-2.5 py-0.5 font-medium transition ${
                    homeDay15Mode === 'line'
                      ? 'bg-white text-[var(--accent-celadon)] shadow-xs'
                      : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  折线
                </button>
                <button
                  type="button"
                  onClick={() => setHomeDay15Mode('bar')}
                  className={`rounded-md px-2.5 py-0.5 font-medium transition ${
                    homeDay15Mode === 'bar'
                      ? 'bg-white text-[var(--accent-celadon)] shadow-xs'
                      : 'text-[var(--ink-secondary)]'
                  }`}
                >
                  柱状
                </button>
              </div>
              <button
                type="button"
                onClick={() => onGoDay15(today.date)}
                className="inline-flex items-center text-[13px] font-medium text-[var(--accent-celadon)]"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <Day15MultiColumn
            yesterday={yesterday}
            daily16={daily16}
            selectedDate={today.date}
            onSelectDate={(dt) => onGoDay15(dt)}
            mode={homeDay15Mode}
            compact
          />
        </section>

        {/* 模块 D：40 天天气趋势与统计预览（整行全宽标题不折行，去掉冗余技术副标题，右下角 40DAY详情 >） */}
        <section className="paper-card rounded-[22px] p-4">
          <div className="mb-2.5 flex items-center gap-2">
            <span className="h-4 w-1 shrink-0 rounded-full bg-[var(--accent-celadon)]" aria-hidden="true" />
            <h2 className="truncate text-[16px] font-semibold tracking-tight text-[var(--ink-primary)]">
              未来40天，{stats40.coolingCount}次显著降温，{stats40.rainDays}天降水
            </h2>
          </div>

          <div
            role="button"
            tabIndex={0}
            onClick={onGoDay40}
            onKeyDown={(e) => e.key === 'Enter' && onGoDay40()}
            className="cursor-pointer"
          >
            <Day40Chart days={daily40} stats={stats40} compact showRainBars={false} />
          </div>

          <button
            type="button"
            onClick={onGoDay40}
            className="mt-2.5 flex w-full items-center justify-between gap-2 rounded-xl bg-[var(--bg-card-tint)] px-3.5 py-2.5 text-[13px] text-[var(--ink-primary)] transition hover:bg-[#e1edf0] active:scale-[0.99]"
          >
            <span className="truncate">
              最高 <strong className="text-[var(--accent-terracotta)]">{Math.round(stats40.maxDay.tmax)}°</strong>（
              {formatDateParts(stats40.maxDay.date).md}）· 最低{' '}
              <strong className="text-[var(--accent-celadon)]">{Math.round(stats40.minDay.tmin)}°</strong>（
              {formatDateParts(stats40.minDay.date).md}）
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-[var(--accent-celadon)]">
              <span>40DAY详情</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </button>
        </section>

        {/* 模块 E：日照动态弧线 + 风向罗盘（轻入口直达第 4 Tab 观景志） */}
        <SunArcCard today={today} current={current} sunGlow={sunGlow} onGoScenic={onGoScenic} />

        {/* 模块 F：和光四时锦囊 */}
        <LifestyleCard bundle={bundle} />
      </div>
      </div>
    </div>
  );
});
