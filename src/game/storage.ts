import { STORAGE_PREFIX } from '@/config/constants';
import type { Assists, CarConfig } from '@/physics/types';
import type { TrackData } from '@/track/types';

export interface BestRecord {
  lapMs: number;
  sectorsMs: [number, number, number];
  dateIso: string;
  assists: Assists;
}

export const bestRecordKey = (trackId: TrackData['id'], carId: CarConfig['id']) =>
  STORAGE_PREFIX + 'best.v1.' + trackId + '.' + carId;

export const ownGhostKey = (trackId: TrackData['id'], carId: CarConfig['id']) =>
  STORAGE_PREFIX + 'ghost.v1.' + trackId + '.' + carId;

let warnedWrite = false;
function warnWrite() {
  if (warnedWrite) return;
  warnedWrite = true;
  console.warn('[storage] Could not save to localStorage');
}

export function getString(key: string): string | null {
  try { return localStorage.getItem(key); }
  catch { return null; }
}

export function setString(key: string, value: string) {
  try { localStorage.setItem(key, value); return true; }
  catch { warnWrite(); return false; }
}

export function getJSON<T>(key: string): T | null {
  const value = getString(key);
  if (value === null) return null;
  try { return JSON.parse(value) as T; }
  catch { return null; }
}

export function setJSON(key: string, value: unknown) {
  try {
    const encoded = JSON.stringify(value);
    return typeof encoded === 'string' && setString(key, encoded);
  } catch { warnWrite(); return false; }
}
