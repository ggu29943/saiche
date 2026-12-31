import * as THREE from 'three';
import { MeshStandardMaterial } from 'three';
import type { AssetManager } from '@/assets/assetManager';
import type { Manifest } from '@/assets/manifest';
import { kerbTexture } from '@/track/kerbTexture';
import valueNoise from './valueNoise.glsl?raw';
import { QUALITY, type Quality } from './quality';
export type TrackMaterials = {
  asphalt: MeshStandardMaterial;
  kerb: MeshStandardMaterial;
  grass: MeshStandardMaterial;
  gravel: MeshStandardMaterial;
  concrete: MeshStandardMaterial;
  terrain: MeshStandardMaterial;
};
function solidTexture(hex: number, srgb = true) {
  const rgba = new Uint8Array([hex >> 16, (hex >> 8) & 255, hex & 255, 255]);
  const tex = new THREE.DataTexture(rgba, 1, 1);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function terrainMaterial(grassAlbedo: THREE.Texture, rockAlbedo: THREE.Texture, seaLevel?: number) {
  const material = new MeshStandardMaterial({ map: grassAlbedo, roughness: 1, metalness: 0 });
  material.userData.rockMap = rockAlbedo;
  const shoreTime = { value: 0 };
  if (seaLevel !== undefined) {
    material.defines.COAST_SHORE = 1;
    const start = performance.now();
    material.onBeforeRender = () => { shoreTime.value = (performance.now() - start) / 1000; };
  }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rockMap = { get value() { return material.userData.rockMap; } };
    shader.uniforms.lithology = { value: material.userData.lithology };
    if (seaLevel !== undefined) {
      shader.uniforms.seaLevel = { value: seaLevel };
      shader.uniforms.shoreTime = shoreTime;
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vSlope;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSlope = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D rockMap;
        #ifdef ROCK_FACES
          uniform sampler2D lithology;
        #endif
        varying vec3 vWPos;
        varying vec3 vSlope;
        #ifdef COAST_SHORE
          uniform float seaLevel, shoreTime;
          ${valueNoise}
        #endif`)
      .replace('#include <map_fragment>', `
        vec4 g1 = texture2D(map, vWPos.xz / 6.0);
        vec4 g2 = texture2D(map, vWPos.xz / 41.0);
        vec3 grass = g1.rgb * (0.7 + 0.6 * g2.g);
        // Keep gravel on the ground plane. Project the two steep faces
        // independently: a single oblique UV folds on the opposing bank.
        float vWNy=vSlope.y;
        vec2 weight=abs(vSlope.xz);
        weight*=weight; weight*=weight;
        float wallX=weight.x/max(.0001,weight.x+weight.y);
        vec2 across = mat2(.83,-.56,.56,.83) * vWPos.zy;
        vec2 along = mat2(.61,.79,-.79,.61) * vWPos.xy;
        vec3 rock = texture2D(rockMap, vWPos.xz/10.).rgb;
        vec3 ledge = mix(texture2D(rockMap,along/69.).rgb, texture2D(rockMap,across/57.).rgb,wallX);
        #ifdef ROCK_FACES
          vec3 joint = mix(texture2D(lithology,along/127.).rgb,texture2D(lithology,across/98.).rgb,wallX);
          ledge *= .45+.87*joint.b;
        #endif
        float bank = smoothstep(.09,.28,ledge.g);
        rock *= mix(vec3(.42,.46,.49),vec3(1.16,1.08,.94),bank);
        grass *= mix(vec3(.61,.73,.84),vec3(1.24,1.12,.87),smoothstep(.02,.21,g2.g));
        float k = 1.0 - smoothstep(.70,.91,vWNy + .22*(g2.g-.15));
        // 规格未指定：复用大尺度草图给开阔山坡分出草甸与岩肩，不额外采样。
        float meadow = smoothstep(.06, .19, g2.g);
        vec3 turf = grass * mix(vec3(.61,.79,.92), vec3(1.14,1.11,.90), meadow);
        vec3 land = mix(turf, rock * vec3(.78,.79,.80), k);
        #ifdef COAST_SHORE
          float y = vWPos.y - seaLevel;
          if (y < 1.6) {
            // The bottom is visible through nearby water. Beyond the clear
            // zone the distant water must blend into sky, even over the seabed.
            if (y < 0.0 && distance(cameraPosition, vWPos) > 160.0) discard;
            vec3 sand = vec3(0.62, 0.55, 0.42);
            vec3 beach = mix(sand * 0.55, sand, smoothstep(0.05, 0.45, y));
            land = mix(beach, land, smoothstep(0.4, 1.6, y));
            land *= exp(min(y, 0.0) * vec3(0.65, 0.30, 0.22));
            if (y > -0.24 && y < 0.45) {
              float n = 0.6 * valueNoise(vWPos.xz * 1.8 + shoreTime * vec2(.12, -.18)).x
                      + 0.4 * valueNoise(vWPos.xz * 6.2 + shoreTime * vec2(-.28, .07)).x;
              float lace = smoothstep(0.45, 0.75, n) * (1.0 - smoothstep(0.0, 0.22, abs(y + 0.02)));
              float wash = 0.18 * smoothstep(-0.02, 0.08, y) * (1.0 - smoothstep(0.08, 0.45, y))
                         * smoothstep(0.36, 0.72, n);
              land = mix(land, vec3(0.86, 0.88, 0.86), min(lace + wash, 0.8));
            }
          }
        #endif
        diffuseColor.rgb *= land;
      `).replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        #ifdef ROCK_FACES
          vec3 split = (joint.x-.5)*mix(vec3(.61,-.79,0.),vec3(0.,.56,.83),wallX)
                     + (joint.y-.5)*mix(vec3(.79,.61,0.),vec3(0.,.83,-.56),wallX);
          normal = normalize(normal + mat3(viewMatrix)*split*(1.-smoothstep(.63,.95,vWNy))*.94);
        #endif
      `);
  };
  return material;
}

type Surface = keyof Manifest['track'];
type SurfaceMaps = Awaited<ReturnType<typeof loadMaps>>;

type MapSlot = 'map' | 'normalMap' | 'roughnessMap';
type LoadMap = (materials: TrackMaterials, stale: () => boolean) => Promise<void>;
const surfaceColors = { grass: 0x4E6B34, rock: 0x6E6A63, gravel: 0x8C8270, concrete: 0x9E9E98 };

// 规格未指定：触屏网页版菜单先准备路面、赛车和景物，GPU 预热期间按可见面积依次补齐地形和细节。
export class MenuTextures {
  readonly terrain: LoadMap[] = [];
  readonly details: LoadMap[] = [];

  async load(materials: TrackMaterials, stale: () => boolean) {
    for (const batch of [this.terrain, this.details]) {
      if (stale()) return;
      await Promise.all(batch.map(load => load(materials, stale)));
    }
  }
}

function configureTexture(tex: THREE.Texture, anisotropy: number) {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
}

async function loadMaps(assets: AssetManager, manifest: Manifest, name: Surface, queue?: MenuTextures) {
  const entry = manifest.track[name];
  function texture(path: string | undefined, slot: MapSlot) {
    const color = slot === 'map';
    if (!path || !queue || name === 'asphalt') return assets.loadTexture(path, color);
    // 保留着色器的贴图槽，原图到达时无需重新编译。
    const fallback = color ? surfaceColors[name] : slot === 'normalMap' ? 0x8080FF : 0xD9D9D9;
    const preview = solidTexture(fallback, color);
    const terrain = color && (name === 'grass' || name === 'rock');
    const batch = terrain ? queue.terrain : queue.details;
    batch.push(async (materials, stale) => {
      const tex = await assets.loadTexture(path, color);
      if (!tex || stale()) return;
      configureTexture(tex, preview.anisotropy);
      if (name === 'rock') materials.terrain.userData.rockMap = tex;
      else materials[name][slot] = tex;
      if (name === 'grass' && color) materials.terrain.map = tex;
      preview.dispose();
    });
    return preview;
  }
  const [map, normalMap, roughnessMap] = await Promise.all([
    texture(entry?.albedo, 'map'), texture(entry?.normal, 'normalMap'), texture(entry?.rough, 'roughnessMap'),
  ]);
  return { map, normalMap, roughnessMap };
}

export function setTrackAnisotropy(materials: TrackMaterials, anisotropy: number) {
  const textures = new Set<THREE.Texture>();
  for (const mat of Object.values<MeshStandardMaterial>(materials)) {
    for (const tex of [mat.map, mat.normalMap, mat.roughnessMap, mat.userData.rockMap]) {
      if (tex instanceof THREE.Texture) textures.add(tex);
    }
  }
  for (const tex of textures) configureTexture(tex, anisotropy);
}

function buildMaterials(quality: Quality, seaLevel?: number, maps?: Partial<Record<Surface, SurfaceMaps>>): TrackMaterials {
  const standard = (name: Surface, fallback: number, roughness: number) => {
    const textures = maps?.[name];
    return new MeshStandardMaterial({ ...textures, color: textures?.map ? 0xffffff : fallback,
      roughness: textures?.roughnessMap ? 1 : roughness, metalness: 0 });
  };
  const asphalt = standard('asphalt', 0x3A3C3F, .9);
  asphalt.normalScale.set(.8, .8);
  const anisotropy = QUALITY[quality].anisotropy;
  const materials = {
    asphalt,
    kerb: new MeshStandardMaterial({ map: kerbTexture(anisotropy), roughness: .55 }),
    grass: standard('grass', surfaceColors.grass, 1),
    gravel: standard('gravel', surfaceColors.gravel, 1),
    concrete: standard('concrete', surfaceColors.concrete, .85),
    terrain: terrainMaterial(maps?.grass?.map ?? solidTexture(surfaceColors.grass), maps?.rock?.map ?? solidTexture(surfaceColors.rock), seaLevel),
  };
  setTrackAnisotropy(materials, anisotropy);
  return materials;
}

export function createMaterials(assets: null, quality: Quality, seaLevel?: number): TrackMaterials;
export function createMaterials(assets: AssetManager, quality: Quality, seaLevel?: number, queue?: MenuTextures): Promise<TrackMaterials>;
export function createMaterials(assets: AssetManager | null, quality: Quality, seaLevel?: number, queue?: MenuTextures) {
  if (!assets) return buildMaterials(quality, seaLevel);
  return assets.loadManifest().then(async manifest => {
    const surfaces = ['asphalt', 'grass', 'gravel', 'concrete', 'rock'] as const;
    const entries = await Promise.all(surfaces.map(async name => [name, await loadMaps(assets, manifest, name, queue)] as const));
    return buildMaterials(quality, seaLevel, Object.fromEntries(entries));
  });
}
