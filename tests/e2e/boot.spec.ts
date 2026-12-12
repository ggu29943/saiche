import { test, expect } from '@playwright/test';
import { passIntro } from './intro';
test('starts on title screen', async ({ page }) => {
  await page.goto('/');
  await passIntro(page);
  // 开场已让标题归位，移除遮罩后不能再播放通用的菜单入场动画。
  await expect(page.locator('.menu-layer').filter({ has: page.locator('.title-screen') }))
    .toHaveCSS('animation-name', 'none');
  await page.waitForFunction(() => Boolean(window.__apex));
  expect(await page.evaluate(() => window.__apex.state().screen)).toBe('title');
});
