import type { CityLocation, ModelKey, PrecipPhase, WxKey } from '../types/weather';

export const DEFAULT_SEED_ID = 'default-seed';

export const DEFAULT_CITIES: CityLocation[] = [
  {
    id: DEFAULT_SEED_ID,
    name: '北京市',
    admin: '直辖市',
    lat: 39.9042,
    lon: 116.4074,
  },
];

export const HOT_CITIES: CityLocation[] = [
  { id: 'beijing', name: '北京市', admin: '直辖市', lat: 39.9042, lon: 116.4074 },
  { id: 'shanghai', name: '上海市', admin: '直辖市', lat: 31.2304, lon: 121.4737 },
  { id: 'hangzhou', name: '杭州市', admin: '浙江省', lat: 30.2741, lon: 120.1551 },
  { id: 'shenzhen', name: '深圳市', admin: '广东省', lat: 22.5431, lon: 114.0579 },
  { id: 'guangzhou', name: '广州市', admin: '广东省', lat: 23.1291, lon: 113.2644 },
  { id: 'chengdu', name: '成都市', admin: '四川省', lat: 30.5728, lon: 104.0668 },
  { id: 'nanjing', name: '南京市', admin: '江苏省', lat: 32.0603, lon: 118.7969 },
  { id: 'wuhan', name: '武汉市', admin: '湖北省', lat: 30.5928, lon: 114.3055 },
  { id: 'xian', name: '西安市', admin: '陕西省', lat: 34.3416, lon: 108.9398 },
  { id: 'chongqing', name: '重庆市', admin: '直辖市', lat: 29.563, lon: 106.5516 },
  { id: 'hongkong', name: '香港', admin: '香港特别行政区', lat: 22.3193, lon: 114.1694 },
  { id: 'taipei', name: '台北', admin: '台湾省', lat: 25.033, lon: 121.5654 },
];

export interface ModelMeta {
  key: ModelKey;
  modelId: string;
  label: string;
  shortLabel: string;
  org: string;
  color: string;
  priorWeight: number;
  rainThresholdMm: number; // AIFS 滤除毛毛雨过报提高阈值
}

export const MODEL_LIST: ModelMeta[] = [
  {
    key: 'ecmwf',
    modelId: 'ecmwf_ifs025',
    label: 'ECMWF IFS（欧洲物理）',
    shortLabel: '欧洲IFS',
    org: '欧洲中期天气预报中心',
    color: '#2A6478',
    priorWeight: 0.25,
    rainThresholdMm: 0.3,
  },
  {
    key: 'aifs',
    modelId: 'ecmwf_aifs025_single',
    label: 'ECMWF AIFS（欧洲AI）',
    shortLabel: '欧洲AIFS',
    org: 'ECMWF AI 气象大模型',
    color: '#7B618F',
    priorWeight: 0.21,
    rainThresholdMm: 0.6, // 实测论文结论：提高门槛过滤 AI 毛毛雨过报
  },
  {
    key: 'icon',
    modelId: 'icon_seamless',
    label: 'DWD ICON（德国11km）',
    shortLabel: '德国ICON',
    org: '德国气象局',
    color: '#4F8F76',
    priorWeight: 0.16,
    rainThresholdMm: 0.3,
  },
  {
    key: 'jma',
    modelId: 'jma_seamless',
    label: 'JMA（日本气象厅）',
    shortLabel: '日本JMA',
    org: '日本气象厅东亚加密',
    color: '#C99848',
    priorWeight: 0.15,
    rainThresholdMm: 0.3,
  },
  {
    key: 'cma',
    modelId: 'cma_grapes_global',
    label: 'CMA GRAPES（中国气象局）',
    shortLabel: '中国CMA',
    org: '中国气象局全球模式',
    color: '#C86D44',
    priorWeight: 0.13,
    rainThresholdMm: 0.3,
  },
  {
    key: 'gfs',
    modelId: 'gfs_seamless',
    label: 'NOAA GFS（美国气象局）',
    shortLabel: '美国GFS',
    org: '美国国家海洋大气局',
    color: '#6B7E8C',
    priorWeight: 0.10,
    rainThresholdMm: 0.3,
  },
];

export interface WmoInfo {
  text: string;
  shortText: string;
  kind: 'sun' | 'partly' | 'cloud' | 'fog' | 'drizzle' | 'rain' | 'heavy-rain' | 'snow' | 'thunder';
  scene: 'sunny' | 'rainy';
}

