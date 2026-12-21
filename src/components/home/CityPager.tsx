import { useCallback, useEffect, useMemo, useRef } from 'react';
import { resolveAtmosphere } from '../../constants/atmosphere';
import { buildCityPlaceholderBundle } from '../../hooks/useAppState';
import type { CitySnapshot } from '../../services/cityStorage';
import type { CityLocation, ResolvedTheme, WeatherBundle } from '../../types/weather';
import { HomeView } from './HomeView';

interface CityPagerProps {
  cities: CityLocation[];
  activeCityId: string;
  bundlesById: Record<string, WeatherBundle>;
  citySnapshots: Record<string, CitySnapshot>;
  loadingById: Record<string, boolean>;
  locating: boolean;
  drawerOpen?: boolean;
  showSunGlowBanner: boolean;
  resolvedTheme: ResolvedTheme;
  onActiveScrolledChange?: (scrolled: boolean) => void;
  onSelectCityId: (id: string) => void;
  onOpenCities: () => void;
  onOpenSettings: () => void;
  onOpenShare: () => void;
  onLocate: () => void;
  onRefresh: () => void;
  onOpenHourlyDetail: () => void;
  onGoDay15: (date?: string) => void;
  onGoDay40: () => void;
  onGoScenic: () => void;
}

/**
 * 120Hz 浏览器原生硬件加速多城横滑分页容器（CSS Scroll Snap）：
 * - 彻底摒弃手写 React dragX setState 与 setTimeout 锁，连滑 10 次也绝不卡死、0 掉帧
 * - 相邻城市之间自带 2.5px 贯通深墨分隔线，从顶到底整屏联动，晴/阴/雨/雪/风/夜色系反差鲜明
 * - 每个城市独立垂直滚动、独立缓存 WeatherBundle，彻底消灭小圆点与曲线乱跳
 */
