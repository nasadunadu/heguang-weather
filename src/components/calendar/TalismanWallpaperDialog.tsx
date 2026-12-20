import { Check, Download, Share2, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { TALISMAN_PALETTES, type DailyCalendarTheme } from '../../data/dailyCalendarCatalog';
import {
  buildTalismanFileName,
  renderTalismanPngDataUrl,
  saveTalismanToDevice,
  shareTalismanFromDevice,
  type TalismanExportMode,
} from '../../services/talismanWallpaper';

interface TalismanWallpaperDialogProps {
  theme: DailyCalendarTheme | null;
  subtitle?: string;
  onClose: () => void;
}

const GLOW_BY_COLOR: Record<DailyCalendarTheme['color'], string> = {
  yellow: 'radial-gradient(circle at 50% 42%, rgba(242,183,29,0.28), rgba(14,18,24,0.96) 68%)',
  purple: 'radial-gradient(circle at 50% 42%, rgba(122,56,166,0.34), rgba(14,18,24,0.96) 68%)',
  green: 'radial-gradient(circle at 50% 42%, rgba(36,126,95,0.32), rgba(14,18,24,0.96) 68%)',
  red: 'radial-gradient(circle at 50% 42%, rgba(188,46,36,0.32), rgba(14,18,24,0.96) 68%)',
};

export function TalismanWallpaperDialog({
  theme,
  subtitle,
  onClose,
}: TalismanWallpaperDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [exportMode, setExportMode] = useState<TalismanExportMode>('wallpaper');
  const [renderedUrl, setRenderedUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const cacheRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (theme) {
      setFeedback(null);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [theme]);

  // 实时生成高清壁纸 / 原符预览，避免用户下载后货不对板
  useEffect(() => {
    if (!theme) {
      setRenderedUrl(null);
      return;
    }

    if (exportMode === 'original') {
      setRenderedUrl(theme.talismanSrc);
      setRendering(false);
      return;
    }

    const cacheKey = `${theme.talismanId}:${exportMode}:${subtitle || ''}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setRenderedUrl(cached);
      setRendering(false);
      return;
    }

    let active = true;
    setRendering(true);
    void renderTalismanPngDataUrl(theme, exportMode, subtitle)
      .then((url) => {
        if (!active) return;
        cacheRef.current.set(cacheKey, url);
        setRenderedUrl(url);
      })
      .catch(() => {
        if (active) setRenderedUrl(theme.talismanSrc);
      })
      .finally(() => {
        if (active) setRendering(false);
      });

    return () => {
      active = false;
    };
  }, [exportMode, subtitle, theme]);

  const ensurePngDataUrl = async (currentTheme: DailyCalendarTheme): Promise<string> => {
    const cacheKey = `${currentTheme.talismanId}:${exportMode}:${subtitle || ''}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached) return cached;
    const url = await renderTalismanPngDataUrl(currentTheme, exportMode, subtitle);
    cacheRef.current.set(cacheKey, url);
    return url;
  };

  const handleDownload = async () => {
    if (!theme || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const dataUrl = await ensurePngDataUrl(theme);
      const fileName = buildTalismanFileName(theme, exportMode);
      const res = await saveTalismanToDevice(dataUrl, fileName);
      setFeedback({ ok: res.ok, text: res.message });
    } catch {
      setFeedback({ ok: false, text: '壁纸生成失败，请重试' });
    } finally {
      setSaving(false);
    }
  };

  const handleShare = async () => {
    if (!theme || sharing) return;
    setSharing(true);
    try {
      const dataUrl = await ensurePngDataUrl(theme);
      const fileName = buildTalismanFileName(theme, exportMode);
      const res = await shareTalismanFromDevice(dataUrl, fileName, theme);
      if (res.message) {
        setFeedback({ ok: res.ok, text: res.message });
      }
    } finally {
      setSharing(false);
    }
  };

  const palette = theme ? TALISMAN_PALETTES[theme.color] : null;

  return (
    <dialog
      ref={dialogRef}
      aria-label="灵符大图鉴赏与壁纸下载"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={onClose}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-transparent p-0 backdrop:bg-[#0b1015]/94"
    >
      {theme && palette && (
        <div
          style={{ background: GLOW_BY_COLOR[theme.color] }}
          onClick={(e) => e.stopPropagation()}
          className="flex h-full w-full flex-col justify-between text-[#f6f1e6]"
        >
          {/* 顶栏：严格走 pt-safe 彻底避开手机状态栏时间与居中挖孔 */}
          <div className="pt-safe px-4 pb-2">
            <div className="flex h-12 items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  style={{ backgroundColor: palette.badgeBg }}
                  className="shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold text-white shadow-xs"
                >
                  {palette.label}
                </span>
                <span className="font-serif-editorial truncate text-[17px] font-bold tracking-wide text-[#fff4d8]">
                  {theme.words[0]} · {theme.motif}
                </span>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="关闭壁纸预览"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/20 bg-black/45 text-white transition active:scale-90"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* 规格切换胶囊：全面屏手机壁纸 vs 2:3 高清原符 */}
            <div className="mt-1 flex justify-center">
              <div className="inline-flex rounded-full border border-white/15 bg-black/40 p-1 backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => {
                    setExportMode('wallpaper');
                    setFeedback(null);
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition ${
                    exportMode === 'wallpaper'
                      ? 'bg-[#e7c46a] text-[#231906] shadow-xs'
                      : 'text-white/75'
                  }`}
                >
                  全面屏壁纸 (9:19.5)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportMode('original');
                    setFeedback(null);
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition ${
                    exportMode === 'original'
                      ? 'bg-[#e7c46a] text-[#231906] shadow-xs'
                      : 'text-white/75'
                  }`}
                >
                  高清原符 (2:3)
                </button>
              </div>
            </div>
          </div>

          {/* 中央大画幅精美预览区 */}
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-5 py-2">
            <div className="relative flex max-h-full items-center justify-center">
              <img
                src={renderedUrl || theme.talismanSrc}
                alt={`${theme.words[0]} · ${theme.motif}`}
                className={`w-auto rounded-[22px] border border-[#f5d580]/40 object-contain shadow-[0_26px_70px_rgba(0,0,0,0.72)] transition-opacity duration-200 ${
                  exportMode === 'wallpaper' ? 'max-h-[64dvh]' : 'max-h-[62dvh]'
                } ${rendering ? 'opacity-70' : 'opacity-100'}`}
              />
              {rendering && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3.5 py-1.5 text-[12.5px] font-medium text-[#ffe8ad] backdrop-blur-sm">
                    <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                    正在精装高清壁纸…
                  </span>
                </div>
              )}
            </div>
            <p className="mt-2.5 text-center text-[12.5px] text-white/72">
              {exportMode === 'wallpaper'
                ? '1080×2340 高清壁纸 · 顶部已为手机锁屏时间预留呼吸空间'
                : '原图满分辨率无损 PNG · 适合自定义裁剪或珍藏转发'}
            </p>
          </div>

          {/* 底部保存 / 分享操作区 */}
          <div className="pb-safe-tab px-5 pt-2">
            {feedback && (
              <div
                className={`mb-2.5 rounded-xl px-3.5 py-2 text-center text-[12.5px] font-medium ${
                  feedback.ok
                    ? 'border border-[#e7c46a]/40 bg-[#2a2414]/85 text-[#ffe8ad]'
                    : 'border border-red-400/40 bg-red-950/75 text-red-100'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <div className="mx-auto flex max-w-[400px] items-center gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleDownload()}
                className="flex flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#e8c15e] via-[#f4d786] to-[#deb046] px-5 py-3.5 text-[15px] font-bold text-[#2b1d05] shadow-[0_10px_28px_-8px_rgba(232,193,94,0.65)] transition active:scale-[0.97] disabled:opacity-60"
              >
                {feedback?.ok ? (
                  <Check className="h-4.5 w-4.5" aria-hidden="true" />
                ) : (
                  <Download className="h-4.5 w-4.5" aria-hidden="true" />
                )}
                <span>
                  {saving
                    ? '正在保存高清壁纸…'
                    : exportMode === 'wallpaper'
                      ? '下载保存到相册（当壁纸）'
                      : '保存高清原符到相册'}
                </span>
              </button>

              <button
                type="button"
                disabled={sharing}
                onClick={() => void handleShare()}
                aria-label="分享灵符给亲友"
                className="flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-full border border-white/20 bg-[#f6f1e6]/12 text-white backdrop-blur-sm transition active:scale-90 disabled:opacity-50"
              >
                <Share2 className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
