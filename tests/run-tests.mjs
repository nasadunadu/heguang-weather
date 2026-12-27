#!/usr/bin/env node
/**
 * 和光天气 · 零新增依赖离线单测启动器
 * 1. 用仓库已安装的 tsc 将核心 TypeScript 服务编译到系统临时目录（不污染工作区）
 * 2. 为 Node ESM 补齐相对导入 .js 后缀，并将浏览器专属 import.meta.env 置为空对象
 * 3. 调用 Node 原生 node:test 运行 tests/*.test.mjs，结束后彻底清理临时目录
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TSC_BIN = path.join(ROOT, 'node_modules', 'typescript', 'lib', 'tsc.js');
const TS_ENTRIES = [
  'src/constants/weather.ts',
  'src/constants/atmosphere.ts',
  'src/services/weatherEvents.ts',
  'src/services/fusionEngine.ts',
  'src/services/weatherApi.ts',
  'src/services/calendarEngine.ts',
  'src/services/qweatherApi.ts',
  'src/utils/cityDrawerTemp.ts',
  'src/utils/day40AnchorLayout.ts',
  'src/utils/day40ChartSafety.ts',
  'src/utils/presentationLogic.ts',
  'src/utils/refreshPolicy.ts',
  'src/utils/themeState.ts',
  'src/data/solarTermsCatalog.ts',
  'src/types/lunar-javascript.d.ts',
  'src/vite-env.d.ts',
];
const TEST_FILES = [
  'tests/weather-rain.test.mjs',
  'tests/server-proxy.test.mjs',
  'tests/calendar-solar-terms.test.mjs',
  'tests/runtime-rigor-fixes.test.mjs',
  'tests/display-logic-contracts.test.mjs',
  'tests/dark-mode-contracts.test.mjs',
  'tests/refresh-cadence.test.mjs',
  'tests/blank-screen-resilience.test.mjs',
  'tests/day40-today-anchor.test.mjs',
];

if (!fs.existsSync(TSC_BIN)) {
  console.error('[test] TypeScript is not installed. Run `npm ci` first.');
  process.exit(1);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'heguang-weather-tests-'));

function cleanup() {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup failures
  }
}

try {
  const compile = spawnSync(
    process.execPath,
    [
      TSC_BIN,
      '--outDir', tmpDir,
      '--rootDir', path.join(ROOT, 'src'),
      '--module', 'ESNext',
      '--moduleResolution', 'bundler',
      '--target', 'ES2022',
      '--lib', 'ES2022,DOM,DOM.Iterable',
      '--skipLibCheck',
      '--isolatedModules',
      '--moduleDetection', 'force',
      '--useDefineForClassFields', 'true',
      ...TS_ENTRIES.filter((rel) => fs.existsSync(path.join(ROOT, rel))).map((rel) => path.join(ROOT, rel)),
    ],
    { cwd: ROOT, encoding: 'utf8' }
  );
  if (compile.status !== 0) {
    process.stderr.write(compile.stdout || '');
    process.stderr.write(compile.stderr || '');
    throw new Error(`TypeScript test build failed (exit ${compile.status ?? 1})`);
  }

  fs.writeFileSync(path.join(tmpDir, 'package.json'), '{"type":"module"}\n');
  try {
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(tmpDir, 'node_modules'), 'dir');
  } catch {
    // If symlink is unavailable, tests that only use bundled deps still work via fallback below.
  }

  const rewriteRelativeSpecifier = (source) => {
    const withMetaEnv = source.replace(/import\.meta\.env/g, '({})');
    return withMetaEnv
      .replace(/(from\s*['"])(\.\.?\/[^'"]+)(['"])/g, (match, prefix, spec, quote) => {
        if (path.extname(spec)) return match;
        return `${prefix}${spec}.js${quote}`;
      })
      .replace(/(import\s*['"])(\.\.?\/[^'"]+)(['"])/g, (match, prefix, spec, quote) => {
        if (path.extname(spec)) return match;
        return `${prefix}${spec}.js${quote}`;
      });
  };

  const walkJs = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walkJs(full);
      else if (entry.isFile() && entry.name.endsWith('.js')) {
        const original = fs.readFileSync(full, 'utf8');
        const rewritten = rewriteRelativeSpecifier(original);
        if (rewritten !== original) fs.writeFileSync(full, rewritten, 'utf8');
      }
    }
  };
  walkJs(tmpDir);

  const run = spawnSync(process.execPath, ['--test', ...TEST_FILES], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      HEGUANG_TEST_DIST: tmpDir,
      NODE_NO_WARNINGS: '1',
    },
  });
  cleanup();
  process.exit(run.status ?? 1);
} catch (err) {
  cleanup();
  console.error(`[test] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
