import { expect, test } from 'vitest';
import { PHYSICS_DT, GRAVITY } from '@/config/constants';
import { CAR_IDS, CARS } from '@/data';
import { length, sub } from '@/math/vec3';
import { mulberry32 } from '@/math/rng';
import type { GroundFn, DriveInput } from '@/physics/types';
import { Vehicle } from '@/physics/vehicle';

const idle: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0, shift: 0,
  assists: { abs: true, tcs: true, esc: false, autoGear: true } };
const accelerationRange = { hatch: [5.6, 6.6], coupe: [4.1, 5.1], rally: [4.3, 5.2] };

test.each(CAR_IDS)('%s settles, accelerates to 100 and brakes to rest', id => {
  const car = new Vehicle(CARS[id]);
  for (let k = 0; k < 480; k++) car.step(idle);
  const load = car.wheels.reduce((sum, w) => sum + w.Fz, 0);
  expect(Math.abs(load / (car.cfg.mass * GRAVITY) - 1)).toBeLessThan(0.01);
  expect(length(car.vel)).toBeLessThan(0.01);

  let elapsed = 0;
  while (car.speedKmh() < 100 && elapsed < 15) {
    car.step({ ...idle, throttle: 1 });
    elapsed += PHYSICS_DT;
  }
  expect(elapsed).toBeGreaterThanOrEqual(accelerationRange[id][0]);
  expect(elapsed).toBeLessThanOrEqual(accelerationRange[id][1]);
  const braking = { ...idle, brake: 1 };
  let steps = 0;
  while (car.speedKmh() > 100 && steps++ < 2400) car.step(braking);
  const start = [...car.pos] as typeof car.pos;
  while (car.speedKmh() > 0.1 && steps++ < 2400) car.step(braking);
  expect(steps).toBeLessThan(2400);
  const distance = length(sub(car.pos, start));
  expect(distance).toBeGreaterThanOrEqual(31);
  expect(distance).toBeLessThanOrEqual(44);
});

test.each(CAR_IDS)('%s holds a 12% slope facing across and uphill', id => {
  const angle = Math.atan(0.12);
  const slope: GroundFn = x => ({ height: x * 0.12, normal: [-Math.sin(angle), Math.cos(angle), 0], surface: 'asphalt' });
  const car = new Vehicle(CARS[id], slope);
  for (const yaw of [0, Math.PI / 2]) {
    car.reset([0, 0, 0], yaw);
    for (let i = 0; i < 2400; i++) car.step({ ...idle, handbrake: 1 });
    expect(length(car.vel)).toBeLessThan(0.01);
  }
});

test.each(CAR_IDS)('%s stays finite under three seeds of random inputs for 60 seconds', id => {
  const car = new Vehicle(CARS[id]);
  for (const seed of [0, 1, 2]) {
    car.reset([0, 0, 0], 0);
    const random = mulberry32(seed);
    let steer = 0, throttle = 0, brake = 0;
    for (let i = 0; i < 14400; i++) {
      if (i % 60 === 0) {
        steer = 2 * random() - 1;
        throttle = random();
        brake = random() < 0.3 ? random() : 0;
      }
      car.step({ steer, throttle, brake, shift: 0, handbrake: random() < 0.01 ? 1 : 0,
        assists: { abs: random() < 0.5, tcs: random() < 0.5, esc: random() < 0.5, autoGear: true } });
      const values = [...car.pos, ...car.vel, ...car.angvel, ...car.q];
      if (!values.every(Number.isFinite) || length(car.angvel) >= 50) {
        throw new Error(JSON.stringify({ id, seed, step: i, values }));
      }
    }
  }
});

test('switching manual neutral to automatic engages drive instead of staying in N', () => {
  const car = new Vehicle(CARS.hatch);
  const manual = { ...idle, assists: { ...idle.assists, autoGear: false } };
  for (let i = 0; i < 480; i++) car.step(manual);
  car.step({ ...manual, shift: -1 });
  expect(car.gear).toBe(0);
  for (let i = 0; i < 720; i++) car.step({ ...idle, throttle: 1 });
  expect(car.gear).toBeGreaterThan(0);
  expect(car.speedKmh()).toBeGreaterThan(5);
});

test('automatic mode selects an appropriate ratio when engaging drive at speed', () => {
  const car = new Vehicle(CARS.hatch);
  car.gear = 0;
  car.vel = [0, 0, 36];
  for (const wheel of car.wheels) wheel.omega = 36 / car.cfg.wheel.radius;
  const wheelRpm = 36 / car.cfg.wheel.radius * 60 / (2 * Math.PI);
  const suitable = car.cfg.gearbox.ratios.findIndex(r => wheelRpm * r * car.cfg.gearbox.final <= car.cfg.gearbox.autoUpRpm);
  car.step(idle);
  expect(car.gear).toBe(suitable < 0 ? car.cfg.gearbox.ratios.length : suitable + 1);
  expect(car.gear).toBeGreaterThan(1);
});

test('TCS and ABS act on reverse spin and lockup rather than only forward slip', () => {
  const car = new Vehicle(CARS.hatch);
  const manual = { ...idle, assists: { ...idle.assists, autoGear: false } };
  for (let i = 0; i < 480; i++) car.step(manual);
  car.gear = -1;
  car.vel = [0, 0, -10];
  for (const wheel of car.wheels) {
    wheel.omega = -20 / car.cfg.wheel.radius;
    wheel.kappa = -1.2;
  }
  car.step({ ...manual, throttle: 1 });
  expect(car.tcsScale).toBeLessThan(1);

  car.vel = [0, 0, -10];
  for (const wheel of car.wheels) {
    wheel.omega = 0;
    wheel.kappa = 1.2;
  }
  car.step({ ...manual, brake: 1 });
  expect(car.wheels.every(wheel => wheel.absScale < 1)).toBe(true);
});
