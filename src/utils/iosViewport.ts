import { isNativeAndroid } from '../services/nativeBridge';

export const APP_VERSION = '1.2.10';
export const SW_SHELL_CACHE = 'hgtc-shell-v42';

function isStandaloneWebApp(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

function readSafeInsets(): { top: number; bottom: number } {
  if (typeof document === 'undefined') return { top: 0, bottom: 0 };
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;top:env(safe-area-inset-top,0px);bottom:env(safe-area-inset-bottom,0px);left:0;width:0;visibility:hidden;pointer-events:none;';
  document.body.appendChild(probe);
  const cs = window.getComputedStyle(probe);
  const res = { top: Math.round(parseFloat(cs.top) || 0), bottom: Math.round(parseFloat(cs.bottom) || 0) };
  probe.remove();
  return res;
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
  const shellStr = r ? `${Math.round(r.width)}×${Math.round(r.height)}` : win;
  return `v${APP_VERSION} · ${SW_SHELL_CACHE} · ${mode} · win ${win} · shell ${shellStr} · safe T${s.top}/B${s.bottom}`;
}

/** 手动强制拉取最新版本：更新 Service Worker、清空缓存后重载 */
export async function forceRefreshWebApp(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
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
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // ignore
  }
  const url = new URL(window.location.href);
  url.searchParams.set('_r', String(Date.now()).slice(-6));
  window.location.replace(url.toString());
}
