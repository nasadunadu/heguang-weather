import type { DropCallout } from './presentationLogic';

export interface Day40Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Day40PlotMetrics {
  W: number;
  H: number;
  padL: number;
  padR: number;
  padT: number;
  padB: number;
  rainBandH: number;
  xLabelH: number;
  tempH: number;
  plotW: number;
  plotPadLeft: number;
  plotPadRight: number;
  plotStartX: number;
  plotEndX: number;
  innerPlotW: number;
  baseLineY: number;
  rainBottomY: number;
  rainDropY: number;
}

export interface Day40SeriesTempPoint {
  tmax: number;
  tmin: number;
  tmean: number;
}

export interface Day40ResolvedDropCallout {
  idx: number;
  cx: number;
  cy: number;
  pillX: number;
  pillY: number;
  pillW: number;
  pillH: number;
  leaderX1: number;
  leaderY1: number;
  leaderX2: number;
  leaderY2: number;
  label: string;
  accent: string;
  box: Day40Rect;
}

export interface Day40ExtremePlacement {
  x: number;
  y: number;
  labelX: number;
  labelY: number;
  box: Day40Rect;
  dotGuardBox: Day40Rect;
}

export interface Day40CalloutLayout {
  peak: Day40ExtremePlacement;
  valley: Day40ExtremePlacement;
  drops: Day40ResolvedDropCallout[];
}

export interface Day40AxisPill {
  idx: number;
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  box: Day40Rect;
  isTodaySelected?: boolean;
}

export interface Day40XAxisLayout {
  todayPill: Day40AxisPill | null;
  selectedPill: Day40AxisPill | null;
  visibleTickIndices: number[];
  tickBoxMap: Record<number, Day40Rect>;
}

function clampVal(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  if (max < min) return min;
  return Math.max(min, Math.min(max, v));
}

export function rectsOverlap(a: Day40Rect, b: Day40Rect, pad = 0): boolean {
  return !(
    a.x2 + pad <= b.x1 ||
    a.x1 - pad >= b.x2 ||
    a.y2 + pad <= b.y1 ||
    a.y1 - pad >= b.y2
  );
}

function overlapArea(a: Day40Rect, b: Day40Rect, pad = 0): number {
  const ox = Math.max(0, Math.min(a.x2 + pad, b.x2) - Math.max(a.x1 - pad, b.x1));
  const oy = Math.max(0, Math.min(a.y2 + pad, b.y2) - Math.max(a.y1 - pad, b.y1));
  return ox * oy;
}

/**
 * 统一计算 40 天温雨曲线的画布与内缩呼吸坐标系：
 * - 非紧凑态引入 plotPadLeft（标准 11px / 全屏 16px），将第 1 天今天锚线与左边框及「降水」标签拉开呼吸感；
 * - 指针点击/滑动反算共用同一组 plotStartX / innerPlotW，保证命中零偏差。
 */
export function computeDay40PlotMetrics(params: {
  fullscreen: boolean;
  compact: boolean;
  showRainTrack: boolean;
}): Day40PlotMetrics {
  const { fullscreen, compact, showRainTrack } = params;
  const W = fullscreen ? 920 : 372;
  const H = fullscreen ? 304 : compact ? 168 : 276;
  const padL = fullscreen ? 46 : compact ? 34 : 36;
  const padR = fullscreen ? 24 : 14;
  const padT = fullscreen ? 28 : compact ? 22 : 26;
  const rainBandH = showRainTrack ? (fullscreen ? 46 : 40) : 0;
  const xLabelH = fullscreen ? 26 : compact ? 20 : 24;
  const padB = xLabelH + rainBandH;

  const tempH = Math.max(1, H - padT - padB);
  const plotW = Math.max(1, W - padL - padR);
  const plotPadLeft = compact ? 0 : fullscreen ? 16 : 11;
  const plotPadRight = compact ? 0 : fullscreen ? 8 : 4;
  const plotStartX = padL + plotPadLeft;
  const innerPlotW = Math.max(1, plotW - plotPadLeft - plotPadRight);
  const plotEndX = plotStartX + innerPlotW;
  const baseLineY = padT + tempH;
  const rainBottomY = baseLineY + rainBandH;
  const rainDropY = baseLineY + (fullscreen ? 24 : 22);

  return {
    W,
    H,
    padL,
    padR,
    padT,
    padB,
    rainBandH,
    xLabelH,
    tempH,
    plotW,
    plotPadLeft,
    plotPadRight,
    plotStartX,
    plotEndX,
    innerPlotW,
    baseLineY,
    rainBottomY,
    rainDropY,
  };
}

