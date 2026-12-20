export type ModelKey = 'ecmwf' | 'aifs' | 'cma' | 'jma' | 'gfs' | 'icon';

export type WxKey = 'sleet' | 'haze' | 'dust' | 'sandstorm' | 'hail';

export type PrecipPhase = 'rain' | 'snow' | 'sleet' | 'freezing_rain' | 'hail' | 'none';

export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type DataTheme = 'xuanzhi' | 'xuanmi';
export type AqiColorKey = 'jade' | 'ochre' | 'amber' | 'rose' | 'purple' | 'maroon';

export interface CityLocation {
  id: string;
  name: string;        // e.g., "余杭区" or "西湖区 · 断桥"
  admin?: string;      // e.g., "浙江省 · 杭州市"
  lat: number;
  lon: number;
  isCurrentGps?: boolean;
}

export interface CurrentWeather {
  temp: number;
  apparent: number;
  humidity: number;
  windSpeed: number;
  windGust: number;
  windDir: number;
  pressure: number;
  cloudCover: number;
  precip: number;
  code: number;
  wxKey?: WxKey;
  isDay: boolean;
  obsAnchored?: boolean;  // 是否由和风国内实况/1km 格点锚定修正
  resolutionKm?: number;  // 实况格点空间分辨率（如 1 表示 1km×1km）
}

export interface AirQuality {
  cnAqi: number;         // 国标 HJ 633-2012 换算
  usAqi: number;
  level: '优' | '良' | '轻度' | '中度' | '重度' | '严重';
  colorKey: AqiColorKey;
  desc: string;
  pm25: number;
  pm10: number;
  ozone: number;
  no2: number;
  source: 'cams' | 'qweather';
}

export interface HourlyPoint {
  time: string;
  hourLabel: string;
  dateLabel: string;
  temp: number;
  apparent: number;
  humidity: number;
  wind: number;
  windDir: number;
  prob: number;
  precip: number;
  code: number;
  wxKey?: WxKey;
  isDay: boolean;
  aqi: number;
  cloudCover?: number;
  cloudLow?: number;
  cloudMid?: number;
  cloudHigh?: number;
  visibilityKm?: number;
}

export interface DailyForecast {
  date: string;
  tmax: number;
  tmin: number;
  appMax: number;
  appMin: number;
  code: number;
  wxKey?: WxKey;
  nightCode: number;
  nightWxKey?: WxKey;
  precip: number;
  prob: number;
  humidity?: number;
  windMax: number;
  windDir: number;
  uvMax: number;
  sunrise: string;
  sunset: string;
  aqiEstimate: number;
  spreadMax: number;       // 当日多模型最高温极差
  fusedFromCount: number;  // 参与融合的有效模型数
}

export interface Daily40Point {
  date: string;
  dayIndex: number;        // 1..40
  tier: 'deterministic' | 'seasonal';
  tmax: number;
  tmin: number;
  tmean: number;
  p10: number;
  p90: number;
  precip: number;
  prob: number;
  code: number;
  wxKey?: WxKey;
}

export interface ModelDailySeries {
  key: ModelKey;
  modelId: string;
  label: string;
  shortLabel: string;
  color: string;
  dates: string[];
  tmax: (number | null)[];
  tmin: (number | null)[];
  precip: (number | null)[];
  available: boolean;
}

export interface ModelCalibrationStat {
  key: ModelKey;
  label: string;
  shortLabel: string;
  color: string;
  priorWeight: number;
  dynamicWeight: number;
  bias: number;            // 过去5天递减平均系统偏差 (°C)，正=偏热，负=偏冷
  mae: number;             // 过去5天平均绝对误差 (°C)
  rmse: number;            // 过去5天均方根误差 (°C)
  samples: number;
  calibrated: boolean;
  outlierDays: number;     // 15天内触发 3*MAD 离群降权天数
}

export interface CoolingEvent {
  startDate: string;
  endDate: string;
  startTemp: number;
  endTemp: number;
  drop: number;
}

export interface WeatherStats40 {
  maxDay: Daily40Point;
  minDay: Daily40Point;
  rainDays: number;
  coldDays: number;        // <= 4°C
  coolingEvents: CoolingEvent[];
  coolingCount: number;
  longestRain: { startDate: string; length: number; totalMm: number } | null;
  longestDry: { startDate: string; length: number } | null;
}

export interface MinutelyRainData {
  summary: string;
  points: { fxTime: string; precip: number }[];
  source: 'qweather';
  gridKm?: number;
  radarMode?: 'active' | 'eco';
  ecoSkipped?: boolean;
}

export interface WeatherAlert {
  id: string;
  title: string;
  level: string;
  typeName: string;
  text: string;
  pubTime: string;
  expireTime?: string;
}

export interface SourceHealthItem {
  id: string;
  name: string;
  org: string;
  status: 'ok' | 'degraded' | 'offline' | 'idle';
  ms: number;
  note: string;
}

export interface TideHourlyPoint {
  hour: number;
  hhmm: string;
  heightM: number;
  waveM: number | null;
  seaTempC: number | null;
}

export interface TideExtremum {
  type: 'high' | 'low';
  hhmm: string;
  minutesInDay: number;
  heightM: number;
}

export interface TideDayForecast {
  date: string;
  dayLabel: string;
  points: TideHourlyPoint[];
  extrema: TideExtremum[];
  minHeightM: number;
  maxHeightM: number;
  rangeM: number;
  avgWaveM: number | null;
  maxWaveM: number | null;
  seaTempC: number | null;
  foragingWindow: {
    startMin: number;
    endMin: number;
    label: string;
    lowTideTime: string;
    lowTideHeightM: number;
    grade: 'great' | 'good' | 'caution' | 'night';
    gradeLabel: string;
    tip: string;
  } | null;
}

export interface CoastalTideData {
  currentHeightM: number;
  trend: 'rising' | 'falling';
  nextTurnLabel: string;
  currentWaveM: number | null;
  currentSeaTempC: number | null;
  days: TideDayForecast[];
}

export interface WeatherBundle {
  location: CityLocation;
  timezone: string;
  elevation: number;
  updatedAt: number;
  isLive: boolean;
  fromCache: boolean;
  current: CurrentWeather;
  aqi: AirQuality;
  hourly48: HourlyPoint[];
  yesterday: DailyForecast | null;
  daily16: DailyForecast[];
  daily40: Daily40Point[];
  stats40: WeatherStats40;
  models: Record<ModelKey, ModelDailySeries>;
  calibration: ModelCalibrationStat[];
  consensus: {
    avgSpread7d: number;
    level: '高' | '中' | '低';
    summary: string;
  };
  minutelyRain: MinutelyRainData | null;
  alerts: WeatherAlert[];
  coastalTide?: CoastalTideData | null;
  sourceHealth: SourceHealthItem[];
}

export interface UserSettings {
  theme: 'xuanzhi';
  themeMode?: ThemeMode;
  qweatherKey: string;
  qweatherHost: string;
  amapKey: string;
  showDesktopFrame: boolean;
  showSunGlowBanner: boolean;
}
