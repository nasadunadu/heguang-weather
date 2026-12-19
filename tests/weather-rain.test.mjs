import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCompiledService } from './helpers.mjs';

const weatherEvents = await loadCompiledService('services/weatherEvents.js');
const fusionEngine = await loadCompiledService('services/fusionEngine.js');
const weatherApi = await loadCompiledService('services/weatherApi.js');
const formatUtils = await loadCompiledService('utils/format.js');

const {
  evaluateMinutelyRainBand,
  detectImpendingRain,
  isHourlyRainPoint,
  detectAccurateCoolingEvents,
  detectUpcomingWeatherChanges,
} = weatherEvents;
const { isRainWmoCode, reconcileMinutelyToHourly, reconcileDailyWithHourly, buildDaily40WithAnchoring } = fusionEngine;
const {
  resolveSurfaceWeatherCode,
  buildNowHourlyPoint,
  getPreviousDateStr,
  isBundleAlignedToToday,
  isBundleFresh,
  realignBundleDatesToToday,
} = weatherApi;
const { getRelativeDayLabel, getTodayYmdInTz, shiftYmd } = formatUtils;

const NOW_MS = Date.parse('2026-12-16T10:00:00+08:00');

function hourlyPoint(overrides = {}) {
  return {
    time: '2026-12-16T10:00',
    hourLabel: '10:00',
    dateLabel: '12-16',
    temp: 10,
    apparent: 10,
    humidity: 70,
    wind: 5,
    windDir: 90,
    prob: 0,
    precip: 0,
    code: 2,
    isDay: true,
    aqi: 50,
    ...overrides,
  };
}

function minutelyRain(points) {
  return { summary: '', points, source: 'qweather' };
}

function makeMinutePoints(values, startIso = '2026-12-16T10:00:00+08:00', stepMin = 5) {
  const start = Date.parse(startIso);
  return values.map((precip, idx) => {
    const d = new Date(start + idx * stepMin * 60000);
    const bj = new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 16);
    return { fxTime: `${bj}+08:00`, precip };
  });
}

function dailyForecast(overrides = {}) {
  return {
    date: '2026-12-16',
    tmax: 12,
    tmin: 5,
    appMax: 12,
    appMin: 5,
    code: 2,
    nightCode: 2,
    precip: 0,
    prob: 10,
    windMax: 10,
    windDir: 90,
    uvMax: 4,
    sunrise: '07:00',
    sunset: '17:00',
    aqiEstimate: 60,
    spreadMax: 0,
    fusedFromCount: 1,
    ...overrides,
  };
}

function daily40(date, tmax, tmin, tier = 'deterministic') {
  return {
    date,
    dayIndex: 1,
    tier,
    tmax,
    tmin,
    tmean: +((tmax + tmin) / 2).toFixed(1),
    p10: tmin - 2,
    p90: tmax + 2,
    precip: 0,
    prob: 10,
    code: 2,
  };
}

test('evaluateMinutelyRainBand: 空雷达与地面实况兜底口径', () => {
  const dry = evaluateMinutelyRainBand(null, 0, NOW_MS, 50);
  assert.equal(dry.isSteadyLocalRain, false);
  assert.equal(dry.isSurfaceRainingNow, false);
  assert.equal(dry.isHighConfidenceBand, false);
  assert.deepEqual(dry.activePts, []);
  assert.equal(dry.onsetIdx, -1);
  assert.equal(dry.rainWord, '小雨');

  const drizzle = evaluateMinutelyRainBand(null, 0.1, NOW_MS, 80);
  assert.equal(drizzle.isSteadyLocalRain, true);
  assert.equal(drizzle.isSurfaceRainingNow, true);
  assert.equal(drizzle.isHighConfidenceBand, true);
  assert.equal(drizzle.onsetIdx, 0);

  const nearby = evaluateMinutelyRainBand(null, 0.1, NOW_MS, 60);
  assert.equal(nearby.isSteadyLocalRain, false);
  assert.equal(nearby.isNearby1kmRaining, true);
  assert.equal(nearby.isSurfaceRainingNow, true);

  const moderate = evaluateMinutelyRainBand(null, 3, NOW_MS, 80);
  assert.equal(moderate.rainWord, '中雨');
  const heavy = evaluateMinutelyRainBand(null, 8, NOW_MS, 80);
  assert.equal(heavy.rainWord, '大雨');
});

