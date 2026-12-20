import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { directIsFaster, PeerMesh } from '@/net/peerMesh';
import { MAX_SIGNAL_BYTES, parseClient, type CarState } from '@/net/protocol';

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

const state: CarState = { t: 100, p: [1, 2, 3], q: [1, 0, 0, 0], v: 1, w: [0, 0, 1], lap: 0, dist: 20 };
class Connection {
  static all: Connection[] = [];
  channel = {
    readyState: 'open', send: vi.fn(), close: vi.fn(),
    onmessage: null as null | ((event: { data: string }) => void),
  };
  constructor() { Connection.all.push(this); }
  createDataChannel() { return this.channel; }
  async createOffer() { return { type: 'offer' }; }
  async setLocalDescription() {}
  close = vi.fn();
  receive(packet: unknown) { this.channel.onmessage?.({ data: JSON.stringify(packet) }); }
  pong() { this.receive({ k: 'q', c: performance.now() - 5, r: 50 }); }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('RTCPeerConnection', Connection);
  Connection.all = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('direct packets use the relay state checks and ignore invalid probe responses', async () => {
  const receive = vi.fn();
  const mesh = new PeerMesh('a', vi.fn(), receive, () => 50);
  mesh.sync(['a', 'b']);
  const [b] = Connection.all;
  await mesh.handleSignal('b', 'null');
  b.receive(null);
  b.receive({ k: 's' });
  for (const patch of [{ q: [0, 0, 0, 0] }, { w: [1, 2] }, { lap: .2 }, { resetAt: 200 }, { p: [0, 0, null] }]) {
    b.receive({ k: 's', s: { ...state, ...patch } });
    expect(parseClient(JSON.stringify({ type: 'state', ...state, ...patch }))).toBeNull();
  }
  b.receive({ k: 's', s: state, pad: '车'.repeat(150) });
  b.receive({ k: 's', s: { ...state, extra: true } });
  expect(receive).toHaveBeenCalledTimes(1);
  expect(receive).toHaveBeenCalledWith('b', state);
  b.receive({ k: 'q', r: 50 });
  b.pong(); b.pong();
  expect(mesh.paths().b).toBe('relay');
  b.pong();
  expect(mesh.paths().b).toBe('direct');
  mesh.dispose();
});

test('mixed direct and relay recipients, failed sends and missing pongs use the relay', () => {
  const mesh = new PeerMesh('a', vi.fn(), vi.fn(), () => 50);
  mesh.sync(['b', 'c']);
  const [b, c] = Connection.all;
  b.pong(); b.pong(); b.pong();
  expect(mesh.send(state)).toBe(true);
  expect(b.channel.send).toHaveBeenCalledWith(JSON.stringify({ k: 's', s: state }));
  expect(c.channel.send).not.toHaveBeenCalled();
  c.pong(); c.pong(); c.pong();
  expect(mesh.send(state)).toBe(false);
  b.channel.send.mockImplementationOnce(() => { throw new Error('closed'); });
  expect(mesh.send(state)).toBe(true);
  expect(mesh.paths()).toEqual({ b: 'relay', c: 'direct' });
  vi.advanceTimersByTime(3000);
  expect(mesh.paths().c).toBe('relay');
  mesh.dispose();
  expect(vi.getTimerCount()).toBe(0);
});

test('stale handshakes cannot drop a replacement or revive a departed player', async () => {
  const signal = vi.fn(), receive = vi.fn();
  vi.spyOn(Connection.prototype, 'createOffer').mockRejectedValueOnce(new Error('old connection'));
  const mesh = new PeerMesh('a', signal, receive, () => null);
  mesh.sync(['b']);
  mesh.sync([]);
  mesh.sync(['b']);
  const [old, current] = Connection.all;
  await vi.advanceTimersByTimeAsync(0);
  expect(old.close).toHaveBeenCalledTimes(1);
  expect(current.close).not.toHaveBeenCalled();
  expect(signal).toHaveBeenCalledTimes(1);
  old.receive({ k: 's', s: state });
  expect(receive).not.toHaveBeenCalled();
  mesh.dispose();
  await mesh.handleSignal('b', JSON.stringify({ sdp: { type: 'offer' } }));
  expect(mesh.paths()).toEqual({});
});

test('a platform that fails to open data channels can still race via the relay', () => {
  vi.spyOn(Connection.prototype, 'createDataChannel').mockImplementation(() => { throw new Error('unavailable'); });
  const mesh = new PeerMesh('a', vi.fn(), vi.fn(), () => null);
  mesh.sync(['b']);
  expect(mesh.send(state)).toBe(true);
  expect(Connection.all[0].close).toHaveBeenCalledTimes(1);
  mesh.dispose();
});