/** 根据天索引计算 X 坐标，安全兼容 daysLength <= 1 与任意小数分界点 */
export function day40XOf(idx: number, daysLength: number, metrics: Day40PlotMetrics): number {
  if (!Number.isFinite(idx) || !Number.isFinite(daysLength) || daysLength <= 1) {
    return metrics.plotStartX;
  }
  const safeIdx = clampVal(idx, 0, daysLength - 1);
  return metrics.plotStartX + (safeIdx / (daysLength - 1)) * metrics.innerPlotW;
}

/** 将 SVG 坐标 X 精确反算为天索引（与 day40XOf 同源，点击与拖动零偏移） */
export function pickDay40IndexFromSvgX(
  svgX: number,
  daysLength: number,
  metrics: Day40PlotMetrics
): number {
  if (!Number.isFinite(daysLength) || daysLength <= 1) return 0;
  const n = Math.floor(daysLength);
  if (n <= 1) return 0;
  const clamped = clampVal(svgX, metrics.plotStartX, metrics.plotEndX);
  const ratio = (clamped - metrics.plotStartX) / Math.max(1, metrics.innerPlotW);
  const idx = Math.round(ratio * (n - 1));
  return Math.max(0, Math.min(n - 1, idx));
}

/**
 * 2D 碰撞盒避让引擎：
 * 先锚定全期「峰 / 谷」文字盒与圆点保护盒，再为每个降温/转折胶囊选择无重叠空域并生成虚线引线，
 * 根治降温胶囊与「谷 X°」叠字及低温圆点穿胶囊问题。
 */
