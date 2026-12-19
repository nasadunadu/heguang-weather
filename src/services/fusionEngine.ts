import {
  getPrecipPhase,
  isPrecipWmoCode,
  MODEL_LIST,
  upgradePrecipCodeInPhase,
} from '../constants/weather';
import {
  detectAccurateCoolingEvents,
  evaluateMinutelyRainBand,
  isHourlyRainPoint,
} from './weatherEvents';
import type { QWeatherHourlyPoint } from './qweatherApi';
import type {
  CoolingEvent,
  Daily40Point,
  DailyForecast,
  HourlyPoint,
  MinutelyRainData,
  ModelCalibrationStat,
  ModelDailySeries,
  ModelKey,
  PrecipPhase,
  WeatherStats40,
  WxKey,
} from '../types/weather';
import { clamp, median, quantile, shiftYmd } from '../utils/format';

export interface PreviousRunsRaw {
  hourly?: Record<string, (number | null)[] | string[]>;
}

/**
 * Stage 1: 基于 Open-Meteo previous-runs-api（近 5 天 24h 前预报 vs 最新分析场）
 * 计算中国气象业务经典的「滑动窗口递减平均系统偏差 (alpha=0.25)」与「自适应 BMA 逆 RMSE² 权重」。
 */
export function computeModelCalibration(
  prevJson: PreviousRunsRaw | null,
  availableMap: Record<ModelKey, boolean>
): ModelCalibrationStat[] {
  const ALPHA = 0.25; // 递减平均时间衰减因子（近期权重更高）
  const SIGMA0 = 0.8; // 正则项 (°C)，防止单模型短期偶然命中过拟合
  const hourly = prevJson?.hourly;

  const rawStats = MODEL_LIST.map((m) => {
    let bias = 0;
    let mae = 0;
    let rmse = 1.0;
    let samples = 0;
    let calibrated = false;

    if (hourly && availableMap[m.key]) {
      const curArr = hourly[`temperature_2m_${m.modelId}`] as (number | null)[] | undefined;
      const p1Arr = hourly[`temperature_2m_previous_day1_${m.modelId}`] as (number | null)[] | undefined;
      if (Array.isArray(curArr) && Array.isArray(p1Arr)) {
        const dayChunks: number[][] = [];
        let absSum = 0;
        let sqSum = 0;
        const n = Math.min(curArr.length, p1Arr.length);
        for (let i = 0; i < n; i++) {
          const c = curArr[i];
          const p = p1Arr[i];
          if (typeof c === 'number' && typeof p === 'number' && Number.isFinite(c) && Number.isFinite(p)) {
            const err = p - c; // 正值=预报偏热，负值=预报偏冷
            const dIdx = Math.floor(i / 24);
            if (!dayChunks[dIdx]) dayChunks[dIdx] = [];
            dayChunks[dIdx].push(err);
            absSum += Math.abs(err);
            sqSum += err * err;
            samples++;
          }
        }
        if (samples >= 24) {
          // 按天从远到近递推递减平均系统偏差
          const validDays = dayChunks.filter((arr) => arr && arr.length >= 6);
          let decayBias = 0;
          validDays.forEach((errs, idx) => {
            const dayMean = errs.reduce((s, v) => s + v, 0) / errs.length;
            decayBias = idx === 0 ? dayMean : (1 - ALPHA) * decayBias + ALPHA * dayMean;
          });
          bias = +clamp(decayBias, -2.5, 2.5).toFixed(2);
          mae = +(absSum / samples).toFixed(2);
          rmse = +Math.sqrt(sqSum / samples).toFixed(2);
          calibrated = true;
        }
      }
    }

    const score = availableMap[m.key]
      ? m.priorWeight * (calibrated ? 1 / (rmse * rmse + SIGMA0 * SIGMA0) : 1 / (1 + SIGMA0 * SIGMA0))
      : 0;

    return {
      key: m.key,
      label: m.label,
      shortLabel: m.shortLabel,
      color: m.color,
      priorWeight: m.priorWeight,
      rawScore: score,
      bias,
      mae,
      rmse: calibrated ? rmse : 1.0,
      samples,
      calibrated,
      outlierDays: 0,
    };
  });

  const totalScore = rawStats.reduce((s, r) => s + r.rawScore, 0);
  return rawStats.map((r) => ({
    key: r.key,
    label: r.label,
    shortLabel: r.shortLabel,
    color: r.color,
    priorWeight: r.priorWeight,
    dynamicWeight: totalScore > 0 ? +(r.rawScore / totalScore).toFixed(3) : r.priorWeight,
    bias: r.bias,
    mae: r.mae,
    rmse: r.rmse,
    samples: r.samples,
    calibrated: r.calibrated,
    outlierDays: 0,
  }));
}

/**
 * Stage 0 + Stage 1 + Stage 2A & 2B:
 * 对未来 15 天逐日数据进行四级融合修正：
 * - 3*MAD 离群过滤（单源抽风自动压权至 0.05）
 * - 指数衰减偏差扣除（仅近 1–7 天充分生效，避免远期过度外推）
 * - 自适应 BMA 加权气温融合
 * - 二段式防平滑降水融合（AIFS 阈值 0.6mm 滤除毛毛雨过报 + 达标后加权 P60 保留雨强）
 * - 物理一致性约束（Tmin <= Tmax、有雨不报纯晴）
 */