test('evaluateMinutelyRainBand: 孤立弱回波仅判 L4，不误报高置信雨带', () => {
  const points = makeMinutePoints([0.04, 0.02, 0, 0, 0, 0]);
  const band = evaluateMinutelyRainBand(minutelyRain(points), 0, NOW_MS, 50);
  assert.equal(band.isSurfaceRainingNow, false);
  assert.equal(band.isHighConfidenceBand, false);
  assert.equal(band.hasWeakEchoOnly, true);
  assert.equal(band.onsetIdx, -1);
  assert.ok(band.maxMm > 0);
});

test('evaluateMinutelyRainBand: 连续 >=3 格稳定雨带识别起雨/渐停/小时聚合', () => {
  const points = makeMinutePoints([0.02, 0.12, 0.15, 0.1, 0.08, 0.08, 0, 0, 0]);
  const band = evaluateMinutelyRainBand(minutelyRain(points), 0, NOW_MS, 55);
  assert.equal(band.isSurfaceRainingNow, false);
  assert.equal(band.isHighConfidenceBand, true);
  assert.equal(band.hasWeakEchoOnly, false);
  assert.equal(band.onsetIdx, 1);
  assert.equal(band.fxClock, '10:05');
  assert.equal(band.stopIdx, 6);
  assert.equal(band.stopClock, '10:30');
  assert.equal(band.remainMin, 5);
  assert.equal(band.stopRemainMin, 30);
  assert.equal(band.rainWord, '小雨');
  assert.ok(band.totalMm >= 0.5);
  assert.equal(band.hourImpacts.get(0)?.sumMm.toFixed(2), '0.53');
  assert.equal(band.hourImpacts.get(0)?.max5m, 0.15);
});

test('evaluateMinutelyRainBand: 连续 2 格强回波短雨带达到高置信门槛', () => {
  const points = makeMinutePoints([0, 0, 0.2, 0.38, 0, 0, 0]);
  const band = evaluateMinutelyRainBand(minutelyRain(points), 0, NOW_MS, 60);
  assert.equal(band.isSurfaceRainingNow, false);
  assert.equal(band.isHighConfidenceBand, true);
  assert.equal(band.onsetIdx, 2);
  assert.equal(band.stopIdx, 4);
  assert.equal(band.maxMm, 0.38);
  assert.equal(band.rainWord, '中雨');
});

test('evaluateMinutelyRainBand: 过期点过滤与少于 4 点回退原始点集', () => {
  const values = Array.from({ length: 24 }, (_, idx) => (idx === 0 ? 0.5 : 0));
  const points = makeMinutePoints(values, '2026-12-16T10:00:00+08:00', 5);
  const lateNow = Date.parse('2026-12-16T10:20:00+08:00');
  const band = evaluateMinutelyRainBand(minutelyRain(points), 0, lateNow, 60);
  assert.equal(band.activePts.length, 20);
  assert.equal(band.activePts[0].p.fxTime, '2026-12-16T10:20+08:00');

  const shortPoints = makeMinutePoints([0.5, 0.5, 0.5, 0.5, 0.5]);
  const fallback = evaluateMinutelyRainBand(minutelyRain(shortPoints), 0, lateNow, 60);
  assert.equal(fallback.activePts.length, 5);
});

test('evaluateMinutelyRainBand: 地面已落雨遇新鲜零回波判 residual，雷达缺失时兜底回写当前小时', () => {
  const points = makeMinutePoints([0, 0, 0, 0, 0, 0]);
  const residual = evaluateMinutelyRainBand(minutelyRain(points), 0.3, NOW_MS, 80);
  assert.equal(residual.isResidualPrecip, true);
  assert.equal(residual.isHighConfidenceBand, false);
  assert.equal(residual.stopIdx, -1);

  const fallback = evaluateMinutelyRainBand(null, 0.3, NOW_MS, 80);
  assert.equal(fallback.isSurfaceRainingNow, true);
  assert.equal(fallback.isSteadyLocalRain, true);
  assert.equal(fallback.onsetIdx, 0);
  assert.deepEqual(fallback.hourImpacts.get(0), { sumMm: 0.3, max5m: 0.12 });
});

