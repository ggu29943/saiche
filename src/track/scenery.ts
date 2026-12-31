import * as THREE from 'three';
import { boulder } from '@/render/geology';
import { hash2 } from '@/math/noise';
import { QUALITY, type Quality } from '@/render/quality';
import type { AssetManager } from '@/assets/assetManager';
import { buildDistantForest, obstructionAttribute } from './forestMesh';
import { lightFoliage, type CanopyLight } from '@/render/foliage';
import { TreeShadows } from './treeShadows';
import { makeTreeModel, TreeCluster, treeSize } from './trees';
import { planScenery, type Candidate } from './sceneryPlan';
import type { Track } from './track';

function placements(items: Candidate[], center: THREE.Vector3, seed: number) {
  const matrices = new THREE.InstancedBufferAttribute(new Float32Array(items.length * 16), 16);
  const pose = new THREE.Object3D();
  items.forEach(({ x, y, z, scale }, i) => {
    pose.position.set(x, y, z).sub(center);
    pose.rotation.y = hash2(Math.round(x), Math.round(z), seed + 1) * 2 * Math.PI;
    pose.scale.setScalar(scale);
    pose.updateMatrix();
    pose.matrix.toArray(matrices.array, i * 16);
  });
  return matrices;
}

type MeshMaterial = THREE.Material | THREE.Material[];
interface Part { geometry: THREE.BufferGeometry; material: MeshMaterial }

function instance(name: string, part: Part, matrices: THREE.InstancedBufferAttribute, castShadow: boolean) {
  const mesh = new THREE.InstancedMesh(part.geometry, part.material, 0);
  mesh.name = name;
  mesh.instanceMatrix = matrices;
  mesh.count = matrices.count;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function modelParts(model: THREE.Group, tree: boolean, name: string, light: CanopyLight) {
  const parts: Part[] = [];
  const form = treeSize(name), size = new THREE.Vector2(form.height * form.aspect, form.height);
  const treeMaterials = new Map<THREE.Material, THREE.Material>();
  function lightTreePart(source: THREE.Material) {
    const cached = treeMaterials.get(source);
    if (cached) return cached;
    // glTF MASK foliage can also carry KHR_materials_unlit. Preserve the cutout
    // and its colours while giving it the same lighting as the native canopy.
    const mat = source instanceof THREE.MeshBasicMaterial ? new THREE.MeshLambertMaterial({
      name: source.name, color: source.color, map: source.map, alphaMap: source.alphaMap,
      alphaTest: source.alphaTest, vertexColors: source.vertexColors, opacity: source.opacity,
      transparent: source.transparent, side: source.side, depthWrite: source.depthWrite,
    }) : source;
    const leaves = mat.alphaTest > 0 || source.userData.gltfAlphaMode === 'MASK';
    if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshLambertMaterial) {
      mat.emissive.setHex(0);
      mat.emissiveMap = null;
      lightFoliage(mat, size, light, leaves ? 'mesh' : 'bark');
    }
    if (leaves) { mat.alphaToCoverage = false; mat.side = THREE.DoubleSide; }
    treeMaterials.set(source, mat);
    return mat;
  }
  model.updateMatrixWorld(true);
  model.traverseVisible(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const source: MeshMaterial = node.material;
    const material = tree ? (Array.isArray(source) ? source.map(lightTreePart) : lightTreePart(source)) : source;
    // Bake the authored hierarchy once so every part shares the exact same instance matrices.
    const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
    if (node.matrixWorld.determinant() < 0) {
      if (!geometry.index) geometry.setIndex(Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i));
      const index = geometry.getIndex()!;
      for (let i = 0; i < index.count; i += 3) {
        const second = index.getX(i + 1);
        index.setX(i + 1, index.getX(i + 2));
        index.setX(i + 2, second);
      }
    }
    parts.push({ geometry, material });
  });
  return parts;
}

function treeCells(items: Candidate[]) {
  const cells = new Map<string, Candidate[]>();
  // 规格未指定：按 96 米分区，让镜头只绘制可见林地，并按分区切换远景树。
  for (const tree of items) {
    const key = Math.floor(tree.x / 96) + ',' + Math.floor(tree.z / 96);
    const cell = cells.get(key);
    if (cell) cell.push(tree);
    else cells.set(key, [tree]);
  }
  return cells.values();
}

