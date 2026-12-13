import { expect, test } from '@playwright/test';
import { passIntro } from './intro';

test('captures the release screens for this device', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const screen = (id: string) => page.waitForFunction(id => window.__apex?.state().screen === id, id, { polling: 50 });
  const canvas = page.locator('#game canvas');
  const capture = async (name: string, withScene = true) => {
    if (withScene) await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
    await page.waitForTimeout(1500);
    await expect(page.locator('.graphics-status')).toBeHidden();
    const filename = `${name}.png`;
    // Explicit snapshot updates publish the review set. Regular tests keep captures in test-results.
    const path = info.config.updateSnapshots === 'all' ? `docs/screenshots/${filename}` : info.outputPath(filename);
    await page.screenshot({ path, scale: 'css' });
  };
  const startDriving = async () => {
    await screen('countdown');
    await page.evaluate(() => window.__apex.skipCountdown());
    await screen('racing');
    await page.evaluate(() => window.__apex.setInputOverride({ steer: 0, throttle: 1, brake: 0, handbrake: 0 }));
  };
  const chooseCamera = async (name: string) => {
    await page.keyboard.press('Escape');
    await screen('paused');
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await screen('settings');
    const camera = page.getByRole('group', { name: '默认视角' }).getByRole('button', { name, exact: true });
    await camera.click();
    await expect(camera).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await screen('paused');
    await page.getByRole('button', { name: '继续', exact: true }).click();
    await screen('racing');
  };

  await page.goto('/');
  await screen('title');
  if (info.project.name === 'mobile') {
    await page.evaluate(() => window.__apex.startRace('valley', 'hatch'));
    await startDriving();
    await expect(page.locator('.touch-overlay')).toBeVisible();
    await capture('mobile-racing');
    expect(errors).toEqual([]);
    return;
  }

  await passIntro(page);
  await page.waitForFunction(() => window.__apex.state().trackId === 'coast');
  await capture('title');
  await page.keyboard.press('Enter');
  await screen('mainMenu');
  await page.waitForFunction(() => window.__apex.state().trackId === 'valley');
  await capture('mainMenu');
  await page.keyboard.press('Enter');
  await screen('playMode');
  await capture('playMode');
  await page.keyboard.press('Enter');
  await screen('carSelect');
  await page.waitForFunction(() => window.__apex.state().carModel !== null);
  await capture('carSelect-hatch');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('heading', { name: '金雕 R', exact: true })).toBeVisible();
  await capture('carSelect-coupe');

  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await screen('trackSelect');
  await expect(page.getByRole('heading', { name: '云杉谷环线', exact: true })).toBeVisible();
  await capture('trackSelect-valley', false);
  await page.keyboard.press('Enter');
  await startDriving();
  await capture('racing-valley-chase');
  await chooseCamera('引擎盖');
  await capture('racing-valley-hood');
  await chooseCamera('追尾');

  await page.evaluate(() => window.__apex.startRace('coast', 'rally'));
  await startDriving();
  await capture('racing-coast-chase');
  await page.keyboard.press('Escape');
  await screen('paused');
  await capture('paused');
  await page.getByRole('button', { name: '结束练习', exact: true }).click();
  await screen('results');
  await capture('results');
  expect(errors).toEqual([]);
});
