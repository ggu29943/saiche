import { expect, test } from 'vitest';
import { MeshStandardMaterial } from 'three';
import { TRACKS } from '@/data';
import { Track } from '@/track/track';
import { buildTerrain, terrainHeight } from '@/track/terrain';

test.each(['low', 'medium', 'high'] as const)('valley %s terrain stays beneath the road and runoff', quality => {
  const track = new Track(TRACKS.valley);
  const material = new MeshStandardMaterial();
  const { mesh, heightAt } = buildTerrain(track, quality, { terrain: material });
  for (let i = 0; i < track.count; i += 10) {
    const hw = track.hw[i], outer = hw + track.data.runoffWidth;
    for (const d of [0, hw, -hw, outer, -outer]) {
      const x = track.pos[i][0] + d * track.left[i][0];
      const z = track.pos[i][2] + d * track.left[i][2];
      const road = track.height(x, z);
      expect(road).not.toBeNull();
      expect(heightAt(x, z)).toBeLessThanOrEqual(road! - 0.05);
    }
  }
  mesh.geometry.dispose();
  material.dispose();
});

const windows = {
  valley: [[330, 93], [378, 94], [453, 225], [-270, 95], [423, 74], [-375, 224], [-383, 225], [225, 113], [-224, 109]],
  coast: [[-275, -408], [-259, -375], [-225, -314]],
};

function checkWindows(id: keyof typeof windows, heightAt: (x: number, z: number) => number) {
  for (const [cx, cz] of windows[id]) {
    const previousRow = new Float64Array(121);
    let maxX = 0, maxZ = 0;
    for (let z = cz - 60; z <= cz + 60; z++) {
      let previous = 0;
      for (let k = 0; k < previousRow.length; k++) {
        const height = heightAt(cx - 60 + k, z);
        if (k > 0) maxX = Math.max(maxX, Math.abs(height - previous));
        if (z > cz - 60) maxZ = Math.max(maxZ, Math.abs(height - previousRow[k]));
        previousRow[k] = previous = height;
      }
    }
    expect.soft(maxX, `${id} (${cx}, ${cz}) along x`).toBeLessThanOrEqual(1.7);
    expect.soft(maxZ, `${id} (${cx}, ${cz}) along z`).toBeLessThanOrEqual(1.7);
  }
}

test('neighbouring terrain heights stay within 1.7 m across nearby track sections', () => {
  for (const id of ['valley', 'coast'] as const) {
    const track = new Track(TRACKS[id]);
    checkWindows(id, (x, z) => terrainHeight(track, x, z));
  }
});

const vergeLimits = [
  ['valley', 'low',    39, 0.10],
  ['valley', 'medium',  0, 0],
  ['valley', 'high',    0, 0],
  ['coast',  'low',   252, 0.74],
  ['coast',  'medium', 29, 0.28],
  ['coast',  'high',   18, 0.09],
] as const;

test.each(vergeLimits)('%s %s meets both the verge clearance and the window height limits', (id, quality, maxCount, maxExcess) => {
  const track = new Track(TRACKS[id]);
  const { vergeDrop, vergeWidth } = track.data.terrain;
  const mat = new MeshStandardMaterial();
  const { heightAt, mesh } = buildTerrain(track, quality, { terrain: mat });
  let count = 0, worst = 0, samples = 0;
  for (let i = 0; i < track.count; i += 2) {
    const [x, , z] = track.pos[i], [lx, , lz] = track.left[i];
    const inner = track.hw[i] + track.data.runoffWidth;
    for (const side of [-1, 1]) {
      const innerY = track.height(x + side * inner * lx, z + side * inner * lz);
      if (innerY === null) continue;
      for (let step = 0; step <= 8; step++) {
        const f = step / 8;
        const d = side * (inner + f * vergeWidth);
        const surface = innerY - vergeDrop * f;
        const excess = heightAt(x + d * lx, z + d * lz) - (surface - 0.05);
        samples++;
        if (excess > 0) {
          count++;
          worst = Math.max(worst, excess);
        }
      }
    }
  }
  checkWindows(id, heightAt);
  mesh.geometry.dispose();
  mat.dispose();
  expect(samples).toBeGreaterThan(0);
  const detail = `${count}/${samples} samples, worst excess ${worst.toFixed(6)} m`;
  expect.soft(count, detail).toBeLessThanOrEqual(maxCount);
  expect.soft(worst, detail).toBeLessThanOrEqual(maxExcess);
});
