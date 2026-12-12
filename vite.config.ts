import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Manifest } from './src/assets/manifest';

// APK 用 `vite build --mode android` 构建：不带 .map 调试映射（玩家用不到，约 1.5 MB）。网页版照常生成。
export default defineConfig(({ mode }) => ({
  base: './',
  // 规格未指定：Pages 不必靠 404 探测可选素材。仅过滤构建副本，补齐文件后下次构建自动收录。
  plugins: mode === 'android' ? [] : [{
    name: 'web-optional-assets',
    apply: 'build',
    writeBundle({ dir }) {
      if (!dir) return;
      const assets = join(dir, 'assets');
      const path = join(assets, 'manifest.json');
      if (!existsSync(path)) return;
      const manifest: Manifest = JSON.parse(readFileSync(path, 'utf8'));
      for (const env of Object.values(manifest.env ?? {})) {
        if (env?.hdri && !existsSync(join(assets, env.hdri))) delete env.hdri;
      }
      for (const [id, file] of Object.entries(manifest.scenery ?? {})) {
        if (file && !existsSync(join(assets, file))) delete manifest.scenery[id];
      }
      writeFileSync(path, JSON.stringify(manifest));
    },
  }],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, host: true },
  build: { target: 'es2022', sourcemap: mode !== 'android', chunkSizeWarningLimit: 2000 },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60000,
  },
}));