test('isHourlyRainPoint 与 isRainWmoCode: 单一全相态判降水与液态雨码边界', () => {
  assert.equal(isHourlyRainPoint(hourlyPoint({ code: 61, precip: 0, prob: 0 })), true);
  assert.equal(isHourlyRainPoint(hourlyPoint({ code: 2, precip: 0.25, prob: 0 })), true);
  assert.equal(isHourlyRainPoint(hourlyPoint({ code: 2, precip: 0.24, prob: 47 })), false);
  assert.equal(isHourlyRainPoint(hourlyPoint({ code: 2, precip: 0, prob: 48 })), true);
  assert.equal(isHourlyRainPoint(hourlyPoint({ code: 95, precip: 0, prob: 0 })), true);
  assert.equal(isHourlyRainPoint(hourlyPoint({ code: 71, precip: 0, prob: 0 })), true);
  assert.equal(isHourlyRainPoint(hourlyPoint({ code: 45, precip: 0, prob: 0 })), false);

  assert.equal(isRainWmoCode(50), false);
  assert.equal(isRainWmoCode(51), true);
  assert.equal(isRainWmoCode(67), true);
  assert.equal(isRainWmoCode(71), false);
  assert.equal(isRainWmoCode(80), true);
  assert.equal(isRainWmoCode(82), true);
  assert.equal(isRainWmoCode(85), false);
  assert.equal(isRainWmoCode(95), true);
});

test('resolveSurfaceWeatherCode: Virga 干空气高空悬雨降级，江南高湿毛毛雨保留', () => {
  const virga = resolveSurfaceWeatherCode(61, 0, 50, 80, null, NOW_MS);
  assert.equal(virga, 3);
  assert.equal(resolveSurfaceWeatherCode(61, 0, 50, 50, null, NOW_MS), 2);
  assert.equal(resolveSurfaceWeatherCode(61, 0, 50, 10, null, NOW_MS), 1);

  // 湿度 >= 65 的实况毛毛雨（江南春雨）不得被当成 Virga 抹掉
  assert.equal(resolveSurfaceWeatherCode(53, 0, 80, 90, null, NOW_MS), 53);
  assert.equal(resolveSurfaceWeatherCode(61, 0.2, 60, 90, null, NOW_MS), 61);

  // 上游多云/阴但地面已确证降雨，按雨强升级
  assert.equal(resolveSurfaceWeatherCode(2, 0.2, 70, 30, null, NOW_MS), 61);
  assert.equal(resolveSurfaceWeatherCode(3, 3, 70, 90, null, NOW_MS), 63);
  assert.equal(resolveSurfaceWeatherCode(3, 9, 70, 90, null, NOW_MS), 65);
  assert.equal(resolveSurfaceWeatherCode(3, 0, 70, 90, null, NOW_MS), 3);
});

test('buildNowHourlyPoint: 24h「现在」100% 镜像主实况', () => {
  const rainy = buildNowHourlyPoint(
    { temp: 8, apparent: 6, humidity: 85, windSpeed: 10, windDir: 90, precip: 0.3, code: 61, isDay: true },
    42,
    '2026-12-16T10'
  );
  assert.equal(rainy.time, '2026-12-16T10:00');
  assert.equal(rainy.hourLabel, '现在');
  assert.equal(rainy.dateLabel, '12-16');
  assert.equal(rainy.prob, 85);
  assert.equal(rainy.precip, 0.3);
  assert.equal(rainy.code, 61);

  const drizzleNoAccum = buildNowHourlyPoint(
    { temp: 8, apparent: 6, humidity: 85, windSpeed: 10, windDir: 90, precip: 0, code: 61, isDay: true },
    42,
    '2026-12-16T10'
  );
  assert.equal(drizzleNoAccum.prob, 65);
  assert.equal(drizzleNoAccum.precip, 0);

  const dry = buildNowHourlyPoint(
    { temp: 12, apparent: 11, humidity: 40, windSpeed: 3, windDir: 45, precip: 2, code: 2, isDay: true },
    42,
    '2026-12-16T10'
  );
  assert.equal(dry.prob, 0);
  assert.equal(dry.precip, 0);
  assert.equal(dry.code, 2);
});

