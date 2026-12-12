import { expect, test } from 'vitest';
import { StartupProgress } from '@/game/startupProgress';

test('opens only after the title backdrop, the main menu backdrop and the showroom are ready', () => {
  const startup = new StartupProgress();
  const seen: number[] = [];
  startup.subscribe(() => seen.push(startup.value));
  expect(startup.ready).toBe(false);
  expect(startup.value).toBe(0);
  startup.mark('backdrop');
  startup.mark('backdrop');
  expect(startup.value).toBeCloseTo(.5);
  startup.mark('showroom');
  expect(startup.ready).toBe(false);
  startup.mark('valley');
  expect(startup.ready).toBe(true);
  expect(startup.value).toBe(1);
  expect(seen.map(v => +v.toFixed(2))).toEqual([.5, .7, 1]);
});

test('a forced finish lets the player in and later steps change nothing', () => {
  const startup = new StartupProgress();
  let calls = 0;
  const stop = startup.subscribe(() => calls++);
  startup.mark('showroom');
  startup.finish();
  expect(startup.ready).toBe(true);
  expect(startup.value).toBe(1);
  startup.finish();
  stop();
  startup.mark('valley');
  expect(calls).toBe(2);
});
