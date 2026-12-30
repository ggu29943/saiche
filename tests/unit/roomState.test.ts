import { expect, test } from 'vitest';
import { RoomState } from '../../server/ghost-share/src/roomState';
import {
  COUNTDOWN_MS, DROP_GRACE_MS, FINISH_WINDOW_MS, LOAD_TIMEOUT_MS, PAUSE_MAX_MS, RESUME_COUNTDOWN_MS,
  raceElapsed, type PlayerInfo,
} from '@/net/protocol';

function loading() {
  const state = RoomState.create('ABCDE', 0);
  function join(name: string): PlayerInfo {
    const player = state.join(name, undefined, () => name);
    if (typeof player === 'string') throw new Error(player);
    return player;
  }
  const host = join('host'), guest = join('guest');
  state.handle(guest, { type: 'ready', value: true }, 0);
  state.handle(host, { type: 'start' }, 0);
  return { state, host, guest };
}

function racing() {
  const { state, host, guest } = loading();
  state.handle(host, { type: 'loaded' }, 10);
  state.handle(guest, { type: 'loaded' }, 20);
  const go = 20 + COUNTDOWN_MS;
  expect(state.handle(host, { type: 'finish' }, go - 1)).toBeUndefined();
  state.advance(go);
  expect(state.room.phase).toBe('racing');
  return { state, host, guest, go };
}

test.each(['quit', 'leave'] as const)('the final loading player can %s without holding up the grid', type => {
  const { state, host, guest } = loading();
  state.handle(host, { type: 'loaded' }, 10);
  state.handle(guest, { type }, 25);
  expect(state.room.phase).toBe('countdown');
  expect(state.nextAlarm()).toBe(25 + COUNTDOWN_MS);
  expect(state.data.deadlines.load).toBeUndefined();
});

test('loading timeout publishes current DNF rows and a new race starts cleanly', () => {
  const { state, host, guest } = loading();
  expect(state.nextAlarm()).toBe(LOAD_TIMEOUT_MS);
  state.advance(LOAD_TIMEOUT_MS);
  expect(state.room.phase).toBe('lobby');
  expect(state.room.results).toMatchObject({ race: 1, rows: [
    { id: host.id, place: null, raceMs: null }, { id: guest.id, place: null, raceMs: null },
  ] });
  expect(state.nextAlarm()).toBeUndefined();
  expect(state.handle(host, { type: 'start' }, 31_000)).toBe('not_ready');
  state.handle(guest, { type: 'ready', value: true }, 31_000);
  state.handle(host, { type: 'start' }, 31_000);
  expect(state.room.race).toBe(2);
  expect(state.nextAlarm()).toBe(31_000 + LOAD_TIMEOUT_MS);
});

test('reconnecting cancels the grace deadline, a second drop releases waiting drivers after grace', () => {
  const { state, host, guest } = loading();
  state.handle(host, { type: 'loaded' }, 10);
  state.disconnect(guest.id, 20);
  expect(state.nextAlarm()).toBe(20 + DROP_GRACE_MS);
  const restored = new RoomState(structuredClone(state.data));
  expect(restored.join(guest.name, guest.id, () => 'unused', state.data.resumeTokens![guest.id])).toMatchObject({ id: guest.id, connected: true });
  expect(restored.nextAlarm()).toBe(LOAD_TIMEOUT_MS);
  restored.disconnect(guest.id, 1000);
  restored.advance(20 + DROP_GRACE_MS);
  expect(restored.room.phase).toBe('loading');
  restored.advance(1000 + DROP_GRACE_MS);
  expect(restored.room.phase).toBe('countdown');
  expect(restored.room.players[1].status).toBe('dnf');
});

test('a paused finish window survives hibernation and includes the resume countdown exactly once', () => {
  const { state, host, guest, go } = racing();
  const first = go + 90_000, pause = first + 2000;
  state.handle(guest, { type: 'finish' }, first);
  state.handle(host, { type: 'pause' }, pause);
  expect(state.nextAlarm()).toBe(pause + PAUSE_MAX_MS);
  const restored = new RoomState(structuredClone(state.data));
  restored.advance(first + FINISH_WINDOW_MS);
  expect(restored.room.phase).toBe('racing');
  restored.advance(pause + PAUSE_MAX_MS);
  const resume = pause + PAUSE_MAX_MS + RESUME_COUNTDOWN_MS;
  expect(restored.nextAlarm()).toBe(resume);
  restored.advance(resume);
  restored.advance(resume);
  expect(raceElapsed(restored.room, resume)).toBe(pause - go);
  expect(restored.nextAlarm()).toBe(first + FINISH_WINDOW_MS + resume - pause);
  restored.advance(restored.nextAlarm()!);
  expect(restored.room.results?.rows).toMatchObject([{ id: guest.id, raceMs: 90_000, place: 1 }, { id: host.id, place: null }]);
});

