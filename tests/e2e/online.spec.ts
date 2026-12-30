import { expect, test, type Browser, type Page } from '@playwright/test';
import { carContact } from '../../src/physics/carCollision';
import { passIntro } from './intro';

// 联机比赛（1.3.0）：两个页面连本地房间服务器（server/ghost-share 里 `npx wrangler dev --port 8787`）。
// 服务器没开就跳过，测试不访问线上服务。
const ONLINE = process.env.APEX_ONLINE ?? 'http://127.0.0.1:8787';
test.use({ actionTimeout: 15000 });

async function reachable() {
  try { await fetch(ONLINE + '/rooms', { method: 'GET' }); return true; } catch { return false; }
}

async function screen(page: Page, id: string, timeout = 60000) {
  await page.waitForFunction(name => window.__apex?.state().screen === name, id, { timeout, polling: 100 });
}

async function openLobby(browser: Browser, name: string, serverDelayMs = 0, init?: () => void) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  if (init) await page.addInitScript(init);
  // 测试要能替玩家发「冲线」：跑完一整圈太久，直接截下自己的连接往服务器补一条消息。
  const sockets: { send(message: string): void }[] = [];
  await page.routeWebSocket(/\/rooms\/[A-Z0-9]+\/ws/, ws => {
    const server = ws.connectToServer();
    sockets.push(server);
    // 模拟离服务器远：服务器发来的每条消息都晚到一会，中转就变慢了。
    if (serverDelayMs) server.onMessage(message => { setTimeout(() => ws.send(message), serverDelayMs); });
  });
  await page.goto('/?q=low&online=' + encodeURIComponent(ONLINE));
  await passIntro(page);
  await screen(page, 'title');
  await page.keyboard.press('Enter');
  await screen(page, 'mainMenu');
  await page.getByRole('button', { name: '开始驾驶' }).click();
  await page.getByRole('button', { name: /^多人/ }).click();
  // 第一次进多人先起名字（本地账号），之后直接进大厅。
  await screen(page, 'account');
  const input = page.getByRole('textbox', { name: '起个名字' });
  await input.fill(name);
  await input.press('Enter');
  await screen(page, 'lobby');
  return { page, context, finish: () => sockets.at(-1)!.send(JSON.stringify({ type: 'finish' })) };
}

