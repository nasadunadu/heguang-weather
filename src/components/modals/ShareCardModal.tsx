import { Check, Download, Loader2, Share2, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  renderCalendarShareCard,
} from '../../services/calendarShareCardRenderer';
import {
  isNativeAndroid,
  saveNativeShareImage,
  shareNativeImage,
} from '../../services/nativeBridge';
import {
  renderShareCard,
  type RenderedShareCard,
} from '../../services/shareCardRenderer';
import type { WeatherBundle } from '../../types/weather';
import { ModalSheet } from '../common/ModalSheet';

export type ShareCardVariant = 'weather' | 'calendar';

interface ShareCardModalProps {
  open: boolean;
  bundle: WeatherBundle;
  cityIndex: number;
  initialVariant?: ShareCardVariant;
  selectedDateKey?: string;
  todayKey?: string;
  isSelectedBlessed?: boolean;
  onEnsureDay40: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

const PRIVACY_PREF_KEY = 'hgtc_share_privacy_district_v1';

function readInitialPrivacy(): boolean {
  try {
    const raw = localStorage.getItem(PRIVACY_PREF_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

async function dataUrlToPngFile(dataUrl: string, fileName: string): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], fileName, { type: 'image/png' });
}

export function ShareCardModal({
  open,
  bundle,
  cityIndex,
  initialVariant = 'weather',
  selectedDateKey,
  todayKey,
  isSelectedBlessed = false,
  onEnsureDay40,
  onNotify,
  onClose,
}: ShareCardModalProps) {
  const [overrideVariant, setOverrideVariant] = useState<ShareCardVariant | null>(null);
  const variant: ShareCardVariant = overrideVariant ?? initialVariant;
  const [privacyDistrictOnly, setPrivacyDistrictOnly] = useState<boolean>(readInitialPrivacy);
  const [card, setCard] = useState<RenderedShareCard | null>(null);
  const [rendering, setRendering] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<'save' | 'share' | null>(null);
  const [savedOk, setSavedOk] = useState<boolean>(false);
  const renderSeqRef = useRef<number>(0);

  // 关闭弹窗时复位手动切换态并清空旧卡预览，确保下次跨页截屏首帧即对齐目标样式
  useEffect(() => {
    if (!open) {
      setOverrideVariant(null);
      setCard(null);
    }
  }, [open]);

  // 仅天气卡模式且 P1 16–40 天数据尚未到达时，静默补齐 40 天趋势曲线
  useEffect(() => {
    if (!open || variant !== 'weather') return;
    if (bundle.daily40.length < 30 || !bundle.sourceHealth.some((s) => s.id === 'seasonal' && s.status === 'ok')) {
      onEnsureDay40();
    }
  }, [open, variant, bundle.daily40.length, bundle.sourceHealth, onEnsureDay40]);

  useEffect(() => {
    if (!open) return;
    const seq = ++renderSeqRef.current;
    setRendering(true);
    setSavedOk(false);

    const task =
      variant === 'calendar'
        ? renderCalendarShareCard(bundle, {
            selectedDateKey,
            todayKey,
            isBlessed: isSelectedBlessed,
            privacyDistrictOnly,
          })
        : renderShareCard(bundle, {
            cityIndex,
            privacyDistrictOnly,
          });

    void task
      .then((res) => {
        if (seq !== renderSeqRef.current) return;
        setCard(res);
      })
      .catch(() => {
        if (seq !== renderSeqRef.current) return;
        onNotify('分享卡片生成失败，请稍后重试');
      })
      .finally(() => {
        if (seq === renderSeqRef.current) {
          setRendering(false);
        }
      });
  }, [
    open,
    variant,
    bundle,
    cityIndex,
    selectedDateKey,
    todayKey,
    isSelectedBlessed,
    privacyDistrictOnly,
    onNotify,
  ]);

  const togglePrivacy = () => {
    setPrivacyDistrictOnly((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PRIVACY_PREF_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const isCalendar = variant === 'calendar';

  const handleSave = async () => {
    if (!card || busyAction) return;
    setBusyAction('save');
    try {
      if (isNativeAndroid()) {
        const res = await saveNativeShareImage(card.dataUrl, card.fileName);
        if (res.saved) {
          setSavedOk(true);
          onNotify(isCalendar ? '已保存高清日历卡片到相册' : '已保存高清天气卡片到相册');
        } else if (res.fallbackShared) {
          onNotify('请在系统面板中选择保存或发送');
        } else {
          onNotify('保存失败，请改用「分享好友」');
        }
        return;
      }

      // iOS Safari / Web App：优先尝试原生 Web Share（可直接存入照片）或触发下载
      const isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
      if (isIos && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          const file = await dataUrlToPngFile(card.dataUrl, card.fileName);
          if (navigator.canShare?.({ files: [file] })) {
            await navigator.share({
              files: [file],
              title: isCalendar ? '宋韵黄历 · 和光天气' : `${card.locationLabel} · 和光天气`,
            });
            setSavedOk(true);
            return;
          }
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') return;
        }
        onNotify(
          isCalendar
            ? '请长按上方日历卡片，选择「存储到“照片”」'
            : '请长按上方天气卡片，选择「存储到“照片”」'
        );
        return;
      }

      const a = document.createElement('a');
      a.href = card.dataUrl;
      a.download = card.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setSavedOk(true);
      onNotify(isCalendar ? '已下载高清日历分享卡片' : '已下载高清天气分享卡片');
    } finally {
      setBusyAction(null);
    }
  };

  const handleShare = async () => {
    if (!card || busyAction) return;
    setBusyAction('share');
    try {
      if (isNativeAndroid()) {
        const ok = await shareNativeImage(
          card.dataUrl,
          card.fileName,
          isCalendar
            ? `宋韵黄历 · 和光天气（${card.locationLabel}）`
            : `${card.locationLabel}天气 · 和光天气（零广告 1km 精准天气）`
        );
        if (!ok) {
          onNotify('暂无法调起系统分享，请点击「保存相册」');
        }
        return;
      }

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          const file = await dataUrlToPngFile(card.dataUrl, card.fileName);
          if (navigator.canShare?.({ files: [file] })) {
            await navigator.share({
              files: [file],
              title: isCalendar ? '宋韵黄历 · 和光天气' : `${card.locationLabel} · 和光天气`,
              text: isCalendar
                ? `${card.locationLabel} · 今日黄历与祈福灵符`
                : `${card.locationLabel}实况与未来40天趋势`,
            });
            return;
          }
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') return;
        }
      }

      await handleSave();
    } finally {
      setBusyAction(null);
    }
  };

  const showExactOption = bundle.location.name.includes('·');

  return (
    <ModalSheet
      open={open}
      title={isCalendar ? '分享日历' : '分享天气'}
      subtitle={
        isCalendar
          ? '含宋韵黄历、道教灵符、精简天气与体验二维码'
          : '含 1km 短临提醒、40 天趋势与体验二维码'
      }
      onClose={onClose}
    >
      <div className="space-y-3.5">
        {/* 卡片样式快速切换：按当前所在页自动默认，也支持一键互切 */}
        <div className="flex justify-center">
          <div
            role="tablist"
            aria-label="分享卡片样式"
            className="inline-flex rounded-full border border-[var(--border-hairline)] bg-[var(--seg-track)] p-[3px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={isCalendar}
              onClick={() => setOverrideVariant('calendar')}
              className={`rounded-full px-4 py-1 text-[13px] font-semibold transition ${
                isCalendar
                  ? 'bg-[var(--seg-thumb)] text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-muted)]'
              }`}
            >
              日历签
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!isCalendar}
              onClick={() => setOverrideVariant('weather')}
              className={`rounded-full px-4 py-1 text-[13px] font-semibold transition ${
                !isCalendar
                  ? 'bg-[var(--seg-thumb)] text-[var(--ink-primary)] shadow-xs'
                  : 'text-[var(--ink-muted)]'
              }`}
            >
              天气卡
            </button>
          </div>
        </div>

        {/* 分享卡片实时预览（长按同样可直接保存） */}
        <div className="relative mx-auto w-full max-w-[274px] overflow-hidden rounded-[20px] border border-[var(--border-hairline)] bg-[var(--bg-card-soft)] shadow-[0_14px_30px_-14px_rgba(24,41,52,0.28)]">
          {card ? (
            <img
              src={card.dataUrl}
              alt={
                isCalendar
                  ? `${card.locationLabel} 和光天气宋韵日历明信片`
                  : `${card.locationLabel} 和光天气分享明信片`
              }
              className={`block w-full select-auto transition-opacity duration-200 ${
                rendering ? 'opacity-70' : 'opacity-100'
              }`}
            />
          ) : (
            <div className="flex aspect-[2/3] w-full flex-col items-center justify-center gap-2 text-[14px] text-[var(--ink-muted)]">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--accent-celadon)]" aria-hidden="true" />
              <span>{isCalendar ? '正在绘制宋韵日历卡片…' : '正在绘制水墨天气卡片…'}</span>
            </div>
          )}

          {rendering && card && (
            <div className="pointer-events-none absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-[#182934]/75 px-2.5 py-1 text-[12px] text-white backdrop-blur-xs">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>更新中</span>
            </div>
          )}
        </div>

        {/* 唯一极简开关：隐私保护（仅显示区县，防暴露小区住址） */}
        {showExactOption && (
          <button
            type="button"
            role="switch"
            aria-checked={privacyDistrictOnly}
            onClick={togglePrivacy}
            className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)] px-3.5 py-3 text-left transition active:scale-[0.99]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <ShieldCheck className="h-4.5 w-4.5 shrink-0 text-[var(--accent-celadon)]" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-[14.5px] font-medium text-[var(--ink-primary)]">
                  隐私保护：仅显示区县
                </span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-[var(--ink-muted)]">
                  当前显示「{card?.locationLabel || '区县'}」，隐藏精确小区名
                </span>
              </span>
            </span>
            <span
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                privacyDistrictOnly ? 'bg-[var(--accent-celadon-solid)]' : 'bg-[#d0cac0] dark:bg-[var(--border-strong)]'
              }`}
              aria-hidden="true"
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-[#FAF8F2] shadow-xs transition-transform ${
                  privacyDistrictOnly ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>
        )}

        {/* 底部双主操作按钮 */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={!card || busyAction !== null}
            onClick={() => void handleSave()}
            className="flex items-center justify-center gap-1.5 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-4 py-3 text-[15px] font-semibold text-[var(--ink-primary)] transition active:scale-[0.98] disabled:opacity-50"
          >
            {busyAction === 'save' ? (
              <Loader2 className="h-4.5 w-4.5 animate-spin" aria-hidden="true" />
            ) : savedOk ? (
              <Check className="h-4.5 w-4.5 text-[var(--accent-jade)]" aria-hidden="true" />
            ) : (
              <Download className="h-4.5 w-4.5" aria-hidden="true" />
            )}
            <span>{savedOk ? '已保存' : '保存相册'}</span>
          </button>

          <button
            type="button"
            disabled={!card || busyAction !== null}
            onClick={() => void handleShare()}
            className="flex items-center justify-center gap-1.5 rounded-2xl bg-[var(--accent-celadon-solid)] px-4 py-3 text-[15px] font-semibold text-[#F2EDE3] shadow-sm transition active:scale-[0.98] disabled:opacity-50"
          >
            {busyAction === 'share' ? (
              <Loader2 className="h-4.5 w-4.5 animate-spin" aria-hidden="true" />
            ) : (
              <Share2 className="h-4.5 w-4.5" aria-hidden="true" />
            )}
            <span>分享好友</span>
          </button>
        </div>

        {!isNativeAndroid() && (
          <p className="text-center text-[12.5px] text-[var(--ink-muted)]">
            iPhone 用户也可直接长按上方图片存储到相册或发送微信好友
          </p>
        )}
      </div>
    </ModalSheet>
  );
}
