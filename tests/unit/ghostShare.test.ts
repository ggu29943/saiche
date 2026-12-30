import { expect, test, vi } from 'vitest';
import { TRACKS } from '@/data';
import { Track } from '@/track/track';
import { GhostTrack } from '@/game/ghost';
import { cleanName, decodeSharedGhost, encodeSharedGhost, readSharedMeta, MAX_SHARE_BYTES } from '@/game/ghostShare';

// 沿山谷中线合成 30 Hz 的一圈：速度在 25～55 m/s 间起伏，车头朝切线方向，带一点车身俯仰。
function syntheticLap(track: Track) {
  const values: number[] = [];
  let s = 0, t = 0;
  while (s < track.length) {
    const u = s / track.step, i = Math.floor(u) % track.count, j = (i + 1) % track.count, f = u - Math.floor(u);
    const [px, py, pz] = track.pos[i].map((v, k) => v + (track.pos[j][k] - v) * f);
    const [tx, , tz] = track.tan[i].map((v, k) => v + (track.tan[j][k] - v) * f);
    const yaw = Math.atan2(tx, tz), pitch = .01 * Math.sin(t * 3);
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
    values.push(t, s, px, py + .3, pz, cy * cp, cy * sp, sy * cp, -sy * sp);
    const speed = 40 + 15 * Math.sin(s / 180);
    s += speed / 30; t += 1 / 30;
  }
  return Float32Array.from(values);
}

test('shares a full lap in a small payload and replays it within centimetres', async () => {
  const track = new Track(TRACKS.valley);
  const frames = syntheticLap(track);
  const lapMs = frames[frames.length - 9] * 1000;
  const bytes = await encodeSharedGhost({ track: 'valley', car: 'hatch', lapMs, name: '  小明🏎️超级无敌快车手啊啊啊  ', game: '1.2.0', frames });
  console.info(`lap ${(lapMs / 1000).toFixed(1)} s, ${frames.length / 9} frames, raw ${frames.byteLength} B, shared ${bytes.length} B`);
  expect(bytes.length).toBeLessThan(MAX_SHARE_BYTES / 2);
  expect(readSharedMeta(bytes)).toEqual({ track: 'valley', car: 'hatch', lapMs: Math.round(lapMs), name: '小明🏎️超级无敌快车手啊', game: '1.2.0' });

  const shared = (await decodeSharedGhost(bytes))!;
  expect(shared).not.toBeNull();
  const original = new GhostTrack(frames), replay = new GhostTrack(shared.frames);
  // 末帧时间就是圈速，必须保留。
  expect(shared.frames[shared.frames.length - 9]).toBeCloseTo(frames[frames.length - 9], 3);
  for (let time = 0; time < lapMs / 1000; time += .37) {
    const a = original.sample(time)!, b = replay.sample(time)!;
    expect(Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2])).toBeLessThan(.25);
    const dot = Math.abs(a.q.reduce((sum, v, k) => sum + v * b.q[k], 0));
    expect(dot).toBeGreaterThan(.999);
  }
  for (let dist = 50; dist < track.length - 50; dist += 97) {
    expect(Math.abs(original.deltaAt(dist, 0)! - replay.deltaAt(dist, 0)!)).toBeLessThan(.02);
  }
});

test('rejects corrupt, foreign or truncated payloads', async () => {
  const track = new Track(TRACKS.coast);
  const frames = syntheticLap(track);
  const bytes = await encodeSharedGhost({ track: 'coast', car: 'rally', lapMs: 90000, name: 'a', game: '1.2.0', frames });
  expect(await decodeSharedGhost(bytes.subarray(0, bytes.length - 20))).toBeNull();
  const flipped = bytes.slice(); flipped[flipped.length - 30] ^= 0xff;
  expect(await decodeSharedGhost(flipped)).toBeNull();
  const foreign = bytes.slice(); foreign[0] = 0;
  expect(readSharedMeta(foreign)).toBeNull();
  expect(readSharedMeta(new TextEncoder().encode('APXG'))).toBeNull();
  expect(cleanName('\u0007 ab\u0000c ')).toBe('abc');
});

test('APXG headers respect offsets and reject a list masquerading as a track identifier', async () => {
  const { packGhost, readGhostHeader } = await import('@/net/ghostFormat');
  const meta = { track: 'valley', car: 'hatch', lapMs: 86000, name: 'Racer', game: '1.3.0' } as const;
  const packed = packGhost(meta, new Uint8Array([7, 8, 9]));
  const backing = new Uint8Array(packed.length + 12);
  backing.set(packed, 6);
  const data = backing.subarray(6, 6 + packed.length);
  expect(readSharedMeta(data)).toEqual(meta);
  expect(data.slice(readGhostHeader(data)!.offset)).toEqual(new Uint8Array([7, 8, 9]));
  const bad = JSON.stringify({ ...meta, track: ['valley'] });
  const bytes = new TextEncoder().encode(bad);
  const malformed = Uint8Array.from([65, 80, 88, 71, 1, bytes.length, 0, ...bytes, 42]);
  expect(readGhostHeader(malformed)).toBeNull();
  expect(readSharedMeta(malformed)).toBeNull();
});


test('ghost import reports an unavailable local store and leaves existing data intact', async () => {
  const { importGhost } = await import('@/game/ghostLibrary');
  const frames = syntheticLap(new Track(TRACKS.valley));
  const bytes = await encodeSharedGhost({ track: 'valley', car: 'hatch', lapMs: 85000, name: 'Racer', game: '1.5.2', frames });
  const memory = new Map([['apex.friendGhosts.v1', '[]']]);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(bytes)));
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: () => { throw new Error('QuotaExceededError'); },
  });
  try {
    expect(await importGhost('ABCDEF')).toBe('storage');
    expect(memory.get('apex.friendGhosts.v1')).toBe('[]');
  } finally {
    vi.unstubAllGlobals();
    warn.mockRestore();
  }
});
