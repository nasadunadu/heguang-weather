import type { ResolvedTheme, WxKey } from '../types/weather';
import { getPrecipPhase, getWeatherInfo } from './weather';

export type AtmosphereKind =
  | 'sunny'
  | 'cloudy'
  | 'overcast'
  | 'foggy'
  | 'rainy'
  | 'snowy'
  | 'windy'
  | 'night'
  | 'night-rain';

export type CelestialKind = 'sun' | 'moon';

export interface CelestialBody {
  body: CelestialKind;
  x: number;
  y: number;
  r: number;
  artShiftY?: number;
  artFillHex?: string;
  artFillRgb?: string;
}

export interface AtmosphereTheme {
  kind: AtmosphereKind;
  label: string;
  sceneSrc: string;
  variantIndex: number;
  isDarkText: boolean;
  skyGradient: string;
  imageFilter: string;
  bottomFadeColor: string;
  solidBackdrop: string;
  hasCelestialBody: boolean;
  celestial?: CelestialBody;
}

/** 30 张在用水墨图逐张目检天体登记表：仅 4 张原画自带日月实体 */
export const SCENE_CELESTIAL: Readonly<Record<string, CelestialBody>> = {
  'night-01.jpg': {
    body: 'moon',
    x: 84.2,
    y: 10.5,
    r: 8.2,
    artShiftY: 60,
    artFillHex: '#2C386C',
    artFillRgb: '44, 56, 108',
  },
  'night-03.jpg': {
    body: 'moon',
    x: 85.1,
    y: 9.4,
    r: 19.7,
    artShiftY: 60,
    artFillHex: '#173866',
    artFillRgb: '23, 56, 102',
  },
  'sunny-01.jpg': { body: 'sun', x: 22.7, y: 57.7, r: 17.0 },
  'sunny-08.jpg': { body: 'sun', x: 30.8, y: 47.4, r: 28.5 },
};

/** 顶部 0%–82% 完全透明无渐变，仅保留最底端 18% 与下方宣纸卡片自然衔接 */
const BOTTOM_ONLY_FADE =
  'linear-gradient(180deg, rgba(245,242,235,0) 0%, rgba(245,242,235,0) 82%, rgba(245,242,235,0.72) 95%, #F5F2EB 100%)';

/** 深色玄砚 8 段融底渐变（44% 起逐阶融向 #0E1419，配合 4.5% 纸纹防 8bit 色带） */
export const BOTTOM_FADE_XUANMI =
  'linear-gradient(180deg, rgba(14,20,25,0) 0%, rgba(14,20,25,0) 44%, rgba(14,20,25,0.12) 52%, rgba(14,20,25,0.30) 58%, rgba(14,20,25,0.46) 65%, rgba(14,20,25,0.58) 72%, rgba(14,20,25,0.72) 79%, rgba(14,20,25,0.84) 86%, rgba(14,20,25,0.94) 93%, #0E1419 100%)';

const TOP_EAVE_XUANMI =
  'linear-gradient(180deg, rgba(14,20,25,0.62) 0%, rgba(14,20,25,0.56) 9%, rgba(14,20,25,0.36) 16%, rgba(14,20,25,0) 24%)';

interface SceneDarkOptics {
  veilB: number;
  darkTopColor: string;
  lightTopColor: string;
  overcastLightTopColor?: string;
  nightRainTopColor?: string;
  isNight?: boolean;
  sunAnchor?: { x: number; y: number };
  glowK?: number;
}

