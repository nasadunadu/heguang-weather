#!/usr/bin/env node
/**
 * 仓库提交前与 CI 敏感信息防泄漏自检脚本（零外部依赖）
 * - 命中规则时仅输出文件名、行号与规则名，绝不回显疑似密钥明文
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist', 'work', 'coverage']);
const IGNORED_PREFIXES = ['docs/handoff/', 'public/scenes/', 'public/data/'];
const BINARY_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.woff', '.woff2', '.ttf', '.pdf', '.zip', '.jar', '.apk', '.aab']);

const FORBIDDEN_FILE_PATTERNS = [
  /(^|\/)\.env($|\.(?!example$).*)/i,
  /\.(pem|key|p12|pfx|jks|keystore)$/i,
  /(^|\/)keystore\.properties$/i,
  /\.tsbuildinfo$/i,
];

const RULES = [
  { name: 'private-key-header', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { name: 'openai-or-api-sk-token', re: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { name: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{20,}\b/ },
  { name: 'github-pat', re: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { name: 'qweather-private-host', re: /\b[a-z0-9]{8,}\.re\.qweatherapi\.com\b/i },
  {
    name: 'populated-secret-env-assignment',
    re: /^\s*(?:AMAP_KEY|TENCENT_MAP_KEY|QWEATHER_KEY|VITE_QWEATHER_API_KEY|VITE_AMAP_WEB_KEY|HEALTH_TOKEN)\s*=\s*(?!$|["']?\s*["']?$|["']?<[^>]+>["']?$)\S+/,
  },
  { name: 'local-mac-home-path', re: /\/Users\/[A-Za-z0-9._-]+\// },
  { name: 'ssh-private-key-path', re: /~\/\.ssh\/[A-Za-z0-9._-]+/ },
  {
    name: 'hardcoded-public-ipv4',
    re: /\b(?!127\.0\.0\.1\b)(?!0\.0\.0\.0\b)(?!10\.\d+\.\d+\.\d+\b)(?!192\.168\.\d+\.\d+\b)(?!172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+\b)(?!192\.0\.2\.\d+\b)(?!198\.51\.100\.\d+\b)(?!203\.0\.113\.\d+\b)(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/,
  },
];

function collectFiles() {
  try {
    const out = execSync('git ls-files -z --cached --others --exclude-standard', {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.split('\0').filter(Boolean);
  } catch {
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        const rel = path.relative(ROOT, full).replace(/\\/g, '/');
        if (IGNORED_PREFIXES.some((p) => rel.startsWith(p))) continue;
        if (entry.isDirectory()) walk(full);
        else files.push(rel);
      }
    };
    walk(ROOT);
    return files;
  }
}

const files = collectFiles();
const findings = [];

for (const rel of files) {
  if (rel === 'scripts/check-secrets.mjs') continue;
  if (FORBIDDEN_FILE_PATTERNS.some((re) => re.test(rel))) {
    findings.push({ file: rel, line: 0, rule: 'forbidden-secret-or-build-file' });
    continue;
  }
  if (IGNORED_PREFIXES.some((p) => rel.startsWith(p))) continue;
  if (BINARY_EXTS.has(path.extname(rel).toLowerCase())) continue;

  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full) || fs.statSync(full).size > 2 * 1024 * 1024) continue;
  const content = fs.readFileSync(full, 'utf8');
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const rule of RULES) {
      if (rule.re.test(line)) {
        findings.push({ file: rel, line: i + 1, rule: rule.name });
      }
    }
  }
}

if (findings.length > 0) {
  console.error(`[check:secrets] FAILED — found ${findings.length} potential issue(s):`);
  for (const f of findings) {
    console.error(`  - ${f.file}${f.line ? `:${f.line}` : ''} [${f.rule}]`);
  }
  process.exit(1);
}

console.log(`[check:secrets] OK — scanned ${files.length} file(s), 0 secret/privacy issues found.`);
