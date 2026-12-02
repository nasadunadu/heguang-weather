import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/theme.css';
import App from './App';
import { isNativeAndroid, isNativeApp } from './services/nativeBridge';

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
    <App />
  </StrictMode>
);

if (!isNativeApp() && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloaded = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      try {
        const lastReload = Number(sessionStorage.getItem('hgtc_sw_reloaded_at') || 0);
        if (Date.now() - lastReload < 10000) return;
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
        let lastCheck = Date.now();
        // 冷启动立即检查一次新版本，杜绝 iOS 桌面 Web App 挂起缓存滞留
        reg.update().catch(() => {});

        const checkSwOnWake = () => {
          if (Date.now() - lastCheck > 15 * 1000) {
            lastCheck = Date.now();
            reg.update().catch(() => {});
          }
        };

        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            checkSwOnWake();
          }
        });
        window.addEventListener('pageshow', checkSwOnWake);
      })
      .catch(() => {});
  });
}