test('detectImpendingRain: L1 稳态实雨 / Virga 干空气不误报 / L4 弱回波静默', () => {
  const dryHourly = [hourlyPoint({ code: 61, prob: 90, precip: 0 }), hourlyPoint({ time: '2026-12-16T11:00' })];
  // 湿度 55 的干空气高空悬雨：idx0 不得报正在降雨
  assert.equal(detectImpendingRain(dryHourly, null, 55, 0, NOW_MS), null);

  const steadyHourly = [hourlyPoint()];
  const steady = detectImpendingRain(steadyHourly, minutelyRain([]), 85, 0.5, NOW_MS);
  assert.equal(steady?.urgency, 'now');
  assert.equal(steady?.badgeLabel, '1km 实况');
  assert.equal(steady?.headline, '当前正在下小雨');

  const weakHourly = [hourlyPoint(), hourlyPoint({ time: '2026-12-16T11:00', prob: 80, code: 61, precip: 0.8 })];
  const weak = detectImpendingRain(weakHourly, minutelyRain(makeMinutePoints([0.03, 0.02, 0, 0])), 50, 0, NOW_MS);
  // idx0 非高置信；idx1 湿度 50 的 drySurface? idx1 只看 prob>=80 -> L3 命中
  assert.equal(weak?.urgency, 'soon12h');
  assert.equal(weak?.hourIndex, 1);

  const noRainHourly = [hourlyPoint(), hourlyPoint({ time: '2026-12-16T11:00' })];
  assert.equal(detectImpendingRain(noRainHourly, minutelyRain(makeMinutePoints([0.03, 0.02, 0, 0])), 50, 0, NOW_MS), null);
});

test('detectImpendingRain: L2 雷达短临移入与 L3 24h 首雨文案', () => {
  const points = [0, 0, 0, 0, 0, 0, 0.12, 0.15, 0.12, 0.1, 0.08, 0, 0];
  const hourly = [
    hourlyPoint({ time: '2026-12-16T10:00' }),
    hourlyPoint({ time: '2026-12-16T11:00' }),
    hourlyPoint({ time: '2026-12-16T12:00' }),
  ];
  const radar = detectImpendingRain(hourly, minutelyRain(makeMinutePoints(points)), 60, 0, NOW_MS);
  assert.equal(radar?.urgency, 'radar');
  assert.equal(radar?.hourIndex, 1);
  assert.equal(radar?.minutesAway, 30);
  assert.equal(radar?.startTimeLabel, '30分钟前后(10:30)');
  assert.equal(radar?.headline, '30分钟前后附近有小雨');

  const l3Hourly = [
    hourlyPoint({ time: '2026-12-16T10:00' }),
    hourlyPoint({ time: '2026-12-16T11:00' }),
    hourlyPoint({ time: '2026-12-16T12:00', prob: 85, precip: 0.2, code: 61 }),
  ];
  const l3 = detectImpendingRain(l3Hourly, null, 65, 0, NOW_MS);
  assert.equal(l3?.urgency, 'soon12h');
  assert.equal(l3?.hourIndex, 2);
  assert.equal(l3?.startTimeLabel, '今天中午 12 点');
  assert.equal(l3?.badgeLabel, '临期降雨');
  assert.match(l3?.headline || '', /今天中午 12 点前后有小雨/);
});

