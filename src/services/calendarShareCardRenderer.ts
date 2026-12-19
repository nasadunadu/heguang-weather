import { getWmoInfo } from '../constants/weather';
import { TALISMAN_PALETTES } from '../data/dailyCalendarCatalog';
import type { WeatherBundle } from '../types/weather';
import { windDirToZh, windSpeedToLevel } from '../utils/format';
import { formatLocalDateKey, getAlmanacDetail } from './calendarEngine';
import {
  drawCoverImage,
  drawOfflineQrCode,
  drawPinIcon,
  drawRoundedRectPath,
  formatPrivacyLocationName,
  loadImage,
  SHARE_LANDING_URL,
  type RenderedShareCard,
} from './shareCardRenderer';

export interface CalendarShareCardOptions {
  selectedDateKey?: string;
  todayKey?: string;
  isBlessed?: boolean;
  privacyDistrictOnly: boolean;
}

/**
 * 将「·」分隔的黄历条目按最大像素宽度自动排成最多 2 行，绝不溢出或截断半个词
 */
function layoutTokenLines(
  ctx: CanvasRenderingContext2D,
  tokens: string[],
  maxWidth: number,
  maxLines = 2
): string[] {
  const lines: string[] = [];
  let current = '';
  const sep = ' · ';

  for (const token of tokens) {
    const candidate = current ? `${current}${sep}${token}` : token;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) {
          current = '';
          break;
        }
        current = token;
      } else {
        current = token;
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

/**
 * 渲染「和光天气」宋韵日历分享明信片（1080 × 1620 px）：
 * - 顶部 23% 宋韵节气画卷：无笨重白框，直接在背景画卷上轻盈铺展「地名 + 气温 / 晴雨状况 / 最高气温 / 最低气温」与右上节气朱砂印
 * - 中段暖宣纸双栏：左为超大宋韵公历日号、农历干支与财喜福方位，右为原比例高清道教四色灵符装裱（已祈福自动落朱砂印）
 * - 下段经典宜/忌双行与灵符吉语笺框
 * - 底端 15% 统一宣纸落款条与离线高清体验二维码
 */
export async function renderCalendarShareCard(
  bundle: WeatherBundle,
  options: CalendarShareCardOptions
): Promise<RenderedShareCard> {
  const W = 1080;
  const H = 1620;
  const HERO_H = 392;
  const FOOTER_H = 242;
  const BODY_END = H - FOOTER_H; // 1378px
  const padX = 64;

  const todayKey = options.todayKey || formatLocalDateKey();
  const targetDateKey = options.selectedDateKey || todayKey;
  const isToday = targetDateKey === todayKey;
  const detail = getAlmanacDetail(targetDateKey);
  const palette = TALISMAN_PALETTES[detail.theme.color];
  const locationLabel = formatPrivacyLocationName(bundle.location, options.privacyDistrictOnly);

  // 组装背景图上的四项核心天气信息（当前/当日气温、晴/小雨等天气现象、最高气温、最低气温）
  const matchedDay = bundle.daily16.find((d) => d.date === targetDateKey) ?? null;
  const todayForecast = bundle.daily16[0] ?? null;

  let mainTemp: number;
  let weatherLabel: string;
  let weatherMeta: string;
  let highTemp: number | null;
  let lowTemp: number | null;

  if (isToday) {
    const wmo = getWmoInfo(bundle.current.code, bundle.current.wxKey);
    mainTemp = Math.round(bundle.current.temp);
    weatherLabel = wmo.text;
    weatherMeta = `空气${bundle.aqi.level}`;
    highTemp = todayForecast ? Math.round(todayForecast.tmax) : null;
    lowTemp = todayForecast ? Math.round(todayForecast.tmin) : null;
  } else if (matchedDay) {
    const wmo = getWmoInfo(matchedDay.code, matchedDay.wxKey);
    mainTemp = Math.round((matchedDay.tmax + matchedDay.tmin) / 2);
    weatherLabel = wmo.text;
    weatherMeta =
      matchedDay.prob >= 30 ? `降水 ${Math.round(matchedDay.prob)}%` : '日间均温';
    highTemp = Math.round(matchedDay.tmax);
    lowTemp = Math.round(matchedDay.tmin);
  } else {
    const wmo = getWmoInfo(bundle.current.code, bundle.current.wxKey);
    mainTemp = Math.round(bundle.current.temp);
    weatherLabel = wmo.text;
    weatherMeta = '当前实况';
    highTemp = todayForecast ? Math.round(todayForecast.tmax) : null;
    lowTemp = todayForecast ? Math.round(todayForecast.tmin) : null;
  }

  const base = import.meta.env.BASE_URL || './';
  const [artImg, talismanImg, iconImg] = await Promise.all([
    loadImage(detail.theme.artSrc),
    loadImage(detail.theme.talismanSrc),
    loadImage(`${base}icon-192.png`),
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('无法初始化日历分享卡片画布');
  }

  const fontSerif = '"Noto Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif';
  const fontSans = '-apple-system, BlinkMacSystemFont, "PingFang SC", "MiSans", "Noto Sans SC", sans-serif';

  // ==================== 0. 整幅温润暖宣纸底色 ====================
  ctx.fillStyle = '#F6F2E8';
  ctx.fillRect(0, 0, W, H);

  // ==================== 1. 顶部宋韵节气画卷 + 透叠天气四要素（0 .. HERO_H） ====================
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, HERO_H);
  ctx.clip();

  const fallbackGrad = ctx.createLinearGradient(0, 0, W, HERO_H);
  fallbackGrad.addColorStop(0, '#E7DFD0');
  fallbackGrad.addColorStop(1, '#DDD4C3');
  ctx.fillStyle = fallbackGrad;
  ctx.fillRect(0, 0, W, HERO_H);

  if (artImg) {
    drawCoverImage(ctx, artImg, 0, 0, W, HERO_H);
  }

  // 左侧极柔和宣纸透气雾层：保证天气文字清晰锐利，右侧大片留出山水画意
  const leftMist = ctx.createLinearGradient(0, 0, W * 0.78, 0);
  leftMist.addColorStop(0, 'rgba(248, 244, 236, 0.78)');
  leftMist.addColorStop(0.52, 'rgba(248, 244, 236, 0.56)');
  leftMist.addColorStop(0.82, 'rgba(248, 244, 236, 0.16)');
  leftMist.addColorStop(1, 'rgba(248, 244, 236, 0)');
  ctx.fillStyle = leftMist;
  ctx.fillRect(0, 0, W, HERO_H);

  // 底部画卷自然渐融暖宣纸（无缝过渡）
  const bottomBlend = ctx.createLinearGradient(0, HERO_H - 118, 0, HERO_H);
  bottomBlend.addColorStop(0, 'rgba(246, 242, 232, 0)');
  bottomBlend.addColorStop(0.58, 'rgba(246, 242, 232, 0.58)');
  bottomBlend.addColorStop(1, 'rgba(246, 242, 232, 1)');
  ctx.fillStyle = bottomBlend;
  ctx.fillRect(0, HERO_H - 118, W, 118);
  ctx.restore();

  const setPaperGlow = (blur = 10) => {
    ctx.shadowColor = 'rgba(255, 253, 248, 0.92)';
    ctx.shadowBlur = blur;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  };

  // 1.1 左上：大气清爽地名（直接透叠在背景画卷上）
  {
    ctx.save();
    setPaperGlow(10);
    drawPinIcon(ctx, padX + 14, 72, 30, '#2A6478', '#F8F4EC');
    ctx.fillStyle = '#162632';
    ctx.font = `700 34px ${fontSans}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(locationLabel, padX + 38, 73, 620);
    ctx.restore();
  }

  // 1.2 右上角节气 / 节日朱砂印章
  {
    const restHolidayName = detail.holiday?.kind === 'rest' ? detail.holiday.name : '';
    const stampLabel = detail.jieQi || restHolidayName || detail.currentTerm;
    const isHighlight = Boolean(detail.jieQi || restHolidayName);
    ctx.save();
    ctx.font = `700 28px ${fontSerif}`;
    const tw = Math.ceil(ctx.measureText(stampLabel).width);
    const pillW = Math.max(92, tw + 42);
    const pillH = 54;
    const pillX = W - padX - pillW;
    const pillY = 46;

    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 16);
    ctx.fillStyle = isHighlight ? 'rgba(184, 37, 28, 0.90)' : 'rgba(255, 253, 248, 0.86)';
    ctx.fill();
    ctx.strokeStyle = isHighlight ? 'rgba(255, 232, 200, 0.55)' : 'rgba(184, 37, 28, 0.42)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = isHighlight ? '#FFFDF8' : '#A93226';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(stampLabel, pillX + pillW / 2, pillY + pillH / 2 + 1);
    ctx.restore();
  }

  // 1.3 画卷主体：大气醒目的天气四要素（当前气温 + 晴/小雨 + 最高气温 / 最低气温）
  {
    ctx.save();
    setPaperGlow(14);

    // 主气温（144px 宋韵衬线大字，一眼即见天气软件气场）
    const tempDigits = `${mainTemp}`;
    ctx.fillStyle = '#152530';
    ctx.font = `400 144px ${fontSerif}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const tempBaseY = 266;
    ctx.fillText(tempDigits, padX - 4, tempBaseY);
    const digitsW = ctx.measureText(tempDigits).width;

    ctx.font = `300 72px ${fontSans}`;
    ctx.fillText('°', padX - 2 + digitsW, tempBaseY - 58);
    const degW = ctx.measureText('°').width;

    // 紧邻气温右侧：竖排醒目两行（上行：晴/小雨 + 空气/降水；下行：最高气温 / 最低气温）
    const infoX = padX + digitsW + degW + 32;
    const infoMaxW = W - padX - infoX;

    // 细竖分隔线
    ctx.save();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(24, 41, 52, 0.18)';
    ctx.fillRect(infoX - 18, 162, 2, 102);
    ctx.restore();

    // 天气现象大字 + 辅助状态
    ctx.fillStyle = '#152530';
    ctx.font = `700 44px ${fontSans}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(weatherLabel, infoX, 186, infoMaxW);
    const labelW = ctx.measureText(weatherLabel).width;

    if (weatherMeta && labelW + 28 < infoMaxW) {
      ctx.fillStyle = '#334C5C';
      ctx.font = `500 28px ${fontSans}`;
      ctx.fillText(`·  ${weatherMeta}`, infoX + labelW + 14, 189, infoMaxW - labelW - 14);
    }

    // 最高 / 最低气温清晰大字展示
    const rangeLine =
      highTemp !== null && lowTemp !== null
        ? `最高 ${highTemp}°  /  最低 ${lowTemp}°`
        : `体感 ${Math.round(bundle.current.apparent)}°`;
    ctx.fillStyle = '#1E3543';
    ctx.font = `600 32px ${fontSans}`;
    ctx.fillText(rangeLine, infoX, 246, infoMaxW);

    // 底沿左：轻补一条体感与风力；底沿右：画卷意境名
    const subWeatherLine = isToday
      ? `体感 ${Math.round(bundle.current.apparent)}°  ·  ${windDirToZh(bundle.current.windDir)}${windSpeedToLevel(bundle.current.windSpeed)}级`
      : matchedDay
        ? `日间预报  ·  最高 ${Math.round(matchedDay.tmax)}° / 最低 ${Math.round(matchedDay.tmin)}°`
        : `实时气象  ·  ${locationLabel}`;
    ctx.fillStyle = '#425866';
    ctx.font = `500 24px ${fontSans}`;
    ctx.fillText(subWeatherLine, padX, 326, 560);
    ctx.restore();
  }

  // 1.4 画卷右下轻量意境题名（与左侧天气平衡呼应）
  {
    ctx.save();
    setPaperGlow(8);
    ctx.fillStyle = '#4B5D69';
    ctx.font = `500 24px ${fontSerif}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(detail.theme.artTitle, W - padX, 326, 320);
    ctx.restore();
  }

  // ==================== 2. 核心主视觉双栏（左：大号日历黄历 ｜ 右：高清道教灵符） ====================
  const leftX = padX;
  const leftMaxW = 580;

  // 2.1 公历年月周 + 今日/节日小章
  ctx.save();
  const ymText = `${detail.year}年${detail.month}月 · ${detail.weekdayLabel}`;
  ctx.fillStyle = '#384D5B';
  ctx.font = `600 32px ${fontSans}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(ymText, leftX, 444);

  const badgeText = isToday ? '今日' : detail.festivals[0] || '';
  if (badgeText) {
    const ymW = ctx.measureText(ymText).width;
    ctx.font = `600 22px ${fontSans}`;
    const bw = Math.ceil(ctx.measureText(badgeText).width) + 28;
    const bx = leftX + ymW + 18;
    const by = 426;
    drawRoundedRectPath(ctx, bx, by, bw, 36, 18);
    ctx.fillStyle = '#FAEBE7';
    ctx.fill();
    ctx.fillStyle = '#C24230';
    ctx.textAlign = 'center';
    ctx.fillText(badgeText, bx + bw / 2, by + 19);
  }
  ctx.restore();

  // 2.2 超大宋韵公历日号（视觉第一锚点）
  ctx.save();
  const dayStr = String(detail.day).padStart(2, '0');
  ctx.fillStyle = '#182934';
  ctx.font = `700 202px ${fontSerif}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(dayStr, leftX - 6, 636);

  // 日号右侧点缀精巧竖排干支日印（如 癸未日）
  const dayNumW = ctx.measureText(dayStr).width;
  const vertX = leftX + dayNumW + 26;
  ctx.strokeStyle = 'rgba(28, 46, 58, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(vertX - 10, 496);
  ctx.lineTo(vertX - 10, 626);
  ctx.stroke();

  ctx.fillStyle = '#6A5B47';
  ctx.font = `600 26px ${fontSerif}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const verticalChars = `${detail.zhiXing}日`.split('');
  verticalChars.forEach((ch, idx) => {
    ctx.fillText(ch, vertX + 8, 524 + idx * 36);
  });
  ctx.fillStyle = '#8A7B66';
  ctx.font = `500 22px ${fontSans}`;
  ctx.fillText(detail.zodiac + '年', vertX + 4, 608);
  ctx.restore();

  // 2.3 农历主行
  ctx.save();
  ctx.fillStyle = '#182934';
  ctx.font = `700 46px ${fontSerif}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`农历 ${detail.lunarFullText}`, leftX, 706, leftMaxW);

  // 2.4 干支三柱 + 物候
  ctx.fillStyle = '#50626E';
  ctx.font = `500 26px ${fontSans}`;
  const gzLine = `${detail.ganZhiYear} · ${detail.ganZhiMonth} · ${detail.ganZhiDay}`;
  ctx.fillText(gzLine, leftX, 760, leftMaxW);

  if (detail.wuHou) {
    ctx.fillStyle = '#7A6B54';
    ctx.font = `500 25px ${fontSerif}`;
    ctx.fillText(`${detail.currentTerm} · ${detail.wuHou}`, leftX, 804, leftMaxW);
  }

  // 2.5 财喜福神方位轻胶囊
  const posText = `财神${detail.caiShen}  ·  喜神${detail.xiShen}  ·  福神${detail.fuShen}`;
  ctx.font = `500 23px ${fontSans}`;
  const posW = Math.min(leftMaxW, Math.ceil(ctx.measureText(posText).width) + 38);
  const posY = 838;
  drawRoundedRectPath(ctx, leftX, posY, posW, 46, 14);
  ctx.fillStyle = '#EFE9DC';
  ctx.fill();
  ctx.fillStyle = '#5F523E';
  ctx.fillText(posText, leftX + 19, posY + 24, leftMaxW - 38);
  ctx.restore();

  // 2.6 右侧：原比例高清道教四色灵符装裱卡（w=308, h=462，严格 2:3）
  {
    const framePad = 10;
    const imgW = 304;
    const imgH = 456;
    const frameW = imgW + framePad * 2;
    const frameH = imgH + framePad * 2;
    const frameX = W - padX - frameW;
    const frameY = 414;

    ctx.save();
    ctx.shadowColor = 'rgba(42, 30, 14, 0.16)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 12;
    drawRoundedRectPath(ctx, frameX, frameY, frameW, frameH, 20);
    ctx.fillStyle = '#FFFDF8';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRectPath(ctx, frameX, frameY, frameW, frameH, 20);
    ctx.strokeStyle = 'rgba(196, 162, 102, 0.56)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const ix = frameX + framePad;
    const iy = frameY + framePad;
    drawRoundedRectPath(ctx, ix, iy, imgW, imgH, 13);
    ctx.clip();
    if (talismanImg) {
      drawCoverImage(ctx, talismanImg, ix, iy, imgW, imgH);
    } else {
      ctx.fillStyle = palette.badgeBg;
      ctx.fillRect(ix, iy, imgW, imgH);
    }
    ctx.restore();

    // 若当日已祈福打卡：在灵符右下角轻轻盖一枚朱砂「已纳福」圆印
    if (options.isBlessed) {
      const stampR = 38;
      const sx = frameX + frameW - 22;
      const sy = frameY + frameH - 22;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(-0.18);
      ctx.beginPath();
      ctx.arc(0, 0, stampR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(184, 37, 28, 0.90)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 248, 232, 0.85)';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.fillStyle = '#FFFDF6';
      ctx.font = `700 20px ${fontSerif}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('已纳福', 0, 1);
      ctx.restore();
    }
  }

  // ==================== 3. 极细水平分割线 + 黄历宜忌双排 ====================
  const divY = 924;
  ctx.save();
  ctx.fillStyle = 'rgba(28, 46, 58, 0.10)';
  ctx.fillRect(padX, divY, W - padX * 2, 1.5);
  ctx.restore();

  const drawAlmanacRow = (
    label: '宜' | '忌',
    tokens: string[],
    topY: number,
    badgeColor: string,
    textColor: string
  ): number => {
    const circleR = 26;
    const cx = padX + circleR;
    const cy = topY + circleR;
    const textX = padX + circleR * 2 + 24;
    const maxW = W - padX - textX;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, circleR, 0, Math.PI * 2);
    ctx.fillStyle = badgeColor;
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 28px ${fontSerif}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 1);

    ctx.fillStyle = textColor;
    ctx.font = `500 30px ${fontSans}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const lines = layoutTokenLines(ctx, tokens, maxW, 2);
    if (lines.length <= 1) {
      ctx.fillText(lines[0] || '', textX, cy + 1, maxW);
      ctx.restore();
      return topY + 58;
    }
    ctx.fillText(lines[0], textX, topY + 18, maxW);
    ctx.fillText(lines[1], textX, topY + 58, maxW);
    ctx.restore();
    return topY + 86;
  };

  const afterYiY = drawAlmanacRow('宜', detail.yi, 956, '#1E6E52', '#1C2E3A');
  const jiStartY = Math.max(1042, afterYiY + 24);
  drawAlmanacRow('忌', detail.ji, jiStartY, '#B8251C', '#4A3632');

  // ==================== 4. 灵符吉语金句笺框（1198 .. 1344） ====================
  {
    const boxX = padX;
    const boxY = 1196;
    const boxW = W - padX * 2;
    const boxH = 148;

    ctx.save();
    drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, 24);
    ctx.fillStyle = 'rgba(255, 253, 248, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(196, 162, 102, 0.36)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // 左侧四色灵符竖向色标
    drawRoundedRectPath(ctx, boxX + 24, boxY + 32, 7, boxH - 64, 4);
    ctx.fillStyle = palette.badgeBg;
    ctx.fill();

    // 吉语主行
    const innerX = boxX + 52;
    const wordsStr = `「${detail.theme.words[0]} · ${detail.theme.words[1]}」`;
    ctx.fillStyle = '#182934';
    ctx.font = `700 35px ${fontSerif}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(wordsStr, innerX, boxY + 54, 620);

    // 右上灵符类别轻胶囊（如 黄符 · 踏云麒麟）
    const tagStr = `${palette.label} · ${detail.theme.motif}`;
    ctx.font = `600 22px ${fontSans}`;
    const tagW = Math.ceil(ctx.measureText(tagStr).width) + 30;
    const tagX = boxX + boxW - 24 - tagW;
    const tagY = boxY + 35;
    drawRoundedRectPath(ctx, tagX, tagY, tagW, 38, 19);
    ctx.fillStyle = 'rgba(201, 138, 24, 0.12)';
    ctx.fill();
    ctx.fillStyle = palette.badgeBg;
    ctx.textAlign = 'center';
    ctx.fillText(tagStr, tagX + tagW / 2, tagY + 20);

    // 底部温润祈福解语
    ctx.fillStyle = '#50626E';
    ctx.font = `500 25px ${fontSans}`;
    ctx.textAlign = 'left';
    ctx.fillText(detail.theme.blessingLine, innerX, boxY + 104, boxW - 76);
    ctx.restore();
  }

  // ==================== 5. 底部统一宣纸落款条与离线二维码 ====================
  ctx.save();
  ctx.fillStyle = '#F5F2EB';
  ctx.fillRect(0, BODY_END, W, FOOTER_H);

  ctx.fillStyle = 'rgba(28, 46, 58, 0.08)';
  ctx.fillRect(0, BODY_END, W, 1.5);

  const iconSize = 116;
  const iconX = padX;
  const iconY = BODY_END + Math.round((FOOTER_H - iconSize) / 2);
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

  const divX = iconX + iconSize + 28;
  ctx.fillStyle = 'rgba(28, 46, 58, 0.14)';
  ctx.fillRect(divX, iconY + 14, 1.5, iconSize - 28);

  const textX = divX + 28;
  ctx.fillStyle = '#182934';
  ctx.font = `700 44px ${fontSerif}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('和光天气', textX, BODY_END + FOOTER_H * 0.41);

  ctx.fillStyle = '#50616C';
  ctx.font = `500 25px ${fontSans}`;
  ctx.fillText('零广告 · 宋韵黄历与精准天气', textX, BODY_END + FOOTER_H * 0.68);

  const qrSize = 148;
  const qrX = W - padX - qrSize;
  const qrY = BODY_END + 28;
  drawOfflineQrCode(ctx, SHARE_LANDING_URL, qrX, qrY, qrSize);

  ctx.fillStyle = '#50616C';
  ctx.font = `500 22px ${fontSans}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('扫码体验', qrX + qrSize / 2, qrY + qrSize + 10);
  ctx.restore();

  const dataUrl = canvas.toDataURL('image/png');
  const fileName = `heguang-calendar-${detail.year}${String(detail.month).padStart(2, '0')}${String(detail.day).padStart(2, '0')}.png`;

  return {
    dataUrl,
    width: W,
    height: H,
    locationLabel,
    fileName,
  };
}
