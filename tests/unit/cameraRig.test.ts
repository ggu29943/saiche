import { expect, test } from 'vitest';
import { PerspectiveCamera } from 'three';
import { CARS, TRACKS } from '@/data';
import { flatGround } from '@/physics/surfaces';
import { Vehicle } from '@/physics/vehicle';
import { CameraRig } from '@/render/cameraRig';
import { CarView } from '@/render/carView';
import { buildPlaceholderCar } from '@/render/placeholderCar';
import { Track } from '@/track/track';

test('adds chase-camera impact shake and lets it decay without displacing the chase path', () => {
  const track = new Track(TRACKS.valley), vehicle = new Vehicle(CARS.hatch, flatGround);
  const car = new CarView(CARS.hatch, buildPlaceholderCar(CARS.hatch), 'valley');
  car.carRoot.position.set(0, 20, 0);
  const moving = new PerspectiveCamera(), steady = new PerspectiveCamera();
  const a = new CameraRig(moving, track, () => 0), b = new CameraRig(steady, track, () => 0);
  a.update(.02, car, vehicle, 8000);
  b.update(.02, car, vehicle, 8000, true);
  expect(moving.position.distanceTo(steady.position)).toBeGreaterThan(.01);
  expect(moving.position.distanceTo(steady.position)).toBeLessThanOrEqual(.12 * Math.SQRT2);
  for (let i = 0; i < 100; i++) {
    a.update(.02, car, vehicle);
    b.update(.02, car, vehicle, 0, true);
  }
  expect(moving.position.distanceTo(steady.position)).toBeLessThan(1e-6);
  a.mode = b.mode = 'hood';
  a.update(.02, car, vehicle, 8000);
  b.update(.02, car, vehicle, 0);
  expect(moving.position.equals(steady.position)).toBe(true);
  expect(moving.fov).toBe(72);
});

test('interpolates speed FOV for the two chase cameras', () => {
  const track = new Track(TRACKS.valley), vehicle = new Vehicle(CARS.hatch, flatGround);
  const car = new CarView(CARS.hatch, buildPlaceholderCar(CARS.hatch), 'valley');
  const camera = new PerspectiveCamera(), rig = new CameraRig(camera, track, () => 0);
  rig.update(.02, car, vehicle, 0, true);
  expect(camera.fov).toBe(62);
  vehicle.vel[2] = 300 / 3.6;
  rig.update(.25, car, vehicle, 0, true);
  expect(camera.fov).toBeCloseTo(62 + 10 * (1 - Math.exp(-1)));
  rig.mode = 'chaseFar';
  rig.reset();
  rig.update(.02, car, vehicle, 0, true);
  expect(camera.fov).toBe(66);
});

test('free-camera orbit is optional, wraps a full turn, clamps pitch and resets behind the car', () => {
  const track = new Track(TRACKS.valley), vehicle = new Vehicle(CARS.hatch, flatGround);
  const car = new CarView(CARS.hatch, buildPlaceholderCar(CARS.hatch), 'valley');
  car.carRoot.position.set(0, 20, 0);
  const camera = new PerspectiveCamera(), rig = new CameraRig(camera, track, () => 0);
  for(const mode of ['chaseFar','hood','bumper','free'] as const){rig.cycle();expect(rig.mode).toBe(mode);}
  rig.update(0,car,vehicle);
  const initial = camera.position.clone();
  expect(initial.z).toBeLessThan(-5);
  rig.orbit(Math.PI/.008,0);
  rig.update(0,car,vehicle);
  expect(camera.position.z).toBeGreaterThan(5);
  rig.orbit(Math.PI/.008,0);
  rig.update(0,car,vehicle);
  expect(camera.position.distanceTo(initial)).toBeLessThan(1e-8);
  rig.orbit(0,-100000);
  rig.update(0,car,vehicle);
  expect(camera.position.y).toBeGreaterThan(26);
  expect(camera.position.z).toBeLessThan(0);
  expect(camera.position.z).toBeGreaterThan(-1);
  rig.orbit(0,200000);
  rig.update(0,car,vehicle);
  expect(camera.position.y).toBeGreaterThan(20.4);
  expect(camera.position.y).toBeLessThan(21);
  rig.reset();rig.update(0,car,vehicle);
  expect(camera.position.distanceTo(initial)).toBeLessThan(1e-8);
  rig.cycle();expect(rig.mode).toBe('chase');
  rig.update(0,car,vehicle);
  expect(camera.fov).toBe(62);
});
