import { expect, test } from 'vitest';
import { PHYSICS_DT as dt } from '@/config/constants';
import { CAR_IDS, CARS } from '@/data';
import { DriftAssist, driftDeceleration } from '@/input/driftAssist';
import { KeyboardInput } from '@/input/keyboard';
import { InputSmoothing } from '@/input/smoothing';
import { steeringAssist } from '@/input/steeringAssist';
import { TouchInput } from '@/input/touch';
import { qFromYaw } from '@/math/quat';
import { length } from '@/math/vec3';
import type { CarConfig, DriveInput } from '@/physics/types';
import { Vehicle } from '@/physics/vehicle';

const assists = { abs: true, tcs: true, esc: true, autoGear: true };
const idle: DriveInput = { steer: 0, handbrake: 0, brake: 0, throttle: 0, assists, shift: 0 };
const start = { ...idle, steer: .3, handbrake: 1 };

function settled(id: CarConfig['id'] = 'coupe') {
  const car = new Vehicle(CARS[id]);
  for (let i = 0; i < 240; i++) car.step(idle);
  return car;
}

test('drag increases with absolute angle, continuously through both color changes and capped at 60°', () => {
  for (const deg of [0, 5, 19.99, 20, 20.01, 39.99, 40, 40.01, 60, 85]) {
    expect(driftDeceleration(deg)).toBeCloseTo(4 * (Math.min(deg, 60) / 60) ** 2, 10);
    expect(driftDeceleration(-deg)).toBe(driftDeceleration(deg));
  }
});

test('drift measures heading relative to travel, even off the world axes, without converting vertical speed into slip', () => {
  const car = settled();
  car.q = qFromYaw(Math.PI / 2);
  car.vel = [15, 5, 15];
  car.angvel = [0, 1.5, 0];
  const assist = new DriftAssist();
  const cmd = assist.step(car, start, 1);
  expect(assist.angleDeg).toBeCloseTo(45, 5);
  expect(cmd.drift?.deceleration).toBeCloseTo(2.25, 5);
  expect(cmd.drift!.yawTorque).toBeGreaterThan(0);
  expect(cmd.throttle).toBe(0);
  expect(cmd.assists.esc).toBe(false);
  expect(start.assists).toEqual({ abs: true, tcs: true, esc: true, autoGear: true });
  car.angvel[1] = -1;
  expect(assist.step(car, idle, 0).drift?.yawTorque).toBe(0);
});

test('the stabilising moment falls with front grip and disappears with locked or unloaded front wheels', () => {
  const car = settled();
  car.q = qFromYaw(0);
  car.vel = [-15, 0, 15];
  car.angvel = [0, 1.5, 0];
  const front = car.wheels.slice(0, 2);
  const torque = () => new DriftAssist().step(car, start, 1).drift!.yawTorque;
  const dry = torque();
  expect(dry).toBeGreaterThan(0);
  for (const w of front) w.surface = 'grass';
  expect(torque()).toBeLessThan(dry);
  for (const w of front) { w.surface = 'asphalt'; w.kappa = -.6; }
  expect(torque()).toBeLessThan(dry);
  for (const w of front) w.kappa = -1;
  expect(torque()).toBe(0);
  for (const w of front) { w.kappa = 0; w.contact = false; }
  expect(torque()).toBe(0);
});

