import { PerspectiveCamera } from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CARS, TRACKS } from '@/data';
import { DriveScene } from '@/game/driveScene';
import type { RaceScene } from '@/game/raceScene';
import type { InputManager } from '@/input/inputManager';
import { resetToTrack } from '@/physics/reset';
import { Vehicle } from '@/physics/vehicle';
import { PhysicsWorld } from '@/physics/world';
import { CameraRig } from '@/render/cameraRig';
import { CarView } from '@/render/carView';
import type { RaceRenderer } from '@/render/renderer';
import { Track } from '@/track/track';

afterEach(() => vi.unstubAllGlobals());

test('a stalled frame follows the interpolated vehicle clock, including fractional physics steps', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const track = new Track(TRACKS.valley);
  const vehicle = new Vehicle(CARS.rally, track.query);
  resetToTrack(vehicle, track, track.data.startS - 6);
  const world = new PhysicsWorld(vehicle);
  const cameraRig = new CameraRig(new PerspectiveCamera(), track, () => -100);
  const level = { track, vehicle, world, cameraRig, carView: new CarView(CARS.rally),
    environment: { update() {} } } as unknown as RaceScene;
  const input = { setEnabled() {}, poll() {}, consumeEvents: () => [], intent: () => ({ device: 'touch' }) } as unknown as InputManager;
  const drive = new DriveScene({ camera: new PerspectiveCamera(), draw() {} } as unknown as RaceRenderer, level, input);
  drive.override = { steer: 0, throttle: 1, brake: 0, handbrake: 0 };
  const update = vi.spyOn(cameraRig, 'update');
  drive.draw(.018);
  expect(update.mock.lastCall![0]).toBeCloseTo(.018, 8);
  const remainder = world.accumulator;
  expect(remainder).toBeGreaterThan(0);
  expect(drive.draw(.1)).toBe(12);
  expect(update.mock.lastCall![0]).toBeCloseTo(.05 - remainder, 8);
  drive.draw(.002);
  expect(update.mock.lastCall![0]).toBeCloseTo(.002, 8);
});

test.each(['chase', 'chaseFar'] as const)('%s keeps the same distance at 144 km/h across uneven frames', mode => {
  const track = new Track(TRACKS.valley);
  const vehicle = new Vehicle(CARS.rally);
  const car = new CarView(CARS.rally);
  const camera = new PerspectiveCamera();
  const rig = new CameraRig(camera, track, () => -100);
  rig.mode = mode;
  vehicle.vel[2] = 40;
  car.carRoot.position.set(0, 100, 0);
  const step = (dt: number) => {
    car.carRoot.position.z += 40 * dt;
    rig.update(dt, car, vehicle, 0, true);
    return car.carRoot.position.z - camera.position.z;
  };
  for (let i = 0; i < 120; i++) step(1 / 60);
  const distance = step(1 / 60);
  expect(distance).toBeCloseTo((mode === 'chase' ? 5.6 : 7.6) + 40 / 60 / Math.expm1(12 / 60), 5);
  for (const dt of [1 / 20, 1 / 60, 1 / 90, 1 / 120, .028, .047, 0, 1 / 30]) {
    expect(step(dt)).toBeCloseTo(distance, 5);
  }
  rig.reset();
  car.carRoot.position.z = -100;
  expect(step(0)).toBeCloseTo(mode === 'chase' ? 5.6 : 7.6, 6);
});
