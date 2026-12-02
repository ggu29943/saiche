import { expect, test } from 'vitest';
import { skidAmount } from '@/audio/sfx';
import { CARS } from '@/data';
import type { WheelState } from '@/physics/types';
import { mfPeakX } from '@/physics/tyre';

const { lon, lat } = CARS.hatch.tire;
const kp = mfPeakX(lon.B, lon.C, lon.E), ap = mfPeakX(lat.B, lat.C, lat.E);
const stopped = { contact: true, surface: 'asphalt', kappa: 0, beta: 0 } as const;

test('has no skid at zero slip and caps a wheel slipping at 0.6', () => {
  expect(skidAmount([stopped, stopped, stopped, stopped], kp, ap)).toBe(0);
  expect(skidAmount([{ ...stopped, kappa: .6 }, stopped, stopped, stopped], kp, ap)).toBe(1);
});

test('combines longitudinal and lateral slip only for contacting asphalt or kerb wheels', () => {
  const wheels = [
    { ...stopped, surface: 'kerb', kappa: -(.9 * kp + .1), beta: Math.tan(.9 * ap + .06) },
    { ...stopped, contact: false, kappa: 1 },
    { ...stopped, surface: 'gravel', kappa: 1 },
    { ...stopped, surface: 'grass', kappa: 1 },
  ] satisfies Pick<WheelState, 'kappa' | 'beta' | 'surface' | 'contact'>[];
  expect(skidAmount(wheels, kp, ap)).toBeCloseTo(.25 + .2);
  expect(skidAmount(wheels.slice(1), kp, ap)).toBe(0);
});
