import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import manifest from '../../public/assets/manifest.json';
import { EMPTY_MANIFEST } from '@/assets/manifest';
import { AssetManager } from '@/assets/assetManager';
import { TRACKS } from '@/data';
import { buildProps } from '@/track/props';
import { Track } from '@/track/track';

beforeEach(() => {
  // The gantry sign and starting line use a 2D canvas even in a scene without WebGL.
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() {} }) }) });
});
afterEach(() => { vi.unstubAllGlobals(); });

async function valleyProps(available = true) {
  const path = manifest.scenery.grandstand;
  const bytes = await readFile('public/assets/' + path);
  const track = new Track(TRACKS.valley);
  const base = 'https://assets.test/';
  const assets = new AssetManager(base);
  vi.spyOn(assets, 'loadManifest').mockResolvedValue({ ...EMPTY_MANIFEST, scenery: { grandstand: path } });
  // Node's DOM shim only needs the progress event type for Three's file loader.
  vi.stubGlobal('ProgressEvent', Event);
  const load = vi.fn(async (request: Request) => {
    expect(request.url).toBe(base + path);
    return available ? new Response(new Uint8Array(bytes)) : new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', load);
  const props = await buildProps(track, (x, z) => track.heightOrEdge(x, z), assets);
  const stands = props.children.filter(object => object.name === 'grandstand');
  expect(stands).toHaveLength(2);
  return { track, stands, load, bytes };
}

function meshesOf(object: THREE.Object3D) {
  const meshes: THREE.Mesh[] = [];
  object.traverse(child => { if (child instanceof THREE.Mesh) meshes.push(child); });
  return meshes;
}

test('both valley grandstands have their local -z edge facing the circuit', async () => {
  const { track, stands } = await valleyProps();
  for (const stand of stands) {
    const local = stand.clone();
    local.position.set(0, 0, 0);
    local.quaternion.identity();
    local.updateMatrix();
    const bounds = new THREE.Box3().setFromObject(local, true);
    function edgeDistance(z: number) {
      const midX = (bounds.min.x + bounds.max.x) / 2;
      const p = stand.localToWorld(new THREE.Vector3(midX, 0, z));
      p.y = 0;
      const segment = new THREE.Line3(), closest = new THREE.Vector3();
      let nearest = Infinity;
      for (let i = 0; i < track.count; i++) {
        const a = track.pos[i], b = track.pos[(i + 1) % track.count];
        segment.start.set(a[0], 0, a[2]);
        segment.end.set(b[0], 0, b[2]);
        segment.closestPointToPoint(p, true, closest);
        nearest = Math.min(nearest, closest.distanceToSquared(p));
      }
      return Math.sqrt(nearest);
    }
    expect(edgeDistance(bounds.min.z)).toBeLessThan(edgeDistance(bounds.max.z));
  }
});

test('the shipped Meshopt grandstand fits its footprint and budgets and is shared by both placements', async () => {
  const { stands, load, bytes } = await valleyProps();
  const header = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  expect(header.extensionsRequired).toContain('EXT_meshopt_compression');
  expect(bytes.byteLength).toBeLessThanOrEqual(300_000);
  expect(load).toHaveBeenCalledTimes(1);

  const local = stands[0].children[0].clone();
  const bounds = new THREE.Box3().setFromObject(local, true);
  const size = bounds.getSize(new THREE.Vector3());
  expect(bounds.min.y).toBeCloseTo(0, 6);
  expect(size.x).toBeLessThanOrEqual(30);
  expect(size.y).toBeLessThanOrEqual(10);
  expect(size.z).toBeLessThanOrEqual(12);

  const [first, second] = stands.map(meshesOf);
  expect(second).toHaveLength(first.length);
  expect(second[0]).not.toBe(first[0]);
  const materials = new Set<THREE.Material>();
  let triangles = 0;
  let darkest = 1, brightest = 0, maxTint = 0;
  for (const [i, mesh] of first.entries()) {
    expect(mesh.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect((mesh.material as THREE.MeshStandardMaterial).vertexColors).toBe(true);
    const colors = mesh.geometry.getAttribute('color');
    expect(colors.count).toBe(mesh.geometry.getAttribute('position').count);
    for (let v = 0; v < colors.count; v++) {
      const shade = colors.getX(v);
      darkest = Math.min(darkest, shade);
      brightest = Math.max(brightest, shade);
      maxTint = Math.max(maxTint, Math.abs(shade - colors.getY(v)), Math.abs(shade - colors.getZ(v)));
    }
    materials.add(mesh.material as THREE.Material);
    triangles += (mesh.geometry.index ?? mesh.geometry.getAttribute('position')).count / 3;
    expect(second[i].geometry).toBe(mesh.geometry);
    expect(second[i].material).toBe(mesh.material);
    expect(mesh.castShadow && mesh.receiveShadow).toBe(true);
  }
  expect(materials.size).toBe(first.length);
  expect(materials.size).toBeLessThanOrEqual(5);
  expect(triangles).toBeGreaterThan(12);
  expect(triangles).toBeLessThanOrEqual(14_485); // count before the vertex AO bake
  expect(maxTint).toBe(0);
  expect(darkest).toBeGreaterThanOrEqual(0.55);
  expect(darkest).toBeLessThan(brightest);
  expect(brightest).toBe(1);
});

test('a missing grandstand file retains the original grey box', async () => {
  const { stands } = await valleyProps(false);
  for (const stand of stands) {
    expect(stand).toBeInstanceOf(THREE.Mesh);
    const [mesh] = meshesOf(stand);
    expect(mesh.geometry).toBeInstanceOf(THREE.BoxGeometry);
    mesh.geometry.computeBoundingBox();
    const bounds = mesh.geometry.boundingBox!;
    expect(bounds.min.toArray()).toEqual([-15, 0, -6]);
    expect(bounds.max.toArray()).toEqual([15, 8, 6]);
    expect((mesh.material as THREE.MeshStandardMaterial).color.getHexString()).toBe('5a5f66');
  }
});
