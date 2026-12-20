import { Calendar, CalendarDays, CalendarRange, Sun } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BlessingRitualOverlay,
  type BlessingRitualRequest,
} from './components/calendar/BlessingRitualOverlay';
import { CalendarView, type CalendarMode } from './components/calendar/CalendarView';
import { Day15View } from './components/day15/Day15View';
import { Day40View } from './components/day40/Day40View';
import { CityPager } from './components/home/CityPager';
import { AndroidInstallPrompt } from './components/modals/AndroidInstallPrompt';
import { CityDrawer } from './components/modals/CityDrawer';
import { HourlyDetailModal } from './components/modals/HourlyDetailModal';
import { ScenicModal } from './components/modals/ScenicModal';
import { SettingsModal } from './components/modals/SettingsModal';
import { ShareCardModal } from './components/modals/ShareCardModal';
import { UpdateModal } from './components/modals/UpdateModal';
import { resolveAtmosphere, resolveHeroSurface } from './constants/atmosphere';
import { getWmoInfo } from './constants/weather';
import type { DailyCalendarTheme } from './data/dailyCalendarCatalog';
import { useAppState } from './hooks/useAppState';
import { useBlessingCheckIn } from './hooks/useBlessingCheckIn';
import { usePwaInstall } from './hooks/usePwaInstall';
import { useSwipeBack } from './hooks/useSwipeBack';
import { parseDateKey } from './services/calendarEngine';
import {
  checkForAppUpdate,
  getSkippedUpdateCode,
  isNativeAndroid,
  isNativeApp,
  markUpdateCodeSkipped,
  openNativeDownloadUrl,
  registerNativeBackHandler,
  syncNativeSystemBars,
  syncNativeWidgetSnapshot,
  type AppUpdateInfo,
} from './services/nativeBridge';
import { detectImpendingRain } from './services/weatherEvents';
import { initIosStandaloneViewportFix } from './utils/iosViewport';
import { resolveTopBarContract, syncDocumentTopChrome } from './utils/themeState';

type TabId = 'home' | 'day15' | 'day40' | 'calendar';

