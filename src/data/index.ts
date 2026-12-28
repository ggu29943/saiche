import hatch from './cars/hatch.json'; import coupe from './cars/coupe.json'; import rally from './cars/rally.json';
import valley from './tracks/valley.json'; import coast from './tracks/coast.json';
import type { CarConfig } from '@/physics/types'; import type { TrackData } from '@/track/types';
export const CARS: Record<CarConfig['id'], CarConfig> = { hatch: hatch as unknown as CarConfig, coupe: coupe as unknown as CarConfig, rally: rally as unknown as CarConfig };
export const TRACKS: Record<TrackData['id'], TrackData> = { valley: valley as unknown as TrackData, coast: coast as unknown as TrackData };
export const CAR_IDS = ['hatch', 'coupe', 'rally'] as const;
export const TRACK_IDS = ['valley', 'coast'] as const;

export const SOLO_TRACK_IDS = [...TRACK_IDS, 'endless'] as const;
export type SoloTrackId = typeof SOLO_TRACK_IDS[number];
export const ENDLESS_TRACK: TrackData = {
  ...TRACKS.valley, endless: true, name: '无尽山海公路',
  description: '没有终点的直道。山林、河水与并行铁路相伴，自由驾驶，时间可调。',
  startS: 0, spawnBehindStart: 0, runoffWidth: 3,
  barrier: { type: 'guardrail', height: 0.8 }, props: [], runoffOverrides: [],
  environment: { ...TRACKS.valley.environment, sea: null, fogNear: 500, fogFar: 1750 },
  controlPoints: [{ x: 0, y: 0, z: 0, halfWidth: 7, bankDeg: 0 }, { x: 0, y: 0, z: 1000, halfWidth: 7, bankDeg: 0 }],
};
export function trackData(id: SoloTrackId): TrackData { return id === 'endless' ? ENDLESS_TRACK : TRACKS[id]; }
