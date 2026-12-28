import { expect, test, type Locator, type Page } from '@playwright/test';
import { passIntro } from './intro';

const defaultControls = {
  throttle: [700, 178, 100, 166],
  brake: [596, 248, 84, 96],
  handbrake: [604, 200, 82, 40],
  steer: [40, 282, 202, 46],
  pause: [369.5, 8, 38, 34],
  camera: [412.5, 8, 38, 34],
  reset: [455.5, 8, 38, 34],
} as const;
const ipadOrigins = {
  throttle: [1017, 638], brake: [913, 708], handbrake: [921, 660], steer: [40, 742],
  pause: [528, 8], camera: [571, 8], reset: [614, 8],
} as const;
const ids = Object.keys(defaultControls) as (keyof typeof defaultControls)[];
const toolIds = ['pause', 'camera', 'reset'] as const;
const hudClasses = ['.hud-lap', '.hud-instruments'];

const control = (layer: Locator, id: keyof typeof defaultControls) => layer.locator(`[data-control="${id}"]`);
const box = (element: Locator) => element.evaluate((el: HTMLElement) => ({
  left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight,
}));

async function expectDefaults(layer: Locator, ipad: boolean) {
  for (const id of ids) {
    const element = control(layer, id);
    await expect(element).toBeVisible();
    const { left, top, width, height } = await box(element);
    const actual = [left, top, width, height];
    const expected = ipad ? [...ipadOrigins[id], ...defaultControls[id].slice(2)] : defaultControls[id];
    expected.forEach((value, i) => expect(Math.abs(actual[i] - value), `${id} ${['left', 'top', 'width', 'height'][i]}`)
      .toBeLessThanOrEqual(1));
  }
}

async function expectNoOverlap(layer: Locator, hud: Locator) {
  const names = [...ids, ...hudClasses];
  const boxes = await Promise.all([...ids.map(id => control(layer, id)), ...hudClasses.map(name => hud.locator(name))].map(box));
  for (const [index, a] of boxes.entries()) {
    for (const [other, b] of boxes.entries()) {
      if (other <= index) continue;
      const hit = a.left < b.left + b.width && a.left + a.width > b.left && a.top < b.top + b.height && a.top + a.height > b.top;
      expect(hit, `${names[index]} overlaps ${names[other]}`).toBe(false);
    }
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

test('claims touchstart on both pedals and the uncovered track during driving', async ({ page }) => {
  await page.goto('/?view=drive&track=coast&car=coupe&q=low');
  await expect(page.locator('#game canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  const events = await page.evaluateHandle(() => {
    const touches: [string, boolean][] = [];
    window.addEventListener('touchstart', event => {
      const target = event.target as HTMLElement;
      touches.push([target.closest<HTMLElement>('[data-control]')?.dataset.control ?? target.tagName,
        event.defaultPrevented]);
    }, { passive: true });
    return touches;
  });
  const overlay = page.locator('.touch-overlay');
  for (const id of ['throttle', 'brake'] as const) {
    const pedal = control(overlay, id);
    await pedal.tap();
    await expect(pedal).not.toHaveClass(/\bheld\b/);
  }
  const { width, height } = page.viewportSize()!;
  await page.touchscreen.tap(width / 2, height / 2);
  expect(await events.jsonValue()).toEqual([['throttle', true], ['brake', true], ['CANVAS', true]]);
});

test('hides the keyboard selection highlight after touch taps and restores it for keys', async ({ page }) => {
  await page.goto('/?q=low');
  await passIntro(page);
  await page.getByRole('button', { name: '轻触开始' }).tap();
  const settings = page.getByRole('button', { name: /设置/ });
  await settings.tap();
  await expect(page.locator('.settings-panel')).toBeVisible();
  await page.locator('.dialog-back').first().tap();
  await expect(settings).toHaveClass(/is-focused/);
  // 触屏点过「设置」再返回：按钮不保持高亮。
  expect(await settings.evaluate(el => getComputedStyle(el).backgroundImage)).toBe('none');
  await page.keyboard.press('ArrowUp');
  const ghosts = page.getByRole('button', { name: /幽灵车/ });
  await expect(ghosts).toBeFocused();
  expect(await ghosts.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('gradient');
});

test('android back gesture and sticky hover do not bring the highlight back after touch', async ({ page }) => {
  await page.goto('/?q=low');
  await passIntro(page);
  await page.getByRole('button', { name: '轻触开始' }).tap();
  const settings = page.getByRole('button', { name: /设置/ });
  await settings.tap();
  await expect(page.locator('.settings-panel')).toBeVisible();
  // APK 的返回键/返回手势在 native.ts 里转成程序派发的 Esc：不算换成了键盘。
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })));
  await expect(settings).toHaveClass(/is-focused/);
  await expect(page.locator('#ui')).toHaveAttribute('data-nav', 'touch');
  expect(await settings.evaluate(el => getComputedStyle(el).backgroundImage)).toBe('none');
  // 点过的按钮在手机上会一直处于 :hover，触屏时不画悬停边框。
  await page.getByRole('button', { name: '开始驾驶' }).tap();
  const multi = page.getByRole('button', { name: /^多人/ });
  await multi.hover();
  expect(await multi.evaluate(el => getComputedStyle(el).borderTopColor)).not.toBe('rgb(255, 77, 46)');
});

