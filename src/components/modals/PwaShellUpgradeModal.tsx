import { Check, Copy, Share, Sparkles, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';

const SHELL_VERSION = 'v26';
const ACK_KEY = 'hgtc_pwa_shell_ack_v26';
const SNOOZE_KEY = 'hgtc_pwa_shell_snooze_v26';
function getUpgradeUrl(): string {
  const configured = (import.meta.env.VITE_PUBLIC_APP_URL || '').trim().replace(/\/$/, '');
  if (configured) return `${configured}/?pwa=${SHELL_VERSION}`;
  if (typeof window !== 'undefined' && window.location?.origin) {
    const basePath = window.location.pathname.endsWith('/')
      ? window.location.pathname
      : `${window.location.pathname.replace(/\/[^/]*$/, '')}/`;
    return `${window.location.origin}${basePath}?pwa=${SHELL_VERSION}`;
  }
  return `./?pwa=${SHELL_VERSION}`;
}

function isStandaloneMode(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below for iOS standalone WebKit
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/**
 * 旧版桌面独立 App（Standalone PWA）专属焕新引导弹窗：
 * - 精准识别：仅当用户处于独立 App 模式且启动 URL 不带 ?pwa=v26（旧主屏幕书签壳）时轻柔弹出
 * - 新添加的桌面图标自带 manifest start_url="./?pwa=v26"，自动标记已升级并清理参数，永久不弹
 * - 普通浏览器访问者不弹（保留 ?pwa=v26 在地址栏，确保 Safari 重加主屏幕时完整带上版本标记）
 */
export function PwaShellUpgradeModal() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const pwaParam = params.get('pwa');
    const preview = params.get('preview-upgrade') === '1';
    const standalone = isStandaloneMode();

    // 已通过新版主屏幕图标（?pwa=v26）启动：永久记录并静默清理地址栏参数
    if (standalone && pwaParam === SHELL_VERSION) {
      try {
        localStorage.setItem(ACK_KEY, '1');
      } catch {
        // ignore
      }
      params.delete('pwa');
      const nextQs = params.toString();
      const cleanUrl = `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
      return;
    }

    if (preview) {
      const t = window.setTimeout(() => setOpen(true), 400);
      return () => window.clearTimeout(t);
    }

    if (!standalone) return;

    try {
      if (localStorage.getItem(ACK_KEY) === '1') return;
      const snoozeUntil = Number(localStorage.getItem(SNOOZE_KEY) || 0);
      if (snoozeUntil > Date.now()) return;
    } catch {
      // ignore
    }

    // 延迟 1.2s 轻柔浮出，先让用户看到最新天气
    const timer = window.setTimeout(() => setOpen(true), 1200);
    return () => window.clearTimeout(timer);
  }, []);

  const handleCopy = async () => {
    const ok = await copyTextWithFallback(getUpgradeUrl());
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 4000);
    }
  };

  const handleSnooze = () => {
    try {
      localStorage.setItem(SNOOZE_KEY, String(Date.now() + 3 * 24 * 60 * 60 * 1000));
    } catch {
      // ignore
    }
    setOpen(false);
  };

  const handleAck = () => {
    try {
      localStorage.setItem(ACK_KEY, '1');
    } catch {
      // ignore
    }
    setOpen(false);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#101e2b]/45 p-4 pb-8 backdrop-blur-[4px] sm:items-center sm:pb-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-upgrade-title"
        >
          <motion.div
            initial={{ opacity: 0, y: 28, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            className="relative w-full max-w-[360px] overflow-hidden rounded-[26px] border border-[#e7e0d3] bg-[#fcfaf5] p-5 text-[var(--ink-primary)] shadow-[0_22px_50px_-16px_rgba(14,28,42,0.45)]"
          >
            <button
              type="button"
              onClick={handleSnooze}
              aria-label="暂时关闭"
              className="absolute top-3.5 right-3.5 flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-black/5"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>

            {/* 顶部新图标实物预览 */}
            <div className="flex items-center gap-3.5 pr-6">
              <div className="flex shrink-0 flex-col items-center">
                <img
                  src="./icon-192.png"
                  alt="和光天气彩云新图标"
                  className="h-[60px] w-[60px] rounded-[15px] shadow-[0_8px_20px_-6px_rgba(24,52,78,0.32)] ring-1 ring-black/8"
                />
                <span className="mt-1 text-[10.5px] font-medium text-[var(--ink-secondary)]">和光天气</span>
              </div>

              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-celadon-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-celadon)]">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>桌面图标焕新</span>
                </span>
                <h3 id="pwa-upgrade-title" className="mt-1 text-[16.5px] font-bold leading-snug">
                  升级「和光天气」彩云新图标
                </h3>
                <p className="mt-1 text-[12px] leading-relaxed text-[var(--ink-secondary)]">
                  同时彻底消除旧版顶部白边与状态栏遮挡，只需 10 秒重加一次桌面。
                </p>
              </div>
            </div>

            {/* 3 步极简指引 */}
            <div className="mt-4 space-y-2 rounded-2xl border border-[var(--border-hairline)] bg-white/80 p-3.5 text-[12.5px] text-[var(--ink-primary)]">
              <div className="flex items-start gap-2">
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent-celadon)] text-[10px] font-bold text-white">
                  1
                </span>
                <span>点下方按钮复制升级网址</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent-celadon)] text-[10px] font-bold text-white">
                  2
                </span>
                <span>打开手机 <strong>Safari 浏览器</strong> 粘贴访问</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--accent-celadon)] text-[10px] font-bold text-white">
                  3
                </span>
                <span className="inline-flex flex-wrap items-center gap-0.5">
                  点底部 <strong>分享</strong>
                  <Share className="mx-0.5 inline h-3.5 w-3.5 text-[var(--accent-celadon)]" aria-hidden="true" />
                  → <strong>添加到主屏幕</strong>，顺手删掉旧「和光同尘」图标即可
                </span>
              </div>
            </div>

            {/* 一键复制主按钮 */}
            <button
              type="button"
              onClick={handleCopy}
              className={`mt-4 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-[14px] font-semibold text-white shadow-sm transition active:scale-[0.985] ${
                copied ? 'bg-[var(--accent-jade)]' : 'bg-[var(--accent-celadon)]'
              }`}
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>已复制！请打开 Safari 粘贴访问</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>一键复制网址去 Safari 更新</span>
                </>
              )}
            </button>

            {/* 底部不打扰选项 */}
            <div className="mt-3 flex items-center justify-between px-1 text-[12px] text-[var(--ink-muted)]">
              <button
                type="button"
                onClick={handleSnooze}
                className="py-1 transition hover:text-[var(--ink-secondary)]"
              >
                3 天后再提醒
              </button>
              <button
                type="button"
                onClick={handleAck}
                className="py-1 font-medium text-[var(--ink-secondary)] transition hover:text-[var(--ink-primary)]"
              >
                我已换好，不再提示
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
