import { expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { AssetManager } from '@/assets/assetManager';
import { EMPTY_MANIFEST } from '@/assets/manifest';
import { ENDLESS_TRACK, TRACKS } from '@/data';
import { QUALITY } from '@/render/quality';
import { buildWater } from '@/render/water';
import { seaOcclusion } from '@/render/seaOcclusion';
import { buildTerrain } from '@/track/terrain';
import { Track } from '@/track/track';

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
  expect(sea.surface.receiveShadow).toBe(true);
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

test.each(['low', 'medium', 'high'] as const)('coast %s hides the sea only inside the inland ridges', quality => {
  const material = new THREE.MeshStandardMaterial();
  const track = new Track(TRACKS.coast);
  const { mesh } = buildTerrain(track, quality, { terrain: material });
  const hidden = seaOcclusion(mesh.geometry, track.data.environment.sea!.level);
  const camera = new THREE.PerspectiveCamera(62, 1180 / 820, .1, 1400);
  camera.position.set(28, 22.22, 0);
  expect(hidden(camera)).toBe(true);
  camera.lookAt(60, 0, -495);
  expect(hidden(camera)).toBe(true);
  camera.position.y = 55;
  expect(hidden(camera)).toBe(false);
  camera.position.set(170, 23, -615);
  expect(hidden(camera)).toBe(false);
  mesh.geometry.dispose();
  material.dispose();
});

test('the sea remains visible through aligned gaps, even with high land on either side', () => {
  const ground = new THREE.PlaneGeometry(160, 160, 8, 8).rotateX(-Math.PI / 2);
  const p = ground.getAttribute('position');
  for (let j = 0; j <= 8; j++) {
    for (let i = 0; i <= 8; i++) {
      const wall = j === 8 || i === 0 || i === 8 || (j <= 2 && i !== 4);
      p.setY(9 * j + i, j === 0 ? -2 : wall ? 50 : 3);
    }
  }
  const camera = new THREE.PerspectiveCamera(62, 2, .1, 500);
  camera.position.set(0, 10, 20);
  expect(seaOcclusion(ground, 0)(camera)).toBe(false);
  // Both ridges have a gap, but no straight line can cross both.
  p.setY(9 * 2 + 4, 50);
  p.setY(9 * 2 + 6, 3);
  const blocked = seaOcclusion(ground, 0);
  expect(blocked(camera)).toBe(true);
  camera.position.y = 3;
  expect(blocked(camera)).toBe(false);
  camera.position.y = 10;
  camera.near = 20;
  expect(blocked(camera)).toBe(false);
  camera.near = .1;
  p.setY(9 * 4 + 4, -1);
  expect(seaOcclusion(ground, 0)(camera)).toBe(false);
  ground.dispose();
});

test('a warm coastal mirror can be skipped inland, then returns immediately with the sea', async () => {
  const scene = new THREE.Scene(), assets = new AssetManager('/');
  const previous = scene.onBeforeRender;
  const normals = new THREE.Texture();
  vi.spyOn(assets, 'loadManifest').mockResolvedValue(EMPTY_MANIFEST);
  vi.spyOn(assets, 'loadTexture').mockResolvedValue(normals);
  const sea = (await buildWater(scene, TRACKS.coast, assets, 'low'))!;
  const { geometry, material } = sea.surface as Water;
  const ground = new THREE.PlaneGeometry(160, 160, 8, 8).rotateX(-Math.PI / 2);
  const p = ground.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setY(i, Math.abs(p.getX(i)) < 40 && Math.abs(p.getZ(i)) < 40 ? 3 : 50);
  sea.setTerrain(ground);
  const mirror = new THREE.WebGLRenderTarget(128, 128);
  mirror.texture = material.uniforms.mirrorSampler.value;
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(0, 10, 0);
  const draw = (target: THREE.WebGLRenderTarget | null) => {
    const renderer = { getRenderTarget: () => target } as unknown as THREE.WebGLRenderer;
    scene.onBeforeRender(renderer, scene, cam, geometry, material, new THREE.Group());
    return [sea.surface.visible, scene.getObjectByName('deep-water-background')!.visible];
  };
  expect(draw(null)).toEqual([true, true]);
  sea.surface.visible = false; // Water hides itself while rendering its own mirror.
  expect(draw(mirror)).toEqual([false, true]);
  sea.surface.visible = true;
  expect(draw(null)).toEqual([false, false]);
  cam.position.z = -100;
  expect(draw(null)).toEqual([true, true]);
  sea.dispose();
  expect(scene.onBeforeRender).toBe(previous);
  normals.dispose();
  ground.dispose();
  geometry.dispose();
  material.dispose();
});

test('coast fallback water receives shadows when its normal map is unavailable', async () => {
  const scene = new THREE.Scene(), assets = new AssetManager('/');
  vi.spyOn(assets, 'loadManifest').mockResolvedValue(EMPTY_MANIFEST);
  vi.spyOn(assets, 'loadTexture').mockResolvedValue(null);
  const sea = (await buildWater(scene, TRACKS.coast, assets, 'medium'))!;
  expect(sea.surface.material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
  expect(sea.surface.receiveShadow).toBe(true);
  expect(sea.surface.castShadow).toBe(false);
  sea.dispose();
  sea.surface.geometry.dispose();
  sea.surface.material.dispose();
});