test('releases a held pedal when the last finger lifts but the pointerup was lost', async ({ page }) => {
  await page.goto('/?view=drive&track=coast&car=coupe&q=low');
  await expect(page.locator('#game canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  const overlay = page.locator('.touch-overlay');
  const throttle = control(overlay, 'throttle');
  const brake = control(overlay, 'brake');
  const finger = { pointerId: 31, pointerType: 'touch' };
  await throttle.dispatchEvent('pointerdown', finger);
  await brake.dispatchEvent('pointerdown', { pointerId: 32, pointerType: 'touch' });
  await expect(throttle).toHaveClass(/\bheld\b/);
  // 另一根手指还在屏幕上：不松开。
  await page.evaluate(() => {
    const t = new Touch({ identifier: 1, target: document.body, clientX: 10, clientY: 10 });
    window.dispatchEvent(new TouchEvent('touchend', { touches: [t], changedTouches: [] }));
  });
  await expect(throttle).toHaveClass(/\bheld\b/);
  // 模拟 iPad Safari 漏发 pointerup：只收到最后一根手指离开的 touchend。
  await page.evaluate(() => window.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [] })));
  await expect(throttle).not.toHaveClass(/\bheld\b/);
  await expect(brake).not.toHaveClass(/\bheld\b/);
  await throttle.dispatchEvent('pointerdown', { pointerId: 33, pointerType: 'touch' });
  await expect(throttle).toHaveClass(/\bheld\b/);
});