function treeLod(name: string, model: ReturnType<typeof makeTreeModel>, matrices: THREE.InstancedBufferAttribute, occlusion: THREE.InstancedBufferAttribute, quality: Quality) {
  const shadows = QUALITY[quality].treeShadows;
  const near = instance(name, { geometry: model.canopy, material: model.solid }, matrices, shadows);
  const far = instance(name + '-distant', { geometry: model.distant, material: model.leaves }, matrices, shadows);
  const proxy = instance(name + '-proxy', { geometry: model.proxy, material: model.plain }, matrices, shadows);
  near.instanceColor = far.instanceColor = proxy.instanceColor = occlusion;
  far.receiveShadow = false;
  far.visible = proxy.visible = false;
  const cluster = new TreeCluster(model, proxy);
  cluster.addLevel(near, 0);
  cluster.addLevel(far, quality === 'high' ? 125 : quality === 'medium' ? 93 : 85, .10);
  cluster.setShadowDetail(quality);
  return cluster;
}

async function buildVariant(name: string, items: Candidate[], trees: boolean, seed: number, quality: Quality, assets: AssetManager, light: CanopyLight, stone?: THREE.Material) {
  const group = new THREE.Group();
  const model = await assets.loadScenery(name);
  const parts = model ? modelParts(model, trees, name, light) : [];
  let fallback: ReturnType<typeof makeTreeModel> | undefined;
  if (!model && trees) {
    const [sprays, card] = await Promise.all([
      assets.loadTexture('scenery/tree_sprays.png', true), assets.loadTexture('scenery/' + name + '.png', true),
    ]);
    fallback = makeTreeModel(name, sprays, card, light);
  } else if (!model) {
    parts.push({ geometry: boulder(seed+name.charCodeAt(name.length-1), true).scale(1.45,.95,1.22),
      material: stone ?? new THREE.MeshStandardMaterial({ color: '#7A7A72', vertexColors:true }) });
  }
  if (fallback?.ready) {
    const shadows = new TreeShadows(fallback.distant, fallback.leaves, placements(items, new THREE.Vector3(), seed), light.sun);
    shadows.visible = quality !== 'high';
    group.add(shadows);
  }
  for (const batch of trees ? treeCells(items) : [items]) {
    const center = new THREE.Vector3();
    if (trees) {
      for (const item of batch) { center.x += item.x; center.y += item.y; center.z += item.z; }
      center.divideScalar(batch.length);
    }
    const matrices = placements(batch, center, seed);
    const occlusion = trees ? obstructionAttribute(batch) : null;
    const cell = fallback ? treeLod(name, fallback, matrices, occlusion!, quality) : new THREE.Group();
    if (!fallback) {
      for (const part of parts) {
        const mesh = instance(name, part, matrices, trees && QUALITY[quality].treeShadows);
        if (trees) mesh.instanceColor = occlusion;
        cell.add(mesh);
      }
    }
    cell.position.copy(center);
    cell.updateMatrix();
    cell.matrixAutoUpdate = false;
    group.add(cell);
  }
  return group;
}

export async function placeScenery(track: Track, heightAt: (x: number, z: number) => number,
  quality: Quality, assets: AssetManager, light: CanopyLight, plan = planScenery(track, heightAt, quality), stone?: THREE.Material) {
  const group = new THREE.Group();
  group.name = 'scenery';
  const seed = track.data.scenery.seed;
  const tasks: Promise<THREE.Group>[] = [];
  for (const kind of ['trees', 'rocks'] as const) {
    const trees = kind === 'trees';
    const items = plan[kind];
    if (trees) {
      const forest = plan.forest;
      console.info('[scenery] trees', items.length, 'distant', forest.length);
      tasks.push(buildDistantForest(track, forest, assets, light));
    }
    for (const name of track.data.scenery[kind].models) {
      const variant = items.filter(p => p.model === name);
      if (variant.length) tasks.push(buildVariant(name, variant, trees, seed, quality, assets, light, stone));
    }
  }
  for (const variant of await Promise.all(tasks)) group.add(variant);
  return group;
}