export function fuseDailyForecasts(
  baseDaily16: DailyForecast[],
  models: Record<ModelKey, ModelDailySeries>,
  calibration: ModelCalibrationStat[]
): {
  fusedDaily16: DailyForecast[];
  updatedCalibration: ModelCalibrationStat[];
  consensus: { avgSpread7d: number; level: '高' | '中' | '低'; summary: string };
} {
  const calByKey = Object.fromEntries(calibration.map((c) => [c.key, { ...c }])) as Record<
    ModelKey,
    ModelCalibrationStat
  >;

  const fusedDaily16 = baseDaily16.map((baseDay, dayIdx) => {
    const decay = Math.exp(-0.25 * dayIdx); // 第1天=1.0, 第4天=0.47, 第8天=0.17

    // 1. 收集当日各模型经偏差订正后的 Tmax / Tmin / Precip
    const maxEntries: { key: ModelKey; val: number; w: number }[] = [];
    const minEntries: { key: ModelKey; val: number; w: number }[] = [];
    const rainEntries: { key: ModelKey; val: number; w: number; threshold: number }[] = [];

    for (const meta of MODEL_LIST) {
      const series = models[meta.key];
      if (!series?.available) continue;
      const idx = series.dates.indexOf(baseDay.date);
      if (idx < 0) continue;

      const cal = calByKey[meta.key];
      const baseW = cal.dynamicWeight;
      const biasShift = cal.calibrated ? decay * cal.bias : 0;

      const rawMax = series.tmax[idx];
      const rawMin = series.tmin[idx];
      const rawPrec = series.precip[idx];

      if (typeof rawMax === 'number' && Number.isFinite(rawMax)) {
        maxEntries.push({ key: meta.key, val: rawMax - biasShift, w: baseW });
      }
      if (typeof rawMin === 'number' && Number.isFinite(rawMin)) {
        minEntries.push({ key: meta.key, val: rawMin - biasShift * 0.85, w: baseW });
      }
      if (typeof rawPrec === 'number' && Number.isFinite(rawPrec)) {
        rainEntries.push({ key: meta.key, val: Math.max(0, rawPrec), w: baseW, threshold: meta.rainThresholdMm });
      }
    }

    // 2. Stage 0: Robust 3*MAD 离群降权 + Stage 2A: 自适应加权气温融合
    const fuseTemp = (entries: { key: ModelKey; val: number; w: number }[], fallback: number, trackOutlier: boolean) => {
      if (entries.length < 2) return { val: fallback, spread: 0 };
      const vals = entries.map((e) => e.val);
      const med = median(vals);
      const mad = median(vals.map((v) => Math.abs(v - med)));
      const guard = Math.max(4.0, 3 * mad);

      let wSum = 0;
      let vSum = 0;
      const kept: number[] = [];
      for (const e of entries) {
        const isOutlier = Math.abs(e.val - med) > guard;
        const effW = isOutlier ? e.w * 0.05 : e.w;
        if (isOutlier && trackOutlier) {
          calByKey[e.key].outlierDays += 1;
        } else {
          kept.push(e.val);
        }
        wSum += effW;
        vSum += effW * e.val;
      }
      const spread = kept.length >= 2 ? +(Math.max(...kept) - Math.min(...kept)).toFixed(1) : 0;
      return { val: wSum > 0 ? +(vSum / wSum).toFixed(1) : fallback, spread };
    };

    const fusedMax = fuseTemp(maxEntries, baseDay.tmax, true);
    const fusedMin = fuseTemp(minEntries, baseDay.tmin, false);

    // 物理一致性约束：确保 Tmax >= Tmin + 0.5
    let finalMax = fusedMax.val;
    let finalMin = fusedMin.val;
    if (finalMax < finalMin + 0.5) {
      const mid = (finalMax + finalMin) / 2;
      finalMax = +(mid + 0.5).toFixed(1);
      finalMin = +(mid - 0.5).toFixed(1);
    }

    // 3. Stage 2B: 二段式防平滑降水融合
    let finalPrecip = baseDay.precip;
    let finalProb = baseDay.prob;
    if (rainEntries.length >= 2) {
      let totalW = 0;
      let rainVoteW = 0;
      const wetModels: { val: number; w: number }[] = [];

      for (const r of rainEntries) {
        totalW += r.w;
        if (r.val >= r.threshold) {
          rainVoteW += r.w;
          wetModels.push({ val: r.val, w: r.w });
        }
      }

      const voteProb = totalW > 0 ? (rainVoteW / totalW) * 100 : 0;
      finalProb = Math.round(clamp(0.55 * voteProb + 0.45 * baseDay.prob, 0, 100));

      if (voteProb < 35) {
        finalPrecip = voteProb < 15 ? 0 : +(Math.min(baseDay.precip, 0.3)).toFixed(1);
      } else {
        // 对报雨模型取加权第 60 百分位，避免暴雨被无雨模型抹平
        const sortedWet = [...wetModels].sort((a, b) => a.val - b.val);
        const wetWeightTotal = sortedWet.reduce((s, x) => s + x.w, 0);
        let acc = 0;
        let q60 = sortedWet[sortedWet.length - 1].val;
        for (const item of sortedWet) {
          acc += item.w;
          if (acc / wetWeightTotal >= 0.6) {
            q60 = item.val;
            break;
          }
        }
        finalPrecip = +q60.toFixed(1);
      }
    }

    // 4. 图标与降水物理一致性校验（同相态升降级，严禁跨相态将雪/雨夹雪/冻雨改为液态雨）
    const dayMean = (finalMax + finalMin) / 2;
    const rawDayPhase = getPrecipPhase(baseDay.code, baseDay.wxKey, dayMean);
    const activeDayPhase: Exclude<PrecipPhase, 'none'> = rawDayPhase === 'none' ? 'rain' : rawDayPhase;
    let code = baseDay.code;
    let wxKey = baseDay.wxKey;
    if (finalPrecip >= 15) {
      const up = upgradePrecipCodeInPhase(activeDayPhase, 'heavy', baseDay.code, baseDay.wxKey);
      code = up.code;
      wxKey = up.wxKey;
    } else if (finalPrecip >= 5) {
      const up = upgradePrecipCodeInPhase(activeDayPhase, 'moderate', baseDay.code, baseDay.wxKey);
      code = up.code;
      wxKey = up.wxKey;
    } else if (finalPrecip >= 1.0 && code <= 3) {
      const up = upgradePrecipCodeInPhase(activeDayPhase, 'light');
      code = up.code;
      wxKey = up.wxKey;
    } else if (finalPrecip < 0.2 && finalProb < 25 && isPrecipWmoCode(code, wxKey)) {
      code = 2;
      wxKey = undefined;
    }

    let nightCode: number;
    let nightWxKey: WxKey | undefined;
    if (finalPrecip >= 1.2) {
      const baseNightIsPrecip = isPrecipWmoCode(baseDay.nightCode, baseDay.nightWxKey);
      const rawNightPhase = getPrecipPhase(
        baseNightIsPrecip ? baseDay.nightCode : code,
        baseDay.nightWxKey ?? wxKey,
        finalMin
      );
      const activeNightPhase: Exclude<PrecipPhase, 'none'> = rawNightPhase === 'none' ? 'rain' : rawNightPhase;
      const upNight = upgradePrecipCodeInPhase(
        activeNightPhase,
        finalPrecip >= 5 ? 'moderate' : 'light',
        baseNightIsPrecip ? baseDay.nightCode : isPrecipWmoCode(code, wxKey) ? code : undefined,
        baseDay.nightWxKey ?? wxKey
      );
      nightCode = upNight.code;
      nightWxKey = upNight.wxKey;
    } else {
      nightCode = code <= 1 ? 0 : code === 2 ? 2 : 3;
      nightWxKey = undefined;
    }

    // 同步平移体感温度差值
    const maxShift = finalMax - baseDay.tmax;
    const minShift = finalMin - baseDay.tmin;

    return {
      ...baseDay,
      tmax: finalMax,
      tmin: finalMin,
      appMax: +(baseDay.appMax + maxShift).toFixed(1),
      appMin: +(baseDay.appMin + minShift).toFixed(1),
      precip: finalPrecip,
      prob: finalProb,
      code,
      wxKey,
      nightCode,
      nightWxKey,
      spreadMax: fusedMax.spread,
      fusedFromCount: maxEntries.length || 1,
    };
  });

  // 未来 7 天模型共识度
  const next7Spreads = fusedDaily16.slice(0, 7).map((d) => d.spreadMax).filter((s) => s > 0);
  const avgSpread7d = next7Spreads.length
    ? +(next7Spreads.reduce((a, b) => a + b, 0) / next7Spreads.length).toFixed(1)
    : 1.2;

  const level: '高' | '中' | '低' = avgSpread7d <= 2.2 ? '高' : avgSpread7d <= 3.8 ? '中' : '低';
  const summary =
    level === '高'
      ? `未来 7 天 6 大模型高度一致（平均极差仅 ${avgSpread7d}°C），趋势非常稳定`
      : level === '中'
        ? `未来 7 天模型存在一定分歧（平均极差 ${avgSpread7d}°C），已按误差动态加权`
        : `未来 7 天模型分歧较大（平均极差 ${avgSpread7d}°C），转折天气建议临近再确认`;

  return {
    fusedDaily16,
    updatedCalibration: MODEL_LIST.map((m) => calByKey[m.key]),
    consensus: { avgSpread7d, level, summary },
  };
}

