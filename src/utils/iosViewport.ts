import { isNativeAndroid, isNativeApp } from '../services/nativeBridge';

export const APP_VERSION = '1.4.10';
export const SW_SHELL_CACHE = 'hgtc-shell-v58';
export const APP_BUILD_ID =
  typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : `${APP_VERSION}-${SW_SHELL_CACHE}-dev`;

const AUTO_REFRESH_GUARD_KEY = 'hgtc_auto_refresh_guard_v1';
const SW_RELOADED_AT_KEY = 'hgtc_sw_reloaded_at';
const AUTO_REFRESH_COOLDOWN_MS = 120 * 1000;

interface RemoteVersionManifest {
  version?: string;
  swCache?: string;
  buildId?: string;
}

let initialRefreshToken: string | null = (() => {
  if (typeof window === 'undefined') return null;
  try {
    return new URL(window.location.href).searchParams.get('_v');
  } catch {
    return null;
  }
})();

let reloadingForUpdate = false;

/** 供 main.tsx 的 controllerchange 监听器判断：当前是否正由版本更新流程接管重载，杜绝双重刷新竞态 */
export function isReloadingForUpdate(): boolean {
  return reloadingForUpdate;
}

function isIosPhoneDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPod/i.test(ua);
}

function isStandaloneWebApp(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

function readSafeInsets(): { top: number; bottom: number } {
  if (typeof document === 'undefined' || !document.body) return { top: 0, bottom: 0 };
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;top:env(safe-area-inset-top,0px);bottom:env(safe-area-inset-bottom,0px);left:0;width:0;visibility:hidden;pointer-events:none;';
  document.body.appendChild(probe);
  const cs = window.getComputedStyle(probe);
  const res = {
    top: Math.round(parseFloat(cs.top) || 0),
    bottom: Math.round(parseFloat(cs.bottom) || 0),
  };
  probe.remove();
  return res;
}

/**
 * 修复 iPhone 15 Pro 等机型在 iOS PWA Standalone + viewport-fit=cover 下
 * WebKit 将 fixed/innerHeight 截短约一个状态栏高度（~59pt），导致底栏下方露出色块断层的系统级 Bug。
 * 严格判定条件：仅在 iOS Standalone 竖屏且 safeTop >= 20（证明 WebView 已从屏幕物理 y=0 灵动岛顶端起画）
 * 且实测高度比 window.screen.height 短 16~110px 时生效，绝不误伤 Safari 浏览器或安卓端。
 */
export function initIosStandaloneViewportFix(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  if (isNativeAndroid()) return () => {};

  const root = document.documentElement;
  const iosPhone = isIosPhoneDevice();

  const clearFix = () => {
    root.removeAttribute('data-ios-gap');
    root.style.removeProperty('--ios-standalone-height');
    root.style.removeProperty('--ios-safe-bottom-fallback');
  };

  const sync = () => {
    const standalone = isStandaloneWebApp();
    const activeTag = document.activeElement?.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;

    if (!iosPhone || !standalone || window.innerWidth >= 520 || window.innerWidth >= window.innerHeight) {
      clearFix();
      return;
    }

    // 若软键盘已弹出（visualViewport 明显收缩），跳过本次测算
    if (window.visualViewport && window.visualViewport.height < window.innerHeight - 100) {
      return;
    }

    const physicalHeight = Math.round(Math.max(window.screen.height, window.screen.width));
    const innerH = Math.round(window.innerHeight);
    const clientH = Math.round(document.documentElement.clientHeight || innerH);
    const rawGap = physicalHeight - Math.min(innerH, clientH);
    const insets = readSafeInsets();

    if (insets.top >= 20 && rawGap >= 16 && rawGap <= 110) {
      root.setAttribute('data-ios-gap', 'true');
      root.style.setProperty('--ios-standalone-height', `${physicalHeight}px`);
      // WebKit 截短视口时 env(safe-area-inset-bottom) 常误报 0px；满屏后补齐 Home Indicator 安全留白
      root.style.setProperty('--ios-safe-bottom-fallback', insets.bottom < 18 ? '24px' : '0px');
    } else {
      clearFix();
    }
  };

  sync();
  const raf = window.requestAnimationFrame(sync);
  const timer = window.setTimeout(sync, 280);

  const onVis = () => {
    if (document.visibilityState === 'visible') sync();
  };

  window.addEventListener('resize', sync);
  window.addEventListener('orientationchange', sync);
  window.addEventListener('pageshow', sync);
  document.addEventListener('visibilitychange', onVis);

  return () => {
    window.cancelAnimationFrame(raf);
    window.clearTimeout(timer);
    window.removeEventListener('resize', sync);
    window.removeEventListener('orientationchange', sync);
    window.removeEventListener('pageshow', sync);
    document.removeEventListener('visibilitychange', onVis);
  };
}

/** 载入新版后静默清理 URL 中的强制刷新参数，保持地址栏与分享链接整洁 */
export function cleanRefreshQueryParams(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    let dirty = false;
    if (url.searchParams.has('_r')) {
      url.searchParams.delete('_r');
      dirty = true;
    }
    if (url.searchParams.has('_v')) {
      if (!initialRefreshToken) {
        initialRefreshToken = url.searchParams.get('_v');
      }
      url.searchParams.delete('_v');
      dirty = true;
    }
    if (dirty) {
      const next = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', next);
    }
  } catch {
    // ignore
  }
}