test('two players race in one room: synced start, remote car, quit and results', async ({ browser }) => {
  test.skip(!(await reachable()), 'local room server is not running');
  test.setTimeout(300000);
  const host = await openLobby(browser, '房主');
  const guest = await openLobby(browser, '客人');
  try {
    await host.page.getByRole('button', { name: '创建房间' }).click();
    await screen(host.page, 'room');
    const heading = await host.page.getByRole('heading', { name: /^房间 / }).textContent();
    const code = heading!.replace('房间 ', '').trim();
    expect(code).toMatch(/^[2-9A-Z]{5}$/);

    await guest.page.getByRole('textbox', { name: '加入' }).fill(code);
    await guest.page.getByRole('button', { name: '加入', exact: true }).click();
    await screen(guest.page, 'room');
    await expect(host.page.getByText('客人')).toBeVisible();

    // 客人进展厅换车，选完回到房间。
    await guest.page.getByRole('button', { name: '选车' }).click();
    await screen(guest.page, 'carSelect');
    await guest.page.keyboard.press('ArrowRight');
    await guest.page.waitForTimeout(400);
    await guest.page.keyboard.press('Enter');
    await screen(guest.page, 'room');

    // 房主选 1 圈；客人准备后房主才能开始（房主本身算已准备）。
    await host.page.getByRole('button', { name: '1 圈' }).click();
    await expect(guest.page.getByRole('button', { name: '1 圈' })).toHaveAttribute('aria-pressed', 'true');
    const start = host.page.getByRole('button', { name: '开始比赛' });
    await expect(start).toBeDisabled();
    await guest.page.getByRole('button', { name: '准备', exact: true }).click();
    await expect(start).toBeEnabled();
    await start.click();

    for (const { page } of [host, guest]) await screen(page, 'loading');
    for (const { page } of [host, guest]) await screen(page, 'countdown', 120000);
    for (const { page } of [host, guest]) await screen(page, 'racing', 30000);

    const carIds = await Promise.all([host, guest].map(({ page }) => page.evaluate(() => window.__apex.state().carId)));
    expect(carIds[0]).not.toBe(carIds[1]);
    // 两边都看得到对方：名次框 x/2，对方昵称在屏幕上。
    for (const { page } of [host, guest]) await expect(page.locator('.hud-position strong')).toHaveText(/^[12]\/2$/);
    await expect(host.page.locator('.hud-tag', { hasText: '客人' })).toBeVisible({ timeout: 10000 });
    await expect(guest.page.locator('.hud-tag', { hasText: '房主' })).toBeVisible({ timeout: 10000 });
    await expect(host.page.getByText('第 1/1 圈')).toBeVisible();
    await host.page.screenshot({ path: 'test-results/online-racing.png' });
    // 本机服务器几乎没延迟，直连快不了多少：默认走中转，不切换。
    await host.page.waitForTimeout(4000);
    expect(Object.values(await host.page.evaluate(() => window.__apex.state().onlinePaths))).toEqual(['relay']);

    // 暂停不冻结：开着暂停菜单比赛照常进行。
    await guest.page.keyboard.press('Escape');
    await screen(guest.page, 'paused');
    const before = await guest.page.evaluate(() => window.__apex.state().lapTimeMs);
    await guest.page.waitForTimeout(1500);
    const held = await guest.page.evaluate(() => window.__apex.state());
    expect(held.lapTimeMs).toBeGreaterThan(before + 1000);
    // 停着暂停时车要原地不动：自动挡踩住刹车会挂倒挡往后开（1.3.0 验收时发现）。
    expect(held.gear).not.toBe(-1);
    expect(Math.abs(held.speedKmh)).toBeLessThan(1);
    await guest.page.screenshot({ path: 'test-results/online-paused.png' });
    await expect(guest.page.getByText('比赛仍在进行，只有房主能暂停')).toBeVisible();
    await guest.page.keyboard.press('ArrowDown');
    await expect(guest.page.getByRole('button', { name: '退出比赛' })).toBeFocused();
    await guest.page.keyboard.press('ArrowUp');
    await expect(guest.page.getByRole('button', { name: '返回比赛' })).toBeFocused();
    await guest.page.keyboard.press('Enter');
    await screen(guest.page, 'racing');

    // 房主暂停 = 所有人一起定住，速度原样保留；只有房主能点继续，倒数 3 秒后一起恢复。
    await host.page.evaluate(() => window.__apex.setInputOverride({ steer: 0, throttle: 1, brake: 0, handbrake: 0 }));
    await host.page.waitForFunction(() => window.__apex.state().speedKmh > 30, undefined, { timeout: 20000 });
    await host.page.keyboard.press('Escape');
    for (const { page } of [host, guest]) await screen(page, 'paused', 10000);
    await expect(guest.page.getByText('等待房主继续')).toBeVisible();
    await expect(guest.page.getByRole('button', { name: '继续比赛' })).toHaveCount(0);
    const frozen = await Promise.all([host, guest].map(({ page }) => page.evaluate(() => window.__apex.state())));
    await host.page.waitForTimeout(1500);
    const still = await Promise.all([host, guest].map(({ page }) => page.evaluate(() => window.__apex.state())));
    for (const i of [0, 1]) {
      expect(still[i].lapTimeMs).toBe(frozen[i].lapTimeMs);
      expect(still[i].pos).toEqual(frozen[i].pos);
    }
    expect(still[0].speedKmh).toBeGreaterThan(25);
    await host.page.screenshot({ path: 'test-results/online-room-paused.png' });
    await host.page.getByRole('button', { name: '继续比赛' }).click();
    await expect(guest.page.getByText(/秒后继续/)).toBeVisible();
    for (const { page } of [host, guest]) await screen(page, 'racing', 10000);
    // 恢复后接着原来的速度开，不是从 0 起步。
    expect(await host.page.evaluate(() => window.__apex.state().speedKmh)).toBeGreaterThan(still[0].speedKmh * .8);
    await host.page.evaluate(() => window.__apex.setInputOverride(null));

    // 房主冲线；客人退出比赛判未完成；两边看到结算（客人回到房间）。
    host.finish();
    await expect(host.page.locator('.hud-position strong')).toHaveText('1/2');
    await guest.page.keyboard.press('Escape');
    await screen(guest.page, 'paused');
    await guest.page.getByRole('button', { name: '退出比赛' }).click();
    await screen(guest.page, 'room');
    await screen(host.page, 'onlineResults', 30000);
    const rows = host.page.locator('.online-results-table tbody tr');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('房主');
    await expect(rows.nth(1)).toContainText('客人');
    await expect(rows.nth(1)).toContainText('未完成');
    await host.page.screenshot({ path: 'test-results/online-results.png' });
    await host.page.getByRole('button', { name: '返回房间' }).click();
    await screen(host.page, 'room');
    expect(await host.page.evaluate(() => window.__apex.state().lap)).toBe(0);
  } finally {
    await host.context.close();
    await guest.context.close();
  }
});

