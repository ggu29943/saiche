import { expect, test } from 'vitest';
import { gaugePosition } from '@/ui/driftGauge';
import { touchBoxesOverlap } from '@/ui/touchLayout';

const bounds = { left: 24, top: 14, width: 337, height: 334 };
const lap = { left: 24, top: 14, width: 228, height: 52 };
const gauge = { left: 24, top: 78, width: 204, height: 64 };

test('places under the lap panel and moves clear of a custom steering bar without moving the controls', () => {
  expect(gaugePosition(gauge, bounds, [lap])).toEqual({ left: 24, top: 78 });
  const bar = { left: 36, top: 90, width: 220, height: 66 };
  const point = gaugePosition(gauge, bounds, [lap, bar]);
  expect(point).toEqual({ left: 24, top: 168 });
  for (const obstacle of [lap, bar]) expect(touchBoxesOverlap({ ...gauge, ...point }, obstacle)).toBe(false);
});

test('can move sideways and declines a placement that would hide an existing control', () => {
  const strip = { ...bounds, width: 75 };
  expect(gaugePosition(gauge, bounds, [strip])).toEqual({ left: 111, top: 78 });
  expect(gaugePosition(gauge, bounds, [bounds])).toBeUndefined();
  expect(gaugePosition(gauge, { ...bounds, height: 50 }, [])).toBeUndefined();
});