export const WMO_CODES: Record<number, WmoInfo> = {
  0: { text: '晴', shortText: '晴', kind: 'sun', scene: 'sunny' },
  1: { text: '大部晴朗', shortText: '晴', kind: 'sun', scene: 'sunny' },
  2: { text: '多云', shortText: '多云', kind: 'partly', scene: 'sunny' },
  3: { text: '阴', shortText: '阴', kind: 'cloud', scene: 'rainy' },
  45: { text: '雾', shortText: '雾', kind: 'fog', scene: 'rainy' },
  48: { text: '冻雾', shortText: '冻雾', kind: 'fog', scene: 'rainy' },
  51: { text: '小毛毛雨', shortText: '小雨', kind: 'drizzle', scene: 'rainy' },
  53: { text: '毛毛雨', shortText: '小雨', kind: 'drizzle', scene: 'rainy' },
  55: { text: '密毛毛雨', shortText: '小雨', kind: 'drizzle', scene: 'rainy' },
  61: { text: '小雨', shortText: '小雨', kind: 'rain', scene: 'rainy' },
  63: { text: '中雨', shortText: '中雨', kind: 'rain', scene: 'rainy' },
  65: { text: '大雨', shortText: '大雨', kind: 'heavy-rain', scene: 'rainy' },
  66: { text: '冻雨', shortText: '冻雨', kind: 'rain', scene: 'rainy' },
  67: { text: '强冻雨', shortText: '冻雨', kind: 'heavy-rain', scene: 'rainy' },
  71: { text: '小雪', shortText: '小雪', kind: 'snow', scene: 'rainy' },
  73: { text: '中雪', shortText: '中雪', kind: 'snow', scene: 'rainy' },
  75: { text: '大雪', shortText: '大雪', kind: 'snow', scene: 'rainy' },
  77: { text: '米雪', shortText: '小雪', kind: 'snow', scene: 'rainy' },
  80: { text: '阵雨', shortText: '阵雨', kind: 'rain', scene: 'rainy' },
  81: { text: '中阵雨', shortText: '中雨', kind: 'rain', scene: 'rainy' },
  82: { text: '强阵雨', shortText: '暴雨', kind: 'heavy-rain', scene: 'rainy' },
  85: { text: '阵雪', shortText: '阵雪', kind: 'snow', scene: 'rainy' },
  86: { text: '强阵雪', shortText: '大雪', kind: 'snow', scene: 'rainy' },
  95: { text: '雷阵雨', shortText: '雷雨', kind: 'thunder', scene: 'rainy' },
  96: { text: '雷雨冰雹', shortText: '雷雹', kind: 'thunder', scene: 'rainy' },
  99: { text: '强雷雨', shortText: '强雷', kind: 'thunder', scene: 'rainy' },
};

export const WX_KEY_INFO: Record<WxKey, WmoInfo> = {
  sleet: { text: '雨夹雪', shortText: '雨夹雪', kind: 'snow', scene: 'rainy' },
  haze: { text: '霾', shortText: '霾', kind: 'fog', scene: 'rainy' },
  dust: { text: '扬沙', shortText: '扬沙', kind: 'fog', scene: 'rainy' },
  sandstorm: { text: '沙尘暴', shortText: '沙尘暴', kind: 'fog', scene: 'rainy' },
  hail: { text: '雷雨冰雹', shortText: '雷雹', kind: 'thunder', scene: 'rainy' },
};

export function getWeatherInfo(code: number, wxKey?: WxKey): WmoInfo {
  if (wxKey && WX_KEY_INFO[wxKey]) {
    return WX_KEY_INFO[wxKey];
  }
  return WMO_CODES[code] ?? { text: '多云', shortText: '多云', kind: 'partly', scene: 'sunny' };
}

export function getWmoInfo(code: number, wxKey?: WxKey): WmoInfo {
  return getWeatherInfo(code, wxKey);
}

/**
 * 全链路唯一相态真相源：
 * 优先级：wxKey > 上游明确天象码（雪 71..77/85..86、冻雨 66/67、冰雹 96/99、雨 51..65/80..82/95）
 * > 仅在 code <= 3 且无 wxKey 的纯水量反推场景下结合气温判定（<=0.5°C 雪，<=2.5°C 雨夹雪，>2.5°C 雨）。
 */
export function getPrecipPhase(code: number, wxKey?: WxKey, tempC?: number): PrecipPhase {
  if (wxKey === 'sleet') return 'sleet';
  if (wxKey === 'hail') return 'hail';
  if (wxKey === 'haze' || wxKey === 'dust' || wxKey === 'sandstorm') return 'none';

  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code === 66 || code === 67) return 'freezing_rain';
  if (code === 96 || code === 99) return 'hail';
  if ((code >= 51 && code <= 65) || (code >= 80 && code <= 82) || code === 95) return 'rain';

  if (code <= 3 && typeof tempC === 'number' && Number.isFinite(tempC)) {
    if (tempC <= 0.5) return 'snow';
    if (tempC <= 2.5) return 'sleet';
    return 'rain';
  }
  return 'none';
}

