import { Solar } from 'lunar-javascript';
import { getCnHolidayEntry, type CnHolidayEntry } from '../data/cnHolidays';
import { getDailyCalendarTheme, type DailyCalendarTheme } from '../data/dailyCalendarCatalog';
import { getSolarTermSpec, type SolarTermSpec } from '../data/solarTermsCatalog';

const WEEKDAY_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const WEEKDAY_FULL_ZH = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] as const;

function getWeekOfYear(year: number, month: number, day: number): number {
  const cur = new Date(year, month - 1, day);
  const start = new Date(year, 0, 1);
  const diffDays = Math.floor((cur.getTime() - start.getTime()) / 86400000);
  return Math.floor((diffDays + start.getDay()) / 7) + 1;
}

/**
 * 本地时区 YYYY-MM-DD（严禁使用 toISOString() 导致 UTC 跨天错位）
 */
export function formatLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(dateKey: string): { year: number; month: number; day: number } {
  const [y, m, d] = dateKey.split('-').map((n) => Number(n));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
  }
  return { year: y, month: m, day: d };
}

export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const { year, month, day } = parseDateKey(dateKey);
  const dt = new Date(year, month - 1, day + deltaDays);
  return formatLocalDateKey(dt);
}

export interface MonthDayCell {
  dateKey: string;
  year: number;
  month: number;
  day: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
  lunarDay: number; // 1..30
  lunarShort: string; // 节气 / 农历初一月份 / 农历初几
  lunarKind: 'term' | 'first' | 'normal';
  holiday: CnHolidayEntry | null;
}

export interface MonthCalendarGrid {
  year: number;
  month: number;
  cells: MonthDayCell[];
}

export interface ShichenItem {
  zhi: string; // 子、丑...
  range: string; // 23-01...
  luck: '吉' | '凶';
  tianShen: string;
}

export interface AlmanacDayDetail {
  dateKey: string;
  year: number;
  month: number;
  day: number;
  weekdayLabel: string;
  weekdayFull: string; // 如 "星期五"
  weekOfYear: number; // 当年第几周
  xingZuo: string; // 如 "射手座"
  lunarDay: number; // 1..30
  lunarMonthText: string; // 如 "十月" / "闰六月"
  lunarDayText: string; // 如 "廿四"
  lunarFullText: string; // 如 "十月廿四"
  ganZhiYear: string; // 如 "丙午年"
  ganZhiMonth: string; // 如 "己亥月"
  ganZhiDay: string; // 如 "癸未日"
  zodiac: string; // 生肖
  jieQi: string; // 当日节气，非节气日为空
  jieQiTime: string; // 当日精确交节时分（如 "04:50"），非节气日为空
  solarTerm: SolarTermSpec | null; // 当日为 24 节气正日时的专属视觉与文化配置
  currentTerm: string; // 所处当前节气（用于画历题跋）
  wuHou: string; // 七十二候物候
  zhiXing: string; // 十二建除，如 "成"
  tianShen: string; // 值神，如 "司命" / "白虎"
  tianShenType: string; // "黄道" | "黑道"
  tianShenLuck: string; // "吉" | "凶"
  chongSha: string; // 如 "冲马(丙午)煞南"
  taiShen: string; // 胎神占方
  pengZu: string; // 彭祖百忌
  xingXiu: string; // 二十八星宿，如 "鬼金羊(凶)"
  caiShen: string; // 财神方位
  xiShen: string; // 喜神方位
  fuShen: string; // 福神方位
  yi: string[];
  ji: string[];
  holiday: CnHolidayEntry | null;
  festivals: string[];
  shichen: ShichenItem[];
  theme: DailyCalendarTheme;
}

const SHICHEN_RANGES = [
  '23-01',
  '01-03',
  '03-05',
  '05-07',
  '07-09',
  '09-11',
  '11-13',
  '13-15',
  '15-17',
  '17-19',
  '19-21',
  '21-23',
] as const;

function buildCell(year: number, month: number, day: number, inCurrentMonth: boolean, todayKey: string): MonthDayCell {
  const solar = Solar.fromYmd(year, month, day);
  const lunar = solar.getLunar();
  const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const week = solar.getWeek(); // 0=Sun..6=Sat
  const jieQi = lunar.getJieQi() || '';
  const lunarDay = Math.max(1, Math.min(30, lunar.getDay()));

  let lunarShort = lunar.getDayInChinese();
  let lunarKind: 'term' | 'first' | 'normal' = 'normal';
  if (jieQi) {
    lunarShort = jieQi;
    lunarKind = 'term';
  } else if (lunarDay === 1) {
    const mStr = lunar.getMonthInChinese();
    lunarShort = mStr.length >= 2 ? `${mStr}月` : `${mStr}月初一`;
    if (lunarShort.length > 4) lunarShort = `${mStr}月`;
    lunarKind = 'first';
  }

  return {
    dateKey,
    year,
    month,
    day,
    inCurrentMonth,
    isToday: dateKey === todayKey,
    isWeekend: week === 0 || week === 6,
    lunarDay,
    lunarShort,
    lunarKind,
    holiday: getCnHolidayEntry(dateKey),
  };
}

