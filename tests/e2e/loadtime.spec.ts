import { expect, test } from '@playwright/test';

test('reaches the countdown within four seconds of confirming the circuit', async ({ page }) => {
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