test('reconcileMinutelyToHourly: 严格保护「现在」不被反向篡改，雨带回写未来整点', () => {
  const hourly = [
    hourlyPoint({ time: '2026-12-16T10:00', code: 2, prob: 0, precip: 0 }),
    hourlyPoint({ time: '2026-12-16T11:00', code: 2, prob: 0, precip: 0 }),
    hourlyPoint({ time: '2026-12-16T12:00', code: 2, prob: 0, precip: 0 }),
  ];
  const values = [0, 0, 0, 0, 0.12, 0.15, 0.12, 0.1, 0.08, 0, 0, 0];
  const points = makeMinutePoints(values);
  const synced = reconcileMinutelyToHourly(hourly, minutelyRain(points), 0, NOW_MS, 60);
  assert.equal(synced[0].code, 2);
  assert.equal(synced[0].prob, 0);
  assert.equal(synced[0].precip, 0);
  assert.ok(synced[1].code >= 61);
  assert.ok(synced[1].precip > 0);
  assert.ok(synced[1].prob >= 85);

  // 未来高置信雨带也不能把「现在」非雨格改成小雨
  const noSurface = reconcileMinutelyToHourly(hourly, null, 0.5, NOW_MS, 80);
  assert.equal(noSurface, hourly);
  assert.equal(noSurface[0].code, 2);

  // 当下已落雨且 now 是雨格时，可同步充实「现在」
  const rainyNowHourly = [
    hourlyPoint({ time: '2026-12-16T10:00', code: 61, prob: 70, precip: 0.2 }),
    hourlyPoint({ time: '2026-12-16T11:00', code: 2, prob: 0, precip: 0 }),
  ];
  const syncedNow = reconcileMinutelyToHourly(rainyNowHourly, null, 0.5, NOW_MS, 85);
  assert.equal(syncedNow[0].code, 61);
  assert.equal(syncedNow[0].precip, 0.5);
  assert.equal(syncedNow[0].prob, 95);
});

test('reconcileDailyWithHourly: 日/时口径统一（极弱信号收敛 / 逐时强降雨反推日预报）', () => {
  const hours = Array.from({ length: 20 }, (_, idx) => {
    const hour = String(idx).padStart(2, '0');
    return hourlyPoint({ time: `2026-12-16T${hour}:00` });
  });
  const rainyDaily = [dailyForecast({ date: '2026-12-16', code: 61, nightCode: 61, precip: 3, prob: 60 })];
  const converged = reconcileDailyWithHourly(rainyDaily, hours);
  assert.equal(converged.daily16[0].code, 2);
  assert.equal(converged.daily16[0].nightCode, 2);
  assert.equal(converged.daily16[0].precip, 0);
  assert.equal(converged.daily16[0].prob, 24);

  const wetHours = hours.map((h, idx) =>
    idx === 3 || idx === 4 ? { ...h, precip: 0.5, prob: 60, code: 61 } : h
  );
  const upgraded = reconcileDailyWithHourly(
    [dailyForecast({ date: '2026-12-16', code: 2, nightCode: 2, precip: 0, prob: 20 })],
    wetHours
  );
  assert.equal(upgraded.daily16[0].code, 51);
  assert.ok(upgraded.daily16[0].prob >= 60);
  assert.ok(upgraded.daily16[0].precip >= 1);
});

test('detectAccurateCoolingEvents: 真实降温过程识别 / 跨模型拼接假降温过滤', () => {
  const warming = [
    daily40('2026-12-16', 15, 8),
    daily40('2026-12-17', 17, 9),
    daily40('2026-12-18', 20, 10),
    daily40('2026-12-19', 14, 8),
    daily40('2026-12-20', 11, 5),
    daily40('2026-12-21', 12, 6),
  ];
  const events = detectAccurateCoolingEvents(warming);
  assert.equal(events.length, 1);
  assert.equal(events[0].startDate, '2026-12-19');
  assert.equal(events[0].endDate, '2026-12-20');
  assert.equal(events[0].startTemp, 20);
  assert.equal(events[0].endTemp, 11);
  assert.equal(events[0].drop, 9);

  const seam = [
    daily40('2026-12-16', 15, 8),
    daily40('2026-12-17', 20, 10, 'deterministic'),
    daily40('2026-12-18', 12, 2, 'seasonal'),
    daily40('2026-12-19', 13, 3, 'seasonal'),
  ];
  assert.equal(detectAccurateCoolingEvents(seam).length, 0);
});

