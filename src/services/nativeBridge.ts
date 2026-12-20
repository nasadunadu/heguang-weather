import { App as CapApp } from '@capacitor/app';
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { AqiColorKey, WxKey } from '../types/weather';

interface ChinaLocationResult {
  lat: number;
  lon: number;
  accuracy: number;
  provider?: string;
}

interface ChinaLocationPlugin {
  getCurrentPosition(options?: { timeoutMs?: number }): Promise<ChinaLocationResult>;
}

interface AppUpdatePlugin {
  openDownloadUrl(options: { url: string }): Promise<void>;
}

interface ShareBridgePlugin {
  shareImage(options: { dataUrl: string; fileName: string; text?: string }): Promise<void>;
  saveImageToGallery(options: {
    dataUrl: string;
    fileName: string;
  }): Promise<{ saved: boolean; fallbackShared?: boolean }>;
}

interface WidgetSyncPlugin {
  syncWeatherSnapshot(options: { payload: string }): Promise<void>;
}

interface HeguangSystemBarsPlugin {
  setBars(options: { lightStatusBar: boolean; lightNavigationBar: boolean }): Promise<void>;
}

export interface NativeWidgetHourlyItem {
  label: string;
  temp: number;
  code: number;
  wxKey?: WxKey;
  isDay: boolean;
}

export interface NativeWidgetPayload {
  cityId: string;
  cityName: string;
  fullName: string;
  lat: number;
  lon: number;
  temp: number;
  code: number;
  wxKey?: WxKey;
  weatherText: string;
  isDay: boolean;
  aqi: number;
  aqiLevel: string;
  aqiColorKey: AqiColorKey;
  tmax: number;
  tmin: number;
  sceneFile: string;
  isDarkText: boolean;
  rainNotice: string;
  updatedAt: number;
  hourly: NativeWidgetHourlyItem[];
}

export interface AppUpdateInfo {
  hasUpdate: boolean;
  currentVersion: string;
  currentCode: number;
  latestVersion: string;
  latestCode: number;
  apkUrl: string;
  pageUrl: string;
  sizeLabel: string;
  notes: string[];
}

const ChinaLocation = registerPlugin<ChinaLocationPlugin>('ChinaLocation');
const AppUpdate = registerPlugin<AppUpdatePlugin>('AppUpdate');
const ShareBridge = registerPlugin<ShareBridgePlugin>('ShareBridge');
const WidgetSync = registerPlugin<WidgetSyncPlugin>('WidgetSync');
const HeguangSystemBars = registerPlugin<HeguangSystemBarsPlugin>('HeguangSystemBars');

const DEFAULT_NATIVE_API_ORIGIN = 'https://weather.mykkai.com';
const UPDATE_MANIFEST_URL = (
  import.meta.env.VITE_ANDROID_UPDATE_URL || 'https://k.mykkai.com/heguang/version.json'
).trim();
const SKIPPED_UPDATE_CODE_KEY = 'hgtc_skipped_update_code_v1';

export const NATIVE_API_ORIGIN = (
  import.meta.env.VITE_NATIVE_API_ORIGIN || DEFAULT_NATIVE_API_ORIGIN
).replace(/\/+$/, '');

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

function getSafeBrowserUa(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (ua.length >= 20 && !/(java\/|okhttp|dalvik)/i.test(ua)) {
    return ua;
  }
  return 'Mozilla/5.0 (Linux; Android 15; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135 Mobile Safari/537.36 HeguangWeather/1.0';
}

/**
 * 统一请求和光天气后端代理接口（/api/qweather、/api/regeo、/api/geo-search）：
 * - Web / PWA：直接同源 fetch，保持零改动；
 * - Android 原生 APK：通过 CapacitorHttp 直连生产域（无跨源 CORS 阻断，并附标准客户端标识头）。
 */
