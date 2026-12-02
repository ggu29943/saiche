import { expect, test, type Page } from '@playwright/test';

async function fits(page: Page, selectors: string) {
  await page.locator('.menu-layer.screen-enter').evaluate(layer =>
    Promise.all(layer.getAnimations().map(animation => animation.finished.catch(() => {}))));
  const problems = await page.locator(selectors).evaluateAll(elements => {
    const boxes = elements.map(el => ({ name: el.className, rect: el.getBoundingClientRect() }));
    const problems: string[] = [];
    for (const [i, { name, rect }] of boxes.entries()) {
      if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth || rect.bottom > innerHeight ||
          rect.width === 0 || rect.height === 0) problems.push(String(name));
      for (const next of boxes.slice(i + 1)) {
        if (rect.left < next.rect.right && rect.right > next.rect.left &&
            rect.top < next.rect.bottom && rect.bottom > next.rect.top) problems.push(name + ' / ' + next.name);
      }
    }
    for (const content of document.querySelectorAll('.selection-info > .panel-content')) {
      if (content.scrollHeight > content.clientHeight + 1) problems.push('selection content is clipped');
    }
    return problems;
  });
  expect(problems).toEqual([]);
}

test('uses the landscape menus, holds the accelerator and pauses in portrait', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('apex.settings.v1', JSON.stringify({ version: 1, assists: { autoGear: false } }));
  });
  await page.goto('/?q=low');
  const landscape = page.viewportSize()!;
  expect(landscape.width).toBeGreaterThan(landscape.height);

  const start = page.getByRole('button', { name: '轻触开始' });
  await expect(start).toBeVisible();
  await fits(page, '.hero-lockup, .hero-prompt, .title-version, .title-details');
  await start.tap();

  const drive = page.getByRole('button', { name: '开始驾驶' });
  await expect(drive).toBeVisible();
  await fits(page, '.menu-brand, .menu-choices, .best-board');
  await drive.tap();

  await expect(page.getByRole('heading', { name: '雨燕 GTi' })).toBeVisible();
  const selection = '.select-steps, .selection-info, .select-footer, .select-arrow, .select-back, .select-confirm';
  await fits(page, selection);
  await page.getByRole('button', { name: '下一项' }).tap();
  await expect(page.getByRole('heading', { name: '金雕 R' })).toBeVisible();
  await fits(page, selection);
  const paint = page.getByRole('button', { name: '涂装 2', exact: true });
  await paint.tap();
  await expect(paint).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '确认 ›' }).tap();

  await expect(page.getByRole('heading', { name: '云杉谷环线' })).toBeVisible();
  await fits(page, selection);
  await page.getByRole('button', { name: '下一项' }).tap();
  await expect(page.getByRole('heading', { name: '灯塔海岸' })).toBeVisible();
  await fits(page, selection);
  await page.getByRole('button', { name: '上一项' }).tap();
  await expect(page.getByRole('heading', { name: '云杉谷环线' })).toBeVisible();
  await page.getByRole('button', { name: '确认 ›' }).tap();

  await page.waitForFunction(() => window.__apex.state().screen === 'racing', undefined, { polling: 50 });
  await expect(page.locator('#game canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  await expect(page.locator('.hud-map')).toBeHidden();
  const accelerator = page.getByRole('button', { name: '油门', exact: true });
  await expect(accelerator).toBeVisible();
  const finger = { pointerId: 21, pointerType: 'touch' };
  await accelerator.dispatchEvent('pointerdown', finger);
  await expect(accelerator).toHaveClass(/\bheld\b/);
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => window.__apex.state().speedKmh)).toBeGreaterThan(30);
  await accelerator.dispatchEvent('pointerup', finger);
  await expect(accelerator).not.toHaveClass(/\bheld\b/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('apex.settings.v1')!).assists.autoGear)).toBe(false);

  await page.setViewportSize({ width: landscape.height, height: landscape.width });
  await expect(page.getByText('请将设备横过来')).toBeVisible();
  await page.waitForFunction(() => window.__apex.state().screen === 'paused', undefined, { polling: 50 });
  const pos = await page.evaluate(() => window.__apex.state().pos);
  await page.setViewportSize(landscape);
  await expect(page.getByText('请将设备横过来')).toBeHidden();
  expect(await page.evaluate(() => window.__apex.state())).toMatchObject({ screen: 'paused', pos });
  await page.getByRole('button', { name: '继续', exact: true }).tap();
  await expect(accelerator).toBeVisible();
});
