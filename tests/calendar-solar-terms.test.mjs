import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCompiledService } from './helpers.mjs';

const calendarEngine = await loadCompiledService('services/calendarEngine.js');
const solarCatalog = await loadCompiledService('data/solarTermsCatalog.js');

const {
  formatLocalDateKey,
  parseDateKey,
  shiftLocalDateKey,
  getMonthCalendar,
  getAlmanacDetail,
} = calendarEngine;
const { SOLAR_TERMS_CATALOG, getSolarTermSpec } = solarCatalog;

test('24 节气目录完整性与别名归一', () => {
  assert.equal(SOLAR_TERMS_CATALOG.length, 24);
  const names = SOLAR_TERMS_CATALOG.map((t) => t.name);
  assert.equal(new Set(names).size, 24);
  assert.deepEqual(SOLAR_TERMS_CATALOG.map((t) => t.order), Array.from({ length: 24 }, (_, i) => i + 1));
  assert.equal(SOLAR_TERMS_CATALOG.filter((t) => t.season === 'spring').length, 6);
  assert.equal(SOLAR_TERMS_CATALOG.filter((t) => t.season === 'summer').length, 6);
  assert.equal(SOLAR_TERMS_CATALOG.filter((t) => t.season === 'autumn').length, 6);
  assert.equal(SOLAR_TERMS_CATALOG.filter((t) => t.season === 'winter').length, 6);
  assert.equal(new Set(SOLAR_TERMS_CATALOG.map((t) => t.slug)).size, 24);

  assert.equal(getSolarTermSpec('立春')?.order, 1);
  assert.equal(getSolarTermSpec('冬至')?.order, 22);
  assert.equal(getSolarTermSpec('穀雨')?.name, '谷雨');
  assert.equal(getSolarTermSpec('驚蟄')?.name, '惊蛰');
  assert.equal(getSolarTermSpec(' 大寒 ')?.order, 24);
  assert.equal(getSolarTermSpec(''), null);
  assert.equal(getSolarTermSpec(null), null);
  assert.equal(getSolarTermSpec('不存在'), null);
});

