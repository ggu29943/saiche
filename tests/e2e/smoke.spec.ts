import { expect, test } from '@playwright/test';
import { passIntro } from './intro';

test('drives both circuits from the title without browser errors', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (text.includes('[assets] missing') || (text.includes('404') &&
        /favicon/i.test(`${text} ${message.location().url}`))) return;
    errors.push(text);
  });

  await page.goto('/');
  await passIntro(page);
  const screen = (id: string) => page.waitForFunction(id => window.__apex?.state().screen === id, id, { polling: 50 });
  await screen('title');
  expect(await page.evaluate(() => window.__apex.state().screen)).toBe('title');
  expect(errors).toEqual([]);

  for (const circuit of [['valley', 'hatch'], ['coast', 'rally']] as const) {
    const [track, car] = circuit;
    await test.step(`drive ${track} with ${car}`, async () => {
      await page.evaluate(([track, car]) => window.__apex.startRace(track, car), circuit);
      await screen('countdown');
      await page.evaluate(() => window.__apex.skipCountdown());
      await screen('racing');
      const position = await page.evaluate(() => {
        const { pos } = window.__apex.state();
        window.__apex.setInputOverride({ steer: 0, throttle: 1, brake: 0, handbrake: 0 });
        return pos;
      });
      await page.waitForTimeout(5000);
      const driven = await page.evaluate(() => window.__apex.state());
      expect(driven).toMatchObject({ trackId: track, carId: car, screen: 'racing' });
      expect(driven.speedKmh).toBeGreaterThan(60);
      expect(driven.pos).not.toEqual(position);
      const filename = `racing-${track}.png`;
      // Keep the canonical desktop paths and separate each touch project's captures.
      const path = info.project.name === 'desktop' ? `test-results/${filename}` : info.outputPath(filename);
      await page.screenshot({ path });
    });
  }
  expect(errors).toEqual([]);
});