function readAutoRefreshGuard(targetId: string, now = Date.now()): { targetId: string; at: number } | null {
  const getters = [
    () => sessionStorage.getItem(AUTO_REFRESH_GUARD_KEY),
    () => localStorage.getItem(AUTO_REFRESH_GUARD_KEY),
  ];
  let matched: { targetId: string; at: number } | null = null;
  for (const getter of getters) {
    try {
      const raw = getter();
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { targetId?: unknown; at?: unknown };
      if (
        parsed.targetId === targetId &&
        typeof parsed.at === 'number' &&
        now - parsed.at < AUTO_REFRESH_COOLDOWN_MS
      ) {
        if (!matched || parsed.at > matched.at) {
          matched = { targetId: parsed.targetId, at: parsed.at };
        }
      }
    } catch {
      // ignore
    }
  }
  return matched;
}

function writeAutoRefreshGuard(targetId: string): boolean {
  const payload = JSON.stringify({ targetId, at: Date.now() });
  let persisted = false;
  try {
    sessionStorage.setItem(AUTO_REFRESH_GUARD_KEY, payload);
    persisted = true;
  } catch {
    // ignore
  }
  try {
    localStorage.setItem(AUTO_REFRESH_GUARD_KEY, payload);
    persisted = true;
  } catch {
    // ignore
  }
  return persisted;
}

let autoRefreshInFlight = false;

/**
 * 主动拉取云端 version.json（穿透 SW 与磁盘缓存），发现线上已发布新版本时：
 * 自动唤醒等待中的 SW、清理旧壳缓存并帮用户无感强制刷新一次（带 2 分钟同版本防循环守卫）。
 */
