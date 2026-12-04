import type { DailyCalendarTheme, TalismanColor } from '../data/dailyCalendarCatalog';
import {
  isNativeAndroid,
  saveNativeShareImage,
  shareNativeImage,
} from './nativeBridge';

export type TalismanExportMode = 'wallpaper' | 'original';

interface WallpaperTone {
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  glowRgba: string;
  borderOuter: string;
  borderInner: string;
  textPrimary: string;
  textSub: string;
  sealBg: string;
}

const WALLPAPER_TONES: Record<TalismanColor, WallpaperTone> = {
  yellow: {
    bgTop: '#4A2F07',
    bgMid: '#8F5F10',
    bgBottom: '#392305',
    glowRgba: 'rgba(248, 206, 94, 0.34)',
    borderOuter: 'rgba(246, 208, 114, 0.52)',
    borderInner: 'rgba(255, 232, 166, 0.72)',
    textPrimary: '#FFF2CC',
    textSub: 'rgba(255, 234, 178, 0.72)',
    sealBg: '#B9291A',
  },
  purple: {
    bgTop: '#1D092E',
    bgMid: '#3E165A',
    bgBottom: '#150622',
    glowRgba: 'rgba(244, 204, 106, 0.24)',
    borderOuter: 'rgba(244, 204, 106, 0.45)',
    borderInner: 'rgba(252, 224, 152, 0.68)',
    textPrimary: '#FBECC8',
    textSub: 'rgba(245, 219, 164, 0.70)',
    sealBg: '#B9291A',
  },
  green: {
    bgTop: '#0A291F',
    bgMid: '#18543F',
    bgBottom: '#071F17',
    glowRgba: 'rgba(243, 203, 104, 0.24)',
    borderOuter: 'rgba(243, 203, 104, 0.44)',
    borderInner: 'rgba(250, 224, 154, 0.68)',
    textPrimary: '#FAF0D2',
    textSub: 'rgba(240, 224, 178, 0.70)',
    sealBg: '#B9291A',
  },
  red: {
    bgTop: '#4A0A08',
    bgMid: '#8C1B15',
    bgBottom: '#360706',
    glowRgba: 'rgba(247, 208, 108, 0.28)',
    borderOuter: 'rgba(247, 208, 108, 0.48)',
    borderInner: 'rgba(255, 230, 162, 0.72)',
    textPrimary: '#FFF1CB',
    textSub: 'rgba(255, 228, 168, 0.72)',
    sealBg: '#9E1A12',
  },
};

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('灵符素材加载失败'));
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * 将灵符渲染为高清 PNG DataURL：
 * - wallpaper：1080×2340（9:19.5 全面屏手机壁纸，顶部预留锁屏时钟呼吸区 + 同色道家暗纹底 + 居中精装鎏金裱框 + 雅致底部落款）
 * - original：原图满分辨率无裁剪无水印高清 PNG（方便用户自定义裁剪或珍藏）
 */
