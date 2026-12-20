import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCompiledService } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const weatherConstants = await loadCompiledService('constants/weather.js');
const atmosphere = await loadCompiledService('constants/atmosphere.js');
const solarTermsCatalog = await loadCompiledService('data/solarTermsCatalog.js');

let themeState = null;
try {
  themeState = await loadCompiledService('utils/themeState.js');
} catch {
  themeState = null;
}

const KNOWN_SCENE_CELESTIAL_FILES = new Set([
  'night-01.jpg',
  'night-03.jpg',
  'sunny-01.jpg',
  'sunny-08.jpg',
]);

function fallbackLegacyEmblemDiscCount(code, wxKey, isDay, windSpeed) {
  const { kind } = weatherConstants.getWeatherInfo(code, wxKey);
  const isWindy = isDay && windSpeed >= 24 && (kind === 'sun' || kind === 'partly' || kind === 'cloud');
  if (!isDay && (kind === 'sun' || kind === 'partly' || kind === 'cloud')) return 1;
  if (kind === 'thunder') return 0;
  if (kind === 'drizzle' || kind === 'rain' || kind === 'heavy-rain') return 0;
  if (kind === 'snow') return 0;
  if (isWindy) return 0;
  if (kind === 'fog') return 1;
  if (kind === 'cloud') return 0;
  if (kind === 'partly') return 1;
  return 1;
}

function collectFilesRecursive(dir, ext) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFilesRecursive(full, ext));
    else if (entry.isFile() && entry.name.endsWith(ext)) out.push(full);
  }
  return out.sort();
}

test('T1: 全天象一万零八十组组合枚举同屏双日月必须严格为零', () => {
  const codes = [...Object.keys(weatherConstants.WMO_CODES).map(Number), 56, 57];
  assert.equal(codes.length, 28, '全量枚举应覆盖 28 个 WMO 天气码');
  const wxKeys = [undefined, 'sleet', 'haze', 'dust', 'sandstorm', 'hail'];
  const dayFlags = [true, false];
  const winds = [0, 12, 30];
  const cityIndices = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

  const hasEmblemFn = typeof atmosphere.emblemDiscCount === 'function';
  let total = 0;
  let dualCount = 0;
  const hitScenes = new Set();

  for (const code of codes) {
    for (const wxKey of wxKeys) {
      for (const isDay of dayFlags) {
        for (const windSpeed of winds) {
          for (const cityIndex of cityIndices) {
            total += 1;
            const atm = atmosphere.resolveAtmosphere(code, isDay, windSpeed, cityIndex, wxKey);
            const file = path.basename(atm.sceneSrc);
            hitScenes.add(file);
            const sceneDisc = KNOWN_SCENE_CELESTIAL_FILES.has(file) ? 1 : 0;
            const suppressed = Boolean(atm.hasCelestialBody);
            const emblemDisc = hasEmblemFn
              ? atmosphere.emblemDiscCount(code, wxKey, isDay, windSpeed, suppressed)
              : fallbackLegacyEmblemDiscCount(code, wxKey, isDay, windSpeed);
            if (sceneDisc + emblemDisc > 1) {
              dualCount += 1;
            }
          }
        }
      }
    }
  }

  assert.equal(total, 10080, '全天象枚举总数应为 10080 组');
  assert.equal(hitScenes.size, 30, '全天象路由应命中全部 30 张在用场景图');
  assert.equal(dualCount, 0, `存在 ${dualCount} 组同屏双日月违规组合`);
  assert.equal(hasEmblemFn, true, 'atmosphere.ts 必须导出与视图同源的 emblemDiscCount');
});

