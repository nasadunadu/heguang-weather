import QRCode from 'qrcode';
import { resolveAtmosphere } from '../constants/atmosphere';
import { getWeatherInfo } from '../constants/weather';
import type { CityLocation, WeatherBundle } from '../types/weather';
import { windDirToZh, windSpeedToLevel } from '../utils/format';
import { resolve40dPrecipSummary } from '../utils/presentationLogic';
import {
  detectImpendingRain,
  detectUpcomingWeatherChanges,
  evaluateMinutelyRainBand,
} from './weatherEvents';

export const SHARE_LANDING_URL = 'https://k.mykkai.com/heguang/';

export interface ShareCardOptions {
  cityIndex: number;
  privacyDistrictOnly: boolean;
  nowMs?: number;
}

export interface RenderedShareCard {
  dataUrl: string;
  width: number;
  height: number;
  locationLabel: string;
  fileName: string;
}

/**
 * 隐私脱敏地名格式化：
 * - 开启时自动隐去「·」后的精确小区/楼宇名（如「余杭区 · 映月台」→「杭州 · 余杭区」）
 * - 关闭时保留首屏完整地点名
 */
export function formatPrivacyLocationName(
  location: CityLocation,
  privacyDistrictOnly: boolean
): string {
  const rawName = (location.name || '').trim();
  if (!privacyDistrictOnly) return rawName || '当前位置';

  const parts = rawName
    .split('·')
    .map((s) => s.trim())
    .filter(Boolean);
  const district = parts[0] || rawName;

  const adminTokens = (location.admin || '')
    .split(/[·\s,/]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // 从 admin（如「浙江省 · 杭州市」）里提取地级市或直辖市名作为前缀
  const cityToken = [...adminTokens]
    .reverse()
    .find((t) => t !== district && t !== '中国' && t !== '直辖市' && !t.endsWith('省'));
  const shortCity = cityToken ? cityToken.replace(/市$/, '') : '';

  if (shortCity && district && !district.includes(shortCity) && shortCity !== district) {
    return `${shortCity} · ${district}`;
  }
  return district || rawName || '当前位置';
}

export function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.max(dw / iw, dh / ih);
  const sw = dw / scale;
  const sh = dh / scale;
  const sx = (iw - sw) / 2;
  const sy = (ih - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
}

export function drawPinIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: string,
  dotColor: string
) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  const r = size * 0.34;
  const topY = cy - size * 0.12;
  ctx.arc(cx, topY, r, Math.PI * 0.85, Math.PI * 2.15, false);
  ctx.lineTo(cx, cy + size * 0.46);
  ctx.closePath();
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.fillStyle = dotColor;
  ctx.beginPath();
  ctx.arc(cx, topY, r * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** 构造一句话短临或当日摘要（严格复刻 App 主口径） */
function buildOneLineCapsuleText(bundle: WeatherBundle, nowMs: number): {
  text: string;
  isInstantRain: boolean;
} {
  const { current, daily16, hourly48, minutelyRain, stats40 } = bundle;
  const today = daily16[0];
  const band = evaluateMinutelyRainBand(
    minutelyRain,
    current.precip,
    nowMs,
    current.humidity,
    current.code,
    current.wxKey,
    current.temp
  );
  const impending = detectImpendingRain(hourly48, minutelyRain, current.humidity, current.precip, nowMs);
  const isSnowLike =
    band.phase === 'snow' || band.phase === 'sleet' || band.phase === 'freezing_rain';
  const defaultTip = isSnowLike ? '出行注意防滑保暖' : '出门记得带伞';

  // 1. 优先展示 1km 瞬间降水提醒（15 分钟级一句话）
  if (band.isHighConfidenceBand && band.onsetIdx >= 0) {
    if (band.isSteadyLocalRain) {
      const stopPart = band.stopClock ? `预计 ${band.stopClock} 前后渐停` : defaultTip;
      return {
        text: `当前正在下${band.rainWord} · ${stopPart}`,
        isInstantRain: true,
      };
    }
    if (band.isNearby1kmRaining || band.remainMin <= 1) {
      const stopPart = band.stopClock ? `约 ${band.stopClock} 渐弱` : '随时可能波及';
      return {
        text: `附近 1km 正在下${band.rainWord} · ${stopPart}`,
        isInstantRain: true,
      };
    }
    const startPart =
      band.remainMin >= 60
        ? `约 ${Math.floor(band.remainMin / 60)} 小时后将有${band.rainWord}`
        : `${band.remainMin} 分钟后将有${band.rainWord}`;
    const durPart =
      band.stopIdx > band.onsetIdx && band.stopRemainMin > band.remainMin
        ? `预计持续 ${Math.max(10, Math.round((band.stopRemainMin - band.remainMin) / 5) * 5)} 分钟`
        : band.fxClock
          ? `预计 ${band.fxClock} 抵达`
          : defaultTip;
    return {
      text: `${startPart} · ${durPart}`,
      isInstantRain: true,
    };
  }

  // 2. 24h 内高确定性临期首雨
  if (impending && (impending.urgency === 'now' || impending.urgency === 'soon12h')) {
    return {
      text: `${impending.headline} · 今日 ${Math.round(today.tmax)}°/${Math.round(today.tmin)}°`,
      isInstantRain: true,
    };
  }

  // 3. 常规晴好/多云日：今日高低温 + 风力（或附一句显著变天提示）
  const baseLine = `今日 ${Math.round(today.tmax)}° / ${Math.round(today.tmin)}° · ${windDirToZh(current.windDir)}${windSpeedToLevel(current.windSpeed)}级`;
  const changes = detectUpcomingWeatherChanges(daily16, stats40.coolingEvents);
  if (changes.length > 0 && changes[0].daysAway <= 3 && changes[0].kind === 'rain-streak') {
    return {
      text: `今日 ${Math.round(today.tmax)}°/${Math.round(today.tmin)}° · ${changes[0].headline}`,
      isInstantRain: false,
    };
  }
  return { text: baseLine, isInstantRain: false };
}

/** 构造 40 天趋势右侧统计轻标与连雨区间索引 */
function resolveDay40Highlight(bundle: WeatherBundle): {
  rightLabel: string;
  rainStartIdx: number;
  rainEndIdx: number;
} {
  const { daily40, stats40 } = bundle;
  const maxTemp = Math.round(stats40.maxDay?.tmax ?? bundle.daily16[0]?.tmax ?? bundle.current.temp);
  const minTemp = Math.round(stats40.minDay?.tmin ?? bundle.daily16[0]?.tmin ?? bundle.current.temp);
  const rangeStr = `${maxTemp}° / ${minTemp}°`;
  const precipSummary = resolve40dPrecipSummary(daily40, stats40);

  let rainStartIdx = -1;
  let rainEndIdx = -1;

  if (stats40.longestRain && stats40.longestRain.length >= 2) {
    const idx = daily40.findIndex((d) => d.date === stats40.longestRain?.startDate);
    if (idx >= 0) {
      rainStartIdx = idx;
      rainEndIdx = Math.min(daily40.length - 1, idx + stats40.longestRain.length - 1);
    }
    const isOngoingOrImminent = idx >= 0 && idx <= 2;
    const prefix = isOngoingOrImminent
      ? precipSummary.streakOngoingLabel
      : precipSummary.streakLongestLabel;
    return {
      rightLabel: `${prefix} · ${rangeStr}`,
      rainStartIdx,
      rainEndIdx,
    };
  }

  if (stats40.rainDays > 0) {
    return {
      rightLabel: `${precipSummary.totalDaysShareLabel} · ${rangeStr}`,
      rainStartIdx,
      rainEndIdx,
    };
  }

  if (stats40.longestDry && stats40.longestDry.length >= 5) {
    return {
      rightLabel: `最长连晴 ${stats40.longestDry.length} 天 · ${rangeStr}`,
      rainStartIdx,
      rainEndIdx,
    };
  }

  return {
    rightLabel: `温差 ${rangeStr}`,
    rainStartIdx,
    rainEndIdx,
  };
}

/** 绘制光滑 Catmull-Rom 曲线路径 */
function traceSmoothCurve(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  startIdx = 0,
  endIdx = pts.length - 1
) {
  if (pts.length < 2 || endIdx <= startIdx) return;
  ctx.beginPath();
  ctx.moveTo(pts[startIdx].x, pts[startIdx].y);
  for (let i = startIdx; i < endIdx; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
  }
}

/** 离线生成高扫描可靠度的标准二维码（带独立白底圆角静区） */
export function drawOfflineQrCode(
  ctx: CanvasRenderingContext2D,
  url: string,
  x: number,
  y: number,
  boxSize: number
) {
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const count = qr.modules.size;
  const quiet = 10; // 白底静区留白（像素），保障微信与系统相机秒扫
  const innerSize = boxSize - quiet * 2;
  const cell = innerSize / count;

  ctx.save();
  // 白底圆角底托，确保任何纸纹下对比度拉满
  drawRoundedRectPath(ctx, x, y, boxSize, boxSize, 12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = 'rgba(28, 46, 58, 0.08)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#182934';
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (!qr.modules.get(row, col)) continue;
      const rx = x + quiet + col * cell;
      const ry = y + quiet + row * cell;
      // 微量 +0.35px overlap 消除 Canvas 亚像素缝隙
      ctx.fillRect(rx, ry, cell + 0.35, cell + 0.35);
    }
  }
  ctx.restore();
}

