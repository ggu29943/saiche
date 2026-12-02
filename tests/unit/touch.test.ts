import { expect, test } from 'vitest';
import { TouchInput } from '@/input/touch';

test('tracks steering, accelerator and brake independently and clears cancelled pointers', () => {
  const touch = new TouchInput();
  touch.press('steer', 1, 160, 100);
  touch.press('throttle', 2, 0, 0);
  touch.press('brake', 3, 0, 0);
  touch.move(1, 115);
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
  touch.press('pause', 1, 0, 0);
  touch.release(1, true);
  expect(touch.consumeEvents()).toEqual([]);
  touch.press('pause', 1, 0, 0);
  touch.release(1);
  touch.release(1, true);
  expect(touch.consumeEvents()).toEqual(['pause']);
});