export default function App() {
  const {
    settings,
    updateSettings,
    themeMode,
    resolvedTheme,
    dataTheme,
    setThemeMode,
    cities,
    activeCity,
    selectCity,
    addCity,
    removeCity,
    moveCity,
    pinCityTop,
    bundle,
    bundlesById,
    citySnapshots,
    loading,
    loadingById,
    locating,
    geoNotice,
    setGeoNotice,
    refreshWeather,
    refreshSavedCitiesIfStale,
    locateCurrentPosition,
    ensureExtended40Days,
  } = useAppState();

  const [tab, setTab] = useState<TabId>('home');
  const [homeScrolled, setHomeScrolled] = useState<boolean>(false);
  const [navStack, setNavStack] = useState<TabId[]>(['home']);
  const [selectedDay15Date, setSelectedDay15Date] = useState<string>('');
  const [hourlyOpen, setHourlyOpen] = useState(false);
  const [scenicOpen, setScenicOpen] = useState(false);
  const [citiesOpen, setCitiesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const lastScreenshotAtRef = useRef<number>(0);

  // 万年历双态与道教灵符祈福状态
  const { todayKey, isBlessed, markBlessed, streakDays } = useBlessingCheckIn();
  const todayParts = parseDateKey(todayKey);
  const [calendarMode, setCalendarMode] = useState<CalendarMode>('art');
  const [calYear, setCalYear] = useState<number>(todayParts.year);
  const [calMonth, setCalMonth] = useState<number>(todayParts.month);
  const [calSelectedDate, setCalSelectedDate] = useState<string>(todayKey);
  const prevTodayKeyRef = useRef<string>(todayKey);

  // iOS PWA 常驻后台跨零点唤醒后，自动将停在昨日“今天”的日历焦点推进到新的一天
  useEffect(() => {
    const prev = prevTodayKeyRef.current;
    if (prev === todayKey) return;
    prevTodayKeyRef.current = todayKey;
    const p = parseDateKey(todayKey);
    setCalYear(p.year);
    setCalMonth(p.month);
    setCalSelectedDate((cur) => (cur === prev ? todayKey : cur));
  }, [todayKey]);
  const [ritualReq, setRitualReq] = useState<BlessingRitualRequest | null>(null);
  const [replayingToday, setReplayingToday] = useState(false);
  const ritualSeqRef = useRef(0);
  const calendarSubBackRef = useRef<(() => boolean) | null>(null);

  const {
    env: pwaEnv,
    installed: pwaInstalled,
    canNativeInstall,
    triggerNativeInstall,
    androidGuide,
  } = usePwaInstall();

  const subScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (root.getAttribute('data-theme') !== dataTheme) {
      root.setAttribute('data-theme', dataTheme);
    }
    if (root.style.colorScheme !== resolvedTheme) {
      root.style.colorScheme = resolvedTheme;
    }
    const nativeAndroid = isNativeAndroid();
    if (nativeAndroid) {
      root.setAttribute('data-platform', 'android-native');
      root.setAttribute('data-standalone', 'true');
      return;
    }
    root.removeAttribute('data-platform');
    return initIosStandaloneViewportFix();
  }, [dataTheme, resolvedTheme]);

  // 切城或离开首页时重置吸顶态，保证物理顶色准确无残留
  useEffect(() => {
    setHomeScrolled(false);
  }, [activeCity.id, tab]);

  // 物理顶色铁律：meta[name="theme-color"] 恒等于屏幕最顶端渲染色，亮度 < 0.32 裁决状态栏浅字；
  // documentElement.style.colorScheme 仅绑 resolvedTheme（解耦气象昼夜）
  const activeCityIdx = Math.max(
    0,
    cities.findIndex((c) => c.id === activeCity.id)
  );
  const activeAtm = resolveAtmosphere(
    bundle.current.code,
    bundle.current.isDay,
    bundle.current.windSpeed,
    activeCityIdx,
    bundle.current.wxKey
  );
  const activeSurface = resolveHeroSurface(activeAtm, resolvedTheme);
  const topContract = resolveTopBarContract({
    tab,
    scrolled: tab === 'home' ? homeScrolled : false,
    atm: activeAtm,
    surface: activeSurface,
    resolvedTheme,
  });

  const topColorRef = useRef<string>(topContract.topColor);
  topColorRef.current = topContract.topColor;
  const anyOverlayOpen =
    settingsOpen || shareOpen || hourlyOpen || scenicOpen || updateOpen || citiesOpen;
  const prevOverlayOpenRef = useRef<boolean>(anyOverlayOpen);

  useEffect(() => {
    syncDocumentTopChrome(topContract.topColor, true);
    try {
      if (tab === 'home' && !homeScrolled) {
        localStorage.setItem(`hgtc_last_top_color_${resolvedTheme}`, topContract.topColor);
        if (/^\.\/scenes\/[a-z0-9-]+\.jpg$/i.test(activeAtm.sceneSrc)) {
          localStorage.setItem('hgtc_last_scene', activeAtm.sceneSrc);
        }
      }
    } catch {
      // ignore
    }
    void syncNativeSystemBars({
      lightStatusBar: topContract.lightStatusBar,
      lightNavigationBar: topContract.lightNavigationBar,
    });
    // 240ms 润墨切换过渡结束后再补刷一次 DOM 替换，防止 iOS WebKit 在动画途中吞掉 theme-color 重采样
    const postTransitionTimer = window.setTimeout(() => {
      syncDocumentTopChrome(topColorRef.current, true);
    }, 270);
    return () => window.clearTimeout(postTransitionTimer);
  }, [
    activeAtm.sceneSrc,
    homeScrolled,
    resolvedTheme,
    tab,
    themeMode,
    topContract.lightNavigationBar,
    topContract.lightStatusBar,
    topContract.topColor,
  ]);

  // 捕获全站所有原生 <dialog> close 事件（close 不冒泡，需捕获阶段）及抽屉关闭，关闭后双拍强制重建 meta[name="theme-color"]
  useEffect(() => {
    let rafId = 0;
    let settleTimer = 0;
    const scheduleResync = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (settleTimer) window.clearTimeout(settleTimer);
      rafId = window.requestAnimationFrame(() => {
        syncDocumentTopChrome(topColorRef.current, true);
        settleTimer = window.setTimeout(() => {
          syncDocumentTopChrome(topColorRef.current, true);
        }, 60);
      });
    };
    const onDialogCloseCapture = (evt: Event) => {
      if (evt.target instanceof HTMLDialogElement) {
        scheduleResync();
      }
    };
    document.addEventListener('close', onDialogCloseCapture, true);
    return () => {
      document.removeEventListener('close', onDialogCloseCapture, true);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (settleTimer) window.clearTimeout(settleTimer);
    };
  }, []);

  useEffect(() => {
    const wasOpen = prevOverlayOpenRef.current;
    prevOverlayOpenRef.current = anyOverlayOpen;
    if (!wasOpen || anyOverlayOpen) return;
    let settleTimer = 0;
    const rafId = window.requestAnimationFrame(() => {
      syncDocumentTopChrome(topColorRef.current, true);
      settleTimer = window.setTimeout(() => {
        syncDocumentTopChrome(topColorRef.current, true);
      }, 60);
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      if (settleTimer) window.clearTimeout(settleTimer);
    };
  }, [anyOverlayOpen]);

  const navigateTo = useCallback((next: TabId) => {
    setTab((curr) => {
      if (curr === next) return curr;
      setNavStack((stack) => [...stack.slice(-6), next]);
      return next;
    });
    subScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const goBack = useCallback(() => {
    if (shareOpen) {
      setShareOpen(false);
      return;
    }
    if (updateOpen) {
      setUpdateOpen(false);
      return;
    }
    if (hourlyOpen) {
      setHourlyOpen(false);
      return;
    }
    if (scenicOpen) {
      setScenicOpen(false);
      return;
    }
    if (citiesOpen) {
      setCitiesOpen(false);
      return;
    }
    if (settingsOpen) {
      setSettingsOpen(false);
      return;
    }
    if (tab === 'calendar' && calendarSubBackRef.current?.()) {
      return;
    }
    setNavStack((stack) => {
      if (stack.length <= 1) {
        setTab('home');
        return ['home'];
      }
      const nextStack = stack.slice(0, -1);
      setTab(nextStack[nextStack.length - 1]);
      return nextStack;
    });
    subScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [citiesOpen, hourlyOpen, scenicOpen, settingsOpen, shareOpen, tab, updateOpen]);

  const canGoBack = tab !== 'home' || navStack.length > 1;

  // 切换到「40天」Tab 时，若当前城市尚未拉取后置 16–40 天趋势则立即按需补齐
  useEffect(() => {
    if (tab === 'day40') {
      void ensureExtended40Days(activeCity);
    }
  }, [tab, activeCity, ensureExtended40Days]);

  // 安卓原生端启动后静默检查一次新版本（延迟 2.2s），并在后台切回前台超过 30 分钟时自动复检
  useEffect(() => {
    if (!isNativeAndroid()) return;
    let lastCheckedAt = 0;

    const runSilentCheck = () => {
      lastCheckedAt = Date.now();
      void checkForAppUpdate().then((res) => {
        if (res && res.hasUpdate && res.latestCode !== getSkippedUpdateCode()) {
          setUpdateInfo(res);
          setUpdateOpen(true);
        }
      });
    };

    const timer = window.setTimeout(runSilentCheck, 2200);
    const onVis = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheckedAt > 30 * 60 * 1000) {
        runSilentCheck();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const handleManualCheckUpdate = useCallback(async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      const res = await checkForAppUpdate();
      if (!res) {
        setGeoNotice('暂未连上更新服务，请稍后重试');
        return;
      }
      if (res.hasUpdate) {
        setSettingsOpen(false);
        setUpdateInfo(res);
        setUpdateOpen(true);
      } else {
        setGeoNotice(`当前已是最新版本（v${res.currentVersion}）`);
      }
    } finally {
      setCheckingUpdate(false);
    }
  }, [checkingUpdate, setGeoNotice]);

  // 监听 Android 14+ 零权限截屏回调（方案 B）：按当前所在页自动弹出对应分享卡片（日历页弹日历签，天气页弹天气卡）
  useEffect(() => {
    const onScreenshot = () => {
      const now = Date.now();
      if (now - lastScreenshotAtRef.current < 3000) return;
      if (shareOpen || citiesOpen || settingsOpen || updateOpen || hourlyOpen || scenicOpen || ritualReq) return;
      lastScreenshotAtRef.current = now;
      setShareOpen(true);
    };
    window.addEventListener('heguang:screenshot', onScreenshot);
    return () => {
      window.removeEventListener('heguang:screenshot', onScreenshot);
    };
  }, [citiesOpen, hourlyOpen, ritualReq, scenicOpen, settingsOpen, shareOpen, updateOpen]);

  // 监听安卓桌面小组件点击传入的目标城市 ID，直达对应城市首页
  useEffect(() => {
    const onWidgetSelectCity = (evt: Event) => {
      const detail = (evt as CustomEvent<{ cityId?: string }>).detail;
      if (detail?.cityId && cities.some((c) => c.id === detail.cityId)) {
        selectCity(detail.cityId);
        setTab('home');
      }
    };
    window.addEventListener('heguang:select-city', onWidgetSelectCity);
    return () => window.removeEventListener('heguang:select-city', onWidgetSelectCity);
  }, [cities, selectCity]);

  // App 实时数据刷新或切城后，毫秒级推送精简快照给 Android 4×2 / 2×2 水墨桌面小组件
  useEffect(() => {
    if (!isNativeAndroid() || !bundle.isLive) return;
    const today = bundle.daily16[0];
    if (!today) return;
    const wmo = getWmoInfo(bundle.current.code, bundle.current.wxKey);
    const atm = resolveAtmosphere(
      bundle.current.code,
      bundle.current.isDay,
      bundle.current.windSpeed,
      activeCityIdx,
      bundle.current.wxKey
    );
    const sceneFile = atm.sceneSrc.split('/').pop() || 'sunny-01.jpg';
    const rain = detectImpendingRain(
      bundle.hourly48,
      bundle.minutelyRain,
      bundle.current.humidity,
      bundle.current.precip,
      Date.now()
    );
    const rainNotice =
      rain && (rain.urgency === 'radar' || rain.urgency === 'now') ? rain.headline : '';
    const shortCityName = bundle.location.name.split('·')[0]?.trim() || bundle.location.name;
    const hourlySlots = [0, 3, 6, 9]
      .map((offset) => bundle.hourly48[offset])
      .filter(Boolean)
      .map((pt, i) => ({
        label: i === 0 ? '现在' : `${pt.hourLabel.slice(0, 2)}时`,
        temp: Math.round(pt.temp),
        code: pt.code,
        wxKey: pt.wxKey,
        isDay: pt.isDay,
      }));

    void syncNativeWidgetSnapshot({
      cityId: bundle.location.id,
      cityName: shortCityName,
      fullName: bundle.location.name,
      lat: bundle.location.lat,
      lon: bundle.location.lon,
      temp: Math.round(bundle.current.temp),
      code: bundle.current.code,
      wxKey: bundle.current.wxKey,
      weatherText: wmo.shortText,
      isDay: bundle.current.isDay,
      aqi: bundle.aqi.cnAqi,
      aqiLevel: bundle.aqi.level,
      aqiColorKey: bundle.aqi.colorKey,
      tmax: Math.round(today.tmax),
      tmin: Math.round(today.tmin),
      sceneFile,
      isDarkText: atm.isDarkText,
      rainNotice,
      updatedAt: bundle.updatedAt || Date.now(),
      hourly: hourlySlots,
    });
  }, [activeCityIdx, bundle]);

  // 接管安卓原生侧滑返回 / 返回键（优先关弹窗与子页，首页二次侧滑退出）
  useEffect(() => {
    return registerNativeBackHandler(
      () => {
        const openDialogs = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
        if (openDialogs.length > 0) {
          openDialogs[openDialogs.length - 1].close();
          return true;
        }
        if (
          shareOpen ||
          updateOpen ||
          hourlyOpen ||
          scenicOpen ||
          citiesOpen ||
          settingsOpen ||
          tab !== 'home'
        ) {
          goBack();
          return true;
        }
        return false;
      },
      () => setGeoNotice('再滑一次退出和光天气')
    );
  }, [
    citiesOpen,
    goBack,
    hourlyOpen,
    scenicOpen,
    setGeoNotice,
    settingsOpen,
    shareOpen,
    tab,
    updateOpen,
  ]);

  const { dragOffset, handlers: swipeHandlers } = useSwipeBack({
    enabled:
      tab !== 'home' && !hourlyOpen && !scenicOpen && !citiesOpen && !settingsOpen && !ritualReq,
    onBack: goBack,
    edgeWidth: 44,
  });

  const handleGoDay15 = useCallback(
    (date?: string) => {
      if (date) setSelectedDay15Date(date);
      navigateTo('day15');
    },
    [navigateTo]
  );
  const handleOpenCities = useCallback(() => {
    setCitiesOpen(true);
    refreshSavedCitiesIfStale();
  }, [refreshSavedCitiesIfStale]);
  const handleOpenSettings = useCallback(() => setSettingsOpen(true), []);
  const handleOpenShare = useCallback(() => setShareOpen(true), []);
  const handleOpenHourlyDetail = useCallback(() => setHourlyOpen(true), []);
  const handleEnsureActiveDay40 = useCallback(() => {
    void ensureExtended40Days(activeCity);
  }, [activeCity, ensureExtended40Days]);
  const handleLocateManual = useCallback(() => locateCurrentPosition(false), [locateCurrentPosition]);
  const handleRefreshManual = useCallback(() => refreshWeather(true), [refreshWeather]);
  const handleGoDay40 = useCallback(() => navigateTo('day40'), [navigateTo]);
  const handleGoScenic = useCallback(() => setScenicOpen(true), []);

  const handleJumpToday = useCallback(() => {
    const p = parseDateKey(todayKey);
    setCalYear(p.year);
    setCalMonth(p.month);
    setCalSelectedDate(todayKey);
    subScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [todayKey]);

  const handleChangeCalendarMode = useCallback((nextMode: CalendarMode) => {
    setCalendarMode(nextMode);
    subScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const registerCalendarBack = useCallback((fn: (() => boolean) | null) => {
    calendarSubBackRef.current = fn;
  }, []);

  const handleTriggerBlessing = useCallback(
    (theme: DailyCalendarTheme, targetDateKey: string) => {
      if (ritualReq) return;
      ritualSeqRef.current += 1;
      if (isBlessed(targetDateKey)) {
        setReplayingToday(true);
      }
      setRitualReq({
        id: ritualSeqRef.current,
        theme,
        targetDateKey,
      });
    },
    [isBlessed, ritualReq]
  );

  const handleRitualSwitchToMonth = useCallback(() => {
    const p = parseDateKey(todayKey);
    setCalYear(p.year);
    setCalMonth(p.month);
    setCalSelectedDate(todayKey);
    setCalendarMode('month');
    subScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [todayKey]);

  const handleRitualImpact = useCallback(
    (req: BlessingRitualRequest) => {
      setReplayingToday(false);
      markBlessed({
        date: req.targetDateKey,
        lunarDay: req.theme.lunarDay,
        talismanId: req.theme.talismanId,
        color: req.theme.color,
      });
      setGeoNotice('祈福礼成 · 今日日历已落朱砂福印');
    },
    [markBlessed, setGeoNotice]
  );

  const handleRitualComplete = useCallback(() => {
    setReplayingToday(false);
    setRitualReq(null);
  }, []);

  const effectiveDay15Date =
    selectedDay15Date && bundle.daily16.some((d) => d.date === selectedDay15Date)
      ? selectedDay15Date
      : bundle.daily16[0]?.date || '';

  const tabs: { id: TabId; label: string; icon: typeof Sun }[] = [
    { id: 'home', label: '今日', icon: Sun },
    { id: 'day15', label: '15天', icon: Calendar },
    { id: 'day40', label: '40天', icon: CalendarRange },
    { id: 'calendar', label: '日历', icon: CalendarDays },
  ];

  const appInner = (
    <div
      {...swipeHandlers}
      className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
    >
      {/* 主内容区：抽屉关闭时传数值 0 让 Motion 彻底清除 transform:none，杜绝常驻 transform 触发 Android WebView 回滚丢字 */}
      <motion.div
        data-app-shell-host="true"
        animate={{ x: citiesOpen ? '84%' : 0 }}
        transition={{ type: 'spring', stiffness: 360, damping: 36 }}
        style={{ willChange: citiesOpen ? 'transform' : 'auto' }}
        className="relative flex h-full w-full flex-col bg-[var(--bg-canvas)]"
      >
        {Math.abs(dragOffset) > 12 && (
          <div
            className={`pointer-events-none fixed top-1/2 z-50 -translate-y-1/2 rounded-full bg-[var(--accent-celadon)]/90 px-3.5 py-1.5 text-[12.5px] font-medium text-white shadow-md ${
              dragOffset > 0 ? 'left-3' : 'right-3'
            }`}
          >
            松手返回
          </div>
        )}

        <AnimatePresence>
          {geoNotice && (
            <motion.div
              initial={{ opacity: 0, y: -12, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.95 }}
              className="pointer-events-none absolute top-14 left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-full bg-[var(--toast-bg)] px-4 py-1.5 text-[12.5px] font-medium text-[var(--toast-ink)] shadow-md backdrop-blur-sm"
            >
              {geoNotice}
            </motion.div>
          )}
        </AnimatePresence>

        {/* 主视口：首页走 120Hz 原生横滑 CityPager；二级页走独立纵滚视口 */}
        {tab === 'home' ? (
          <div className="min-h-0 flex-1 overflow-hidden">
            <CityPager
              cities={cities}
              activeCityId={activeCity.id}
              bundlesById={bundlesById}
              citySnapshots={citySnapshots}
              loadingById={loadingById}
              locating={locating}
              drawerOpen={citiesOpen}
              showSunGlowBanner={settings.showSunGlowBanner}
              resolvedTheme={resolvedTheme}
              onActiveScrolledChange={setHomeScrolled}
              onSelectCityId={selectCity}
              onOpenCities={handleOpenCities}
              onOpenSettings={handleOpenSettings}
              onOpenShare={handleOpenShare}
              onLocate={handleLocateManual}
              onRefresh={handleRefreshManual}
              onOpenHourlyDetail={handleOpenHourlyDetail}
              onGoDay15={handleGoDay15}
              onGoDay40={handleGoDay40}
              onGoScenic={handleGoScenic}
            />
          </div>
        ) : (
          <div
            ref={subScrollRef}
            style={{
              transform: dragOffset ? `translateX(${dragOffset * 0.35}px)` : undefined,
              transition: dragOffset ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="no-scrollbar flex-1 overflow-y-auto overscroll-y-contain"
          >
            {tab === 'day15' && (
              <Day15View
                bundle={bundle}
                selectedDate={effectiveDay15Date}
                onSelectDate={setSelectedDay15Date}
                canGoBack={canGoBack}
                loading={loading}
                onBack={goBack}
                onOpenCities={() => setCitiesOpen(true)}
                onOpenSettings={() => setSettingsOpen(true)}
                onRefresh={() => refreshWeather(true)}
                onGoScenic={handleGoScenic}
              />
            )}

            {tab === 'day40' && (
              <Day40View
                bundle={bundle}
                canGoBack={canGoBack}
                loading={loading}
                resolvedTheme={resolvedTheme}
                onBack={goBack}
                onOpenCities={() => setCitiesOpen(true)}
                onOpenSettings={() => setSettingsOpen(true)}
                onRefresh={() => refreshWeather(true)}
              />
            )}

            {tab === 'calendar' && (
              <CalendarView
                bundle={bundle}
                mode={calendarMode}
                viewYear={calYear}
                viewMonth={calMonth}
                selectedDateKey={calSelectedDate}
                todayKey={todayKey}
                streakDays={streakDays}
                animRunning={Boolean(ritualReq)}
                replayingToday={replayingToday}
                resolvedTheme={resolvedTheme}
                isBlessed={isBlessed}
                onChangeMode={handleChangeCalendarMode}
                onChangeMonth={(y, m) => {
                  setCalYear(y);
                  setCalMonth(m);
                }}
                onSelectDate={setCalSelectedDate}
                onScrollTop={() => subScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
                onJumpToday={handleJumpToday}
                onTriggerBlessing={handleTriggerBlessing}
                registerBackHandler={registerCalendarBack}
              />
            )}
          </div>
        )}

        {/* 底部极简毛玻璃 Tab 导航栏 */}
        <nav
          aria-label="主视图切换"
          className="absolute right-0 bottom-0 left-0 z-30 border-t border-[var(--border-hairline)] bg-[var(--bg-nav-glass)] px-2 pt-1.5 pb-safe-tab backdrop-blur-md"
        >
          <div className="grid grid-cols-4 items-center">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => navigateTo(t.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-2xl py-1 transition-colors active:scale-95 ${
                    active ? 'text-[var(--accent-celadon)]' : 'text-[var(--ink-muted)] hover:text-[var(--ink-secondary)]'
                  }`}
                >
                  <span
                    className={`relative flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                      active ? 'bg-[var(--bar-tab-active-bg)]' : ''
                    }`}
                  >
                    <Icon className="relative z-10 h-[21px] w-[21px]" strokeWidth={active ? 2.1 : 1.75} aria-hidden="true" />
                  </span>
                  <span className={`text-[14px] ${active ? 'font-semibold' : 'font-medium'}`}>{t.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </motion.div>

      {/* 复刻墨迹天气：点击 + 左侧滑入、主屏向右滑出露出边缘的城市抽屉 */}
      <CityDrawer
        open={citiesOpen}
        cities={cities}
        activeCityId={activeCity.id}
        bundlesById={bundlesById}
        citySnapshots={citySnapshots}
        locating={locating}
        onSelect={selectCity}
        onAdd={addCity}
        onRemove={removeCity}
        onMove={moveCity}
        onPinTop={pinCityTop}
        onLocate={() => locateCurrentPosition(false)}
        onClose={() => setCitiesOpen(false)}
      />

      {/* 原生 <dialog> 详情、观景志、分享明信片与设置弹窗 */}
      <HourlyDetailModal open={hourlyOpen} bundle={bundle} onClose={() => setHourlyOpen(false)} />
      <ScenicModal
        open={scenicOpen}
        bundle={bundle}
        loading={loading}
        onRefresh={() => refreshWeather(true)}
        onQuickAddCity={addCity}
        onClose={() => setScenicOpen(false)}
      />
      <ShareCardModal
        open={shareOpen}
        bundle={bundle}
        cityIndex={activeCityIdx}
        initialVariant={tab === 'calendar' ? 'calendar' : 'weather'}
        selectedDateKey={calSelectedDate}
        todayKey={todayKey}
        isSelectedBlessed={isBlessed(calSelectedDate)}
        onEnsureDay40={handleEnsureActiveDay40}
        onNotify={setGeoNotice}
        onClose={() => setShareOpen(false)}
      />
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        themeMode={themeMode}
        resolvedTheme={resolvedTheme}
        pwaEnv={pwaEnv}
        pwaInstalled={pwaInstalled}
        canNativeInstall={canNativeInstall}
        androidGuide={androidGuide}
        checkingUpdate={checkingUpdate}
        onCheckUpdate={handleManualCheckUpdate}
        onTriggerNativeInstall={triggerNativeInstall}
        onSelectThemeMode={setThemeMode}
        onSave={updateSettings}
        onClose={() => setSettingsOpen(false)}
      />

      {/* 安卓新版本检测与一键下载更新弹窗 */}
      <UpdateModal
        open={updateOpen}
        info={updateInfo}
        onDownload={() => {
          if (updateInfo?.apkUrl) {
            setUpdateOpen(false);
            setGeoNotice('正在拉起浏览器下载新版本安装包...');
            void openNativeDownloadUrl(updateInfo.apkUrl);
          }
        }}
        onOpenPage={() => {
          if (updateInfo?.pageUrl) {
            setUpdateOpen(false);
            void openNativeDownloadUrl(updateInfo.pageUrl);
          }
        }}
        onSkip={() => {
          if (updateInfo?.latestCode) {
            markUpdateCodeSkipped(updateInfo.latestCode);
          }
          setUpdateOpen(false);
        }}
      />

      {/* 60fps 符化光球落印祈福动效层（挂载于 appInner 独立合成层，零触碰首页水墨天幕） */}
      <BlessingRitualOverlay
        request={ritualReq}
        onSwitchToMonth={handleRitualSwitchToMonth}
        onImpact={handleRitualImpact}
        onComplete={handleRitualComplete}
      />

      {/* 安卓浏览器专属：原生一键安装 + 微信/国产浏览器智能分流轻提示 */}
      <AndroidInstallPrompt
        env={pwaEnv}
        installed={pwaInstalled}
        canNativeInstall={canNativeInstall}
        onTriggerNativeInstall={triggerNativeInstall}
      />
    </div>
  );

  if (settings.showDesktopFrame && !isNativeApp()) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="desktop-shell-framed mobile-full-shell flex min-h-full w-full items-center justify-center sm:min-h-dvh sm:p-4">
          <div className="iphone-bezel h-full w-full sm:h-auto">
            <div className="iphone-screen h-full w-full">{appInner}</div>
          </div>
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="mobile-full-shell mx-auto flex h-full w-full max-w-[440px] flex-col border-x border-[var(--border-hairline)] bg-[var(--bg-canvas)] shadow-xl sm:h-dvh">
        {appInner}
      </div>
    </MotionConfig>
  );
}
