import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { passIntro } from './intro';

const current = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
const [major, minor, patch] = current.split('.').map(Number);
const nextPatch = `${major}.${minor}.${patch + 1}`;
const apk = 'https://download.apexlineas.com/apex-line-debug.apk';
const api = /^https:\/\/download\.apexlineas\.com\/latest\.json$/;

async function mockManifest(page: Page, reply: () => { status: number; version?: string; source?: string }) {
  let requests = 0;
  await page.route(api, route => {
    requests++;
    const { status, version, source } = reply();
    return route.fulfill({
      status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(status === 200
        ? { version, source }
        : { message: 'Server Error' }),
    });
  });
  return () => requests;
}

async function openSettings(page: Page) {
  await page.getByRole('button', { name: '设置', exact: true }).tap();
  await page.waitForFunction(() => window.__apex.state().screen === 'settings', undefined, { polling: 50 });
}

test('the web build never checks for updates', async ({ page }) => {
  const requests = await mockManifest(page, () => ({ status: 200, version: '9.9.9' }));
  await page.goto('/?q=low');
  await passIntro(page);
  await page.getByRole('button', { name: '轻触开始' }).tap();
  await page.waitForTimeout(4000);
  expect(requests()).toBe(0);
  await expect(page.locator('.update-notice')).toBeHidden();
  await openSettings(page);
  await expect(page.getByRole('heading', { name: '版本', exact: true })).toHaveCount(0);
});

test('announces a newer APK, remembers a dismissal and checks again on demand', async ({ page }) => {
  let reply: { status: number; version?: string } = { status: 200, version: '9.9.9' };
  const requests = await mockManifest(page, () => reply);
  const notice = page.locator('.update-notice');
  await page.goto('/?q=low&updatecheck');
  await passIntro(page);

  await expect(notice).toBeVisible({ timeout: 10000 });
  await expect(notice).toContainText('检测到新版本 v9.9');
  await expect(notice).not.toContainText('9.9.9');
  await expect(notice.getByRole('link', { name: '下载' })).toHaveAttribute('href', apk);
  await page.getByRole('button', { name: '轻触开始' }).tap();
  await page.waitForFunction(() => window.__apex.state().screen === 'mainMenu', undefined, { polling: 50 });
  await expect(notice).toBeVisible();

  await openSettings(page);
  await expect(notice).toBeHidden();
  const version = page.locator('.settings-version');
  await expect(version).toContainText(`当前版本 v${current}`);
  const check = version.getByRole('button', { name: '检查更新', exact: true });
  const status = version.locator('.update-status');
  await check.tap();
  await expect(status).toContainText('检测到新版本 v9.9');
  await expect(status.getByRole('link', { name: '下载' })).toHaveAttribute('href', apk);
  reply = { status: 200, version: current };
  await check.tap();
  await expect(status).toHaveText('已是最新版本');
  reply = { status: 500 };
  await check.tap();
  await expect(status).toHaveText('检查失败，请确认网络后重试');

  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__apex.state().screen === 'mainMenu', undefined, { polling: 50 });
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: '关闭此提示' }).tap();
  await expect(notice).toBeHidden();

  reply = { status: 200, version: '9.9.9' };
  const before = requests();
  await page.reload();
  await expect.poll(requests, { timeout: 10000 }).toBeGreaterThan(before);
  await page.waitForTimeout(500);
  await expect(notice).toBeHidden();
  reply = { status: 200, version: nextPatch };
  await page.reload();
  await expect(notice).toContainText('检测到新的补丁', { timeout: 10000 });
  await expect(notice).not.toContainText(nextPatch);
});

test('a GitHub-only build links to the same release in the notice and in settings', async ({ page }) => {
  const release = 'https://github.com/ggu29943/saiche/releases/download/latest-debug/apex-line-debug.apk';
  await mockManifest(page, () => ({ status: 200, version: nextPatch, source: 'github' }));
  await page.goto('/?q=low&updatecheck');
  await passIntro(page);
  await expect(page.locator('.update-notice a')).toHaveAttribute('href', release, { timeout: 10000 });
  await page.getByRole('button', { name: '轻触开始' }).tap();
  await openSettings(page);
  await page.getByRole('button', { name: '检查更新', exact: true }).tap();
  await expect(page.locator('.update-status a')).toHaveAttribute('href', release);
});