test('detectUpcomingWeatherChanges: 明日降温悖论拦截与暖区转凉分级', () => {
  const today = dailyForecast({ date: '2026-12-16', tmax: 12, tmin: 5 });
  const tomorrow = dailyForecast({ date: '2026-12-17', tmax: 8, tmin: 3 });
  const trough = dailyForecast({ date: '2026-12-18', tmax: 8, tmin: 2 });
  const alerts = detectUpcomingWeatherChanges([today, tomorrow, trough], [
    { startDate: '2026-12-17', endDate: '2026-12-18', startTemp: 12, endTemp: 8, drop: 4 },
  ]);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'cooling');
  assert.equal(alerts[0].dateLabel, '明日');
  assert.equal(alerts[0].headline, '明日明显降温 4°（至 8°）');

  // 今天 15° 明天 16° 的悖论事件必须被拦截
  const paradox = detectUpcomingWeatherChanges(
    [
      dailyForecast({ date: '2026-12-16', tmax: 15, tmin: 8 }),
      dailyForecast({ date: '2026-12-17', tmax: 16, tmin: 9 }),
      dailyForecast({ date: '2026-12-18', tmax: 12, tmin: 6 }),
    ],
    [{ startDate: '2026-12-17', endDate: '2026-12-18', startTemp: 16, endTemp: 12, drop: 4 }]
  );
  assert.equal(paradox.some((a) => a.kind === 'cooling'), false);

  // 暖区 30°→23° 降幅 7° 不提示转凉；降幅 >=8° 才提示「明显转凉」
  const warmDay = dailyForecast({ date: '2026-11-10', tmax: 30, tmin: 24 });
  const warmTomorrow = dailyForecast({ date: '2026-11-11', tmax: 23, tmin: 18 });
  const warmTrough = dailyForecast({ date: '2026-11-12', tmax: 23, tmin: 16 });
  const warm7 = detectUpcomingWeatherChanges([warmDay, warmTomorrow, warmTrough], [
    { startDate: '2026-11-11', endDate: '2026-11-12', startTemp: 30, endTemp: 23, drop: 7 },
  ]);
  assert.equal(warm7.some((a) => a.kind === 'cooling'), false);

  const warm9Tomorrow = dailyForecast({ date: '2026-11-11', tmax: 21, tmin: 18 });
  const warm9Trough = dailyForecast({ date: '2026-11-12', tmax: 21, tmin: 16 });
  const warm9 = detectUpcomingWeatherChanges([warmDay, warm9Tomorrow, warm9Trough], [
    { startDate: '2026-11-11', endDate: '2026-11-12', startTemp: 30, endTemp: 21, drop: 9 },
  ]);
  assert.equal(warm9[0]?.kind, 'cooling');
  assert.equal(warm9[0]?.alertTag, '转凉提醒');
});

test('detectUpcomingWeatherChanges: 连雨门槛（毛毛雨过滤 / 今日已下雨不误报 / 中大雨两日过程）', () => {
  const buildDays = (precips) =>
    precips.map((precip, idx) =>
      dailyForecast({ date: `2026-12-${String(16 + idx).padStart(2, '0')}`, precip })
    );

  const streak3 = detectUpcomingWeatherChanges(buildDays([0, 6, 6, 6, 0]), []);
  assert.equal(streak3[0]?.kind, 'rain-streak');
  assert.equal(streak3[0]?.badgeLabel, '明起连雨3天');
  assert.equal(streak3[0]?.detail, '累计雨量约 18mm · 出行注意备伞');

  const drizzle = detectUpcomingWeatherChanges(buildDays([0, 1, 1, 1, 1, 1]), []);
  assert.equal(drizzle.some((a) => a.kind === 'rain-streak'), false);

  const startedToday = detectUpcomingWeatherChanges(buildDays([5, 6, 6, 6]), []);
  assert.equal(startedToday.some((a) => a.kind === 'rain-streak'), false);

  const shortHeavy = detectUpcomingWeatherChanges(buildDays([0, 10, 10, 0]), []);
  assert.equal(shortHeavy[0]?.kind, 'rain-streak');
  assert.equal(shortHeavy[0]?.badgeLabel, '明起连雨2天');
});

