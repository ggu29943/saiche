import { expect, test, type Page } from '@playwright/test';
import { encodeSharedGhost, readSharedMeta, toBase64 } from '../../src/game/ghostShare';
import { passIntro } from './intro';

// 幽灵车分享（1.2.0）。分享服务器一律用 page.route 模拟，测试不访问线上服务。
const API = 'https://api.apexlineas.com';

function lap(seconds: number) {
  const values: number[] = [];
  for (let t = 0; t <= seconds + 1e-9; t += 1 / 30) {
    const a = t / seconds * Math.PI * 2, yaw = a + Math.PI / 2;
    values.push(t, t * 40, Math.cos(a) * 400, 5, Math.sin(a) * 250, Math.cos(yaw / 2), 0, Math.sin(yaw / 2), 0);
  }
  return Float32Array.from(values);
}

async function seedOwnBest(page: Page) {
  const frames = lap(85.7);
  const lapMs = Math.round(frames[frames.length - 9] * 1000);
  await page.addInitScript(([ghost, ms]) => {
    localStorage.setItem('apex.best.v1.valley.hatch', JSON.stringify({ lapMs: ms, sectorsMs: [28000, 29000, 28700],
      dateIso: '2026-12-12T00:00:00Z', assists: { abs: true, tcs: true, esc: true, autoGear: true } }));
    localStorage.setItem('apex.ghost.v1.valley.hatch', ghost);
  }, [toBase64(new Uint8Array(frames.buffer)), lapMs] as const);
  return lapMs;
}

async function friendShare() {
  return encodeSharedGhost({ track: 'valley', car: 'rally', lapMs: 83456, name: '小明', game: '1.2.0', frames: lap(83.456) });
}

async function mockServer(page: Page, share: Uint8Array, uploads: Uint8Array[] = []) {
  await page.route(API + '/**', async route => {
    const request = route.request();
    const headers = { 'Access-Control-Allow-Origin': new URL(page.url()).origin };
    if (request.method() === 'POST') {
      uploads.push(new Uint8Array(request.postDataBuffer()!));
      return route.fulfill({ status: 201, headers, contentType: 'application/json',
        body: JSON.stringify({ code: 'K7Q2XM', expiresAt: new Date(Date.now() + 90 * 864e5).toISOString() }) });
    }
    if (request.url().endsWith('/ABCDEF')) return route.fulfill({ status: 200, headers, contentType: 'application/octet-stream', body: Buffer.from(share) });
    return route.fulfill({ status: 404, headers, contentType: 'application/json', body: '{"error":"not_found"}' });
  });
  return uploads;
}

async function openGhosts(page: Page) {
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__apex.state().screen === 'mainMenu');
  await page.getByRole('button', { name: /幽灵车/ }).click();
  await expect(page.locator('.ghosts-panel')).toBeVisible();
}

test('shares the best lap with a nickname, imports a friend by code and deletes it', async ({ page }) => {
  const lapMs = await seedOwnBest(page);
  const uploads = await mockServer(page, await friendShare());
  await page.goto('/?q=low');
  await passIntro(page);
  await openGhosts(page);

  const share = page.getByRole('button', { name: '分享', exact: true });
  // 1.3.2：还没起名字时点「分享」先弹起名页（本地账号），起完名字回来自动接着分享。
  await share.click();
  const name = page.getByRole('textbox', { name: '起个名字' });
  await name.fill('   ');
  await name.press('Enter');
  await expect(page.locator('.ghosts-status')).toHaveText('名字不能为空');
  expect(uploads).toHaveLength(0);
  await name.fill('  测试车手  ');
  await name.press('Enter');
  await expect(page.locator('.ghost-code strong')).toHaveText('分享码 K7Q2XM');
  expect(uploads).toHaveLength(1);
  expect(readSharedMeta(uploads[0])).toMatchObject({ track: 'valley', car: 'hatch', lapMs, name: '测试车手' });
  expect(uploads[0].length).toBeLessThan(24 * 1024);
  // 1.2.1：分享码可以单独复制（剪贴板不可用时把内容显示在状态栏里）。
  await page.getByRole('button', { name: '复制分享码' }).click();
  await expect(page.locator('.ghosts-status')).toContainText('K7Q2XM');
  await expect(page.locator('.ghosts-status')).not.toContainText('ghost=');

  const code = page.getByRole('textbox', { name: '导入好友幽灵车' });
  await code.fill('zzzzzz');
  await code.press('Enter');
  await expect(page.locator('.ghosts-status')).toHaveText('找不到这个分享码，可能已过期或输错了');
  await code.fill('https://ggu29943.github.io/saiche/?ghost=abc-def');
  await code.press('Enter');
  await expect(page.locator('.ghosts-status')).toHaveText('已导入 小明 的幽灵车');
  await expect(page.locator('.ghost-friend')).toHaveText('小明');

  // 离开再回来：分享码和好友都还在（分享码按圈速缓存，不重复上传）。
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /幽灵车/ }).click();
  await expect(page.locator('.ghost-code strong')).toHaveText('分享码 K7Q2XM');
  expect(uploads).toHaveLength(1);
  await page.getByRole('button', { name: '删除' }).click();
  await expect(page.locator('.ghost-friend')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('apex.friendGhosts.v1')!))).toEqual([]);
});

