import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { OnlineSession } from '@/game/onlineSession';
import type { ClientMessage, RoomInfo } from '@/net/protocol';
import { RoomState } from '../../server/ghost-share/src/roomState';

class Socket {
  static OPEN = 1;
  static all: Socket[] = [];
  readyState = 1;
  sent: ClientMessage[] = [];
  onmessage?: (event: { data: string }) => void;
  onopen?: () => void;
  onclose?: (event: { code: number }) => void;
  constructor() { Socket.all.push(this); }
  send(raw: string) { this.sent.push(JSON.parse(raw)); }
  receive(packet: unknown) { this.onmessage?.({ data: JSON.stringify(packet) }); }
  close(code = 1000) { this.readyState = 3; this.onclose?.({ code }); }
  welcome(room: RoomInfo) {
    this.onopen?.();
    this.receive({ type: 'welcome', room, you: 'host', resumeToken: '00000000-0000-4000-8000-000000000001' });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('WebSocket', Socket);
  Socket.all = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function join() {
  const state = RoomState.create('ABCDE', 0);
  state.join('Host', undefined, () => 'host');
  state.join('Guest', undefined, () => 'guest');
  const pending = OnlineSession.join('ABCDE');
  const [socket] = Socket.all;
  socket.welcome(state.room);
  const session = await pending;
  if (typeof session === 'string') throw new Error(session);
  return { session, socket, room: state.room };
}

test('rapid host edits compose before echo, ignore intermediate snapshots and clear on host change', async () => {
  const { session, socket, room } = await join();
  session.configure({ track: 'coast' });
  session.configure({ laps: 5 });
  socket.receive({ type: 'room', room: { ...room, track: 'coast' } });
  session.configure({ collisions: true });
  const expected = { track: 'coast', laps: 5, collisions: true };
  expect(socket.sent.at(-1)).toEqual({ type: 'config', ...expected });
  expect(session.room.collisions).toBe(false);
  socket.receive({ type: 'room', room: { ...room, ...expected } });
  expect(session.config).toBe(session.room);
  session.configure({ laps: 1 });
  socket.receive({ type: 'room', room: { ...room, host: 'guest' } });
  expect(session.config.laps).toBe(3);
  const count = socket.sent.length;
  session.configure({ track: 'coast' });
  expect(socket.sent).toHaveLength(count);
  session.leave();
});

test('cancelled joins and a missing welcome close the socket and release timers', async () => {
  const cancel = new AbortController();
  const first = OnlineSession.join('ABCDE', cancel.signal);
  Socket.all[0].onopen?.();
  cancel.abort();
  expect(await first).toBe('network');
  expect(Socket.all[0].readyState).toBe(3);
  const next = OnlineSession.join('ABCDE');
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await next).toBe('network');
  expect(Socket.all[1].readyState).toBe(3);
  expect(vi.getTimerCount()).toBe(0);
});

test('late packets from an old socket cannot change the room or stop the replacement ping timer', async () => {
  const { session, socket, room } = await join();
  socket.close(1006);
  expect(session.status).toBe('reconnecting');
  vi.advanceTimersByTime(1000);
  const replacement = Socket.all[1];
  replacement.welcome({ ...room, laps: 1 });
  socket.receive({ type: 'room', room });
  socket.close(4000);
  expect(session.status).toBe('open');
  expect(session.room.laps).toBe(1);
  vi.advanceTimersByTime(400);
  expect(replacement.sent.filter(m => m.type === 'ping')).toHaveLength(2);
  session.leave();
  expect(vi.getTimerCount()).toBe(0);
});

test('only valid, current room positions enter the buffer and the next race starts empty', async () => {
  const { session, socket, room } = await join();
  const packet = { type: 'state', id: 'guest', t: 300, p: [1, 2, 3], q: [1, 0, 0, 0], w: [1, 0, 0], v: 1, lap: 0, dist: 30 };
  socket.receive(packet);
  expect(session.remote.size).toBe(0);
  socket.receive({ type: 'room', room: { ...room, race: 1, phase: 'racing' } });
  socket.receive(null);
  socket.receive({ ...packet, w: [] });
  socket.receive({ ...packet, id: 'unknown' });
  socket.receive({ ...packet, id: session.you });
  socket.receive(packet);
  socket.receive({ ...packet, t: 200 });
  socket.receive(packet);
  expect([...session.remote.keys()]).toEqual(['guest']);
  expect(session.remote.get('guest')).toHaveLength(1);
  socket.receive({ type: 'room', room: { ...room, race: 2, phase: 'loading' } });
  expect(session.remote.size).toBe(0);
  session.leave();
});

test('loading across a disconnect sends loaded on the next welcome for that same race only', async () => {
  const { session, socket, room } = await join();
  room.phase = 'loading';
  room.race = 1;
  room.players[0].status = 'loading';
  socket.receive({ type: 'room', room });
  socket.close(1006);
  session.loaded();
  vi.advanceTimersByTime(1000);
  const replacement = Socket.all[1];
  replacement.welcome(room);
  replacement.receive({ type: 'room', room });
  expect(replacement.sent[0]).toMatchObject({ type: 'hello', playerId: 'host', resumeToken: '00000000-0000-4000-8000-000000000001' });
  expect(replacement.sent.filter(m => m.type === 'loaded')).toHaveLength(1);
  replacement.close(1006);
  vi.advanceTimersByTime(1000);
  Socket.all[2].welcome({ ...room, race: 2 });
  expect(Socket.all[2].sent.some(m => m.type === 'loaded')).toBe(false);
  session.leave();
});

test('finish while disconnected is sent once on same-race welcome and cleared on acknowledgment', async () => {
  const { session, socket, room } = await join();
  Object.assign(room, { phase: 'racing', race: 4, goAt: Date.now() - 1000 });
  room.players[0].status = 'racing';
  socket.receive({ type: 'room', room });
  socket.close(1006);
  session.finish();
  vi.advanceTimersByTime(1000);
  const replacement = Socket.all[1];
  replacement.welcome(room);
  replacement.receive({ type: 'room', room });
  expect(replacement.sent.filter(m => m.type === 'finish')).toEqual([{ type: 'finish', race: 4 }]);
  room.players[0].status = 'finished';
  replacement.receive({ type: 'room', room });
  vi.advanceTimersByTime(2100);
  expect(replacement.sent.filter(m => m.type === 'finish')).toHaveLength(1);
  session.leave();
  expect(vi.getTimerCount()).toBe(0);
});

test('a pending finish waits through a freeze and never replays into a later race', async () => {
  const { session, socket, room } = await join();
  Object.assign(room, { phase: 'racing', race: 7, goAt: Date.now() - 10000, pausedAt: Date.now() });
  room.players[0].status = 'racing';
  socket.receive({ type: 'room', room });
  session.finish();
  expect(socket.sent.some(m => m.type === 'finish')).toBe(false);
  room.pausedAt = null;
  socket.receive({ type: 'room', room });
  expect(socket.sent.filter(m => m.type === 'finish')).toEqual([{ type: 'finish', race: 7 }]);
  socket.close(1006);
  vi.advanceTimersByTime(1000);
  const replacement = Socket.all[1];
  replacement.welcome({ ...room, race: 8 });
  vi.advanceTimersByTime(2500);
  expect(replacement.sent.some(m => m.type === 'finish')).toBe(false);
  session.leave();
});

test('legacy worker without a private credential does not cause a public-id reconnect', async () => {
  const { session, socket, room } = await join();
  socket.receive({ type: 'welcome', room, you: 'host' }); // old worker omits resumeToken
  socket.close(1006);
  vi.advanceTimersByTime(1000);
  const replacement = Socket.all[1];
  replacement.onopen?.();
  const hello = replacement.sent.find(m => m.type === 'hello');
  expect(hello).toBeDefined();
  expect(hello).not.toHaveProperty('playerId');
  expect(hello).not.toHaveProperty('resumeToken');
  session.leave();
});
