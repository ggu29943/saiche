import { afterEach, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { AssetManager } from '@/assets/assetManager';
import { EMPTY_MANIFEST } from '@/assets/manifest';
import { CARS, ENDLESS_TRACK } from '@/data';
import { Track } from '@/track/track';
import { setupEnvironment } from '@/render/environment';
import { CarView } from '@/render/carView';
import { Vehicle } from '@/physics/vehicle';
import { roadContact } from '@/render/roadContact';
import { QUALITY } from '@/render/quality';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('the sun, sky fill and shadow footprint follow time; no earth fill in the hidden world', async () => {
  vi.stubGlobal('location', {search:''});
  const assets = new AssetManager('/');
  vi.spyOn(assets,'loadManifest').mockResolvedValue(EMPTY_MANIFEST);
  vi.spyOn(THREE.PMREMGenerator.prototype,'fromScene').mockReturnValue(new THREE.WebGLRenderTarget());
  const scene = new THREE.Scene(), track = new Track(ENDLESS_TRACK);
  const env = await setupEnvironment(scene, {compile: vi.fn()} as unknown as THREE.WebGLRenderer, track, assets, 'low');
  const {sun} = env, {shadow} = sun;
  const midday = {y:env.canopy.sun.y,radius:shadow.radius,blue:sun.color.b};
  const bounce = scene.children.find(x => x instanceof THREE.HemisphereLight)!;
  track.timeOfDay=17;
  env.setTime(17);
  expect(env.canopy.sun.y).toBeLessThan(midday.y);
  expect(sun.color.b).toBeLessThan(midday.blue);
  expect(shadow.radius).toBeGreaterThan(midday.radius);
  for (const quality of ['low','medium','high'] as const) {
    env.setQuality(quality);
    expect(shadow.mapSize.x).toBe(QUALITY[quality].shadowMapSize);
    expect(-shadow.bias*(shadow.camera.far-shadow.camera.near)).toBeLessThan(.03);
  }
  const space = new THREE.Texture();
  env.setSpace(space);
  expect(bounce.visible).toBe(false);
  env.setSpace(null);
  expect(bounce.visible).toBe(true);
  env.dispose();
  space.dispose();
});

test.each(Object.values(CARS))('$id casts contact occlusion where the rendered wheels meet the road', cfg => {
  const make = () => new THREE.MeshStandardMaterial();
  const mats = { asphalt: make(), grass: make(), gravel: make(), kerb: make() };
  const view = new CarView(cfg), vehicle = new Vehicle(cfg);
  const contact = roadContact(mats, view);
  const shader = { vertexShader: '', fragmentShader: '', uniforms: {} } as THREE.WebGLProgramParametersWithUniforms;
  mats.asphalt.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  const toCar: THREE.Matrix4 = shader.uniforms.toCar.value;
  const patches: THREE.Vector3[] = shader.uniforms.patches.value;
  for (const yaw of [0, Math.PI * .61]) {
    vehicle.reset([.4, 2.1, 506], yaw);
    view.update(vehicle, vehicle.wheels, .5);
    view.carRoot.updateMatrixWorld();
    contact();
    cfg.wheels.forEach(({id}, i) => {
      const p = view.carRoot.getObjectByName('wheel_' + id)!.getWorldPosition(new THREE.Vector3());
      p.applyMatrix4(toCar);
      p.y -= cfg.wheel.radius;
      expect(p.distanceTo(patches[i])).toBeLessThan(1e-6);
    });
  }
  for (const material of Object.values(mats)) material.dispose();
});
