export type TalismanColor = 'yellow' | 'purple' | 'green' | 'red';

export interface TalismanColorPalette {
  color: TalismanColor;
  label: string;
  elementTag: string;
  badgeBg: string;
  orbCore: string;
  orbMid: string;
  orbGlow: string;
  rayRgb: string;
  sparkRgb: string;
  builtinSrc: string;
}

export const TALISMAN_PALETTES: Record<TalismanColor, TalismanColorPalette> = {
  yellow: {
    color: 'yellow',
    label: '黄符',
    elementTag: '黄符属土 · 中正厚德',
    badgeBg: '#C98A18',
    orbCore: '#FFF9DF',
    orbMid: '#FFD059',
    orbGlow: 'rgba(245, 168, 36, 0.95)',
    rayRgb: '255, 208, 92',
    sparkRgb: '255, 118, 68',
    builtinSrc: './calendar-assets/builtin/talisman-yellow-qilin.webp',
  },
  purple: {
    color: 'purple',
    label: '紫符',
    elementTag: '紫符紫微 · 贵人高照',
    badgeBg: '#6C2D91',
    orbCore: '#FFF4FF',
    orbMid: '#D58CFF',
    orbGlow: 'rgba(176, 88, 245, 0.95)',
    rayRgb: '220, 156, 255',
    sparkRgb: '255, 212, 110',
    builtinSrc: './calendar-assets/builtin/talisman-purple-phoenix.webp',
  },
  green: {
    color: 'green',
    label: '绿符',
    elementTag: '绿符属木 · 生发康宁',
    badgeBg: '#1E6E52',
    orbCore: '#ECFFF7',
    orbMid: '#5DE2A8',
    orbGlow: 'rgba(54, 204, 142, 0.95)',
    rayRgb: '112, 242, 184',
    sparkRgb: '255, 218, 118',
    builtinSrc: './calendar-assets/builtin/talisman-green-qinglong.webp',
  },
  red: {
    color: 'red',
    label: '红符',
    elementTag: '红符属火 · 吉庆旺缘',
    badgeBg: '#B8251C',
    orbCore: '#FFF3E8',
    orbMid: '#FF7B52',
    orbGlow: 'rgba(232, 62, 42, 0.96)',
    rayRgb: '255, 162, 92',
    sparkRgb: '255, 224, 116',
    builtinSrc: './calendar-assets/builtin/talisman-red-koi.webp',
  },
};

export interface DailyCalendarTheme {
  lunarDay: number; // 1..30
  editionId: string; // 首月 's1-classic'，预留下月创新版本扩展键
  artTitle: string;
  artSubtitle: string;
  artSrc: string;
  artFallbackGrad: string;
  artFallbackGradDark: string;
  talismanId: string;
  color: TalismanColor;
  motif: string;
  category: '神兽' | '动物' | '植物' | '吉物';
  words: [string, string]; // [右四字吉语, 左四字吉语]
  blessingLine: string;
  talismanSrc: string;
  hasDedicatedArt: boolean;
}

const DEFAULT_ART_SRC = './calendar-assets/builtin/daily-art-demo.webp';

interface RawDaySpec {
  lunarDay: number;
  artTitle: string;
  artSubtitle: string;
  color: TalismanColor;
  words: [string, string];
  motif: string;
  category: '神兽' | '动物' | '植物' | '吉物';
  blessingLine: string;
  idSlug: string;
  dedicated?: boolean;
}

/**
 * 首月 30 日（农历初一～三十）企划目录
 * - 阶段一内置 4 张已验收道教四色神兽母版 + 1 张宋韵每日一画（零破图、离线秒开）
 * - 阶段二批产 30 日素材后，仅需在此表切换对应 WebP 路径即可平滑升级，且保留 editionId 便于下月推新系列
 */
