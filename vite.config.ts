import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

// APK 用 `vite build --mode android` 构建：不带 .map 调试映射（玩家用不到，约 1.5 MB）。网页版照常生成。
export default defineConfig(({ mode }) => ({
  base: './',
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, host: true },
  build: { target: 'es2022', sourcemap: mode !== 'android', chunkSizeWarningLimit: 2000 },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60000,
  },
}));
