import { GRAVITY } from '@/config/constants';
import { qRot } from '@/math/quat';
import { clamp, wrapAngle } from '@/math/scalar';
import { dot } from '@/math/vec3';
import type { DriveInput } from '@/physics/types';
import type { Vehicle } from '@/physics/vehicle';
import type { Track } from '@/track/track';
import type { ChaseFraming } from '@/render/cameraRig';

export interface DemoDrive {
  spawnS: number;
  framing: ChaseFraming;
}

const assists = { abs: true, tcs: true, esc: true, autoGear: true };

// §11.1.1. Use the racing physics and look ahead along the sampled centreline.
export function menuDriveInput(track: Track, vehicle: Vehicle): DriveInput {
  const [x, , z] = vehicle.pos;
  const projection = track.project(x, z);
  if (!projection) return { steer: 0, throttle: 0, brake: 0, handbrake: 1, shift: 0, assists };

  let curvature = 1e-4;
  for (let j = 0; j < 40; j++) {
    curvature = Math.max(curvature, Math.abs(track.curv[(projection.a + j) % track.count]));
  }
  const targetSpeed = Math.min(38, Math.sqrt(.75 * GRAVITY / curvature));
  const forward = qRot(vehicle.q, [0, 0, 1]);
  const speed = dot(vehicle.vel, forward);
  const aim = track.tan[(projection.a + Math.trunc(8 / track.step)) % track.count];
  const headingError = wrapAngle(Math.atan2(aim[0], aim[2]) - Math.atan2(forward[0], forward[2]));
  return {
    steer: clamp(-.08 * projection.d + 1.2 * headingError, -1, 1),
    throttle: clamp((targetSpeed - speed) * .5, 0, 1),
    brake: clamp((speed - targetSpeed) * .3, 0, 1),
    handbrake: 0, shift: 0, assists,
  };
}