const MONTH1_RAW_SPECS: RawDaySpec[] = [
  { lunarDay: 1, artTitle: '朔日初阳', artSubtitle: '远山云海 · 岁启新章', color: 'yellow', words: ['招財轉運', '元亨利貞'], motif: '踏云麒麟', category: '神兽', blessingLine: '中正厚德，纳财护身，诸事顺意', idSlug: 'qilin-gold', dedicated: true },
  { lunarDay: 2, artTitle: '晨露青竹', artSubtitle: '疏影石阶 · 清风徐来', color: 'green', words: ['青龍啟運', '步步高升'], motif: '东方青龙', category: '神兽', blessingLine: '东方生发，文昌康宁，破局启新', idSlug: 'qinglong-green', dedicated: true },
  { lunarDay: 3, artTitle: '紫烟幽兰', artSubtitle: '素瓷清供 · 静观云起', color: 'purple', words: ['紫氣東來', '貴人相助'], motif: '祥瑞凤凰', category: '神兽', blessingLine: '紫微高照，贵人提携，高阶转运', idSlug: 'phoenix-purple', dedicated: true },
  { lunarDay: 4, artTitle: '溪桥红鲤', artSubtitle: '碧水生波 · 跃浪呈祥', color: 'red', words: ['心想事成', '吉慶臨門'], motif: '双锦鲤跃浪', category: '动物', blessingLine: '阳刚喜庆，吉庆临门，所愿皆成', idSlug: 'koi-red', dedicated: true },
  { lunarDay: 5, artTitle: '晴窗松雪', artSubtitle: '炉火煮茶 · 岁寒清欢', color: 'yellow', words: ['迎財納福', '八方來喜'], motif: '招财貔貅', category: '神兽', blessingLine: '守财聚福，八方来喜，家业丰盈', idSlug: 'pixiu-yellow' },
  { lunarDay: 6, artTitle: '晴风白鹭', artSubtitle: '芦苇沙洲 · 闲云野鹤', color: 'green', words: ['平安喜樂', '歲歲常安'], motif: '衔芝仙鹿', category: '动物', blessingLine: '福禄常伴，身心安泰，岁岁无忧', idSlug: 'deer-green' },
  { lunarDay: 7, artTitle: '山寺银杏', artSubtitle: '落叶铺阶 · 静听钟声', color: 'red', words: ['鴻運當頭', '萬事勝意'], motif: '展翅朱雀', category: '神兽', blessingLine: '南方离火，鸿运当头，万事胜意', idSlug: 'zhuque-red' },
  { lunarDay: 8, artTitle: '上弦清月', artSubtitle: '寒梅探枝 · 暗香浮动', color: 'purple', words: ['諸事順遂', '福慧雙修'], motif: '瑞雪白泽', category: '神兽', blessingLine: '通晓万物，避厄生慧，诸事顺遂', idSlug: 'baize-purple' },
  { lunarDay: 9, artTitle: '幽谷青松', artSubtitle: '苍岩听风 · 坚贞如岳', color: 'yellow', words: ['鎮宅安康', '穩如泰山'], motif: '镇岳玄武', category: '神兽', blessingLine: '沉稳守御，镇宅安康，根基永固', idSlug: 'xuanwu-yellow' },
  { lunarDay: 10, artTitle: '翠竹映窗', artSubtitle: '砚台微墨 · 清雅自持', color: 'green', words: ['節節高升', '文昌啟智'], motif: '清风翠竹', category: '植物', blessingLine: '虚心有节，文思泉涌，节节高升', idSlug: 'bamboo-green' },
  { lunarDay: 11, artTitle: '暖阁红柿', artSubtitle: '素盘秋韵 · 圆满甘甜', color: 'red', words: ['事事如意', '紅火興旺'], motif: '霜红双柿', category: '植物', blessingLine: '红火兴旺，事事称心，家宅和顺', idSlug: 'persimmon-red' },
  { lunarDay: 12, artTitle: '古渡孤舟', artSubtitle: '烟波微茫 · 澄明心境', color: 'purple', words: ['逢凶化吉', '化險為夷'], motif: '宝相莲台', category: '吉物', blessingLine: '清净护持，逢凶化吉，安渡平川', idSlug: 'lotus-purple' },
  { lunarDay: 13, artTitle: '山泉石瓢', artSubtitle: '清茗升烟 · 岁月温润', color: 'yellow', words: ['福祿雙全', '圓滿無憂'], motif: '缠枝宝葫芦', category: '吉物', blessingLine: '纳福藏禄，圆满无忧，长乐未央', idSlug: 'gourd-yellow' },
  { lunarDay: 14, artTitle: '轻云遮月', artSubtitle: '疏星数点 · 夜色沉静', color: 'green', words: ['身泰心安', '疾厄遠離'], motif: '灵芝仙草', category: '植物', blessingLine: '元气充盈，身泰心安，百病不侵', idSlug: 'lingzhi-green' },
  { lunarDay: 15, artTitle: '望日满月', artSubtitle: '仙鹤凌空 · 清辉万里', color: 'purple', words: ['團圓美滿', '紫微高照'], motif: '松龄仙鹤', category: '动物', blessingLine: '望月呈祥，团圆美满，清贵自来', idSlug: 'crane-purple' },
  { lunarDay: 16, artTitle: '晨雾桂枝', artSubtitle: '庭院幽香 · 蟾宫折桂', color: 'yellow', words: ['金榜題名', '折桂得勝'], motif: '金秋丹桂', category: '植物', blessingLine: '蟾宫折桂，功成名就，顺遂得胜', idSlug: 'osmanthus-yellow' },
  { lunarDay: 17, artTitle: '暖阳红梅', artSubtitle: '冰湖初融 · 喜信将至', color: 'red', words: ['喜上眉梢', '好運連連'], motif: '登梅喜鹊', category: '动物', blessingLine: '灵鹊报喜，喜上眉梢，好运连连', idSlug: 'magpie-red' },
  { lunarDay: 18, artTitle: '翠峰飞瀑', artSubtitle: '彩虹微现 · 气象一新', color: 'green', words: ['生機勃發', '前程似錦'], motif: '幽兰清芳', category: '植物', blessingLine: '空谷生香，生机勃发，前程似锦', idSlug: 'orchid-green' },
  { lunarDay: 19, artTitle: '烟雨江南', artSubtitle: '白墙黛瓦 · 温润平安', color: 'yellow', words: ['順風順水', '出入平安'], motif: '如意宝玉', category: '吉物', blessingLine: '温润持正，顺风顺水，出入平安', idSlug: 'ruyi-yellow' },
  { lunarDay: 20, artTitle: '晚霞归燕', artSubtitle: '檐角风铃 · 和鸣有音', color: 'red', words: ['和氣生財', '良緣天成'], motif: '衔春双燕', category: '动物', blessingLine: '双燕衔春，和气生财，良缘天成', idSlug: 'swallow-red' },
  { lunarDay: 21, artTitle: '苔石古鼎', artSubtitle: '檀香一缕 · 定力如山', color: 'purple', words: ['貴人提攜', '洞見先機'], motif: '三足祥鼎', category: '吉物', blessingLine: '一言九鼎，贵人提携，洞见先机', idSlug: 'tripod-purple' },
  { lunarDay: 22, artTitle: '霜叶红枫', artSubtitle: '山径微光 · 满载而归', color: 'yellow', words: ['豐衣足食', '滿載而歸'], motif: '丰收麦穗', category: '植物', blessingLine: '仓廪充实，丰衣足食，满载而归', idSlug: 'wheat-yellow' },
  { lunarDay: 23, artTitle: '下弦残月', artSubtitle: '静夜书灯 · 心如止水', color: 'green', words: ['心靜神寧', '慧眼明心'], motif: '守夜玄猫', category: '动物', blessingLine: '静夜守心，心静神宁，慧眼明心', idSlug: 'cat-green' },
  { lunarDay: 24, artTitle: '晴雪红灯', artSubtitle: '暖巷青石 · 烟火人间', color: 'red', words: ['驅寒納暖', '歲稔年豐'], motif: '宫灯瑞穗', category: '吉物', blessingLine: '暖灯照岁，驱寒纳暖，岁稔年丰', idSlug: 'lantern-red' },
  { lunarDay: 25, artTitle: '碧海云涛', artSubtitle: '蓬莱远影 · 扶摇直上', color: 'purple', words: ['乘風破浪', '鵬程萬里'], motif: '扶摇大鹏', category: '神兽', blessingLine: '扶摇九万里，乘风破浪，宏图大展', idSlug: 'roc-purple' },
  { lunarDay: 26, artTitle: '松下白鹤', artSubtitle: '溪石清泉 · 康健长乐', color: 'green', words: ['松鶴延年', '康健長樂'], motif: '千年苍松', category: '植物', blessingLine: '松柏长青，康健长乐，福寿绵长', idSlug: 'pine-green' },
  { lunarDay: 27, artTitle: '暖窗石榴', artSubtitle: '素纱光影 · 丰实兴旺', color: 'red', words: ['碩果累累', '家族興旺'], motif: '玉籽石榴', category: '植物', blessingLine: '多福多寿，硕果累累，阖家兴旺', idSlug: 'pomegranate-red' },
  { lunarDay: 28, artTitle: '晓雾金雀', artSubtitle: '枯荷听雨 · 财源广进', color: 'yellow', words: ['聚財守庫', '日進斗金'], motif: '衔钱金蟾', category: '动物', blessingLine: '聚财守库，日进斗金，财禄常驻', idSlug: 'toad-yellow' },
  { lunarDay: 29, artTitle: '群山暮霭', artSubtitle: '归鸟投林 · 静谧安眠', color: 'purple', words: ['淨心安眠', '夢境安寧'], motif: '平安玉璧', category: '吉物', blessingLine: '玉璧护心，净心安眠，梦境安宁', idSlug: 'jade-purple' },
  { lunarDay: 30, artTitle: '晦夜守岁', artSubtitle: '万家灯火 · 辞旧迎新', color: 'red', words: ['辭舊迎新', '萬象更新'], motif: '瑞狮迎春', category: '神兽', blessingLine: '瑞狮纳吉，辞旧迎新，万象更新', idSlug: 'lion-red' },
];

