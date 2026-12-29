import { afterEach, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { AssetManager } from '@/assets/assetManager';
import { EMPTY_MANIFEST } from '@/assets/manifest';
import { CARS, ENDLESS_TRACK } from '@/data';
import { Vehicle } from '@/physics/vehicle';
import { buildAccretionRoad } from '@/render/accretionRoad';
import { CarView } from '@/render/carView';
import { setupEnvironment } from '@/render/environment';
import { Track } from '@/track/track';

// Keep real scene graphs, transforms and materials. Only stub GPU operations.
const renderer = {
  compile() {},
  async readRenderTargetPixelsAsync() {},
} as unknown as THREE.WebGLRenderer;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('the hot rim stays on the left as the camera moves and the road recovers its own lighting', async () => {
  vi.stubGlobal('location', { search: '' });
  const assets = new AssetManager('/');
  vi.spyOn(assets, 'loadManifest').mockResolvedValue(EMPTY_MANIFEST);
  const road = new THREE.WebGLRenderTarget();
  vi.spyOn(THREE.PMREMGenerator.prototype, 'fromScene').mockReturnValue(road);
  const scene = new THREE.Scene();
  const track = new Track(ENDLESS_TRACK);
  const env = await setupEnvironment(scene, renderer, track, assets, 'low');
  const direction = () => env.sun.position.clone().sub(env.sun.target.position).normalize();
  const disk = new THREE.Texture();
  for (const hour of [12, 0]) {
    track.timeOfDay = hour;
    env.setTime(hour);
    const original = direction(), intensity = scene.environmentIntensity;
    const roadColor = env.sun.color.clone(), roadStrength = env.sun.intensity;
    env.setSpace(disk);
    expect(scene.environment).toBe(disk);
    expect(env.sun.castShadow).toBe(false);
    expect(env.sun.color.r).toBeGreaterThan(env.sun.color.b);
    for (const x of [-5, 5]) {
      env.update(new THREE.Vector3(3, .5, 420), new THREE.Vector3(x, 3, 419));
      const light = direction();
      expect(light.x).toBeGreaterThan(light.y);
      expect(light.y).toBeGreaterThan(0);
      expect(light.z).toBeCloseTo(0);
    }
    env.setSpace(null);
    expect(scene.environment).toBe(road.texture);
    expect(scene.environmentIntensity).toBe(intensity);
    expect(env.sun.color.equals(roadColor)).toBe(true);
    expect(env.sun.intensity).toBe(roadStrength);
    expect(direction().distanceTo(original)).toBeLessThan(1e-8);
    expect(env.sun.castShadow).toBe(true);
  }
  env.dispose();
  disk.dispose();
});

test.each(Object.values(CARS))('$id contact patches follow rendered wheels and reflections are reversible', cfg => {
  const capture = vi.spyOn(THREE.CubeCamera.prototype, 'update').mockImplementation(() => {});
  const atlas = new THREE.WebGLRenderTarget();
  const dispose = vi.spyOn(atlas, 'dispose');
  vi.spyOn(THREE.PMREMGenerator.prototype, 'fromCubemap').mockReturnValue(atlas);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const car = new CarView(cfg), vehicle = new Vehicle(cfg);
  const paint = car.paint.onBeforeCompile, glass = car.glass.onBeforeCompile;
  const disk = buildAccretionRoad(scene, renderer, 0);
  const sky = scene.getObjectByName('black-hole-sky') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  const patches: THREE.Vector3[] = sky.material.uniforms.tyres.value;
  const fill = scene.getObjectByProperty('isHemisphereLight', true) as THREE.HemisphereLight;
  expect(fill.groundColor.r).toBeGreaterThan(fill.groundColor.b);
  expect(fill.color.b).toBeGreaterThan(fill.color.r);
  expect(fill.castShadow).toBe(false);
  for (const yaw of [0, Math.PI / 2, Math.PI]) {
    vehicle.reset([4, 0, 350], yaw);
    car.update(vehicle, vehicle.wheels, .5);
    disk.update(350, .016, 0, camera, false, car);
    expect(car.paint.onBeforeCompile).not.toBe(paint);
    expect(car.glass.onBeforeCompile).not.toBe(glass);
    cfg.wheels.forEach(({ id }, i) => {
      const center = car.carRoot.getObjectByName('wheel_' + id)!.getWorldPosition(new THREE.Vector3());
      expect(patches[i].x).toBeCloseTo(center.x - 4);
      expect(patches[i].y).toBeCloseTo(center.z - 350);
      expect(patches[i].z).toBeGreaterThan(0);
    });
    car.carRoot.position.y += 1;
    disk.update(350, .016, 0, camera, false, car);
    expect(patches.every(patch => patch.z === 0)).toBe(true);
    disk.setVisible(false);
    expect(fill.parent!.visible).toBe(false);
    expect(car.paint.onBeforeCompile).toBe(paint);
    expect(car.glass.onBeforeCompile).toBe(glass);
    disk.setVisible(true);
  }
  expect(capture).toHaveBeenCalledTimes(1);
  disk.dispose();
  expect(dispose).toHaveBeenCalledOnce();
});
