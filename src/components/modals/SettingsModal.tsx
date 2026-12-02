import { CheckCircle2, Download, Palette, RefreshCw, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AndroidInstallGuide, PwaEnvInfo } from '../../hooks/usePwaInstall';
import type { UserSettings } from '../../types/weather';
import {
  APP_VERSION,
  forceRefreshWebApp,
  getRuntimeViewportDiagnostics,
} from '../../utils/iosViewport';
import { ModalSheet } from '../common/ModalSheet';

interface SettingsModalProps {
  open: boolean;
  settings: UserSettings;
  pwaEnv: PwaEnvInfo;
  pwaInstalled: boolean;
  canNativeInstall: boolean;
  androidGuide: AndroidInstallGuide;
  checkingUpdate?: boolean;
  onCheckUpdate?: () => void;
  onTriggerNativeInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  onSave: (patch: Partial<UserSettings>) => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  settings,
  pwaEnv,
  pwaInstalled,
  canNativeInstall,
  androidGuide,
  checkingUpdate,
  onCheckUpdate,
  onTriggerNativeInstall,
  onSave,
  onClose,
}: SettingsModalProps) {
  const [refreshingWeb, setRefreshingWeb] = useState(false);
  const [diagLine, setDiagLine] = useState('');

  useEffect(() => {
    if (!open) return;
    setDiagLine(getRuntimeViewportDiagnostics());
  }, [open]);

  const handleWebForceRefresh = () => {
    if (refreshingWeb) return;
    setRefreshingWeb(true);
    void forceRefreshWebApp();
  };

  return (
    <ModalSheet open={open} title="设置" subtitle="和光天气 · 皮肤风格与桌面应用" onClose={onClose}>
      <div className="space-y-4 text-[13px]">
        {/* 1. 皮肤主题架构 */}
        <section className="paper-card rounded-2xl p-4">
          <div className="mb-3 flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
            <Palette className="h-4 w-4 text-[var(--accent-celadon)]" aria-hidden="true" />
            <span>界面皮肤</span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border-2 border-[var(--accent-celadon)] bg-[#f6f3ec] p-2.5 text-center">
              <div className="mx-auto flex h-5 w-10 overflow-hidden rounded-full border border-[#d6cec0]">
                <span className="w-1/2 bg-[#2a6478]" />
                <span className="w-1/2 bg-[#c86d44]" />
              </div>
              <div className="mt-1.5 text-[12.5px] font-semibold text-[var(--ink-primary)]">宣纸宋瓷</div>
              <div className="text-[11px] text-[var(--accent-celadon)]">当前启用</div>
            </div>
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-card-soft)] p-2.5 text-center opacity-60">
              <div className="mx-auto flex h-5 w-10 overflow-hidden rounded-full border border-slate-200">
                <span className="w-1/2 bg-[#5b9ad5]" />
                <span className="w-1/2 bg-[#eef4fa]" />
              </div>
              <div className="mt-1.5 text-[12.5px] font-medium text-[var(--ink-secondary)]">晴岚琉璃</div>
              <div className="text-[11px] text-[var(--ink-muted)]">下期开放</div>
            </div>
            <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-card-soft)] p-2.5 text-center opacity-60">
              <div className="mx-auto flex h-5 w-10 overflow-hidden rounded-full border border-slate-700">
                <span className="w-1/2 bg-[#16222c]" />
                <span className="w-1/2 bg-[#6ea9b4]" />
              </div>
              <div className="mt-1.5 text-[12.5px] font-medium text-[var(--ink-secondary)]">暗夜墨韵</div>
              <div className="text-[11px] text-[var(--ink-muted)]">下期开放</div>
            </div>
          </div>

          <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-[var(--bg-card-soft)] px-3.5 py-2.5">
            <div>
              <div className="text-[13px] font-medium text-[var(--ink-primary)]">首屏朝霞 / 晚霞提醒</div>
              <div className="text-[11.5px] text-[var(--ink-muted)]">默认关闭，观景摄影需求可开启（随时可在底栏「观景」查看）</div>
            </div>
            <input
              type="checkbox"
              checked={settings.showSunGlowBanner}
              onChange={(e) => onSave({ showSunGlowBanner: e.target.checked })}
              className="h-4 w-4 shrink-0 accent-[var(--accent-celadon)]"
            />
          </label>
        </section>

        {/* 2. 手机桌面独立 App 安装（iPhone / 安卓自动分流） + 桌面真机框开关 */}
        <section className="paper-card space-y-3 rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
              <Smartphone className="h-4 w-4 text-[var(--accent-celadon)]" aria-hidden="true" />
              <span>桌面独立 App 安装</span>
            </div>
            {pwaInstalled && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-jade-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-jade)]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>已安装</span>
              </span>
            )}
          </div>

          {pwaEnv.isNativeApp ? (
            <div className="space-y-2.5">
              <p className="rounded-xl bg-[var(--bg-card-soft)] p-3 text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
                当前为 <strong>和光天气安卓原生客户端（v{APP_VERSION}）</strong>，已适配全面屏挖孔、零 GMS 原生定位、朝霞晚霞预报与沿海潮汐赶海，零广告零商业追踪。
              </p>
              {onCheckUpdate && (
                <button
                  type="button"
                  onClick={onCheckUpdate}
                  disabled={checkingUpdate}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#cde0e6] bg-[var(--bg-card-tint)] px-4 py-2.5 text-[13px] font-semibold text-[var(--accent-celadon-deep)] transition active:scale-[0.985] disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 ${checkingUpdate ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{checkingUpdate ? '正在检查新版本…' : '检查新版本'}</span>
                </button>
              )}
            </div>
          ) : pwaEnv.os === 'ios' && pwaEnv.isStandalone ? (
            <div className="space-y-2.5">
              <p className="rounded-xl bg-[var(--bg-card-soft)] p-3 text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
                当前为 <strong>iPhone 桌面独立 Web App（v{APP_VERSION}）</strong>，已启用全屏水墨画境、iOS 顶部模糊区避让与后台唤醒自动热更。
              </p>
              <button
                type="button"
                onClick={handleWebForceRefresh}
                disabled={refreshingWeb}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#cde0e6] bg-[var(--bg-card-tint)] px-4 py-2.5 text-[13px] font-semibold text-[var(--accent-celadon-deep)] transition active:scale-[0.985] disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${refreshingWeb ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{refreshingWeb ? '正在拉取最新缓存…' : '检查更新并刷新缓存'}</span>
              </button>
            </div>
          ) : pwaEnv.os === 'android' ? (
            <div className="space-y-2.5">
              {canNativeInstall && !pwaInstalled ? (
                <>
                  <p className="text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
                    当前 <strong>{pwaEnv.browserLabel}</strong> 支持一键安装为原生级独立 App（全屏无地址栏、独立进应用抽屉、自动更新图标）。
                  </p>
                  <button
                    type="button"
                    onClick={() => void onTriggerNativeInstall()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-celadon)] px-4 py-2.5 text-[13.5px] font-semibold text-white shadow-xs transition active:scale-[0.985]"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>一键安装「和光天气」到桌面</span>
                  </button>
                </>
              ) : (
                <div className="space-y-2 rounded-xl bg-[var(--bg-card-soft)] p-3 text-[12.5px]">
                  <div className="font-semibold text-[var(--ink-primary)]">{androidGuide.title}</div>
                  <ol className="list-decimal space-y-1 pl-4 text-[var(--ink-secondary)]">
                    {androidGuide.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                  {androidGuide.tip && (
                    <p className="pt-0.5 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                      💡 {androidGuide.tip}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : pwaEnv.os === 'ios' ? (
            <p className="text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
              当前为 <strong>{pwaEnv.browserLabel}</strong>：直接点击浏览器分享按钮 → 选择「添加到主屏幕」并开启「作为网页 App 打开」，Safari 与 Chrome 均可独立全屏运行。
            </p>
          ) : (
            <p className="text-[12.5px] leading-relaxed text-[var(--ink-secondary)]">
              <strong>iPhone：</strong>在 Safari 或 Chrome 打开本页 → 点击分享 →「添加到主屏幕」（开启作为网页 App 打开）即可独立全屏运行。
              <br />
              <strong>安卓：</strong>用 Chrome / Edge 打开支持一键安装为原生独立 App；微信内请先点右上角「···」选择在浏览器打开。
            </p>
          )}

          <label className="hidden cursor-pointer items-center justify-between rounded-xl bg-[var(--bg-card-soft)] px-3.5 py-2.5 sm:flex">
            <span className="text-[13px] text-[var(--ink-primary)]">桌面浏览器使用 iPhone 居中视框</span>
            <input
              type="checkbox"
              checked={settings.showDesktopFrame}
              onChange={(e) => onSave({ showDesktopFrame: e.target.checked })}
              className="h-4 w-4 accent-[var(--accent-celadon)]"
            />
          </label>
        </section>

        {/* 3. 只读端侧视口与版本实况诊断行（真机 1 秒核验版本号与安全区参数） */}
        {diagLine && (
          <div className="px-1 pt-0.5 text-center font-mono text-[10.5px] leading-relaxed break-all text-[var(--ink-muted)]/85 select-all">
            {diagLine}
          </div>
        )}
      </div>
    </ModalSheet>
  );
}
