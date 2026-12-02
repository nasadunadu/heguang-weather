import type { CityLocation } from '../types/weather';

/**
 * 中国官方行政区划四级数据引擎（同源静态懒加载，零海外依赖）：
 * - L3：3,205 个省/直辖市/地级市/区县（融合和风官方 China-City-List v202506200 + 国家统计局 2025.12.31）
 * - L4：38,761 个街道/乡镇（国家统计局 2025.251231，按 6 位国标码挂载至所属省市区县）
 *
 * 紧凑数组结构：
 * L3Row: [displayName, admin, lat, lon, rank(3直辖/省会|2地级市|1区县), ad6, pinyin, qweatherId]
 * L4Row: [townFullName, parentL3Index]
 */
type L3Row = [string, string, number, number, number, string, string, string];
type L4Row = [string, number];

// 港澳台常用城市快捷别名表（支持繁简与拼音秒搜，不依赖海外 API）
const HK_MO_TW_CITIES: Array<[string, string, number, number, string]> = [
  ['香港', '香港特别行政区', 22.3193, 114.1694, 'hongkong hk xianggang 港岛 九龙 新界'],
  ['澳门', '澳门特别行政区', 22.1987, 113.5439, 'macau macao aomen 澳門'],
  ['台北', '台湾省 · 台北市', 25.033, 121.5654, 'taipei taibei 臺北 台北市'],
  ['高雄', '台湾省 · 高雄市', 22.6273, 120.3014, 'kaohsiung gaoxiong 高雄市'],
  ['台中', '台湾省 · 台中市', 24.1477, 120.6736, 'taichung taizhong 臺中 台中市'],
  ['台南', '台湾省 · 台南市', 22.9997, 120.227, 'tainan 臺南 台南市'],
  ['新北', '台湾省 · 新北市', 25.0169, 121.4628, 'xinbei 新北市'],
  ['新竹', '台湾省 · 新竹市', 24.8138, 120.9675, 'hsinchu xinzhu 新竹市'],
];

let l3Cache: L3Row[] | null = null;
let l3Promise: Promise<L3Row[]> | null = null;
let l4Cache: L4Row[] | null = null;
let l4Promise: Promise<L4Row[]> | null = null;

function baseUrl(): string {
  return import.meta.env.BASE_URL || './';
}

