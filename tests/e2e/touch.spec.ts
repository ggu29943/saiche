import { expect, test, type Locator, type Page } from '@playwright/test';

const defaultControls = {
  throttle: [700, 178, 100, 166],
  brake: [596, 248, 84, 96],
  handbrake: [604, 200, 82, 40],
  steer: [40, 282, 202, 46],
  pause: [369.5, 8, 38, 34],
  camera: [412.5, 8, 38, 34],
  reset: [455.5, 8, 38, 34],
} as const;

const control = (layer: Locator, id: keyof typeof defaultControls) => layer.locator(`[data-control="${id}"]`);
const box = (element: Locator) => element.evaluate((el: HTMLElement) => ({
  left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight,
}));

async function expectDefaults(layer: Locator) {
  for (const id of Object.keys(defaultControls) as (keyof typeof defaultControls)[]) {
    const element = control(layer, id);
    await expect(element).toBeVisible();
    const { left, top, width, height } = await box(element);
    const actual = [left, top, width, height];
    defaultControls[id].forEach((expected, i) => expect(Math.abs(actual[i] - expected), `${id} ${['left', 'top', 'width', 'height'][i]}`)
      .toBeLessThanOrEqual(1));
  }
}

async function waitForScreen(page: Page, id: string) {
  await page.waitForFunction(id => window.__apex?.state().screen === id, id, { polling: 50 });
}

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
  expect(landscape).toEqual({ width: 863, height: 360 });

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
  const overlay = page.locator('.touch-overlay');
  await expectDefaults(overlay);
  const steer = control(overlay, 'steer');
  const bar = await box(steer);
  const touch = { pointerId: 20, pointerType: 'touch', clientY: bar.top + bar.height / 2 };
  const centre = bar.left + bar.width / 2;
  await steer.dispatchEvent('pointerdown', { ...touch, clientX: centre });
  await steer.dispatchEvent('pointermove', { ...touch, clientX: centre + 86 });
  await expect(steer).toHaveAttribute('data-steer', '-1.00');
  await steer.dispatchEvent('pointermove', { ...touch, clientX: centre - 43 });
  await expect(steer).toHaveAttribute('data-steer', '0.50');
  await steer.dispatchEvent('pointerup', touch);
  await expect(steer).toHaveAttribute('data-steer', '0.00');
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

test('edits and persists the touch layout, mirrors and resets it, and switches steering modes', async ({ page }) => {
  const overlay = page.locator('.touch-overlay');
  const editor = page.getByRole('dialog', { name: '触屏布局' });
  const startRace = async () => {
    await waitForScreen(page, 'title');
    await page.evaluate(async () => {
      await window.__apex.startRace('valley', 'hatch');
      window.__apex.skipCountdown();
    });
    await waitForScreen(page, 'racing');
    await expect(page.locator('#game canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  };
  const openEditor = async () => {
    await page.getByRole('button', { name: '暂停', exact: true }).tap();
    await waitForScreen(page, 'paused');
    await page.getByRole('button', { name: '设置', exact: true }).tap();
    await waitForScreen(page, 'settings');
    await page.getByRole('button', { name: '编辑布局', exact: true }).tap();
    await expect(editor).toBeVisible();
  };

  await page.goto('/?q=low');
  await startRace();
  await openEditor();
  await expectDefaults(editor);
  const throttle = control(editor, 'throttle');
  const original = await box(throttle);
  const x = original.left + original.width / 2, y = original.top + original.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 100, y - 50);
  await expect(editor.locator('.touch-editor-ghost')).toBeVisible();
  await page.mouse.up();
  await expect(editor.locator('.touch-editor-ghost')).toBeHidden();
  const moved = await box(throttle);
  expect(moved).toEqual({ left: 600, top: 120, width: 100, height: 166 });
  expect([moved.left % 24, moved.top % 24]).toEqual([0, 0]);
  await editor.getByRole('button', { name: '完成 ✓', exact: true }).tap();
  await expect(editor).toBeHidden();
  await waitForScreen(page, 'settings');

  await page.reload();
  await startRace();
  expect(await box(control(overlay, 'throttle'))).toEqual(moved);
  await openEditor();

  // After this drag the handbrake covers part of the throttle. Select its exposed upper half.
  await page.mouse.click(moved.left + moved.width / 2, moved.top + moved.height / 4);
  await expect(editor.getByText('油门 · 100 %', { exact: true })).toBeVisible();
  await expect(editor.getByRole('slider', { name: '大小', exact: true })).toHaveValue('100');
  const skew = Math.tan(-10 * Math.PI / 180);
  const gripX = moved.left + moved.width + 5 + skew * (moved.height / 2 + 5);
  const gripY = moved.top + moved.height + 5;
  await page.mouse.move(gripX, gripY);
  await page.mouse.down();
  await page.mouse.move(gripX + .12 * (moved.width + skew * moved.height), gripY + .12 * moved.height);
  await page.mouse.up();
  await expect(editor.getByRole('slider', { name: '大小', exact: true })).toHaveValue('112');
  expect(await box(throttle)).toMatchObject({ width: 112, height: 186 });
  await editor.getByRole('slider', { name: '不透明度', exact: true }).fill('65');
  await expect(throttle).toHaveCSS('opacity', '0.65');

  await editor.getByRole('button', { name: '左右镜像', exact: true }).tap();
  const mirrored = await box(control(editor, 'steer'));
  expect(mirrored.left + mirrored.width / 2).toBeGreaterThan(page.viewportSize()!.width / 2);
  await editor.getByRole('button', { name: '重置默认', exact: true }).tap();
  await expectDefaults(editor);
  await expect(throttle).toHaveCSS('opacity', '1');
  const steer = control(editor, 'steer');
  await expect(steer).toHaveAttribute('data-mode', 'bar');
  const bar = await box(steer);
  await page.mouse.click(bar.left + bar.width / 2, bar.top + bar.height / 2);
  await editor.getByRole('button', { name: '左右按键', exact: true }).tap();
  await expect(steer).toHaveAttribute('data-mode', 'buttons');
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
  await waitForScreen(page, 'settings');
  await page.keyboard.press('Escape');
  await waitForScreen(page, 'paused');
  await page.getByRole('button', { name: '继续', exact: true }).tap();
  await waitForScreen(page, 'racing');
  await expectDefaults(overlay);
  const left = overlay.getByRole('button', { name: '左转', exact: true });
  const finger = { pointerId: 22, pointerType: 'touch' };
  await left.dispatchEvent('pointerdown', finger);
  await expect(control(overlay, 'steer')).toHaveAttribute('data-steer', '1.00');
  await left.dispatchEvent('pointerup', finger);
  await expect(control(overlay, 'steer')).toHaveAttribute('data-steer', '0.00');
});
