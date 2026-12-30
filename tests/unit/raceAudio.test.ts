import { expect, test, vi } from 'vitest';
import { engineLoop } from '@/audio/engineSound';
import { loopTarget } from '@/audio/loopTarget';
import { roadMix } from '@/audio/sfx';
import { CARS } from '@/data';

test.each([44100, 48000])('matches the repeating engine waveform at %i Hz without rewriting PCM', rate => {
  const overlap = Math.round(.04 * rate);
  const signal = new Float32Array(rate + overlap);
  signal.fill(-.65, 0, overlap);
  signal.fill(.56, rate);
  const match = Math.floor(.5 * overlap);
  // A single matching sample near the start is a poor splice if both neighbours disagree.
  signal[rate + 24] = signal[24];
  signal.set([-.1, .2, .2, .4], match - 2);
  signal.set([-.1, .2, .2, .4], rate + match - 2);
  const before = signal.slice();
  const { loopStart, loopEnd } = engineLoop(signal, rate);
  expect(loopStart * rate).toBeCloseTo(match);
  expect((loopEnd - loopStart) * rate).toBeCloseTo(rate);
  expect(signal.every((value, i) => value === before[i])).toBe(true);
});

test('short engine samples use the native full-buffer loop', () => {
  expect(engineLoop(new Float32Array(100), 48000)).toEqual({ loopStart: 0, loopEnd: 0 });
});

test('unchanged loop targets keep ramping without new events, independently for each parameter', () => {
  const schedule = vi.fn<AudioParam['setTargetAtTime']>();
  const a = { setTargetAtTime: schedule };
  const b = { setTargetAtTime: schedule };
  loopTarget(a, .5, 1);
  loopTarget(a, .5, 2);
  loopTarget(b, .5, 2);
  loopTarget(a, 0, 3);
  expect(schedule.mock.calls).toEqual([[.5, 1, .03], [.5, 2, .03], [0, 3, .03]]);
});

const asphalt = { surface: 'asphalt', contact: true } as const;
const kerb = { surface: 'kerb', contact: true } as const;
const gravel = { surface: 'gravel', contact: true } as const;
const grass = { surface: 'grass', contact: true } as const;
const air = { surface: 'kerb', contact: false } as const;
const layout = CARS.coupe.wheels;

test('tyre roll needs both motion and hard ground, and yields to a skid', () => {
  const road = [asphalt, asphalt, asphalt, asphalt];
  const fast = roadMix(road, layout, 55, 0);
  expect(fast.pan).toBe(0);
  expect(fast.roll).toBeGreaterThan(roadMix(road, layout, 15, 0).roll);
  expect(fast.frequency).toBeGreaterThan(roadMix(road, layout, 15, 0).frequency);
  expect(roadMix(road, layout, 0, 0).roll).toBe(0);
  expect(roadMix(road, layout, 55, 1).roll).toBeLessThan(fast.roll);
  expect(roadMix([air, air, air, air], layout, 55, 0)).toMatchObject({ roll: 0, loose: 0, pan: 0 });
  expect(roadMix([grass, gravel, grass, gravel], layout, 55, 0)).toMatchObject({ roll: 0, loose: 4, pan: 0 });
  expect(roadMix([asphalt, air, asphalt, air], layout, 55, 0).roll).toBeCloseTo(fast.roll / 2);
});

test('rough surfaces follow the contacting side and preserve the loose-wheel count', () => {
  const left = roadMix([kerb, asphalt, kerb, asphalt], layout, 38, 0);
  const right = roadMix([asphalt, gravel, asphalt, grass], layout, 38, 0);
  expect(left.frequency).toBeGreaterThan(roadMix([asphalt, asphalt, asphalt, asphalt], layout, 38, 0).frequency);
  expect(left.pan).toBeLessThan(0);
  expect(right.pan).toBeCloseTo(-left.pan);
  expect(right.loose).toBe(2);
  expect(roadMix([gravel, kerb, air, air], layout, 38, 0).pan).toBe(0);
});
