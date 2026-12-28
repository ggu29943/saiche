import { Mesh, PerspectiveCamera, Scene } from 'three';
import { expect, test } from 'vitest';
import { skidMix } from '@/audio/sfx';
import { GRAVITY, PHYSICS_DT } from '@/config/constants';
import { CARS } from '@/data';
import { slideAngle, tyreSlide } from '@/game/tyreSlide';
import { Vehicle } from '@/physics/vehicle';
import { TyreEffects } from '@/render/tyreEffects';

function setup() {
  const car = new Vehicle(CARS.coupe);
  const scene = new Scene(), effects = new TyreEffects(scene);
  const camera = new PerspectiveCamera();
  camera.position.set(0, 2, -6);
  const smoke = scene.getObjectByName('tyre-smoke') as Mesh;
  const marks = scene.getObjectByName('tyre-marks') as Mesh;
  for (const wheel of car.wheels.slice(2)) {
    wheel.contact = true;
    wheel.normal = [0, 1, 0];
    wheel.l = [1, 0, 0];
    wheel.Fz = car.cfg.mass * GRAVITY / 4;
  }
  function run(angle: number, seconds: number) {
    const radians = angle * Math.PI / 180;
    car.vel = [20 * Math.sin(radians), 0, 20 * Math.cos(radians)];
    for (let i = 0; i < Math.round(seconds / PHYSICS_DT); i++) {
      for (const wheel of car.wheels.slice(2)) {
        wheel.vy = car.vel[0];
        wheel.contactPoint[2] += 20 * PHYSICS_DT;
      }
      effects.step(car);
    }
    effects.draw(camera);
  }
  return { car, run, effects, smoke, marks };
}

test('rear slip follows contact load, ignores air, grass and reverse, preserves straight-line braking', () => {
  const { car, run, marks, smoke } = setup();
  const wheel = car.wheels[2];
  wheel.kappa = -.95;
  run(0, .1);
  expect(skidMix(car, 20)).toEqual({ level: .7, rate: 1.1 });
  expect(smoke.visible).toBe(false);
  run(-45, .2);
  expect(slideAngle(car)).toBeCloseTo(45);
  const level = tyreSlide(wheel, car.cfg.mass, 45);
  wheel.Fz /= 4;
  expect(tyreSlide(wheel, car.cfg.mass, 45)).toBeCloseTo(level / 2);
  expect(skidMix(car, 20).level).toBeGreaterThan(.7);
  wheel.contact = false;
  car.wheels[3].surface = 'grass';
  run(-45, 7);
  expect([marks.visible, smoke.visible]).toEqual([false, false]);
  wheel.contact = true;
  car.gear = -1;
  run(-45, .2);
  expect(smoke.visible).toBe(false);
});

test('green produces a wisp, yellow leaves rubber, red increases smoke and skid intensity', () => {
  const sample = (angle: number) => {
    const { car, run, marks, smoke } = setup();
    run(angle, .6);
    return { particles: smoke.geometry.drawRange.count, rubber: marks.visible, ...skidMix(car, 20) };
  };
  const green = sample(15), yellow = sample(30), red = sample(45);
  expect([green.rubber, yellow.rubber, red.rubber]).toEqual([false, true, true]);
  expect(green.particles).toBeGreaterThan(0);
  for (const key of ['particles', 'rate', 'level'] as const) {
    expect(green[key]).toBeLessThan(yellow[key]);
    expect(yellow[key]).toBeLessThan(red[key]);
  }
});

test('a break in contact cannot bridge two locations, smoke clears before the marks, reset clears both', () => {
  const { car, effects, run, marks, smoke } = setup();
  run(35, .1);
  const count = marks.geometry.drawRange.count;
  expect(count).toBeGreaterThan(0);
  for (const w of car.wheels) w.contact = false;
  run(35, .05);
  for (const w of car.wheels) w.contact = true;
  run(35, PHYSICS_DT);
  expect(marks.geometry.drawRange.count).toBe(count);
  run(0, 1.2);
  expect([smoke.visible, marks.visible]).toEqual([false, true]);
  run(50, 12);
  for (const mesh of [smoke, marks]) {
    expect(mesh.visible).toBe(true);
    expect(mesh.geometry.drawRange.count).toBeLessThanOrEqual(mesh.geometry.index!.count);
  }
  effects.reset();
  run(0, .1);
  expect([smoke.visible, marks.visible]).toEqual([false, false]);
});