export function getMonthCalendar(year: number, month: number, todayKey: string = formatLocalDateKey()): MonthCalendarGrid {
  const firstSolar = Solar.fromYmd(year, month, 1);
  const leading = firstSolar.getWeek(); // 0=Sunday
  const daysInMonth = new Date(year, month, 0).getDate();

  const prevMonthDate = new Date(year, month - 1, 0);
  const prevYear = prevMonthDate.getFullYear();
  const prevMonth = prevMonthDate.getMonth() + 1;
  const prevDays = prevMonthDate.getDate();

  const nextMonthDate = new Date(year, month, 1);
  const nextYear = nextMonthDate.getFullYear();
  const nextMonth = nextMonthDate.getMonth() + 1;

  const cells: MonthDayCell[] = [];

  for (let i = leading - 1; i >= 0; i--) {
    cells.push(buildCell(prevYear, prevMonth, prevDays - i, false, todayKey));
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(buildCell(year, month, d, true, todayKey));
  }
  const totalSlots = cells.length <= 35 ? 35 : 42;
  let nextDay = 1;
  while (cells.length < totalSlots) {
    cells.push(buildCell(nextYear, nextMonth, nextDay++, false, todayKey));
  }

  return { year, month, cells };
}

export function getAlmanacDetail(dateKey: string): AlmanacDayDetail {
  const { year, month, day } = parseDateKey(dateKey);
  const solar = Solar.fromYmd(year, month, day);
  const lunar = solar.getLunar();

  const lunarDay = Math.max(1, Math.min(30, lunar.getDay()));
  const lunarMonthText = `${lunar.getMonthInChinese()}月`;
  const lunarDayText = lunar.getDayInChinese();
  const jieQi = lunar.getJieQi() || '';
  const currentJieQiObj = jieQi ? lunar.getCurrentJieQi() : null;
  const exactHms = currentJieQiObj?.getSolar?.().toYmdHms?.() || '';
  const jieQiTime = exactHms.length >= 16 ? exactHms.slice(11, 16) : '';
  const solarTerm = jieQi ? getSolarTermSpec(jieQi) : null;
  const prevJieQi = lunar.getPrevJieQi(true)?.getName() || '';
  const currentTerm = jieQi || prevJieQi || '时和';
  const wuHou = lunar.getWuHou() || '';

  const rawYi: string[] = (lunar.getDayYi() || []).filter((x: string) => x && x !== '无');
  const rawJi: string[] = (lunar.getDayJi() || []).filter((x: string) => x && x !== '无');

  const festivals: string[] = [
    ...(lunar.getFestivals() || []),
    ...(solar.getFestivals() || []),
  ].slice(0, 2);

  const rawTimes = lunar.getTimes() || [];
  // lunar.getTimes() returns 13 items (0=早子, 1..11=丑..亥, 12=晚子); take 0..11 for 12 时辰
  const shichen: ShichenItem[] = rawTimes.slice(0, 12).map((t, idx) => ({
    zhi: t.getZhi(),
    range: SHICHEN_RANGES[idx] ?? '',
    luck: t.getTianShenLuck() === '吉' ? '吉' : '凶',
    tianShen: t.getTianShen(),
  }));

  const weekIdx = solar.getWeek();
  const xingZuoRaw = solar.getXingZuo() || '';
  const xingZuo = xingZuoRaw ? `${xingZuoRaw}座` : '';
  const tianShen = lunar.getDayTianShen() || '';
  const tianShenType = lunar.getDayTianShenType() || '';
  const tianShenLuck = lunar.getDayTianShenLuck() || '';
  const chongDesc = lunar.getDayChongDesc() || '';
  const sha = lunar.getDaySha() || '';
  const chongSha = chongDesc ? `冲${chongDesc}${sha ? `煞${sha}` : ''}` : '';
  const taiShen = lunar.getDayPositionTai() || '';
  const pzGan = lunar.getPengZuGan() || '';
  const pzZhi = lunar.getPengZuZhi() || '';
  const pengZu = [pzGan, pzZhi].filter(Boolean).join(' · ');
  const xiuName = `${lunar.getXiu() || ''}${lunar.getZheng() || ''}${lunar.getAnimal() || ''}`;
  const xiuLuck = lunar.getXiuLuck() || '';
  const xingXiu = xiuName ? `${xiuName}${xiuLuck ? `(${xiuLuck})` : ''}` : '';

  return {
    dateKey,
    year,
    month,
    day,
    weekdayLabel: WEEKDAY_ZH[weekIdx] ?? '周一',
    weekdayFull: WEEKDAY_FULL_ZH[weekIdx] ?? '星期一',
    weekOfYear: getWeekOfYear(year, month, day),
    xingZuo,
    lunarDay,
    lunarMonthText,
    lunarDayText,
    lunarFullText: `${lunarMonthText}${lunarDayText}`,
    ganZhiYear: `${lunar.getYearInGanZhi()}年`,
    ganZhiMonth: `${lunar.getMonthInGanZhi()}月`,
    ganZhiDay: `${lunar.getDayInGanZhi()}日`,
    zodiac: lunar.getYearShengXiao(),
    jieQi,
    jieQiTime,
    solarTerm,
    currentTerm,
    wuHou,
    zhiXing: lunar.getZhiXing() || '平',
    tianShen,
    tianShenType,
    tianShenLuck,
    chongSha,
    taiShen,
    pengZu,
    xingXiu,
    caiShen: lunar.getDayPositionCaiDesc() || '正东',
    xiShen: lunar.getDayPositionXiDesc() || '东南',
    fuShen: lunar.getDayPositionFuDesc() || '正北',
    yi: rawYi.length > 0 ? rawYi : ['静养', '读书', '纳福'],
    ji: rawJi.length > 0 ? rawJi : ['急躁', '过度劳累'],
    holiday: getCnHolidayEntry(dateKey),
    festivals,
    shichen,
    theme: getDailyCalendarTheme(lunarDay),
  };
}