test('host loss resumes everyone else and empty rooms expire only after the last departure', () => {
  const { state, host, guest, go } = racing();
  state.handle(host, { type: 'pause' }, go + 10);
  state.disconnect(host.id, go + 200);
  expect(state.room.host).toBe(guest.id);
  expect(state.nextAlarm()).toBe(go + 200 + RESUME_COUNTDOWN_MS);
  state.advance(go + 200 + DROP_GRACE_MS);
  expect(host.status).toBe('dnf');
  state.handle(guest, { type: 'finish' }, go + 90_000);
  expect(state.room.players).toEqual([guest]);
  expect(state.nextAlarm()).toBeUndefined();
  state.disconnect(guest.id, go + 91_000);
  const expires = go + 91_000 + 600_000;
  expect(state.nextAlarm()).toBe(expires);
  expect(state.advance(expires - 1)).toBe('active');
  expect(state.advance(expires)).toBe('expired');
});

test('a reconnect credential is private, persistent, required and never granted by legacy room data', () => {
  const { state, guest } = loading();
  state.disconnect(guest.id, 1);
  const token = state.data.resumeTokens![guest.id];
  expect(token).toBeTruthy();
  expect(JSON.stringify(state.room)).not.toContain(token);
  const restored = new RoomState(structuredClone(state.data));
  const before = structuredClone(restored.data);
  expect(restored.join('Guest', guest.id, () => 'unused')).toBe('bad_message');
  expect(restored.join('Guest', guest.id, () => 'unused', state.data.resumeTokens!.host)).toBe('bad_message');
  expect(restored.data).toEqual(before);
  expect(restored.join('Guest', guest.id, () => 'unused', token)).toMatchObject({ id: guest.id });
  const legacy = structuredClone(before);
  delete legacy.resumeTokens;
  delete legacy.raceRows;
  expect(new RoomState(legacy).join('Guest', guest.id, () => 'unused', token)).toBe('bad_message');
});

test('departed winners retain their place through hibernation and the next lobby is not polluted', () => {
  const { state, host, guest, go } = racing();
  const race = state.room.race;
  expect(state.handle(host, { type: 'finish', race: race + 1 }, go + 1)).toBeUndefined();
  state.handle(host, { type: 'finish', race }, go + 10);
  expect(state.handle(host, { type: 'finish', race }, go + 11)).toBeUndefined();
  state.handle(host, { type: 'leave' }, go + 20);
  const restored = new RoomState(structuredClone(state.data));
  const onlyGuest = restored.room.players[0];
  restored.handle(onlyGuest, { type: 'finish', race }, go + 30);
  expect(restored.room.results?.rows).toMatchObject([
    { id: host.id, place: 1, raceMs: 10 }, { id: guest.id, place: 2, raceMs: 30 },
  ]);
  expect(restored.room.players).toHaveLength(1);
  expect(onlyGuest.ready).toBe(false);
  restored.handle(onlyGuest, { type: 'start' }, go + 40);
  expect(restored.data.raceRows).toMatchObject([{ id: guest.id, place: null }]);
});

test('replayed finish never bypasses a pause, the resume countdown or the finish deadline', () => {
  const { state, host, guest, go } = racing();
  const finish = { type: 'finish', race: state.room.race } as const;
  state.handle(host, { type: 'pause' }, go + 50);
  expect(state.handle(guest, finish, go + 51)).toBeUndefined();
  state.handle(host, { type: 'resume' }, go + 60);
  const resume = go + 60 + RESUME_COUNTDOWN_MS;
  expect(state.handle(guest, finish, resume - 1)).toBeUndefined();
  state.handle(guest, finish, resume + 10);
  expect(guest.raceMs).toBe(60);
  state.handle(host, finish, resume + FINISH_WINDOW_MS + 11); // delayed alarm
  expect(state.room.results?.rows).toMatchObject([{ id: guest.id, place: 1 }, { id: host.id, place: null }]);
});