export async function loadChinaL3(): Promise<L3Row[]> {
  if (l3Cache && l3Cache.length > 0) return l3Cache;
  if (!l3Promise) {
    l3Promise = fetch(`${baseUrl()}data/china-l3.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((rows: L3Row[]) => {
        if (Array.isArray(rows) && rows.length > 0) {
          l3Cache = rows;
          return l3Cache;
        }
        l3Promise = null;
        return [];
      })
      .catch(() => {
        l3Promise = null;
        return [];
      });
  }
  return l3Promise;
}

export async function loadChinaL4(): Promise<L4Row[]> {
  if (l4Cache && l4Cache.length > 0) return l4Cache;
  if (!l4Promise) {
    l4Promise = fetch(`${baseUrl()}data/china-l4.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((rows: L4Row[]) => {
        if (Array.isArray(rows) && rows.length > 0) {
          l4Cache = rows;
          return l4Cache;
        }
        l4Promise = null;
        return [];
      })
      .catch(() => {
        l4Promise = null;
        return [];
      });
  }
  return l4Promise;
}

/** 预热中国 L3 省市区县索引（用户打开抽屉时静默加载，仅 79KB gzip） */
export function preloadChinaL3(): void {
  void loadChinaL3();
}

function stripAdminSuffix(s: string): string {
  return s.replace(/(特别行政区|自治区|街道|地区|新区|自治州|自治县|林区|市|区|县|省|镇|乡|盟|旗)$/g, '');
}

/** 球面距离（km），用于国产 GPS 逆地理编码最近区县匹配 */
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * 离线国产 GPS 逆地理编码：在 3,205 个国家标准省市区县坐标库中寻找最近匹配
 * 距离 <= 35km 即返回标准中文行政区划（如：余杭区 · 浙江省 · 杭州市）
 */
export async function nearestChinaDistrict(
  lat: number,
  lon: number
): Promise<{ name: string; admin: string } | null> {
  // 粗筛中国经纬度范围
  if (lat < 17 || lat > 54.5 || lon < 73 || lon > 136) return null;
  const rows = await loadChinaL3();
  if (!rows.length) return null;

  let best: L3Row | null = null;
  let bestDist = Infinity;

  for (const row of rows) {
    // 优先匹配区县/地级市主点，避免省级泛点干扰
    const d = haversineKm(lat, lon, row[2], row[3]);
    // 区县级微弱优先于同坐标的地级市总点，以更精确反映所在区
    const weighted = row[4] === 1 ? d * 0.96 : d;
    if (weighted < bestDist) {
      bestDist = weighted;
      best = row;
    }
  }

  if (!best || bestDist > 35) return null;
  return { name: best[0], admin: best[1] };
}

export interface RankedCityResult extends CityLocation {
  levelTag?: '市' | '区县' | '街道' | '楼宇' | '海外';
}

/**
 * 中国四级（省/市/区县/街道）+ 常用海外城市权威检索：
 * - 精准名称匹配优先，严格按「直辖市/地级市 > 区县 > 街道乡镇」排序
 * - 支持省+市/市+街道多词组合检索（如「河南洛阳」「余杭仓前」「洛阳白马寺」）
 */
export async function searchChinaAndOverseas(query: string): Promise<RankedCityResult[]> {
  const raw = query.trim();
  if (!raw) return [];

  const tokens = raw
    .split(/[\s,，·/]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const qCompact = tokens.join('');
  const qLower = qCompact.toLowerCase();
  const qCore = stripAdminSuffix(qCompact);

  const l3 = await loadChinaL3();
  const scored: Array<{ score: number; item: RankedCityResult }> = [];
  const seen = new Set<string>();

  // 1. 检索全量中国 L3（3,205 省/市/区县）
  for (const row of l3) {
    const [name, admin, lat, lon, rank, ad6, py] = row;
    const nameCore = stripAdminSuffix(name);
    const fullText = `${admin}${name}`;
    let score = 0;

    if (name === qCompact || (qCore.length >= 2 && nameCore === qCore)) {
      // 完全精确命中（如“洛阳”精准命中“洛阳市”，地级市 rank=2 绝对置顶）
      score = 2000 + rank * 160;
    } else if (name.startsWith(qCompact) || (qCore.length >= 2 && nameCore.startsWith(qCore))) {
      score = 1400 + rank * 120;
    } else if (/^[a-z]+$/.test(qLower) && qLower.length >= 2 && (py === qLower || py.startsWith(qLower))) {
      score = (py === qLower ? 1500 : 1100) + rank * 100;
    } else if (tokens.length >= 2 && tokens.every((tk) => fullText.includes(stripAdminSuffix(tk) || tk))) {
      // 多词组合（如「河南 洛阳」「杭州 余杭」）
      const lastTk = stripAdminSuffix(tokens[tokens.length - 1]) || tokens[tokens.length - 1];
      score = (name.includes(lastTk) ? 1750 : 1200) + rank * 100;
    } else if (qCore.length >= 2 && name.includes(qCore)) {
      score = 900 + rank * 80;
    } else if (qCore.length >= 2 && fullText.includes(qCore)) {
      // 上级归属命中（如搜“洛阳”顺带列出洛阳市下辖区县：涧西区、洛龙区、偃师区、栾川县等）
      score = 520 + rank * 60;
    }

    if (score > 0) {
      const key = `${name}|${admin}`;
      if (seen.has(key)) continue;
      seen.add(key);
      scored.push({
        score,
        item: {
          id: `cn-${ad6 || `${lat.toFixed(3)}-${lon.toFixed(3)}`}`,
          name,
          admin,
          lat,
          lon,
          levelTag: rank >= 2 ? '市' : '区县',
        },
      });
    }
  }

  // 2. 检索港澳台常用城市（繁简/拼音均支持）
  for (const [name, admin, lat, lon, alias] of HK_MO_TW_CITIES) {
    const aliasLower = alias.toLowerCase();
    let score = 0;
    if (name === qCompact || aliasLower.split(/\s+/).includes(qLower)) {
      score = 1950;
    } else if (name.startsWith(qCompact) || (qLower.length >= 2 && aliasLower.includes(qLower))) {
      score = 1280;
    } else if (qCompact.length >= 2 && `${name}${admin}`.includes(qCompact)) {
      score = 780;
    }
    if (score > 0) {
      const key = `${name}|${admin}`;
      if (!seen.has(key)) {
        seen.add(key);
        scored.push({
          score,
          item: {
            id: `cn-hmt-${lat.toFixed(3)}-${lon.toFixed(3)}`,
            name,
            admin,
            lat,
            lon,
            levelTag: '市',
          },
        });
      }
    }
  }

  // 3. 检索全国 L4 街道/乡镇（38,761 条）：
  // 触发条件：输入包含中文且 >=2 字，且（包含街道/镇/乡字样，或 L3 未精确命中，或用户需要更细颗粒度）
  const hasZh = /[\u4e00-\u9fa5]/.test(qCompact);
  const hasTownHint = /(街道|镇|乡|村|社区)$/.test(qCompact);
  const topL3Score = scored.reduce((m, s) => Math.max(m, s.score), 0);

  if (hasZh && qCompact.length >= 2 && (hasTownHint || topL3Score < 1800 || tokens.length >= 2)) {
    const l4 = await loadChinaL4();
    let l4Hits = 0;

    for (let i = 0; i < l4.length; i++) {
      const [townName, pIdx] = l4[i];
      const parent = l3[pIdx];
      if (!parent) continue;

      const townCore = stripAdminSuffix(townName);
      const [pName, pAdmin, pLat, pLon, , pAd6] = parent;
      const fullAdmin = pAdmin === '中国' ? pName : `${pAdmin} · ${pName}`;
      const fullPath = `${fullAdmin}${townName}`;

      let score = 0;
      if (townName === qCompact || (qCore.length >= 2 && townCore === qCore)) {
        // 街道精确命中但默认略低于同名地级市（如“洛阳”仍以洛阳市第一，而“仓前”无同名市则仓前街道第一）
        score = hasTownHint ? 1650 : 1080;
      } else if (townName.startsWith(qCompact) || (qCore.length >= 2 && townCore.startsWith(qCore))) {
        score = 860;
      } else if (
        tokens.length >= 2 &&
        tokens.every((tk) => fullPath.includes(stripAdminSuffix(tk) || tk)) &&
        townName.includes(stripAdminSuffix(tokens[tokens.length - 1]) || tokens[tokens.length - 1])
      ) {
        // 组合精搜（如「余杭 仓前」「洛阳 白马寺」）高权重置顶！
        score = 1860;
      } else if (qCore.length >= 2 && townName.includes(qCore)) {
        score = 620;
      }

      if (score > 0) {
        const key = `${townName}|${fullAdmin}`;
        if (seen.has(key)) continue;
        seen.add(key);
        scored.push({
          score,
          item: {
            id: `cn4-${pAd6}-${i}`,
            name: townName,
            admin: fullAdmin,
            lat: pLat,
            lon: pLon,
            levelTag: '街道',
          },
        });
        l4Hits++;
        if (l4Hits >= 30) break;
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const deduped: RankedCityResult[] = [];
  for (const s of scored) {
    const dup = deduped.some(
      (d) =>
        d.name === s.item.name ||
        (d.levelTag === '市' &&
          s.item.levelTag === '市' &&
          Math.abs(d.lat - s.item.lat) < 0.08 &&
          Math.abs(d.lon - s.item.lon) < 0.08)
    );
    if (!dup) deduped.push(s.item);
    if (deduped.length >= 12) break;
  }
  return deduped;
}