const SCENE_DARK_OPTICS: Readonly<Record<string, SceneDarkOptics>> = {
  'night-01.jpg': { veilB: 1, darkTopColor: '#283466', lightTopColor: '#283466', nightRainTopColor: '#1C2345', isNight: true },
  'night-02.jpg': { veilB: 1, darkTopColor: '#0B1D3B', lightTopColor: '#0B1D3B', nightRainTopColor: '#030F23', isNight: true },
  'night-03.jpg': { veilB: 1, darkTopColor: '#143360', lightTopColor: '#143360', nightRainTopColor: '#0D2340', isNight: true },
  'sunny-01.jpg': { veilB: 0.69, darkTopColor: '#2A302D', lightTopColor: '#C5CAA0', sunAnchor: { x: 83, y: 353 }, glowK: 0.65 },
  'sunny-02.jpg': { veilB: 0.71, darkTopColor: '#192F40', lightTopColor: '#5BBFFF', sunAnchor: { x: 310, y: 167 }, glowK: 1 },
  'sunny-03.jpg': { veilB: 0.66, darkTopColor: '#262E25', lightTopColor: '#B6C875', sunAnchor: { x: 310, y: 167 }, glowK: 1 },
  'sunny-04.jpg': { veilB: 0.67, darkTopColor: '#2B302E', lightTopColor: '#D1CEAA', sunAnchor: { x: 310, y: 167 }, glowK: 1 },
  'sunny-05.jpg': { veilB: 0.64, darkTopColor: '#31302C', lightTopColor: '#FFD6A7', sunAnchor: { x: 310, y: 167 }, glowK: 1 },
  'sunny-06.jpg': { veilB: 0.86, darkTopColor: '#162C44', lightTopColor: '#3D90EF', sunAnchor: { x: 310, y: 167 }, glowK: 1 },
  'sunny-07.jpg': { veilB: 0.63, darkTopColor: '#23313A', lightTopColor: '#AAE1FF', sunAnchor: { x: 310, y: 167 }, glowK: 1 },
  'sunny-08.jpg': { veilB: 0.63, darkTopColor: '#2D3031', lightTopColor: '#EEDFC4', sunAnchor: { x: 117, y: 290 }, glowK: 0.95 },
  'sunny-09.jpg': { veilB: 0.64, darkTopColor: '#243132', lightTopColor: '#AFE2CC', sunAnchor: { x: 310, y: 167 }, glowK: 1 },
  'sunny-10.jpg': { veilB: 0.73, darkTopColor: '#2D2C36', lightTopColor: '#D1A9C9', sunAnchor: { x: 310, y: 167 }, glowK: 1 },
  'cloudy-01.jpg': { veilB: 0.65, darkTopColor: '#282D32', lightTopColor: '#D2D2D5', overcastLightTopColor: '#CACACC' },
  'cloudy-02.jpg': { veilB: 0.69, darkTopColor: '#262D2F', lightTopColor: '#B9C3B8', overcastLightTopColor: '#B3BAB2' },
  'cloudy-03.jpg': { veilB: 0.68, darkTopColor: '#262E34', lightTopColor: '#BDCCD6', overcastLightTopColor: '#B9C3CB' },
  'cloudy-04.jpg': { veilB: 0.74, darkTopColor: '#252C31', lightTopColor: '#A9B0B7', overcastLightTopColor: '#A3A9AE' },
  'windy-01.jpg': { veilB: 0.65, darkTopColor: '#222A2C', lightTopColor: '#A9BFAF' },
  'windy-02.jpg': { veilB: 0.71, darkTopColor: '#202B2E', lightTopColor: '#8DB2AE' },
  'windy-03.jpg': { veilB: 0.70, darkTopColor: '#242E32', lightTopColor: '#A4C3C6' },
  'snowy-01.jpg': { veilB: 0.66, darkTopColor: '#2B3540', lightTopColor: '#C4DBF6' },
  'snowy-02.jpg': { veilB: 0.72, darkTopColor: '#2A3541', lightTopColor: '#B0C7E5' },
  'snowy-03.jpg': { veilB: 0.66, darkTopColor: '#2C3741', lightTopColor: '#CDE5FB' },
  'foggy-01.jpg': { veilB: 0.66, darkTopColor: '#2B3033', lightTopColor: '#F2F3EB' },
  'foggy-02.jpg': { veilB: 0.65, darkTopColor: '#2B3034', lightTopColor: '#F9F6F3' },
  'foggy-03.jpg': { veilB: 0.68, darkTopColor: '#2C3032', lightTopColor: '#F4EADE' },
  'rainy-01.jpg': { veilB: 0.73, darkTopColor: '#202B33', lightTopColor: '#576F7D' },
  'rainy-02.jpg': { veilB: 0.82, darkTopColor: '#182933', lightTopColor: '#355D6F' },
  'rainy-03.jpg': { veilB: 0.66, darkTopColor: '#1D262E', lightTopColor: '#57687A' },
  'rainy-04.jpg': { veilB: 1.00, darkTopColor: '#182532', lightTopColor: '#2A3F56' },
};