test('T2: 场景与节气天体登记表及画心让位表完整一致', () => {
  const sceneFiles = fs
    .readdirSync(path.join(ROOT, 'public', 'scenes'))
    .filter((f) => f.endsWith('.jpg') && !f.startsWith('scene-'))
    .sort();
  assert.equal(sceneFiles.length, 30, 'public/scenes 在用轮播图应为 30 张');

  const termFiles = fs
    .readdirSync(path.join(ROOT, 'public', 'calendar-assets', 'solar-terms'))
    .filter((f) => f.endsWith('.webp'))
    .sort();
  assert.equal(termFiles.length, 24, 'solar-terms 节气宋画应为 24 幅');

  assert.ok(atmosphere.SCENE_CELESTIAL, 'atmosphere.ts 必须导出 SCENE_CELESTIAL');
  const celestialKeys = Object.keys(atmosphere.SCENE_CELESTIAL).sort();
  assert.deepEqual(celestialKeys, ['night-01.jpg', 'night-03.jpg', 'sunny-01.jpg', 'sunny-08.jpg']);
  assert.equal(atmosphere.SCENE_CELESTIAL['night-01.jpg'].artShiftY, 60);
  assert.equal(atmosphere.SCENE_CELESTIAL['night-01.jpg'].artFillHex, '#2C386C');
  assert.equal(atmosphere.SCENE_CELESTIAL['night-03.jpg'].artShiftY, 60);
  assert.equal(atmosphere.SCENE_CELESTIAL['night-03.jpg'].artFillHex, '#173866');
  assert.equal(atmosphere.SCENE_CELESTIAL['sunny-01.jpg'].body, 'sun');
  assert.equal(atmosphere.SCENE_CELESTIAL['sunny-08.jpg'].body, 'sun');

  assert.ok(solarTermsCatalog.SOLAR_TERM_CELESTIAL, 'solarTermsCatalog.ts 必须导出 SOLAR_TERM_CELESTIAL');
  assert.ok(solarTermsCatalog.SOLAR_TERM_ART_FRAME, 'solarTermsCatalog.ts 必须导出 SOLAR_TERM_ART_FRAME');
  assert.deepEqual(Object.keys(solarTermsCatalog.SOLAR_TERM_CELESTIAL).sort(), ['16-qiufen', '22-dongzhi']);
  assert.equal(solarTermsCatalog.SOLAR_TERM_CELESTIAL['16-qiufen'], 'moon');
  assert.equal(solarTermsCatalog.SOLAR_TERM_CELESTIAL['22-dongzhi'], 'sun');

  const frameKeys = Object.keys(solarTermsCatalog.SOLAR_TERM_ART_FRAME).sort();
  assert.deepEqual(frameKeys, ['16-qiufen', '22-dongzhi']);
  for (const key of frameKeys) {
    const f = solarTermsCatalog.SOLAR_TERM_ART_FRAME[key];
    assert.ok(f.scale >= 1 && f.scale <= 1.25, `${key} artFrame.scale 超出安全范围`);
  }
  assert.equal(solarTermsCatalog.SOLAR_TERM_ART_FRAME['16-qiufen'].scale, 1.18);
  assert.equal(solarTermsCatalog.SOLAR_TERM_ART_FRAME['16-qiufen'].origin, '0% 20%');
  assert.equal(solarTermsCatalog.SOLAR_TERM_ART_FRAME['22-dongzhi'].scale, 1.12);
  assert.equal(solarTermsCatalog.SOLAR_TERM_ART_FRAME['22-dongzhi'].origin, '100% 25%');

  const qiufen = solarTermsCatalog.SOLAR_TERMS_CATALOG.find((t) => t.slug === '16-qiufen');
  const dongzhi = solarTermsCatalog.SOLAR_TERMS_CATALOG.find((t) => t.slug === '22-dongzhi');
  assert.equal(qiufen?.celestial, 'moon');
  assert.equal(dongzhi?.celestial, 'sun');
  assert.deepEqual(qiufen?.artFrame, { scale: 1.18, origin: '0% 20%' });
  assert.deepEqual(dongzhi?.artFrame, { scale: 1.12, origin: '100% 25%' });
});

test('T3: resolveAtmosphere 既有返回字段向后兼容不污染 Android 小组件契约', () => {
  const sunny = atmosphere.resolveAtmosphere(0, true, 5, 0);
  assert.equal(sunny.kind, 'sunny');
  assert.equal(sunny.isDarkText, true);
  assert.equal(sunny.solidBackdrop, '#c9d3b7');
  assert.equal(sunny.bottomFadeColor, '#F5F2EB');
  assert.equal(sunny.hasCelestialBody, true);

  const rainy = atmosphere.resolveAtmosphere(63, true, 8, 1);
  assert.equal(rainy.kind, 'rainy');
  assert.equal(rainy.isDarkText, false);
  assert.equal(rainy.solidBackdrop, '#2e4e63');
  assert.equal(rainy.hasCelestialBody, false);

  const night0 = atmosphere.resolveAtmosphere(0, false, 4, 0);
  assert.equal(night0.kind, 'night');
  assert.equal(night0.isDarkText, false);
  assert.equal(night0.solidBackdrop, '#182b45');
  assert.equal(night0.hasCelestialBody, true);

  const night1 = atmosphere.resolveAtmosphere(0, false, 4, 1);
  assert.equal(night1.kind, 'night');
  assert.equal(night1.isDarkText, false);
  assert.equal(night1.hasCelestialBody, false);
});

