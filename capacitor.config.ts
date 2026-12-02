import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mykkai.heguangweather',
  appName: '和光天气',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#182b45',
    allowMixedContent: false,
    captureInput: false,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    CapacitorHttp: {
      // 仅在 nativeBridge.ts 中对同源 /api/* 显式调用 CapacitorHttp，
      // 保持 Open-Meteo 等 CORS:* 接口走 Chromium 原生 HTTP/2 池
      enabled: false,
    },
    StatusBar: {
      overlaysWebView: true,
      style: 'DARK',
      backgroundColor: '#00000000',
    },
  },
};

export default config;