export async function checkAndAutoRefreshWebApp(): Promise<boolean> {
  if (typeof window === 'undefined' || isNativeApp() || !import.meta.env.PROD) return false;
  if (autoRefreshInFlight) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  autoRefreshInFlight = true;
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? window.setTimeout(() => controller.abort(), 3500) : null;

    let res: Response;
    try {
      res = await fetch(`./version.json?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
        signal: controller?.signal,
      });
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    }

    if (!res.ok) return false;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json') && !ct.includes('text/plain')) return false;

    const remote = (await res.json()) as RemoteVersionManifest;
    const remoteBuildId = typeof remote.buildId === 'string' ? remote.buildId.trim() : '';
    const remoteVersion = typeof remote.version === 'string' ? remote.version.trim() : '';
    const remoteSwCache = typeof remote.swCache === 'string' ? remote.swCache.trim() : '';

    if (!remoteBuildId && !remoteVersion) return false;

    const isOutdated =
      (Boolean(remoteBuildId) && remoteBuildId !== APP_BUILD_ID) ||
      (Boolean(remoteVersion) && remoteVersion !== APP_VERSION) ||
      (Boolean(remoteSwCache) && remoteSwCache !== SW_SHELL_CACHE);

    if (!isOutdated) return false;

    const targetId = remoteBuildId || `${remoteVersion}-${remoteSwCache}`;
    const targetToken = targetId.slice(-10);

    if (initialRefreshToken && initialRefreshToken === targetToken) {
      // 当前页即由针对该目标版本的自动刷新跳转而来（即使无存储权限），绝不重复刷新形成循环
      return false;
    }

    const guard = readAutoRefreshGuard(targetId);
    if (guard) {
      // 已针对该目标版本自动刷新过一次，绝不重复刷新形成循环
      return false;
    }

    const persisted = writeAutoRefreshGuard(targetId);
    if (!persisted && initialRefreshToken !== null) {
      // 存储不可用且已处于刷新后的页面，保守中止防止版本抖动循环
      return false;
    }
    initialRefreshToken = targetToken;
    await activateLatestShellAndReload(targetId);
    return true;
  } catch {
    return false;
  } finally {
    autoRefreshInFlight = false;
  }
}

async function activateLatestShellAndReload(cacheBustToken: string): Promise<void> {
  reloadingForUpdate = true;
  try {
    sessionStorage.setItem(SW_RELOADED_AT_KEY, String(Date.now()));
  } catch {
    // ignore
  }

  try {
    // 1. 先清空旧壳缓存，避免 SW 激活或后续重载继续命中旧壳
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    // 2. 再触发 SW 检查并唤醒 waiting 中的新版本
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map(async (reg) => {
          try {
            await reg.update();
            reg.waiting?.postMessage('SKIP_WAITING');
          } catch {
            // ignore
          }
        })
      );
    }
  } catch {
    // ignore
  }
  const url = new URL(window.location.href);
  url.searchParams.delete('_r');
  url.searchParams.set('_v', cacheBustToken.slice(-10));
  window.location.replace(url.toString());
}

/** 设置页只读诊断行：仅读取、不改动任何布局 */
export function getRuntimeViewportDiagnostics(): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return `v${APP_VERSION} · ${SW_SHELL_CACHE}`;
  }
  const shell = document.querySelector('.mobile-full-shell');
  const r = shell ? shell.getBoundingClientRect() : null;
  const s = readSafeInsets();
  const mode = isNativeAndroid() ? 'android-native' : isStandaloneWebApp() ? 'standalone' : 'browser';
  const win = `${Math.round(window.innerWidth)}×${Math.round(window.innerHeight)}`;
  const scr = `${Math.round(window.screen.width)}×${Math.round(window.screen.height)}`;
  const shellStr = r ? `${Math.round(r.width)}×${Math.round(r.height)}` : win;
  const gapFlag = document.documentElement.getAttribute('data-ios-gap') === 'true' ? ' · iosGapFix' : '';
  return `v${APP_VERSION} · ${SW_SHELL_CACHE} · ${mode} · scr ${scr} · win ${win} · shell ${shellStr} · safe T${s.top}/B${s.bottom}${gapFlag}`;
}

/** 手动强制拉取最新版本：更新 Service Worker、清空缓存后重载 */
export async function forceRefreshWebApp(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(AUTO_REFRESH_GUARD_KEY);
    localStorage.removeItem(AUTO_REFRESH_GUARD_KEY);
  } catch {
    // ignore
  }
  await activateLatestShellAndReload(String(Date.now()).slice(-6));
}