test('requires a fresh handbrake tap, steer, ground contact and 35 km/h of forward speed', () => {
  const car = settled();
  const assist = new DriftAssist();
  for (const [speed, steer, gear] of [[34.99, 1, 1], [80, 0, 1], [-50, 1, -1], [50, 1, -1], [50, 1, 0]]) {
    car.vel[2] = speed / 3.6;
    car.gear = gear;
    expect(assist.step(car, start, steer)).toBe(start);
    expect(assist.active).toBe(false);
    assist.step(car, idle, 0);
  }
  car.gear = 1;
  for (const w of car.wheels) w.contact = false;
  expect(assist.step(car, start, 1)).toBe(start);
  for (const w of car.wheels) w.contact = true;
  expect(assist.step(car, start, 1)).toBe(start);
  expect(assist.step(car, idle, 1)).toBe(idle);
  // 消除悬挂静置产生的微小俯仰，保证沿车头方向的分量恰好为阈值。
  car.q = qFromYaw(0);
  car.vel = [0, 0, 35 / 3.6];
  expect(assist.step(car, start, 1).drift).toBeDefined();
  car.vel[2] = 19.99 / 3.6;
  expect(assist.step(car, idle, 1)).toBe(idle);
  expect(assist.active).toBe(false);
});

test('a short countersteer starts recovery, centering the wheel alone does not', () => {
  const car = settled();
  car.q = qFromYaw(0);
  car.vel = [-6, 0, 18];
  car.angvel = [0, 1, 0];
  const assist = new DriftAssist();
  assist.step(car, start, 1);
  const coast = assist.step(car, idle, 0);
  expect(coast.drift?.yawTorque).toBe(0);
  expect(coast.assists.tcs).toBe(false);
  // 反打刚开始时平滑后的方向仍可能朝弯内。松开方向后继续收漂，直至车身回正。
  const counter = assist.step(car, start, -1);
  expect(counter.handbrake).toBe(0);
  expect(counter.assists.tcs).toBe(true);
  expect(counter.drift!.yawTorque).toBeGreaterThan(0);
  expect(assist.step(car, idle, 0).drift!.yawTorque).toBeGreaterThan(0);
  car.vel = [0, 0, 18];
  expect(assist.step(car, idle, 0)).toBe(idle);
  expect(assist.active).toBe(false);
});

test('a space tap survives keyup exactly once, but does not survive loss of focus', () => {
  const target = new EventTarget();
  const keyboard = new KeyboardInput(target as Window);
  const space = (type: string, repeat = false) =>
    target.dispatchEvent(Object.assign(new Event(type), { code: 'Space', repeat }));
  space('keydown');
  space('keydown', true);
  space('keyup');
  expect(keyboard.intent().handbrake).toBe(0);
  expect(keyboard.consumeEvents()).toEqual(['handbrake']);
  expect(keyboard.consumeEvents()).toEqual([]);
  space('keydown');
  target.dispatchEvent(new Event('blur'));
  expect(keyboard.consumeEvents()).toEqual([]);
  expect(keyboard.intent().handbrake).toBe(0);
  keyboard.dispose();
});

test('touch taps entirely between frames survive once, but cancellation and reset discard them', () => {
  const touch = new TouchInput();
  const car = settled();
  car.vel[2] = 20;
  const assist = new DriftAssist();
  for (const cancelled of [true, false]) {
    touch.press('handbrake', 8);
    touch.release(8, cancelled);
    expect(touch.intent().handbrake).toBe(0);
    const events = touch.consumeEvents();
    expect(events).toEqual(cancelled ? [] : ['handbrake']);
    expect(touch.consumeEvents()).toEqual([]);
    if (events.includes('handbrake')) assist.tap();
    expect(assist.step(car, idle, 1).handbrake).toBe(Number(!cancelled));
  }
  assist.tap();
  assist.reset();
  expect(assist.step(car, idle, 1)).toBe(idle);
  expect(assist.angleDeg).toBe(0);
});