const ART_GRADIENTS: Record<TalismanColor, string> = {
  yellow: 'linear-gradient(155deg, #e7dfd0 0%, #f1eadc 52%, #e2d5be 100%)',
  purple: 'linear-gradient(155deg, #dfd9e6 0%, #eeebf2 52%, #ddd6e4 100%)',
  green: 'linear-gradient(155deg, #d7e4df 0%, #ebf1ed 52%, #d5e1db 100%)',
  red: 'linear-gradient(155deg, #eadcd6 0%, #f4ebe6 52%, #e6d3cb 100%)',
};

const ART_GRADIENTS_DARK: Record<TalismanColor, string> = {
  yellow: 'linear-gradient(155deg, #181611 0%, #161C22 52%, #151E25 100%)',
  purple: 'linear-gradient(155deg, #16141D 0%, #151C24 52%, #151E25 100%)',
  green: 'linear-gradient(155deg, #111A18 0%, #141E22 52%, #151E25 100%)',
  red: 'linear-gradient(155deg, #1B1514 0%, #161C22 52%, #151E25 100%)',
};

export const DAILY_CALENDAR_CATALOG: DailyCalendarTheme[] = MONTH1_RAW_SPECS.map((s) => ({
  lunarDay: s.lunarDay,
  editionId: 's1-classic',
  artTitle: s.artTitle,
  artSubtitle: s.artSubtitle,
  artSrc: DEFAULT_ART_SRC,
  artFallbackGrad: ART_GRADIENTS[s.color],
  artFallbackGradDark: ART_GRADIENTS_DARK[s.color],
  talismanId: `day-${String(s.lunarDay).padStart(2, '0')}-${s.idSlug}`,
  color: s.color,
  motif: s.motif,
  category: s.category,
  words: s.words,
  blessingLine: s.blessingLine,
  talismanSrc: TALISMAN_PALETTES[s.color].builtinSrc,
  hasDedicatedArt: Boolean(s.dedicated),
}));

export function getDailyCalendarTheme(lunarDay: number): DailyCalendarTheme {
  const clamped = Math.max(1, Math.min(30, Math.round(lunarDay) || 1));
  return DAILY_CALENDAR_CATALOG[clamped - 1] ?? DAILY_CALENDAR_CATALOG[0];
}