test('collision room: solid opponents and a steering impact displaces the other car', async ({ browser }) => {
  test.skip(!(await reachable()), 'local room server is not running');
  test.setTimeout(300000);
  const host = await openLobby(browser, '房主');
  const guest = await openLobby(browser, '客人');
  const pages = [host.page, guest.page];
  const setting = (page: Page, name: string) => page.getByRole('group', { name: '碰撞' }).getByRole('button', { name, exact: true });
  try {
    await host.page.getByRole('button', { name: '创建房间' }).click();
    await screen(host.page, 'room');
    const title = await host.page.getByRole('heading', { name: /^房间 / }).innerText();
    await guest.page.getByRole('textbox', { name: '加入' }).fill(title.replace('房间 ', '').trim());
    await guest.page.getByRole('button', { name: '加入', exact: true }).click();
    await screen(guest.page, 'room');
    await expect(setting(host.page, '关')).toHaveAttribute('aria-pressed', 'true');
    await setting(host.page, '开').click();
    await expect(setting(guest.page, '开')).toHaveAttribute('aria-pressed', 'true');
    // 同一车型用两种涂装，防止共享模型时改到本车。
    await guest.page.getByRole('button', { name: '选车' }).click();
    await screen(guest.page, 'carSelect');
    await guest.page.locator('.paint-swatches .swatch').nth(1).click();
    await guest.page.keyboard.press('Enter');
    await screen(guest.page, 'room');
    await guest.page.getByRole('button', { name: '准备', exact: true }).click();
    const start = host.page.getByRole('button', { name: '开始比赛' });
    await expect(start).toBeEnabled();
    await host.page.screenshot({ path: 'test-results/online-collisions-room.png' });
    await start.click();

    await Promise.all(pages.map(page => screen(page, 'countdown', 120000)));
    await Promise.all(pages.map(page => screen(page, 'racing', 30000)));
    for (const [i, page] of pages.entries()) {
      await expect(page.locator('.hud-tag', { hasText: i ? '房主' : '客人' })).toBeVisible({ timeout: 10000 });
      await expect.poll(() => page.evaluate(() => window.__apex.onlineCars()[0]?.transparent)).toBe(0);
      const cars = await page.evaluate(() => window.__apex.onlineCars());
      expect(cars).toHaveLength(1);
      expect(cars[0].meshes).toBeGreaterThan(0);
      expect(cars[0].paint).toBe(1 - i);
      expect(await page.evaluate(() => window.__apex.state().paint)).toBe(i);
    }
    // RAF 和 HUD 会比 GPU 先更新。等两次实际绘制，确保实体车的第一帧已通过 GPU 栅栏。
    for (let i = 0; i < 2; i++) {
      const frame = await host.page.evaluate(() => window.__apex.state().renderFrame);
      await host.page.waitForFunction(previous => {
        const api = window.__apex;
        if (api.state().renderFrame === previous) return false;
        const other = api.onlineCars()[0];
        return other?.meshes > 0 && other.transparent === 0;
      }, frame, { polling: 'raf' });
    }
    await host.page.screenshot({ path: 'test-results/online-collisions-on.png' });

    // 两辆车从同一排起步。客车不给任何输入，房主向右打满方向，从侧面撞过去。
    const poses = () => Promise.all(pages.map(page => page.evaluate(() => window.__apex.state())));
    const [a, b] = await poses();
    expect(carContact(a, b)).toBeNull();
    const lateral = Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2]);
    expect(lateral).toBeCloseTo(3.2, 1);
    await host.page.evaluate(() => {
      window.__apex.setInputOverride({ throttle: 1, steer: -1, brake: 0, handbrake: 0 });
    });
    await Promise.all(pages.map(page => page.waitForFunction(() => window.__apex.state().peakCarImpact > 0,
      null, { polling: 50, timeout: 10000 })));
    await host.page.waitForFunction(start => window.__apex.state().lapTimeMs >= start + 2100, a.lapTimeMs, { polling: 50 });
    await host.page.evaluate(() => window.__apex.setInputOverride({ throttle: 0, steer: 0, brake: 0, handbrake: 1 }));
    const [afterA, afterB] = await poses();
    const displacement = Math.hypot(afterB.pos[0] - b.pos[0], afterB.pos[2] - b.pos[2]);
    console.log('Car impulses (N·s), guest displacement (m)', afterA.peakCarImpact, afterB.peakCarImpact, displacement);
    expect(displacement).toBeGreaterThan(.05);
    expect(carContact(afterA, afterB)).toBeNull();
  } finally {
    await host.context.close();
    await guest.context.close();
  }
});

