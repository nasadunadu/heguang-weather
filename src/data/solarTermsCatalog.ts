export type SolarTermSeason = 'spring' | 'summer' | 'autumn' | 'winter';

export interface SolarTermSpec {
  /** 标准中文节气名（与 lunar-javascript getJieQi() 完全一致） */
  name: string;
  /** 1..24 序号 */
  order: number;
  /** 文件与路由标识 */
  slug: string;
  /** 所属季节 */
  season: SolarTermSeason;
  /** 2字统一朱砂竖印（如：孟春 / 仲冬 / 节气） */
  sealText: string;
  /** 4字节气雅称（用于下方胶囊，避免与顶部三候物候重复） */
  alias: string;
  /** 经典短诗（简练1~2句，适配窄屏单行不溢出） */
  poem: string;
  /** 方案 A 专属宋画工笔底图（左虚右实，960x540 WebP，按需懒加载） */
  artSrc: string;
  /** 图片加载前/降级时的柔和宣纸四季渐变 */
  fallbackGrad: string;
  /** 节气大字书法墨色（四季专属中国传统墨色） */
  inkColor: string;
  /** 诗句/小标点缀墨色 */
  accentColor: string;
  /** 四角回纹与分隔金线边框色 */
  goldBorderColor: string;
  /** 朱砂印章色 */
  sealBg: string;
  /** 深色模式（玄砚秘色）季节配色 */
  darkFallbackGrad: string;
  darkInkColor: string;
  darkAccentColor: string;
  darkGoldBorderColor: string;
  darkSealBg: string;
  /** 原画自带天体：命中时节气卡头天气胶囊隐藏 WeatherIcon，只留文字（全站零双日月契约） */
  celestial?: 'sun' | 'moon';
  /** 画心让位：以框内锚点为原点的轻微放大，导航 / 天气胶囊不动 */
  artFrame?: { scale: number; origin: string };
}

export const SOLAR_TERM_CELESTIAL: Readonly<Record<string, 'sun' | 'moon'>> = {
  '16-qiufen': 'moon',
  '22-dongzhi': 'sun',
};

export const SOLAR_TERM_ART_FRAME: Readonly<Record<string, { scale: number; origin: string }>> = {
  '16-qiufen': { scale: 1.18, origin: '0% 20%' },
  '22-dongzhi': { scale: 1.12, origin: '100% 25%' },
};

interface SeasonPalette {
  inkColor: string;
  accentColor: string;
  goldBorderColor: string;
  sealBg: string;
  fallbackGrad: string;
  darkInkColor: string;
  darkAccentColor: string;
  darkGoldBorderColor: string;
  darkSealBg: string;
  darkFallbackGrad: string;
}

