import { expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { AssetManager } from '@/assets/assetManager';
import { EMPTY_MANIFEST } from '@/assets/manifest';
import { ENDLESS_TRACK, TRACKS } from '@/data';
import { QUALITY } from '@/render/quality';
import { buildWater } from '@/render/water';

test('the coast alone uses its sea colour and a single animated, resizable mirror', async () => {
  const scene = new THREE.Scene(), assets = new AssetManager('/');
  const previous = scene.onBeforeRender;
  const normals = new THREE.Texture();
  vi.spyOn(assets, 'loadManifest').mockResolvedValue(EMPTY_MANIFEST);
  const texture = vi.spyOn(assets, 'loadTexture').mockResolvedValue(normals);
  for (const track of [TRACKS.valley, ENDLESS_TRACK]) {
    expect(await buildWater(scene, track, assets, 'low')).toBeNull();
  }
  expect(texture).not.toHaveBeenCalled();
  const sea = (await buildWater(scene, TRACKS.coast, assets, 'low'))!;
  expect(sea.surface).toBeInstanceOf(Water);
  const { geometry, material } = sea.surface as Water;
  const u = material.uniforms;
  expect(u.waterColor.value).toEqual(new THREE.Color(TRACKS.coast.environment.sea!.color));
  const first = u.time.value;
  sea.update(.5);
  expect(u.time.value).toBeGreaterThan(first);
  const moving = u.time.value;
  sea.update(0);
  expect(u.time.value).toBe(moving);
  const target = new THREE.WebGLRenderTarget(QUALITY.low.waterTex, QUALITY.low.waterTex);
  target.texture = u.mirrorSampler.value;
  const renderer = { getRenderTarget: () => target } as unknown as THREE.WebGLRenderer;
  scene.onBeforeRender(renderer, scene, new THREE.PerspectiveCamera(), geometry, material, new THREE.Group());
  expect(scene.onBeforeRender).toBe(previous);
  for (const quality of ['high', 'medium', 'low'] as const) {
    sea.setQuality(quality);
    expect(target.width).toBe(QUALITY[quality].waterTex);
    expect(target.height).toBe(target.width);
  }
  const release = vi.spyOn(target, 'dispose');
  sea.dispose();
  expect(release).toHaveBeenCalledOnce();
  normals.dispose();
  geometry.dispose();
  material.dispose();
});
