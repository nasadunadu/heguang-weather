import type { WxKey } from '../types/weather';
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
}

/** 顶部 0%–82% 完全透明无渐变，仅保留最底端 18% 与下方宣纸卡片自然衔接 */
const BOTTOM_ONLY_FADE =
  'linear-gradient(180deg, rgba(245,242,235,0) 0%, rgba(245,242,235,0) 82%, rgba(245,242,235,0.72) 95%, #F5F2EB 100%)';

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
      return {
        kind: 'night-rain',
        label: nightRainLabel,
        sceneSrc: `${base}scenes/${file}`,
        variantIndex: idx,
        isDarkText: false,
        skyGradient: BOTTOM_ONLY_FADE,
        imageFilter: 'saturate(0.8) brightness(0.75) contrast(1.08)',
        bottomFadeColor: '#F5F2EB',
        solidBackdrop: '#142438',
      };
    }
    const nightLabel = isSleet
      ? '雨雪'
      : isSnow
        ? '雪夜'
        : wxKey === 'sandstorm' || wxKey === 'dust' || wxKey === 'haze'
          ? fogLabel
          : '星夜';
    return {
      kind: 'night',
      label: nightLabel,
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: false,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(1.05) brightness(0.92)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#182b45',
    };
  }

  if (isSleet || isSnow) {
    const { item: file, idx } = pickVariant(SNOWY_FILES, cityIndex);
    return {
      kind: 'snowy',
      label: isSleet ? '雨雪' : '飞雪',
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: true,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(0.94) brightness(1.03)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#bdd7f2',
    };
  }

  if (isRain) {
    const { item: file, idx } = pickVariant(RAINY_FILES, cityIndex);
    const dayRainLabel = isHail ? '雷雹' : isFreezingRain ? '冻雨' : info.kind === 'thunder' ? '雷雨' : '雨幕';
    return {
      kind: 'rainy',
      label: dayRainLabel,
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: false,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(0.88) brightness(0.78) contrast(1.06)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#2e4e63',
    };
  }

  if (isFog) {
    const { item: file, idx } = pickVariant(FOGGY_FILES, cityIndex);
    return {
      kind: 'foggy',
      label: fogLabel,
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: true,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(0.75) brightness(1.04)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#e6e8e0',
    };
  }

  if (isWindy) {
    const { item: file, idx } = pickVariant(WINDY_FILES, cityIndex);
    return {
      kind: 'windy',
      label: '大风',
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: true,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(1.04) contrast(1.04)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#a8c1b8',
    };
  }

  if (isOvercast) {
    const { item: file, idx } = pickVariant(CLOUDY_FILES, cityIndex);
    return {
      kind: 'overcast',
      label: '阴云',
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: true,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(0.72) brightness(0.97) contrast(1.03)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#b4c1ca',
    };
  }

  if (isCloudy) {
    const { item: file, idx } = pickVariant(CLOUDY_FILES, cityIndex);
    return {
      kind: 'cloudy',
      label: '多云',
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: true,
      skyGradient: BOTTOM_ONLY_FADE,
      imageFilter: 'saturate(0.95) brightness(1.02)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#bec9cf',
    };
  }

  // 晴天：强制按城市索引轮播 10 种截然不同的晴天东方景色与光影色调
  const { item: sunVar, idx } = pickVariant(SUNNY_VARIANTS, cityIndex);
  return {
    kind: 'sunny',
    label: sunVar.label,
    sceneSrc: `${base}scenes/${sunVar.file}`,
    variantIndex: idx,
    isDarkText: true,
    skyGradient: sunVar.skyGradient,
    imageFilter: 'saturate(1.06) brightness(1.02)',
    bottomFadeColor: '#F5F2EB',
    solidBackdrop: sunVar.solidBackdrop,
  };
}
