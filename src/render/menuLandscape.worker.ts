import { MeshStandardMaterial } from 'three';
import { Track } from '@/track/track';
import { liftFoothills, surfaceHeight } from '@/track/relief';
import { buildTerrain } from '@/track/terrain';
import { planScenery } from '@/track/sceneryPlan';
import type { TrackData } from '@/track/types';
import type { Quality } from './quality';

self.onmessage = (event: MessageEvent<{ data: TrackData; quality: Quality }>) => {
  const { data, quality } = event.data, track = new Track(data);
  const { mesh, heightAt } = buildTerrain(track, quality, { terrain: new MeshStandardMaterial() });
  liftFoothills(track, {mesh,heightAt});
  const vertices = mesh.geometry.getAttribute('position');
  const heights = Float32Array.from({ length: vertices.count }, (_, i) => vertices.getY(i));
  const scenery = planScenery(track, surfaceHeight(mesh), quality);
  self.postMessage({ heights, scenery }, { transfer: [heights.buffer] });
};
