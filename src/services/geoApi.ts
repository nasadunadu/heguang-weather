import {
  nearestChinaDistrict,
  searchChinaAndOverseas,
  type RankedCityResult,
} from '../constants/chinaCities';

const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

function outOfChina(lat: number, lon: number): boolean {
  return lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLon(x: number, y: number): number {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0;
  return ret;
}

/** 浏览器 GPS (WGS-84) → 国内高德/腾讯火星坐标系 (GCJ-02) */
export function wgs84ToGcj02(lat: number, lon: number): { lat: number; lon: number } {
  if (outOfChina(lat, lon)) return { lat, lon };
  let dLat = transformLat(lon - 105.0, lat - 35.0);
  let dLon = transformLon(lon - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLon = (dLon * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return { lat: lat + dLat, lon: lon + dLon };
}

/** 轻量繁简清洗常见中国地名用字 */
function normalizeZhPlace(raw: string): string {
  return raw
    .replace(/餘/g, '余')
    .replace(/區/g, '区')
    .replace(/縣/g, '县')
    .replace(/臺/g, '台')
    .replace(/灣/g, '湾')
    .replace(/廣/g, '广')
    .replace(/東/g, '东')
    .replace(/蘇/g, '苏')
    .replace(/華/g, '华')
    .replace(/陽/g, '阳')
    .replace(/寧/g, '宁')
    .replace(/慶/g, '庆')
    .replace(/漢/g, '汉')
    .replace(/門/g, '门')
    .replace(/島/g, '岛')
    .replace(/雲/g, '云')
    .replace(/溫/g, '温')
    .replace(/陝/g, '陕')
    .replace(/遼/g, '辽')
    .replace(/齊/g, '齐')
    .replace(/鎮/g, '镇')
    .replace(/鄉/g, '乡')
    .trim();
}

function isUsableZhLabel(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const t = s.trim();
  if (t.length < 2 || t.length > 18) return false;
  if (/^\d+$/.test(t)) return false;
  // 至少包含两个中文字符，避免纯数字邮编或单字母楼栋号（如 "C" / "311121"）
  const zhCount = (t.match(/[\u4e00-\u9fa5]/g) || []).length;
  return zhCount >= 2;
}

function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * 111320;
  const dLon = (lon2 - lon1) * 111320 * Math.cos((lat1 * Math.PI) / 180);
  return Math.hypot(dLat, dLon);
}

const NOISE_POI_VALS = new Set([
  'postcode',
  'city',
  'district',
  'cafe',
  'fast_food',
  'restaurant',
  'bank',
  'atm',
  'toilets',
  'parking',
  'bus_stop',
  'bicycle_rental',
  'charging_station',
  'vending_machine',
  'waste_basket',
  'bench',
]);

const GENERIC_BUILDING_RE =
  /^(综合楼|教学楼|办公楼|实验楼|宿舍楼|停车[场楼]|地下车库|大门|北门|南门|东门|西门|入口|出口|出入口|裙楼|门卫室|传达室|卫生间|公厕|\d+号楼|[A-Za-z0-9]+座|[A-Za-z0-9]+栋)$/;

const AMAP_BUILDING_TYPE_RE = /^(1201|1202|1203|0601|1412|0901|1501|1502|1101|1301)/;
const AMAP_NOISE_NAME_RE = /(停车场|地下车库|出入口|充电站|公交站|地铁口|卫生间|洗手间|门卫|快递|菜鸟驿站|便利店|丰巢)/;
const BUILDING_QUERY_HINT_RE = /(大厦|中心|广场|园区|产业园|科技园|软件园|写字楼|小区|花园|公寓|府|苑|城|SOHO|大楼|基地|孵化器)/i;

function cleanBuildingName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const t = normalizeZhPlace(raw)
    .replace(/\(.*?(出入口|停车场|地下车库|东门|西门|南门|北门|正门).*?\)$/g, '')
    .replace(/（.*?(出入口|停车场|地下车库|东门|西门|南门|北门|正门).*?）$/g, '')
    .trim();
  if (!isUsableZhLabel(t)) return '';
  if (GENERIC_BUILDING_RE.test(t) || AMAP_NOISE_NAME_RE.test(t)) return '';
  return t;
}

/**
 * 免费免 Key 的写字楼/园区/社区/街道级精细逆地理编码（并发 Photon + OSM Nominatim）：
 * - 修复原版误杀 building=yes / shop=mall 以及国内 Nominatim 阻断拖慢 3.6s 的问题
 * - 严格按定位精度 accuracy 分级：
 *   - accuracy <= 180m：允许匹配 240m 内的真实写字楼/园区/住宅小区/商业综合体
 *   - 180m < accuracy <= 900m：只匹配社区/街道，避免室内漂移张冠李戴
 *   - accuracy > 900m：直接回退区县
 */
async function fetchFreeFinePoi(
  lat: number,
  lon: number,
  districtName: string,
  allowBuildingPoi: boolean
): Promise<{ spot: string; suburb: string } | null> {
  const photonUrl = `https://photon.komoot.io/reverse?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&limit=10`;
  const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&zoom=18&addressdetails=1&accept-language=zh-CN`;

  const skipDup = (v: string) =>
    !v || v === districtName || v === '中国' || (/(省|市|区|县)$/.test(v) && v.length <= 4);

  const parsePhoton = (data: unknown) => {
    let buildingPoi = '';
    let buildingDist = Infinity;
    let suburb = '';
    let road = '';
    const features = Array.isArray((data as { features?: unknown[] })?.features)
      ? ((data as { features: Array<{ geometry?: { coordinates?: [number, number] }; properties?: Record<string, unknown> }> })
          .features)
      : [];

    for (const f of features) {
      const p = f.properties || {};
      const coords = f.geometry?.coordinates;
      const dist =
        Array.isArray(coords) && coords.length >= 2
          ? distanceMeters(lat, lon, coords[1], coords[0])
          : 9999;

      const key = String(p.osm_key || '');
      const val = String(p.osm_value || '');
      const rawName = isUsableZhLabel(p.name) ? normalizeZhPlace(p.name) : '';
      const rawDist = isUsableZhLabel(p.district) ? normalizeZhPlace(p.district) : '';
      if (rawDist && !suburb && rawDist !== districtName) suburb = rawDist;

      if (!rawName || skipDup(rawName)) continue;
      if (NOISE_POI_VALS.has(val) || (key === 'shop' && val !== 'mall')) continue;
      if (GENERIC_BUILDING_RE.test(rawName) || AMAP_NOISE_NAME_RE.test(rawName)) continue;

      const isRealCompoundOrBuilding =
        key === 'building' ||
        key === 'office' ||
        (key === 'shop' && val === 'mall') ||
        (key === 'landuse' && ['commercial', 'residential', 'industrial', 'retail', 'education'].includes(val)) ||
        (key === 'amenity' &&
          [
            'university',
            'hospital',
            'school',
            'library',
            'theatre',
            'townhall',
            'community_centre',
            'arts_centre',
            'conference_centre',
            'exhibition_centre',
            'courthouse',
          ].includes(val)) ||
        (key === 'tourism' && ['hotel', 'museum', 'attraction'].includes(val)) ||
        (key === 'leisure' && ['park', 'stadium', 'sports_centre'].includes(val)) ||
        (key === 'railway' && val === 'station') ||
        (key === 'aeroway' && val === 'terminal');

      if (allowBuildingPoi && isRealCompoundOrBuilding && dist <= 240 && dist < buildingDist) {
        buildingPoi = rawName;
        buildingDist = dist;
      } else if (key === 'highway' && dist <= 180 && !road) {
        road = rawName;
      }
    }
    return { buildingPoi, suburb, road };
  };

  const phoPromise = fetch(photonUrl, { signal: AbortSignal.timeout(4800) })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  const nomPromise = fetch(nomUrl, { signal: AbortSignal.timeout(2600) })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);

  // 国内 Nominatim 常被阻断超时：一旦 Photon 先命中真实楼宇/园区，直接返回，不再干等 2.6s
  const phoData = await phoPromise;
  const phoParsed = parsePhoton(phoData);
  if (allowBuildingPoi && phoParsed.buildingPoi) {
    return { spot: phoParsed.buildingPoi, suburb: phoParsed.suburb };
  }

  let { buildingPoi, suburb, road } = phoParsed;
  let community = '';

  const nomData = await nomPromise;
  if (nomData && typeof nomData === 'object') {
    const d = nomData as { name?: string; address?: Record<string, string> };
    const addr = d.address || {};
    const topName = isUsableZhLabel(d.name) ? normalizeZhPlace(d.name) : '';
    if (allowBuildingPoi && !buildingPoi) {
      const poiCandidate = [
        addr.commercial,
        addr.residential,
        addr.industrial,
        addr.office,
        addr.building,
        addr.quarter,
        topName,
      ]
        .map((x) => cleanBuildingName(x))
        .find((x) => x && !skipDup(x) && !/(路|街|道|巷|弄)$/.test(x));
      if (poiCandidate) buildingPoi = poiCandidate;
    }

    const nb = isUsableZhLabel(addr.neighbourhood) ? normalizeZhPlace(addr.neighbourhood) : '';
    if (nb && !skipDup(nb)) community = nb;

    const sb = [addr.suburb, addr.town, addr.city_district]
      .map((x) => (isUsableZhLabel(x) ? normalizeZhPlace(x) : ''))
      .find((x) => x && x !== districtName);
    if (sb && !suburb) suburb = sb;

    const rd = isUsableZhLabel(addr.road) ? normalizeZhPlace(addr.road) : '';
    if (rd && !road) road = rd;
  }

  const spot = allowBuildingPoi ? buildingPoi || community || suburb || road : community || suburb;
  if (!spot) return null;
  return { spot, suburb };
}

function extractAmapBuildingSpot(
  regeo: Record<string, unknown>,
  allowBuildingPoi: boolean,
  allowSuburb: boolean
): { fine: string; district: string; township: string; city: string; province: string } {
  const comp = (regeo?.addressComponent || {}) as Record<string, unknown>;
  const district = typeof comp.district === 'string' ? comp.district : '';
  const township = typeof comp.township === 'string' ? comp.township : '';
  const province = typeof comp.province === 'string' ? comp.province : '';
  const city = typeof comp.city === 'string' && comp.city ? comp.city : province;

  if (!allowBuildingPoi) {
    return { fine: allowSuburb ? township : '', district, township, city, province };
  }

  // 1. 优先高德 AOI（园区/写字楼/小区闭合面，150m 内命中精准度最高）
  const aois = Array.isArray(regeo?.aois) ? (regeo.aois as Array<Record<string, unknown>>) : [];
  for (const a of aois) {
    const dist = Number(a.distance ?? 999);
    const name = cleanBuildingName(a.name);
    if (name && dist <= 150) {
      return { fine: name, district, township, city, province };
    }
  }

  // 2. 其次高德 addressComponent.building.name（注意高德空值常为数组 []）
  const bldgObj = comp.building as Record<string, unknown> | undefined;
  const bldgName = cleanBuildingName(bldgObj?.name);
  if (bldgName) {
    return { fine: bldgName, district, township, city, province };
  }

  // 3. 精选楼宇/写字楼/园区/小区/商场 POI（严格按 typecode 过滤便利店与停车场噪音）
  const pois = Array.isArray(regeo?.pois) ? (regeo.pois as Array<Record<string, unknown>>) : [];
  let bestPoi = '';
  let bestScore = Infinity;
  for (const p of pois) {
    const dist = Number(p.distance ?? 999);
    if (dist > 200) continue;
    const typecode = String(p.typecode || '');
    const name = cleanBuildingName(p.name);
    if (!name) continue;
    const isBuildingType = AMAP_BUILDING_TYPE_RE.test(typecode);
    if (!isBuildingType && dist > 80) continue;
    const score = isBuildingType ? dist : dist + 140;
    if (score < bestScore) {
      bestScore = score;
      bestPoi = name;
    }
  }

  return {
    fine: bestPoi || township,
    district,
    township,
    city,
    province,
  };
}

export async function reverseGeocode(
  lat: number,
  lon: number,
  amapKey?: string,
  accuracyMeters?: number
): Promise<{ name: string; admin: string }> {
  const acc = typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters) ? accuracyMeters : 100;
  const allowBuildingPoi = acc <= 220;
  const allowSuburb = acc <= 900;

  // 0. 优先探测服务端同源 /api/regeo（接入高德/腾讯双引擎，国内 35~50ms 精准到楼宇）
  if (allowSuburb) {
    try {
      const proxyRes = await fetch(
        `/api/regeo?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&acc=${Math.round(acc)}`,
        {
          headers: { 'X-Requested-With': 'HeguangWeather' },
          signal: AbortSignal.timeout(2600),
        }
      );
      if (proxyRes.ok && proxyRes.headers.get('content-type')?.includes('application/json')) {
        const pj = (await proxyRes.json()) as { name?: string; admin?: string };
        if (pj?.name) return { name: pj.name, admin: pj.admin || '' };
      }
    } catch {
      // 静态部署尚未启用 /api/regeo 时静默降级
    }
  }

  // 1. 若存在高德 Web Key，按精度分级输出楼宇 AOI / 写字楼 / 街道 / 区县（自动转 GCJ-02）
  if (amapKey && amapKey.trim()) {
    try {
      const gcj = wgs84ToGcj02(lat, lon);
      const poitype = '120201|120202|120203|120100|120300|120302|060101|141200|090100|150104|150200';
      const url = `https://restapi.amap.com/v3/geocode/regeo?output=json&location=${gcj.lon.toFixed(6)},${gcj.lat.toFixed(6)}&key=${encodeURIComponent(amapKey.trim())}&extensions=all&radius=300&poitype=${encodeURIComponent(poitype)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const json = await res.json();
        const regeo = json?.regeocode;
        if (json?.status === '1' && regeo) {
          const { fine, district, township, city, province } = extractAmapBuildingSpot(
            regeo,
            allowBuildingPoi,
            allowSuburb
          );
          const name =
            fine && district && !fine.includes(district)
              ? `${district} · ${fine}`
              : fine || district || city || '当前位置';
          const admin = [province, city, township]
            .filter((v) => typeof v === 'string' && v && !name.includes(v))
            .join(' · ');
          return { name, admin };
        }
      }
    } catch {
      // fall through
    }
  }

  // 2. 本地官方区县库即时兜底 + 按定位精度分级升级精细地名
  const cn = await nearestChinaDistrict(lat, lon).catch(() => null);
  if (cn) {
    if (allowSuburb) {
      try {
        const fine = await fetchFreeFinePoi(lat, lon, cn.name, allowBuildingPoi);
        if (fine?.spot) {
          const displayName = fine.spot.includes(cn.name) ? fine.spot : `${cn.name} · ${fine.spot}`;
          const adminParts = [cn.admin, fine.suburb && fine.suburb !== fine.spot ? fine.suburb : ''].filter(Boolean);
          return { name: displayName, admin: adminParts.join(' · ') };
        }
      } catch {
        // 超时或无外网时无缝保留区县名
      }
    }
    return cn;
  }

  // 3. 海外定位兜底：BigDataCloud 客户端逆地理编码（CORS: *）
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat.toFixed(5)}&longitude=${lon.toFixed(5)}&localityLanguage=zh`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const d = await res.json();
      const loc = normalizeZhPlace(d.locality || '');
      const city = normalizeZhPlace(d.city || '');
      const sub = normalizeZhPlace(d.principalSubdivision || '');
      const name = loc || city || sub || '当前位置';
      const admin = [sub, city].filter((v) => v && v !== name).join(' · ') || d.countryName || '';
      return { name, admin };
    }
  } catch {
    // ignore
  }

  return { name: `当前位置`, admin: `${lat.toFixed(2)}°N, ${lon.toFixed(2)}°E` };
}

/**
 * 权威城市、四级行政区划与楼宇地标检索：
 * 1. 首选同源中国国家标准四级库（3,205 省/市/区县 + 38,761 街道/乡镇）与常用海外城市
 * 2. 若搜索词指向写字楼/园区/小区或本地库未充分命中，自动探测同源 /api/geo-search（高德/腾讯 POI）
 * 3. 冷门海外地名兜底使用 Open-Meteo 全球检索并过滤海外幽灵村镇
 */
export async function searchCities(query: string): Promise<RankedCityResult[]> {
  const q = query.trim();
  if (!q) return [];

  const localHits = await searchChinaAndOverseas(q);
  const wantsBuildingSearch = BUILDING_QUERY_HINT_RE.test(q) || localHits.length < 2;

  let buildingHits: RankedCityResult[] = [];
  if (wantsBuildingSearch && q.length >= 2) {
    try {
      const res = await fetch(`/api/geo-search?q=${encodeURIComponent(q)}`, {
        headers: { 'X-Requested-With': 'HeguangWeather' },
        signal: AbortSignal.timeout(2600),
      });
      if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
        const json = (await res.json()) as { results?: RankedCityResult[] };
        if (Array.isArray(json.results)) {
          buildingHits = json.results.filter(
            (r) => r && typeof r.name === 'string' && Number.isFinite(r.lat) && Number.isFinite(r.lon)
          );
        }
      }
    } catch {
      // 静态部署尚未启用 /api/geo-search 时静默跳过
    }
  }

  if (buildingHits.length > 0) {
    const merged: RankedCityResult[] = [...buildingHits];
    for (const h of localHits) {
      const dup = merged.some(
        (m) => m.name === h.name || (Math.abs(m.lat - h.lat) < 0.01 && Math.abs(m.lon - h.lon) < 0.01)
      );
      if (!dup) merged.push(h);
      if (merged.length >= 10) break;
    }
    return merged;
  }

  // 中国四级库已精准命中充足结果时直接返回，绝不被海外 GeoNames 乡镇污染！
  if (localHits.length >= 2) {
    return localHits;
  }

  // 冷门海外城市 / 英文全球地名兜底
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=12&language=zh&format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return localHits;
    const json = await res.json();
    const list: Array<Record<string, unknown>> = Array.isArray(json.results) ? json.results : [];

    const remoteRanked = list
      .filter((r) => {
        // 如果中国本地库已经有该国数据，过滤掉 GeoNames 里中国人口为 0 的村镇噪音
        const cc = String(r.country_code || '');
        const pop = Number(r.population || 0);
        if (cc === 'CN' && pop < 20000) return false;
        return true;
      })
      .sort((a, b) => Number(b.population || 0) - Number(a.population || 0))
      .map((r): RankedCityResult => {
        const name = normalizeZhPlace(String(r.name || ''));
        const admin1 = normalizeZhPlace(String(r.admin1 || ''));
        const admin2 = normalizeZhPlace(String(r.admin2 || ''));
        const country = normalizeZhPlace(String(r.country || ''));
        const lat = Number(r.latitude);
        const lon = Number(r.longitude);
        const isCn = String(r.country_code || '') === 'CN';
        return {
          id: `geo-${lat.toFixed(3)}-${lon.toFixed(3)}`,
          name,
          admin: [country && !isCn ? country : '', admin1, admin2 !== name ? admin2 : '']
            .filter(Boolean)
            .join(' · '),
          lat,
          lon,
          levelTag: isCn ? '区县' : '海外',
        };
      });

    // 合并去重（本地权威结果始终排在最前）
    const merged: RankedCityResult[] = [...localHits];
    for (const r of remoteRanked) {
      const dup = merged.some(
        (m) => Math.abs(m.lat - r.lat) < 0.15 && Math.abs(m.lon - r.lon) < 0.15
      );
      if (!dup) merged.push(r);
      if (merged.length >= 10) break;
    }
    return merged;
  } catch {
    return localHits;
  }
}

/**
 * 智能收敛高精度 GPS 定位：
 * - 使用 watchPosition + maximumAge: 0，避免手机室内首次直接吐出 1~2km 粗基站缓存点；
 * - 若首个采样精度已 <= 65m 立即返回；否则等待最多 3.2s 让 GPS/Wi-Fi 收敛并取精度最高的一次采样；
 * - 同时返回 accuracy（米），供逆地理层严格防漂移（精度 > 900m 绝不乱报 1 公里外的小区名）。
 */
export function requestBrowserPosition(): Promise<{ lat: number; lon: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('当前浏览器不支持地理定位'));
      return;
    }

    let settled = false;
    let best: { lat: number; lon: number; accuracy: number } | null = null;
    let watchId: number | null = null;
    let settleTimer: number | null = null;
    let hardTimer: number | null = null;

    const cleanup = () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      if (hardTimer !== null) {
        window.clearTimeout(hardTimer);
        hardTimer = null;
      }
    };

    const finish = (pos: { lat: number; lon: number; accuracy: number }) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(pos);
    };

    hardTimer = window.setTimeout(() => {
      if (best) {
        finish(best);
      } else {
        cleanup();
        navigator.geolocation.getCurrentPosition(
          (p) =>
            finish({
              lat: p.coords.latitude,
              lon: p.coords.longitude,
              accuracy: p.coords.accuracy || 1500,
            }),
          (err) => {
            if (!settled) {
              settled = true;
              reject(err);
            }
          },
          { enableHighAccuracy: false, timeout: 5000, maximumAge: 120000 }
        );
      }
    }, 8500);

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const sample = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 500,
        };
        if (!best || sample.accuracy < best.accuracy) {
          best = sample;
        }
        // 已拿到真正高精度卫星/Wi-Fi 锁（<= 65m），立即返回
        if (best.accuracy <= 65) {
          finish(best);
          return;
        }
        // 首次拿到粗采样后，多等 3.2 秒让手机 GPS 收敛到更准坐标
        if (settleTimer === null) {
          settleTimer = window.setTimeout(() => {
            if (best) finish(best);
          }, 3200);
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          if (!settled) {
            settled = true;
            cleanup();
            reject(err);
          }
          return;
        }
        if (best) {
          finish(best);
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  });
}
