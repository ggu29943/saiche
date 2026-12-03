import { expect, test } from 'vitest';
import { GRAVITY, PHYSICS_DT } from '@/config/constants';
import { CARS, TRACKS } from '@/data';
import { qRot } from '@/math/quat';
import { clamp, wrapAngle } from '@/math/scalar';
import { dot } from '@/math/vec3';
import { resolveBarriers, resolveBodyGround } from '@/physics/collision';
import { resetToTrack } from '@/physics/reset';
import { Vehicle } from '@/physics/vehicle';
import { Track } from '@/track/track';

const steps = 24000;
const assists = { abs: true, tcs: true, esc: true, autoGear: true };

test.each([
  ['valley', 'hatch'],
  ['valley', 'coupe'],
  ['coast', 'rally'],
] as const)('%s/%s drives 100 seconds within the physics budget', (trackId, carId) => {
  const track = new Track(TRACKS[trackId]);
  const vehicle = new Vehicle(CARS[carId], track.query);
  resetToTrack(vehicle, track, track.data.startS - 6);

  let previousS = track.project(vehicle.pos[0], vehicle.pos[2])!.s;
  let lapDist = -6;
  let maxPen = 0;
  const started = performance.now();
  for (let step = 0; step < steps; step++) {
    const projection = track.project(vehicle.pos[0], vehicle.pos[2]);
    if (!projection) throw new Error(`Lost track projection at step ${step}`);

    let curvature = 1e-4;
    for (let j = 0; j < 40; j++) {
      curvature = Math.max(curvature, Math.abs(track.curv[(projection.a + j) % track.count]));
    }
    const radius = 1 / curvature;
    const targetSpeed = Math.min(45, Math.sqrt(.75 * GRAVITY * radius));
    const forward = qRot(vehicle.q, [0, 0, 1]);
    const speed = dot(vehicle.vel, forward);
    const aim = track.tan[(projection.a + Math.trunc(8 / track.step)) % track.count];
    const headingError = wrapAngle(Math.atan2(aim[0], aim[2]) - Math.atan2(forward[0], forward[2]));
    vehicle.step({
      steer: clamp(-.08 * projection.d + 1.2 * headingError, -1, 1),
      throttle: clamp((targetSpeed - speed) * .5, 0, 1),
      brake: clamp((speed - targetSpeed) * .3, 0, 1),
      handbrake: 0, shift: 0, assists,
    }, PHYSICS_DT);
    const contact = resolveBarriers(vehicle, track);
    resolveBodyGround(vehicle, track.query);
    maxPen = Math.max(maxPen, contact.maxPen);

    const next = track.project(vehicle.pos[0], vehicle.pos[2]);
    if (next) {
      let advance = next.s - previousS;
      if (advance > track.length / 2) advance -= track.length;
      if (advance < -track.length / 2) advance += track.length;
      previousS = next.s;
      lapDist += advance;
    }
    if (!vehicle.pos.every(Number.isFinite) || !vehicle.vel.every(Number.isFinite) ||
        !vehicle.q.every(Number.isFinite) || !vehicle.angvel.every(Number.isFinite) ||
        !Number.isFinite(vehicle.rpm) || !vehicle.wheels.every(wheel => Number.isFinite(wheel.omega))) {
      throw new Error(`Non-finite vehicle state at step ${step}`);
    }
  }
  const averageMs = (performance.now() - started) / steps;
  console.log(`${trackId}/${carId}: ${lapDist.toFixed(1)} m, maxPen ${maxPen.toFixed(3)} m, ${averageMs.toFixed(3)} ms/step`);
  expect(lapDist).toBeGreaterThanOrEqual(2000);
  expect(maxPen).toBeLessThan(.3);
  expect(averageMs).toBeLessThan(.15);
});