const SEASON_PALETTES: Record<SolarTermSeason, SeasonPalette> = {
  spring: {
    inkColor: '#1d4d3a',
    accentColor: '#2d6850',
    goldBorderColor: 'rgba(176, 146, 86, 0.44)',
    sealBg: '#b83c2e',
    fallbackGrad: 'linear-gradient(125deg, #fbf9f2 0%, #f1f5ec 58%, #e4eee4 100%)',
    darkInkColor: '#A2D8BA',
    darkAccentColor: '#A2D8BA',
    darkGoldBorderColor: 'rgba(221, 178, 97, 0.44)',
    darkSealBg: '#B4402F',
    darkFallbackGrad: 'linear-gradient(125deg, #101A17 0%, #14201C 58%, #182822 100%)',
  },
  summer: {
    inkColor: '#184b54',
    accentColor: '#236670',
    goldBorderColor: 'rgba(170, 142, 82, 0.44)',
    sealBg: '#b83c2e',
    fallbackGrad: 'linear-gradient(125deg, #fbfaf4 0%, #eef5f2 58%, #dfece9 100%)',
    darkInkColor: '#8DD2D6',
    darkAccentColor: '#8DD2D6',
    darkGoldBorderColor: 'rgba(221, 178, 97, 0.44)',
    darkSealBg: '#B4402F',
    darkFallbackGrad: 'linear-gradient(125deg, #10191B 0%, #142022 58%, #182729 100%)',
  },
  autumn: {
    inkColor: '#6f361e',
    accentColor: '#8d532d',
    goldBorderColor: 'rgba(186, 138, 72, 0.48)',
    sealBg: '#b83c2e',
    fallbackGrad: 'linear-gradient(125deg, #fcf9f2 0%, #f7efe2 58%, #efe0ca 100%)',
    darkInkColor: '#EDB878',
    darkAccentColor: '#EDB878',
    darkGoldBorderColor: 'rgba(221, 178, 97, 0.44)',
    darkSealBg: '#B4402F',
    darkFallbackGrad: 'linear-gradient(125deg, #191511 0%, #201A14 58%, #271F18 100%)',
  },
  winter: {
    inkColor: '#182f40',
    accentColor: '#36556a',
    goldBorderColor: 'rgba(176, 140, 82, 0.46)',
    sealBg: '#b83c2e',
    fallbackGrad: 'linear-gradient(125deg, #fcfaf5 0%, #f1f3f5 58%, #e4eaf0 100%)',
    darkInkColor: '#D2E2EF',
    darkAccentColor: '#D2E2EF',
    darkGoldBorderColor: 'rgba(221, 178, 97, 0.44)',
    darkSealBg: '#B4402F',
    darkFallbackGrad: 'linear-gradient(125deg, #10181E 0%, #141D23 58%, #18232B 100%)',
  },
};

interface RawSolarTerm {
  name: string;
  order: number;
  slug: string;
  season: SolarTermSeason;
  sealText: string;
  alias: string;
  poem: string;
}

const RAW_SOLAR_TERMS: RawSolarTerm[] = [
  // ==================== 春 · 六节气 ====================
  { name: '立春', order: 1, slug: '01-lichun', season: 'spring', sealText: '孟春', alias: '岁首迎春', poem: '律回岁晚冰霜少' },
  { name: '雨水', order: 2, slug: '02-yushui', season: 'spring', sealText: '孟春', alias: '润物无声', poem: '好雨知时节' },
  { name: '惊蛰', order: 3, slug: '03-jingzhe', season: 'spring', sealText: '仲春', alias: '万物萌动', poem: '一雷惊蛰始' },
  { name: '春分', order: 4, slug: '04-chunfen', season: 'spring', sealText: '仲春', alias: '昼夜均分', poem: '日月阳阴两均天' },
  { name: '清明', order: 5, slug: '05-qingming', season: 'spring', sealText: '季春', alias: '气清景明', poem: '梨花风起正清明' },
  { name: '谷雨', order: 6, slug: '06-guyu', season: 'spring', sealText: '季春', alias: '雨生百谷', poem: '谷雨春光晓' },

  // ==================== 夏 · 六节气 ====================
  { name: '立夏', order: 7, slug: '07-lixia', season: 'summer', sealText: '孟夏', alias: '初夏始盛', poem: '绿树阴浓夏日长' },
  { name: '小满', order: 8, slug: '08-xiaoman', season: 'summer', sealText: '孟夏', alias: '盈而未满', poem: '小满初晴麦气清' },
  { name: '芒种', order: 9, slug: '09-mangzhong', season: 'summer', sealText: '仲夏', alias: '仲夏农忙', poem: '时雨及芒种' },
  { name: '夏至', order: 10, slug: '10-xiazhi', season: 'summer', sealText: '仲夏', alias: '日长之至', poem: '荷风送香气' },
  { name: '小暑', order: 11, slug: '11-xiaoshu', season: 'summer', sealText: '季夏', alias: '竹荫消暑', poem: '倏忽温风至' },
  { name: '大暑', order: 12, slug: '12-dashu', season: 'summer', sealText: '季夏', alias: '盛夏流萤', poem: '萤火照空时' },

  // ==================== 秋 · 六节气 ====================
  { name: '立秋', order: 13, slug: '13-liqiu', season: 'autumn', sealText: '孟秋', alias: '一叶知秋', poem: '一叶梧桐一报秋' },
  { name: '处暑', order: 14, slug: '14-chushu', season: 'autumn', sealText: '孟秋', alias: '暑气至此', poem: '离离暑云散' },
  { name: '白露', order: 15, slug: '15-bailu', season: 'autumn', sealText: '仲秋', alias: '蒹葭白露', poem: '露从今夜白' },
  { name: '秋分', order: 16, slug: '16-qiufen', season: 'autumn', sealText: '仲秋', alias: '桂香平分', poem: '金气秋分风清露冷' },
  { name: '寒露', order: 17, slug: '17-hanlu', season: 'autumn', sealText: '季秋', alias: '菊黄露冷', poem: '寒露入暮秋意深' },
  { name: '霜降', order: 18, slug: '18-shuangjiang', season: 'autumn', sealText: '季秋', alias: '霜叶红霞', poem: '霜叶红于二月花' },

  // ==================== 冬 · 六节气 ====================
  { name: '立冬', order: 19, slug: '19-lidong', season: 'winter', sealText: '孟冬', alias: '万物收藏', poem: '细雨生寒未有霜' },
  { name: '小雪', order: 20, slug: '20-xiaoxue', season: 'winter', sealText: '孟冬', alias: '晚来欲雪', poem: '红泥小火炉' },
  { name: '大雪', order: 21, slug: '21-daxue', season: 'winter', sealText: '仲冬', alias: '仲冬瑞雪', poem: '独钓寒江雪' },
  { name: '冬至', order: 22, slug: '22-dongzhi', season: 'winter', sealText: '仲冬', alias: '一阳复始', poem: '天时人事日相催' },
  { name: '小寒', order: 23, slug: '23-xiaohan', season: 'winter', sealText: '季冬', alias: '梅香初动', poem: '凌寒独自开' },
  { name: '大寒', order: 24, slug: '24-dahan', season: 'winter', sealText: '季冬', alias: '岁末迎新', poem: '旧雪未及消' },
];