// 只替代 Android 插件，放行与拦截仍通过正式的 Capacitor 监听器。
function mockTapCompliance() {
  Object.assign(window, {
    androidBridge: {},
    Capacitor: {
      PluginHeaders: [
        { name: 'TapCompliance', methods: [{ name: 'addListener' }, { name: 'start', rtype: 'promise' }] },
        { name: 'App', methods: [{ name: 'addListener' }] },
      ],
      nativeCallback(plugin: string, _method: string, _options: unknown, callback: (event: unknown) => void) {
        if (plugin === 'TapCompliance') window.addEventListener('test-compliance', event =>
          callback({ kind: 'compliance', code: (event as CustomEvent<number>).detail }));
        return 'listener';
      },
      async nativePromise(_plugin: string, method: string) {
        if (method === 'start') window.dispatchEvent(new CustomEvent('test-compliance', { detail: 500 }));
      },
    },
  });
}

test('a TapTap time limit stops only the host and the other player can drive through', async ({ browser }) => {
  test.skip(!(await reachable()), 'local room server is not running');
  test.setTimeout(300000);
  const host = await openLobby(browser, '房主', 0, mockTapCompliance);
  const guest = await openLobby(browser, '客人');
  const signal = (code: number) => host.page.evaluate(detail => {
    window.dispatchEvent(new CustomEvent('test-compliance', { detail }));
    return window.__apex.state();
  }, code);
  try {
    await host.page.getByRole('button', { name: '创建房间' }).click();
    await screen(host.page, 'room');
    await host.page.getByRole('group', { name: '碰撞' }).getByRole('button', { name: '开', exact: true }).click();
    const title = await host.page.getByRole('heading', { name: /^房间 / }).innerText();
    await guest.page.getByRole('textbox', { name: '加入' }).fill(title.replace('房间 ', '').trim());
    await guest.page.getByRole('button', { name: '加入', exact: true }).click();
    await screen(guest.page, 'room');
    await expect(guest.page.getByRole('group', { name: '碰撞' }).getByRole('button', { name: '开', exact: true }))
      .toHaveAttribute('aria-pressed', 'true');
    await guest.page.getByRole('button', { name: '准备', exact: true }).click();
    await host.page.getByRole('button', { name: '开始比赛' }).click();
    await Promise.all([host, guest].map(({ page }) => screen(page, 'racing', 150000)));
    await signal(1095); // 健康提醒不拦截。
    await host.page.evaluate(() => window.__apex.setInputOverride({ throttle: 1, steer: 0, brake: 0, handbrake: 0 }));
    await host.page.waitForFunction(() => window.__apex.state().speedKmh > 16, null, { polling: 20 });
    const stopped = await signal(1050);
    expect(stopped.speedKmh).toBe(0);
    await expect(host.page.locator('.tap-gate')).toBeVisible();
    // 等过普通复位保护的三秒，再向房主打满方向，验证两个车身实际重叠而没有冲量。
    await guest.page.waitForTimeout(3500);
    await guest.page.evaluate(() => window.__apex.setInputOverride({ throttle: 1, steer: 1, brake: 0, handbrake: 0 }));
    await expect.poll(async () => carContact(stopped, await guest.page.evaluate(() => window.__apex.state())),
      { intervals: [40], timeout: 10000 }).not.toBeNull();
    const moving = await guest.page.evaluate(() => window.__apex.state());
    expect(moving.screen).toBe('racing');
    expect(moving.speedKmh).toBeGreaterThan(0);
    expect(moving.peakCarImpact).toBe(0);
    expect(await host.page.evaluate(() => window.__apex.state())).toMatchObject({
      speedKmh: 0, pos: stopped.pos, lapTimeMs: stopped.lapTimeMs, peakCarImpact: 0,
    });
    await signal(500);
    await expect(host.page.locator('.tap-gate')).toBeHidden();
    await host.page.waitForFunction(t => window.__apex.state().lapTimeMs > t, stopped.lapTimeMs);
  } finally {
    await host.context.close();
    await guest.context.close();
  }
});

