import { expect, test } from 'vitest';
import { TRACK_IDS, TRACKS } from '@/data';
import { CELL, Track } from '@/track/track';

// 独立遍历原始采样点，覆盖换格、负坐标、空格和返回旧格子的情况。
function nearest(track: Track, x: number, z: number) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  let index = -1, best = Infinity;
  for (let i = 0; i < track.count; i++) {
    const [px, , pz] = track.pos[i];
    if (Math.abs(cx - Math.floor(px / CELL)) > 1 || Math.abs(cz - Math.floor(pz / CELL)) > 1) continue;
    const distance = (x - px) ** 2 + (z - pz) ** 2;
    if (distance < best) { best = distance; index = i; }
  }
  return index;
}

test.each(TRACK_IDS)('%s reuses only the candidates in the current 3×3 grid', id => {
  const track = new Track(TRACKS[id]);
  for (let i = 0; i < track.count; i += 17) {
    const [x, , z] = track.pos[i];
    const edge = Math.floor(x / CELL) * CELL;
    for (const [px, pz] of [[x, z], [x + .25, z], [edge - .001, z], [edge, z], [edge + .001, z], [10000, 10000], [x, z]]) {
      expect(track.nearestIndex(px, pz)).toBe(nearest(track, px, pz));
    }
  }
});
