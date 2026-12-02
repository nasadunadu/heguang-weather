import { useCallback, useEffect, useMemo, useState } from 'react';
import { isNativeApp } from '../services/nativeBridge';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

export type PwaOs = 'android' | 'ios' | 'desktop';
export type InAppKind = 'wechat' | 'qq' | 'dingtalk' | null;
export type AndroidBrand = 'huawei' | 'honor' | 'xiaomi' | 'oppo' | 'vivo' | 'samsung' | 'other';

export interface PwaEnvInfo {
  os: PwaOs;
  isStandalone: boolean;
  isNativeApp?: boolean;
  inApp: InAppKind;
  androidBrand: AndroidBrand;
  brandLabel: string;
  browserLabel: string;
}

export interface AndroidInstallGuide {
  title: string;
  subtitle: string;
  steps: string[];
  tip?: string;
}

function detectRawEnv(): PwaEnvInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      os: 'desktop',
      isStandalone: false,
      isNativeApp: false,
      inApp: null,
      androidBrand: 'other',
      brandLabel: '安卓手机',
      browserLabel: '浏览器',
    };
  }

  const ua = navigator.userAgent || '';
  const nativeApp = isNativeApp();
  const isStandalone =
    nativeApp ||
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua) && !isIos;
  const os: PwaOs = isAndroid ? 'android' : isIos ? 'ios' : 'desktop';

  let inApp: InAppKind = null;
  if (/MicroMessenger/i.test(ua)) inApp = 'wechat';
  else if (/DingTalk/i.test(ua)) inApp = 'dingtalk';
  else if (/\bQQ\/\d/i.test(ua)) inApp = 'qq';

  let androidBrand: AndroidBrand = 'other';
  let brandLabel = '安卓手机';
  if (/HuaweiBrowser|HUAWEI|HarmonyOS|HMSCore/i.test(ua)) {
    androidBrand = 'huawei';
    brandLabel = '华为 / 鸿蒙';
  } else if (/HONOR/i.test(ua)) {
    androidBrand = 'honor';
    brandLabel = '荣耀';
  } else if (/MiuiBrowser|XiaoMi|Redmi|\bMI\s|\bM2\d{3}|\b22\d{2}|HyperOS/i.test(ua)) {
    androidBrand = 'xiaomi';
    brandLabel = '小米 / 红米';
  } else if (/HeyTapBrowser|OPPO|OnePlus|Realme|ColorOS/i.test(ua)) {
    androidBrand = 'oppo';
    brandLabel = 'OPPO / 一加';
  } else if (/VivoBrowser|\bvivo\b|iQOO|OriginOS/i.test(ua)) {
    androidBrand = 'vivo';
    brandLabel = 'vivo / iQOO';
  } else if (/SamsungBrowser|\bSM-[A-Z0-9]/i.test(ua)) {
    androidBrand = 'samsung';
    brandLabel = '三星';
  }

  let browserLabel = nativeApp ? '安卓原生客户端' : '当前浏览器';
  if (nativeApp) browserLabel = '安卓原生客户端';
  else if (inApp === 'wechat') browserLabel = '微信内置浏览器';
  else if (inApp === 'qq') browserLabel = 'QQ 内置浏览器';
  else if (inApp === 'dingtalk') browserLabel = '钉钉内置浏览器';
  else if (/EdgA|EdgiOS|Edg\//i.test(ua)) browserLabel = 'Edge 浏览器';
  else if (/HuaweiBrowser/i.test(ua)) browserLabel = '华为浏览器';
  else if (/MiuiBrowser/i.test(ua)) browserLabel = '小米浏览器';
  else if (/HeyTapBrowser/i.test(ua)) browserLabel = 'OPPO 浏览器';
  else if (/VivoBrowser/i.test(ua)) browserLabel = 'vivo 浏览器';
  else if (/SamsungBrowser/i.test(ua)) browserLabel = '三星浏览器';
  else if (/Quark/i.test(ua)) browserLabel = '夸克浏览器';
  else if (/UCBrowser/i.test(ua)) browserLabel = 'UC 浏览器';
  else if (/CriOS|Chrome\//i.test(ua)) browserLabel = 'Chrome 浏览器';
  else if (/Safari\//i.test(ua) && isIos) browserLabel = 'Safari 浏览器';

  return { os, isStandalone, isNativeApp: nativeApp, inApp, androidBrand, brandLabel, browserLabel };
}

export function getAndroidInstallGuide(env: PwaEnvInfo): AndroidInstallGuide {
  if (env.inApp) {
    const appName = env.inApp === 'wechat' ? '微信' : env.inApp === 'qq' ? 'QQ' : '钉钉';
    return {
      title: `从${appName}切到系统浏览器安装`,
      subtitle: `${appName}内置网页不支持直接安装独立桌面 App`,
      steps: [
        '点击右上角「···」菜单按钮',
        '选择「在浏览器打开」（推荐 Chrome / Edge）',
        '打开后点击页面「一键安装」或浏览器菜单「安装应用」',
      ],
    };
  }

  switch (env.androidBrand) {
    case 'huawei':
    case 'honor':
      return {
        title: `${env.brandLabel}添加到桌面指南`,
        subtitle: '装完后可直接从桌面彩云图标秒开「和光天气」',
        steps: [
          '点击浏览器底部「≡」或右上角「⋮」菜单',
          '选择「添加至桌面」或「添加到主屏幕」',
        ],
        tip: '若点击后桌面没出现图标，请到「设置 → 应用 → 权限管理」给当前浏览器开启「创建桌面快捷方式」；用 Chrome / Edge 可获完整无地址栏独立 App。',
      };
    case 'xiaomi':
      return {
        title: '小米 / 红米添加到桌面指南',
        subtitle: '装完后可直接从桌面彩云图标秒开「和光天气」',
        steps: [
          '点击浏览器底部「≡」菜单 → 选择「添加到」',
          '点击「手机桌面」并确认',
        ],
        tip: 'MIUI / 澎湃 OS 默认常关闭快捷方式权限：若桌面未出现图标，请在「设置 → 应用设置 → 权限管理」为浏览器开启「桌面快捷方式」。',
      };
    case 'oppo':
      return {
        title: 'OPPO / 一加添加到桌面指南',
        subtitle: '装完后可直接从桌面彩云图标秒开「和光天气」',
        steps: [
          '点击浏览器底部菜单 → 选择「添加到桌面」或「添加到主屏幕」',
          '按弹窗确认添加即可',
        ],
        tip: '如未生效，请到「设置 → 应用管理 → 浏览器 → 权限」开启「创建桌面快捷方式」；推荐 Chrome / Edge 获得原生独立 App 体验。',
      };
    case 'vivo':
      return {
        title: 'vivo / iQOO 添加到桌面指南',
        subtitle: '装完后可直接从桌面彩云图标秒开「和光天气」',
        steps: [
          '点击浏览器底部「≡」菜单 → 选择「添加书签 / 添加到桌面」',
          '选择「手机桌面」确认即可',
        ],
        tip: '如未生效，请到「i管家 / 设置 → 应用与权限」为浏览器开启「桌面快捷方式」。',
      };
    default:
      return {
        title: '安卓添加到桌面指南',
        subtitle: '支持原生独立 App 模式，无地址栏且零广告',
        steps: [
          '点击浏览器右上角「⋮」菜单按钮',
          '选择「安装应用」或「添加到主屏幕」并确认',
        ],
        tip: '使用 Chrome 或 Edge 浏览器可获得最接近原生 App 的独立全屏体验。',
      };
  }
}

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  const env = useMemo(() => detectRawEnv(), []);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const triggerNativeInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setInstalled(true);
        setDeferredPrompt(null);
      }
      return choice.outcome;
    } catch {
      return 'unavailable';
    }
  }, [deferredPrompt]);

  const androidGuide = useMemo(() => getAndroidInstallGuide(env), [env]);

  return {
    env,
    installed: installed || env.isStandalone,
    canNativeInstall: Boolean(deferredPrompt),
    triggerNativeInstall,
    androidGuide,
  };
}