test('opens the ghosts page from a share link and imports automatically', async ({ page }) => {
  await mockServer(page, await friendShare());
  await page.goto('/?q=low&ghost=ABCDEF');
  await passIntro(page);
  await expect.poll(() => new URL(page.url()).searchParams.has('ghost')).toBe(false);
  await page.keyboard.press('Enter');
  await expect(page.locator('.ghosts-panel')).toBeVisible();
  await expect(page.locator('.ghost-friend')).toHaveText('小明');
});

test('races against a friend ghost chosen on the track page', async ({ page }) => {
  const share = await friendShare();
  await page.addInitScript(data => {
    localStorage.setItem('apex.friendGhosts.v1', JSON.stringify([{ track: 'valley', car: 'rally', lapMs: 83456, name: '小明',
      game: '1.2.0', code: 'ABCDEF', importedIso: '2026-12-13T00:00:00Z', data }]));
  }, toBase64(share));
  await page.goto('/?q=low');
  await passIntro(page);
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
  const opponent = page.locator('.opponent-choice');
  await expect(opponent).toHaveText(/我的最佳/);
  await page.keyboard.press('ArrowDown');
  await expect(opponent).toHaveText(/小明 · 1:23\.456/);
  // 手机横屏上多了「对手」一行，赛道信息仍要一屏放下。
  expect(await page.locator('.selection-info > .panel-content').evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__apex.state().screen === 'countdown', undefined, { timeout: 60000 });
  await page.evaluate(() => window.__apex.skipCountdown());
  await expect(page.locator('.hud-opponent')).toHaveText('vs 小明');
});

test('local account: corner chip, name and avatar, multiplayer skips the name step', async ({ page }) => {
  await page.goto('/?q=low');
  await passIntro(page);
  await page.keyboard.press('Enter');
  const state = () => page.evaluate(() => window.__apex?.state().screen);
  // 主菜单右上角：还没起名字时显示「起个名字」。
  const chip = page.locator('.account-chip');
  await expect(chip.locator('.account-name')).toHaveText('起个名字');
  await chip.click();
  await expect.poll(state).toBe('account');
  // 上传头像：裁成 128×128 存在本机。
  const png = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 300; canvas.height = 200;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#e33'; context.fillRect(0, 0, 300, 200);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('.account-screen input[type=file]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.locator('.account-avatar-large img')).toHaveCount(1);
  const name = page.getByRole('textbox', { name: '起个名字' });
  await name.fill('大小姐');
  await name.press('Enter');
  await expect.poll(state).toBe('mainMenu');
  await expect(chip.locator('.account-name')).toHaveText('大小姐');
  await expect(chip.locator('img.account-avatar')).toHaveCount(1);
  // 起过名字后，点「多人」直接进大厅，大厅里没有名字输入框。
  await page.getByRole('button', { name: '开始驾驶' }).click();
  await page.getByRole('button', { name: /^多人/ }).click();
  await expect.poll(state).toBe('lobby');
  await expect(page.locator('.lobby-name')).toHaveText('当前名字：大小姐');
  await expect(page.getByRole('textbox', { name: '起个名字' })).toHaveCount(0);
});


test('reports storage failure instead of claiming a friend ghost was saved', async ({ page }) => {
  await mockServer(page, await friendShare());
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'apex.friendGhosts.v1') throw new DOMException('full', 'QuotaExceededError');
      return original.call(this, key, value);
    };
  });
  await page.goto('/?q=low');
  await passIntro(page);
  await openGhosts(page);
  const code = page.getByRole('textbox', { name: '导入好友幽灵车' });
  await code.fill('ABCDEF');
  await code.press('Enter');
  await expect(page.locator('.ghosts-status')).toHaveText('本机存储空间不足或不可用，操作未保存');
  await expect(page.locator('.ghost-friend')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('apex.friendGhosts.v1'))).toBeNull();
  await expect(code).toHaveValue('ABCDEF');
});