export function isPrecipWmoCode(code: number, wxKey?: WxKey): boolean {
  return getPrecipPhase(code, wxKey) !== 'none';
}

export type PrecipIntensityLevel = 'drizzle' | 'light' | 'moderate' | 'heavy';

/**
 * 同相态强度升降级：绝不跨相态将雪/雨夹雪/冻雨/冰雹改写为液态雨码。
 */
export function upgradePrecipCodeInPhase(
  phase: Exclude<PrecipPhase, 'none'>,
  intensity: PrecipIntensityLevel,
  baseCode?: number,
  baseWxKey?: WxKey
): { code: number; wxKey?: WxKey } {
  if (phase === 'sleet') {
    return { code: 71, wxKey: 'sleet' };
  }
  if (phase === 'hail') {
    return { code: baseCode === 99 ? 99 : 96, wxKey: baseWxKey === 'hail' || baseCode !== 99 ? 'hail' : undefined };
  }
  if (phase === 'freezing_rain') {
    const target = intensity === 'heavy' || intensity === 'moderate' ? 67 : 66;
    return { code: baseCode === 67 ? 67 : target };
  }
  if (phase === 'snow') {
    if (baseCode === 85 || baseCode === 86) {
      return { code: intensity === 'heavy' || baseCode === 86 ? 86 : 85 };
    }
    const target = intensity === 'heavy' ? 75 : intensity === 'moderate' ? 73 : 71;
    if (baseCode && baseCode >= 71 && baseCode <= 75) {
      return { code: Math.max(baseCode, target) };
    }
    if (baseCode === 77 && intensity !== 'heavy' && intensity !== 'moderate') {
      return { code: 77 };
    }
    return { code: target };
  }
  if (baseCode && baseCode >= 95) {
    return { code: baseCode, wxKey: baseWxKey };
  }
  if (baseCode && baseCode >= 80 && baseCode <= 82) {
    const targetShower = intensity === 'heavy' ? 82 : intensity === 'moderate' ? 81 : 80;
    return { code: Math.max(baseCode, targetShower) };
  }
  const targetRain =
    intensity === 'heavy' ? 65 : intensity === 'moderate' ? 63 : intensity === 'light' ? 61 : 51;
  if (baseCode && baseCode >= 51 && baseCode <= 65) {
    return { code: Math.max(baseCode, targetRain) };
  }
  return { code: targetRain };
}

/**
 * 相态感知降水词：保留阵雨、小雪/中雪/大雪、雨夹雪、冻雨、雷雨冰雹，仅在同相态内按强度调节。
 */
export function formatPhasePrecipWord(
  code: number,
  wxKey: WxKey | undefined,
  intensity: 'light' | 'moderate' | 'heavy',
  tempC?: number
): string {
  const rawPhase = getPrecipPhase(code, wxKey, tempC);
  const phase = rawPhase === 'none' ? 'rain' : rawPhase;
  if (phase === 'sleet') return '雨夹雪';
  if (phase === 'freezing_rain') return intensity === 'heavy' || code === 67 ? '强冻雨' : '冻雨';
  if (phase === 'hail') return '雷雨冰雹';
  if (phase === 'snow') {
    if (code === 85 || code === 86) return intensity === 'heavy' || code === 86 ? '强阵雪' : '阵雪';
    const baseRank = code === 75 ? 2 : code === 73 ? 1 : 0;
    const intRank = intensity === 'heavy' ? 2 : intensity === 'moderate' ? 1 : 0;
    const rank = Math.max(baseRank, intRank);
    return rank >= 2 ? '大雪' : rank === 1 ? '中雪' : '小雪';
  }
  if (code >= 95) return code === 99 ? '强雷阵雨' : '雷阵雨';
  if (code >= 80 && code <= 82) {
    if (code === 82 || intensity === 'heavy') return '强阵雨';
    if (code === 81) return '中阵雨';
    return '阵雨';
  }
  const baseRank = code === 65 ? 2 : code === 63 ? 1 : 0;
  const intRank = intensity === 'heavy' ? 2 : intensity === 'moderate' ? 1 : 0;
  const rank = Math.max(baseRank, intRank);
  return rank >= 2 ? '大雨' : rank === 1 ? '中雨' : '小雨';
}
