import { PerspectiveCamera, Scene } from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { CARS, TRACKS } from '@/data';
import { DriveScene } from '@/game/driveScene';
import * as settings from '@/game/settings';
import { OnlineRace, canCollide } from '@/game/onlineRace';
import type { OnlineSession } from '@/game/onlineSession';
import type { RaceScene } from '@/game/raceScene';
import type { InputManager } from '@/input/inputManager';
import { parseClient, type CarState } from '@/net/protocol';
import { Vehicle } from '@/physics/vehicle';
import { PhysicsWorld } from '@/physics/world';
import { CameraRig } from '@/render/cameraRig';
import { CarView } from '@/render/carView';
import type { RaceRenderer } from '@/render/renderer';
import { Track } from '@/track/track';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(online: boolean, collisions = true, software = false) {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const track = new Track(TRACKS.valley);
  const vehicle = new Vehicle(CARS.hatch, track.query);
  const camera = new PerspectiveCamera();
  const level = { scene: new Scene(), track, vehicle, world: new PhysicsWorld(vehicle),
    cameraRig: new CameraRig(camera, track, () => -100), carView: new CarView(vehicle.cfg),
    environment: { update() {} } } as unknown as RaceScene;
  const enabled = vi.fn(), pause = vi.fn();
  const events: ReturnType<InputManager['consumeEvents']> = [];
  const input = { setEnabled: enabled, poll() {}, consumeEvents: () => events.splice(0),
    intent: () => ({ device: 'touch', throttle: 0, steer: 0, brake: 0, handbrake: 0 }) } as unknown as InputManager;
  const drive = new DriveScene({ camera, software, draw() {}, setLaunchRush() {} } as unknown as RaceRenderer, level, input);
  let time = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => time + 5000);
  const sent: CarState[] = [];
  if (online) {
    const me = { id: 'host', status: 'racing', paint: 0 };
    const session = { isHost: true, status: 'open', pause, you: me.id, me, frozen: () => false,
      room: { race: 1, goAt: 0, phase: 'racing', track: 'valley', collisions, players: [me] },
      raceNow: () => time, serverNow: () => time, sendState: (s: CarState) => sent.push(s) };
    drive.online = new OnlineRace(session as unknown as OnlineSession, 0, 1, new Map());
  }
  drive.startGrid(() => {});
  return { drive, vehicle, enabled, sent, pause, events, at: (ms: number) => { time = ms; } };
}

test.each([false, true])('drift respects race start, pause and recovery in a drive scene (online %s)', online => {
  const config = structuredClone(settings.get());
  config.assists.driftAssist = true;
  vi.spyOn(settings, 'get').mockReturnValue(config);
  const { drive, at, vehicle, events } = setup(online, false);
  events.push('handbrake');
  drive.draw(.05);
  expect(drive.drift.active).toBe(false);
  drive.race!.go();
  drive.override = { steer: 0, throttle: 1, brake: 0, handbrake: 0 };
  for (let i = 1; i <= 70; i++) { at(i * 50); drive.draw(.05); }
  expect(vehicle.speedKmh()).toBeGreaterThan(50);
  expect(drive.drift.active).toBe(false);
  drive.override = { steer: 1, throttle: 0, brake: 0, handbrake: 1 };
  drive.draw(.05);
  drive.override.handbrake = 0;
  for (let i = 0; i < 10; i++) drive.draw(.05);
  const angle = drive.drift.angleDeg;
  expect(angle).toBeGreaterThan(5);
  drive.setPaused(true);
  expect(drive.draw(.05)).toBe(0);
  expect(drive.drift.angleDeg).toBe(angle);
  drive.setPaused(false);
  events.push('reset');
  drive.draw(.05);
  expect(drive.drift.active).toBe(false);
  expect(drive.drift.angleDeg).toBe(0);
});

test('the drift gauge receives short slides between software renderer frames', () => {
  const config = structuredClone(settings.get());
  config.assists.driftAssist = true;
  vi.spyOn(settings, 'get').mockReturnValue(config);
  let tick!: () => void;
  vi.stubGlobal('window', { setInterval(fn: () => void) { tick = fn; return 1; } });
  vi.stubGlobal('document', { visibilityState: 'visible' });
  const { drive, at } = setup(false, false, true);
  drive.race!.go();
  const samples: number[] = [];
  drive.onDriftSample = angle => samples.push(angle);
  drive.override = { steer: 0, throttle: 1, brake: 0, handbrake: 0 };
  // 模拟没有 requestAnimationFrame 的几秒，只驱动比赛原有的物理定时器。
  for (let i = 1; i <= 260; i++) {
    if (i === 211) drive.override = { steer: 1, throttle: 0, brake: 0, handbrake: 1 };
    if (i === 212) drive.override.handbrake = 0;
    at(i * 1000 / 60);
    tick();
  }
  expect(samples).toHaveLength(260);
  expect(Math.max(...samples)).toBeGreaterThan(5);
  drive.setPaused(true);
  at(5000);
  tick();
  expect(samples).toHaveLength(260);
});

