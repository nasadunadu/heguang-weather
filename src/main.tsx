import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/theme.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloaded = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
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
      .register('./sw.js')
      .then((reg) => {
        let lastCheck = Date.now();
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && Date.now() - lastCheck > 10 * 60 * 1000) {
            lastCheck = Date.now();
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {});
  });
}