test('detectUpcomingWeatherChanges: 明显升温门槛与冷暖互搏时优先降温', () => {
  const warmingDays = [
    dailyForecast({ date: '2026-12-16', tmax: 10, tmin: 2 }),
    dailyForecast({ date: '2026-12-17', tmax: 16, tmin: 6 }),
    dailyForecast({ date: '2026-12-18', tmax: 17, tmin: 7 }),
  ];
  const warming = detectUpcomingWeatherChanges(warmingDays, []);
  assert.equal(warming[0]?.kind, 'warming');
  assert.equal(warming[0]?.headline, '明日升温 +6°（至 16°）');
  assert.equal(warming[0]?.alertTag, '升温提醒');

  // 零下回暖不算明显升温
  const coldDays = [
    dailyForecast({ date: '2026-12-16', tmax: -8, tmin: -15 }),
    dailyForecast({ date: '2026-12-17', tmax: 0, tmin: -8 }),
  ];
  assert.equal(detectUpcomingWeatherChanges(coldDays, []).some((a) => a.kind === 'warming'), false);

  const conflictDays = [
    dailyForecast({ date: '2026-12-16', tmax: 12, tmin: 5 }),
    dailyForecast({ date: '2026-12-17', tmax: 18, tmin: 8 }),
    dailyForecast({ date: '2026-12-18', tmax: 17, tmin: 7 }),
    dailyForecast({ date: '2026-12-19', tmax: 8, tmin: 2 }),
  ];
  const conflict = detectUpcomingWeatherChanges(conflictDays, [
    { startDate: '2026-12-19', endDate: '2026-12-20', startTemp: 17, endTemp: 8, drop: 9 },
  ]);
  assert.equal(conflict.some((a) => a.kind === 'cooling'), true);
  assert.equal(conflict.some((a) => a.kind === 'warming'), false);
});

test('getPreviousDateStr: 跨年与非法日期边界', () => {
  assert.equal(getPreviousDateStr('2026-01-01'), '2025-12-31');
  assert.equal(getPreviousDateStr('2026-03-01'), '2026-02-28');
  assert.equal(getPreviousDateStr('bad'), '');
});

test('相对日期标签与前端缓存骨架跨日自动滚动对齐', () => {
  const nowDec17 = new Date('2026-12-17T09:13:00+08:00');
  assert.equal(getTodayYmdInTz('Asia/Shanghai', nowDec17), '2026-12-17');
  assert.equal(shiftYmd('2026-12-17', -1), '2026-12-16');
  assert.equal(shiftYmd('2026-12-31', 1), '2027-01-01');

  // 绝不能把 12/16 错标为今天
  assert.equal(getRelativeDayLabel('2026-12-16', 'Asia/Shanghai', nowDec17), '昨天');
  assert.equal(getRelativeDayLabel('2026-12-17', 'Asia/Shanghai', nowDec17), '今天');
  assert.equal(getRelativeDayLabel('2026-12-18', 'Asia/Shanghai', nowDec17), '明天');
  assert.equal(getRelativeDayLabel('2026-12-19', 'Asia/Shanghai', nowDec17), '周六');
  assert.equal(getRelativeDayLabel('2026-12-15', 'Asia/Shanghai', nowDec17), '周二');

  // 海外时区同步校验（此时纽约仍为 12/16 20:13）
  assert.equal(getTodayYmdInTz('America/New_York', nowDec17), '2026-12-16');
  assert.equal(getRelativeDayLabel('2026-12-16', 'America/New_York', nowDec17), '今天');
  assert.equal(getRelativeDayLabel('2026-12-17', 'America/New_York', nowDec17), '明天');

  // 昨日缓存骨架在次日自动把 12/16 滚入 yesterday，daily16/daily40 从 12/17 起算
  const staleBundle = {
    timezone: 'Asia/Shanghai',
    yesterday: dailyForecast({ date: '2026-12-15' }),
    daily16: [
      dailyForecast({ date: '2026-12-16', tmax: 3, tmin: -4 }),
      dailyForecast({ date: '2026-12-17', tmax: 7, tmin: -2 }),
      dailyForecast({ date: '2026-12-18', tmax: 0, tmin: -3 }),
    ],
    daily40: [
      { date: '2026-12-16', dayIndex: 1 },
      { date: '2026-12-17', dayIndex: 2 },
      { date: '2026-12-18', dayIndex: 3 },
    ],
  };
  assert.equal(isBundleAlignedToToday(staleBundle, nowDec17), false);
  const aligned = realignBundleDatesToToday(staleBundle, nowDec17);
  assert.equal(isBundleAlignedToToday(aligned, nowDec17), true);
  assert.equal(aligned.yesterday?.date, '2026-12-16');
  assert.equal(aligned.daily16[0].date, '2026-12-17');
  assert.equal(aligned.daily16.length, 2);
  assert.equal(aligned.daily40[0].date, '2026-12-17');
  assert.equal(aligned.daily40[0].dayIndex, 1);

  // isBundleFresh: 7 天旧缓存虽带 isLive=true，也绝不能当成新鲜实时数据跳过邻城预热
  const threeDaysAgo = nowDec17.getTime() - 3 * 24 * 3600 * 1000;
  assert.equal(
    isBundleFresh({ ...aligned, isLive: true, updatedAt: threeDaysAgo }, 5 * 60 * 1000, nowDec17),
    false
  );
  assert.equal(
    isBundleFresh({ ...aligned, isLive: true, updatedAt: nowDec17.getTime() - 2 * 60 * 1000 }, 5 * 60 * 1000, nowDec17),
    true
  );
  assert.equal(
    isBundleFresh({ ...staleBundle, isLive: true, updatedAt: nowDec17.getTime() - 60 * 1000 }, 5 * 60 * 1000, nowDec17),
    false
  );
});

