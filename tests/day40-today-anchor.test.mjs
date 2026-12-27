import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = process.env.HEGUANG_TEST_DIST;
if (!DIST) {
  throw new Error('HEGUANG_TEST_DIST missing — please run via `npm test`');
}

const layoutPath = path.join(DIST, 'utils', 'day40AnchorLayout.js');
const safetyMod = await import(pathToFileURL(path.join(DIST, 'utils', 'day40ChartSafety.js')).href);

function boxesOverlap(a, b, pad = 0) {
  return !(a.x2 + pad <= b.x1 || a.x1 - pad >= b.x2 || a.y2 + pad <= b.y1 || a.y1 - pad >= b.y2);
}

function makeCoolingValleySeries(len = 40) {
  return Array.from({ length: len }, (_, idx) => {
    // 构造第 6 天（idx=5）为强降温终点且同时为全期低温谷值（-2°），复现真机叠字场景
    let tmax = 12 + (idx % 4);
    let tmin = 4 + (idx % 3);
    if (idx === 0) { tmax = 11; tmin = 3; }
    else if (idx === 1) { tmax = 12; tmin = 4; }
    else if (idx === 4) { tmax = 8; tmin = 0; }
    else if (idx === 5) { tmax = 6; tmin = -2; }
    else if (idx === 6) { tmax = 7; tmin = -1; }
    else if (idx === 33) { tmax = 18; tmin = 9; }
    const tmean = Number(((tmax + tmin) / 2).toFixed(1));
    return {
      idx,
      tmax,
      tmin,
      tmean,
      p10: tmin - 1.5,
      p90: tmax + 1.5,
    };
  });
}

