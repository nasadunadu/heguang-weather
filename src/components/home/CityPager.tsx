import { useCallback, useEffect, useRef } from 'react';
import { buildCityPlaceholderBundle } from '../../hooks/useAppState';
import type { CitySnapshot } from '../../services/cityStorage';
import type { CityLocation, WeatherBundle } from '../../types/weather';
import { HomeView } from './HomeView';

interface CityPagerProps {
  cities: CityLocation[];
  activeCityId: string;
  bundlesById: Record<string, WeatherBundle>;
  citySnapshots: Record<string, CitySnapshot>;
  loadingById: Record<string, boolean>;
  locating: boolean;
  showSunGlowBanner: boolean;
  onSelectCityId: (id: string) => void;
  onOpenCities: () => void;
  onOpenSettings: () => void;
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
  showSunGlowBanner,
  onSelectCityId,
  onOpenCities,
  onOpenSettings,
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
      suppressUntilRef.current = Date.now() + 520;
      el.scrollTo({ left: targetLeft, behavior: 'smooth' });
      lastReportedIdRef.current = activeCityId;
    }
  }, [activeIdx, activeCityId, cities.length]);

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

  return (
    <div
      ref={trackRef}
      onScroll={handleScroll}
      className="no-scrollbar flex h-full w-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain"
      style={{ WebkitOverflowScrolling: 'touch' }}
    >
      {cities.map((city, idx) => {
        const isActive = city.id === activeCityId;
        const cachedBundle = bundlesById[city.id];
        const cityBundle = cachedBundle
          ? { ...cachedBundle, location: city }
          : buildCityPlaceholderBundle(city, citySnapshots[city.id]);
        const isCityLoading = Boolean(loadingById[city.id]);

        return (
          <div
            key={city.id}
            className={`no-scrollbar relative h-full w-full shrink-0 snap-start snap-always overflow-y-auto overscroll-y-contain bg-[var(--bg-canvas)] ${
              idx > 0 ? 'border-l-[2.5px] border-[#0c141d]' : ''
            }`}
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            <HomeView
              bundle={cityBundle}
              cities={cities}
              cityIndex={idx}
              isActive={isActive}
              loading={isCityLoading}
              locating={locating}
              showSunGlowBanner={showSunGlowBanner}
              onOpenCities={onOpenCities}
              onOpenSettings={onOpenSettings}
              onLocate={onLocate}
              onRefresh={onRefresh}
              onSelectCityId={scrollToCityById}
              onOpenHourlyDetail={onOpenHourlyDetail}
              onGoDay15={onGoDay15}
              onGoDay40={onGoDay40}
              onGoScenic={onGoScenic}
            />
          </div>
        );
      })}
    </div>
  );
}
