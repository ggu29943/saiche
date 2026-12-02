import { expect, test } from 'vitest';
import { engineLoad } from '@/audio/audioEngine';
import { firingFrequency } from '@/audio/synthEngine';

test('sets the oscillator pitch by RPM and cylinder count', () => {
  expect(firingFrequency('hatch', 3000)).toBe(100);
  expect(firingFrequency('coupe', 3000)).toBe(150);
  expect(firingFrequency('rally', 6000)).toBe(200);
});

test('smooths throttle load with TCS and cuts it while on the limiter', () => {
  const decay = 1 - Math.exp(-1);
  expect(engineLoad(0, 1, .6, false, .1)).toBeCloseTo(.6 * decay);
  expect(engineLoad(.6, 1, 1, true, .1)).toBeCloseTo(.6 * (1 - decay));
  expect(engineLoad(.5, 0, 1, false, 0)).toBe(.5);
});