/**
 * 可选和风实况站点锚定（0–6 小时指数平滑向实况靠拢）
 * @param startHourOffset 首条小时距当前时刻的偏移（0 表示「现在」，1 表示下一整点）
 */
export function applyObsAnchoring(
  hourly48: HourlyPoint[],
  currentTemp: number,
  obsTemp: number | null,
  startHourOffset = 0
): {
  currentTemp: number;
  hourly48: HourlyPoint[];
  anchored: boolean;
} {
  if (obsTemp == null || !Number.isFinite(obsTemp)) {
    return { currentTemp, hourly48, anchored: false };
  }
  const delta = clamp(obsTemp - currentTemp, -4.5, 4.5);
  const adjustedHourly = hourly48.map((h, i) => {
    const hourDist = i + startHourOffset;
    const w = hourDist < 8 ? Math.exp(-hourDist / 2.2) : 0;
    const shift = delta * w;
    return {
      ...h,
      temp: +(h.temp + shift).toFixed(1),
      apparent: +(h.apparent + shift).toFixed(1),
    };
  });
  return {
    currentTemp: +obsTemp.toFixed(1),
    hourly48: adjustedHourly,
    anchored: true,
  };
}

export interface HourlyModelsRaw {
  hourly?: Record<string, (number | null)[] | string[]>;
}

const HOURLY_PHYSICAL_MODELS: ModelKey[] = ['ecmwf', 'cma', 'jma', 'gfs', 'icon'];

/**
 * 48h 逐小时多源精修融合引擎：
 * 1. 5 大物理气象模型（ECMWF / CMA / JMA / GFS / ICON）逐小时气温与降水 BMA 加权 + 5日系统偏差扣除 + 3*MAD 离群保护
 * 2. 若命中中国大陆和风高精 24h 逐小时，在 0–24h 内按时效衰减权重（72% → 62% → 50%）与 5 模型融合，兼得国内站点/雷达精度与多源稳定性
 * 3. 若命中中国气象局实况站温度，对 0–6h 做指数平滑锚定，确保「现在」与「+1h~+6h」零跳变
 */
