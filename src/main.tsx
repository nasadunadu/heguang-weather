import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/theme.css';
import App from './App';
import { AppErrorBoundary } from './components/common/AppErrorBoundary';
import { initAnalytics } from './services/analytics';
import { isNativeAndroid, isNativeApp } from './services/nativeBridge';
import {
  checkAndAutoRefreshWebApp,
  cleanRefreshQueryParams,
  isReloadingForUpdate,
} from './utils/iosViewport';

cleanRefreshQueryParams();

// 首帧渲染前同步写入平台标记与缓存的物理安全区高度，彻底消除冷启动顶栏/底栏二次跳动
if (typeof document !== 'undefined' && isNativeAndroid()) {
  const rootEl = document.documentElement;
  rootEl.setAttribute('data-platform', 'android-native');
  rootEl.setAttribute('data-standalone', 'true');
  try {
    const raw = localStorage.getItem('hgtc_android_insets_v1');
    if (raw) {
      const parsed = JSON.parse(raw) as { top?: number; bottom?: number };
      if (typeof parsed.top === 'number' && parsed.top >= 20 && parsed.top <= 80) {
        rootEl.style.setProperty('--android-safe-top', `${parsed.top}px`);
      }
      if (typeof parsed.bottom === 'number' && parsed.bottom >= 0 && parsed.bottom <= 80) {
        rootEl.style.setProperty('--android-safe-bottom', `${parsed.bottom}px`);
      }
    }
  } catch {
    // ignore
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);

initAnalytics();

if (!isNativeApp() && import.meta.env.PROD) {
  let lastVersionCheck = Date.now();
  // 首帧载入立刻异步比对云端 version.json：若有新版本，自动清旧壳并帮用户强制刷新一次
  void checkAndAutoRefreshWebApp();

  const triggerWakeCheck = (force = false, swReg?: ServiceWorkerRegistration) => {
    const now = Date.now();
    if (!force && now - lastVersionCheck < 15 * 1000) return;
    lastVersionCheck = now;
    void checkAndAutoRefreshWebApp();
    swReg?.update().catch(() => {});
  };

  let activeReg: ServiceWorkerRegistration | undefined;

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      triggerWakeCheck(false, activeReg);
    }
  });
  window.addEventListener('pageshow', (e) => {
    triggerWakeCheck(Boolean(e.persisted), activeReg);
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let reloaded = false;

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloaded || isReloadingForUpdate()) return;
        try {
          const lastReload = Number(sessionStorage.getItem('hgtc_sw_reloaded_at') || 0);
          if (Date.now() - lastReload < 15000) return;
          sessionStorage.setItem('hgtc_sw_reloaded_at', String(Date.now()));
        } catch {
          // ignore
        }
        reloaded = true;
        window.location.reload();
      });

      navigator.serviceWorker
        .register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          activeReg = reg;
          if (reg.waiting) {
            reg.waiting.postMessage('SKIP_WAITING');
          }
          // 冷启动立即检查一次 SW 新版本，配合 version.json 主动校验形成双保险
          reg.update().catch(() => {});
        })
        .catch(() => {});
    });
  }
}