test('A1: 方案 B 深松青釉双主题语义令牌与组件接入契约完整', () => {
  assert.equal(fs.existsSync(layoutPath), true, 'src/utils/day40AnchorLayout.ts 必须存在并纳入单测编译入口');

  const themeCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'theme.css'), 'utf8');
  // 宣纸浅色方案 B 深松青釉精确值
  assert.match(themeCss, /--day40-today-main:\s*#1e5c5e/i);
  assert.match(themeCss, /--day40-today-soft:\s*#e8f2f2/i);
  assert.match(themeCss, /--day40-today-border:\s*#b5d3d4/i);
  assert.match(themeCss, /--day40-today-on-solid:\s*#ffffff/i);
  // 玄砚暗夜方案 B 汝窑青釉精确值
  assert.match(themeCss, /--day40-today-main:\s*#7cc0bc/i);
  assert.match(themeCss, /--day40-today-soft:\s*rgba\(\s*124\s*,\s*192\s*,\s*188\s*,\s*0\.18\s*\)/i);
  assert.match(themeCss, /--day40-today-border:\s*rgba\(\s*124\s*,\s*192\s*,\s*188\s*,\s*0\.45\s*\)/i);
  assert.match(themeCss, /--day40-today-on-solid:\s*#10181e/i);

  const chartSrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'day40', 'Day40Chart.tsx'), 'utf8');
  assert.match(chartSrc, /--day40-today-main/, 'Day40Chart.tsx 必须消费 --day40-today-main 令牌');
  assert.match(chartSrc, /paintOrder:\s*['"]stroke['"]/, 'Day40Chart.tsx 峰/谷文字必须开启 paint-order: stroke 护字光晕');
  assert.match(chartSrc, /buildDay40XTickIndices/, 'Day40Chart.tsx 必须继续保留 buildDay40XTickIndices 防御');

  const modalSrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'day40', 'Day40FullscreenModal.tsx'), 'utf8');
  assert.match(modalSrc, /--day40-today-main/, 'Day40FullscreenModal.tsx 顶栏读数胶囊选中今天时必须带今天微徽章');
});

test('A2: plotPadLeft 坐标系正反算严格一致且拉开首列呼吸感', async () => {
  const layout = await import(pathToFileURL(layoutPath).href);

  for (const fullscreen of [false, true]) {
    const metrics = layout.computeDay40PlotMetrics({ fullscreen, compact: false, showRainTrack: true });
    assert.equal(metrics.plotPadLeft, fullscreen ? 16 : 11, '标准态 plotPadLeft 必须为 11px，全屏态必须为 16px');
    assert.equal(metrics.plotStartX, metrics.padL + metrics.plotPadLeft);

    const n = 40;
    const x0 = layout.day40XOf(0, n, metrics);
    const xLast = layout.day40XOf(n - 1, n, metrics);
    assert.equal(x0, metrics.padL + metrics.plotPadLeft, '第 1 天横坐标必须右移 plotPadLeft 与左边界拉开呼吸距');
    assert.ok(xLast < metrics.W - metrics.padR, '末日横坐标应保留右侧安全边距');

    for (let i = 0; i < n; i += 1) {
      const xi = layout.day40XOf(i, n, metrics);
      assert.equal(Number.isFinite(xi), true);
      assert.equal(layout.pickDay40IndexFromSvgX(xi, n, metrics), i, `反算下标必须精准命中 idx=${i}`);
    }

    // 超出左右边界钳制
    assert.equal(layout.pickDay40IndexFromSvgX(0, n, metrics), 0);
    assert.equal(layout.pickDay40IndexFromSvgX(metrics.padL, n, metrics), 0);
    assert.equal(layout.pickDay40IndexFromSvgX(metrics.W, n, metrics), n - 1);
  }
});

test('A3: 降温胶囊与谷值标注/谷值圆点 2D 碰撞盒零重叠', async () => {
  const layout = await import(pathToFileURL(layoutPath).href);
  const days = makeCoolingValleySeries(40);
  const maxIdx = 33;
  const minIdx = 5;

  for (const fullscreen of [false, true]) {
    const metrics = layout.computeDay40PlotMetrics({ fullscreen, compact: false, showRainTrack: true });
    const maxT = 20;
    const minT = -4;
    const yOf = (t) => metrics.padT + ((maxT - t) / (maxT - minT)) * metrics.tempH;

    const dropCallouts = [
      { idx: 5, temp: days[5].tmean, label: '降6°→2°', accent: '#2B6787' },
      { idx: 15, temp: days[15].tmean, label: '转折 8°', accent: '#4F6C82' },
    ];

    const res = layout.computeDay40CalloutLayout({
      days,
      dropCallouts,
      maxIdx,
      minIdx,
      maxTemp: days[maxIdx].tmax,
      minTemp: days[minIdx].tmin,
      metrics,
      yOf,
      fullscreen,
    });

    assert.equal(res.drops.length, 2, '两个标注均应生成有效布局');
    for (const drop of res.drops) {
      assert.equal(
        boxesOverlap(drop.box, res.valley.box, 2),
        false,
        `降温胶囊(${drop.label}) 不得与谷值文本重叠: ${JSON.stringify(drop.box)} vs ${JSON.stringify(res.valley.box)}`
      );
      assert.equal(
        boxesOverlap(drop.box, res.valley.dotGuardBox, 1),
        false,
        `降温胶囊(${drop.label}) 不得遮挡谷值圆点: ${JSON.stringify(drop.box)} vs ${JSON.stringify(res.valley.dotGuardBox)}`
      );
      assert.equal(
        boxesOverlap(drop.box, res.peak.box, 2),
        false,
        `降温胶囊(${drop.label}) 不得与峰值文本重叠`
      );
      // 所有坐标均在图区合法范围内且无 NaN
      assert.ok(Number.isFinite(drop.pillX) && Number.isFinite(drop.pillY));
      assert.ok(drop.pillX >= metrics.padL && drop.pillX + drop.pillW <= metrics.W - metrics.padR + 1);
      assert.ok(drop.pillY >= metrics.padT && drop.pillY + drop.pillH <= metrics.baseLineY + 1);
    }
    // 多个降温/转折胶囊彼此亦不得重叠
    assert.equal(boxesOverlap(res.drops[0].box, res.drops[1].box, 2), false, '多个降温胶囊间不得重叠');
  }
});

test('A4: 选中未来日 X 轴日期气泡对被遮常规刻度精确碰撞隐藏且不与今天胶囊擦边', async () => {
  const layout = await import(pathToFileURL(layoutPath).href);

  for (const fullscreen of [false, true]) {
    const metrics = layout.computeDay40PlotMetrics({ fullscreen, compact: false, showRainTrack: true });
    const ticks = safetyMod.buildDay40XTickIndices(40, fullscreen);

    // 1) 选中今天（idx=0）：无独立选中气泡，常规刻度保留除 0 外的全部日期
    const atToday = layout.computeDay40XAxisLayout({
      daysLength: 40,
      selectedIdx: 0,
      xTickIndices: ticks,
      metrics,
      fullscreen,
      compact: false,
    });
    assert.ok(atToday.todayPill, '选中今天时应生成今天胶囊');
    assert.equal(atToday.todayPill.isTodaySelected, true);
    assert.equal(atToday.selectedPill, null, '选中今天时不重复生成未来选中日气泡');
    assert.equal(atToday.visibleTickIndices.includes(0), false, '首刻度由今天胶囊替代，不再绘制灰日期');

    // 2) 滑到第 10 天（idx=9，正好命中竖屏常规刻度 9）：常规刻度 9 必须被隐藏防擦边
    const atTick9 = layout.computeDay40XAxisLayout({
      daysLength: 40,
      selectedIdx: 9,
      xTickIndices: ticks,
      metrics,
      fullscreen,
      compact: false,
    });
    assert.equal(atTick9.todayPill.isTodaySelected, false);
    assert.ok(atTick9.selectedPill, '滑走后应生成选中日气泡');
    assert.equal(
      boxesOverlap(atTick9.todayPill.box, atTick9.selectedPill.box, 2),
      false,
      '今天胶囊与选中日气泡绝不得重叠'
    );
    if (!fullscreen) {
      assert.equal(atTick9.visibleTickIndices.includes(9), false, '被选中日气泡遮挡的常规刻度 9 必须隐藏');
    }

    // 3) 滑到全期任意一天（idx=1..39），所有保留的常规刻度边界盒均不得与今天胶囊或选中日气泡重叠
    for (let sel = 1; sel < 40; sel += 1) {
      const axis = layout.computeDay40XAxisLayout({
        daysLength: 40,
        selectedIdx: sel,
        xTickIndices: ticks,
        metrics,
        fullscreen,
        compact: false,
      });
      assert.ok(axis.selectedPill);
      assert.equal(
        boxesOverlap(axis.todayPill.box, axis.selectedPill.box, 1),
        false,
        `sel=${sel} 时今天胶囊与选中日气泡不得擦边`
      );
      for (const ti of axis.visibleTickIndices) {
        const tickBox = axis.tickBoxMap[ti];
        assert.equal(
          boxesOverlap(tickBox, axis.selectedPill.box, 1),
          false,
          `sel=${sel} 时常规刻度 ${ti} 与选中日气泡不得重叠`
        );
        assert.equal(
          boxesOverlap(tickBox, axis.todayPill.box, 1),
          false,
          `sel=${sel} 时常规刻度 ${ti} 与今天胶囊不得重叠`
        );
      }
    }
  }
});

test('A5: 短数组与边界长度（0 / 1 / 5 / 28 / 40）全函数不越界且零 NaN', async () => {
  const layout = await import(pathToFileURL(layoutPath).href);
  const lengths = [0, 1, 5, 28, 40];

  for (const fullscreen of [false, true]) {
    const metrics = layout.computeDay40PlotMetrics({ fullscreen, compact: false, showRainTrack: true });
    const yOf = (t) => metrics.padT + ((20 - t) / 24) * metrics.tempH;

    for (const len of lengths) {
      const days = makeCoolingValleySeries(len);
      const ticks = safetyMod.buildDay40XTickIndices(len, fullscreen);

      // 坐标映射与反算无 NaN
      for (let i = 0; i < Math.max(1, len); i += 1) {
        const x = layout.day40XOf(i, len, metrics);
        assert.equal(Number.isFinite(x), true, `len=${len} i=${i} xOf 必须有限`);
        const picked = layout.pickDay40IndexFromSvgX(x, len, metrics);
        assert.equal(Number.isInteger(picked), true);
        if (len > 0) {
          assert.ok(picked >= 0 && picked < len, `len=${len} picked=${picked} 越界`);
        } else {
          assert.equal(picked, 0);
        }
      }

      // X 轴布局安全
      const axis = layout.computeDay40XAxisLayout({
        daysLength: len,
        selectedIdx: Math.min(2, Math.max(0, len - 1)),
        xTickIndices: ticks,
        metrics,
        fullscreen,
        compact: false,
      });
      if (len === 0) {
        assert.equal(axis.todayPill, null);
        assert.equal(axis.selectedPill, null);
        assert.deepEqual(axis.visibleTickIndices, []);
      } else {
        assert.ok(axis.todayPill);
        assert.ok(Number.isFinite(axis.todayPill.x) && Number.isFinite(axis.todayPill.y));
        for (const ti of axis.visibleTickIndices) {
          assert.ok(ti >= 0 && ti < len, `len=${len} visible tick ${ti} 越界`);
        }
      }

      // 碰撞避让安全（含刻意塞入越界 dropCallout 验证容错）
      const calloutRes = layout.computeDay40CalloutLayout({
        days,
        dropCallouts: [{ idx: 99, temp: 5, label: '越界测试', accent: '#2B6787' }],
        maxIdx: Math.min(3, Math.max(0, len - 1)),
        minIdx: 0,
        maxTemp: len > 0 ? days[Math.min(3, len - 1)].tmax : 10,
        minTemp: len > 0 ? days[0].tmin : 0,
        metrics,
        yOf,
        fullscreen,
      });
      assert.deepEqual(calloutRes.drops, [], '越界 dropCallout 必须安全忽略');
      assert.equal(Number.isFinite(calloutRes.peak.labelX), true);
      assert.equal(Number.isFinite(calloutRes.valley.labelY), true);
    }
  }
});
