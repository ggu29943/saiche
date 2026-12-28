import { expect, test } from 'vitest';
import { TouchInput } from '@/input/touch';

test('tracks steering, accelerator and brake independently and clears cancelled pointers', () => {
  const touch = new TouchInput();
  touch.press('steer', 1, { x: 117, center: 160, range: 86 });
  touch.press('throttle', 2);
  touch.press('brake', 3);
  expect(touch.intent()).toMatchObject({ steer: .5, throttle: 1, brake: 1 });
  touch.move(1, 260);
  expect(touch.intent().steer).toBe(-1);
  touch.release(1, true);
  touch.release(2);
  expect(touch.intent()).toMatchObject({ steer: 0, throttle: 0, brake: 1 });
  touch.clear();
  expect(touch.intent().brake).toBe(0);
});

test('clicks a driving action once on release', () => {
  const touch = new TouchInput();
  touch.press('pause', 1);
  touch.release(1, true);
  expect(touch.consumeEvents()).toEqual([]);
  touch.press('pause', 1);
  touch.release(1);
  touch.release(1, true);
  expect(touch.consumeEvents()).toEqual(['pause']);
});

test('steers with either button and cancels opposing inputs', () => {
  const touch = new TouchInput();
  touch.press('steerLeft', 1);
  expect(touch.steering).toBe(1);
  expect(touch.press('steerLeft', 2)).toBe(false);
  expect(touch.press('steerRight', 1)).toBe(false);
  touch.press('steerRight', 2);
  expect(touch.steering).toBe(0);
  touch.release(1);
  expect(touch.steering).toBe(-1);
  touch.release(2, true);
  expect(touch.steering).toBe(0);
});

test('releases every held control when the browser drops the final pointerup', () => {
  const touch = new TouchInput();
  expect(touch.releaseAll()).toBe(false);
  touch.press('steer', 1, { x: 117, center: 160, range: 86 });
  touch.press('throttle', 2);
  touch.press('pause', 3);
  touch.press('handbrake', 5);
  expect(touch.releaseAll()).toBe(true);
  expect(touch.intent()).toMatchObject({ steer: 0, throttle: 0, brake: 0 });
  expect(touch.consumeEvents()).toEqual([]);
  expect(touch.press('throttle', 4)).toBe(true);
});
