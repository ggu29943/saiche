import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as settings from '@/game/settings';
import { getJSON, getString, setJSON, setString } from '@/game/storage';

const key = 'apex.settings.v1';
let memory: Map<string, string>;

beforeEach(() => {
  memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
  });
  settings.load();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('persists a settings patch and notifies each active listener', () => {
  const listener = vi.fn();
  const stop = settings.onChange(listener);
  const next = settings.update({ quality: 'high', volume: { master: 0.45 }, assists: { tcs: false } });
  expect(next.volume).toEqual({ master: 0.45, engine: 0.8, effects: 0.8, music: 0.8 });
  expect(listener).toHaveBeenCalledWith(next);
  stop();
  settings.save();
  expect(settings.load()).toEqual(next);
  expect(listener).toHaveBeenCalledTimes(1);
});

test('backfills nested defaults on an older save', () => {
  setJSON(key, { version: 1, camera: 'hood', assists: { abs: false }, steeringAssist: { touch: false }, paint: { coupe: 2 } });
  const saved = settings.load();
  expect(saved).toEqual({
    ...settings.DEFAULT_SETTINGS,
    camera: 'hood',
    assists: { ...settings.DEFAULT_SETTINGS.assists, abs: false },
    steeringAssist: { ...settings.DEFAULT_SETTINGS.steeringAssist, touch: false },
    paint: { ...settings.DEFAULT_SETTINGS.paint, coupe: 2 },
  });
});

test.each(['{broken', '{"version":2,"quality":"high"}', 'null'])('uses defaults for an unusable save %s', raw => {
  setString(key, raw);
  expect(settings.load()).toEqual(settings.DEFAULT_SETTINGS);
});

test('returns null for unavailable reads and warns once if writes fail', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const fail = () => { throw new Error('storage blocked'); };
  vi.stubGlobal('localStorage', { getItem: fail, setItem: fail });
  expect(getString(key)).toBeNull();
  expect(getJSON(key)).toBeNull();
  expect(settings.load()).toEqual(settings.DEFAULT_SETTINGS);
  expect(setString(key, 'saved')).toBe(false);
  expect(setJSON(key, { version: 1 })).toBe(false);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(settings.update({ showGhost: false }).showGhost).toBe(false);
});

test('drift assist is opt-in for existing saves and persists independently of ESC and TCS', () => {
  for (const driftAssist of [undefined, 'true', 1, null]) {
    setJSON(key, { version: 1, assists: { driftAssist, esc: false } });
    expect(settings.load().assists.driftAssist).toBe(false);
  }
  settings.update({ assists: { driftAssist: true } });
  expect(settings.load().assists).toMatchObject({ driftAssist: true, esc: false, tcs: true });
});

test('endless rail selection defaults to ordinary train and persists independently', () => {
  expect(settings.load().endlessRail).toBe('train');
  settings.update({endlessRail:'highSpeed'});
  expect(settings.load().endlessRail).toBe('highSpeed');
  setJSON(key,{version:1,endlessRail:'invalid'});
  expect(settings.load().endlessRail).toBe('train');
});

test('reports successful writes and rejects unserializable values without overwriting', () => {
  expect(setString(key, 'original')).toBe(true);
  expect(setJSON(key, undefined)).toBe(false);
  expect(getString(key)).toBe('original');
  expect(setJSON(key, { quality: 'low' })).toBe(true);
  expect(getJSON(key)).toEqual({ quality: 'low' });
});
