import type { TrackData } from '@/track/types';
import type { V3 } from '@/math/vec3';

// A lower morning sun casts light across the tarmac, keeping the original
// azimuth. The cascade, the sky dome and the baked canopy must all agree.
export function sunVector(track:TrackData): V3 {
  const [x,y,z] = track.environment.sunDirection;
  if (track.id !== 'valley' || track.endless) return [x,y,z];
  const rise = y*.50;
  const scale = 1 / Math.hypot(x,rise,z);
  return [x*scale,rise*scale,z*scale];
}
