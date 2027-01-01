import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { Box3, BufferGeometry, Color, Group, InstancedMesh, Mesh, Quaternion, ShaderMaterial, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { EndlessRailMotion } from '@/game/endlessRailMotion';
import { rollingStock } from '@/render/rollingStock';

async function stock(id: string) {
  const bytes = await readFile(`public/assets/scenery/endless-${id}.glb`);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return (await loader.parseAsync(new Uint8Array(bytes).buffer, '')).scene;
}

async function consist() {
  const [steam, coach, cab, trailer] = await Promise.all(
    ['locomotive', 'coach', 'highspeed-cab', 'highspeed-coach'].map(stock));
  const root = new Group(), motion = new EndlessRailMotion();
  const update = rollingStock(root, { sky: new Color(), sun: new Vector3(1, 1, 0) }, -26,
    () => { throw Error('unexpected substitute'); }, steam, coach, cab, trailer);
  return { root, motion, update };
}

test('packed wheel treads meet both rails and the raised collector meets the contact line', async () => {
  for (const id of ['locomotive', 'coach', 'highspeed-cab', 'highspeed-coach']) {
    const model = await stock(id);
    const box = new Box3().setFromObject(model, true);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y + .36).toBeLessThanOrEqual(7.251);
    const treads = new Set<number>(), p = new Vector3();
    model.traverse(part => {
      if (!(part instanceof Mesh)) return;
      const pos = part.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).applyMatrix4(part.matrixWorld);
        if (p.y < .005 && Math.abs(Math.abs(p.x)-.76) < .1) treads.add(Math.sign(p.x));
      }
    });
    expect(treads.size).toBe(2);
    if (id === 'highspeed-coach') expect(box.max.y + .36).toBeCloseTo(7.25, 3);
  }
});

test('quartering and both rigid rods stay aligned through a turn and a service wrap', async () => {
  const { root, motion, update } = await consist();
  const initial = motion.travel;
  for (let i = 0; i <= 16; ++i) {
    const phase = i*Math.PI/8;
    motion.travel = initial + .93*phase;
    update('train', motion, i === 9 ? 5100 : 0, 1/60);
    root.updateMatrixWorld();
    const wheel = root.getObjectByName('Drivers1')!;
    for (const name of ['Right', 'Left']) {
      const pin = root.getObjectByName('Pin'+name)!;
      const slide = root.getObjectByName('Slide'+name)!;
      const rod = root.getObjectByName('MainRod'+name)!;
      const offset = name === 'Right' ? new Vector3(0,.36,0) : new Vector3(0,0,.36);
      const crank = offset.applyQuaternion(wheel.quaternion).add(wheel.position);
      expect(pin.position.distanceTo(crank)).toBeLessThan(.0005);
      const tip = new Vector3(0,0,3.38).applyQuaternion(rod.getWorldQuaternion(new Quaternion())).add(crank);
      expect(tip.y).toBeCloseTo(.93, 3);
      // The slide pivot is 0.43425 m behind its packed mesh centre.
      expect(tip.z + .43425).toBeCloseTo(slide.position.z, 3);
    }
  }
});

test('passenger stock is instanced and a paused switch leaves only the right lights and plume active', async () => {
  const { root, motion, update } = await consist();
  update('train', motion, 0, .6);
  const ordinary = root.getObjectByName('endless-ordinary-train')!;
  const express = root.getObjectByName('endless-highspeed-train')!;
  const plume = ordinary.getObjectByName('StackSteam') as Mesh<BufferGeometry, ShaderMaterial>;
  const age = plume.material.uniforms.age.value;
  expect((ordinary.getObjectByName('Saloon') as InstancedMesh).count).toBe(5);
  expect(ordinary.visible).toBe(true);
  update('train', motion, 0, 0);
  expect(plume.material.uniforms.age.value).toBe(age);
  update('highSpeed', motion, 0, 0);
  expect(ordinary.visible).toBe(false);
  expect(express.visible).toBe(true);
  expect((express.getObjectByName('ArrowTrailer') as InstancedMesh).count).toBe(4);
  expect((express.getObjectByName('Collector') as InstancedMesh).count).toBe(2);
  const lamps: Color[] = [];
  express.traverse(part => {
    if (part instanceof Mesh && part.name === 'ArrowBeams') lamps.push(part.material.emissive);
  });
  expect(lamps).toHaveLength(2);
  expect(lamps[0].b).toBeGreaterThan(lamps[0].r);
  expect(lamps[1].r).toBeGreaterThan(lamps[1].b);
});
