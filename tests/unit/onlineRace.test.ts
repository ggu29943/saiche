import { PerspectiveCamera, Scene } from 'three';
import { CarView } from '@/render/carView';
import type { OnlineSession } from '@/game/onlineSession';
import { expect, test } from 'vitest';
import { PHYSICS_DT } from '@/config/constants';
import { CARS, TRACKS } from '@/data';
import { menuDriveInput } from '@/game/menuDriver';
import { canCollide, gridPose, OnlineRace, predictCar, sampleState } from '@/game/onlineRace';
import { RaceController, startGridInput } from '@/game/raceController';
import type { CarState } from '@/net/protocol';
import { resolveBarriers, resolveBodyGround } from '@/physics/collision';
import { Vehicle } from '@/physics/vehicle';
import { Track } from '@/track/track';

const state = (t: number, x: number, q: CarState['q'] = [0, 0, 0, 1]): CarState => ({ t, p: [x, 0, 0], q, v: 0, w: [0, 0, 0], lap: 0, dist: x });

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

test('extrapolation follows all three velocity components for at most 250 ms', () => {
  const latest = state(900, 5);
  latest.w = [-20, 2, 4];
  expect(predictCar(latest, 850).pos).toEqual(latest.p);
  expect(predictCar(latest, 1000).pos).toEqual([3, .2, .4]);
  expect(predictCar(latest, 1150).pos).toEqual([0, .5, 1]);
  expect(predictCar(latest, 2200)).toEqual({ pos: [0, .5, 1], vel: [0, 0, 0], q: latest.q });
  expect(latest.p).toEqual([5, 0, 0]);
});

test('countdown, stale packets, finished, DNF and either recovery block contacts', () => {
  const packet = state(4000, 0);
  expect(canCollide(-1, 'racing', state(-100, 0))).toBe(false);
  for (const status of ['dnf', 'finished', 'loading', 'loaded', 'lobby'] as const) {
    expect(canCollide(4000, status, packet)).toBe(false);
  }
  expect(canCollide(5500, 'racing', packet)).toBe(true);
  expect(canCollide(5501, 'racing', packet)).toBe(false);
  expect(canCollide(4000, 'racing', packet, 1001)).toBe(false);
  expect(canCollide(4001, 'racing', packet, 1001)).toBe(true);
  packet.resetAt = 1001;
  expect(canCollide(4000, 'racing', packet)).toBe(false);
  expect(canCollide(4001, 'racing', packet)).toBe(true);
});

test('nearby cars use the predicted pose and retain their paint throughout protection and stale periods', () => {
  const vehicle = new Vehicle(CARS.hatch), own = new CarView(CARS.hatch);
  const track = new Track(TRACKS.valley);
  const race = new RaceController(track, vehicle, () => {});
  const me = { id: 'me', status: 'racing', paint: 0 };
  const guest = { id: 'guest', name: 'Guest', status: 'racing', slot: 1, car: 'hatch', paint: 1 };
  const room = { race: 1, track: 'valley', collisions: true, phase: 'countdown', players: [me, guest] };
  let now = 1000;
  const packet = state(900, 4, [1, 0, 0, 0]);
  packet.p[1] = vehicle.pos[1];
  packet.w = [-10, 0, 0];
  const remote = new Map([[guest.id, [state(700, 6), packet]]]);
  const sent: CarState[] = [];
  const session = { room, you: me.id, me, remote, raceNow: () => now, frozen: () => false, sendState: (s: CarState) => sent.push(s) };
  const online = new OnlineRace(session as unknown as OnlineSession, 0, 1, new Map());
  const scene = new Scene();
  online.attach(scene, own);
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.75, -5.6);
  const draw = () => {
    own.carRoot.position.fromArray(vehicle.pos);
    online.update(vehicle, race, { car: own.carRoot, camera, mode: 'chase', dt: .2 });
    const view = online.inspectCars()[0];
    expect(view.meshes).toBeGreaterThan(0);
    expect(view.paint).toBe(1);
    return view.transparent > 0 ? 'fading' : 'solid';
  };
  expect(draw()).toBe('solid');
  room.phase = 'racing';
  race.go();
  expect(draw()).toBe('solid');
  expect(online.markers()[0].pos[0]).toBeCloseTo(3);
  expect(own.selectedPaint).toBe(0);
  expect(online.inspectCars()[0].paint).toBe(1);
  online.recover();
  online.sendState(vehicle, race);
  expect(sent[0].resetAt).toBe(1000);
  now = 1130; // x = 1.7，外推盒已接触，保护期内不施加冲量。
  expect(draw()).toBe('solid');
  expect(online.resolveContacts(vehicle, 0)).toBe(0);
  now = 4000;
  packet.t = now - 230;
  expect(draw()).toBe('fading');
  expect(online.resolveContacts(vehicle, 0)).toBeGreaterThan(0);
  expect(vehicle.vel[0]).toBeLessThan(0);
  now += 1600;
  expect(draw()).toBe('fading');
  packet.t = now;
  packet.resetAt = now;
  expect(draw()).toBe('solid');
  delete packet.resetAt;
  for (const status of ['finished', 'dnf']) {
    guest.status = status;
    expect(draw()).toBe('solid');
    expect(online.resolveContacts(vehicle, 0)).toBe(0);
  }
  online.dispose();
  expect(scene.children).toHaveLength(0);
});