function withCelestial(file: string, theme: Omit<AtmosphereTheme, 'hasCelestialBody' | 'celestial'>): AtmosphereTheme {
  const celestial = SCENE_CELESTIAL[file];
  return {
    ...theme,
    hasCelestialBody: Boolean(celestial),
    celestial,
  };
}

/** 10 种晴天专属氛围色调与意境标签，强制多城同晴时一城一景、色温各异 */
const SUNNY_VARIANTS: Array<{
  file: string;
  label: string;
  skyGradient: string;
  solidBackdrop: string;
}> = [
  {
    file: 'sunny-01.jpg',
    label: '晨光晴岚',
    skyGradient: BOTTOM_ONLY_FADE,
    solidBackdrop: '#c9d3b7',
  },
  {
    file: 'sunny-02.jpg',
    label: '碧空澄明',
    skyGradient: BOTTOM_ONLY_FADE,
    solidBackdrop: '#8ac8f2',
  },
  {
    file: 'sunny-03.jpg',
    label: '竹影日光',
    skyGradient: BOTTOM_ONLY_FADE,
    solidBackdrop: '#dde4c1',
  },
  {
    file: 'sunny-04.jpg',
    label: '暖阳金秋',
    skyGradient: BOTTOM_ONLY_FADE,
    solidBackdrop: '#b4d7f3',
  },
  {
    file: 'sunny-05.jpg',
    label: '山巅晴晖',
    skyGradient: BOTTOM_ONLY_FADE,
    solidBackdrop: '#f7d3ae',
  },
  {
    file: 'sunny-06.jpg',
    label: '松风晴空',
    skyGradient: BOTTOM_ONLY_FADE,
    solidBackdrop: '#5b9de0',
  },
  {
    file: 'sunny-07.jpg',
    label: '海天晴霞',
    skyGradient: BOTTOM_ONLY_FADE,
    solidBackdrop: '#abdff8',
  },
  {
    file: 'sunny-08.jpg',
    label: '花溪春晴',
    skyGradient: BOTTOM_ONLY_FADE,
    solidBackdrop: '#eedcc1',
  },
  {
    file: 'sunny-09.jpg',
    label: '荷风清昼',
    skyGradient: BOTTOM_ONLY_FADE,
    solidBackdrop: '#b4dfcb',
  },
  {
    file: 'sunny-10.jpg',
    label: '斜阳晴川',
    skyGradient: BOTTOM_ONLY_FADE,
    solidBackdrop: '#cdabc9',
  },
];

const CLOUDY_FILES = ['cloudy-01.jpg', 'cloudy-02.jpg', 'cloudy-03.jpg', 'cloudy-04.jpg'];
const RAINY_FILES = ['rainy-01.jpg', 'rainy-02.jpg', 'rainy-03.jpg', 'rainy-04.jpg'];
const SNOWY_FILES = ['snowy-01.jpg', 'snowy-02.jpg', 'snowy-03.jpg'];
const WINDY_FILES = ['windy-01.jpg', 'windy-02.jpg', 'windy-03.jpg'];
const FOGGY_FILES = ['foggy-01.jpg', 'foggy-02.jpg', 'foggy-03.jpg'];
const NIGHT_FILES = ['night-01.jpg', 'night-02.jpg', 'night-03.jpg'];

