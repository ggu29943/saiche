import { STORAGE_PREFIX } from '@/config/constants';
import { clamp } from '@/math/scalar';
import type { Assists } from '@/physics/types';
import { getJSON, setJSON } from './storage';
export type QualityLevel = 'auto' | 'low' | 'medium' | 'high';
import type { CameraMode } from '@/render/cameraRig';
export type { CameraMode } from '@/render/cameraRig';
export type EndlessRail = 'train' | 'highSpeed';
export interface Settings {
  version: 1;
  quality: QualityLevel;
  assists: Assists & { driftAssist: boolean };
  steeringAssist: { keyboard: boolean; gamepad: boolean; touch: boolean };
  camera: CameraMode;
  showGhost: boolean;
  endlessRail: EndlessRail;
  volume: { master: number; engine: number; effects: number; music: number };   // 0..1
  paint: Record<'hatch' | 'coupe' | 'rally', number>;           // 选中涂装在 paints 数组里的下标
}
export const DEFAULT_SETTINGS: Settings = {
  version: 1, quality: 'auto',
  assists: { abs: true, tcs: true, esc: true, autoGear: true, driftAssist: false },
  steeringAssist: { keyboard: true, gamepad: false, touch: true },
  camera: 'chase', showGhost: true, endlessRail: 'train',
  volume: { master: 0.8, engine: 0.8, effects: 0.8, music: 0.8 },
  paint: { hatch: 0, coupe: 0, rally: 0 },
};

export type SettingsPatch = {
  [K in Exclude<keyof Settings, 'version'>]?: Settings[K] extends object ? Partial<Settings[K]> : Settings[K];
};

const key = STORAGE_PREFIX + 'settings.v1';
const qualities: readonly QualityLevel[] = ['auto', 'low', 'medium', 'high'];
const cameras: readonly CameraMode[] = ['chase', 'chaseFar', 'hood', 'bumper', 'free'];
const rails: readonly EndlessRail[] = ['train','highSpeed'];
const listeners = new Set<(next: Settings) => void>();
let current = structuredClone(DEFAULT_SETTINGS);

function object(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function mergeGroup<T extends Record<keyof T, boolean | number>>(
  base: T, value: unknown, normalize = (next: number, _fallback: number) => next,
): T {
  const next = { ...base };
  const fields = object(value);
  for (const key of Object.keys(base) as (keyof T & string)[]) {
    const change = fields[key], previous = base[key];
    if (typeof previous === 'boolean' && typeof change === 'boolean') next[key] = change as T[typeof key];
    if (typeof previous === 'number' && typeof change === 'number' && Number.isFinite(change)) {
      next[key] = normalize(change, previous) as T[typeof key];
    }
  }
  return next;
}

function choice<T extends string>(value: unknown, options: readonly T[], fallback: T) {
  return options.find(option => option === value) ?? fallback;
}

function merge(base: Settings, fields: Record<string, unknown>): Settings {
  return {
    version: 1,
    quality: choice(fields.quality, qualities, base.quality),
    assists: mergeGroup(base.assists, fields.assists),
    steeringAssist: mergeGroup(base.steeringAssist, fields.steeringAssist),
    camera: choice(fields.camera, cameras, base.camera),
    endlessRail: choice(fields.endlessRail, rails, base.endlessRail),
    showGhost: typeof fields.showGhost === 'boolean' ? fields.showGhost : base.showGhost,
    volume: mergeGroup(base.volume, fields.volume, next => clamp(next, 0, 1)),
    paint: mergeGroup(base.paint, fields.paint, (next, fallback) => Number.isSafeInteger(next) && next >= 0 ? next : fallback),
  };
}

export function get() { return current; }

export function load() {
  const stored = object(getJSON<unknown>(key));
  current = merge(DEFAULT_SETTINGS, stored.version === 1 ? stored : {});
  listeners.forEach(listener => listener(current));
  return current;
}

export function save() { setJSON(key, current); }

export function update(patch: SettingsPatch) {
  current = merge(current, patch);
  save();
  listeners.forEach(listener => listener(current));
  return current;
}

export function onChange(listener: (next: Settings) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
