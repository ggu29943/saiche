import { expect, type Page } from '@playwright/test';

// 启动开场：等进度条收拢成提示、提示可点后按 Enter，再等黑底扩开结束，停在标题页。
export async function passIntro(page: Page) {
  const intro = page.locator('.boot-intro');
  await expect(intro).toHaveAttribute('data-state', 'ready', { timeout: 60000 });
  await page.waitForTimeout(1100);
  await page.keyboard.press('Enter');
  await expect(intro).toHaveCount(0, { timeout: 10000 });
}
