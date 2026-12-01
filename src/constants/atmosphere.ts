import { getWmoInfo } from './weather';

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
    skyGradient:
      'linear-gradient(180deg, rgba(164,206,222,0.28) 0%, rgba(252,243,225,0.06) 54%, rgba(245,242,235,0.78) 91%, #F5F2EB 100%)',
    solidBackdrop: '#c8dfe7',
  },
  {
    file: 'sunny-02.jpg',
    label: '碧空澄明',
    skyGradient:
      'linear-gradient(180deg, rgba(110,178,224,0.34) 0%, rgba(226,242,250,0.05) 55%, rgba(245,242,235,0.8) 91%, #F5F2EB 100%)',
    solidBackdrop: '#a6d2eb',
  },
  {
    file: 'sunny-03.jpg',
    label: '竹影日光',
    skyGradient:
      'linear-gradient(180deg, rgba(138,194,174,0.3) 0%, rgba(236,246,236,0.05) 54%, rgba(245,242,235,0.8) 91%, #F5F2EB 100%)',
    solidBackdrop: '#b9dacb',
  },
  {
    file: 'sunny-04.jpg',
    label: '暖阳金秋',
    skyGradient:
      'linear-gradient(180deg, rgba(214,178,122,0.26) 0%, rgba(252,242,220,0.06) 55%, rgba(245,242,235,0.82) 91%, #F5F2EB 100%)',
    solidBackdrop: '#e2cfa8',
  },
  {
    file: 'sunny-05.jpg',
    label: '山巅晴晖',
    skyGradient:
      'linear-gradient(180deg, rgba(196,176,154,0.28) 0%, rgba(248,238,224,0.06) 55%, rgba(245,242,235,0.8) 91%, #F5F2EB 100%)',
    solidBackdrop: '#d9cbb7',
  },
  {
    file: 'sunny-06.jpg',
    label: '松风晴空',
    skyGradient:
      'linear-gradient(180deg, rgba(116,166,204,0.32) 0%, rgba(224,238,246,0.06) 54%, rgba(245,242,235,0.8) 91%, #F5F2EB 100%)',
    solidBackdrop: '#a9cadf',
  },
  {
    file: 'sunny-07.jpg',
    label: '海天晴霞',
    skyGradient:
      'linear-gradient(180deg, rgba(108,188,208,0.3) 0%, rgba(226,246,248,0.06) 55%, rgba(245,242,235,0.8) 91%, #F5F2EB 100%)',
    solidBackdrop: '#a8d8e4',
  },
  {
    file: 'sunny-08.jpg',
    label: '花溪春晴',
    skyGradient:
      'linear-gradient(180deg, rgba(216,184,186,0.26) 0%, rgba(252,242,240,0.06) 55%, rgba(245,242,235,0.8) 91%, #F5F2EB 100%)',
    solidBackdrop: '#e3cdce',
  },
  {
    file: 'sunny-09.jpg',
    label: '荷风清昼',
    skyGradient:
      'linear-gradient(180deg, rgba(142,196,192,0.28) 0%, rgba(236,247,244,0.05) 55%, rgba(245,242,235,0.8) 91%, #F5F2EB 100%)',
    solidBackdrop: '#badad6',
  },
  {
    file: 'sunny-10.jpg',
    label: '斜阳晴川',
    skyGradient:
      'linear-gradient(180deg, rgba(198,166,184,0.28) 0%, rgba(250,238,224,0.06) 55%, rgba(245,242,235,0.82) 91%, #F5F2EB 100%)',
    solidBackdrop: '#d9c6cf',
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
export function resolveAtmosphere(
  code: number,
  isDay: boolean,
  windSpeed = 0,
  cityIndex = 0
): AtmosphereTheme {
  const base = import.meta.env.BASE_URL || './';
  const info = getWmoInfo(code);
  const isRain =
    info.kind === 'drizzle' || info.kind === 'rain' || info.kind === 'heavy-rain' || info.kind === 'thunder';
  const isSnow = info.kind === 'snow';
  const isFog = info.kind === 'fog';
  const isOvercast = info.kind === 'cloud';
  const isCloudy = info.kind === 'partly';
  const isWindy = windSpeed >= 24 && !isRain && !isSnow;

  if (!isDay) {
    const { item: file, idx } = pickVariant(NIGHT_FILES, cityIndex);
    if (isRain) {
      return {
        kind: 'night-rain',
        label: '夜雨',
        sceneSrc: `${base}scenes/${file}`,
        variantIndex: idx,
        isDarkText: false,
        skyGradient:
          'linear-gradient(180deg, rgba(12,24,40,0.74) 0%, rgba(20,40,62,0.48) 54%, rgba(26,46,66,0.62) 86%, #F5F2EB 100%)',
        imageFilter: 'saturate(0.8) brightness(0.75) contrast(1.08)',
        bottomFadeColor: '#F5F2EB',
        solidBackdrop: '#142438',
      };
    }
    return {
      kind: 'night',
      label: isSnow ? '雪夜' : '星夜',
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: false,
      skyGradient:
        'linear-gradient(180deg, rgba(16,30,52,0.52) 0%, rgba(24,45,74,0.22) 56%, rgba(30,50,74,0.45) 86%, #F5F2EB 100%)',
      imageFilter: 'saturate(1.05) brightness(0.92)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#182b45',
    };
  }

  if (isRain) {
    const { item: file, idx } = pickVariant(RAINY_FILES, cityIndex);
    return {
      kind: 'rainy',
      label: info.kind === 'thunder' ? '雷雨' : '雨幕',
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: false,
      skyGradient:
        'linear-gradient(180deg, rgba(30,56,74,0.72) 0%, rgba(44,74,94,0.45) 54%, rgba(62,92,110,0.34) 84%, #F5F2EB 100%)',
      imageFilter: 'saturate(0.88) brightness(0.78) contrast(1.06)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#2e4e63',
    };
  }

  if (isSnow) {
    const { item: file, idx } = pickVariant(SNOWY_FILES, cityIndex);
    return {
      kind: 'snowy',
      label: '飞雪',
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: true,
      skyGradient:
        'linear-gradient(180deg, rgba(154,186,214,0.38) 0%, rgba(224,237,248,0.14) 56%, rgba(245,242,235,0.78) 90%, #F5F2EB 100%)',
      imageFilter: 'saturate(0.94) brightness(1.03)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#b9d2e6',
    };
  }

  if (isFog) {
    const { item: file, idx } = pickVariant(FOGGY_FILES, cityIndex);
    return {
      kind: 'foggy',
      label: '轻雾',
      sceneSrc: `${base}scenes/${file}`,
      variantIndex: idx,
      isDarkText: true,
      skyGradient:
        'linear-gradient(180deg, rgba(196,208,214,0.52) 0%, rgba(232,237,240,0.28) 55%, rgba(245,242,235,0.85) 90%, #F5F2EB 100%)',
      imageFilter: 'saturate(0.75) brightness(1.04)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#ccd6da',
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
      skyGradient:
        'linear-gradient(180deg, rgba(114,158,162,0.36) 0%, rgba(196,214,210,0.12) 55%, rgba(245,242,235,0.82) 90%, #F5F2EB 100%)',
      imageFilter: 'saturate(1.04) contrast(1.04)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#99bab8',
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
      skyGradient:
        'linear-gradient(180deg, rgba(118,136,152,0.46) 0%, rgba(176,189,200,0.2) 55%, rgba(245,242,235,0.82) 90%, #F5F2EB 100%)',
      imageFilter: 'saturate(0.72) brightness(0.97) contrast(1.03)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#9eaeb9',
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
      skyGradient:
        'linear-gradient(180deg, rgba(136,168,192,0.34) 0%, rgba(214,224,232,0.12) 56%, rgba(245,242,235,0.82) 90%, #F5F2EB 100%)',
      imageFilter: 'saturate(0.95) brightness(1.02)',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: '#b6cad8',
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
