import { Calendar, CalendarRange, Sparkles, Sun } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Day15View } from './components/day15/Day15View';
import { Day40View } from './components/day40/Day40View';
import { CityPager } from './components/home/CityPager';
import { AndroidInstallPrompt } from './components/modals/AndroidInstallPrompt';
import { CityDrawer } from './components/modals/CityDrawer';
import { HourlyDetailModal } from './components/modals/HourlyDetailModal';
import { SettingsModal } from './components/modals/SettingsModal';
import { UpdateModal } from './components/modals/UpdateModal';
import { ScenicView } from './components/scenic/ScenicView';
import { resolveAtmosphere } from './constants/atmosphere';
import { useAppState } from './hooks/useAppState';
import { usePwaInstall } from './hooks/usePwaInstall';
import { useSwipeBack } from './hooks/useSwipeBack';
import {
  checkForAppUpdate,
  getSkippedUpdateCode,
  isNativeAndroid,
  isNativeApp,
  markUpdateCodeSkipped,
  openNativeDownloadUrl,
  registerNativeBackHandler,
  syncNativeSystemBars,
  type AppUpdateInfo,
} from './services/nativeBridge';

type TabId = 'home' | 'day15' | 'day40' | 'scenic';

export default function App() {
  const {
    settings,
    updateSettings,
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
    locateCurrentPosition,
  } = useAppState();

  const [tab, setTab] = useState<TabId>('home');
  const [navStack, setNavStack] = useState<TabId[]>(['home']);
  const [selectedDay15Date, setSelectedDay15Date] = useState<string>('');
  const [hourlyOpen, setHourlyOpen] = useState(false);
  const [citiesOpen, setCitiesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const {
    env: pwaEnv,
    installed: pwaInstalled,
    canNativeInstall,
    triggerNativeInstall,
    androidGuide,
  } = usePwaInstall();

  const subScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const nativeAndroid = isNativeAndroid();
    if (nativeAndroid) {
      document.documentElement.setAttribute('data-platform', 'android-native');
    } else {
      document.documentElement.removeAttribute('data-platform');
    }
    const isStandalone =
      nativeAndroid ||
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    document.documentElement.setAttribute('data-standalone', isStandalone ? 'true' : 'false');

    const ua = navigator.userAgent || '';
    const isIos =
      /iPad|iPhone|iPod/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    const syncStandaloneGap = () => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (!isIos || !isStandalone || window.innerWidth > window.innerHeight) {
        document.documentElement.style.setProperty('--ios-standalone-gap', '0px');
        document.documentElement.style.removeProperty('--ios-standalone-height');
        return;
      }
      // iOS 26/27 Standalone 旧桌面图标下 innerHeight 常比 screen.height 少一个 safe-area-inset-top（如 62pt）
      // 仅在 .mobile-full-shell 单点锁定精确物理屏高，绝不在 html/body 与壳层重复累加导致底栏被挤出视口
      const physicalHeight = Math.round(window.screen.height);
      const rawGap = Math.round(physicalHeight - window.innerHeight);
      const gap = rawGap > 0 && rawGap <= 96 ? rawGap : 0;
      document.documentElement.style.setProperty('--ios-standalone-gap', `${gap}px`);
      if (gap > 0) {
        document.documentElement.style.setProperty('--ios-standalone-height', `${physicalHeight}px`);
      } else {
        document.documentElement.style.removeProperty('--ios-standalone-height');
      }
    };

    syncStandaloneGap();
    window.addEventListener('resize', syncStandaloneGap);
    window.addEventListener('orientationchange', syncStandaloneGap);
    return () => {
      window.removeEventListener('resize', syncStandaloneGap);
      window.removeEventListener('orientationchange', syncStandaloneGap);
    };
  }, [settings.theme]);

  // 动态同步 theme-color、html/body 背景色与 color-scheme：
  // 配合 .mobile-full-shell 真正 top:0/bottom:0 满屏后，既让 iOS 26 状态栏在夜空下恢复纯白字且无白雾，也不会在底栏下方露边
  const activeCityIdx = Math.max(
    0,
    cities.findIndex((c) => c.id === activeCity.id)
  );
  const activeAtm = resolveAtmosphere(
    bundle.current.code,
    bundle.current.isDay,
    bundle.current.windSpeed,
    activeCityIdx
  );
  const topThemeColor = tab === 'home' ? activeAtm.solidBackdrop : '#F5F2EB';
  const isDarkTop = tab === 'home' && !activeAtm.isDarkText;

  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta && meta.content !== topThemeColor) {
      meta.content = topThemeColor;
    }
    document.documentElement.style.backgroundColor = topThemeColor;
    document.body.style.backgroundColor = topThemeColor;
    document.documentElement.style.colorScheme = isDarkTop ? 'dark' : 'light';
    void syncNativeSystemBars(isDarkTop);
  }, [topThemeColor, isDarkTop]);

  const navigateTo = useCallback((next: TabId) => {
    setTab((curr) => {
      if (curr === next) return curr;
      setNavStack((stack) => [...stack.slice(-6), next]);
      return next;
    });
    subScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const goBack = useCallback(() => {
    if (updateOpen) {
      setUpdateOpen(false);
      return;
    }
    if (hourlyOpen) {
      setHourlyOpen(false);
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
  }, [citiesOpen, hourlyOpen, settingsOpen, updateOpen]);

  const canGoBack = tab !== 'home' || navStack.length > 1;

  // 安卓原生端启动后静默检查一次新版本（延迟 2.2s，绝不影响冷启速度）
  useEffect(() => {
    if (!isNativeAndroid()) return;
    const timer = window.setTimeout(() => {
      void checkForAppUpdate().then((res) => {
        if (res && res.hasUpdate && res.latestCode !== getSkippedUpdateCode()) {
          setUpdateInfo(res);
          setUpdateOpen(true);
        }
      });
    }, 2200);
    return () => window.clearTimeout(timer);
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

  // 接管安卓原生侧滑返回 / 返回键（优先关弹窗与子页，首页二次侧滑退出）
  useEffect(() => {
    return registerNativeBackHandler(
      () => {
        if (updateOpen || hourlyOpen || citiesOpen || settingsOpen || tab !== 'home') {
          goBack();
          return true;
        }
        return false;
      },
      () => setGeoNotice('再滑一次退出和光天气')
    );
  }, [citiesOpen, goBack, hourlyOpen, setGeoNotice, settingsOpen, tab, updateOpen]);

  const { dragOffset, handlers: swipeHandlers } = useSwipeBack({
    enabled: tab !== 'home' && !hourlyOpen && !citiesOpen && !settingsOpen,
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

  const effectiveDay15Date = selectedDay15Date || bundle.daily16[0]?.date || '';

  const tabs: { id: TabId; label: string; icon: typeof Sun }[] = [
    { id: 'home', label: '今日', icon: Sun },
    { id: 'day15', label: '15天', icon: Calendar },
    { id: 'day40', label: '40天', icon: CalendarRange },
    { id: 'scenic', label: '观景', icon: Sparkles },
  ];

  const appInner = (
    <div
      {...swipeHandlers}
      className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
    >
      {/* 主内容区：抽屉关闭时传数值 0 让 Motion 彻底清除 transform:none，杜绝常驻 transform 触发 Android WebView 回滚丢字 */}
      <motion.div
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
              className="pointer-events-none absolute top-14 left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#1c2e3a]/92 px-4 py-1.5 text-[12.5px] text-white shadow-md backdrop-blur-sm"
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
              showSunGlowBanner={settings.showSunGlowBanner}
              onSelectCityId={selectCity}
              onOpenCities={() => setCitiesOpen(true)}
              onOpenSettings={() => setSettingsOpen(true)}
              onLocate={() => locateCurrentPosition(false)}
              onRefresh={() => refreshWeather(true)}
              onOpenHourlyDetail={() => setHourlyOpen(true)}
              onGoDay15={handleGoDay15}
              onGoDay40={() => navigateTo('day40')}
              onGoScenic={() => navigateTo('scenic')}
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
                onGoScenic={() => navigateTo('scenic')}
              />
            )}

            {tab === 'day40' && (
              <Day40View
                bundle={bundle}
                canGoBack={canGoBack}
                loading={loading}
                onBack={goBack}
                onOpenCities={() => setCitiesOpen(true)}
                onOpenSettings={() => setSettingsOpen(true)}
                onRefresh={() => refreshWeather(true)}
              />
            )}

            {tab === 'scenic' && (
              <ScenicView
                bundle={bundle}
                canGoBack={canGoBack}
                loading={loading}
                onBack={goBack}
                onOpenCities={() => setCitiesOpen(true)}
                onOpenSettings={() => setSettingsOpen(true)}
                onRefresh={() => refreshWeather(true)}
                onQuickAddCity={addCity}
              />
            )}
          </div>
        )}

        {/* 底部极简宣纸瓷白 Tab 导航栏 */}
        <nav
          aria-label="主视图切换"
          className="absolute right-0 bottom-0 left-0 z-30 border-t border-[var(--border-hairline)] bg-[rgba(252,250,245,0.95)] px-2 pt-1.5 pb-safe-tab backdrop-blur-md"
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
                      active ? 'bg-[var(--accent-celadon-soft)]' : ''
                    }`}
                  >
                    <Icon className="relative z-10 h-[19px] w-[19px]" strokeWidth={active ? 2.1 : 1.75} aria-hidden="true" />
                  </span>
                  <span className={`text-[12px] ${active ? 'font-semibold' : 'font-medium'}`}>{t.label}</span>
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
        locating={locating}
        onSelect={selectCity}
        onAdd={addCity}
        onRemove={removeCity}
        onMove={moveCity}
        onPinTop={pinCityTop}
        onLocate={() => locateCurrentPosition(false)}
        onClose={() => setCitiesOpen(false)}
      />

      {/* 原生 <dialog> 详情与设置弹窗 */}
      <HourlyDetailModal open={hourlyOpen} bundle={bundle} onClose={() => setHourlyOpen(false)} />
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        pwaEnv={pwaEnv}
        pwaInstalled={pwaInstalled}
        canNativeInstall={canNativeInstall}
        androidGuide={androidGuide}
        checkingUpdate={checkingUpdate}
        onCheckUpdate={handleManualCheckUpdate}
        onTriggerNativeInstall={triggerNativeInstall}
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
        <div className="ios-blur-fix" style={{ backgroundColor: topThemeColor }} aria-hidden="true" />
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
      <div className="ios-blur-fix" style={{ backgroundColor: topThemeColor }} aria-hidden="true" />
      <div className="mobile-full-shell mx-auto flex h-full w-full max-w-[440px] flex-col border-x border-[var(--border-hairline)] bg-[var(--bg-canvas)] shadow-xl sm:h-dvh">
        {appInner}
      </div>
    </MotionConfig>
  );
}
