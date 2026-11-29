import { expect, test } from 'vitest';
import { decodeGhost, encodeGhost, GhostRecorder, GhostTrack } from '@/game/ghost';

test('records 100 frames at 30 Hz and interpolates time and distance', () => {
  const recorder = new GhostRecorder();
  for (let step = 1; step <= 800; step++) {
    recorder.step(step / 240, step, { pos: [step, 2, 1], q: step % 16 === 0 ? [-1, 0, 0, 0] : [1, 0, 0, 0] });
  }
  const frames = recorder.finish();
  expect(frames.length).toBe(900);
  expect(decodeGhost(encodeGhost(frames))).toEqual(frames);
  const track = new GhostTrack(frames);
  expect(track.sample((frames[0]+frames[9])/2)).toEqual({ pos: [12,2,1], q: [1,0,0,0] });
  expect(track.deltaAt(12, 1)).toBeCloseTo(.95);
  expect(track.deltaAt(-1, 1)).toBeNull();
  expect(track.sample(4)).toBeNull();
  recorder.reset();
  expect(recorder.finish()).toHaveLength(0);
});

test('first passage distance survives reversing and large recordings round trip', () => {
  const recorder = new GhostRecorder();
  for (const [time, distance] of [[0,0],[1,5],[2,1],[3,9]]) recorder.mark(time,distance,{ pos: [0,0,0], q: [1,0,0,0] });
  const track = new GhostTrack(recorder.finish());
  expect(track.deltaAt(3, 1)).toBeCloseTo(.4);
  expect(track.deltaAt(7, 3)).toBeCloseTo(.25);
  for (let i = 4; i < 5000; i++) recorder.mark(i,i,{ pos: [0,0,0], q: [1,0,0,0] });
  expect(decodeGhost(encodeGhost(recorder.finish()))).toEqual(recorder.finish());
  expect(decodeGhost('bad')).toBeNull();
});