test('non-collision races use painted cars and fade the displayed pose without applying an impulse', () => {
  const vehicle = new Vehicle(CARS.hatch), own = new CarView(CARS.hatch);
  own.carRoot.position.fromArray(vehicle.pos);
  const race = new RaceController(new Track(TRACKS.valley), vehicle, () => {});
  race.go();
  const me = { id: 'me', status: 'racing', paint: 0 };
  const guest = { id: 'guest', name: 'Guest', status: 'racing', slot: 1, car: 'hatch', paint: 2 };
  const room = { race: 1, track: 'valley', collisions: false, phase: 'racing', players: [me, guest] };
  const delayed = state(800, 2, [1, 0, 0, 0]), latest = state(1000, 0, [1, 0, 0, 0]);
  latest.p[1] = delayed.p[1] = vehicle.pos[1];
  latest.w = [-10, 0, 0];
  const remote = new Map([[guest.id, [delayed, latest]]]);
  const session = { room, you: me.id, me, remote, raceNow: () => 1000, frozen: () => false, sendState: () => {} };
  const online = new OnlineRace(session as unknown as OnlineSession, 0, 1, new Map());
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.75, -5.6);
  online.attach(new Scene(), own);
  const draw = (dt = .2) => {
    online.update(vehicle, race, { car: own.carRoot, camera, mode: 'chase', dt });
    return online.inspectCars()[0];
  };
  expect(draw()).toMatchObject({ paint: 2, transparent: 0 });
  expect(online.markers()[0].pos[0]).toBe(2);
  expect(online.markers()[0].tagOpacity).toBe(1);
  delayed.p[0] = .9;
  const view = draw();
  expect(view.transparent).toBeGreaterThan(0);
  expect(view.transparent).toBe(view.meshes);
  const partial = online.markers()[0].tagOpacity;
  expect(partial).toBeGreaterThan(0);
  expect(partial).toBeLessThan(1);
  expect(online.resolveContacts(vehicle, 0)).toBe(0);
  expect(vehicle.vel).toEqual([0, 0, 0]);
  delayed.p[0] = .1;
  expect(draw().meshes).toBe(0);
  // 车模和昵称完全隐藏时，小地图仍能拿到对手的实时位置。
  expect(online.markers()).toMatchObject([{ id: guest.id, pos: delayed.p, tagOpacity: 0 }]);
  delayed.p[0] = 2;
  draw(.075);
  expect(online.markers()[0].tagOpacity).toBeCloseTo(.5);
  expect(draw()).toMatchObject({ paint: 2, transparent: 0, meshes: view.meshes });
  expect(online.markers()[0].tagOpacity).toBe(1);
  online.dispose();
});

test('HUD position follows lap progress, server finishes, retirements and snapshot replacements', () => {
  const vehicle = new Vehicle(CARS.hatch), own = new CarView(CARS.hatch);
  const race = new RaceController(new Track(TRACKS.valley), vehicle, () => {});
  race.go();
  const me = { id: 'me', status: 'racing', place: null, paint: 1 };
  const guests = [1, 2, 3].map(slot => ({
    id: 'other' + slot, slot, name: 'Player', status: 'racing', car: 'hatch', paint: 0, place: null as number | null,
  }));
  const room = { race: 1, phase: 'racing', track: 'valley', collisions: false, players: [me, ...guests] };
  const remote = new Map(guests.map(({ id, slot }) => [id, [state(900, slot * 10)]]));
  const session = { room, you: me.id, me, remote, raceNow: () => 1100, frozen: () => false, sendState: () => {} };
  const online = new OnlineRace(session as unknown as OnlineSession, 0, 3, new Map());
  online.attach(new Scene(), own);
  const camera = new PerspectiveCamera();
  const draw = () => {
    online.update(vehicle, race, { car: own.carRoot, camera, mode: 'chase', dt: .2 });
    return online.standing(race);
  };
  race.timer.step(1, race.track.data.startS + 15);
  expect(draw()).toEqual({ place: 3, total: 4 });
  room.players = [me, { ...guests[0], status: 'finished', place: 1 }, guests[1], { ...guests[2], status: 'dnf' }];
  race.timer.step(1, race.track.data.startS + 25);
  expect(draw()).toEqual({ place: 2, total: 4 });
  expect(online.markers().map(marker => marker.id)).toEqual(['other1', 'other2']);
  online.dispose();
  expect(online.markers()).toHaveLength(0);
});