export function fuseHourlyForecasts(
  baseHourly48: HourlyPoint[],
  hourlyModelsJson: HourlyModelsRaw | null,
  calibration: ModelCalibrationStat[],
  domesticHourly24: QWeatherHourlyPoint[],
  obsTemp: number | null,
  obsCode: number | null,
  obsHumidity: number | null,
  obsWind: number | null,
  obsWindDir: number | null,
  domesticResolutionKm = 10
): {
  hourly48: HourlyPoint[];
  fusedModelsCount: number;
  domesticHoursUsed: number;
} {
  const calByKey = Object.fromEntries(calibration.map((c) => [c.key, c])) as Record<ModelKey, ModelCalibrationStat>;
  const modelIdByKey = Object.fromEntries(MODEL_LIST.map((m) => [m.key, m.modelId])) as Record<ModelKey, string>;

  const mHourly = hourlyModelsJson?.hourly;
  const mTimes = Array.isArray(mHourly?.time) ? (mHourly.time as string[]) : [];
  const timeIdxMap = new Map<string, number>();
  mTimes.forEach((t, idx) => timeIdxMap.set(t.slice(0, 13), idx));

  const domByHour = new Map<string, QWeatherHourlyPoint>();
  for (const dh of domesticHourly24) {
    if (dh?.time) domByHour.set(dh.time.slice(0, 13), dh);
  }

  const activeModelSet = new Set<ModelKey>();
  let domesticHoursUsed = 0;

  // Stage A + B: 逐小时 5 模型融合 + 国内高精 24h 融合
  let fused: HourlyPoint[] = baseHourly48.map((baseH, idx): HourlyPoint => {
    const hourKey = baseH.time.slice(0, 13);
    const mIdx = timeIdxMap.get(hourKey);
    const decay = Math.exp(-idx / 72); // 0h=1.0, 24h=0.72, 48h=0.51

    let modelTemp = baseH.temp;
    let modelPrecip = baseH.precip;
    let modelProb = baseH.prob;

    if (mHourly && mIdx !== undefined) {
      const tEntries: { val: number; w: number }[] = [];
      const pEntries: { val: number; w: number }[] = [];

      for (const mk of HOURLY_PHYSICAL_MODELS) {
        const mid = modelIdByKey[mk];
        const cal = calByKey[mk];
        const w = cal?.dynamicWeight || 0.2;
        const bias = cal?.calibrated ? cal.bias * decay : 0;

        const tArr = mHourly[`temperature_2m_${mid}`] as (number | null)[] | undefined;
        const pArr = mHourly[`precipitation_${mid}`] as (number | null)[] | undefined;
        const tv = tArr?.[mIdx];
        const pv = pArr?.[mIdx];

        if (typeof tv === 'number' && Number.isFinite(tv)) {
          tEntries.push({ val: tv - bias, w });
          activeModelSet.add(mk);
        }
        if (typeof pv === 'number' && Number.isFinite(pv)) {
          pEntries.push({ val: Math.max(0, pv), w });
        }
      }

      if (tEntries.length >= 2) {
        const vals = tEntries.map((e) => e.val);
        const med = median(vals);
        const mad = median(vals.map((v) => Math.abs(v - med)));
        const guard = Math.max(3.5, 3 * mad);
        let wSum = 0;
        let vSum = 0;
        for (const e of tEntries) {
          const effW = Math.abs(e.val - med) > guard ? e.w * 0.05 : e.w;
          wSum += effW;
          vSum += effW * e.val;
        }
        if (wSum > 0) modelTemp = +(vSum / wSum).toFixed(1);
      }

      if (pEntries.length >= 2) {
        let totalW = 0;
        let wetW = 0;
        const wets: { val: number; w: number }[] = [];
        for (const p of pEntries) {
          totalW += p.w;
          if (p.val >= 0.15) {
            wetW += p.w;
            wets.push(p);
          }
        }
        const voteProb = totalW > 0 ? (wetW / totalW) * 100 : 0;
        modelProb = Math.round(clamp(0.55 * voteProb + 0.45 * baseH.prob, 0, 100));
        if (voteProb < 30) {
          modelPrecip = 0;
        } else {
          wets.sort((a, b) => a.val - b.val);
          const wetTotal = wets.reduce((s, x) => s + x.w, 0);
          let acc = 0;
          let q60 = wets[wets.length - 1].val;
          for (const item of wets) {
            acc += item.w;
            if (acc / wetTotal >= 0.6) {
              q60 = item.val;
              break;
            }
          }
          modelPrecip = +q60.toFixed(1);
        }
      }
    }

    let finalTemp = modelTemp;
    let finalPrecip = modelPrecip;
    let finalProb = modelProb;
    let finalHumidity = baseH.humidity;
    let finalWind = baseH.wind;
    let finalWindDir = baseH.windDir;
    let finalCode = baseH.code;
    let finalWxKey = baseH.wxKey;

    // 融合国内高精 24h 逐小时（和风 1km 格点模型+站点+AI 融合，或旧版站点逐时）
    const dom = domByHour.get(hourKey);
    if (dom) {
      domesticHoursUsed++;
      const is1kmGrid = domesticResolutionKm <= 2;
      const wDom = is1kmGrid
        ? idx < 6
          ? 0.78
          : idx < 12
            ? 0.68
            : 0.55
        : idx < 6
          ? 0.72
          : idx < 12
            ? 0.62
            : 0.5;
      finalTemp = +(wDom * dom.temp + (1 - wDom) * modelTemp).toFixed(1);
      finalProb = Math.round(clamp(0.65 * dom.prob + 0.35 * modelProb, 0, 100));
      // 国内短临降水信号优先保留，防止全球粗网格把局地阵雨抹成 0
      if (dom.precip >= 0.1 || modelPrecip >= 0.1) {
        finalPrecip = +(Math.max(dom.precip, 0.65 * dom.precip + 0.35 * modelPrecip)).toFixed(1);
      } else {
        finalPrecip = 0;
      }
      if (typeof dom.humidity === 'number') {
        finalHumidity = Math.round(0.7 * dom.humidity + 0.3 * baseH.humidity);
      }
      if (typeof dom.wind === 'number') {
        finalWind = +(0.7 * dom.wind + 0.3 * baseH.wind).toFixed(1);
      }
      if (typeof dom.windDir === 'number') {
        finalWindDir = dom.windDir;
      }
      if (idx < 20) {
        finalCode = dom.wmoCode;
        finalWxKey = dom.wxKey;
      }
      // 防止标称「多云」掩盖已达标的融合降水信号（按当前气温同相态升格）
      if (finalCode <= 3 && (finalPrecip >= 2.5 || finalPrecip >= 0.25 || (finalPrecip >= 0.1 && finalProb >= 48))) {
        const rawP = getPrecipPhase(2, finalWxKey, finalTemp);
        const up = upgradePrecipCodeInPhase(
          rawP === 'none' ? 'rain' : rawP,
          finalPrecip >= 2.5 ? 'moderate' : 'drizzle'
        );
        finalCode = up.code;
        finalWxKey = up.wxKey;
      }
    } else {
      // 无国内逐小时数据时，保证降水与天气图标物理一致（按当前气温同相态升格）
      if (finalCode <= 3 && finalPrecip >= 0.3) {
        const rawP = getPrecipPhase(2, finalWxKey, finalTemp);
        const up = upgradePrecipCodeInPhase(
          rawP === 'none' ? 'rain' : rawP,
          finalPrecip >= 2.5 ? 'moderate' : 'light'
        );
        finalCode = up.code;
        finalWxKey = up.wxKey;
      } else if (finalPrecip < 0.1 && finalProb < 25 && isPrecipWmoCode(finalCode, finalWxKey)) {
        finalCode = 2;
        finalWxKey = undefined;
      }
    }

    const tempShift = finalTemp - baseH.temp;
    return {
      ...baseH,
      temp: finalTemp,
      apparent: +(baseH.apparent + tempShift).toFixed(1),
      humidity: finalHumidity,
      wind: finalWind,
      windDir: finalWindDir,
      precip: finalPrecip,
      prob: finalProb,
      code: finalCode,
      wxKey: finalWxKey,
    };
  });

  // Stage C: 地面实况站 0–6h 指数平滑锚定
  // 当 fused[0] 本身是「现在」时，严格对齐实测值；当 fused 均为未来整点（由调用方独立前置「现在」）时，仅做 +1h..+6h 温度平滑锚定
  if (obsTemp !== null && Number.isFinite(obsTemp) && fused.length > 0) {
    const hasNowSlot = fused[0].hourLabel === '现在';
    const anchored = applyObsAnchoring(fused, fused[0].temp, obsTemp, hasNowSlot ? 0 : 1);
    fused = anchored.hourly48;
    if (hasNowSlot) {
      fused[0] = {
        ...fused[0],
        temp: +obsTemp.toFixed(1),
        code: obsCode ?? fused[0].code,
        humidity: obsHumidity ?? fused[0].humidity,
        wind: obsWind ?? fused[0].wind,
        windDir: obsWindDir ?? fused[0].windDir,
      };
    }
  }

  return {
    hourly48: fused,
    fusedModelsCount: activeModelSet.size,
    domesticHoursUsed,
  };
}