test('T4: 三十张场景图深色光学参数与物理顶色亮度六态契约', () => {
  assert.equal(typeof atmosphere.resolveHeroSurface, 'function', 'atmosphere.ts 必须导出 resolveHeroSurface');
  assert.ok(themeState, 'src/utils/themeState.ts 必须存在并编译导出');
  assert.equal(typeof themeState.relativeLuminance, 'function');
  assert.equal(typeof themeState.resolveTopBarContract, 'function');

  const sceneFiles = fs
    .readdirSync(path.join(ROOT, 'public', 'scenes'))
    .filter((f) => f.endsWith('.jpg') && !f.startsWith('scene-'))
    .sort();
  assert.equal(sceneFiles.length, 30);

  for (const file of sceneFiles) {
    const isNight = file.startsWith('night-');
    const kind = file.startsWith('sunny-')
      ? 'sunny'
      : file.startsWith('cloudy-')
        ? 'cloudy'
        : file.startsWith('windy-')
          ? 'windy'
          : file.startsWith('snowy-')
            ? 'snowy'
            : file.startsWith('foggy-')
              ? 'foggy'
              : file.startsWith('rainy-')
                ? 'rainy'
                : 'night';
    const fakeAtm = {
      kind,
      label: kind,
      sceneSrc: `./scenes/${file}`,
      variantIndex: 0,
      isDarkText: !isNight && kind !== 'rainy',
      skyGradient: '',
      imageFilter: '',
      bottomFadeColor: '#F5F2EB',
      solidBackdrop: isNight ? '#182b45' : '#c9d3b7',
      hasCelestialBody: Boolean(atmosphere.SCENE_CELESTIAL[file]),
      celestial: atmosphere.SCENE_CELESTIAL[file],
    };

    const surface = atmosphere.resolveHeroSurface(fakeAtm, 'dark');
    const lightSurface = atmosphere.resolveHeroSurface(fakeAtm, 'light');
    assert.match(
      lightSurface.lightTopColor || '',
      /^#[0-9a-fA-F]{6}$/,
      `${file} 必须返回合法的浅色顶行色 lightTopColor，实际=${lightSurface.lightTopColor}`
    );
    if (!isNight) {
      assert.ok(
        surface.veilB >= 0.63 && surface.veilB <= 1.0,
        `${file} veilB=${surface.veilB} 越界`
      );
    }
    const lum = themeState.relativeLuminance(surface.darkTopColor);
    assert.ok(
      lum < 0.32,
      `${file} darkTopColor=${surface.darkTopColor} 亮度 ${lum.toFixed(4)} >= 0.32`
    );
  }

  const sunnyAtm = atmosphere.resolveAtmosphere(0, true, 5, 0);
  const sunnyDarkSurf = atmosphere.resolveHeroSurface(sunnyAtm, 'dark');
  const sunnyLightSurf = atmosphere.resolveHeroSurface(sunnyAtm, 'light');

  const s1 = themeState.resolveTopBarContract({
    tab: 'home',
    scrolled: false,
    atm: sunnyAtm,
    surface: sunnyLightSurf,
    resolvedTheme: 'light',
  });
  assert.equal(s1.topColor, sunnyLightSurf.lightTopColor);
  assert.equal(s1.statusBarLightContent, false);

  // night-01 / night-03 浅色与深色首页未滚动均精确对齐下移滤波后的真实顶行色（杜绝 #182b45 水平色差断层）
  const night01Atm = atmosphere.resolveAtmosphere(0, false, 4, 0);
  const night01LightSurf = atmosphere.resolveHeroSurface(night01Atm, 'light');
  const night01DarkSurf = atmosphere.resolveHeroSurface(night01Atm, 'dark');
  const n01LightTop = themeState.resolveTopBarContract({
    tab: 'home',
    scrolled: false,
    atm: night01Atm,
    surface: night01LightSurf,
    resolvedTheme: 'light',
  });
  const n01DarkTop = themeState.resolveTopBarContract({
    tab: 'home',
    scrolled: false,
    atm: night01Atm,
    surface: night01DarkSurf,
    resolvedTheme: 'dark',
  });
  assert.notEqual(n01LightTop.topColor.toLowerCase(), '#182b45', 'night-01 浅色顶色严禁再落旧 #182b45 造成色差断层');
  assert.equal(n01LightTop.topColor.toUpperCase(), '#283466');
  assert.equal(n01DarkTop.topColor.toUpperCase(), '#283466');
  assert.equal(n01LightTop.statusBarLightContent, true);

  const night03Atm = atmosphere.resolveAtmosphere(0, false, 4, 2);
  const night03LightSurf = atmosphere.resolveHeroSurface(night03Atm, 'light');
  const n03LightTop = themeState.resolveTopBarContract({
    tab: 'home',
    scrolled: false,
    atm: night03Atm,
    surface: night03LightSurf,
    resolvedTheme: 'light',
  });
  assert.notEqual(n03LightTop.topColor.toLowerCase(), '#182b45', 'night-03 浅色顶色严禁再落旧 #182b45');
  assert.equal(n03LightTop.topColor.toUpperCase(), '#143360');

  const nightRain01Atm = atmosphere.resolveAtmosphere(61, false, 8, 0);
  const nightRain01Surf = atmosphere.resolveHeroSurface(nightRain01Atm, 'light');
  assert.equal(nightRain01Surf.lightTopColor.toUpperCase(), '#1C2345');

  const s2 = themeState.resolveTopBarContract({
    tab: 'home',
    scrolled: false,
    atm: sunnyAtm,
    surface: sunnyDarkSurf,
    resolvedTheme: 'dark',
  });
  assert.equal(s2.topColor, '#2A302D');
  assert.equal(s2.statusBarLightContent, true);

  const s3 = themeState.resolveTopBarContract({
    tab: 'home',
    scrolled: true,
    atm: sunnyAtm,
    surface: sunnyLightSurf,
    resolvedTheme: 'light',
  });
  assert.equal(s3.topColor, '#F5F2EB');
  assert.equal(s3.statusBarLightContent, false);

  const s4 = themeState.resolveTopBarContract({
    tab: 'home',
    scrolled: true,
    atm: sunnyAtm,
    surface: sunnyDarkSurf,
    resolvedTheme: 'dark',
  });
  assert.equal(s4.topColor, '#0E1419');
  assert.equal(s4.statusBarLightContent, true);

  const s5 = themeState.resolveTopBarContract({
    tab: 'calendar',
    scrolled: false,
    atm: sunnyAtm,
    surface: sunnyLightSurf,
    resolvedTheme: 'light',
  });
  assert.equal(s5.topColor, '#F5F2EB');
  assert.equal(s5.statusBarLightContent, false);

  const s6 = themeState.resolveTopBarContract({
    tab: 'day40',
    scrolled: false,
    atm: sunnyAtm,
    surface: sunnyDarkSurf,
    resolvedTheme: 'dark',
  });
  assert.equal(s6.topColor, '#0E1419');
  assert.equal(s6.statusBarLightContent, true);
});

