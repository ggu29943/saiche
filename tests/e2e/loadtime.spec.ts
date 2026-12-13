import { expect, test, type Page } from '@playwright/test';
import { passIntro } from './intro';

async function selectCircuit(page: Page) {
  await page.goto('/');
  await passIntro(page);
  await page.waitForFunction(() => window.__apex?.state().screen === 'title');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: '开始驾驶', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  // 1.3.0 起开始驾驶先弹出单人/多人，默认选中单人。
  await page.waitForFunction(() => window.__apex?.state().screen === 'playMode');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => {
    const state = window.__apex?.state();
    return state?.screen === 'carSelect' && state.carModel !== null;
  });
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: '云杉谷环线', exact: true })).toBeVisible();
  await page.locator('.menu-layer:has(.track-select)').evaluate(layer =>
    Promise.all(layer.getAnimations().map(animation => animation.finished)));
}

// 规格 10 §性能目标：有硬件显卡时 ≤ 4 s。CI 与本地测试用 SwiftShader 软件光栅化，同一份代码因机器快慢在
// 4.1–6.7 s 之间波动，所以软件渲染下只把 8 s 当作「加载时间翻倍」的回归警戒线。
const HARDWARE_LIMIT_MS = 4000;
const SOFTWARE_LIMIT_MS = 8000;

test('reaches the countdown within the load-time budget after confirming the circuit', async ({ page }) => {
  await selectCircuit(page);
  const software = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return Boolean(gl && info && /swiftshader|llvmpipe|software rasterizer/i.test(
      String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))));
  });
  const limit = software ? SOFTWARE_LIMIT_MS : HARDWARE_LIMIT_MS;

  const timing = await page.evaluate(async () => {
    const steps: { label: string; at: number }[] = [];
    const observer = new MutationObserver(() => {
      const label = document.querySelector('.load-step')?.textContent;
      if (label && steps.at(-1)?.label !== label) steps.push({ label, at: performance.now() - start });
    });
    observer.observe(document.querySelector('#ui')!, { childList: true, subtree: true });
    const start = performance.now();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const elapsed = await new Promise<number>(resolve => {
      const poll = () => {
        if (window.__apex.state().screen === 'countdown') resolve(performance.now() - start);
        else requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    });
    observer.disconnect();
    const durations = steps.map(({ label, at }, i) => [label, Math.round((steps[i + 1]?.at ?? elapsed) - at)]);
    return { elapsed, beforeLoading: Math.round(steps[0]?.at ?? elapsed), durations };
  });

  const report = `trackSelect → countdown: ${Math.round(timing.elapsed)} ms (limit ${limit} ms, ${software ? 'software' : 'hardware'} renderer) ` +
    JSON.stringify({ beforeLoading: timing.beforeLoading, stages: timing.durations });
  console.log(report);
  expect(timing.elapsed, report).toBeLessThanOrEqual(limit);
});

interface LinkCounts {
  before100: number;
  after100: number;
  reached100: boolean;
}

declare global {
  interface Window { __apexShaderLinks: LinkCounts }
}

test('does not link programs after loading reaches 100%', async ({ page }) => {
  await page.addInitScript(() => {
    const counts: LinkCounts = { before100: 0, after100: 0, reached100: false };
    window.__apexShaderLinks = counts;
    let done = false;
    const sample = () => {
      const screen = window.__apex?.state().screen;
      if (screen === 'loading' && !counts.reached100) {
        counts.reached100 = document.querySelector('.load-percent')?.textContent === '100%';
      }
      if (screen === 'countdown') {
        done = true;
        observer.disconnect();
      }
      return screen;
    };
    const observer = new MutationObserver(sample);
    observer.observe(document, { childList: true, subtree: true });
    const prototype = WebGL2RenderingContext.prototype;
    const linkProgram = prototype.linkProgram;
    prototype.linkProgram = function (this: WebGL2RenderingContext, program) {
      if (!done) {
        const screen = sample();
        if (!done && counts.reached100) counts.after100++;
        else if (screen === 'loading') counts.before100++;
      }
      return linkProgram.call(this, program);
    };
  });

  await selectCircuit(page);
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter', bubbles: true, cancelable: true,
  })));
  await page.waitForFunction(() => window.__apex.state().screen === 'countdown');
  const counts = await page.evaluate(() => window.__apexShaderLinks);
  console.log(`linkProgram: ${counts.before100} before 100%, ${counts.after100} after 100% and before countdown`);
  expect(counts.reached100).toBe(true);
  expect(counts.before100).toBeGreaterThan(0);
  expect(counts.after100).toBe(0);
});
