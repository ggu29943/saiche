import { test, expect } from '@playwright/test';
import { passIntro } from './intro';
test('starts on title screen', async ({ page }) => {
  await page.goto('/');
  await passIntro(page);
  await page.waitForFunction(() => Boolean(window.__apex));
  expect(await page.evaluate(() => window.__apex.state().screen)).toBe('title');
});