export const SOLAR_TERMS_CATALOG: SolarTermSpec[] = RAW_SOLAR_TERMS.map((item) => {
  const palette = SEASON_PALETTES[item.season];
  return {
    ...item,
    artSrc: `./calendar-assets/solar-terms/${item.slug}.webp`,
    fallbackGrad: palette.fallbackGrad,
    inkColor: palette.inkColor,
    accentColor: palette.accentColor,
    goldBorderColor: palette.goldBorderColor,
    sealBg: palette.sealBg,
    darkFallbackGrad: palette.darkFallbackGrad,
    darkInkColor: palette.darkInkColor,
    darkAccentColor: palette.darkAccentColor,
    darkGoldBorderColor: palette.darkGoldBorderColor,
    darkSealBg: palette.darkSealBg,
    celestial: SOLAR_TERM_CELESTIAL[item.slug],
    artFrame: SOLAR_TERM_ART_FRAME[item.slug],
  };
});

const SOLAR_TERM_MAP = new Map<string, SolarTermSpec>(
  SOLAR_TERMS_CATALOG.map((item) => [item.name, item])
);

/**
 * 兼容 lunar-javascript 可能返回的传统写法（如「穀雨」「驚蟄」等，统一归一到简体标准名）
 */
const ALIAS_NAME_MAP: Record<string, string> = {
  驚蟄: '惊蛰',
  穀雨: '谷雨',
  小滿: '小满',
  芒種: '芒种',
  處暑: '处暑',
};

export function getSolarTermSpec(name: string | null | undefined): SolarTermSpec | null {
  if (!name) return null;
  const normalized = ALIAS_NAME_MAP[name.trim()] ?? name.trim();
  return SOLAR_TERM_MAP.get(normalized) ?? null;
}