function pickVariant<T>(pool: T[], cityIndex: number): { item: T; idx: number } {
  const safe = Math.abs(cityIndex) % pool.length;
  return { item: pool[safe], idx: safe };
}

/**
 * 30 景多变体东方天象视觉体系：
 * - 强制按城市序号 cityIndex 错开分配（前 10 个城市即使全为晴天也 100% 一城一景、色温构图绝不重复）
 * - 晴(10景) / 阴多云(4景) / 雨(4景) / 雪(3景) / 大风(3景) / 雾(3景) / 夜空(3景) 全量细化
 */
export function resolveAtmosphere(code: number, isDay: boolean, wxKey?: WxKey): AtmosphereTheme;
export function resolveAtmosphere(
  code: number,
  isDay: boolean,
  windSpeed?: number,
  cityIndex?: number,
  wxKey?: WxKey
): AtmosphereTheme;
export function resolveAtmosphere(
  code: number,
  isDay: boolean,
  windSpeedOrWxKey: number | WxKey = 0,
  cityIndex = 0,
  explicitWxKey?: WxKey
): AtmosphereTheme {
  const base = import.meta.env.BASE_URL || './';
  const wxKey = typeof windSpeedOrWxKey === 'string' ? windSpeedOrWxKey : explicitWxKey;
  const windSpeed = typeof windSpeedOrWxKey === 'number' ? windSpeedOrWxKey : 0;
  const info = getWeatherInfo(code, wxKey);
  const phase = getPrecipPhase(code, wxKey);
  const isSleet = phase === 'sleet';
  const isSnow = phase === 'snow' || info.kind === 'snow';
  const isFreezingRain = phase === 'freezing_rain';
  const isHail = phase === 'hail';
  const isRain =
    !isSleet &&
    !isSnow &&
    (isFreezingRain ||
      isHail ||
      info.kind === 'drizzle' ||
      info.kind === 'rain' ||
      info.kind === 'heavy-rain' ||
      info.kind === 'thunder');
  const isFog = info.kind === 'fog';
  const isOvercast = info.kind === 'cloud';
  const isCloudy = info.kind === 'partly';
  const isWindy = windSpeed >= 24 && !isRain && !isSnow && !isSleet;

  const fogLabel =
    wxKey === 'sandstorm'
      ? '沙尘'
      : wxKey === 'dust'
        ? '浮尘'
        : wxKey === 'haze'
          ? '雾霾'
          : code === 48
            ? '冻雾'
            : '轻雾';

  if (!isDay) {
    const { item: file, idx } = pickVariant(NIGHT_FILES, cityIndex);
    if (isRain) {
      const nightRainLabel = isHail ? '雷雹' : isFreezingRain ? '冻雨' : info.kind === 'thunder' ? '雷雨' : '夜雨';
      return withCelestial(file, {
        kind: 'night-rain',
        label: nightRainLabel,
        sceneSrc: `${base}scenes/${file}`,
        variantIndex: idx,
        isDarkText: false,
        skyGradient: BOTTOM_ONLY_FADE,
        imageFilter: 'saturate(0.8) brightness(0.75) contrast(1.08)',
        bottomFadeColor: '#F5F2EB',
        solidBackdrop: '#142438',
      });
    }
    const nightLabel = isSleet
      ? '雨雪'
      : isSnow
        ? '雪夜'
        : wxKey === 'sandstorm' || wxKey === 'dust' || wxKey === 'haze'
          ? fogLabel
          : '星夜';
    return withCelestial(file, {
      kind: 'night',
      label: nightLabel,
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: false,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(1.05) brightness(0.92)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#182b45',
    });
  }

  if (isSleet || isSnow) {
    const { item: file, idx } = pickVariant(SNOWY_FILES, cityIndex);
    return withCelestial(file, {
      kind: 'snowy',
      label: isSleet ? '雨雪' : '飞雪',
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: true,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(0.94) brightness(1.03)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#bdd7f2',
    });
  }

  if (isRain) {
    const { item: file, idx } = pickVariant(RAINY_FILES, cityIndex);
    const dayRainLabel = isHail ? '雷雹' : isFreezingRain ? '冻雨' : info.kind === 'thunder' ? '雷雨' : '雨幕';
    return withCelestial(file, {
      kind: 'rainy',
      label: dayRainLabel,
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: false,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(0.88) brightness(0.78) contrast(1.06)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#2e4e63',
    });
  }

  if (isFog) {
    const { item: file, idx } = pickVariant(FOGGY_FILES, cityIndex);
    return withCelestial(file, {
      kind: 'foggy',
      label: fogLabel,
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: true,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(0.75) brightness(1.04)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#e6e8e0',
    });
  }

  if (isWindy) {
    const { item: file, idx } = pickVariant(WINDY_FILES, cityIndex);
    return withCelestial(file, {
      kind: 'windy',
      label: '大风',
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: true,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(1.04) contrast(1.04)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#a8c1b8',
    });
  }

  if (isOvercast) {
    const { item: file, idx } = pickVariant(CLOUDY_FILES, cityIndex);
    return withCelestial(file, {
      kind: 'overcast',
      label: '阴云',
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: true,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(0.72) brightness(0.97) contrast(1.03)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#b4c1ca',
    });
  }

  if (isCloudy) {
    const { item: file, idx } = pickVariant(CLOUDY_FILES, cityIndex);
    return withCelestial(file, {
      kind: 'cloudy',
      label: '多云',
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: true,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(0.95) brightness(1.02)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#bec9cf',
    });
  }

  // 晴天：强制按城市索引轮播 10 种截然不同的晴天东方景色与光影色调
  const { item: sunVar, idx } = pickVariant(SUNNY_VARIANTS, cityIndex);
  return withCelestial(sunVar.file, {
    kind: 'sunny',
    label: sunVar.label,
    sceneSrc: `${base}scenes/${sunVar.file}`,
    variantIndex: idx,
    isDarkText: true,
    skyGradient: sunVar.skyGradient,
    imageFilter: 'saturate(1.06) brightness(1.02)',
    bottomFadeColor: '#F5F2EB',
    solidBackdrop: sunVar.solidBackdrop,
  });
}

