import { STORAGE_PREFIX } from '@/config/constants';
import { getJSON, setJSON } from '@/game/storage';
import type { TouchControl } from '@/input/touch';
import { clamp } from '@/math/scalar';

export type SteerMode = 'bar' | 'buttons';
export interface TouchPlacement {
  ax: 'left' | 'center' | 'right';
  ay: 'top' | 'bottom';
  dx: number;
  dy: number;
  scale: number;
  opacity: number;
}
/** 比赛 HUD 里可调的两块：圈速框和速度表。默认在左上和右上，可调大小，也可拖动（1.2.0）。 */
export type HudPanel = 'lap' | 'speed';
export interface HudPlacement {
  scale: number;
  /** 相对默认位置的偏移（CSS px，向右、向下为正）。 */
  dx: number;
  dy: number;
}
// 偏移量的合理范围：比任何屏幕都宽，只用来挡住损坏的存档。
const HUD_OFFSET_LIMIT = 4000;
export interface TouchLayout {
  version: 1;
  steerMode: SteerMode;
  controls: Record<TouchControl, TouchPlacement>;
  hud: Record<HudPanel, HudPlacement>;
}
export interface TouchBox { left: number; top: number; width: number; height: number }

export function touchBoxesOverlap(a: TouchBox, b: TouchBox) {
  return a.left < b.left + b.width && a.left + a.width > b.left &&
    a.top < b.top + b.height && a.top + a.height > b.top;
}

export interface TouchViewport {
  width: number;
  height: number;
  insets?: { left: number; top: number; right: number; bottom: number };
}

export const TOUCH_LAYOUT_KEY = STORAGE_PREFIX + 'touchLayout.v1';
export const TOUCH_GRID = 24;
export const STEER_KNOB_WIDTH = 30;
export const TOUCH_SCALE = { min: .5, max: 1.5 } as const;
export const TOUCH_OPACITY = { min: .2, max: 1 } as const;

const defaults = {
  throttle: { width: 100, height: 166, ax: 'right', ay: 'bottom', dx: 63, dy: 16 },
  brake: { width: 84, height: 96, ax: 'right', ay: 'bottom', dx: 183, dy: 16 },
  handbrake: { width: 82, height: 40, ax: 'right', ay: 'bottom', dx: 177, dy: 120 },
  steer: { width: 202, height: 46, ax: 'left', ay: 'bottom', dx: 40, dy: 32 },
  pause: { width: 38, height: 34, ax: 'center', ay: 'top', dx: -43, dy: 8 },
  camera: { width: 38, height: 34, ax: 'center', ay: 'top', dx: 0, dy: 8 },
  reset: { width: 38, height: 34, ax: 'center', ay: 'top', dx: 43, dy: 8 },
} as const satisfies Record<TouchControl, Omit<TouchPlacement, 'scale' | 'opacity'> & { width: number; height: number }>;

export const TOUCH_IDS = Object.keys(defaults) as TouchControl[];
export const HUD_PANELS: readonly HudPanel[] = ['lap', 'speed'];
export const isHudPanel = (id: TouchControl | HudPanel): id is HudPanel => id === 'lap' || id === 'speed';
export const touchSize = (id: TouchControl) => ({ width: defaults[id].width, height: defaults[id].height });

function defaultPlacement(id: TouchControl): TouchPlacement {
  const { ax, ay, dx, dy } = defaults[id];
  return { ax, ay, dx, dy, scale: 1, opacity: 1 };
}

function eachControl(make: (id: TouchControl) => TouchPlacement) {
  return Object.fromEntries(TOUCH_IDS.map(id => [id, make(id)])) as TouchLayout['controls'];
}

function eachHud(make: (id: HudPanel) => HudPlacement) {
  return Object.fromEntries(HUD_PANELS.map(id => [id, make(id)])) as TouchLayout['hud'];
}

