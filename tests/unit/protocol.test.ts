import { expect, test } from 'vitest';
import { MAX_MESSAGE_BYTES, parseClient, rankPlayers } from '@/net/protocol';

test('accepts well-formed client messages and normalises them', () => {
  expect(parseClient(JSON.stringify({ type: 'hello', name: '  小明\u0007  ', version: '1.3.0', extra: 1 })))
    .toEqual({ type: 'hello', name: '小明', playerId: undefined, version: '1.3.0' });
  expect(parseClient('{"type":"config","track":"coast","laps":5,"collisions":false}')).toEqual({ type: 'config', track: 'coast', laps: 5, collisions: false });
  expect(parseClient(JSON.stringify({ type: 'state', t: 5, p: [1, 2, 3], q: [1, 0, 0, 0], v: 3, w: [3, 0, 0], lap: 2, dist: 40 })))
    .toMatchObject({ type: 'state', lap: 2 });
  expect(parseClient('{"type":"finish","raceMs":1}')).toEqual({ type: 'finish' });
});

test('rejects malformed, oversized or out-of-range messages', () => {
  for (const raw of [
    'nope', '[]', 'null', '{"type":"hello","name":"   ","version":"1"}', '{"type":"config","track":"moon","laps":3,"collisions":false}',
    '{"type":"config","track":"valley","laps":2,"collisions":false}', '{"type":"pick","car":"hatch","paint":-1}', '{"type":"pick","car":"bus","paint":0}',
    JSON.stringify({ type: 'state', t: 5, p: [1, 2], q: [1, 0, 0, 0], v: 3, w: [3, 0, 0], lap: 2, dist: 40 }),
    JSON.stringify({ type: 'state', t: 5, p: [1, 2, 1e9], q: [1, 0, 0, 0], v: 3, w: [3, 0, 0], lap: 2, dist: 40 }),
    JSON.stringify({ type: 'hello', name: 'x'.repeat(MAX_MESSAGE_BYTES), version: '1' }), '{"type":"teleport"}',
  ]) expect(parseClient(raw), raw).toBeNull();
});

test('ranks finished players by place, then racers by lap and distance, DNF last', () => {
  const p = (id: string, status: 'racing' | 'finished' | 'dnf', lap: number, dist: number, place: number | null = null) => ({ id, status, lap, dist, place });
  const order = rankPlayers([p('a', 'racing', 2, 100), p('b', 'dnf', 3, 900), p('c', 'finished', 3, 0, 2),
    p('d', 'racing', 2, 300), p('e', 'finished', 3, 0, 1), p('f', 'racing', 3, 10)]).map(item => item.id);
  expect(order).toEqual(['e', 'c', 'f', 'd', 'a', 'b']);
});

test('collisions require a boolean and state carries a bounded world velocity and recovery time', () => {
  const config = { type: 'config', track: 'valley', laps: 3, collisions: true };
  expect(parseClient(JSON.stringify(config))).toEqual(config);
  for (const collisions of [undefined, 1, 'false', null]) {
    expect(parseClient(JSON.stringify({ ...config, collisions }))).toBeNull();
  }
  const state = { type: 'state', t: 1234567, p: [-123.145897645, 9.11111111, 1024.3],
    q: [Math.cos(1), 0, Math.sin(1), 0], v: 23.12345678, w: [Math.PI, -0.0032, 22.91], resetAt: 1234000, lap: 4, dist: 666.3 };
  expect(parseClient(JSON.stringify(state))).toEqual(state);
  for (const w of [undefined, 10, [1, 2], [1, 2, 3, 4], [1, 2, '3'], [1, NaN, 0], [1e6, 0, 0]]) {
    expect(parseClient(JSON.stringify({ ...state, w }))).toBeNull();
  }
  for (const resetAt of [-1, state.t + 1, '123', null]) {
    expect(parseClient(JSON.stringify({ ...state, resetAt }))).toBeNull();
  }
  for (const packet of [state, { ...state, id: 'a'.repeat(64) }]) {
    expect(new TextEncoder().encode(JSON.stringify(packet)).length).toBeLessThan(MAX_MESSAGE_BYTES);
  }
  expect(parseClient(JSON.stringify({ type: 'hello', name: '测'.repeat(180), version: '1' }))).toBeNull();
});

test('host pause freezes the shared race clock and the resume countdown restarts it', async () => {
  const { isFrozen, raceElapsed, parseClient } = await import('@/net/protocol');
  const room = { goAt: 1000, pausedAt: null as number | null, resumeAt: null as number | null, pausedMs: 0 };
  expect(raceElapsed(room, 6000)).toBe(5000);
  room.pausedAt = 6000;
  // 暂停中：时间停在暂停那一刻，车定住。
  expect(raceElapsed(room, 9000)).toBe(5000);
  expect(isFrozen(room, 9000)).toBe(true);
  room.resumeAt = 12000;
  // 恢复倒数中仍然定住；倒数结束后接着走（服务器还没来得及收尾也一样）。
  expect(raceElapsed(room, 11000)).toBe(5000);
  expect(isFrozen(room, 11999)).toBe(true);
  expect(isFrozen(room, 12000)).toBe(false);
  expect(raceElapsed(room, 13000)).toBe(6000);
  // 服务器收尾后：累计暂停 6 秒，结果一致。
  Object.assign(room, { pausedAt: null, resumeAt: null, pausedMs: 6000 });
  expect(raceElapsed(room, 13000)).toBe(6000);
  expect(raceElapsed({ ...room, goAt: null }, 13000)).toBe(-Infinity);
  expect(parseClient('{"type":"pause"}')).toEqual({ type: 'pause' });
  expect(parseClient('{"type":"resume"}')).toEqual({ type: 'resume' });
});

test('accepts a tagged race finish and a private resume credential, rejects malformed fields', () => {
  const hello = { type: 'hello', name: 'Amy', version: '1.5.3', playerId: '12345678',
    resumeToken: '00000000-0000-4000-8000-000000000001' };
  expect(parseClient(JSON.stringify(hello))).toEqual(hello);
  expect(parseClient(JSON.stringify({ ...hello, resumeToken: 10 }))).toBeNull();
  expect(parseClient('{"type":"finish","race":2}')).toEqual({ type: 'finish', race: 2 });
  for (const race of [0, -1, 1.1, '2', null]) expect(parseClient(JSON.stringify({ type: 'finish', race }))).toBeNull();
});