export interface HeroSurfaceSpec {
  isDarkTheme: boolean;
  isNightScene: boolean;
  veilB: number;
  imageFilter: string;
  veilTint: string;
  sunGlowGradient: string;
  topEaveGradient: string;
  bottomFadeGradient: string;
  showGrain: boolean;
  canvasOpacity: number;
  useLightHeroInk: boolean;
  darkTopColor: string;
  lightTopColor: string;
  artShiftY: number;
  artFillHex: string;
  artFillRgb: string;
  suppressEmblem: boolean;
}

function getMultiplyVeilForKind(kind: AtmosphereKind): {
  tint: string;
  contrast: number;
  saturate: number;
} {
  if (kind === 'sunny') {
    return {
      tint: 'linear-gradient(180deg, rgba(30,52,68,0.4) 0%, rgba(52,70,80,0.2) 38%, rgba(30,48,62,0.42) 72%, rgba(14,20,25,0.8) 100%)',
      contrast: 1.08,
      saturate: 0.92,
    };
  }
  if (kind === 'snowy') {
    return {
      tint: 'linear-gradient(180deg, rgba(70,98,128,0.4) 0%, rgba(96,122,150,0.24) 38%, rgba(60,86,114,0.44) 72%, rgba(14,20,25,0.82) 100%)',
      contrast: 1.1,
      saturate: 0.9,
    };
  }
  if (kind === 'foggy') {
    return {
      tint: 'linear-gradient(180deg, rgba(36,50,60,0.5) 0%, rgba(50,64,72,0.34) 38%, rgba(34,48,58,0.52) 72%, rgba(14,20,25,0.84) 100%)',
      contrast: 1.1,
      saturate: 0.88,
    };
  }
  if (kind === 'rainy') {
    return {
      tint: 'linear-gradient(180deg, rgba(22,38,52,0.26) 0%, rgba(34,50,62,0.12) 38%, rgba(22,36,50,0.3) 72%, rgba(14,20,25,0.7) 100%)',
      contrast: 1.08,
      saturate: 0.92,
    };
  }
  return {
    tint: 'linear-gradient(180deg, rgba(32,50,64,0.44) 0%, rgba(48,64,76,0.26) 38%, rgba(30,46,60,0.46) 72%, rgba(14,20,25,0.82) 100%)',
    contrast: 1.08,
    saturate: 0.92,
  };
}