export function computeDay40CalloutLayout(params: {
  days: ReadonlyArray<Day40SeriesTempPoint>;
  dropCallouts: ReadonlyArray<DropCallout>;
  maxIdx: number;
  minIdx: number;
  maxTemp: number;
  minTemp: number;
  metrics: Day40PlotMetrics;
  yOf: (t: number) => number;
  fullscreen: boolean;
}): Day40CalloutLayout {
  const { days, dropCallouts, maxIdx, minIdx, maxTemp, minTemp, metrics, yOf, fullscreen } = params;
  const len = days.length;
  const safeMaxIdx = len > 0 ? clampVal(Math.round(maxIdx), 0, len - 1) : 0;
  const safeMinIdx = len > 0 ? clampVal(Math.round(minIdx), 0, len - 1) : 0;

  const maxX = day40XOf(safeMaxIdx, len, metrics);
  const maxY = clampVal(yOf(maxTemp), metrics.padT, metrics.baseLineY);
  const minX = day40XOf(safeMinIdx, len, metrics);
  const minY = clampVal(yOf(minTemp), metrics.padT, metrics.baseLineY);

  const extremeHalfW = fullscreen ? 27 : 23;
  const extremeH = fullscreen ? 15 : 13;

  const peakLabelX = clampVal(
    maxX,
    metrics.plotStartX + extremeHalfW,
    metrics.W - metrics.padR - extremeHalfW
  );
  const peakLabelY = Math.max(metrics.padT + 10, maxY - 9);
  const peakBox: Day40Rect = {
    x1: peakLabelX - extremeHalfW,
    y1: peakLabelY - extremeH,
    x2: peakLabelX + extremeHalfW,
    y2: peakLabelY + 3,
  };
  const peakDotGuardBox: Day40Rect = {
    x1: maxX - 12,
    y1: maxY - 12,
    x2: maxX + 12,
    y2: maxY + 8,
  };

  const valleyLabelX = clampVal(
    minX,
    metrics.plotStartX + extremeHalfW,
    metrics.W - metrics.padR - extremeHalfW
  );
  const valleyLabelY = Math.min(metrics.baseLineY - 4, minY + 15);
  const valleyBox: Day40Rect = {
    x1: valleyLabelX - extremeHalfW,
    y1: valleyLabelY - extremeH,
    x2: valleyLabelX + extremeHalfW,
    y2: valleyLabelY + 3,
  };
  const valleyDotGuardBox: Day40Rect = {
    x1: minX - 14,
    y1: minY - 8,
    x2: minX + 14,
    y2: minY + 16,
  };

  const occupied: Day40Rect[] = [peakBox, peakDotGuardBox, valleyBox, valleyDotGuardBox];
  const drops: Day40ResolvedDropCallout[] = [];

  if (len === 0 || !dropCallouts.length) {
    return {
      peak: { x: maxX, y: maxY, labelX: peakLabelX, labelY: peakLabelY, box: peakBox, dotGuardBox: peakDotGuardBox },
      valley: { x: minX, y: minY, labelX: valleyLabelX, labelY: valleyLabelY, box: valleyBox, dotGuardBox: valleyDotGuardBox },
      drops,
    };
  }

  const minPillX = metrics.plotStartX + 4;
  const minPillY = metrics.padT + 3;

  for (const c of dropCallouts) {
    if (!Number.isInteger(c.idx) || c.idx < 0 || c.idx >= len || !Number.isFinite(c.temp)) {
      continue;
    }
    const cx = day40XOf(c.idx, len, metrics);
    const cy = clampVal(yOf(c.temp), metrics.padT, metrics.baseLineY);
    const topAtDay = clampVal(yOf(days[c.idx].tmax), metrics.padT, metrics.baseLineY);
    const pillW = fullscreen ? 78 : 66;
    const pillH = fullscreen ? 21 : 18;
    const maxPillX = Math.max(minPillX, metrics.W - metrics.padR - pillW - 4);
    const maxPillY = Math.max(minPillY, metrics.baseLineY - pillH - 3);
    const shiftX = fullscreen ? 16 : 14;

    const rawCandidates: Array<{ x: number; y: number }> = [
      // 优先翻到该日最高温上方偏右 / 正上方 / 偏左安全空域（完全躲开下方谷值与低温线）
      { x: cx + shiftX - pillW / 2, y: topAtDay - pillH - 13 },
      { x: cx - pillW / 2, y: topAtDay - pillH - 12 },
      { x: cx - shiftX - pillW / 2, y: topAtDay - pillH - 13 },
      // 其次尝试节点左右上方
      { x: cx + 10, y: cy - pillH - 14 },
      { x: cx - pillW - 10, y: cy - pillH - 14 },
      // 再尝试节点下方偏右 / 偏左 / 正下方
      { x: cx + 12, y: cy + 12 },
      { x: cx - pillW - 12, y: cy + 12 },
      { x: cx - pillW / 2, y: cy + 12 },
      // 顶部走廊横向兜底空位
      { x: cx + pillW * 0.65, y: minPillY + 1 },
      { x: cx - pillW * 1.65, y: minPillY + 1 },
    ];

    let chosenX = clampVal(rawCandidates[0].x, minPillX, maxPillX);
    let chosenY = clampVal(rawCandidates[0].y, minPillY, maxPillY);
    let foundClean = false;
    let bestPenalty = Infinity;

    for (const cand of rawCandidates) {
      const px = clampVal(cand.x, minPillX, maxPillX);
      const py = clampVal(cand.y, minPillY, maxPillY);
      const box: Day40Rect = { x1: px, y1: py, x2: px + pillW, y2: py + pillH };
      const hasHit = occupied.some((ob) => rectsOverlap(box, ob, 4));
      if (!hasHit) {
        chosenX = px;
        chosenY = py;
        foundClean = true;
        break;
      }
      const pen = occupied.reduce((sum, ob) => sum + overlapArea(box, ob, 4), 0);
      if (pen < bestPenalty) {
        bestPenalty = pen;
        chosenX = px;
        chosenY = py;
      }
    }

    if (!foundClean) {
      // 极端挤占下的扫描兜底：在图区上半部按步长扫出零重叠位
      const stepX = Math.max(12, Math.floor(pillW / 3));
      const scanYs = [minPillY + 1, minPillY + pillH + 6, maxPillY - 1];
      outer: for (const sy of scanYs) {
        const py = clampVal(sy, minPillY, maxPillY);
        for (let sx = minPillX; sx <= maxPillX; sx += stepX) {
          const box: Day40Rect = { x1: sx, y1: py, x2: sx + pillW, y2: py + pillH };
          if (!occupied.some((ob) => rectsOverlap(box, ob, 4))) {
            chosenX = sx;
            chosenY = py;
            break outer;
          }
        }
      }
    }

    const box: Day40Rect = {
      x1: chosenX,
      y1: chosenY,
      x2: chosenX + pillW,
      y2: chosenY + pillH,
    };
    occupied.push(box);

    const isAbove = chosenY + pillH <= cy - 3;
    const isBelow = chosenY >= cy + 3;
    let leaderX1 = cx;
    let leaderY1 = cy;
    let leaderX2 = clampVal(cx, chosenX + 12, chosenX + pillW - 12);
    let leaderY2 = chosenY + pillH / 2;

    if (isAbove) {
      leaderY1 = cy - 4.2;
      leaderY2 = chosenY + pillH;
    } else if (isBelow) {
      leaderY1 = cy + 4.2;
      leaderY2 = chosenY;
    } else if (chosenX >= cx) {
      leaderX1 = cx + 4.2;
      leaderX2 = chosenX;
    } else {
      leaderX1 = cx - 4.2;
      leaderX2 = chosenX + pillW;
    }

    drops.push({
      idx: c.idx,
      cx,
      cy,
      pillX: chosenX,
      pillY: chosenY,
      pillW,
      pillH,
      leaderX1,
      leaderY1,
      leaderX2,
      leaderY2,
      label: c.label,
      accent: c.accent,
      box,
    });
  }

  return {
    peak: { x: maxX, y: maxY, labelX: peakLabelX, labelY: peakLabelY, box: peakBox, dotGuardBox: peakDotGuardBox },
    valley: { x: minX, y: minY, labelX: valleyLabelX, labelY: valleyLabelY, box: valleyBox, dotGuardBox: valleyDotGuardBox },
    drops,
  };
}