export function defaultTouchLayout(): TouchLayout {
  return {
    version: 1, steerMode: 'buttons', controls: eachControl(defaultPlacement),
    hud: eachHud(() => ({ scale: 1, dx: 0, dy: 0 })),
  };
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function readTouchLayout(): TouchLayout {
  const data = record(getJSON<unknown>(TOUCH_LAYOUT_KEY));
  if (data.version !== 1) return defaultTouchLayout();
  const controls = record(data.controls), hud = record(data.hud);
  return {
    version: 1,
    steerMode: data.steerMode === 'bar' ? 'bar' : 'buttons',
    controls: eachControl(id => {
      const { ax, ay, dx, dy, scale, opacity } = record(controls[id]);
      if ((ax !== 'left' && ax !== 'center' && ax !== 'right') || (ay !== 'top' && ay !== 'bottom') ||
          !finite(dx) || !finite(dy) || (ax !== 'center' && dx < 0) || dy < 0 || !finite(scale) || !finite(opacity)) {
        return defaultPlacement(id);
      }
      return {
        ax, ay, dx, dy,
        scale: clamp(scale, TOUCH_SCALE.min, TOUCH_SCALE.max),
        opacity: clamp(opacity, TOUCH_OPACITY.min, TOUCH_OPACITY.max),
      };
    }),
    // 旧版存档没有 hud 字段或没有偏移量，缺失或非法时逐项回退为 100%、默认位置。
    hud: eachHud(id => {
      const { scale, dx, dy } = record(hud[id]);
      const offset = (value: unknown) => finite(value) ? clamp(value, -HUD_OFFSET_LIMIT, HUD_OFFSET_LIMIT) : 0;
      return { scale: finite(scale) ? clamp(scale, TOUCH_SCALE.min, TOUCH_SCALE.max) : 1, dx: offset(dx), dy: offset(dy) };
    }),
  };
}

export function saveTouchLayout(layout: TouchLayout) { setJSON(TOUCH_LAYOUT_KEY, layout); }

const noInsets = { left: 0, top: 0, right: 0, bottom: 0 };
function safeBounds({ width, height, insets = noInsets }: TouchViewport) {
  return { left: insets.left, top: insets.top, right: width - insets.right, bottom: height - insets.bottom };
}

export function touchBox(id: TouchControl, placement: TouchPlacement, viewport: TouchViewport): TouchBox {
  const { ax, ay, dx, dy, scale } = placement;
  const width = defaults[id].width * scale, height = defaults[id].height * scale;
  const safe = safeBounds(viewport);
  const left = ax === 'left' ? safe.left + dx : ax === 'right' ? safe.right - width - dx : (viewport.width - width) / 2 + dx;
  const top = ay === 'top' ? safe.top + dy : safe.bottom - height - dy;
  return {
    left: clamp(left, safe.left, Math.max(safe.left, safe.right - width)),
    top: clamp(top, safe.top, Math.max(safe.top, safe.bottom - height)),
    width, height,
  };
}

export function anchorTouchBox(box: TouchBox, viewport: TouchViewport, scale: number, opacity: number): TouchPlacement {
  const { left, top, width, height } = box;
  const x = left + width / 2, y = top + height / 2;
  const ax = x < viewport.width * .4 ? 'left' : x > viewport.width * .6 ? 'right' : 'center';
  const ay = y < viewport.height * .5 ? 'top' : 'bottom';
  const safe = safeBounds(viewport);
  const dx = ax === 'left' ? Math.max(0, left - safe.left) : ax === 'right' ? Math.max(0, safe.right - left - width) : x - viewport.width / 2;
  const dy = ay === 'top' ? Math.max(0, top - safe.top) : Math.max(0, safe.bottom - top - height);
  return { ax, ay, dx, dy, scale, opacity };
}

export function mirrorTouchLayout(layout: TouchLayout): TouchLayout {
  return {
    ...layout,
    controls: eachControl(id => {
      const c = layout.controls[id];
      if (c.ax === 'center') return { ...c };
      return { ...c, ax: c.ax === 'left' ? 'right' : 'left' };
    }),
  };
}

function snap(position: number, min: number, max: number) {
  // 规格未指定：优先选安全区内的网格线。没有可用网格线时贴合安全区。
  const first = Math.ceil(min / TOUCH_GRID), last = Math.floor(max / TOUCH_GRID);
  return first <= last
    ? clamp(Math.round(position / TOUCH_GRID), first, last) * TOUCH_GRID
    : clamp(position, min, Math.max(min, max));
}

export function snapTouchBox(box: TouchBox, viewport: TouchViewport): TouchBox {
  const safe = safeBounds(viewport);
  return {
    ...box,
    left: snap(box.left, safe.left, safe.right - box.width),
    top: snap(box.top, safe.top, safe.bottom - box.height),
  };
}

export type ResizeCorner = { x: -1 | 1; y: -1 | 1 };
const skew = Math.tan(-10 * Math.PI / 180);

export function resizeTouchBox(id: TouchControl, box: TouchBox, viewport: TouchViewport, corner: ResizeCorner,
  dx: number, dy: number) {
  const { width, height } = touchSize(id);
  const before = box.width / width;
  const directionX = corner.x * width + skew * corner.y * height;
  const directionY = corner.y * height;
  const requested = before + (dx * directionX + dy * directionY) / (directionX ** 2 + directionY ** 2);
  // Keep the opposite corner of the skewed pad fixed while its layout box grows.
  const leftPerScale = (corner.x < 0 ? -width : 0) + skew * corner.y * height / 2;
  const topPerScale = corner.y < 0 ? -height : 0;
  const anchorX = box.left - leftPerScale * before, anchorY = box.top - topPerScale * before;
  const safe = safeBounds(viewport);
  let min: number = TOUCH_SCALE.min, max: number = TOUCH_SCALE.max;
  const limit = (origin: number, rate: number, bound: number) => {
    if (rate > 0) max = Math.min(max, (bound - origin) / rate);
    if (rate < 0) min = Math.max(min, (bound - origin) / rate);
  };
  limit(-anchorX, -leftPerScale, -safe.left);
  limit(anchorX, leftPerScale + width, safe.right);
  limit(-anchorY, -topPerScale, -safe.top);
  limit(anchorY, topPerScale + height, safe.bottom);
  const minPercent = Math.ceil(min * 100 - 1e-8), maxPercent = Math.floor(max * 100 + 1e-8);
  if (minPercent > maxPercent) return { box, scale: before };
  const scale = clamp(Math.round(requested * 100), minPercent, maxPercent) / 100;
  return {
    box: { left: anchorX + leftPerScale * scale, top: anchorY + topPerScale * scale, width: width * scale, height: height * scale },
    scale,
  };
}