test('本地日期键工具: 禁止 UTC 跨天偏移与日期平移', () => {
  assert.equal(formatLocalDateKey(new Date(2026, 11, 5, 23, 59, 59)), '2026-12-05');
  assert.equal(formatLocalDateKey(new Date(2026, 0, 1, 0, 0, 0)), '2026-01-01');
  assert.equal(shiftLocalDateKey('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftLocalDateKey('2026-03-01', -1), '2026-02-28');
  assert.deepEqual(parseDateKey('2026-12-07'), { year: 2026, month: 12, day: 7 });
  const fallback = parseDateKey('invalid');
  assert.equal(Number.isFinite(fallback.year), true);
  assert.equal(Number.isFinite(fallback.month), true);
  assert.equal(Number.isFinite(fallback.day), true);
});

test('getMonthCalendar: 月历网格连续、节气日/农历初一切换与今日标记', () => {
  const grid = getMonthCalendar(2026, 12, '2026-12-07');
  assert.equal(grid.year, 2026);
  assert.equal(grid.month, 12);
  assert.ok(grid.cells.length === 35 || grid.cells.length === 42);
  assert.equal(grid.cells.length % 7, 0);

  for (let i = 1; i < grid.cells.length; i++) {
    assert.equal(grid.cells[i].dateKey, shiftLocalDateKey(grid.cells[i - 1].dateKey, 1));
  }
  const firstIdx = grid.cells.findIndex((c) => c.dateKey === '2026-12-01');
  assert.equal(grid.cells[firstIdx].inCurrentMonth, true);
  assert.equal(grid.cells[firstIdx - 1].inCurrentMonth, false);

  const daxue = grid.cells.find((c) => c.dateKey === '2026-12-07');
  assert.equal(daxue.lunarKind, 'term');
  assert.equal(daxue.lunarShort, '大雪');
  assert.equal(daxue.isToday, true);
  assert.equal(daxue.isWeekend, false);

  const dongzhi = grid.cells.find((c) => c.dateKey === '2026-12-22');
  assert.equal(dongzhi.lunarKind, 'term');
  assert.equal(dongzhi.lunarShort, '冬至');

  const normal = grid.cells.find((c) => c.dateKey === '2026-12-21');
  assert.equal(normal.lunarKind, 'normal');
  assert.notEqual(normal.lunarShort, '冬至');
});

test('getAlmanacDetail: 交节正日与普通日切换、精确交节时间与农历干支', () => {
  const daxue = getAlmanacDetail('2026-12-07');
  assert.equal(daxue.jieQi, '大雪');
  assert.equal(daxue.jieQiTime, '10:52');
  assert.equal(daxue.solarTerm?.name, '大雪');
  assert.equal(daxue.solarTerm?.order, 21);
  assert.equal(daxue.currentTerm, '大雪');
  assert.equal(daxue.lunarMonthText, '十月');
  assert.equal(daxue.lunarDayText, '廿九');
  assert.equal(daxue.ganZhiYear, '丙午年');
  assert.equal(daxue.ganZhiDay, '乙卯日');
  assert.equal(daxue.zodiac, '马');
  assert.equal(daxue.weekdayLabel, '周一');
  assert.equal(daxue.weekdayFull, '星期一');
  assert.ok(daxue.wuHou.length > 0);
  assert.equal(daxue.shichen.length, 12);
  assert.equal(daxue.shichen[0].range, '23-01');
  assert.equal(daxue.shichen[11].range, '21-23');
  assert.ok(daxue.theme);

  const before = getAlmanacDetail('2026-12-21');
  assert.equal(before.jieQi, '');
  assert.equal(before.jieQiTime, '');
  assert.equal(before.solarTerm, null);
  assert.equal(before.currentTerm, '大雪');

  const dongzhi = getAlmanacDetail('2026-12-22');
  assert.equal(dongzhi.jieQi, '冬至');
  assert.equal(dongzhi.jieQiTime, '04:50');
  assert.equal(dongzhi.solarTerm?.name, '冬至');
  assert.equal(dongzhi.currentTerm, '冬至');
});

test('立春交节边界: 2026-02-03 普通日 / 2026-02-04 立春 04:02', () => {
  const before = getAlmanacDetail('2026-02-03');
  assert.equal(before.jieQi, '');
  assert.equal(before.solarTerm, null);
  assert.equal(before.currentTerm, '大寒');

  const lichun = getAlmanacDetail('2026-02-04');
  assert.equal(lichun.jieQi, '立春');
  assert.equal(lichun.jieQiTime, '04:02');
  assert.equal(lichun.solarTerm?.name, '立春');
  assert.equal(lichun.solarTerm?.season, 'spring');
  assert.equal(lichun.ganZhiYear, '乙巳年');
});

test('全年 24 节气扫描: 2026 年 12 个月历恰好命中全部 24 节气且正日配置齐全', () => {
  const catalogNames = new Set(SOLAR_TERMS_CATALOG.map((t) => t.name));
  const found = [];
  for (let month = 1; month <= 12; month++) {
    const grid = getMonthCalendar(2026, month, '2026-01-01');
    for (const cell of grid.cells) {
      if (!cell.inCurrentMonth || cell.lunarKind !== 'term') continue;
      found.push(cell);
    }
  }
  assert.equal(found.length, 24);
  assert.deepEqual(new Set(found.map((c) => c.lunarShort)), catalogNames);
  for (const cell of found) {
    const detail = getAlmanacDetail(cell.dateKey);
    assert.equal(detail.jieQi, cell.lunarShort);
    assert.equal(detail.solarTerm?.name, cell.lunarShort);
    assert.match(detail.jieQiTime, /^\d{2}:\d{2}$/);
  }
});
