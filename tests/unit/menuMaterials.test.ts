import { afterEach, expect, test, vi } from 'vitest';
import { DataTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import { AssetManager } from '@/assets/assetManager';
import { EMPTY_MANIFEST } from '@/assets/manifest';
import { createMaterials, MenuTextures, setTrackAnisotropy } from '@/render/materials';

const track = {
  asphalt: { albedo: 'road', normal: 'road-n', rough: 'road-r' },
  grass: { albedo: 'grass', normal: 'grass-n' },
  rock: { albedo: 'rock' },
  gravel: { albedo: 'gravel', normal: 'gravel-n' },
  concrete: { albedo: 'wall', normal: 'wall-n', rough: 'wall-r' },
};

function setup() {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ fillRect() {} }) }) });
  const assets = new AssetManager('/');
  vi.spyOn(assets, 'loadManifest').mockResolvedValue({ ...EMPTY_MANIFEST, track });
  const load = vi.spyOn(assets, 'loadTexture').mockImplementation(async (path, color) => {
    if (!path) return null;
    const texture = new Texture();
    texture.name = path;
    if (color) texture.colorSpace = SRGBColorSpace;
    return texture;
  });
  return { assets, requested: () => load.mock.calls.map(([path]) => path).filter(Boolean).sort() };
}
afterEach(() => vi.unstubAllGlobals());

test('menu loads road and terrain first, then replaces detail maps without recompiling', async () => {
  const { assets, requested } = setup();
  const queue = new MenuTextures();
  const mats = await createMaterials(assets, 'low', undefined, queue);
  expect(requested()).toEqual(['road', 'road-n', 'road-r']);
  const preview = mats.concrete.map!;
  expect(preview).toBeInstanceOf(DataTexture);
  expect(preview.colorSpace).toBe(SRGBColorSpace);
  expect(mats.grass.normalMap?.colorSpace).toBe(NoColorSpace);
  // 编译可能先于贴图返回。已有的 uniform 也要读到新岩石图。
  type Compile = Parameters<typeof mats.terrain.onBeforeCompile>;
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' } as Compile[0];
  mats.terrain.onBeforeCompile(shader, {} as Compile[1]);
  expect(shader.uniforms.rockMap.value).toBeInstanceOf(DataTexture);
  const dispose = vi.spyOn(preview, 'dispose');
  const version = mats.concrete.version;
  setTrackAnisotropy(mats, 4);
  const pending = queue.load(mats, () => false);
  expect(requested()).toEqual(['grass', 'road', 'road-n', 'road-r', 'rock']);
  await pending;
  expect(mats.terrain.map).toBe(mats.grass.map);
  expect(mats.grass.map?.name).toBe('grass');
  expect(shader.uniforms.rockMap.value).toBe(mats.terrain.userData.rockMap);
  expect(shader.uniforms.rockMap.value.name).toBe('rock');
  expect(dispose).toHaveBeenCalledOnce();
  expect(mats.concrete.version).toBe(version);
  expect(mats.concrete.map).toMatchObject({ name: 'wall', anisotropy: 4, wrapS: RepeatWrapping, wrapT: RepeatWrapping });
  expect(mats.concrete.roughnessMap?.name).toBe('wall-r');
  expect(mats.concrete.normalMap?.name).toBe('wall-n');
  expect(mats.grass.normalMap?.name).toBe('grass-n');
  expect(mats.gravel.map?.name).toBe('gravel');
  expect(mats.gravel.normalMap?.name).toBe('gravel-n');
});

test('a late response cannot replace textures after the scene is discarded', async () => {
  const { assets, requested } = setup();
  const queue = new MenuTextures();
  const mats = await createMaterials(assets, 'low', undefined, queue);
  const preview = mats.terrain.map;
  let stale = false;
  const pending = queue.load(mats, () => stale);
  stale = true;
  await pending;
  expect(mats.terrain.map).toBe(preview);
  expect(requested()).not.toContain('gravel');
});

test('race materials still load every available map before resolving', async () => {
  const { assets, requested } = setup();
  const mats = await createMaterials(assets, 'low');
  expect(requested()).toEqual(Object.values(track).flatMap(surface => Object.values(surface)).sort());
  expect(mats.gravel.normalMap?.name).toBe('gravel-n');
});