export function isRainWmoCode(code: number): boolean {
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
}

function isHourlyRainLike(h: HourlyPoint): boolean {
  return isHourlyRainPoint(h);
}

/**
 * 单向权威同步环（短临雷达/实况 → 24 小时逐时）：
 * - 严格保护 idx === 0（「现在」必须 100% 镜像上方主实况 `current`，绝不反向把非降水的「现在」篡改小雨）；
 * - 若当下已经出现降水（isSurfaceRainingNow 且 next[0] 为降水态），在同相态内同步充实「现在」的降水量与概率；
 * - 若当下未降水但未来 1–2h 有高置信连续降水带靠近，精准按时刻在对应槽位同相态内映射回写到未来整点（至少 idx >= 1）。
 */
export function reconcileMinutelyToHourly(
  hourly48: HourlyPoint[],
  minutelyRain: MinutelyRainData | null,
  currentPrecip = 0,
  nowMs: number = Date.now(),
  currentHumidity = 75
): HourlyPoint[] {
  if (!hourly48.length || (!minutelyRain && currentPrecip < 0.1)) return hourly48;
  const band = evaluateMinutelyRainBand(
    minutelyRain,
    currentPrecip,
    nowMs,
    currentHumidity,
    hourly48[0]?.code ?? 61,
    hourly48[0]?.wxKey,
    hourly48[0]?.temp
  );
  if (!band.isHighConfidenceBand) return hourly48;

  const next = hourly48.map((h) => ({ ...h }));
  const nowIsRainSlot = isPrecipWmoCode(next[0].code, next[0].wxKey);
  const nowHourKey = next[0].time.slice(0, 13);

  const futureIdxByHour = new Map<string, number>();
  for (let i = 1; i < next.length; i++) {
    const hk = next[i].time.slice(0, 13);
    if (!futureIdxByHour.has(hk)) futureIdxByHour.set(hk, i);
  }

  const slotImpacts = new Map<number, { sumMm: number; max5m: number }>();
  const addImpact = (targetIdx: number, sumMm: number, max5m: number) => {
    if (targetIdx < 0 || targetIdx >= next.length) return;
    if (targetIdx === 0 && !(band.isSurfaceRainingNow && nowIsRainSlot)) return;
    const cur = slotImpacts.get(targetIdx) ?? { sumMm: 0, max5m: 0 };
    cur.sumMm += sumMm;
    if (max5m > cur.max5m) cur.max5m = max5m;
    slotImpacts.set(targetIdx, cur);
  };

  if (band.activePts.length > 0) {
    const ECHO_FLOOR = 0.08;
    band.activePts.forEach((item, idx) => {
      const v = Math.max(0, item.p.precip);
      if (v < ECHO_FLOOR) return;
      const ptHourKey = item.p.fxTime?.slice(0, 13) || '';
      const matchedFuture = ptHourKey ? futureIdxByHour.get(ptHourKey) : undefined;
      if (matchedFuture !== undefined) {
        addImpact(matchedFuture, v, v);
        return;
      }
      if (ptHourKey && ptHourKey === nowHourKey) {
        if (band.isSurfaceRainingNow && nowIsRainSlot) {
          addImpact(0, v, v);
        } else if (next.length > 1) {
          addImpact(1, v, v);
        }
        return;
      }
      const offsetMin = !Number.isNaN(item.fxMs) ? Math.max(0, (item.fxMs - nowMs) / 60000) : idx * 5;
      const rawOffset = Math.min(2, Math.floor(offsetMin / 60));
      const fallbackIdx =
        rawOffset === 0
          ? band.isSurfaceRainingNow && nowIsRainSlot
            ? 0
            : next.length > 1
              ? 1
              : -1
          : Math.min(next.length - 1, rawOffset);
      addImpact(fallbackIdx, v, v);
    });
  } else {
    // 无有效 5 分钟雷达点集（仅靠地面实况兜底）时，hOffset=0 仅对应当下首格，严禁在首格非降水时错推到 +1h
    band.hourImpacts.forEach(({ sumMm, max5m }, hOffset) => {
      const targetIdx =
        hOffset === 0
          ? band.isSurfaceRainingNow && nowIsRainSlot
            ? 0
            : -1
          : Math.min(next.length - 1, hOffset);
      addImpact(targetIdx, sumMm, max5m);
    });
  }

  if (band.isSurfaceRainingNow && nowIsRainSlot && !slotImpacts.has(0)) {
    slotImpacts.set(0, {
      sumMm: Math.max(0.2, currentPrecip),
      max5m: Math.max(0.12, currentPrecip / 12),
    });
  }

  if (slotImpacts.size === 0) return hourly48;

  slotImpacts.forEach(({ sumMm, max5m }, targetIdx) => {
    if (sumMm < 0.15 && max5m < 0.12) return;
    const h = next[targetIdx];
    const intensity = max5m >= 0.7 || sumMm >= 6 ? 'heavy' : max5m >= 0.25 || sumMm >= 2.0 ? 'moderate' : 'light';
    const slotPhaseRaw = getPrecipPhase(h.code, h.wxKey, h.temp);
    const fallbackNowPhase = isPrecipWmoCode(next[0].code, next[0].wxKey)
      ? getPrecipPhase(next[0].code, next[0].wxKey, next[0].temp)
      : 'none';
    const resolvedPhase: Exclude<PrecipPhase, 'none'> =
      slotPhaseRaw !== 'none'
        ? slotPhaseRaw
        : fallbackNowPhase !== 'none'
          ? fallbackNowPhase
          : 'rain';
    const upgraded = upgradePrecipCodeInPhase(resolvedPhase, intensity, h.code, h.wxKey);
    next[targetIdx] = {
      ...h,
      code: upgraded.code,
      wxKey: upgraded.wxKey ?? h.wxKey,
      precip: Math.max(h.precip, +sumMm.toFixed(1)),
      prob: Math.max(h.prob, band.isSurfaceRainingNow && targetIdx === 0 ? 95 : 85),
    };
  });
  return next;
}

