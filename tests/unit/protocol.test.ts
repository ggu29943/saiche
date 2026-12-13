import { expect, test } from 'vitest';
import { MAX_MESSAGE_BYTES, parseClient, rankPlayers } from '@/net/protocol';

test('accepts well-formed client messages and normalises them', () => {
  expect(parseClient(JSON.stringify({ type: 'hello', name: '  小明\u0007  ', version: '1.3.0', extra: 1 })))
    .toEqual({ type: 'hello', name: '小明', playerId: undefined, version: '1.3.0' });
  expect(parseClient('{"type":"config","track":"coast","laps":5}')).toEqual({ type: 'config', track: 'coast', laps: 5 });
  expect(parseClient(JSON.stringify({ type: 'state', t: 5, p: [1, 2, 3], q: [1, 0, 0, 0], v: 3, lap: 2, dist: 40 })))
    .toMatchObject({ type: 'state', lap: 2 });
  expect(parseClient('{"type":"finish","raceMs":1}')).toEqual({ type: 'finish' });
});

test('rejects malformed, oversized or out-of-range messages', () => {
  for (const raw of [
    'nope', '[]', 'null', '{"type":"hello","name":"   ","version":"1"}', '{"type":"config","track":"moon","laps":3}',
    '{"type":"config","track":"valley","laps":2}', '{"type":"pick","car":"hatch","paint":-1}', '{"type":"pick","car":"bus","paint":0}',
    JSON.stringify({ type: 'state', t: 5, p: [1, 2], q: [1, 0, 0, 0], v: 3, lap: 2, dist: 40 }),
    JSON.stringify({ type: 'state', t: 5, p: [1, 2, 1e9], q: [1, 0, 0, 0], v: 3, lap: 2, dist: 40 }),
    JSON.stringify({ type: 'hello', name: 'x'.repeat(MAX_MESSAGE_BYTES), version: '1' }), '{"type":"teleport"}',
  ]) expect(parseClient(raw), raw).toBeNull();
});

test('ranks finished players by place, then racers by lap and distance, DNF last', () => {
  const p = (id: string, status: 'racing' | 'finished' | 'dnf', lap: number, dist: number, place: number | null = null) => ({ id, status, lap, dist, place });
  const order = rankPlayers([p('a', 'racing', 2, 100), p('b', 'dnf', 3, 900), p('c', 'finished', 3, 0, 2),
    p('d', 'racing', 2, 300), p('e', 'finished', 3, 0, 1), p('f', 'racing', 3, 10)]).map(item => item.id);
  expect(order).toEqual(['e', 'c', 'f', 'd', 'a', 'b']);
});