export async function fetchAppApiJson<T>(
  pathAndQuery: string,
  timeoutMs = 4500
): Promise<T | null> {
  const normalizedPath = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`;

  if (!isNativeApp()) {
    const res = await fetch(normalizedPath, {
      headers: { 'X-Requested-With': 'HeguangWeather' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) {
      return null;
    }
    return (await res.json()) as T;
  }

  const res = await CapacitorHttp.get({
    url: `${NATIVE_API_ORIGIN}${normalizedPath}`,
    headers: {
      'X-Requested-With': 'HeguangWeather',
      Referer: `${NATIVE_API_ORIGIN}/`,
      Accept: 'application/json',
      'User-Agent': getSafeBrowserUa(),
    },
    connectTimeout: timeoutMs,
    readTimeout: timeoutMs,
  });

  if (res.status < 200 || res.status >= 300) {
    return null;
  }
  if (typeof res.data === 'string') {
    try {
      return JSON.parse(res.data) as T;
    } catch {
      return null;
    }
  }
  return (res.data as T) ?? null;
}

/**
 * 无 GMS 依赖的国产安卓原生定位（直接调度 ColorOS/HyperOS 系统网络定位 + 北斗/GPS 卫星）。
 */
export async function requestNativeAndroidPosition(
  timeoutMs = 8500
): Promise<{ lat: number; lon: number; accuracy: number }> {
  const res = await ChinaLocation.getCurrentPosition({ timeoutMs });
  if (
    !res ||
    !Number.isFinite(res.lat) ||
    !Number.isFinite(res.lon)
  ) {
    throw new Error('原生定位返回无效坐标');
  }
  return {
    lat: res.lat,
    lon: res.lon,
    accuracy: Number.isFinite(res.accuracy) && res.accuracy > 0 ? res.accuracy : 120,
  };
}

let systemBarOverlayReady = false;
let lastSystemBarKey: string | null = null;

export interface SystemBarsAppearance {
  lightStatusBar: boolean;
  lightNavigationBar: boolean;
}

/**
 * 同步安卓沉浸式顶/底系统栏图标明暗：
 * - lightStatusBar = false 表示深色顶栏需浅色（白）状态栏图标；true 表示浅色顶栏需深色（黑）图标
 * - lightNavigationBar = false 表示玄砚深色底栏需反白三大金刚导航键；true 表示宣纸浅色底栏需深色导航键
 * - 去重缓存：仅在状态真实变化时调用原生桥，避免多城横滑触发 WindowInsets 重排闪烁
 */
export async function syncNativeSystemBars(
  input: boolean | SystemBarsAppearance
): Promise<void> {
  if (!isNativeApp()) return;
  const opts: SystemBarsAppearance =
    typeof input === 'boolean'
      ? { lightStatusBar: !input, lightNavigationBar: true }
      : input;
  const cacheKey = `${opts.lightStatusBar ? 1 : 0}:${opts.lightNavigationBar ? 1 : 0}`;
  if (systemBarOverlayReady && lastSystemBarKey === cacheKey) return;
  try {
    if (!systemBarOverlayReady) {
      await StatusBar.setOverlaysWebView({ overlay: true });
      systemBarOverlayReady = true;
    }
    if (lastSystemBarKey !== cacheKey) {
      await StatusBar.setStyle({
        style: opts.lightStatusBar ? Style.Light : Style.Dark,
      });
      await HeguangSystemBars.setBars({
        lightStatusBar: opts.lightStatusBar,
        lightNavigationBar: opts.lightNavigationBar,
      }).catch(() => {});
      lastSystemBarKey = cacheKey;
    }
  } catch {
    // ignore on unsupported WebView/runtime
  }
}

/**
 * 接管安卓系统侧滑返回 / 物理返回键：
 * 优先关闭弹窗/抽屉 -> 返回首页 -> 首页 2 秒内二次侧滑退出应用。
 */
export function registerNativeBackHandler(
  onBack: () => boolean,
  onExitHint: () => void
): () => void {
  if (!isNativeApp()) return () => {};

  let lastExitAttempt = 0;
  let removed = false;
  let handleRef: { remove: () => Promise<void> } | null = null;

  void CapApp.addListener('backButton', () => {
    const consumed = onBack();
    if (consumed) return;

    const now = Date.now();
    if (now - lastExitAttempt < 2000) {
      void CapApp.exitApp();
    } else {
      lastExitAttempt = now;
      onExitHint();
    }
  }).then((handle) => {
    if (removed) {
      void handle.remove();
    } else {
      handleRef = handle;
    }
  });

  return () => {
    removed = true;
    if (handleRef) {
      void handleRef.remove();
      handleRef = null;
    }
  };
}

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da !== db) return da > db ? 1 : -1;
  }
  return 0;
}

export async function getNativeAppVersion(): Promise<{ version: string; code: number }> {
  if (!isNativeApp()) return { version: '1.4.10', code: 25 };
  try {
    const info = await CapApp.getInfo();
    return {
      version: info.version || '1.4.10',
      code: parseInt(info.build || '0', 10) || 0,
    };
  } catch {
    return { version: '1.4.10', code: 25 };
  }
}

export function getSkippedUpdateCode(): number {
  try {
    return parseInt(localStorage.getItem(SKIPPED_UPDATE_CODE_KEY) || '0', 10) || 0;
  } catch {
    return 0;
  }
}

export function markUpdateCodeSkipped(code: number): void {
  try {
    localStorage.setItem(SKIPPED_UPDATE_CODE_KEY, String(code));
  } catch {
    // ignore
  }
}

/**
 * 检查 Android 线上最新版本清单（阿里云国内节点毫秒响应）：
 * - 同时比对 versionCode 与 semver，任一更高即判定为有新版本
 */
export async function checkForAppUpdate(): Promise<AppUpdateInfo | null> {
  if (!isNativeAndroid() || !UPDATE_MANIFEST_URL) return null;
  try {
    const current = await getNativeAppVersion();
    const sep = UPDATE_MANIFEST_URL.includes('?') ? '&' : '?';
    const res = await CapacitorHttp.get({
      url: `${UPDATE_MANIFEST_URL}${sep}t=${Date.now()}`,
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache',
      },
      connectTimeout: 4500,
      readTimeout: 4500,
    });
    if (res.status < 200 || res.status >= 300) return null;
    const data = (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as {
      version?: string;
      versionCode?: number;
      apkUrl?: string;
      pageUrl?: string;
      sizeLabel?: string;
      notes?: string[];
    };
    if (!data?.version || !data?.apkUrl) return null;

    const latestCode = Number(data.versionCode || 0);
    const hasUpdate =
      (latestCode > 0 && current.code > 0 && latestCode > current.code) ||
      compareSemver(data.version, current.version) > 0;

    return {
      hasUpdate,
      currentVersion: current.version,
      currentCode: current.code,
      latestVersion: data.version,
      latestCode,
      apkUrl: data.apkUrl,
      pageUrl: data.pageUrl || 'https://k.mykkai.com/heguang/',
      sizeLabel: data.sizeLabel || '',
      notes: Array.isArray(data.notes) && data.notes.length ? data.notes : ['体验优化与问题修复'],
    };
  } catch {
    return null;
  }
}

/** 拉起系统浏览器直接下载更新包 */
export async function openNativeDownloadUrl(url: string): Promise<void> {
  if (!url) return;
  if (isNativeAndroid()) {
    try {
      await AppUpdate.openDownloadUrl({ url });
      return;
    } catch {
      // fallback below
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** 安卓原生：通过 FileProvider 调起系统分享面板发送高清天气明信片 */
export async function shareNativeImage(
  dataUrl: string,
  fileName: string,
  text?: string
): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    await ShareBridge.shareImage({ dataUrl, fileName, text });
    return true;
  } catch {
    return false;
  }
}

/** 安卓原生：通过 MediaStore（Android 10+ 零存储权限）将明信片写入系统相册 */
export async function saveNativeShareImage(
  dataUrl: string,
  fileName: string
): Promise<{ saved: boolean; fallbackShared?: boolean }> {
  if (!isNativeAndroid()) return { saved: false };
  try {
    return await ShareBridge.saveImageToGallery({ dataUrl, fileName });
  } catch {
    return { saved: false };
  }
}

/** 安卓原生：将最新城市气象快照同步至桌面 4×2 / 2×2 水墨小组件（零额外网络消耗） */
export async function syncNativeWidgetSnapshot(payload: NativeWidgetPayload): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await WidgetSync.syncWeatherSnapshot({ payload: JSON.stringify(payload) });
  } catch {
    // ignore on older bridge or non-widget environment
  }
}
