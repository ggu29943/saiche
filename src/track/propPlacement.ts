import { pmod } from '@/math/scalar';
import type { Track, TrackData } from './track';

const radians = Math.PI / 180;
const dimensions = new Map([
  ['grandstand', { halfLength: 14.90, halfDepth: 5.85 }],
]);

export function propPose(track: Track, prop: TrackData['props'][number]) {
  const index = pmod(Math.round(('s' in prop ? prop.s : track.data.startS) / track.step), track.count);
  if (!('s' in prop)) return { index, x: prop.x, z: prop.z, yaw: prop.yawDeg * radians };
  const pos = track.pos[index], left = track.left[index], tan = track.tan[index];
  return {
    index,
    x: pos[0] + prop.d * left[0],
    z: pos[2] + prop.d * left[2],
    yaw: Math.atan2(tan[0], tan[2]) + prop.yawOffsetDeg * radians,
  };
}

export interface PropFootprint {
  x: number; z: number; cosYaw: number; sinYaw: number;
  halfLength: number; halfDepth: number;
}

export function propFootprints(track: Track): PropFootprint[] {
  const footprints: PropFootprint[] = [];
  for (const prop of track.data.props) {
    const size = dimensions.get(prop.model);
    if (!size) continue;
    const { x, z, yaw } = propPose(track, prop);
    footprints.push({ x, z, cosYaw: Math.cos(yaw), sinYaw: Math.sin(yaw), ...size });
  }
  return footprints;
}

export function insideFootprints(footprints: readonly PropFootprint[], x: number, z: number, margin: number) {
  for (const box of footprints) {
    // Invert the model's Y rotation to test the padded rectangle in local X/Z.
    const dx = x - box.x, dz = z - box.z;
    if (Math.abs(dx * box.cosYaw - dz * box.sinYaw) <= box.halfLength + margin &&
        Math.abs(dx * box.sinYaw + dz * box.cosYaw) <= box.halfDepth + margin) return true;
  }
  return false;
}
