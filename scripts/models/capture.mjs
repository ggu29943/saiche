import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = join(root, 'docs/screenshots');
const allViews = ['front', 'head-on', 'rear', 'back', 'side', 'top'];
const { positionals: models, values } = parseArgs({ allowPositionals: true, options: { views: { type: 'string' } } });
const views = values.views === undefined ? allViews : values.views.split(',');
if (!models.length) models.push('hatch', 'coupe', 'rally');
if (models.some(id => !['hatch', 'coupe', 'rally'].includes(id)) || views.some(view => !allViews.includes(view))) {
  throw new Error('Usage: node scripts/models/capture.mjs [--views=' + allViews.join(',') + '] [hatch|coupe|rally ...]');
}
await mkdir(output, { recursive: true });
const server = await createServer({
  root, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false },
  optimizeDeps: { entries: ['scripts/models/studio.html'] },
});
let browser;
try {
  await server.listen();
  const url = server.resolvedUrls.local[0];
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1120, height: 700 }, deviceScaleFactor: 1 });
  for (const id of models) {
    await page.goto(new URL('scripts/models/studio.html', url).href);
    await page.waitForFunction(() => typeof window.createStudio === 'function');
    await page.evaluate(async id => {
      window.drawModel = await window.createStudio(id);
    }, id);
    for (const view of views) {
      await page.evaluate(view => window.drawModel(view), view);
      const file = 'car-' + id + '-' + view + '.png';
      await page.locator('canvas').screenshot({ path: join(output, file) });
      console.log(file);
    }
  }
  if (values.views === undefined && new Set(models).size === 3) {
    await page.setViewportSize({ width: 3000, height: 500 });
    await page.goto(new URL('scripts/models/studio.html', url).href);
    await page.waitForFunction(() => typeof window.drawHeightComparison === 'function');
    await page.evaluate(() => window.drawHeightComparison());
    const file = 'cars-side-heights.png';
    await page.locator('canvas').screenshot({ path: join(output, file) });
    console.log(file);
  }
} finally {
  await browser?.close();
  await server.close();
}
