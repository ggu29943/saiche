import { expect, test } from 'vitest';
import { PHYSICS_DT } from '@/config/constants';
import { CARS, TRACKS } from '@/data';
import { menuDriveInput } from '@/game/menuDriver';
import { gridPose, sampleState } from '@/game/onlineRace';
import { RaceController, startGridInput } from '@/game/raceController';
import type { CarState } from '@/net/protocol';
import { resolveBarriers, resolveBodyGround } from '@/physics/collision';
import { Vehicle } from '@/physics/vehicle';
import { Track } from '@/track/track';

const state = (t: number, x: number, q: CarState['q'] = [0, 0, 0, 1]): CarState => ({ t, p: [x, 0, 0], q, v: 0, lap: 0, dist: x });

test('remote cars interpolate between packets, take the short arc and hide when stale', () => {
  const buffer = [state(0, 0), state(100, 10), state(200, 20, [0, 0, 0, -1])];
  expect(sampleState(buffer, 50)!.pos[0]).toBeCloseTo(5);
  expect(sampleState(buffer, -50)!.pos[0]).toBe(0);
  expect(sampleState(buffer, 400)!.pos[0]).toBe(20);
  // [0,0,0,1] 和 [0,0,0,-1] 是同一个朝向，插值不能经过零向量。
  expect(Math.abs(sampleState(buffer, 150)!.q[3])).toBeCloseTo(1);
  expect(sampleState(buffer, 1800)).toBeNull();
  expect(sampleState([], 0)).toBeNull();
});

test('grid slots pair up side by side and step back one row every two cars', () => {
  const track = new Track(TRACKS.valley);
  const [a, b, c] = [0, 1, 2].map(slot => gridPose(track, slot));
  expect(Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2])).toBeCloseTo(3.2, 1);
  expect(a.s - c.s).toBe(8);
  for (const pose of [a, b, c]) expect(pose.pos.every(Number.isFinite)).toBe(true);
});

test('an online race starts on the server clock and reports the finish after the set laps', () => {
  const track = new Track(TRACKS.valley), vehicle = new Vehicle(CARS.hatch, track.query);
  const grid = gridPose(track, 0);
  vehicle.reset(grid.pos, grid.yaw);
  let left = 3500, finished = 0;
  const signals: number[] = [];
  const race = new RaceController(track, vehicle, n => signals.push(n), undefined, { startIn: () => left, laps: 1, finish: () => finished++ });
  const assists = { abs: true, tcs: true, esc: true, autoGear: true };
  const step = () => {
    vehicle.step(race.phase === 'countdown' ? { ...startGridInput, assists } : menuDriveInput(track, vehicle), PHYSICS_DT);
    resolveBarriers(vehicle, track); resolveBodyGround(vehicle, track.query);
    race.step(track.project(vehicle.pos[0], vehicle.pos[2]));
  };
  // 本地步数不影响发车：只看服务器给的剩余时间。
  for (let i = 0; i < 2000; i++) step();
  expect(race.phase).toBe('countdown');
  for (const next of [1900, 900, 0]) { left = next; step(); }
  expect(signals).toEqual([2, 3, 4]);
  expect(race.phase).toBe('racing');
  let steps = 0;
  while (!race.finished && steps++ < 50000) step();
  expect(race.finished).toBe(true);
  expect(finished).toBe(1);
  // 冲线后继续开，不会重复报完成。
  for (let i = 0; i < 600; i++) step();
  expect(finished).toBe(1);
});
