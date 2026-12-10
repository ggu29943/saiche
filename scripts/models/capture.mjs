import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = join(root, 'docs/screenshots');
const allViews = ['front', 'head-on', 'rear', 'back', 'side', 'top'];
const { positionals: models, values } = parseArgs({ allowPositionals: true,
  options: { views: { type: 'string' }, lineup: { type: 'boolean' } } });
const stand = models.length === 1 && models[0] === 'grandstand';
const views = values.views?.split(',') ?? (stand ? ['front', 'head-on'] : values.lineup ? ['head-on','front','side'] : allViews);
if (!models.length) models.push('hatch', 'coupe', 'rally');
if ((stand ? values.lineup : models.some(id => !['hatch', 'coupe', 'rally'].includes(id))) || views.some(view => !allViews.includes(view))) {
  throw new Error('Usage: node scripts/models/capture.mjs [--lineup] [--views=' + allViews.join(',') + '] [hatch|coupe|rally ...] or grandstand');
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
  const viewport = stand ? { width: 1280, height: 600 } : { width: 1120, height: 700 };
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  let fleet;
  const rows = new Map(views.map(view => [view, []]));
  for (const id of models) {
    await page.goto(new URL('scripts/models/studio.html', url).href);
    await page.waitForFunction(() => typeof window.createStudio === 'function');
    if (values.lineup && !fleet) fleet = await page.evaluate(ids => window.measureFleet(ids), models);
    await page.evaluate(async ({ id, fleet }) => {
      window.drawModel = await window.createStudio(id,fleet);
    }, { id, fleet });
    for (const view of views) {
      await page.evaluate(view => window.drawModel(view), view);
      const canvas = page.locator('canvas');
      if (values.lineup) rows.get(view).push(await canvas.evaluate(el => el.toDataURL()));
      if (!values.lineup || view === 'side') {
        const file = (stand ? '' : 'car-') + id + '-' + view + '.png';
        await canvas.screenshot({ path: join(output, file) });
        console.log(file);
      }
    }
  }
  if (values.lineup) {
    await page.setViewportSize({ width: 1120*models.length, height: 700 });
    for (const [view, images] of rows) {
      await page.evaluate(async images => {
        const strip = document.createElement('canvas');
        strip.width = 1120*images.length; strip.height = 700;
        const ctx = strip.getContext('2d');
        await Promise.all(images.map(async (src,i) => {
          const img = new Image(); img.src = src;
          await img.decode(); ctx.drawImage(img,1120*i,0);
        }));
        document.body.replaceChildren(strip);
      }, images);
      const file = 'cars-lineup-' + view + '.png';
      await page.locator('canvas').screenshot({ path: join(output,file) });
      console.log(file);
    }
  } else if (values.views === undefined && new Set(models).size === 3) {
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