test('positions switch to a direct link when it beats the relay, and stay on relay otherwise', async ({ browser }) => {
  test.skip(!(await reachable()), 'local room server is not running');
  // 两人到服务器的往返都约 160 ms，中转约 320 ms；同一台机器上直连只要几毫秒。
  const host = await openLobby(browser, '房主', 80);
  const guest = await openLobby(browser, '客人', 80);
  try {
    await host.page.getByRole('button', { name: '创建房间' }).click();
    await screen(host.page, 'room');
    const title = await host.page.getByRole('heading', { name: /^房间 / }).innerText();
    await guest.page.getByRole('textbox', { name: '加入' }).fill(title.replace('房间 ', '').trim());
    await guest.page.getByRole('button', { name: '加入', exact: true }).click();
    await screen(guest.page, 'room');
    await guest.page.getByRole('button', { name: '准备', exact: true }).click();
    await host.page.getByRole('button', { name: '开始比赛' }).click();
    for (const { page } of [host, guest]) await screen(page, 'racing', 150000);
    const direct = (page: Page) => page.waitForFunction(() => {
      const paths = Object.values(window.__apex.state().onlinePaths);
      return paths.length === 1 && paths[0] === 'direct';
    }, undefined, { timeout: 20000, polling: 200 });
    await Promise.all([direct(host.page), direct(guest.page)]);
    // 直连后仍然看得到对方在动。
    await guest.page.evaluate(() => window.__apex.setInputOverride({ steer: 0, throttle: 1, brake: 0, handbrake: 0 }));
    await expect(host.page.locator('.hud-tag', { hasText: '客人' })).toBeVisible({ timeout: 10000 });
    const first = await host.page.locator('.hud-tag', { hasText: '客人' }).boundingBox();
    await host.page.waitForTimeout(2000);
    const later = await host.page.locator('.hud-tag', { hasText: '客人' }).boundingBox();
    expect(first && later && Math.hypot(first.x - later.x, first.y - later.y)).toBeGreaterThan(5);
  } finally {
    await host.context.close();
    await guest.context.close();
  }
});

test('drift assistance stays local in a shared race', async ({ browser }) => {
  test.skip(!(await reachable()), 'local room server is not running');
  test.setTimeout(300000);
  const host = await openLobby(browser, '漂移', 0, () => {
    localStorage.setItem('apex.settings.v1', JSON.stringify({ version: 1, assists: { driftAssist: true } }));
  });
  const guest = await openLobby(browser, '跟车');
  try {
    // 两个软件渲染的窗口同时在跑，缩小视口以便看清短暂的漂移过程。
    await Promise.all([host, guest].map(({ page }) => page.setViewportSize({ width: 864, height: 486 })));
    await host.page.getByRole('button', { name: '创建房间' }).click();
    const heading = await host.page.getByRole('heading', { name: /^房间 / }).innerText();
    await guest.page.getByRole('textbox', { name: '加入' }).fill(heading.replace('房间 ', '').trim());
    await guest.page.getByRole('button', { name: '加入', exact: true }).click();
    await guest.page.getByRole('button', { name: '准备', exact: true }).click();
    await host.page.getByRole('button', { name: '开始比赛' }).click();
    await Promise.all([host, guest].map(({ page }) => screen(page, 'racing', 150000)));
    const gauge = host.page.locator('.hud-drift');
    await expect(gauge).toBeHidden();
    await host.page.keyboard.down('w');
    await host.page.waitForFunction(() => window.__apex.state().speedKmh > 65, null, { polling: 25 });
    await host.page.keyboard.up('w');
    await host.page.keyboard.down('a');
    await host.page.keyboard.press('Space');
    // 用短轮询捕捉起漂，要求仪表确实可见且车辆仍在行进，不能用撞墙后的读数冒充。
    await host.page.waitForFunction(() => {
      const el = document.querySelector<HTMLElement>('.hud-drift.visible');
      return el && el.offsetWidth > 0 && getComputedStyle(el).visibility === 'visible'
        && Number.parseInt(el.querySelector('strong')!.textContent!) >= 5 && window.__apex.state().speedKmh > 20;
    }, null, { polling: 25, timeout: 10000 });
    await host.page.keyboard.up('a');
    await host.page.keyboard.down('d');
    await expect(guest.page.locator('.hud-drift')).toHaveCount(0);
    await expect(guest.page.locator('.hud-position strong')).toHaveText(/^[12]\/2$/);
    expect(await guest.page.evaluate(() => Math.abs(window.__apex.state().speedKmh))).toBeLessThan(1);
    await expect(gauge).toBeHidden({ timeout: 10000 });
  } finally {
    await Promise.all([host.context.close(), guest.context.close()]);
  }
});
