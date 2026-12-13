import { expect, test } from 'vitest';
import { PHYSICS_DT } from '@/config/constants';
import { CARS, TRACKS } from '@/data';
import { gridPose } from '@/game/onlineRace';
import { qFromYaw } from '@/math/quat';
import { carContact, resolveCarContact, type KinematicCar } from '@/physics/carCollision';
import { Vehicle } from '@/physics/vehicle';
import { PhysicsWorld } from '@/physics/world';
import { Track } from '@/track/track';

const car = (x: number, z: number, yaw = 0): KinematicCar => ({
  pos: [x, CARS.hatch.cgHeight, z], q: qFromYaw(yaw), vel: [0, 0, 0],
});

test.each([
  ['head-on', car(0, 4, Math.PI), .2, 0, -1],
  ['sideswipe', car(-1.7, .6), .1, 1, 0],
  ['angled corner', car(2.1, 2.1, -Math.PI / 4), .9 - 1.2 * Math.SQRT1_2, -Math.SQRT1_2, -Math.SQRT1_2],
] as const)('%s: minimum overlap and outward unit normal', (_, other, depth, x, z) => {
  const local = car(0, 0);
  const hit = carContact(local, other)!;
  expect(hit.penetration).toBeCloseTo(depth, 8);
  expect(hit.normal[0]).toBeCloseTo(x, 8);
  expect(hit.normal[1]).toBeCloseTo(0, 8);
  expect(hit.normal[2]).toBeCloseTo(z, 8);
  const reverse = carContact(other, local)!;
  expect(reverse.penetration).toBeCloseTo(depth, 8);
  reverse.normal.forEach((v, i) => expect(v).toBeCloseTo(-hit.normal[i], 8));
});

test('separated, just touching and vertically separated cars do not collide', () => {
  expect(carContact(car(0, 0), car(1.8, 0))).toBeNull();
  expect(carContact(car(0, 0), car(2.2, 2.2, -Math.PI / 4))).toBeNull();
  const higher = car(0, 0);
  higher.pos[1] += 1;
  expect(carContact(car(0, 0), higher)).toBeNull();
});

test('a 20 m/s impact stops the local car without tunnelling or changing the remote', () => {
  const vehicle = new Vehicle(CARS.hatch);
  vehicle.vel = [0, 0, 20];
  for (const wheel of vehicle.wheels) wheel.omega = 20 / vehicle.cfg.wheel.radius;
  const world = new PhysicsWorld(vehicle);
  const target = car(0, 7);
  const original = structuredClone(target);
  const controls = () => ({ throttle: 0, brake: 0, steer: 0, shift: 0 as const, handbrake: 0,
    assists: { abs: true, tcs: true, esc: true, autoGear: true } });
  let speedAfterHit: number | undefined;
  for (let i = 0; i < 120; i++) {
    world.advance(PHYSICS_DT, controls, () => {}, v => resolveCarContact(v, target));
    if (world.lastImpact > 0) speedAfterHit ??= vehicle.vel[2];
    expect(vehicle.pos[2]).toBeLessThan(3);
    expect(carContact(vehicle, target)?.penetration ?? 0).toBeLessThan(1e-7);
  }
  expect(world.lastImpact).toBeGreaterThan(10000);
  expect(Math.abs(speedAfterHit!)).toBeLessThan(4);
  expect(speedAfterHit).toBeLessThan(0);
  expect(Math.abs(vehicle.vel[0])).toBeLessThan(.01);
  expect(target).toEqual(original);
});

test('a moving opponent can push a stationary car but a separating car gets no impulse', () => {
  const vehicle = new Vehicle(CARS.hatch);
  const other = car(-1.79, 0);
  other.vel = [6, 0, 0];
  expect(resolveCarContact(vehicle, other)).toBeGreaterThan(0);
  expect(vehicle.vel[0]).toBeGreaterThan(4);
  expect(vehicle.pos[0]).toBeGreaterThan(0);
  other.pos[0] += .01;
  other.vel[0] = -6;
  expect(resolveCarContact(vehicle, other)).toBe(0);
});

test.each(['valley', 'coast'] as const)('%s: all 28 pairs on the eight-car grid are clear', id => {
  const track = new Track(TRACKS[id]);
  const poses = Array.from({ length: 8 }, (_, slot) => {
    const { pos, yaw } = gridPose(track, slot);
    return { pos, q: qFromYaw(yaw) };
  });
  for (let i = 0; i < poses.length; i++) for (let j = 0; j < i; j++) {
    expect(carContact(poses[i], poses[j]), `slots ${i} and ${j}`).toBeNull();
  }
});