export function reconcileDailyWithHourly(
  daily16: DailyForecast[],
  hourly48: HourlyPoint[]
): { daily16: DailyForecast[]; hourly48: HourlyPoint[] } {
  if (!daily16.length || !hourly48.length) return { daily16, hourly48 };

  const nextDaily = daily16.map((d) => ({ ...d }));
  const nextHourly = hourly48.map((h) => ({ ...h }));

  const idxsByDate = new Map<string, number[]>();
  nextHourly.forEach((h, idx) => {
    const dt = h.time.slice(0, 10);
    const arr = idxsByDate.get(dt);
    if (arr) arr.push(idx);
    else idxsByDate.set(dt, [idx]);
  });

  const checkDays = Math.min(3, nextDaily.length);
  for (let dIdx = 0; dIdx < checkDays; dIdx++) {
    const day = nextDaily[dIdx];
    const indices = idxsByDate.get(day.date);
    if (!indices || !indices.length) continue;

    let hSum = 0;
    let hMaxProb = 0;
    let rainCount = 0;
    for (const hi of indices) {
      const h = nextHourly[hi];
      hSum += Math.max(0, h.precip);
      if (h.prob > hMaxProb) hMaxProb = h.prob;
      if (isHourlyRainLike(h)) rainCount++;
    }
    const nowSlot = nextHourly[0];
    const nowIsDry = !nowSlot || (!isPrecipWmoCode(nowSlot.code, nowSlot.wxKey) && nowSlot.precip <= 0);
    // 今日中下午剩余整点数虽不足 16 格，但只要白天/傍晚仍有 >=6 小时覆盖、当下实况无降水且日总降水量 <1.5mm，允许及时收敛虚报假降水
    const hasFullCoverage =
      dIdx === 0
        ? indices.length >= 16 || (indices.length >= 6 && nowIsDry && day.precip < 1.5)
        : indices.length >= 16;
    const dailyIsRain = isPrecipWmoCode(day.code, day.wxKey);

    if (hasFullCoverage && dailyIsRain && rainCount === 0) {
      if (hSum >= 0.35 || hMaxProb >= 42) {
        // 逐时确实存在弱降水信号（如午后 0.2~0.4mm），按当日相态提亮未来整点（严禁篡改 idx=0「现在」）
        const futureIndices = indices.filter((hi) => hi > 0);
        if (futureIndices.length > 0) {
          const dayPhaseRaw = getPrecipPhase(day.code, day.wxKey, (day.tmax + day.tmin) / 2);
          const dayPhase: Exclude<PrecipPhase, 'none'> = dayPhaseRaw === 'none' ? 'rain' : dayPhaseRaw;
          const wetCandidates = futureIndices
            .filter((hi) => nextHourly[hi].precip >= 0.1 || nextHourly[hi].prob >= 35)
            .sort(
              (a, b) =>
                nextHourly[b].precip * 100 +
                nextHourly[b].prob -
                (nextHourly[a].precip * 100 + nextHourly[a].prob)
            );
          const toPromote = wetCandidates.length ? wetCandidates.slice(0, 3) : [futureIndices[0]];
          for (const hi of toPromote) {
            const h = nextHourly[hi];
            const up = upgradePrecipCodeInPhase(dayPhase, h.precip >= 1.5 ? 'light' : 'drizzle');
            nextHourly[hi] = {
              ...h,
              code: up.code,
              wxKey: up.wxKey,
              prob: Math.max(h.prob, Math.min(68, Math.round(day.prob * 0.85))),
            };
          }
        }
      } else {
        // 1km + 5模型逐时全天共识极微/无降水：收敛日预报为阴/多云，消除日/时矛盾
        const nextCode = hMaxProb >= 22 || hSum >= 0.1 ? 3 : 2;
        nextDaily[dIdx] = {
          ...day,
          code: nextCode,
          wxKey: undefined,
          nightCode: nextCode === 3 ? 3 : 2,
          nightWxKey: undefined,
          precip: +hSum.toFixed(1),
          prob: Math.round(clamp(0.6 * hMaxProb + 0.4 * day.prob, 0, 45)),
        };
      }
    } else if (!dailyIsRain && rainCount > 0 && (hSum >= 0.4 || hMaxProb >= 55)) {
      const phaseCounts = new Map<Exclude<PrecipPhase, 'none'>, number>();
      for (const hi of indices) {
        const h = nextHourly[hi];
        if (!isHourlyRainLike(h)) continue;
        const p = getPrecipPhase(h.code, h.wxKey, h.temp);
        const eff: Exclude<PrecipPhase, 'none'> = p === 'none' ? 'rain' : p;
        phaseCounts.set(eff, (phaseCounts.get(eff) ?? 0) + 1);
      }
      let dominantPhase: Exclude<PrecipPhase, 'none'> = 'rain';
      let bestCount = -1;
      for (const [p, cnt] of phaseCounts.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt;
          dominantPhase = p;
        }
      }
      const intensity = hSum >= 10 ? 'moderate' : hSum >= 1.5 ? 'light' : 'drizzle';
      const up = upgradePrecipCodeInPhase(dominantPhase, intensity);
      const upNight = upgradePrecipCodeInPhase(dominantPhase, 'light');
      const shouldPromoteNight = hSum >= 1.5 || dominantPhase !== 'rain';
      nextDaily[dIdx] = {
        ...day,
        code: up.code,
        wxKey: up.wxKey,
        nightCode: shouldPromoteNight ? upNight.code : day.nightCode,
        nightWxKey: shouldPromoteNight ? upNight.wxKey : day.nightWxKey,
        precip: Math.max(day.precip, +hSum.toFixed(1)),
        prob: Math.max(day.prob, hMaxProb),
      };
    }
  }

  return { daily16: nextDaily, hourly48: nextHourly };
}

