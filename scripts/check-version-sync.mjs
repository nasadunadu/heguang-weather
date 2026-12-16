#!/usr/bin/env node
/**
 * 三端版本强一致自检脚本（Web PWA + iOS Standalone + Android Capacitor）
 * 校验项：
 * 1. package.json version === android/app/build.gradle versionName
 * 2. src/services/nativeBridge.ts 默认兜底版本号 === package.json version
 * 3. CHANGELOG.md 已登记当前版本条目
 * 4. public/sw.js 存在合法 CACHE_NAME
 * 5. src/utils/iosViewport.ts APP_VERSION / SW_SHELL_CACHE 与上述一致
 * 6. deploy/download-page/version.json（OTA 清单）与 package.json / build.gradle 一致
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const errors = [];

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = String(pkg.version || '').trim();
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  errors.push(`package.json version "${version}" is not valid SemVer (X.Y.Z)`);
}

// 1. Android build.gradle
const gradlePath = path.join(ROOT, 'android', 'app', 'build.gradle');
let androidVersionName = '';
let androidVersionCode = '';
if (fs.existsSync(gradlePath)) {
  const gradle = fs.readFileSync(gradlePath, 'utf8');
  androidVersionName = gradle.match(/versionName\s+"([^"]+)"/)?.[1] || '';
  androidVersionCode = gradle.match(/versionCode\s+(\d+)/)?.[1] || '';
  if (androidVersionName !== version) {
    errors.push(
      `android/app/build.gradle versionName ("${androidVersionName}") !== package.json version ("${version}")`
    );
  }
  if (!androidVersionCode || Number(androidVersionCode) < 1) {
    errors.push('android/app/build.gradle missing valid integer versionCode');
  }
}

// 2. nativeBridge.ts fallback version
const bridgePath = path.join(ROOT, 'src', 'services', 'nativeBridge.ts');
if (fs.existsSync(bridgePath)) {
  const bridge = fs.readFileSync(bridgePath, 'utf8');
  const fallbackMatch = bridge.match(/version:\s*'(\d+\.\d+\.\d+)'/);
  if (fallbackMatch && fallbackMatch[1] !== version) {
    errors.push(
      `src/services/nativeBridge.ts fallback version ("${fallbackMatch[1]}") !== package.json version ("${version}")`
    );
  }
}

// 3. CHANGELOG.md
const changelogPath = path.join(ROOT, 'CHANGELOG.md');
if (!fs.existsSync(changelogPath)) {
  errors.push('CHANGELOG.md is missing');
} else {
  const changelog = fs.readFileSync(changelogPath, 'utf8');
  if (!changelog.includes(`## [${version}]`)) {
    errors.push(`CHANGELOG.md missing section "## [${version}]"`);
  }
}

// 4. public/sw.js
const swPath = path.join(ROOT, 'public', 'sw.js');
let swCache = '';
if (fs.existsSync(swPath)) {
  const sw = fs.readFileSync(swPath, 'utf8');
  swCache = sw.match(/const\s+CACHE_NAME\s*=\s*'([^']+)'/)?.[1] || '';
  if (!/^hgtc-shell-v\d+$/.test(swCache)) {
    errors.push(`public/sw.js CACHE_NAME ("${swCache}") is invalid`);
  }
} else {
  errors.push('public/sw.js is missing');
}

// 5. src/utils/iosViewport.ts APP_VERSION & SW_SHELL_CACHE
const iosVpPath = path.join(ROOT, 'src', 'utils', 'iosViewport.ts');
if (fs.existsSync(iosVpPath)) {
  const iosVp = fs.readFileSync(iosVpPath, 'utf8');
  const vpVer = iosVp.match(/APP_VERSION\s*=\s*'([^']+)'/)?.[1] || '';
  const vpSw = iosVp.match(/SW_SHELL_CACHE\s*=\s*'([^']+)'/)?.[1] || '';
  if (vpVer !== version) {
    errors.push(`src/utils/iosViewport.ts APP_VERSION ("${vpVer}") !== package.json version ("${version}")`);
  }
  if (swCache && vpSw !== swCache) {
    errors.push(`src/utils/iosViewport.ts SW_SHELL_CACHE ("${vpSw}") !== public/sw.js ("${swCache}")`);
  }
}

// 6. deploy/download-page/version.json (OTA manifest + static download page)
const downloadPageDir = path.join(ROOT, 'deploy', 'download-page');
const otaManifestPath = path.join(downloadPageDir, 'version.json');
let otaVersion = '';
let otaVersionCode = '';
if (!fs.existsSync(otaManifestPath)) {
  errors.push('deploy/download-page/version.json is missing');
} else {
  let ota = null;
  try {
    ota = JSON.parse(fs.readFileSync(otaManifestPath, 'utf8'));
  } catch (e) {
    errors.push(`deploy/download-page/version.json is not valid JSON (${e.message})`);
  }
  if (ota && typeof ota === 'object') {
    otaVersion = String(ota.version ?? '').trim();
    otaVersionCode = String(ota.versionCode ?? '').trim();
    if (otaVersion !== version) {
      errors.push(
        `deploy/download-page/version.json version ("${otaVersion}") !== package.json version ("${version}")`
      );
    }
    if (!androidVersionCode || otaVersionCode !== String(androidVersionCode)) {
      errors.push(
        `deploy/download-page/version.json versionCode ("${otaVersionCode}") !== android/app/build.gradle versionCode ("${androidVersionCode}")`
      );
    }
    const apkUrl = typeof ota.apkUrl === 'string' ? ota.apkUrl : '';
    if (!apkUrl.includes(`v${version}`)) {
      errors.push(
        `deploy/download-page/version.json apkUrl ("${apkUrl}") does not contain "v${version}"`
      );
    }
  } else if (ota !== null) {
    errors.push('deploy/download-page/version.json must be a JSON object');
  }
}

const downloadPageHtmlPath = path.join(downloadPageDir, 'index.html');
if (fs.existsSync(downloadPageHtmlPath)) {
  const html = fs.readFileSync(downloadPageHtmlPath, 'utf8');
  const apkRefs = [...html.matchAll(/heguang-weather-v(\d+\.\d+\.\d+)-android\.apk/g)].map((m) => m[1]);
  for (const refVersion of apkRefs) {
    if (refVersion !== version) {
      errors.push(
        `deploy/download-page/index.html static APK link version ("${refVersion}") !== package.json version ("${version}")`
      );
    }
  }
}

if (errors.length > 0) {
  console.error(`[check:version] FAILED (${errors.length} issue(s)):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const otaSummary = otaVersion
  ? `ota=v${otaVersion}(code ${otaVersionCode || 'n/a'})`
  : 'ota=n/a';

console.log(
  `[check:version] OK — version=${version} | androidCode=${androidVersionCode || 'n/a'} | sw=${swCache} | ${otaSummary}`
);
