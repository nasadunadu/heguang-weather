import {
  nearestChinaDistrict,
  searchChinaAndOverseas,
  type RankedCityResult,
} from '../constants/chinaCities';
import {
  fetchAppApiJson,
  isNativeAndroid,
  requestNativeAndroidPosition,
} from './nativeBridge';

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

  // 0. 优先探测服务端 /api/regeo（Web 同源 / Android 原生走 CapacitorHttp 直连生产域）
  if (allowSuburb) {
    try {
      const pj = await fetchAppApiJson<{ name?: string; admin?: string }>(
        `/api/regeo?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&acc=${Math.round(acc)}`,
        2800
      );
      if (pj?.name) return { name: pj.name, admin: pj.admin || '' };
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
 * 中国（含港澳台）四级行政区划与楼宇地标检索：
 * 1. 首选同源中国国家标准四级库（3,205 省/市/区县 + 38,761 街道/乡镇 + 港澳台）
 * 2. 若搜索词指向写字楼/园区/小区或本地库未充分命中，探测同源国内 /api/geo-search（高德/腾讯 POI）
 * 3. 不再调用海外 Open-Meteo 全球地名接口，杜绝跨国慢请求与海外地名噪音
 */
export async function searchCities(query: string): Promise<RankedCityResult[]> {
  const q = query.trim();
  if (!q) return [];

  const localHits = await searchChinaAndOverseas(q);
  const isExplicitBuilding = BUILDING_QUERY_HINT_RE.test(q);
  const wantsBuildingSearch = isExplicitBuilding || localHits.length < 2;

  let buildingHits: RankedCityResult[] = [];
  if (wantsBuildingSearch && q.length >= 2) {
    try {
      const json = await fetchAppApiJson<{ results?: RankedCityResult[] }>(
        `/api/geo-search?q=${encodeURIComponent(q)}`,
        2800
      );
      if (Array.isArray(json?.results)) {
        buildingHits = json.results.filter(
          (r) =>
            r &&
            typeof r.name === 'string' &&
            Number.isFinite(r.lat) &&
            Number.isFinite(r.lon) &&
            !outOfChina(r.lat, r.lon)
        );
      }
    } catch {
      // 静态部署尚未启用 /api/geo-search 时静默跳过
    }
  }

  if (buildingHits.length > 0) {
    // 明确搜写字楼/大厦/小区或本地行政库零命中时楼宇置顶；
    // 否则（如搜 shanghai/香港/台北）务必保持标准城市/区县置顶，再把楼宇/车站附在下方！
    const primary = isExplicitBuilding || localHits.length === 0 ? buildingHits : localHits;
    const secondary = isExplicitBuilding || localHits.length === 0 ? localHits : buildingHits;
    const merged: RankedCityResult[] = [...primary];
    for (const h of secondary) {
      const dup = merged.some(
        (m) => m.name === h.name || (Math.abs(m.lat - h.lat) < 0.01 && Math.abs(m.lon - h.lon) < 0.01)
      );
      if (!dup) merged.push(h);
      if (merged.length >= 10) break;
    }
    return merged;
  }

  return localHits;
}

const AUTO_GEO_PROMPTED_KEY = 'hgtc_geo_auto_prompted_v1';
const LAST_GPS_SYNC_AT_KEY = 'hgtc_last_gps_sync_at_v1';

// iOS 桌面 Web App（Standalone WebClip）每次冷启动/刷新都会重置定位弹窗状态；
// 用内存级会话标志记录「本次冷启会话中是否已获授权」，防止未点 🎯 时重复弹窗。
let iosStandaloneSessionGranted = false;

export function isIosStandalonePwa(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  const navStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const mqStandalone =
    typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  return navStandalone || mqStandalone;
}

export function markIosStandaloneGeoSessionGranted(): void {
  iosStandaloneSessionGranted = true;
  try {
    localStorage.setItem(AUTO_GEO_PROMPTED_KEY, '1');
  } catch {
    // ignore
  }
}

export function readLastGpsSyncAt(): number {
  try {
    const raw = localStorage.getItem(LAST_GPS_SYNC_AT_KEY);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function writeLastGpsSyncAt(ts: number): void {
  try {
    localStorage.setItem(LAST_GPS_SYNC_AT_KEY, String(ts));
  } catch {
    // ignore
  }
}

/**
 * 判断静默自动定位是否安全（不会在每次打开/刷新时反复弹出系统定位授权框）：
 * - Android 原生 App：原生权限永久记住，始终放行；
 * - iOS 桌面 Web App（Standalone）：Apple WebKit 冷启/刷新易重复弹窗，若本地已有保存城市或曾弹窗过，
 *   除非本次运行会话已手动授权，否则绝不自动调起 geolocation（用户点右上角 🎯 仍随时可定位）；
 * - 普通浏览器：通过 Permissions API 预检，仅在 `granted` 或首次访问尚无城市时自动定位。
 */
export async function canAutoLocateSilently(hasSavedLocation: boolean): Promise<boolean> {
  if (isNativeAndroid()) return true;
  if (typeof window === 'undefined' || !('geolocation' in navigator)) return false;

  let alreadyPrompted = false;
  try {
    alreadyPrompted = localStorage.getItem(AUTO_GEO_PROMPTED_KEY) === '1';
  } catch {
    alreadyPrompted = false;
  }

  const markPrompted = () => {
    try {
      localStorage.setItem(AUTO_GEO_PROMPTED_KEY, '1');
    } catch {
      // ignore
    }
  };

  // iOS 桌面 Web App 专项防重复弹窗（WebKit Standalone 即使 permissions 返回 granted 也可能冷启复弹）
  if (isIosStandalonePwa()) {
    if (iosStandaloneSessionGranted) return true;
    if (hasSavedLocation || alreadyPrompted) return false;
    markPrompted();
    return true;
  }

  // 普通浏览器（含 iOS Safari 浏览器页签 / Chrome / 桌面浏览器）：预检 Permissions API
  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      if (status.state === 'granted') return true;
      if (status.state === 'denied') return false;
      // status.state === 'prompt'
      if (hasSavedLocation || alreadyPrompted) return false;
      markPrompted();
      return true;
    }
  } catch {
    // 部分旧版 WebKit 不支持 permissions.query('geolocation')，走下方保守策略
  }

  if (hasSavedLocation || alreadyPrompted) return false;
  markPrompted();
  return true;
}

/**
 * 智能收敛高精度 GPS 定位：
 * - 使用 watchPosition + maximumAge: 0 + pos.timestamp 新鲜度硬校验，
 *   彻底杜绝 iOS CoreLocation 首帧吐出几分钟/几小时前的旧高精缓存点（如离开家到公司却被旧缓存锁死）；
 * - 若首帧在 250ms 内瞬回高精点，额外留 1.2s 窗口等待系统刷新真实新点覆盖；
 * - 同时返回 accuracy（米），供逆地理层严格防漂移（精度 > 900m 绝不乱报 1 公里外的小区名）。
 */
export function requestBrowserPosition(): Promise<{ lat: number; lon: number; accuracy: number }> {
  if (isNativeAndroid()) {
    return requestNativeAndroidPosition(8500);
  }
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('当前浏览器不支持地理定位'));
      return;
    }

    const startedAt = Date.now();
    let settled = false;
    let bestFresh: { lat: number; lon: number; accuracy: number; ts: number; instant: boolean } | null = null;
    let bestFallback: { lat: number; lon: number; accuracy: number; ts: number } | null = null;
    let freshCount = 0;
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
      resolve({ lat: pos.lat, lon: pos.lon, accuracy: pos.accuracy });
    };

    hardTimer = window.setTimeout(() => {
      if (bestFresh) {
        finish(bestFresh);
      } else if (bestFallback) {
        finish(bestFallback);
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
          { enableHighAccuracy: false, timeout: 5000, maximumAge: 10000 }
        );
      }
    }, 8500);

    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now();
        const ts = typeof pos.timestamp === 'number' && pos.timestamp > 0 ? pos.timestamp : now;
        const isStale = ts < startedAt - 15000;
        const sample = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 500,
          ts,
        };

        if (!bestFallback || sample.ts > bestFallback.ts || sample.accuracy < bestFallback.accuracy) {
          bestFallback = sample;
        }

        // iOS CoreLocation 常在首帧吐出历史高精度缓存点（例如在家时的旧定位），绝不可直接早停！
        if (isStale) {
          return;
        }

        const elapsed = now - startedAt;
        const instant = freshCount === 0 && elapsed < 250;
        const freshSample = { ...sample, instant };
        freshCount += 1;
        if (
          !bestFresh ||
          // 首帧 <250ms 瞬回极可能是 iOS CoreLocation 历史缓存点：只要后续真实采样精度在楼宇级(<=220m)内，无条件覆盖！
          (bestFresh.instant && !instant && sample.accuracy <= 220) ||
          sample.accuracy < bestFresh.accuracy ||
          (sample.ts > bestFresh.ts && sample.accuracy <= Math.max(85, bestFresh.accuracy + 35))
        ) {
          bestFresh = freshSample;
        }

        // 真正新鲜的高精度锁：若已过 250ms 或已拿到第 2 帧新鲜采样，立即返回；
        // 若 < 250ms 瞬回第 1 帧，留 1.5s 给 CoreLocation 刷新成当前物理位置
        if (bestFresh.accuracy <= 65 && (elapsed >= 250 || freshCount >= 2)) {
          finish(bestFresh);
          return;
        }

        if (settleTimer === null) {
          const waitMs = bestFresh.accuracy <= 65 ? 1500 : 3200;
          settleTimer = window.setTimeout(() => {
            if (bestFresh) finish(bestFresh);
            else if (bestFallback) finish(bestFallback);
          }, waitMs);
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
        if (bestFresh) {
          finish(bestFresh);
        } else if (bestFallback) {
          finish(bestFallback);
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  });
}