// 同一套双指操作：75 km/h 入弯，松油点手刹、补油，1.6 秒后短暂反打再回中。
function run(id: CarConfig['id'], { side = 1, tap = .12, gas = 1, heavyBraking = false, abs = true, holdGas = false } = {}) {
  const car = settled(id);
  const smooth = new InputSmoothing();
  const assist = new DriftAssist();
  const aids = { ...assists, abs };
  for (let k = 0; k < 2400 && car.speedKmh() < 75; k++) car.step({ ...idle, throttle: 1 });
  expect(car.speedKmh()).toBeGreaterThanOrEqual(75);
  let peak = 0, slideTime = 0, speedAtCounter = 0, beforeCounter = 0, released = false, frontLock = 0;
  for (let k = -60; k < 720; k++) {
    const t = k * dt;
    const turn = t < 1.6 ? side : t < 1.83 ? -side : 0;
    const braking = heavyBraking && t >= .6 && t < 1.35;
    const throttle = holdGas || t < -.1 ? 1 : t < tap ? 0 : gas;
    const controls = smooth.step({
      device: 'touch', steer: turn, throttle: braking ? 0 : throttle,
      handbrake: Number(t >= 0 && t < tap), brake: Number(braking),
    });
    const input = { ...idle, ...controls, assists: aids, steer: steeringAssist(controls.steer, car, true) };
    const cmd = assist.step(car, input, turn);
    if (cmd.throttle !== input.throttle || cmd.brake !== input.brake || cmd.assists.abs !== abs || Math.abs(cmd.steer) > 1) {
      throw new Error('drift changed pedal input or exceeded the steering limit');
    }
    if (k === Math.round(1.6 / dt)) {
      speedAtCounter = length(car.vel) * 3.6;
      beforeCounter = assist.angleDeg * side;
    }
    car.step(cmd);
    if (t >= 0 && length(car.vel) * 3.6 > 20 && car.wheels.some((w, i) =>
      i < 2 && w.contact && w.vx > 3 && Math.abs(w.omega) < .1)) frontLock += dt;
    const deg = assist.angleDeg * side;
    peak = Math.max(peak, deg);
    if (deg >= 5) slideTime += dt;
    if (t > 1.6 && !assist.active && cmd.assists === aids) released = true;
  }
  expect(released).toBe(true);
  expect(assist.active).toBe(false);
  expect(car.speedKmh()).toBeGreaterThan(0);
  return { peak, slideTime, speedAtCounter, beforeCounter, frontLock };
}

test.each(CAR_IDS)('%s can drift both ways, coast without power, and lose more speed on a deep slide', id => {
  const left = run(id);
  const right = run(id, { side: -1 });
  const coast = run(id, { gas: 0 });
  const deep = run(id, { tap: .8 });
  expect(left.peak).toBeGreaterThan(15);
  expect(left.peak).toBeLessThan(40);
  expect(left.slideTime).toBeGreaterThan(1);
  expect(left.frontLock).toBe(0);
  expect(right.peak).toBeCloseTo(left.peak, 4);
  expect(right.speedAtCounter).toBeCloseTo(left.speedAtCounter, 4);
  expect(coast.speedAtCounter).toBeLessThan(left.speedAtCounter - 10);
  expect(deep.peak).toBeGreaterThan(40);
  expect(deep.peak).toBeLessThan(60);
  expect(deep.speedAtCounter).toBeLessThan(left.speedAtCounter);
  if (id === 'coupe') expect(left.beforeCounter).toBeGreaterThan(20);
});

test('the rear-drive car rotates further and lifting the throttle helps break AWD grip', () => {
  const coupe = run('coupe');
  const rally = run('rally');
  expect(coupe.peak).toBeGreaterThan(rally.peak);
  expect(coupe.peak).toBeGreaterThan(run('hatch').peak);
  expect(rally.peak).toBeGreaterThan(run('rally', { holdGas: true }).peak);
});

test('front wheel lock follows braking and ABS rather than a scripted penalty for sliding', () => {
  function lockTime(id: CarConfig['id']) {
    expect(run(id, { abs: false }).frontLock).toBe(0);
    expect(run(id, { heavyBraking: true }).frontLock).toBe(0);
    const { frontLock } = run(id, { heavyBraking: true, abs: false });
    expect(frontLock).toBeGreaterThan(0);
    return frontLock;
  }
  const coupe = lockTime('coupe');
  expect(coupe).toBeGreaterThan(lockTime('rally'));
  expect(coupe).toBeGreaterThan(lockTime('hatch'));
});