/**
 * Stage 3: 1–16 天确定性融合 + 17–40 天 ECMWF EC46 51 成员集合
 * 并在 Day 16 → Day 17 接口处执行边界异常锚定，彻底消除断崖跳变。
 */
export function buildDaily40WithAnchoring(
  seasonalJson: { daily?: Record<string, unknown> } | null,
  daily16: DailyForecast[]
): Daily40Point[] {
  const result: Daily40Point[] = [];

  for (let i = 0; i < Math.min(16, daily16.length); i++) {
    const d = daily16[i];
    const halfBand = Math.max(0.8, d.spreadMax / 2);
    result.push({
      date: d.date,
      dayIndex: i + 1,
      tier: 'deterministic',
      tmax: d.tmax,
      tmin: d.tmin,
      tmean: +((d.tmax + d.tmin) / 2).toFixed(1),
      p10: +(d.tmin - halfBand).toFixed(1),
      p90: +(d.tmax + halfBand).toFixed(1),
      precip: d.precip,
      prob: d.prob,
      code: d.code,
      wxKey: d.wxKey,
    });
  }

  if (seasonalJson?.daily && Array.isArray(seasonalJson.daily.time)) {
    const dObj = seasonalJson.daily;
    const times = dObj.time as string[];
    const keys = Object.keys(dObj);
    const maxKeys = keys.filter((k) => /^temperature_2m_max(_member\d+)?$/.test(k));
    const minKeys = keys.filter((k) => /^temperature_2m_min(_member\d+)?$/.test(k));
    const precKeys = keys.filter((k) => /^precipitation_sum(_member\d+)?$/.test(k));

    // 计算 Day 15–16 边界偏移量（融合值 - EC46 中位数）以做平滑衔接
    const bridgeDates = new Set(result.slice(-2).map((r) => r.date));
    const bridgeMaxDiffs: number[] = [];
    const bridgeMinDiffs: number[] = [];

    times.forEach((dt, idx) => {
      if (!bridgeDates.has(dt)) return;
      const ref = result.find((r) => r.date === dt);
      if (!ref) return;
      const mVals = maxKeys
        .map((k) => (dObj[k] as number[])?.[idx])
        .filter((v) => typeof v === 'number' && Number.isFinite(v))
        .sort((a, b) => a - b);
      const nVals = minKeys
        .map((k) => (dObj[k] as number[])?.[idx])
        .filter((v) => typeof v === 'number' && Number.isFinite(v))
        .sort((a, b) => a - b);
      if (mVals.length && nVals.length) {
        bridgeMaxDiffs.push(ref.tmax - quantile(mVals, 0.5));
        bridgeMinDiffs.push(ref.tmin - quantile(nVals, 0.5));
      }
    });

    const maxBridgeOffset = bridgeMaxDiffs.length
      ? clamp(bridgeMaxDiffs.reduce((a, b) => a + b, 0) / bridgeMaxDiffs.length, -4, 4)
      : 0;
    const minBridgeOffset = bridgeMinDiffs.length
      ? clamp(bridgeMinDiffs.reduce((a, b) => a + b, 0) / bridgeMinDiffs.length, -4, 4)
      : 0;

    const existing = new Set(result.map((r) => r.date));
    const lastDetDate = result.length > 0 ? result[result.length - 1].date : '';
    let seasonalStep = 0;

    for (let idx = 0; idx < times.length && result.length < 40; idx++) {
      const dt = times[idx];
      // 铁律：严禁将早于或等于前 15/16 天末尾的过期缓存日期（如跨零点残留的昨天）倒插到第 16 天之后！
      if (!dt || (lastDetDate && dt <= lastDetDate) || existing.has(dt)) continue;

      const maxVals = maxKeys
        .map((k) => (dObj[k] as number[])?.[idx])
        .filter((v) => typeof v === 'number' && Number.isFinite(v))
        .sort((a, b) => a - b);
      const minVals = minKeys
        .map((k) => (dObj[k] as number[])?.[idx])
        .filter((v) => typeof v === 'number' && Number.isFinite(v))
        .sort((a, b) => a - b);
      const precVals = precKeys
        .map((k) => (dObj[k] as number[])?.[idx])
        .filter((v) => typeof v === 'number' && Number.isFinite(v))
        .sort((a, b) => a - b);

      if (!maxVals.length || !minVals.length) continue;

      seasonalStep += 1;
      const bridgeWeight = Math.exp(-seasonalStep / 4); // 第17天~0.78，第24天~0.13，平滑释放原始EC46信号

      const tmax = +(quantile(maxVals, 0.5) + maxBridgeOffset * bridgeWeight).toFixed(1);
      const tmin = +(quantile(minVals, 0.5) + minBridgeOffset * bridgeWeight).toFixed(1);
      const p10 = +(
        (minVals.length >= 5 ? quantile(minVals, 0.1) : tmin - 2.6) +
        minBridgeOffset * bridgeWeight
      ).toFixed(1);
      const p90 = +(
        (maxVals.length >= 5 ? quantile(maxVals, 0.9) : tmax + 2.6) +
        maxBridgeOffset * bridgeWeight
      ).toFixed(1);

      const precip = precVals.length ? +quantile(precVals, 0.5).toFixed(1) : 0;
      const wetCount = precVals.filter((v) => v >= 0.8).length;
      const prob = precVals.length >= 3 ? Math.round((wetCount / precVals.length) * 100) : precip >= 1 ? 58 : 22;
      const safeTmax = Math.max(tmax, tmin + 1);
      const tmean = +((safeTmax + tmin) / 2).toFixed(1);
      let code = prob >= 30 ? 3 : 2;
      let wxKey: WxKey | undefined;
      if (precip >= 6 || precip >= 1.2 || prob >= 48) {
        const sPhaseRaw = getPrecipPhase(2, undefined, tmean);
        const sPhase: Exclude<PrecipPhase, 'none'> = sPhaseRaw === 'none' ? 'rain' : sPhaseRaw;
        const up = upgradePrecipCodeInPhase(sPhase, precip >= 6 ? 'moderate' : 'light');
        code = up.code;
        wxKey = up.wxKey;
      }

      result.push({
        date: dt,
        dayIndex: result.length + 1,
        tier: 'seasonal',
        tmax: safeTmax,
        tmin,
        tmean,
        p10,
        p90,
        precip,
        prob,
        code,
        wxKey,
      });
    }
  }

  // 若次季节返回不足 40 天，按最后 5 天自身均温平滑阻尼延续（不硬编码单一城市冬季均温）
  const tailSlice = result.slice(-5);
  const anchorMax = tailSlice.length
    ? tailSlice.reduce((s, d) => s + d.tmax, 0) / tailSlice.length
    : 14;
  const anchorMin = tailSlice.length
    ? tailSlice.reduce((s, d) => s + d.tmin, 0) / tailSlice.length
    : 6;

  while (result.length < 40 && result.length > 0) {
    const last = result[result.length - 1];
    const iso = shiftYmd(last.date, 1);
    if (!iso) break;
    const wave = Math.sin(result.length * 0.45) * 1.4;
    const tmax = +(last.tmax * 0.78 + anchorMax * 0.22 + wave * 0.4).toFixed(1);
    const tmin = +(last.tmin * 0.78 + anchorMin * 0.22 + wave * 0.35).toFixed(1);
    result.push({
      date: iso,
      dayIndex: result.length + 1,
      tier: 'seasonal',
      tmax: Math.max(tmax, tmin + 1.5),
      tmin,
      tmean: +((tmax + tmin) / 2).toFixed(1),
      p10: +(tmin - 3.0).toFixed(1),
      p90: +(tmax + 3.0).toFixed(1),
      precip: 0.4,
      prob: 24,
      code: 2,
    });
  }

  return result;
}