test.each([true, false])('host pause preserves the entire input step even before the server replies (collisions %s)', collisions => {
  const { drive, vehicle, pause, events, at } = setup(true, collisions);
  drive.onPause = () => drive.pauseForMenu(true);
  drive.race!.go();
  drive.override = { steer: 0, throttle: 1, brake: 0, handbrake: 0 };
  for (let i = 1; i <= 40; i++) { at(50 * i); drive.draw(.05); }
  expect(vehicle.speedKmh()).toBeGreaterThan(30);
  const pos = [...vehicle.pos], velocity = [...vehicle.vel], time = drive.race!.timer.lapTime;
  events.push('pause');
  // 直到下一次画面刷新才收到广播。包括消费暂停按键的当步，物理都不得再前进。
  for (const t of [2016, 2064, 2144, 2224, 2320]) {
    at(t);
    expect(drive.draw(.08)).toBe(0);
    expect(vehicle.pos).toEqual(pos);
    expect(vehicle.vel).toEqual(velocity);
    expect(drive.race!.timer.lapTime).toBe(time);
  }
  expect(pause).toHaveBeenCalledTimes(1);
  expect(drive.hold).toBe(false);
  drive.setPaused(false);
  expect(drive.draw(.02)).toBeGreaterThan(0);
  expect(vehicle.speedKmh()).toBeGreaterThan(30);
});

test.each(['guest', 'background'] as const)('%s menu keeps the race running and brakes locally', reason => {
  const { drive, vehicle, pause, enabled } = setup(true);
  if (reason === 'guest') Object.assign(drive.online!.session, { isHost: false });
  drive.race!.go();
  drive.override = { steer: 0, throttle: 1, brake: 0, handbrake: 0 };
  for (let i = 0; i < 40; i++) drive.draw(.05);
  const speed = vehicle.speedKmh(), time = drive.race!.timer.lapTime;
  drive.pauseForMenu(reason === 'guest');
  expect(enabled).toHaveBeenLastCalledWith(false);
  expect(drive.frozen).toBe(false);
  for (let i = 0; i < 8; i++) drive.draw(.05);
  expect(pause).not.toHaveBeenCalled();
  expect(vehicle.speedKmh()).toBeLessThan(speed);
  expect(drive.race!.timer.lapTime).toBeGreaterThan(time);
  // 解除另一个暂停条件时，仍然不能让驾驶输入抢走个人菜单的操作键。
  drive.setSuspended(true);
  drive.setSuspended(false);
  expect(enabled).toHaveBeenLastCalledWith(false);
  drive.hold = false;
  expect(enabled).toHaveBeenLastCalledWith(true);
  expect(drive.draw(.02)).toBeGreaterThan(0);
});

test.each([true, false])('personal pause locks a moving host in place without pausing the room (collisions %s)', collisions => {
  const { drive, vehicle, enabled, sent, at } = setup(true, collisions);
  drive.race!.go();
  drive.override = { steer: 0, throttle: 1, brake: 0, handbrake: 0 };
  for (let i = 1; i <= 40; i++) { at(50 * i); drive.draw(.05); }
  expect(vehicle.speedKmh()).toBeGreaterThan(20);
  const pos = [...vehicle.pos], time = drive.race!.timer.lapTime;
  const count = sent.length;
  at(2001); // 刚发过行驶包，必须立即发送停车包。
  drive.setPersonalPaused(true);
  expect(sent).toHaveLength(count + 1);
  expect(enabled).toHaveBeenLastCalledWith(false);
  expect(drive.override).toBeNull();
  expect(drive.throttleInput).toBe(0);
  expect(vehicle.angvel).toEqual([0, 0, 0]);
  expect(vehicle.wheels.every(w => w.omega === 0)).toBe(true);
  for (const t of [2200, 4200, 6800]) {
    at(t);
    drive.setPaused(false); // 房间恢复不能解除个人暂停。
    expect(drive.draw(.05)).toBe(0);
    const packet = sent.at(-1)!;
    expect(packet).toMatchObject({ t, p: pos, v: 0, w: [0, 0, 0] });
    expect(parseClient(JSON.stringify({ type: 'state', ...packet }))).toEqual({ type: 'state', ...packet });
    if (collisions) {
      for (const age of [0, 1500, 3001]) expect(canCollide(t + age, 'racing', packet)).toBe(false);
    } else expect(packet.resetAt).toBeUndefined();
  }
  expect(vehicle.pos).toEqual(pos);
  expect(vehicle.speedKmh()).toBe(0);
  expect(drive.race!.timer.lapTime).toBe(time);
  at(7000);
  drive.setPersonalPaused(false);
  expect(enabled).toHaveBeenLastCalledWith(true);
  expect(drive.draw(.02)).toBeGreaterThan(0);
  expect(drive.throttleInput).toBe(0);
  expect(drive.race!.timer.invalid).toBe(false);
  if (collisions) {
    expect(sent.at(-1)?.resetAt).toBe(7000);
    at(10000);
    drive.draw(.02);
    expect(canCollide(10000, 'racing', sent.at(-1)!)).toBe(true);
  }
});

test('a player blocked during countdown stays non-solid across the start', () => {
  const { drive, at, sent } = setup(true);
  at(-50);
  drive.setPersonalPaused(true);
  const packet = sent.at(-1)!;
  expect(parseClient(JSON.stringify({ type: 'state', ...packet }))).not.toBeNull();
  expect(canCollide(0, 'racing', packet)).toBe(false);
  at(100);
  expect(drive.draw(.02)).toBe(0);
  expect(canCollide(100, 'racing', sent.at(-1)!)).toBe(false);
});

test('lifting a personal pause preserves an independent solo pause and suspension', () => {
  const { drive, vehicle, enabled } = setup(false);
  vehicle.vel = [2, 1, 3];
  drive.setPaused(true);
  drive.setPersonalPaused(true);
  drive.setSuspended(true);
  drive.setPersonalPaused(false);
  expect(vehicle.vel).toEqual([0, 0, 0]);
  expect(drive.draw(.02)).toBe(0);
  drive.setSuspended(false);
  expect(enabled).toHaveBeenLastCalledWith(false);
  expect(drive.draw(.02)).toBe(0);
  drive.setPaused(false);
  expect(drive.draw(.02)).toBeGreaterThan(0);
});