test('uses the landscape menus, holds the accelerator and pauses in portrait', async ({ page }, info) => {
  const ipad = info.project.name === 'ipad';
  await page.addInitScript(() => {
    localStorage.setItem('apex.settings.v1', JSON.stringify({ version: 1, assists: { autoGear: false } }));
    localStorage.setItem('apex.touchLayout.v1', JSON.stringify({ version: 1, steerMode: 'bar' }));
  });
  await page.goto('/?q=low');
  await passIntro(page);
  const landscape = page.viewportSize()!;
  expect(landscape).toEqual(ipad ? { width: 1180, height: 820 } : { width: 863, height: 360 });

  const start = page.getByRole('button', { name: '轻触开始' });
  await expect(start).toBeVisible();
  await fits(page, '.hero-lockup, .hero-prompt, .title-version, .title-details');
  await start.tap();

  const drive = page.getByRole('button', { name: '开始驾驶' });
  await expect(drive).toBeVisible();
  await fits(page, '.menu-brand, .menu-choices, .best-board');
  if (ipad) {
    const brand = await page.locator('.menu-brand').boundingBox();
    const account = await page.locator('.account-chip').boundingBox();
    expect(brand!.y).toBeCloseTo(26, 0);
    expect(account!.y).toBeCloseTo(brand!.y, 0);
    expect(landscape.width - account!.x - account!.width).toBeCloseTo(brand!.x, 0);
    expect(account!.height).toBeCloseTo(44, 2);
    expect(brand!.height).toBeGreaterThanOrEqual(58);
  } else {
    await expect(page.locator('.main-menu')).not.toHaveClass(/ipad-web/);
  }
  await drive.tap();
  await page.getByRole('button', { name: /^单人/ }).tap();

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
  await expectDefaults(overlay, ipad);
  await expectNoOverlap(overlay, page.locator('.menu-layer .hud'));
  const steer = control(overlay, 'steer');
  await expect(steer).toHaveAttribute('data-mode', 'bar');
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

test('drift assist reads a short handbrake tap and the gauge clears a custom steering position', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('apex.touchLayout.v1', JSON.stringify({
      version: 1, controls: { steer: { ax: 'left', ay: 'top', dx: 40, dy: 90, scale: 1, opacity: 1 } },
    }));
  });
  await page.goto('/?q=low');
  await passIntro(page);
  await page.locator('.title-start').tap();
  await waitForScreen(page, 'mainMenu');
  await page.getByRole('button', { name: /设置/ }).tap();
  await waitForScreen(page, 'settings');
  const toggle = page.getByRole('switch', { name: '漂移辅助' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.tap();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await page.locator('.settings-panel .dialog-back').tap();
  await waitForScreen(page, 'mainMenu');
  await page.evaluate(async () => {
    await window.__apex.startRace('valley', 'coupe');
    window.__apex.skipCountdown();
  });
  await waitForScreen(page, 'racing');
  const gauge = page.locator('.hud-drift');
  await expect(gauge).toBeHidden();
  await expect(gauge.locator('.drift-band')).toHaveCount(0);
  await expect(gauge.locator('.drift-arc')).toHaveCount(1);
  await expect(gauge.locator('.drift-arc')).not.toHaveAttribute('stroke-dasharray', /.+/);
  await expect(gauge.locator('.drift-arc')).toHaveAttribute('opacity', '0.82');
  await expect(gauge.locator('.drift-ticks')).toHaveAttribute('opacity', '0.8');
  const bandColors = gauge.locator('linearGradient[id^="drift-color-"] stop');
  await expect(bandColors).toHaveCount(3);
  expect(await bandColors.evaluateAll(stops => stops.map(s => s.getAttribute('stop-color'))))
    .toEqual(['var(--good)', 'var(--amber)', 'var(--bad)']);
  const needleStops = gauge.locator('linearGradient[id^="drift-needle-"] stop');
  await expect(needleStops.first()).toHaveAttribute('stop-opacity', '0');
  await expect(needleStops.last()).toHaveAttribute('stop-opacity', '0.88');
  await expect(gauge.locator('svg text')).toHaveCount(0);
  const pads = page.locator('.touch-overlay');
  const pedal = control(pads, 'throttle');
  const finger = { pointerType: 'touch', pointerId: 1 };
  await pedal.dispatchEvent('pointerdown', finger);
  await page.waitForFunction(() => window.__apex.state().speedKmh > 65, null, { polling: 25 });
  // 同一帧内完成轻点手刹。左手保持方向，右手松油后再补油。
  await pads.evaluate(layer => {
    const fire = (selector: string, type: string, pointerId: number) =>
      layer.querySelector(selector)!.dispatchEvent(new PointerEvent(type, { pointerId, pointerType: 'touch' }));
    fire('.touch-throttle', 'pointerup', 1);
    fire('.touch-steer-key.left', 'pointerdown', 2);
    fire('.touch-handbrake', 'pointerdown', 3);
    fire('.touch-handbrake', 'pointerup', 3);
  });
  // 漂移只有一小段时间，分三次往返浏览器会把起漂时的可见性和收漂后的 0° 混在一起。
  const slide = await page.waitForFunction(() => {
    const el = document.querySelector<HTMLElement>('.hud-drift.visible');
    if (!el || !el.offsetWidth || !el.offsetHeight || getComputedStyle(el).visibility !== 'visible') return;
    const degrees = el.querySelector('strong')?.textContent ?? '';
    if (Number.parseInt(degrees, 10) >= 5) {
      const marker = el.querySelector<SVGGElement>('.drift-marker');
      if (!marker || !marker.getClientRects().length || getComputedStyle(marker).visibility !== 'visible') return;
      const rotation = marker.transform.baseVal.getItem(0).angle;
      return { degrees, rotation, tail: el.querySelector('.drift-arrow')?.getAttribute('aria-label') };
    }
  }, null, { polling: 25, timeout: 5000 });
  const reading = await slide.jsonValue();
  if (!reading) throw new Error('Missing visible drift gauge');
  expect(reading).toMatchObject({ degrees: expect.stringMatching(/^[1-9]\d?°$/), tail: '车尾向右' });
  const angle = Math.min(60, parseInt(reading.degrees, 10));
  // 指针根据实际角度连续旋转，而无障碍读数保留原有整数角度。
  expect(Math.abs(reading.rotation - angle * 1.5)).toBeLessThanOrEqual(.751);
  const hiddenReading = gauge.locator('.drift-description');
  await expect(hiddenReading).toHaveCSS('clip-path', 'inset(50%)');
  await pedal.dispatchEvent('pointerdown', finger);
  const meter = await box(gauge);
  expect(meter.left + meter.width).toBeLessThan(page.viewportSize()!.width / 2);
  const obstacles = page.locator('.menu-layer .hud-lap, .menu-layer .hud-instruments, .touch-overlay .touch-control');
  const boxes = await obstacles.evaluateAll(nodes => nodes.map(node => {
    const el = node as HTMLElement;
    return { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
  }));
  expect(boxes).toHaveLength(ids.length + hudClasses.length);
  for (const other of boxes) {
    expect(meter.left + meter.width <= other.left || other.left + other.width <= meter.left ||
      meter.top + meter.height <= other.top || other.top + other.height <= meter.top).toBe(true);
  }
  await pads.locator('.touch-steer-key.left').dispatchEvent('pointerup', { ...finger, pointerId: 2 });
  await pads.locator('.touch-steer-key.right').dispatchEvent('pointerdown', { ...finger, pointerId: 4 });
  await expect(gauge).toBeHidden({ timeout: 10000 });
});

test('edits, persists and resets the touch layout and switches steering modes in settings', async ({ page }, info) => {
  const ipad = info.project.name === 'ipad';
  const overlay = page.locator('.touch-overlay');
  const raceSteer = control(overlay, 'steer');
  const touchSettings = page.getByRole('region', { name: '触屏布局', exact: true });
  const steerMode = touchSettings.getByRole('group', { name: '转向方式', exact: true });
  const buttonsMode = steerMode.getByRole('button', { name: '左右按键', exact: true });
  const barMode = steerMode.getByRole('button', { name: '拖动条', exact: true });
  const editor = page.getByRole('dialog', { name: '触屏布局' });
  const editorSteer = control(editor, 'steer');
  const properties = editor.locator('.touch-properties');
  const startRace = async () => {
    await waitForScreen(page, 'title');
    await page.evaluate(async () => {
      await window.__apex.startRace('valley', 'hatch');
      window.__apex.skipCountdown();
    });
    await waitForScreen(page, 'racing');
    await expect(page.locator('#game canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  };
  const openSettings = async () => {
    await page.getByRole('button', { name: '暂停', exact: true }).tap();
    await waitForScreen(page, 'paused');
    await page.getByRole('button', { name: '设置', exact: true }).tap();
    await waitForScreen(page, 'settings');
  };
  const openEditor = async () => {
    await touchSettings.getByRole('button', { name: '编辑布局', exact: true }).tap();
    await expect(editor).toBeVisible();
  };
  const resumeRace = async () => {
    await page.keyboard.press('Escape');
    await waitForScreen(page, 'paused');
    await page.getByRole('button', { name: '继续', exact: true }).tap();
    await waitForScreen(page, 'racing');
  };
  const expectLeftSteering = async () => {
    await expect(raceSteer).toHaveAttribute('data-mode', 'buttons');
    const left = raceSteer.getByRole('button', { name: '左转', exact: true });
    const finger = { pointerId: 22, pointerType: 'touch' };
    await left.dispatchEvent('pointerdown', finger);
    await expect(raceSteer).toHaveAttribute('data-steer', '1.00');
    await left.dispatchEvent('pointerup', finger);
    await expect(raceSteer).toHaveAttribute('data-steer', '0.00');
  };

  await page.goto('/?q=low');
  await startRace();
  await expectLeftSteering();
  const hud = page.locator('.menu-layer .hud');
  const raceHud = await Promise.all(hudClasses.map(name => box(hud.locator(name))));
  await openSettings();
  await expect(buttonsMode).toHaveAttribute('aria-pressed', 'true');
  await expect(barMode).toHaveAttribute('aria-pressed', 'false');
  await barMode.tap();
  await expect(barMode).toHaveAttribute('aria-pressed', 'true');
  await resumeRace();
  await expect(raceSteer).toHaveAttribute('data-mode', 'bar');

  await openSettings();
  await openEditor();
  await expectDefaults(editor, ipad);
  await expect(editorSteer).toHaveAttribute('data-mode', 'bar');
  const bar = await box(editorSteer);
  await page.mouse.click(bar.left + bar.width / 2, bar.top + bar.height / 2);
  await expect(editor.getByText('转向条 · 100 %', { exact: true })).toBeVisible();
  await expect(properties.getByText('转向条', { exact: true })).toBeVisible();
  await expect(properties.getByText('转向方式', { exact: true })).toHaveCount(0);
  await expect(properties.getByRole('button', { name: /拖动条|左右按键/, includeHidden: true })).toHaveCount(0);
  const placeholder = editor.locator('.touch-hud-placeholder');
  const editorHud = await Promise.all(hudClasses.map(name => box(placeholder.locator(name))));
  expect(editorHud).toEqual(raceHud);
  await expectNoOverlap(editor, placeholder);
  const throttle = control(editor, 'throttle');
  const original = await box(throttle);
  const x = original.left + original.width / 2, y = original.top + original.height / 2;
  const reset = editor.getByRole('button', { name: '重置默认', exact: true });
  const stored = () => page.evaluate(() => localStorage.getItem('apex.touchLayout.v1'));
  const before = await stored();
  expect(before).not.toBeNull();
  const brake = await box(control(editor, 'brake'));
  const speed = editorHud[1];
  for (const destination of [
    { x: brake.left + brake.width / 2, y: brake.top + brake.height / 2 },
    { x: speed.left + speed.width - 65, y: speed.top + 72 },
  ]) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(destination.x, destination.y);
    await expect(editor.getByText('位置重叠', { exact: true })).toBeVisible();
    await expect(editor.locator('.touch-editor-outline.selected')).toHaveCSS('outline-color', 'rgb(255, 176, 32)');
    await page.mouse.up();
    await expect(editor.getByText('位置重叠', { exact: true })).toBeHidden();
    expect(await box(throttle)).toEqual(original);
    expect(await stored()).toBe(before);
  }
  const scale = editor.getByRole('slider', { name: '大小', exact: true });
  await scale.fill('150');
  await expect(scale).toHaveValue('100');
  expect(await box(throttle)).toEqual(original);
  expect(await stored()).toBe(before);

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(432 + original.width / 2, 144 + original.height / 2);
  await expect(editor.locator('.touch-editor-ghost')).toBeVisible();
  await page.mouse.up();
  await expect(editor.locator('.touch-editor-ghost')).toBeHidden();
  const moved = await box(throttle);
  expect(moved).toEqual({ left: 432, top: 144, width: 100, height: 166 });
  expect([moved.left % 24, moved.top % 24]).toEqual([0, 0]);
  await editor.getByRole('button', { name: '完成 ✓', exact: true }).tap();
  await expect(editor).toBeHidden();
  await waitForScreen(page, 'settings');

  await page.reload();
  await startRace();
  await expect(raceSteer).toHaveAttribute('data-mode', 'bar');
  expect(await box(control(overlay, 'throttle'))).toEqual(moved);
  await openSettings();
  await expect(barMode).toHaveAttribute('aria-pressed', 'true');
  await openEditor();

  await page.mouse.click(moved.left + moved.width / 2, moved.top + moved.height / 2);
  await expect(editor.getByText('油门 · 100 %', { exact: true })).toBeVisible();
  await expect(scale).toHaveValue('100');
  const skew = Math.tan(-10 * Math.PI / 180);
  const gripX = moved.left + moved.width + 5 + skew * (moved.height / 2 + 5);
  const gripY = moved.top + moved.height + 5;
  await page.mouse.move(gripX, gripY);
  await page.mouse.down();
  await page.mouse.move(gripX + .12 * (moved.width + skew * moved.height), gripY + .12 * moved.height);
  await page.mouse.up();
  await expect(scale).toHaveValue('112');
  expect(await box(throttle)).toMatchObject({ width: 112, height: 186 });
  await editor.getByRole('slider', { name: '不透明度', exact: true }).fill('65');
  await expect(throttle).toHaveCSS('opacity', '0.65');

  const toolBoxes = await Promise.all(toolIds.map(id => box(control(editor, id))));
  await editor.getByRole('button', { name: '左右镜像', exact: true }).tap();
  const mirrored = await box(control(editor, 'steer'));
  expect(mirrored.left + mirrored.width / 2).toBeGreaterThan(page.viewportSize()!.width / 2);
  const mirroredTools = await Promise.all(toolIds.map(id => box(control(editor, id))));
  expect(mirroredTools).toEqual(toolBoxes);
  expect(mirroredTools.map(tool => tool.left)).toEqual(mirroredTools.map(tool => tool.left).sort((a, b) => a - b));
  await reset.tap();
  await expectDefaults(editor, ipad);
  await expect(throttle).toHaveCSS('opacity', '1');
  await expect(editorSteer).toHaveAttribute('data-mode', 'buttons');
  await page.mouse.click(bar.left + bar.width / 4, bar.top + bar.height / 2);
  await expect(editor.getByText('转向键 · 100 %', { exact: true })).toBeVisible();
  await expect(properties.getByText('转向键', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
  await waitForScreen(page, 'settings');
  await expect(buttonsMode).toHaveAttribute('aria-pressed', 'true');
  await steerMode.focus();
  await page.keyboard.press('ArrowRight');
  await expect(barMode).toHaveAttribute('aria-pressed', 'true');
  await buttonsMode.tap();
  await expect(buttonsMode).toHaveAttribute('aria-pressed', 'true');
  await resumeRace();
  await expectDefaults(overlay, ipad);
  await expectLeftSteering();
});

test('uses a compact touch HUD and resizes the lap and speed panels in the layout editor', async ({ page }) => {
  const { width } = page.viewportSize()!;
  const hud = page.locator('.menu-layer .hud');
  const editor = page.getByRole('dialog', { name: '触屏布局' });
  const placeholder = editor.locator('.touch-hud-placeholder');
  const lap = placeholder.locator('.hud-lap'), speed = placeholder.locator('.hud-instruments');
  const scale = editor.getByRole('slider', { name: '大小', exact: true });
  const opacity = editor.getByRole('slider', { name: '不透明度', exact: true });
  const storedHud = () => page.evaluate(() => JSON.parse(localStorage.getItem('apex.touchLayout.v1') ?? 'null')?.hud);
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
    await page.getByRole('region', { name: '触屏布局', exact: true }).getByRole('button', { name: '编辑布局', exact: true }).tap();
    await expect(editor).toBeVisible();
  };
  const closeEditorAndResume = async () => {
    await editor.getByRole('button', { name: '完成 ✓', exact: true }).tap();
    await waitForScreen(page, 'settings');
    await page.keyboard.press('Escape');
    await waitForScreen(page, 'paused');
    await page.getByRole('button', { name: '继续', exact: true }).tap();
    await waitForScreen(page, 'racing');
  };

  await page.goto('/?q=low');
  await startRace();
  expect(await box(hud.locator('.hud-lap'))).toEqual({ left: 24, top: 14, width: 228, height: 52 });
  expect(await box(hud.locator('.hud-instruments'))).toEqual({ left: width - 220, top: 80, width: 204, height: 40 });

  await openEditor();
  // 圈速框上半截在顶栏下面，点顶栏这一条也要能选中它。
  const lapBox = await box(lap);
  await page.mouse.click(lapBox.left + 40, lapBox.top + 12);
  await expect(editor.getByText('圈速 · 100 %', { exact: true })).toBeVisible();
  await expect(lap).toHaveClass(/\bselected\b/);
  await expect(opacity).toBeHidden();
  await expect(editor.locator('.touch-editor-grip')).toHaveCount(0);
  await scale.fill('80');
  await expect(scale).toHaveValue('80');
  expect(await box(lap)).toEqual({ left: 24, top: 14, width: 182, height: 42 });
  expect(await storedHud()).toEqual({ lap: { scale: .8, dx: 0, dy: 0 }, speed: { scale: 1, dx: 0, dy: 0 } });

  // 手刹放到速度表正下方贴边处，再放大速度表就会压到它，应当回退。
  const handbrake = control(editor, 'handbrake');
  const from = await box(handbrake);
  const target = { left: Math.ceil((width - 220 + 10) / 24) * 24, top: 120 };
  await page.mouse.move(from.left + from.width / 2, from.top + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.left + from.width / 2, target.top + from.height / 2);
  await page.mouse.up();
  expect(await box(handbrake)).toEqual({ ...target, width: 82, height: 40 });
  const speedBox = await box(speed);
  await page.mouse.click(speedBox.left + 20, speedBox.top + 20);
  await expect(editor.getByText('速度表 · 100 %', { exact: true })).toBeVisible();
  await scale.fill('130');
  await expect(scale).toHaveValue('100');
  expect(await box(speed)).toEqual(speedBox);
  expect(await storedHud()).toEqual({ lap: { scale: .8, dx: 0, dy: 0 }, speed: { scale: 1, dx: 0, dy: 0 } });
  await scale.fill('90');
  await expect(scale).toHaveValue('90');
  const smaller = await box(speed);
  expect(smaller.width).toBeCloseTo(183.6, -0.5);
  expect(smaller.left + smaller.width).toBeCloseTo(width - 16, -0.5);
  expect(await storedHud()).toEqual({ lap: { scale: .8, dx: 0, dy: 0 }, speed: { scale: .9, dx: 0, dy: 0 } });

  // 1.2.0：圈速框可以拖动。往下拖约 100 px，松手吸附网格（顶边 14 + 96 → 120），偏移量存进布局。
  const dragLap = async (dx: number, dy: number) => {
    const from = await box(lap);
    await page.mouse.move(from.left + 30, from.top + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.left + 30 + dx / 2, from.top + from.height / 2 + dy / 2);
    await page.mouse.move(from.left + 30 + dx, from.top + from.height / 2 + dy);
    await page.mouse.up();
  };
  await dragLap(0, 96);
  const movedLap = { left: 24, top: 120, width: 182, height: 42 };
  expect(await box(lap)).toEqual(movedLap);
  expect(await storedHud()).toEqual({ lap: { scale: .8, dx: 0, dy: 106 }, speed: { scale: .9, dx: 0, dy: 0 } });
  // 拖到压住左下角转向键的位置：标红并退回。
  const steer = await box(control(editor, 'steer'));
  const current = await box(lap);
  await dragLap(steer.left + steer.width / 2 - (current.left + 30), steer.top + steer.height / 2 - (current.top + current.height / 2));
  expect(await box(lap)).toEqual(movedLap);
  expect(await storedHud()).toEqual({ lap: { scale: .8, dx: 0, dy: 106 }, speed: { scale: .9, dx: 0, dy: 0 } });

  await closeEditorAndResume();
  expect(await box(hud.locator('.hud-lap'))).toEqual(movedLap);
  expect(await box(hud.locator('.hud-instruments'))).toEqual(smaller);

  await page.reload();
  await startRace();
  expect(await box(hud.locator('.hud-lap'))).toEqual(movedLap);
  expect(await box(hud.locator('.hud-instruments'))).toEqual(smaller);
  await openEditor();
  await editor.getByRole('button', { name: '重置默认', exact: true }).tap();
  expect(await box(lap)).toEqual({ left: 24, top: 14, width: 228, height: 52 });
  expect(await box(speed)).toEqual({ left: width - 220, top: 80, width: 204, height: 40 });
  expect(await storedHud()).toEqual({ lap: { scale: 1, dx: 0, dy: 0 }, speed: { scale: 1, dx: 0, dy: 0 } });
  await closeEditorAndResume();
  expect(await box(hud.locator('.hud-lap'))).toEqual({ left: 24, top: 14, width: 228, height: 52 });
});

test('keeps the intro title and prompt in the visible landscape viewport', async ({ page }) => {
  // 模拟从主屏幕横屏启动时，布局仍高 594 px，实际只能看到 402 px。
  await page.setViewportSize({ width: 874, height: 594 });
  await page.addInitScript(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 402 });
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const title = page.locator('.title-screen[data-placed] .hero-title');
  const prompt = page.locator('.intro-prompt');
  async function check(top: number, height: number) {
    await expect.poll(async () => {
      const box = await title.boundingBox();
      return box ? Math.abs(box.y + box.height / 2 - (top + height * .44)) : Infinity;
    }).toBeLessThan(1);
    const heading = (await title.boundingBox())!;
    const hint = (await prompt.boundingBox())!;
    expect(Math.abs(heading.x + heading.width / 2 - 437)).toBeLessThan(1);
    expect(hint.y).toBeGreaterThan(heading.y + heading.height);
    expect(hint.y + hint.height).toBeLessThanOrEqual(top + height);
  }
  await check(0, 402);
  // 页面布局尺寸不变，只有可视区域改变。
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, {
      height: { configurable: true, value: 350 }, offsetTop: { configurable: true, value: 12 },
    });
    viewport.dispatchEvent(new Event('resize'));
  });
  await check(12, 350);
  // 从主屏幕恢复：两个视口同时高估了可用高度，屏幕尺寸仍按竖屏报告。
  await page.evaluate(() => {
    Reflect.deleteProperty(window.visualViewport!, 'height');
    Reflect.deleteProperty(window.visualViewport!, 'offsetTop');
    Object.defineProperty(navigator, 'standalone', { value: true });
    Object.defineProperties(screen, { width: { value: 402 }, height: { value: 874 } });
    window.dispatchEvent(new Event('pageshow'));
  });
  await check(0, 402);
  await page.setViewportSize({ width: 402, height: 874 });
  await expect(page.locator('.rotate-screen')).toBeVisible();
  await page.setViewportSize({ width: 874, height: 402 });
  await expect(page.locator('.rotate-screen')).toBeHidden();
  await check(0, 402);
});

test('leaving results drops the race frame even when the menu scene is not cached', async ({ page }) => {
  await page.goto('/?q=low');
  // 直接进比赛，绕过主菜单。暂停山谷背景的下载，检查第一帧之前的状态。
  await page.evaluate(async () => {
    await window.__apex.startRace('valley', 'coupe');
    window.__apex.skipCountdown();
  });
  await waitForScreen(page, 'racing');
  await page.getByRole('button', { name: '暂停', exact: true }).tap();
  await waitForScreen(page, 'paused');
  await page.getByRole('button', { name: '结束练习' }).tap();
  await waitForScreen(page, 'results');
  const canvas = page.locator('#game canvas');
  const shell = page.locator('.menu-shell');
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  let resume!: () => void;
  const road = new Promise<void>(resolve => { resume = resolve; });
  await page.route('**/track/asphalt_albedo.jpg', async route => {
    await road;
    await route.continue();
  });
  try {
    await page.getByRole('button', { name: '返回主菜单' }).tap();
    await waitForScreen(page, 'mainMenu');
    expect(await page.evaluate(() => window.__apex.state())).toMatchObject({ lap: 0, carId: null });
    expect(await canvas.getAttribute('data-ready')).toBeNull();
    await expect(shell).toHaveCSS('background-image', /load-valley\.webp/);
  } finally {
    resume();
    await page.unrouteAll({ behavior: 'wait' });
  }
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  await expect(shell).toHaveCSS('background-image', 'none');
  expect(await page.evaluate(() => window.__apex.state())).toMatchObject({ carId: 'rally', lap: 0 });
});

test('touch menus show a preview before the first frame and keep driving while terrain downloads', async ({ page }) => {
  let allowRoad!: () => void, allowGrass!: () => void;
  const road = new Promise<void>(resolve => { allowRoad = resolve; });
  const grass = new Promise<void>(resolve => { allowGrass = resolve; });
  let grassRequested = false;
  await page.route('**/track/asphalt_albedo.jpg', async route => {
    await road;
    await route.continue();
  });
  await page.route('**/track/grass_albedo.jpg', async route => {
    grassRequested = true;
    await grass;
    await route.continue();
  });
  const shell = page.locator('.menu-shell');
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(shell).toHaveCSS('background-image', /load-coast\.webp/);
    allowRoad();
    await passIntro(page);
    for (const track of ['coast', 'valley']) {
      if (track === 'valley') await page.locator('.title-start').tap();
      await page.waitForFunction(id => {
        const state = window.__apex.state();
        return state.trackId === id && state.carModel === 'glb' && state.speedKmh > 20;
      }, track, { timeout: 30000 });
      await expect(page.locator('#game canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
      await expect(shell).toHaveCSS('background-image', 'none');
      expect(grassRequested).toBe(true);
    }
  } finally {
    allowRoad();
    allowGrass();
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test('menu music starts on reveal, keeps its place and stops before driving', async ({ page }) => {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.src.endsWith('/audio/sunset.mp3')) {
        (window as Window & { music?: HTMLMediaElement }).music = this;
      }
      return play.call(this);
    };
  });
  const music = () => page.evaluate(() => {
    const player = (window as Window & { music?: HTMLMediaElement }).music;
    return player && { paused: player.paused, time: player.currentTime, loop: player.loop };
  });
  await page.goto('/?q=low');
  const intro = page.locator('.boot-intro');
  await expect(intro).toHaveAttribute('data-state', 'ready', { timeout: 60000 });
  await page.waitForTimeout(1100);
  await page.locator('#hero-title').tap();
  await expect(intro).toHaveCount(0, { timeout: 10000 });
  await expect.poll(async () => (await music())?.time).toBeGreaterThan(0);
  const position = (await music())!.time;
  await page.locator('.title-start').tap();
  await expect(page.locator('.main-menu')).toBeVisible();
  expect(await music()).toMatchObject({ paused: false, loop: true });
  expect((await music())!.time).toBeGreaterThan(position);
  await page.getByRole('button', { name: /设置/ }).tap();
  const slider = page.locator('#volume-music');
  await slider.fill('0');
  expect((await music())!.paused).toBe(true);
  await slider.fill('50');
  await expect.poll(async () => (await music())?.paused).toBe(false);
  await page.locator('.settings-panel .dialog-back').tap();
  await page.getByRole('button', { name: /开始驾驶/ }).tap();
  await expect(page.getByRole('button', { name: /^单人/ })).toBeVisible();
  expect((await music())!.paused).toBe(true);
});