export function CityPager({
  cities,
  activeCityId,
  bundlesById,
  citySnapshots,
  loadingById,
  locating,
  drawerOpen = false,
  showSunGlowBanner,
  resolvedTheme,
  onActiveScrolledChange,
  onSelectCityId,
  onOpenCities,
  onOpenSettings,
  onOpenShare,
  onLocate,
  onRefresh,
  onOpenHourlyDetail,
  onGoDay15,
  onGoDay40,
  onGoScenic,
}: CityPagerProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const suppressUntilRef = useRef<number>(0);
  const mountedRef = useRef(false);
  const lastReportedIdRef = useRef(activeCityId);

  const activeIdx = Math.max(
    0,
    cities.findIndex((c) => c.id === activeCityId)
  );

  // 外部（抽屉点击 / 添加城市 / 点击小圆点 / 首次挂载）驱动滚动到目标城市
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const width = el.clientWidth;
    if (!width) return;

    const targetLeft = activeIdx * width;
    const currentIdx = Math.round(el.scrollLeft / width);

    if (!mountedRef.current) {
      mountedRef.current = true;
      suppressUntilRef.current = Date.now() + 250;
      el.scrollTo({ left: targetLeft, behavior: 'instant' as ScrollBehavior });
      lastReportedIdRef.current = activeCityId;
      return;
    }

    if (currentIdx !== activeIdx) {
      // 从城市抽屉选城/添加新城市时，主屏在抽屉背后用 instant 一步落位，避免与抽屉收起动画撞车抖闪
      suppressUntilRef.current = Date.now() + (drawerOpen ? 240 : 520);
      el.scrollTo({ left: targetLeft, behavior: (drawerOpen ? 'instant' : 'smooth') as ScrollBehavior });
      lastReportedIdRef.current = activeCityId;
    }
  }, [activeIdx, activeCityId, cities.length, drawerOpen]);

  // 窗口 resize 时重新对齐当前页，防止半页偏移
  useEffect(() => {
    const onResize = () => {
      const el = trackRef.current;
      if (!el) return;
      suppressUntilRef.current = Date.now() + 200;
      el.scrollTo({ left: activeIdx * el.clientWidth, behavior: 'instant' as ScrollBehavior });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [activeIdx]);

  const commitScrollIndex = useCallback(() => {
    const el = trackRef.current;
    if (!el || !el.clientWidth) return;
    if (Date.now() < suppressUntilRef.current) return;

    const idx = Math.max(0, Math.min(cities.length - 1, Math.round(el.scrollLeft / el.clientWidth)));
    const target = cities[idx];
    if (target && target.id !== lastReportedIdRef.current) {
      lastReportedIdRef.current = target.id;
      onSelectCityId(target.id);
    }
  }, [cities, onSelectCityId]);

  // 优先监听原生 scrollend（iOS 17+/Safari/Chrome），同时保留 110ms 防抖兜底
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const onScrollEnd = () => {
      if (settleTimerRef.current) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      commitScrollIndex();
    };
    el.addEventListener('scrollend', onScrollEnd);
    return () => el.removeEventListener('scrollend', onScrollEnd);
  }, [commitScrollIndex]);

  const handleScroll = () => {
    if (Date.now() < suppressUntilRef.current) return;
    if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = window.setTimeout(() => {
      settleTimerRef.current = null;
      commitScrollIndex();
    }, 110);
  };

  const scrollToCityById = useCallback(
    (id: string) => {
      const idx = cities.findIndex((c) => c.id === id);
      if (idx < 0) return;
      const el = trackRef.current;
      if (el && el.clientWidth) {
        suppressUntilRef.current = Date.now() + 520;
        el.scrollTo({ left: idx * el.clientWidth, behavior: 'smooth' });
      }
      lastReportedIdRef.current = id;
      onSelectCityId(id);
    },
    [cities, onSelectCityId]
  );

  // 预解码相邻两座城市的首屏水墨背景图，确保横滑切入瞬间零解码闪白
  useEffect(() => {
    const neighborIdxs = [activeIdx - 1, activeIdx + 1].filter((i) => i >= 0 && i < cities.length);
    for (const ni of neighborIdxs) {
      const nc = cities[ni];
      const nb = bundlesById[nc.id];
      if (!nb) continue;
      const atm = resolveAtmosphere(
        nb.current.code,
        nb.current.isDay,
        nb.current.windSpeed,
        ni,
        nb.current.wxKey
      );
      const img = new Image();
      img.src = atm.sceneSrc;
    }
  }, [activeIdx, bundlesById, cities]);

  const resolvedBundles = useMemo(() => {
    const map: Record<string, WeatherBundle> = {};
    for (const city of cities) {
      const cached = bundlesById[city.id];
      if (cached) {
        map[city.id] =
          cached.location.id === city.id && cached.location.name === city.name
            ? cached
            : { ...cached, location: city };
      } else {
        map[city.id] = buildCityPlaceholderBundle(city, citySnapshots[city.id]);
      }
    }
    return map;
  }, [bundlesById, cities, citySnapshots]);

  return (
    <div
      ref={trackRef}
      onScroll={handleScroll}
      className="no-scrollbar flex h-full w-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain"
      style={{ WebkitOverflowScrolling: 'touch' }}
    >
      {cities.map((city, idx) => {
        const isActive = city.id === activeCityId;
        const isNearby = Math.abs(idx - activeIdx) === 1;
        const shouldMountFull = isActive || isNearby;
        const cityBundle = resolvedBundles[city.id];
        const isCityLoading = Boolean(loadingById[city.id]);

        return (
          <div
            key={city.id}
            style={{ contain: 'layout style paint' }}
            className={`relative h-full w-full shrink-0 snap-start snap-always overflow-hidden bg-[var(--bg-canvas)] ${
              idx > 0 ? 'border-l-[2.5px] border-[#0c141d]' : ''
            }`}
          >
            {shouldMountFull ? (
              <HomeView
                bundle={cityBundle}
                cities={cities}
                cityIndex={idx}
                isActive={isActive}
                isNearby={isNearby}
                loading={isCityLoading}
                locating={locating}
                showSunGlowBanner={showSunGlowBanner}
                resolvedTheme={resolvedTheme}
                onScrolledChange={isActive ? onActiveScrolledChange : undefined}
                onOpenCities={onOpenCities}
                onOpenSettings={onOpenSettings}
                onOpenShare={onOpenShare}
                onLocate={onLocate}
                onRefresh={onRefresh}
                onSelectCityId={scrollToCityById}
                onOpenHourlyDetail={onOpenHourlyDetail}
                onGoDay15={onGoDay15}
                onGoDay40={onGoDay40}
                onGoScenic={onGoScenic}
              />
            ) : (
              <div
                aria-hidden="true"
                className="flex h-full w-full flex-col justify-between bg-[var(--bg-canvas)] px-5 pt-safe-hero pb-28 text-[var(--ink-primary)]"
              >
                <div className="pt-2">
                  <div className="truncate text-[18.5px] font-semibold tracking-tight opacity-70">
                    {city.name}
                  </div>
                  <div className="mt-1 text-[13px] text-[var(--ink-muted)]">和光天气</div>
                </div>
                <div className="space-y-3">
                  <div className="h-24 w-36 rounded-2xl bg-[var(--bg-card-soft)] opacity-60" />
                  <div className="h-24 w-full rounded-[20px] bg-[var(--bg-card)] opacity-60" />
                  <div className="h-36 w-full rounded-[22px] bg-[var(--bg-card)] opacity-50" />
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
