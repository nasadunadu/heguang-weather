import { NATIVE_API_ORIGIN, isNativeAndroid, isNativeApp } from './nativeBridge';
import { APP_VERSION } from '../utils/iosViewport';

const DID_KEY = 'hgtc_did_v1';
const DAU_DAY_KEY = 'hgtc_dau_day_v1';
const OPEN_TS_KEY = 'hgtc_open_ts_v1';
const PWA_INSTALLED_KEY = 'hgtc_pwa_installed_v1';
const OPEN_SESSION_GAP_MS = 30 * 60 * 1000;

function getBjDayKey(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(DID_KEY);
    if (existing && /^[a-z0-9]{8,16}$/i.test(existing)) return existing;
    const bytes = new Uint8Array(6);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    const created = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(DID_KEY, created);
    return created;
  } catch {
    return 'ephemeral';
  }
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return Boolean(
    nav.standalone === true ||
      window.matchMedia?.('(display-mode: standalone)').matches ||
      /[?&]pwa=/.test(window.location.search)
  );
}

function detectPlatform(): string {
  if (isNativeAndroid()) return 'android_app';
  if (isNativeApp()) return 'native_app';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIos) return isStandaloneMode() ? 'ios_pwa' : 'ios_web';
  if (/Android|HarmonyOS|OpenHarmony/i.test(ua)) {
    return isStandaloneMode() ? 'android_pwa' : 'android_web';
  }
  return 'desktop';
}

function detectChannel(platform: string): string {
  if (platform === 'android_app' || platform === 'native_app') return 'app';
  if (platform === 'ios_pwa' || platform === 'android_pwa') return 'pwa';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/MicroMessenger/i.test(ua)) return 'wechat';
  if (/Aweme|ByteDance|Douyin/i.test(ua)) return 'douyin';
  if (/QQ\/|MQQBrowser/i.test(ua)) return 'qq';
  if (/Safari/i.test(ua) && !/Chrome|CriOS|Edg|UCBrowser|Quark/i.test(ua)) return 'safari';
  return 'browser';
}

function sendEvent(eventName: string): void {
  try {
    const p = detectPlatform();
    const ch = detectChannel(p);
    const d = getDeviceId();
    const qs = `e=${encodeURIComponent(eventName)}&d=${encodeURIComponent(d)}&p=${encodeURIComponent(p)}&ch=${encodeURIComponent(ch)}&v=${encodeURIComponent(APP_VERSION)}`;
    const native = isNativeApp();
    const endpoint = native ? `${NATIVE_API_ORIGIN}/api/t?${qs}` : `/api/t?${qs}`;

    if (native) {
      void fetch(endpoint, { method: 'GET', mode: 'no-cors', keepalive: true, cache: 'no-store' }).catch(() => {});
    } else {
      void fetch(endpoint, {
        method: 'GET',
        keepalive: true,
        cache: 'no-store',
        headers: { 'X-Requested-With': 'HeguangWeather' },
      }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

function reportPresence(): void {
  const today = getBjDayKey();
  const now = Date.now();
  try {
    if (localStorage.getItem(DAU_DAY_KEY) !== today) {
      localStorage.setItem(DAU_DAY_KEY, today);
      sendEvent('app_dau');
    }

    const lastOpen = Number(localStorage.getItem(OPEN_TS_KEY) || 0);
    if (!Number.isFinite(lastOpen) || now - lastOpen >= OPEN_SESSION_GAP_MS) {
      localStorage.setItem(OPEN_TS_KEY, String(now));
      sendEvent('app_open');
    }

    if (!isNativeApp() && isStandaloneMode() && !localStorage.getItem(PWA_INSTALLED_KEY)) {
      localStorage.setItem(PWA_INSTALLED_KEY, today);
      sendEvent('pwa_install');
    }
  } catch {
    // ignore
  }
}

let initialized = false;
let crashReported = false;

/**
 * 顶层错误边界捕获异常时静默上报一次脱敏崩溃信号（仅复用 d/p/ch/v，不含任何堆栈或个人敏感信息）。
 */
export function reportCrashEvent(): void {
  if (crashReported || typeof window === 'undefined' || !import.meta.env.PROD) return;
  crashReported = true;
  try {
    sendEvent('app_crash');
  } catch {
    // ignore
  }
}

export function initAnalytics(): void {
  if (initialized || typeof window === 'undefined' || !import.meta.env.PROD) return;
  initialized = true;

  // 延后到首帧之后静默上报，零阻塞首屏渲染
  window.setTimeout(reportPresence, 800);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      reportPresence();
    }
  });

  window.addEventListener('appinstalled', () => {
    try {
      const today = getBjDayKey();
      if (!localStorage.getItem(PWA_INSTALLED_KEY)) {
        localStorage.setItem(PWA_INSTALLED_KEY, today);
        sendEvent('pwa_install');
      }
    } catch {
      // ignore
    }
  });
}
