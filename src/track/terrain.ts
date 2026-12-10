import { Mesh, PlaneGeometry } from 'three';
import { fbm } from '@/math/noise';
import { clamp, lerp, pmod, smoothstep } from '@/math/scalar';
import { QUALITY, type Quality } from '@/render/quality';
import type { TrackMaterials } from '@/render/materials';
import { DRAIN_SLOPE, Track } from './track';

export function nearestSample(track: Track, x: number, z: number) {
  let best = Infinity;
  let index = 0;
  for (let i = 0; i < track.count; i += 4) {
    const p = track.pos[i];
    const d2 = (p[0] - x) ** 2 + (p[2] - z) ** 2;
    if (d2 < best) {
      best = d2;
      index = i;
    }
  }
  const coarse = index;
  for (let offset = -4; offset <= 4; offset++) {
    const i = pmod(coarse + offset, track.count);
    const p = track.pos[i];
    const d2 = (p[0] - x) ** 2 + (p[2] - z) ** 2;
    if (d2 < best) {
      best = d2;
      index = i;
    }
  }
  return { index, distance: Math.sqrt(best) };
}

function farField(track: Track, x: number, z: number) {
  const f = track.data.terrain.farField;
  const noise = fbm(x * f.frequency, z * f.frequency, f.octaves, track.data.scenery.seed);
  return f.type === 'hills'
    ? f.base + f.amplitude * (0.5 + 0.5 * noise)
    : clamp((z - f.coastZ!) * f.coastSlope!, f.minHeight!, f.maxHeight!) + f.amplitude * noise;
}

interface TerrainSection {
  first: number; end: number;
  minX: number; maxX: number; minZ: number; maxZ: number;
}

// 规格未指定：每段取 8 条连续的小线段，包围盒按赛道实例缓存，末段接回第 0 点。
const EDGES_PER_SECTION = 8;
// 规格未指定：草坡附近偏重最近路段，在距中心线约 52 m 的折返弯前完成过渡，单位米。
const SIGMA_NEAR = 0.5, SIGMA_FAR = 4;
const TRANSITION_START = 34, TRANSITION_END = 50;
const sectionCache = new WeakMap<Track, TerrainSection[]>();

function terrainSections(track: Track) {
  const cached = sectionCache.get(track);
  if (cached) return cached;
  const sections: TerrainSection[] = [];
  const { blendDistance, vergeWidth, vergeDrop, farField: f } = track.data.terrain;
  const shoulderWidth = track.data.runoffWidth + vergeWidth;
  const edgeDrop = vergeDrop + shoulderWidth * DRAIN_SLOPE;
  const maxFar = f.type === 'hills' ? f.base + Math.max(0, f.amplitude) : f.maxHeight! + Math.abs(f.amplitude);
  const maxHeight = Math.max(maxFar, ...track.pos.map(p => p[1] - edgeDrop - 0.2));
  for (let first = 0; first < track.count; first += EDGES_PER_SECTION) {
    const end = Math.min(first + EDGES_PER_SECTION, track.count);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    let maxWidth = 0, minY = Infinity;
    for (let j = first; j <= end; j++) {
      const i = j % track.count;
      const [x, y, z] = track.pos[i];
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      maxWidth = Math.max(maxWidth, track.hw[i]);
      minY = Math.min(minY, y);
    }
    // Outside this box the weight is zero AND the road-clearance cap exceeds every possible height.
    const reach = maxWidth + shoulderWidth + Math.max(blendDistance, maxHeight - (minY - edgeDrop - 0.6));
    const pad = Math.max(reach, TRANSITION_END);
    sections.push({ first, end, minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad });
  }
  sectionCache.set(track, sections);
  return sections;
}

export function terrainHeight(track: Track, x: number, z: number) {
  const { blendDistance, vergeWidth, vergeDrop } = track.data.terrain;
  const shoulderWidth = track.data.runoffWidth + vergeWidth;
  const edgeDrop = vergeDrop + shoulderWidth * DRAIN_SLOPE;
  const farY = farField(track, x, z);
  let minDistance = Infinity, ceiling = Infinity;
  const samples: { distance: number; weight: number; height: number }[] = [];
  for (const section of terrainSections(track)) {
    // The padded boxes extend beyond TRANSITION_END. A skipped section cannot affect sigma.
    if (x < section.minX || x > section.maxX || z < section.minZ || z > section.maxZ) continue;
    let best = Infinity, edge = 0, edgeY = 0;
    for (let i = section.first; i < section.end; i++) {
      const next = i + 1 === track.count ? 0 : i + 1;
      const a = track.pos[i], b = track.pos[next];
      const dx = b[0] - a[0], dz = b[2] - a[2];
      const px = x - a[0], pz = z - a[2];
      const lengthSq = dx * dx + dz * dz;
      const t = lengthSq > 0 ? clamp((px * dx + pz * dz) / lengthSq, 0, 1) : 0;
      const distanceSq = (px - t * dx) ** 2 + (pz - t * dz) ** 2;
      if (distanceSq < best) {
        best = distanceSq;
        edge = lerp(track.hw[i], track.hw[next], t) + shoulderWidth;
        edgeY = lerp(a[1], b[1], t) - edgeDrop;
      }
    }
    const distance = Math.sqrt(best);
    minDistance = Math.min(minDistance, distance);
    ceiling = Math.min(ceiling, edgeY - 0.6 + Math.max(0, distance - edge));
    const fade = smoothstep(edge, edge + blendDistance, distance);
    if (fade === 1) continue;
    const height = distance <= edge ? edgeY - 0.6 : lerp(edgeY - 0.2, farY, fade);
    samples.push({ distance, weight: 1 - fade, height });
  }
  if (samples.length === 0) return Math.min(farY, ceiling);
  const sigma = lerp(SIGMA_NEAR, SIGMA_FAR, smoothstep(TRANSITION_START, TRANSITION_END, minDistance));
  let totalWeight = 0, weightedHeight = 0;
  for (const sample of samples) {
    const weight = sample.weight * Math.exp(-(sample.distance - minDistance) / sigma);
    weightedHeight += weight * sample.height;
    totalWeight += weight;
  }
  return Math.min(weightedHeight / totalWeight, ceiling);
}

export function buildTerrain(track: Track, quality: Quality, mats: Pick<TrackMaterials, 'terrain'>, heights?: Float32Array) {
  const n = QUALITY[quality].terrainSegments;
  const size = track.data.terrain.size;
  const xs = track.pos.map(p => p[0]), zs = track.pos.map(p => p[2]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const geometry = new PlaneGeometry(size, size, n, n);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(cx, 0, cz);
  const vertices = geometry.getAttribute('position');
  for (let i = 0; i < vertices.count; i++) {
    vertices.setY(i, heights ? heights[i] : terrainHeight(track, vertices.getX(i), vertices.getZ(i)));
  }
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, mats.terrain);
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();

  function heightAt(x: number, z: number) {
    const u = clamp((x - cx + size / 2) * n / size, 0, n);
    const v = clamp((z - cz + size / 2) * n / size, 0, n);
    const ix = Math.min(Math.floor(u), n - 1), iz = Math.min(Math.floor(v), n - 1);
    const a = iz * (n + 1) + ix, b = a + n + 1;
    const lower = lerp(vertices.getY(a), vertices.getY(a + 1), u - ix);
    const upper = lerp(vertices.getY(b), vertices.getY(b + 1), u - ix);
    return lerp(lower, upper, v - iz);
  }
  return { mesh, heightAt };
}
