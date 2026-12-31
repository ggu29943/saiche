import { hash2 } from '@/math/noise';
import { mulberry32 } from '@/math/rng';
import { smoothstep } from '@/math/scalar';
import { QUALITY, type Quality } from '@/render/quality';
import { nearestSample } from './terrain';
import { bakeCanopyShadows, distantTrees, type TreePoint } from './forest';
import { insideFootprints, propFootprints, type PropFootprint } from './propPlacement';
import { assignTreeScales } from './treeScales';
import type { Track } from './track';

type Kind = 'trees' | 'rocks';
export interface Candidate extends TreePoint { fromBarrier: number }

const propClearance = 5.5; // Metres on each side, including the largest tree crown.

function candidates(track: Track, heightAt: (x: number, z: number) => number, kind: Kind,
  footprints: readonly PropFootprint[]) {
  const { seed } = track.data.scenery;
  const cfg = track.data.scenery[kind];
  const baseDensity = kind === 'trees' ? { valley: .85, coast: .45 }[track.data.id] : cfg.density;
  const rng = mulberry32(seed + (kind === 'trees' ? 0 : 7777));
  const xs = track.pos.map(p => p[0]), zs = track.pos.map(p => p[2]);
  const size = track.data.terrain.size;
  const xLow = Math.min(...xs), xHigh = Math.max(...xs), zLow = Math.min(...zs), zHigh = Math.max(...zs);
  const xMin = (xLow + xHigh - size) / 2, zMin = (zLow + zHigh - size) / 2;
  const reach = cfg.maxFromBarrier + Math.max(...track.hw) + track.data.runoffWidth;
  const sea = track.data.environment.sea;
  const result: Candidate[] = [];
  for (let gx = xMin; gx < xMin + size; gx += cfg.spacing) {
    for (let gz = zMin; gz < zMin + size; gz += cfg.spacing) {
      const x = gx + (rng() - 0.5) * cfg.spacing * 0.9;
      const z = gz + (rng() - 0.5) * cfg.spacing * 0.9;
      const r = rng();
      // All cells consume the same random values. Only points within reach can survive the distance test.
      if (r >= baseDensity || x < xLow - reach || x > xHigh + reach || z < zLow - reach || z > zHigh + reach) continue;
      const { index, distance } = nearestSample(track, x, z);
      const fromBarrier = distance - track.barrierOffset(index);
      if (fromBarrier < cfg.minFromBarrier || fromBarrier > cfg.maxFromBarrier) continue;
      const density = baseDensity * (1 - 0.6 * smoothstep(cfg.minFromBarrier, cfg.maxFromBarrier, fromBarrier));
      if (r >= density || insideFootprints(footprints, x, z, propClearance)) continue;
      const ground = heightAt(x, z);
      if (sea && ground < sea.level + 1) continue;
      const variant = hash2(Math.round(x * 10), Math.round(z * 10), seed);
      result.push({ x, y: ground - (kind === 'trees' ? 0.3 : 0.2), z, fromBarrier,
        scale: kind === 'rocks' ? .8 + .4 * hash2(Math.round(x), Math.round(z), seed + 2) : 1,
        model: cfg.models[Math.floor(variant * cfg.models.length)] });
    }
  }
  return result.sort((a, b) => a.fromBarrier - b.fromBarrier);
}

export function planScenery(track: Track, heightAt: (x: number, z: number) => number, quality: Quality) {
  const footprints = propFootprints(track);
  const trees = candidates(track, heightAt, 'trees', footprints).slice(0, QUALITY[quality].maxTrees);
  const rocks = candidates(track, heightAt, 'rocks', footprints).slice(0, QUALITY[quality].maxRocks);
  const forest: TreePoint[] = distantTrees(track, heightAt, quality);
  const treesOnTerrain = [...trees, ...forest];
  assignTreeScales(treesOnTerrain, track.data.scenery.seed);
  bakeCanopyShadows(treesOnTerrain, track, heightAt);
  return { trees, forest, rocks };
}
