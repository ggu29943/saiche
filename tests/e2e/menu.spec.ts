import { expect, test, type Page } from '@playwright/test';
import { passIntro } from './intro';

async function screen(page: Page, name: string) {
  await page.waitForFunction(name => window.__apex?.state().screen === name, name, { polling: 30 });
}

function browserErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
}

async function movingBackdrop(page: Page, trackId: string) {
  await page.waitForFunction(id => {
    const state = window.__apex.state();
    return state.trackId === id && state.speedKmh > 20;
  }, trackId);
  await expect(page.locator('#game canvas')).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
}

test('drives both backgrounds and saves keyboard settings across reloads', async ({ page }) => {
  const errors = browserErrors(page);

  await page.goto('/');
  await passIntro(page);
  await screen(page, 'title');
  await movingBackdrop(page, 'coast');
  await page.keyboard.press('Enter');
  await screen(page, 'mainMenu');
  await movingBackdrop(page, 'valley');
  await expect(page.getByRole('button', { name: '开始驾驶' })).toBeFocused();
  // 主菜单：开始驾驶 → 幽灵车 → 设置
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await screen(page, 'settings');

  const q = page.getByRole('group', { name: '画质' });
  await expect(q).toBeFocused();
  await page.keyboard.press('d');
  await expect(q.getByRole('button', { name: '低', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForFunction(() => window.__apex.state().quality === 'low');

  const switches = [
    ['ABS 防抱死', 'false'], ['TCS 牵引力控制', 'false'], ['ESC 车身稳定', 'false'], ['自动挡', 'false'], ['漂移辅助', 'true'],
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
  for (const name of ['总音量', '引擎', '音效', '音乐']) {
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
  await passIntro(page);
  await screen(page, 'title');
  await page.keyboard.press('Enter');
  await screen(page, 'mainMenu');
  // 主菜单：开始驾驶 → 幽灵车 → 设置
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await screen(page, 'settings');
  await expect(q.getByRole('button', { name: '低', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(camera.getByRole('button', { name: '引擎盖' })).toHaveAttribute('aria-pressed', 'true');
  for (const [name, value] of [...switches, ['幽灵车', 'false']]) {
    await expect(page.getByRole('switch', { name, exact: true })).toHaveAttribute('aria-checked', value);
  }
  for (const name of ['总音量', '引擎', '音效', '音乐']) await expect(page.getByRole('slider', { name, exact: true })).toHaveValue('79');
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

test('drives the full keyboard menu flow on coast and returns from results', async ({ page }) => {
  const errors = browserErrors(page);
  await page.goto('/');
  await passIntro(page);
  await screen(page, 'title');
  await page.keyboard.press('Enter');
  await screen(page, 'mainMenu');
  await movingBackdrop(page, 'valley');
  await expect(page.getByRole('button', { name: '开始驾驶' })).toBeFocused();
  await page.keyboard.press('Enter');
  await screen(page, 'playMode');
  await page.keyboard.press('Enter');
  await screen(page, 'carSelect');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('heading', { name: '雷隼 AWD' })).toBeVisible();
  expect(await page.evaluate(() => window.__apex.state().carId)).toBe('rally');
  await page.keyboard.press('Enter');
  await screen(page, 'trackSelect');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('heading', { name: '灯塔海岸' })).toBeVisible();
  expect(await page.evaluate(() => window.__apex.state().trackId)).toBe('coast');
  await page.keyboard.press('Enter');
  await screen(page, 'loading');
  await expect(page.getByRole('progressbar')).toBeVisible();
  await screen(page, 'countdown');
  await screen(page, 'racing');
  expect(await page.evaluate(() => window.__apex.state())).toMatchObject({ carId: 'rally', trackId: 'coast', gear: 1 });
  await page.keyboard.press('Escape');
  await screen(page, 'paused');
  await expect(page.getByRole('button', { name: '继续', exact: true })).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button', { name: '结束练习' })).toBeFocused();
  await page.keyboard.press('Enter');
  await screen(page, 'results');
  await expect(page.getByRole('heading', { name: '练习结束' })).toBeVisible();
  await expect(page.getByRole('cell', { name: '尚未完成一圈' })).toBeVisible();
  await expect(page.getByText('新纪录', { exact: true })).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await screen(page, 'mainMenu');
  // 首次回到主菜单就应该是暂存的山谷，不能继续显示刚结束的海岸练习。
  expect(await page.evaluate(() => window.__apex.state())).toMatchObject({ trackId: 'valley', lap: 0 });
  await movingBackdrop(page, 'valley');
  expect(errors).toEqual([]);
});

test('pauses on visibility loss, returns from settings, and reuses the grid for both restart actions', async ({ page }) => {
  const errors = browserErrors(page);
  await page.goto('/');
  const spawn = await page.evaluate(async () => {
    await window.__apex.startRace('valley', 'coupe');
    const { pos } = window.__apex.state();
    window.__apex.skipCountdown();
    return pos;
  });
  await screen(page, 'racing');
  const assetRequests: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.includes('/assets/')) assetRequests.push(request.url()); });
  await page.evaluate(() => window.__apex.setInputOverride({ throttle: 1, brake: 0, handbrake: 0, steer: 0 }));
  await page.waitForFunction(() => window.__apex.state().speedKmh > 15);
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__apex.state().lapInvalid);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await screen(page, 'paused');
  const paused = await page.evaluate(() => window.__apex.state());
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'visibilityState');
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await screen(page, 'settings');
  await page.keyboard.press('Escape');
  await screen(page, 'paused');
  expect(await page.evaluate(() => window.__apex.state())).toMatchObject({ pos: paused.pos, lapTimeMs: paused.lapTimeMs });
  await page.keyboard.press('p');
  await screen(page, 'racing');
  await page.waitForFunction(time => window.__apex.state().lapTimeMs > time, paused.lapTimeMs);
  await page.keyboard.press('p');
  await screen(page, 'paused');

  for (const choice of ['重新开始', '再来一次']) {
    if (choice === '再来一次') {
      await page.getByRole('button', { name: '结束练习' }).click();
      await screen(page, 'results');
    }
    await page.getByRole('button', { name: choice, exact: true }).click();
    await screen(page, 'countdown');
    const grid = await page.evaluate(() => window.__apex.state());
    expect(grid).toMatchObject({ carId: 'coupe', trackId: 'valley', gear: 1, lap: 1, lapTimeMs: 0, lapInvalid: false });
    expect(Math.hypot(...grid.pos.map((value, i) => value - spawn[i]))).toBeLessThan(.5);
    await page.evaluate(() => window.__apex.skipCountdown());
    await screen(page, 'racing');
    await page.keyboard.press('Escape');
    await screen(page, 'paused');
  }
  expect(assetRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('rebuilds the race after WebGL restoration and keeps the current session paused', async ({ page }) => {
  const errors = browserErrors(page);
  await page.addInitScript(() => {
    const Context = AudioContext;
    window.AudioContext = class extends Context {
      constructor(options?: AudioContextOptions) {
        super(options);
        const reflect = () => { document.documentElement.dataset.testAudioState = this.state; };
        reflect();
        this.addEventListener('statechange', reflect);
      }
    };
  });
  await page.goto('/?q=low');
  await passIntro(page);
  await screen(page, 'title');
  await page.keyboard.press('Enter');
  await screen(page, 'mainMenu');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-test-audio-state', 'running');
  await page.evaluate(async () => {
    await window.__apex.startRace('coast', 'rally');
    window.__apex.skipCountdown();
  });
  await screen(page, 'racing');
  const canvas = page.locator('#game canvas');
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  await page.evaluate(() => {
    window.__apex.setPaint(1);
    window.__apex.setInputOverride({ steer: 0, throttle: 1, brake: 0, handbrake: 0 });
  });
  await page.waitForFunction(() => window.__apex.state().speedKmh > 15);

  const extension = await page.evaluateHandle(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('#game canvas')!;
    const ext = canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context');
    if (!ext) throw new Error('WEBGL_lose_context is unavailable');
    canvas.addEventListener('webglcontextlost', event => {
      canvas.dataset.lossHandled = String(event.defaultPrevented);
    }, { once: true });
    ext.loseContext();
    return ext;
  });
  const restoring = page.getByText('图形已重置，正在恢复…');
  await expect(restoring).toBeVisible();
  await expect(canvas).toHaveAttribute('data-loss-handled', 'true');
  await screen(page, 'paused');
  await expect(html).toHaveAttribute('data-test-audio-state', 'suspended');
  const paused = await page.evaluate(() => window.__apex.state());
  expect(paused).toMatchObject({ trackId: 'coast', carId: 'rally', carModel: 'glb', paint: 1 });

  await extension.evaluate(ext => ext.restoreContext());
  await expect(restoring).toBeHidden({ timeout: 30000 });
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  expect(await page.evaluate(() => window.__apex.state())).toMatchObject({
    screen: 'paused', trackId: paused.trackId, carId: paused.carId, paint: paused.paint,
    pos: paused.pos, gear: paused.gear, lapTimeMs: paused.lapTimeMs, lap: paused.lap,
  });
  await expect(html).toHaveAttribute('data-test-audio-state', 'suspended');
  await page.getByRole('button', { name: '继续', exact: true }).click();
  await screen(page, 'racing');
  await expect(html).toHaveAttribute('data-test-audio-state', 'running');
  await page.waitForFunction(time => window.__apex.state().lapTimeMs > time, paused.lapTimeMs);
  expect(errors).toEqual([]);
});

test('a failed transition releases the menu queue and the next action works', async ({ page }) => {
  await page.goto('/?q=low');
  await passIntro(page);
  await screen(page, 'title');
  await page.keyboard.press('Enter');
  await screen(page, 'mainMenu');
  await page.locator('.menu-layer').evaluate(layer => {
    const getAnimations = layer.getAnimations;
    layer.getAnimations = () => {
      layer.getAnimations = getAnimations;
      throw new Error('Simulated transition failure');
    };
  });
  const failure = page.waitForEvent('console', {
    predicate: message => message.type() === 'error' && message.text().includes('Simulated transition failure'),
  });
  const settings = page.getByRole('button', { name: '设置', exact: true });
  await settings.click();
  await failure;
  await expect(settings).toBeVisible();
  await settings.click();
  await screen(page, 'settings');
  await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
});

test('car select keeps the main menu backdrop and the showroom for instant returns', async ({ page }) => {
  const errors = browserErrors(page);
  await page.goto('/?q=low');
  await passIntro(page);
  await screen(page, 'title');
  await page.keyboard.press('Enter');
  await screen(page, 'mainMenu');
  await movingBackdrop(page, 'valley');
  const backdropNow = (timeout: number) => page.waitForFunction(() => {
    const state = window.__apex.state();
    return state.trackId === 'valley' && state.speedKmh > 20;
  }, undefined, { polling: 30, timeout });
  const showroomNow = (timeout: number) => page.waitForFunction(() => window.__apex.state().carModel !== null,
    undefined, { polling: 30, timeout });

  await page.keyboard.press('Enter');
  await screen(page, 'playMode');
  await page.keyboard.press('Enter');
  await screen(page, 'carSelect');
  await showroomNow(30000);
  await page.keyboard.press('Escape');
  await screen(page, 'mainMenu');
  // Rebuilding the valley takes several seconds under SwiftShader; the parked backdrop returns at once.
  await backdropNow(1000);
  await expect(page.locator('#game canvas')).toHaveAttribute('data-ready', 'true');

  await page.keyboard.press('Enter');
  await screen(page, 'playMode');
  await page.keyboard.press('Enter');
  await screen(page, 'carSelect');
  await showroomNow(1000);
  await page.keyboard.press('Enter');
  await screen(page, 'trackSelect');
  await page.keyboard.press('Escape');
  await screen(page, 'carSelect');
  await showroomNow(1000);
  await page.keyboard.press('Escape');
  await screen(page, 'mainMenu');
  await backdropNow(1000);
  expect(errors).toEqual([]);
});

test('switching between title and main menu reuses both backdrops', async ({ page }) => {
  const errors = browserErrors(page);
  await page.goto('/?q=low');
  await passIntro(page);
  await screen(page, 'title');
  await movingBackdrop(page, 'coast');
  await page.keyboard.press('Enter');
  await screen(page, 'mainMenu');
  await movingBackdrop(page, 'valley');
  // Rebuilding a track takes seconds under SwiftShader; a parked backdrop is back within one.
  for (const [key, name, trackId] of [['Escape', 'title', 'coast'], ['Enter', 'mainMenu', 'valley'],
    ['Escape', 'title', 'coast']] as const) {
    await page.keyboard.press(key);
    await screen(page, name);
    await page.waitForFunction(id => {
      const state = window.__apex.state();
      return state.trackId === id && state.speedKmh > 20;
    }, trackId, { polling: 30, timeout: 1000 });
  }
  expect(errors).toEqual([]);
});
