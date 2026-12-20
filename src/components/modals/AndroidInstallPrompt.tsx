import { Check, ChevronDown, ChevronUp, Download, ExternalLink, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import {
  getAndroidInstallGuide,
  type AndroidBrand,
  type PwaEnvInfo,
} from '../../hooks/usePwaInstall';

const DISMISS_KEY = 'hgtc_android_install_snooze_v1';
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

interface AndroidInstallPromptProps {
  env: PwaEnvInfo;
  installed: boolean;
  canNativeInstall: boolean;
  onTriggerNativeInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

/**
 * 安卓浏览器专属智能安装轻引导条：
 * - Chrome / Edge / 支持 beforeinstallprompt 的安卓浏览器：一键唤起系统原生「安装和光天气」弹窗
 * - 微信 / QQ / 钉钉内置浏览器：提示右上角「···」→「在浏览器打开」
 * - 华为 / 小米 / OPPO / vivo 等国产自带浏览器：识别品牌并展开对应菜单与桌面快捷方式权限指引
 * - iOS 用户、桌面端及已安装的独立 App 完全不展示；关闭后 7 天内不再打扰
 */
export function AndroidInstallPrompt({
  env,
  installed,
  canNativeInstall,
  onTriggerNativeInstall,
}: AndroidInstallPromptProps) {
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [justInstalled, setJustInstalled] = useState(false);

  // 支持 ?preview-android=chrome|wechat|xiaomi|huawei|oppo|vivo 快速预览不同安卓场景
  const previewMode = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('preview-android');
  }, []);

  const effectiveEnv: PwaEnvInfo = useMemo(() => {
    if (!previewMode) return env;
    const brandMap: Record<string, { brand: AndroidBrand; label: string; browser: string }> = {
      huawei: { brand: 'huawei', label: '华为 / 鸿蒙', browser: '华为浏览器' },
      xiaomi: { brand: 'xiaomi', label: '小米 / 红米', browser: '小米浏览器' },
      oppo: { brand: 'oppo', label: 'OPPO / 一加', browser: 'OPPO 浏览器' },
      vivo: { brand: 'vivo', label: 'vivo / iQOO', browser: 'vivo 浏览器' },
    };
    if (previewMode === 'wechat') {
      return {
        os: 'android',
        isStandalone: false,
        inApp: 'wechat',
        androidBrand: 'other',
        brandLabel: '安卓手机',
        browserLabel: '微信内置浏览器',
      };
    }
    const mapped = brandMap[previewMode];
    if (mapped) {
      return {
        os: 'android',
        isStandalone: false,
        inApp: null,
        androidBrand: mapped.brand,
        brandLabel: mapped.label,
        browserLabel: mapped.browser,
      };
    }
    return {
      os: 'android',
      isStandalone: false,
      inApp: null,
      androidBrand: 'other',
      brandLabel: '安卓手机',
      browserLabel: 'Chrome 浏览器',
    };
  }, [env, previewMode]);

  const effectiveNative = previewMode ? previewMode === 'chrome' || previewMode === '1' : canNativeInstall;
  const guide = useMemo(() => getAndroidInstallGuide(effectiveEnv), [effectiveEnv]);

  useEffect(() => {
    if (previewMode) {
      const t = window.setTimeout(() => setVisible(true), 350);
      return () => window.clearTimeout(t);
    }

    if (effectiveEnv.os !== 'android' || installed) {
      setVisible(false);
      return;
    }

    try {
      const snoozeUntil = Number(localStorage.getItem(DISMISS_KEY) || 0);
      if (snoozeUntil > Date.now()) return;
    } catch {
      // ignore
    }

    const timer = window.setTimeout(() => setVisible(true), 1600);
    return () => window.clearTimeout(timer);
  }, [effectiveEnv.os, installed, previewMode]);

  const handleDismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now() + SNOOZE_MS));
    } catch {
      // ignore
    }
  };

  const handleInstallClick = async () => {
    if (previewMode && !canNativeInstall) {
      setExpanded((v) => !v);
      return;
    }
    const res = await onTriggerNativeInstall();
    if (res === 'accepted') {
      setJustInstalled(true);
      window.setTimeout(() => setVisible(false), 1800);
    }
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          className="pointer-events-auto absolute right-3 bottom-[78px] left-3 z-30"
        >
          <div className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-float)] shadow-[var(--shadow-float)] backdrop-blur-md">
            <div className="flex items-center gap-2.5 px-3 py-2.5">
              <img
                src="./icon-192.png"
                alt="和光天气"
                className="h-10 w-10 shrink-0 rounded-[11px] shadow-xs ring-1 ring-black/6"
              />

              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] leading-snug font-bold text-[var(--ink-primary)]">
                  {effectiveEnv.inApp
                    ? '在浏览器打开可装到桌面'
                    : effectiveNative
                      ? '安装「和光天气」到桌面'
                      : `添加「和光天气」到${effectiveEnv.brandLabel}桌面`}
                </div>
                <div className="mt-0.5 text-[11.5px] leading-snug text-[var(--ink-secondary)]">
                  {effectiveEnv.inApp
                    ? '点右上角「···」→ 在浏览器打开即可一键安装'
                    : effectiveNative
                      ? '全屏无地址栏 · 1km 实时降雨雷达'
                      : `已识别 ${effectiveEnv.browserLabel} · 查看两步添加指南`}
                </div>
              </div>

              {effectiveNative ? (
                <button
                  type="button"
                  onClick={handleInstallClick}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-[12.5px] font-semibold text-[#F2EDE3] shadow-xs transition active:scale-95 ${
                    justInstalled ? 'bg-[var(--accent-jade)] text-[var(--ink-inverse)]' : 'bg-[var(--accent-celadon-solid)]'
                  }`}
                >
                  {justInstalled ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>已安装</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>一键安装</span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-xl bg-[var(--accent-celadon-soft)] px-2.5 py-1.5 text-[12px] font-semibold text-[var(--accent-celadon)] transition active:scale-95"
                >
                  {effectiveEnv.inApp ? (
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : null}
                  <span>{expanded ? '收起' : '怎么加'}</span>
                  {expanded ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={handleDismiss}
                aria-label="关闭桌面安装提示"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-black/5"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {expanded && (
              <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-card)] px-3.5 py-3 text-[12px] text-[var(--ink-primary)]">
                <div className="space-y-1.5">
                  {guide.steps.map((step, idx) => (
                    <div key={step} className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent-celadon)] text-[10px] font-bold text-white">
                        {idx + 1}
                      </span>
                      <span className="leading-snug">{step}</span>
                    </div>
                  ))}
                </div>
                {guide.tip && (
                  <p className="mt-2 rounded-xl bg-[var(--bg-card-soft)] px-2.5 py-2 text-[11.5px] leading-relaxed text-[var(--ink-secondary)]">
                    💡 {guide.tip}
                  </p>
                )}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
