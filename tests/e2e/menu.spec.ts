import { expect, test, type Page } from '@playwright/test';

async function screen(page: Page, name: string) {
  await page.waitForFunction(name => window.__apex?.state().screen === name, name);
}

async function movingBackdrop(page: Page, trackId: string) {
  await page.waitForFunction(id => {
    const state = window.__apex.state();
    return state.trackId === id && state.speedKmh > 20;
  }, trackId);
  await expect(page.locator('#game canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
}

test('drives both backgrounds and saves keyboard settings across reloads', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });

  await page.goto('/');
  await screen(page, 'title');
  await movingBackdrop(page, 'coast');
  await page.keyboard.press('Enter');
  await screen(page, 'mainMenu');
  await movingBackdrop(page, 'valley');
  await expect(page.getByRole('button', { name: '开始驾驶' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await screen(page, 'settings');

  const q = page.getByRole('group', { name: '画质' });
  await expect(q).toBeFocused();
  await page.keyboard.press('d');
  await expect(q.getByRole('button', { name: '低', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction(() => window.__apex.state().quality === 'low');

  const switches = [
    ['ABS 防抱死', 'false'], ['TCS 牵引力控制', 'false'], ['ESC 车身稳定', 'false'], ['自动挡', 'false'],
    ['键盘', 'false'], ['手柄', 'true'], ['触屏', 'false'],
  ];
  for (const [name, value] of switches) {
    const control = page.getByRole('switch', { name, exact: true });
    await page.keyboard.press('ArrowDown');
    await expect(control).toBeFocused();
    await page.keyboard.press('Space');
    await expect(control).toHaveAttribute('aria-checked', value);
  }

  const camera = page.getByRole('group', { name: '默认视角' });
  await page.keyboard.press('ArrowDown');
  await expect(camera).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(camera.getByRole('button', { name: '引擎盖' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('switch', { name: '幽灵车' })).toHaveAttribute('aria-checked', 'false');
  for (const name of ['总音量', '引擎', '音效']) {
    const slider = page.getByRole('slider', { name, exact: true });
    await page.keyboard.press('ArrowDown');
    await expect(slider).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(slider).toHaveValue('79');
  }
  await page.keyboard.press('Escape');
  await screen(page, 'mainMenu');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await screen(page, 'help');
  await expect(page.getByRole('heading', { name: '操作说明' })).toBeVisible();
  await page.keyboard.press('Backspace');
  await screen(page, 'mainMenu');

  await page.reload();
  await screen(page, 'title');
  await page.keyboard.press('Enter');
  await screen(page, 'mainMenu');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await screen(page, 'settings');
  await expect(q.getByRole('button', { name: '低', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(camera.getByRole('button', { name: '引擎盖' })).toHaveAttribute('aria-pressed', 'true');
  for (const [name, value] of [...switches, ['幽灵车', 'false']]) {
    await expect(page.getByRole('switch', { name, exact: true })).toHaveAttribute('aria-checked', value);
  }
  for (const name of ['总音量', '引擎', '音效']) await expect(page.getByRole('slider', { name, exact: true })).toHaveValue('79');
  expect(errors).toEqual([]);
});

test('the full three-second start holds first gear and position', async ({ page }) => {
  await page.goto('/');
  const start = await page.evaluate(async () => {
    await window.__apex.startRace('valley','hatch');
    const state = window.__apex.state();
    return { state, now: performance.now() };
  });
  expect(start.state.screen).toBe('countdown');
  await screen(page,'racing');
  const finish=await page.evaluate(()=>({ state:window.__apex.state(), now:performance.now() }));
  expect(finish.now-start.now).toBeGreaterThan(2800);
  expect(finish.state.gear).toBe(1);
  expect(Math.hypot(...finish.state.pos.map((value,i)=>value-start.state.pos[i]))).toBeLessThan(.5);
});