/**
 * UI 表现层五层减眩与画心下移合璧算子（零污染 resolveAtmosphere 小组件契约）：
 * - 浅色模式：保持宣纸原貌，同时对 night-01 / night-03 启用 60px 画心下移避让顶栏图标
 * - 深色模式：对 27 张白昼图启用逐图 veilB + 汝窑暮青 multiply + 晴日 screen 护光 + 顶檐 + 8 段融底 + 纸纹
 */
export function resolveHeroSurface(
  atm: AtmosphereTheme,
  resolvedTheme: ResolvedTheme
): HeroSurfaceSpec {
  const file = atm.sceneSrc.split('/').pop() || 'sunny-01.jpg';
  const optics = SCENE_DARK_OPTICS[file] || {
    veilB: 0.68,
    darkTopColor: '#1E2A34',
    lightTopColor: atm.solidBackdrop,
  };
  const isNightScene = Boolean(optics.isNight || atm.kind === 'night' || atm.kind === 'night-rain');
  const resolvedDarkTopColor =
    atm.kind === 'night-rain' && optics.nightRainTopColor
      ? optics.nightRainTopColor
      : optics.darkTopColor;
  const resolvedLightTopColor =
    atm.kind === 'night-rain' && optics.nightRainTopColor
      ? optics.nightRainTopColor
      : atm.kind === 'overcast' && optics.overcastLightTopColor
        ? optics.overcastLightTopColor
        : optics.lightTopColor || atm.solidBackdrop;
  const artShiftY = atm.celestial?.artShiftY ?? 0;
  const artFillHex = atm.celestial?.artFillHex ?? '';
  const artFillRgb = atm.celestial?.artFillRgb ?? '';

  if (resolvedTheme === 'light') {
    return {
      isDarkTheme: false,
      isNightScene,
      veilB: 1,
      imageFilter: atm.imageFilter,
      veilTint: '',
      sunGlowGradient: '',
      topEaveGradient: '',
      bottomFadeGradient: atm.skyGradient,
      showGrain: false,
      canvasOpacity: 1,
      useLightHeroInk: !atm.isDarkText,
      darkTopColor: resolvedDarkTopColor,
      lightTopColor: resolvedLightTopColor,
      artShiftY,
      artFillHex,
      artFillRgb,
      suppressEmblem: atm.hasCelestialBody,
    };
  }

  if (isNightScene) {
    return {
      isDarkTheme: true,
      isNightScene: true,
      veilB: 1,
      imageFilter: atm.imageFilter,
      veilTint: '',
      sunGlowGradient: '',
      topEaveGradient: '',
      bottomFadeGradient: BOTTOM_FADE_XUANMI,
      showGrain: true,
      canvasOpacity: 1,
      useLightHeroInk: true,
      darkTopColor: resolvedDarkTopColor,
      lightTopColor: resolvedLightTopColor,
      artShiftY,
      artFillHex,
      artFillRgb,
      suppressEmblem: atm.hasCelestialBody,
    };
  }

  const mul = getMultiplyVeilForKind(atm.kind);
  let sunGlowGradient = '';
  if (atm.kind === 'sunny' && optics.sunAnchor) {
    const k = optics.glowK ?? 1;
    const a1 = +(0.3 * k).toFixed(4);
    const a2 = +(0.12 * k).toFixed(4);
    sunGlowGradient = `radial-gradient(circle at ${optics.sunAnchor.x}px ${optics.sunAnchor.y}px, rgba(255,226,170,${a1}) 0, rgba(255,214,150,${a2}) 30px, transparent 78px)`;
  }

  return {
    isDarkTheme: true,
    isNightScene: false,
    veilB: optics.veilB,
    imageFilter: `brightness(${optics.veilB}) contrast(${mul.contrast}) saturate(${mul.saturate})`,
    veilTint: mul.tint,
    sunGlowGradient,
    topEaveGradient: TOP_EAVE_XUANMI,
    bottomFadeGradient: BOTTOM_FADE_XUANMI,
    showGrain: true,
    canvasOpacity: 0.85,
    useLightHeroInk: true,
    darkTopColor: resolvedDarkTopColor,
    lightTopColor: resolvedLightTopColor,
    artShiftY,
    artFillHex,
    artFillRgb,
    suppressEmblem: atm.hasCelestialBody,
  };
}

