import { expect, test } from 'vitest';
import { directIsFaster } from '@/net/peerMesh';
import { MAX_SIGNAL_BYTES, parseClient } from '@/net/protocol';

test('direct link is only chosen when it beats the relay through both players by a margin', () => {
  // 中转往返 = 我到服务器 + 对方到服务器。
  expect(directIsFaster(40, 60, 70)).toBe(true);
  expect(directIsFaster(125, 60, 70)).toBe(false);
  expect(directIsFaster(121, 60, 70)).toBe(false);
  // 任何一项还没测到，都先走中转。
  expect(directIsFaster(null, 60, 70)).toBe(false);
  expect(directIsFaster(20, null, 70)).toBe(false);
  expect(directIsFaster(20, 60, null)).toBe(false);
});

test('signal messages may carry a handshake larger than normal messages but stay bounded', () => {
  const to = 'a1b2c3d4-0000-4000-8000-000000000000';
  const data = JSON.stringify({ sdp: { type: 'offer', sdp: 'v=0\r\n'.repeat(200) } });
  expect(parseClient(JSON.stringify({ type: 'signal', to, data }))).toEqual({ type: 'signal', to, data });
  expect(parseClient(JSON.stringify({ type: 'signal', to, data: 'x'.repeat(MAX_SIGNAL_BYTES) }))).toBeNull();
  expect(parseClient(JSON.stringify({ type: 'signal', to: 'bad id!', data: '{}' }))).toBeNull();
  // 其他消息仍然限 512 字节。
  expect(parseClient(JSON.stringify({ type: 'ready', value: true, pad: 'x'.repeat(600) }))).toBeNull();
});
