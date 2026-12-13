import { afterEach, expect, test, vi } from 'vitest';
import {
  TOUCH_LAYOUT_KEY, anchorTouchBox, defaultTouchLayout, mirrorTouchLayout, readTouchLayout,
  resizeTouchBox, saveTouchLayout, snapTouchBox, touchBox, touchBoxesOverlap,
} from '@/ui/touchLayout';

const pixel = { width: 863, height: 360 };
afterEach(() => vi.unstubAllGlobals());

function memoryStorage() {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) };
  vi.stubGlobal('localStorage', storage);
  return storage;
}

test.each([
  ['throttle', 700, 178, 100, 166],
  ['brake', 596, 248, 84, 96],
  ['handbrake', 604, 200, 82, 40],
  ['steer', 40, 282, 202, 46],
  ['pause', 369.5, 8, 38, 34],
  ['camera', 412.5, 8, 38, 34],
  ['reset', 455.5, 8, 38, 34],
] as const)('%s matches the default 863 × 360 layout', (id, left, top, width, height) => {
  expect(touchBox(id, defaultTouchLayout().controls[id], pixel)).toEqual({ left, top, width, height });
});

test('defaults to steering buttons with no saved mode', () => {
  const storage = memoryStorage();
  expect(defaultTouchLayout().steerMode).toBe('buttons');
  expect(readTouchLayout().steerMode).toBe('buttons');
  storage.setItem(TOUCH_LAYOUT_KEY, JSON.stringify({ version: 1, controls: defaultTouchLayout().controls }));
  expect(readTouchLayout().steerMode).toBe('buttons');
});

test('reads the versioned layout and defaults only invalid or missing controls', () => {
  const storage = memoryStorage();
  const defaults = defaultTouchLayout();
  const valid = { ...defaults.controls.throttle, ax: 'center', dx: -27, opacity: .62 } as const;
  storage.setItem(TOUCH_LAYOUT_KEY, JSON.stringify({
    version: 1, steerMode: 'invalid', controls: {
      throttle: valid, brake: { ...defaults.controls.brake, ay: 'center' },
      steer: { ...defaults.controls.steer, scale: '0.7' }, reset: { ...defaults.controls.reset, dx: Infinity },
    },
  }));
  const expected = { ...defaults, controls: { ...defaults.controls, throttle: valid } };
  expect(readTouchLayout().steerMode).toBe('buttons');
  expect(readTouchLayout()).toEqual(expected);
  saveTouchLayout({ ...expected, steerMode: 'bar' });
  expect(readTouchLayout()).toEqual({ ...expected, steerMode: 'bar' });
  saveTouchLayout({ ...expected, steerMode: 'buttons' });
  expect(readTouchLayout()).toEqual({ ...expected, steerMode: 'buttons' });
  storage.setItem(TOUCH_LAYOUT_KEY, '{"version":2}');
  expect(readTouchLayout()).toEqual(defaults);
});

test('clamps numeric scale and opacity to their limits', () => {
  memoryStorage();
  const layout = defaultTouchLayout();
  layout.controls.throttle.scale = 1.7;
  layout.controls.throttle.opacity = .1;
  layout.controls.brake.scale = .2;
  layout.controls.brake.opacity = 1.2;
  saveTouchLayout(layout);
  expect(readTouchLayout().controls.throttle).toMatchObject({ scale: 1.5, opacity: .2 });
  expect(readTouchLayout().controls.brake).toMatchObject({ scale: .5, opacity: 1 });
});

test('keeps the HUD at 100 % by default and reads, defaults and clamps saved HUD sizes', () => {
  const storage = memoryStorage();
  const defaults = defaultTouchLayout();
  expect(defaults.hud).toEqual({ lap: { scale: 1, dx: 0, dy: 0 }, speed: { scale: 1, dx: 0, dy: 0 } });
  // 旧版存档没有 hud 字段。
  storage.setItem(TOUCH_LAYOUT_KEY, JSON.stringify({ version: 1, steerMode: 'bar', controls: defaults.controls }));
  expect(readTouchLayout()).toEqual({ ...defaults, steerMode: 'bar' });
  // 1.1.x 的存档只有 scale：位置回退为默认（偏移 0）。
  storage.setItem(TOUCH_LAYOUT_KEY, JSON.stringify({ ...defaults, hud: { lap: { scale: .8 }, speed: { scale: '1.2' } } }));
  expect(readTouchLayout().hud).toEqual({ lap: { scale: .8, dx: 0, dy: 0 }, speed: { scale: 1, dx: 0, dy: 0 } });
  storage.setItem(TOUCH_LAYOUT_KEY, JSON.stringify({ ...defaults, hud: { lap: { scale: 3, dx: 48, dy: 'x' }, speed: { scale: .1, dx: -1e9, dy: 24 } } }));
  expect(readTouchLayout().hud).toEqual({ lap: { scale: 1.5, dx: 48, dy: 0 }, speed: { scale: .5, dx: -4000, dy: 24 } });
  storage.setItem(TOUCH_LAYOUT_KEY, JSON.stringify({ ...defaults, hud: [] }));
  expect(readTouchLayout().hud).toEqual(defaults.hud);
  const saved = { ...defaults, hud: { lap: { scale: .75, dx: 120, dy: 24 }, speed: { scale: 1.3, dx: -72, dy: 0 } } };
  saveTouchLayout(saved);
  expect(readTouchLayout()).toEqual(saved);
  expect(mirrorTouchLayout(saved).hud).toEqual(saved.hud);
});