/**
 * X 轴「今天」双态胶囊 + 未来选中日气泡 + 常规刻度防擦边裁决：
 * - 非紧凑态下标 0 由「今天」胶囊替代；
 * - 滑走查看未来日时，选中日气泡右侧紧贴保护今天胶囊不擦边，并用精确 X 区间隐藏被遮挡的常规日期刻度。
 */
export function computeDay40XAxisLayout(params: {
  daysLength: number;
  selectedIdx: number;
  xTickIndices: ReadonlyArray<number>;
  metrics: Day40PlotMetrics;
  fullscreen: boolean;
  compact: boolean;
}): Day40XAxisLayout {
  const { daysLength, selectedIdx, xTickIndices, metrics, fullscreen, compact } = params;
  const tickBoxMap: Record<number, Day40Rect> = {};

  if (!Number.isFinite(daysLength) || daysLength <= 0) {
    return { todayPill: null, selectedPill: null, visibleTickIndices: [], tickBoxMap };
  }

  const n = Math.floor(daysLength);
  const safeIdx = clampVal(Math.round(selectedIdx), 0, n - 1);

  if (compact) {
    const visible: number[] = [];
    for (const ti of xTickIndices) {
      if (Number.isInteger(ti) && ti >= 0 && ti < n) {
        visible.push(ti);
      }
    }
    return { todayPill: null, selectedPill: null, visibleTickIndices: visible, tickBoxMap };
  }

  const todayX = day40XOf(0, n, metrics);
  const capW = fullscreen ? 38 : 34;
  const capH = fullscreen ? 18 : 16.5;
  const capX = Math.max(metrics.padL - 4, todayX - capW / 2);
  const capY = metrics.H - capH - 1;
  const todayPill: Day40AxisPill = {
    idx: 0,
    x: capX,
    y: capY,
    width: capW,
    height: capH,
    cx: capX + capW / 2,
    cy: capY + capH * 0.72,
    isTodaySelected: safeIdx === 0,
    box: { x1: capX, y1: capY, x2: capX + capW, y2: capY + capH },
  };

  let selectedPill: Day40AxisPill | null = null;
  if (safeIdx > 0) {
    const selX = day40XOf(safeIdx, n, metrics);
    const bw = fullscreen ? 46 : 41;
    const bh = fullscreen ? 18 : 16.5;
    const minBx = todayPill.x + todayPill.width + 5;
    const maxBx = Math.max(minBx, metrics.W - metrics.padR - bw);
    const bx = clampVal(selX - bw / 2, minBx, maxBx);
    const by = metrics.H - bh - 1;
    selectedPill = {
      idx: safeIdx,
      x: bx,
      y: by,
      width: bw,
      height: bh,
      cx: bx + bw / 2,
      cy: by + bh * 0.73,
      box: { x1: bx, y1: by, x2: bx + bw, y2: by + bh },
    };
  }

  const tickHalfW = fullscreen ? 19 : 16;
  const tickY1 = metrics.H - 16;
  const tickY2 = metrics.H;
  const visibleTickIndices: number[] = [];

  for (const ti of xTickIndices) {
    if (!Number.isInteger(ti) || ti <= 0 || ti >= n) continue;
    const tx = day40XOf(ti, n, metrics);
    const isLast = ti === n - 1;
    const tickBox: Day40Rect = {
      x1: isLast ? tx - tickHalfW * 2 : tx - tickHalfW,
      y1: tickY1,
      x2: isLast ? tx : tx + tickHalfW,
      y2: tickY2,
    };
    tickBoxMap[ti] = tickBox;

    if (rectsOverlap(tickBox, todayPill.box, 4)) continue;
    if (selectedPill && rectsOverlap(tickBox, selectedPill.box, 4)) continue;
    visibleTickIndices.push(ti);
  }

  return { todayPill, selectedPill, visibleTickIndices, tickBoxMap };
}