test('T5: themeMode 老用户迁移与状态机纯函数契约', () => {
  assert.ok(themeState, 'src/utils/themeState.ts 必须存在');
  assert.equal(themeState.normalizeThemeMode(undefined), 'system');
  assert.equal(themeState.normalizeThemeMode(null), 'system');
  assert.equal(themeState.normalizeThemeMode('xuanzhi'), 'system');
  assert.equal(themeState.normalizeThemeMode('bogus'), 'system');
  assert.equal(themeState.normalizeThemeMode('light'), 'light');
  assert.equal(themeState.normalizeThemeMode('dark'), 'dark');
  assert.equal(themeState.normalizeThemeMode('system'), 'system');

  const migrated = themeState.migrateSettingsThemeMode({ theme: 'xuanzhi' });
  assert.equal(migrated.themeMode, 'system');
  assert.equal(migrated.theme, 'xuanzhi');

  assert.equal(themeState.resolveEffectiveTheme('system', 'dark'), 'dark');
  assert.equal(themeState.resolveEffectiveTheme('system', 'light'), 'light');
  assert.equal(themeState.resolveEffectiveTheme('light', 'dark'), 'light');
  assert.equal(themeState.resolveEffectiveTheme('dark', 'light'), 'dark');

  assert.equal(themeState.resolveDataTheme('dark'), 'xuanmi');
  assert.equal(themeState.resolveDataTheme('light'), 'xuanzhi');
});