test('uses inclusive centre anchors at 40 and 60 percent and bottom at 50 percent', () => {
  const viewport = { width: 1000, height: 400, insets: { left: 13, top: 11, right: 17, bottom: 19 } };
  const at = (x: number, y: number) => anchorTouchBox({ left: x - 50, top: y - 30, width: 100, height: 60 }, viewport, 1, .8);
  expect(at(399, 199)).toEqual({ ax: 'left', ay: 'top', dx: 336, dy: 158, scale: 1, opacity: .8 });
  expect(at(400, 200)).toEqual({ ax: 'center', ay: 'bottom', dx: -100, dy: 151, scale: 1, opacity: .8 });
  expect(at(600, 201)).toMatchObject({ ax: 'center', ay: 'bottom', dx: 100, dy: 150 });
  expect(at(601, 199)).toMatchObject({ ax: 'right', ay: 'top', dx: 332, dy: 158 });
});

test('mirrors positions across the screen and restores the placement after two mirrors', () => {
  const layout = defaultTouchLayout();
  layout.steerMode = 'buttons';
  const mirror = mirrorTouchLayout(layout);
  expect(mirror.steerMode).toBe('buttons');
  for (const id of ['steer', 'throttle', 'brake', 'handbrake'] as const) {
    const a = touchBox(id, layout.controls[id], pixel), b = touchBox(id, mirror.controls[id], pixel);
    expect(b.left + b.width).toBe(pixel.width - a.left);
    expect(b.top).toBe(a.top);
  }
  for (const id of ['pause', 'camera', 'reset'] as const) expect(mirror.controls[id]).toEqual(layout.controls[id]);
  expect(mirrorTouchLayout(mirror)).toEqual(layout);
});

test('overlap means intersecting layout boxes and excludes touching edges', () => {
  const first = { left: 10, top: 20, width: 50, height: 40 };
  const second = { left: 59, top: 59, width: 38, height: 34 };
  expect(touchBoxesOverlap(first, second)).toBe(true);
  expect(touchBoxesOverlap(second, first)).toBe(true);
  expect(touchBoxesOverlap(first, { ...second, left: 60 })).toBe(false);
  expect(touchBoxesOverlap(first, { ...second, top: 60 })).toBe(false);
  expect(touchBoxesOverlap(first, { ...second, left: 80 })).toBe(false);
});

test('snaps a drag to the 24 px grid inside the safe area', () => {
  expect(snapTouchBox({ left: 600, top: 128, width: 100, height: 166 }, pixel))
    .toEqual({ left: 600, top: 120, width: 100, height: 166 });
  const viewport = { ...pixel, insets: { left: 15, top: 19, right: 12, bottom: 11 } };
  expect(snapTouchBox({ left: -80, top: 700, width: 100, height: 166 }, viewport))
    .toEqual({ left: 24, top: 168, width: 100, height: 166 });
});

test('fits the display to the current safe area without changing persisted anchors', () => {
  const storage = memoryStorage(), layout = defaultTouchLayout();
  saveTouchLayout(layout);
  const before = storage.getItem(TOUCH_LAYOUT_KEY);
  const viewport = { width: 344, height: 190, insets: { left: 16, top: 10, right: 12, bottom: 9 } };
  expect(touchBox('throttle', layout.controls.throttle, viewport)).toEqual({ left: 169, top: 10, width: 100, height: 166 });
  expect(storage.getItem(TOUCH_LAYOUT_KEY)).toBe(before);
  expect(touchBox('throttle', readTouchLayout().controls.throttle, pixel).top).toBe(178);
});

test('resizes to whole percentages and holds the opposite skewed corner still', () => {
  const start = { left: 600, top: 120, width: 100, height: 166 };
  const shear = Math.tan(-10 * Math.PI / 180);
  const { box, scale } = resizeTouchBox('throttle', start, pixel, { x: 1, y: 1 },
    .12 * (start.width + shear * start.height), .12 * start.height);
  expect(scale).toBe(1.12);
  expect(box.width).toBeCloseTo(112);
  expect(box.height).toBeCloseTo(185.92);
  expect(box.top).toBe(start.top);
  expect(box.left - shear * box.height / 2).toBeCloseTo(start.left - shear * start.height / 2);
  const capped = resizeTouchBox('throttle', start, pixel, { x: 1, y: 1 }, 500, 500);
  expect(capped.box.top + capped.box.height).toBeLessThanOrEqual(pixel.height);
  expect(capped.scale).toBeGreaterThanOrEqual(.5);
});