test('buildDaily40WithAnchoring: 跨零点旧 EC46 缓存绝不把昨日倒插到第 15 天之后，保证 40 天严格升序', () => {
  const makeDate = (baseYmd, offset) => shiftYmd(baseYmd, offset);
  const daily15 = Array.from({ length: 15 }, (_, i) =>
    dailyForecast({ date: makeDate('2026-12-17', i), tmax: 10, tmin: 2, spreadMax: 1.6 })
  );
  // 模拟昨晚缓存的 EC46（从 2026-12-16 起算共 45 天）
  const staleSeasonal = {
    daily: {
      time: Array.from({ length: 45 }, (_, i) => makeDate('2026-12-16', i)),
      temperature_2m_max: Array.from({ length: 45 }, () => 11),
      temperature_2m_min: Array.from({ length: 45 }, () => 3),
      precipitation_sum: Array.from({ length: 45 }, () => 0),
    },
  };
  const d40 = buildDaily40WithAnchoring(staleSeasonal, daily15);
  assert.equal(d40.length, 40);
  assert.equal(d40[0].date, '2026-12-17');
  assert.equal(d40[14].date, '2026-12-31');
  assert.equal(d40[15].date, '2027-01-01');
  for (let i = 1; i < d40.length; i++) {
    assert.ok(d40[i].date > d40[i - 1].date, `non-monotonic date at ${i}: ${d40[i - 1].date} -> ${d40[i].date}`);
  }
});

test('reconcileDailyWithHourly: 中下午今日剩余 >=6h 全晴且无早间大雨记录时及时收敛虚报假雨', () => {
  // 下午 14:00 起剩余 10 小时（<16 格）全部晴朗 0mm，实况也无雨，日预报仅 0.4mm 虚报小雨 -> 应收敛为多云/阴
  const afternoonHours = Array.from({ length: 10 }, (_, i) =>
    hourlyPoint({
      time: `2026-12-17T${String(14 + i).padStart(2, '0')}:00`,
      code: 2,
      precip: 0,
      prob: 10,
    })
  );
  const falseRainDay = [dailyForecast({ date: '2026-12-17', code: 61, precip: 0.4, prob: 35 })];
  const fixed = reconcileDailyWithHourly(falseRainDay, afternoonHours);
  assert.equal(isRainWmoCode(fixed.daily16[0].code), false);

  // 若日预报总雨量较大（>=1.5mm，代表早间确实发生过有效降雨），下午转晴仍保留全天雨标
  const realMorningRainDay = [dailyForecast({ date: '2026-12-17', code: 61, precip: 3.6, prob: 75 })];
  const kept = reconcileDailyWithHourly(realMorningRainDay, afternoonHours);
  assert.equal(isRainWmoCode(kept.daily16[0].code), true);
});