test('T6: 全仓静态卫生与 CSP 及 SW 预缓存门禁', () => {
  const UNMOUNTED_LEGACY = new Set([
    'AnimatedNumber.tsx',
    'CityManagerModal.tsx',
    'MultiSourceView.tsx',
  ]);
  const compFiles = collectFilesRecursive(path.join(ROOT, 'src', 'components'), '.tsx');
  const activeCompFiles = compFiles.filter((f) => !UNMOUNTED_LEGACY.has(path.basename(f)));
  assert.ok(activeCompFiles.length >= 35, `在用挂载组件数应 >= 35，实际=${activeCompFiles.length}`);

  const bgWhiteHits = [];
  for (const file of activeCompFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const lines = content.split('\n');
    lines.forEach((line, idx) => {
      if (/\bbg-white(?:\/\d+)?\b/.test(line)) {
        bgWhiteHits.push(`${path.relative(ROOT, file)}:${idx + 1}`);
      }
    });
  }
  assert.equal(
    bgWhiteHits.length,
    0,
    `在用组件存在 ${bgWhiteHits.length} 处裸 bg-white: ${bgWhiteHits.slice(0, 8).join(', ')}`
  );

  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const inlineScripts = [...indexHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].filter(
    (m) => m[1].trim().length > 0
  );
  assert.equal(inlineScripts.length, 0, 'index.html 严禁内联 script 以符合 Nginx CSP script-src self');
  assert.match(
    indexHtml,
    /<script\s+src="\.\/theme-init\.js"\s*><\/script>/i,
    'index.html 必须包含同步外链 <script src="./theme-init.js"></script>'
  );
  assert.match(
    indexHtml,
    /<meta\s+name="color-scheme"\s+content="light dark"/i,
    'index.html 必须声明 color-scheme light dark'
  );
  const themeColorMetas = indexHtml.match(/<meta\s+[^>]*name="theme-color"[^>]*>/gi) || [];
  assert.equal(
    themeColorMetas.length,
    1,
    `index.html 必须只保留唯一 1 个 meta[name="theme-color"] 标签防 iOS WebKit 状态栏刷新失灵，实际=${themeColorMetas.length}`
  );
  assert.match(
    indexHtml,
    /<meta\s+name="apple-mobile-web-app-status-bar-style"\s+content="default"\s*\/>/i,
    'index.html 必须保留 apple-mobile-web-app-status-bar-style="default"'
  );
  assert.equal(
    fs.existsSync(path.join(ROOT, 'public', 'theme-init.js')),
    true,
    'public/theme-init.js 必须存在'
  );

  const swJs = fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');
  assert.ok(swJs.includes("'./theme-init.js'"), 'public/sw.js PRECACHE_URLS 必须包含 ./theme-init.js');

  const themeCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'theme.css'), 'utf8');
  assert.ok(themeCss.includes('@custom-variant dark'), 'theme.css 必须声明 @custom-variant dark');
  assert.ok(themeCss.includes('[data-theme="xuanmi"]'), 'theme.css 必须定义 [data-theme="xuanmi"]');
  assert.ok(themeCss.includes('--bg-canvas: #0e1419'), 'theme.css 必须包含玄砚画布令牌');
  assert.match(
    themeCss,
    /html\[data-theme="xuanmi"\]\s+dialog\.wg-dialog::backdrop\s*\{[^}]*rgba\(\s*4\s*,\s*7\s*,\s*10\s*,\s*0\.62\s*\)/,
    'theme.css 必须显式声明 html[data-theme="xuanmi"] dialog.wg-dialog::backdrop 字面量背景'
  );
});
