import { expect, test, type Page } from '@playwright/test';

async function selectCircuit(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => window.__apex?.state().screen === 'title');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: '开始驾驶', exact: true })).toBeFocused();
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

test('reaches the countdown within four seconds of confirming the circuit', async ({ page }) => {
  await selectCircuit(page);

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

  const report = `trackSelect → countdown: ${Math.round(timing.elapsed)} ms ` +
    JSON.stringify({ beforeLoading: timing.beforeLoading, stages: timing.durations });
  console.log(report);
  expect(timing.elapsed, report).toBeLessThanOrEqual(4000);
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
