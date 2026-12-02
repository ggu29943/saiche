import { expect, test } from 'vitest';
import { engineMix } from '@/audio/engineSound';

const low = { rpm: 2000, load: 'on' } as const;
const mid = { rpm: 4000, load: 'on' } as const;
const high = { rpm: 6500, load: 'on' } as const;
const off = { rpm: 4000, load: 'off' } as const;
const voices = [low, mid, high, off];

test('plays only on_low at 1500 RPM and only on_high at 7000 RPM at full load', () => {
  expect(engineMix(1500, 1, voices).map(voice => voice.gain)).toEqual([1, 0, 0, 0]);
  expect(engineMix(7000, 1, voices).map(voice => voice.gain)).toEqual([0, 0, 1, 0]);
});

test('crossfades on_low and on_mid at equal power at 3000 RPM', () => {
  const [a, b, c, d] = engineMix(3000, 1, voices);
  expect(a.gain).toBeCloseTo(.70710678, 6);
  expect(b.gain).toBeCloseTo(.70710678, 6);
  expect(a.gain ** 2 + b.gain ** 2).toBeCloseTo(1);
  expect(c.gain).toBe(0);
  expect(d.gain).toBe(0);
});

test('uses the recorded pitch, clamps playback rate and mixes the off loop by load', () => {
  const unsorted = [off, high, low, mid];
  expect(engineMix(4000, .25, unsorted).map(voice => voice.gain)).toEqual([.75 * .8, 0, 0, .35 + .65 * .25]);
  expect(engineMix(500, 0, unsorted).every(voice => voice.playbackRate === .5)).toBe(true);
  expect(engineMix(18000, 1, unsorted).every(voice => voice.playbackRate === 2)).toBe(true);
  expect(engineMix(3000, 1, voices).map(voice => voice.playbackRate)).toEqual([1.5, .75, .5, .75]);
});