/**
 * 渲染 v4 定稿「和光天气」水墨透明叠画分享明信片（1080 × 1620 px）：
 * - 上 85% 完整满幅宋韵水墨景色铺满至底栏上沿，绝不截短画卷
 * - 一句话 15 分钟瞬间降雨胶囊轻盈融入天空区
 * - 未来 40 天单丝工笔曲线 + 连雨高亮完全透明叠绘在景色最下沿水面之上（零不透明底板）
 * - 最底端 15% 极窄不透明宣纸落款条承接 App 图标与离线二维码
 */
export async function renderShareCard(
  bundle: WeatherBundle,
  options: ShareCardOptions
): Promise<RenderedShareCard> {
  const W = 1080;
  const H = 1620;
  const FOOTER_H = 242; // ~14.9% 极窄不透明宣纸底栏
  const SCENE_H = H - FOOTER_H; // 1378px (~85.1% 满幅水墨景色)
  const nowMs = options.nowMs ?? Date.now();

  const { current, aqi, daily40, stats40, location } = bundle;
  const atm = resolveAtmosphere(current.code, current.isDay, current.windSpeed, options.cityIndex, current.wxKey);
  const wmo = getWeatherInfo(current.code, current.wxKey);
  const locationLabel = formatPrivacyLocationName(location, options.privacyDistrictOnly);

  const base = import.meta.env.BASE_URL || './';
  const [sceneImg, iconImg] = await Promise.all([
    loadImage(atm.sceneSrc),
    loadImage(`${base}icon-192.png`),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法初始化分享卡片画布');
  }

  const fontSerif = '"Noto Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif';
  const fontSans = '-apple-system, BlinkMacSystemFont, "PingFang SC", "MiSans", "Noto Sans SC", sans-serif';

  // ==================== 1. 满幅水墨画卷（0 .. SCENE_H，绝不加不透明过渡块） ====================
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, SCENE_H);
  ctx.clip();

  ctx.fillStyle = atm.solidBackdrop;
  ctx.fillRect(0, 0, W, SCENE_H);

  if (sceneImg) {
    // 兼容部分 Safari 版本忽略 ctx.filter，绘制前尽量平滑应用同源色调
    try {
      ctx.filter = atm.imageFilter;
    } catch {
      // ignore unsupported canvas filter
    }
    drawCoverImage(ctx, sceneImg, 0, 0, W, SCENE_H);
    ctx.filter = 'none';
  }

  // 极克制透明透气护字层：仅轻微提升顶部文字与底部湖面曲线的可读性，100% 透出山水与倒影
  if (atm.isDarkText) {
    const topWash = ctx.createLinearGradient(0, 0, 0, 560);
    topWash.addColorStop(0, 'rgba(248, 245, 238, 0.36)');
    topWash.addColorStop(0.65, 'rgba(248, 245, 238, 0.14)');
    topWash.addColorStop(1, 'rgba(248, 245, 238, 0)');
    ctx.fillStyle = topWash;
    ctx.fillRect(0, 0, W, 560);

    const botWash = ctx.createLinearGradient(0, SCENE_H - 300, 0, SCENE_H);
    botWash.addColorStop(0, 'rgba(246, 243, 236, 0)');
    botWash.addColorStop(0.55, 'rgba(246, 243, 236, 0.18)');
    botWash.addColorStop(1, 'rgba(246, 243, 236, 0.34)');
    ctx.fillStyle = botWash;
    ctx.fillRect(0, SCENE_H - 300, W, 300);
  } else {
    const topWash = ctx.createLinearGradient(0, 0, 0, 560);
    topWash.addColorStop(0, 'rgba(8, 18, 30, 0.34)');
    topWash.addColorStop(0.65, 'rgba(8, 18, 30, 0.12)');
    topWash.addColorStop(1, 'rgba(8, 18, 30, 0)');
    ctx.fillStyle = topWash;
    ctx.fillRect(0, 0, W, 560);

    const botWash = ctx.createLinearGradient(0, SCENE_H - 300, 0, SCENE_H);
    botWash.addColorStop(0, 'rgba(8, 18, 30, 0)');
    botWash.addColorStop(0.5, 'rgba(8, 18, 30, 0.24)');
    botWash.addColorStop(1, 'rgba(8, 18, 30, 0.44)');
    ctx.fillStyle = botWash;
    ctx.fillRect(0, SCENE_H - 300, W, 300);
  }

  const inkMain = atm.isDarkText ? '#152530' : '#FFFFFF';
  const inkSub = atm.isDarkText ? '#1F3544' : 'rgba(255, 255, 255, 0.92)';
  const textShadowColor = atm.isDarkText ? 'rgba(255, 255, 255, 0.85)' : 'rgba(5, 14, 24, 0.72)';

  const setTextGlow = (blur: number) => {
    ctx.shadowColor = textShadowColor;
    ctx.shadowBlur = blur;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = atm.isDarkText ? 0 : 2;
  };

  // ==================== 2. 顶部当日实况主视觉 ====================
  const padX = 68;

  // 地名行 + 右上日期简标
  setTextGlow(10);
  drawPinIcon(ctx, padX + 14, 96, 34, inkMain, atm.isDarkText ? '#F5F2EB' : '#1A2E44');
  ctx.fillStyle = inkMain;
  ctx.font = `600 42px ${fontSans}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(locationLabel, padX + 40, 98, 680);

  const nowDt = new Date(nowMs);
  const dateStamp = `${nowDt.getMonth() + 1}月${nowDt.getDate()}日`;
  ctx.fillStyle = inkSub;
  ctx.font = `500 26px ${fontSans}`;
  ctx.textAlign = 'right';
  ctx.fillText(dateStamp, W - padX, 98);

  // 意境标签（如 晨光晴岚 —）
  ctx.textAlign = 'left';
  ctx.font = `500 28px ${fontSerif}`;
  ctx.fillStyle = inkSub;
  ctx.fillText(`${atm.label}  —`, padX, 156);

  // 超大实况温度
  setTextGlow(14);
  ctx.fillStyle = inkMain;
  ctx.font = `400 184px ${fontSerif}`;
  ctx.textBaseline = 'alphabetic';
  const tempStr = `${Math.round(current.temp)}`;
  ctx.fillText(tempStr, padX - 6, 344);
  const tempW = ctx.measureText(tempStr).width;
  ctx.font = `300 94px ${fontSans}`;
  ctx.fillText('°', padX - 2 + tempW, 274);

  // 天气 · 体感 · 空气质量
  setTextGlow(10);
  ctx.fillStyle = inkSub;
  ctx.font = `500 36px ${fontSans}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `${wmo.text} · 体感 ${Math.round(current.apparent)}° · ${aqi.level} ${aqi.cnAqi}`,
    padX,
    414,
    W - padX * 2
  );

  // ==================== 3. 附加信息 1：一句话短临 / 当日轻胶囊 ====================
  const capsule = buildOneLineCapsuleText(bundle, nowMs);
  ctx.save();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.font = `500 28px ${fontSans}`;
  const capMetrics = ctx.measureText(capsule.text);
  const capW = Math.min(W - padX * 2, Math.ceil(capMetrics.width) + 56);
  const capH = 58;
  const capX = padX;
  const capY = 456;

  drawRoundedRectPath(ctx, capX, capY, capW, capH, capH / 2);
  if (atm.isDarkText) {
    ctx.fillStyle = capsule.isInstantRain
      ? 'rgba(28, 72, 92, 0.14)'
      : 'rgba(255, 253, 249, 0.36)';
    ctx.fill();
    ctx.strokeStyle = capsule.isInstantRain
      ? 'rgba(28, 72, 92, 0.45)'
      : 'rgba(24, 41, 52, 0.34)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  } else {
    ctx.fillStyle = capsule.isInstantRain
      ? 'rgba(18, 44, 66, 0.38)'
      : 'rgba(255, 255, 255, 0.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.56)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  setTextGlow(6);
  ctx.fillStyle = inkMain;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(capsule.text, capX + 28, capY + capH / 2 + 1, capW - 56);
  ctx.restore();

  // ==================== 4. 附加信息 2：景色上 100% 透明叠绘 40 天单丝曲线 ====================
  const days = daily40.length >= 2 ? daily40 : [];
  if (days.length >= 2) {
    const hl = resolveDay40Highlight(bundle);
    const labelY = SCENE_H - 234; // 1144px：与下方最高点数字保持充裕呼吸间距
    const curveTopY = SCENE_H - 146;
    const curveBotY = SCENE_H - 54;
    const curveLeftX = padX;
    const curveRightX = W - padX;
    const plotW = curveRightX - curveLeftX;

    // 轻标行：左「未来 40 天趋势」，右「连续下雨 N 天 · XX° / XX°」
    ctx.save();
    setTextGlow(10);
    ctx.fillStyle = inkMain;
    ctx.font = `600 29px ${fontSans}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(`未来 ${days.length} 天趋势`, curveLeftX, labelY);

    ctx.textAlign = 'right';
    ctx.font = `500 28px ${fontSans}`;
    ctx.fillStyle = inkSub;
    ctx.fillText(hl.rightLabel, curveRightX, labelY);
    ctx.restore();

    // 使用 3 点轻度加权平滑均温，使 40 天单丝曲线流畅雅致同时精确锚定峰谷
    const rawVals = days.map((d) => d.tmean);
    const smoothVals = rawVals.map((v, i) => {
      if (i === 0 || i === rawVals.length - 1) return v;
      return rawVals[i - 1] * 0.22 + v * 0.56 + rawVals[i + 1] * 0.22;
    });

    const minV = Math.min(...smoothVals);
    const maxV = Math.max(...smoothVals);
    const spanV = Math.max(4, maxV - minV);

    const pts = smoothVals.map((v, idx) => ({
      x: curveLeftX + (idx / Math.max(1, smoothVals.length - 1)) * plotW,
      y: curveBotY - ((v - minV) / spanV) * (curveBotY - curveTopY),
    }));

    const maxIdx = Math.max(
      0,
      days.findIndex((d) => d.date === stats40.maxDay?.date)
    );
    const minIdx = Math.max(
      0,
      days.findIndex((d) => d.date === stats40.minDay?.date)
    );

    // 4.1 连雨段极轻透明微光晕（不加方框，仅沿曲线轻晕水彩青辉）
    if (hl.rainStartIdx >= 0 && hl.rainEndIdx > hl.rainStartIdx) {
      ctx.save();
      traceSmoothCurve(ctx, pts, hl.rainStartIdx, hl.rainEndIdx);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (atm.isDarkText) {
        ctx.strokeStyle = 'rgba(42, 118, 152, 0.24)';
        ctx.lineWidth = 18;
        ctx.shadowColor = 'rgba(72, 160, 198, 0.35)';
        ctx.shadowBlur = 16;
      } else {
        ctx.strokeStyle = 'rgba(116, 224, 255, 0.34)';
        ctx.lineWidth = 16;
        ctx.shadowColor = 'rgba(92, 218, 255, 0.78)';
        ctx.shadowBlur = 22;
      }
      ctx.stroke();
      ctx.restore();
    }

    // 4.2 主单丝曲线（极轻贴线柔光 + 清晰工笔线条）
    ctx.save();
    traceSmoothCurve(ctx, pts);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 先描一层贴线透气微光，保证穿过屋檐/桥洞/灯影时仍纤毫毕现
    ctx.strokeStyle = atm.isDarkText ? 'rgba(255, 255, 255, 0.58)' : 'rgba(6, 16, 28, 0.52)';
    ctx.lineWidth = 7;
    ctx.stroke();

    const lineGrad = ctx.createLinearGradient(curveLeftX, 0, curveRightX, 0);
    if (atm.isDarkText) {
      lineGrad.addColorStop(0, 'rgba(30, 92, 108, 0.55)');
      lineGrad.addColorStop(0.15, '#1D5E70');
      lineGrad.addColorStop(0.85, '#2A6F7D');
      lineGrad.addColorStop(1, 'rgba(30, 92, 108, 0.55)');
    } else {
      lineGrad.addColorStop(0, 'rgba(232, 245, 255, 0.52)');
      lineGrad.addColorStop(0.15, 'rgba(255, 255, 255, 0.94)');
      lineGrad.addColorStop(0.85, 'rgba(220, 246, 255, 0.94)');
      lineGrad.addColorStop(1, 'rgba(232, 245, 255, 0.52)');
    }
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = 3.6;
    if (!atm.isDarkText) {
      ctx.shadowColor = 'rgba(140, 226, 255, 0.45)';
      ctx.shadowBlur = 10;
    }
    ctx.stroke();
    ctx.restore();

    // 4.3 仅轻点最高 / 最低两枚微圆点与温度
    const drawPinDot = (idx: number, label: string, placeAbove: boolean) => {
      const pt = pts[idx];
      if (!pt) return;
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = atm.isDarkText ? '#1E5B6E' : '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = atm.isDarkText ? 'rgba(255, 255, 255, 0.9)' : 'rgba(18, 42, 64, 0.8)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      setTextGlow(8);
      ctx.fillStyle = inkMain;
      ctx.font = `600 28px ${fontSans}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = placeAbove ? 'bottom' : 'top';
      const clampedX = Math.max(curveLeftX + 42, Math.min(curveRightX - 42, pt.x));
      const textY = placeAbove
        ? Math.max(labelY + 40, pt.y - 14)
        : Math.min(SCENE_H - 12, pt.y + 14);
      ctx.fillText(label, clampedX, textY);
      ctx.restore();
    };

    const maxTempLabel = `${Math.round(stats40.maxDay?.tmax ?? days[maxIdx].tmax)}°`;
    const minTempLabel = `${Math.round(stats40.minDay?.tmin ?? days[minIdx].tmin)}°`;
    drawPinDot(maxIdx, maxTempLabel, true);
    if (Math.abs(minIdx - maxIdx) >= 2) {
      drawPinDot(minIdx, minTempLabel, false);
    }
  }

  ctx.restore(); // 结束满幅水墨裁切区

  // ==================== 5. 最底端 ~15% 极窄不透明宣纸落款条 ====================
  ctx.save();
  ctx.fillStyle = '#F5F2EB';
  ctx.fillRect(0, SCENE_H, W, FOOTER_H);

  // 顶边极细分隔线
  ctx.fillStyle = 'rgba(28, 46, 58, 0.08)';
  ctx.fillRect(0, SCENE_H, W, 1.5);

  // 左侧 App 图标
  const iconSize = 116;
  const iconX = padX;
  const iconY = SCENE_H + Math.round((FOOTER_H - iconSize) / 2);
  ctx.save();
  drawRoundedRectPath(ctx, iconX, iconY, iconSize, iconSize, 26);
  ctx.clip();
  if (iconImg) {
    ctx.drawImage(iconImg, iconX, iconY, iconSize, iconSize);
  } else {
    ctx.fillStyle = '#2A6478';
    ctx.fillRect(iconX, iconY, iconSize, iconSize);
  }
  ctx.restore();

  // 细竖分隔线
  const divX = iconX + iconSize + 28;
  ctx.fillStyle = 'rgba(28, 46, 58, 0.14)';
  ctx.fillRect(divX, iconY + 14, 1.5, iconSize - 28);

  // 品牌名与副标题
  const textX = divX + 28;
  ctx.fillStyle = '#182934';
  ctx.font = `700 44px ${fontSerif}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('和光天气', textX, SCENE_H + FOOTER_H * 0.41);

  ctx.fillStyle = '#50616C';
  ctx.font = `500 25px ${fontSans}`;
  ctx.fillText('零广告 · 1公里精准天气', textX, SCENE_H + FOOTER_H * 0.68);

  // 右侧离线高清二维码 + 扫码体验
  const qrSize = 148;
  const qrX = W - padX - qrSize;
  const qrY = SCENE_H + 28;
  drawOfflineQrCode(ctx, SHARE_LANDING_URL, qrX, qrY, qrSize);

  ctx.fillStyle = '#50616C';
  ctx.font = `500 22px ${fontSans}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('扫码体验', qrX + qrSize / 2, qrY + qrSize + 10);

  ctx.restore();

  const dataUrl = canvas.toDataURL('image/png');
  const safeSlug = locationLabel.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'weather';
  const fileName = `heguang-${safeSlug}-${nowDt.getMonth() + 1}${String(nowDt.getDate()).padStart(2, '0')}.png`;

  return {
    dataUrl,
    width: W,
    height: H,
    locationLabel,
    fileName,
  };
}
