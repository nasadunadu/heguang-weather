import type { CityLocation, ModelKey } from '../types/weather';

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
  45: { text: '雾', shortText: '有雾', kind: 'fog', scene: 'rainy' },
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

export function getWmoInfo(code: number): WmoInfo {
  return WMO_CODES[code] ?? { text: '多云', shortText: '多云', kind: 'partly', scene: 'sunny' };
}
