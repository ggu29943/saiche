import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120000,
  retries: 0,
  // SwiftShader 渲染占满 CPU，并行会互相拖慢导致超时。
  workers: 1,
  use: { baseURL: 'http://localhost:4173', viewport: { width: 1280, height: 720 } },
  webServer: { command: 'npm run build && npm run preview', port: 4173, timeout: 180000, reuseExistingServer: true },
  projects: [
    { name: 'desktop', testMatch: '**/{boot,viewer,drive,menu,loadtime,smoke,screenshots,ghosts,online,endless,endlessScenery}.spec.ts', use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } } },
    { name: 'mobile', testMatch: '**/{boot,smoke,touch,update,screenshots,ghosts}.spec.ts', use: { ...devices['Pixel 7 landscape'], launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } } },
    { name: 'ipad', testMatch: '**/{touch,smoke}.spec.ts', use: {
      browserName: 'chromium', viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      userAgent: devices['iPad Pro 11 landscape'].userAgent,
      launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
    } },
  ],
});