/**
 * 40 天关键过程统计：降温次数、降雨日数、极值日、连续降雨/晴好窗口
 */
export function analyzeDaily40(days: Daily40Point[]): WeatherStats40 {
  const maxDay = days.reduce((a, b) => (b.tmax > a.tmax ? b : a), days[0]);
  const minDay = days.reduce((a, b) => (b.tmin < a.tmin ? b : a), days[0]);
  const isRainDay = (d: Daily40Point) =>
    d.tier === 'deterministic' ? d.precip >= 1.0 || d.prob >= 55 : d.prob >= 45 || d.precip >= 1.2;

  const rainDays = days.filter(isRainDay).length;
  const coldDays = days.filter((d) => d.tmin <= 4).length;

  // 基于国标 GB/T 20484 与体感最高温双轨的精确降温过程识别（先定高温峰值、再定真实起降日）
  const coolingEvents: CoolingEvent[] = detectAccurateCoolingEvents(days);

  // 未来 15 天内最长连续降水窗口 & 晴好窗口
  const d15 = days.slice(0, 15);
  let longestRain: WeatherStats40['longestRain'] = null;
  let rLen = 0;
  let rStart = 0;
  let rSum = 0;
  d15.forEach((d, idx) => {
    if (isRainDay(d)) {
      if (rLen === 0) rStart = idx;
      rLen++;
      rSum += d.precip;
      if (!longestRain || rSum > longestRain.totalMm) {
        longestRain = { startDate: d15[rStart].date, length: rLen, totalMm: +rSum.toFixed(1) };
      }
    } else {
      rLen = 0;
      rSum = 0;
    }
  });

  let longestDry: WeatherStats40['longestDry'] = null;
  let dryLen = 0;
  let dryStart = 0;
  d15.forEach((d, idx) => {
    if (d.precip < 0.5 && d.prob < 35) {
      if (dryLen === 0) dryStart = idx;
      dryLen++;
      if (!longestDry || dryLen > longestDry.length) {
        longestDry = { startDate: d15[dryStart].date, length: dryLen };
      }
    } else {
      dryLen = 0;
    }
  });

  return {
    maxDay,
    minDay,
    rainDays,
    coldDays,
    coolingEvents,
    coolingCount: coolingEvents.length,
    longestRain,
    longestDry,
  };
}
