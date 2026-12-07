import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function readBuildVersionMeta() {
  const root = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
    version?: string;
  };
  const version = String(pkg.version || '0.0.0').trim();
  const swText = fs.readFileSync(path.join(root, 'public', 'sw.js'), 'utf8');
  const swCache = swText.match(/const\s+CACHE_NAME\s*=\s*'([^']+)'/)?.[1] || 'hgtc-shell-v0';
  // 结合源码与资源指纹生成确定性构建标识，保证每次发版必变且同一次构建内 JS 与 version.json 100% 一致
  const stamp = process.env.VITE_BUILD_STAMP || String(Date.now());
  const shortHash = createHash('sha256')
    .update(`${version}|${swCache}|${stamp}`)
    .digest('hex')
    .slice(0, 8);
  const buildId = `${version}-${swCache}-${shortHash}`;
  return { version, swCache, buildId };
}

const buildMeta = readBuildVersionMeta();

function emitVersionManifestPlugin(): Plugin {
  return {
    name: 'heguang-emit-version-manifest',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify(buildMeta, null, 2)}\n`,
      });
    },
  };
}

export default defineConfig({
  base: './',
  define: {
    __APP_BUILD_ID__: JSON.stringify(buildMeta.buildId),
  },
  plugins: [react(), tailwindcss(), emitVersionManifestPlugin()],
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom'],
          'vendor-motion': ['motion'],
          'vendor-icons': ['lucide-react'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
  },
});