export async function renderTalismanPngDataUrl(
  theme: DailyCalendarTheme,
  mode: TalismanExportMode,
  subtitle?: string
): Promise<string> {
  const img = await loadImage(theme.talismanSrc);
  const srcW = img.naturalWidth || 971;
  const srcH = img.naturalHeight || 1619;

  if (mode === 'original') {
    const canvas = document.createElement('canvas');
    canvas.width = srcW;
    canvas.height = srcH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('画布初始化失败');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, srcW, srcH);
    return canvas.toDataURL('image/png');
  }

  // 1080 × 2340 全面屏手机高清壁纸
  const W = 1080;
  const H = 2340;
  const tone = WALLPAPER_TONES[theme.color];
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('画布初始化失败');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1. 宣绢纵深底色渐变
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, tone.bgTop);
  bgGrad.addColorStop(0.52, tone.bgMid);
  bgGrad.addColorStop(1, tone.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // 2. 中央温润辉光晕染（托起神兽灵符）
  const glow = ctx.createRadialGradient(W * 0.5, H * 0.52, 60, W * 0.5, H * 0.52, W * 0.85);
  glow.addColorStop(0, tone.glowRgba);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // 3. 轻盈纸纹丝缕（低透明度横向与纵向细丝，增加古法织锦质感）
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 240, 200, 0.032)';
  ctx.lineWidth = 1;
  for (let y = 18; y < H; y += 14) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.restore();

  // 4. 整幅壁纸外围极细古典鎏金框（顶部留足锁屏时间呼吸感）
  ctx.save();
  ctx.strokeStyle = tone.borderOuter;
  ctx.lineWidth = 2;
  drawRoundedRectPath(ctx, 42, 64, W - 84, H - 128, 36);
  ctx.stroke();

  // 顶部极淡对称装饰星芒线（位于锁屏时间下方作为优雅分界）
  const topLineY = 396;
  const lineGrad = ctx.createLinearGradient(220, topLineY, W - 220, topLineY);
  lineGrad.addColorStop(0, 'rgba(247, 214, 130, 0)');
  lineGrad.addColorStop(0.5, 'rgba(247, 214, 130, 0.48)');
  lineGrad.addColorStop(1, 'rgba(247, 214, 130, 0)');
  ctx.strokeStyle = lineGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(220, topLineY);
  ctx.lineTo(W - 220, topLineY);
  ctx.stroke();
  ctx.restore();

  // 5. 居中按源图真实比例精装裱入灵符本体（严禁裁切或拉伸变形）
  const maxCardW = 836;
  const maxCardH = 1430;
  const scale = Math.min(maxCardW / srcW, maxCardH / srcH);
  const drawW = Math.round(srcW * scale);
  const drawH = Math.round(srcH * scale);
  const drawX = Math.round((W - drawW) / 2);
  // 中心微偏下：上方预留 ~450px 锁屏时钟区，下方预留 ~380px 落款与 Dock 图标呼吸区
  const drawY = Math.round(446 + (maxCardH - drawH) / 2);
  const radius = 34;

  // 阴影底座
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.56)';
  ctx.shadowBlur = 64;
  ctx.shadowOffsetY = 26;
  drawRoundedRectPath(ctx, drawX, drawY, drawW, drawH, radius);
  ctx.fillStyle = '#000000';
  ctx.fill();
  ctx.restore();

  // 圆角裁切绘制高清灵符
  ctx.save();
  drawRoundedRectPath(ctx, drawX, drawY, drawW, drawH, radius);
  ctx.clip();
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  ctx.restore();

  // 双层细腻鎏金镶边
  ctx.save();
  ctx.strokeStyle = tone.borderInner;
  ctx.lineWidth = 3.5;
  drawRoundedRectPath(ctx, drawX, drawY, drawW, drawH, radius);
  ctx.stroke();

  ctx.strokeStyle = tone.borderOuter;
  ctx.lineWidth = 1.5;
  drawRoundedRectPath(ctx, drawX - 12, drawY - 12, drawW + 24, drawH + 24, radius + 10);
  ctx.stroke();
  ctx.restore();

  // 6. 底部雅致题签（吉语 · 岁时 · 迷你朱砂印）
  const footerBaseY = Math.min(H - 188, drawY + drawH + 104);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = tone.textPrimary;
  ctx.font = '600 42px "Songti SC", "Noto Serif SC", "STSong", Georgia, serif';
  ctx.fillText(`${theme.words[0]} · ${theme.words[1]}`, W / 2, footerBaseY);

  ctx.fillStyle = tone.textSub;
  ctx.font = '500 26px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  const subLine = subtitle ? `${theme.motif} · ${subtitle} · 和光` : `${theme.motif} · 和光岁时`;
  ctx.fillText(subLine, W / 2, footerBaseY + 56);
  ctx.restore();

  return canvas.toDataURL('image/png');
}

export function buildTalismanFileName(
  theme: DailyCalendarTheme,
  mode: TalismanExportMode
): string {
  const suffix = mode === 'wallpaper' ? 'wallpaper' : 'original';
  return `heguang-${theme.talismanId}-${suffix}.png`;
}

export async function saveTalismanToDevice(
  dataUrl: string,
  fileName: string
): Promise<{ ok: boolean; message: string }> {
  if (isNativeAndroid()) {
    const res = await saveNativeShareImage(dataUrl, fileName);
    if (res.saved) {
      return {
        ok: true,
        message: '已存入相册（Pictures/HeguangWeather），打开相册即可设为壁纸',
      };
    }
    if (res.fallbackShared) {
      return {
        ok: true,
        message: '已打开系统分享，请选择“保存图片”存入相册',
      };
    }
    return { ok: false, message: '保存相册失败，请稍后重试' };
  }

  // Web / iOS 浏览器下载兜底
  try {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return {
      ok: true,
      message: '已开始下载，保存后可在手机相册中设为壁纸',
    };
  } catch {
    return { ok: false, message: '浏览器拦截了下载，请长按图片保存' };
  }
}

export async function shareTalismanFromDevice(
  dataUrl: string,
  fileName: string,
  theme: DailyCalendarTheme
): Promise<{ ok: boolean; message?: string }> {
  const text = `和光祈福 · ${theme.words[0]}（${theme.motif}）· ${theme.blessingLine}`;
  if (isNativeAndroid()) {
    const ok = await shareNativeImage(dataUrl, fileName, text);
    return ok ? { ok: true } : { ok: false, message: '拉起系统分享失败' };
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare) {
      const resp = await fetch(dataUrl);
      const blob = await resp.blob();
      const file = new File([blob], fileName, { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: theme.words[0], text });
        return { ok: true };
      }
    }
  } catch {
    // user cancelled or unsupported
  }

  const saved = await saveTalismanToDevice(dataUrl, fileName);
  return { ok: saved.ok, message: saved.message };
}