export type EmblemVariant =
  | 'none'
  | 'night-moon'
  | 'night-moon-cloud'
  | 'night-drift-cloud'
  | 'thunder'
  | 'rain'
  | 'snow'
  | 'wind'
  | 'fog-disc'
  | 'fog-strands-only'
  | 'overcast'
  | 'partly-sun'
  | 'sun';

export interface EmblemDescriptor {
  variant: EmblemVariant;
  discCount: 0 | 1;
}

/** 与 HeroWeatherEmblem.tsx 100% 同源的纯函数分支裁决器 */
export function resolveEmblemDescriptor(
  code: number,
  wxKey: WxKey | undefined,
  isDay: boolean,
  windSpeed = 0,
  celestialSuppressed = false
): EmblemDescriptor {
  const { kind } = getWeatherInfo(code, wxKey);
  const isWindy = isDay && windSpeed >= 24 && (kind === 'sun' || kind === 'partly' || kind === 'cloud');

  if (!isDay && (kind === 'sun' || kind === 'partly' || kind === 'cloud')) {
    if (celestialSuppressed) {
      return kind === 'sun'
        ? { variant: 'none', discCount: 0 }
        : { variant: 'night-drift-cloud', discCount: 0 };
    }
    return kind === 'sun'
      ? { variant: 'night-moon', discCount: 1 }
      : { variant: 'night-moon-cloud', discCount: 1 };
  }
  if (kind === 'thunder') return { variant: 'thunder', discCount: 0 };
  if (kind === 'drizzle' || kind === 'rain' || kind === 'heavy-rain') {
    return { variant: 'rain', discCount: 0 };
  }
  if (kind === 'snow') return { variant: 'snow', discCount: 0 };
  if (isWindy) return { variant: 'wind', discCount: 0 };
  if (kind === 'fog') {
    return celestialSuppressed
      ? { variant: 'fog-strands-only', discCount: 0 }
      : { variant: 'fog-disc', discCount: 1 };
  }
  if (kind === 'cloud') return { variant: 'overcast', discCount: 0 };
  if (kind === 'partly') {
    return celestialSuppressed
      ? { variant: 'overcast', discCount: 0 }
      : { variant: 'partly-sun', discCount: 1 };
  }
  return celestialSuppressed
    ? { variant: 'none', discCount: 0 }
    : { variant: 'sun', discCount: 1 };
}

export function emblemDiscCount(
  code: number,
  wxKey: WxKey | undefined,
  isDay: boolean,
  windSpeed = 0,
  celestialSuppressed = false
): 0 | 1 {
  return resolveEmblemDescriptor(code, wxKey, isDay, windSpeed, celestialSuppressed).discCount;
}
