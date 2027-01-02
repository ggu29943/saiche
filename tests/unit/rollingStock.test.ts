import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { BackSide, Box3, BufferGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Raycaster, ShaderMaterial, Vector3 } from 'three';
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

test('the packed engine has a 4-8-8-4 wheel arrangement ahead of the separate tender', async () => {
  const loco = await stock('locomotive');
  loco.updateMatrixWorld();
  const positions: number[] = [];
  for (const [key,count,radius] of [['Leading',2,.4572],['Drivers',8,.8636],['Trailing',2,.5334],['TenderWheel',7,.5334]] as const) {
    const axle = loco.children.filter(node => node.name.startsWith(key)) as Mesh[];
    expect(axle).toHaveLength(count);
    expect(new Set(axle.map(a => a.geometry)).size).toBe(1);
    for (const part of axle) {
      expect(part.position.y).toBeCloseTo(radius,4);
      const tread = new Box3().setFromObject(part,true);
      expect(tread.min.y).toBeCloseTo(0,3);
      expect(tread.max.y).toBeCloseTo(radius*2,3);
      positions.push(part.position.z);
    }
  }
  const z = positions.slice(2,10);
  expect(Math.min(...positions.slice(0,2))).toBeGreaterThan(z[7]+.8636+.4572);
  expect(Math.max(...positions.slice(10,12))).toBeLessThan(z[0]-.8636-.5334);
  expect(Math.max(...positions.slice(12))).toBeLessThan(Math.min(...positions.slice(10,12))-1.0668);
  for (let i=1; i<z.length; i++) {
    if (i===4) expect(z[i]-z[i-1]).toBeGreaterThan(2*.8636+1.01);
    else expect(z[i]-z[i-1]).toBeCloseTo(1.8288,3);
  }
});

test('both carrying trucks have axle shoulders, outboard journals and a central pivot under the frame', async () => {
  const loco = await stock('locomotive');
  loco.updateMatrixWorld();
  const up = new Vector3(0, 1, 0);
  for (const label of ['Leading', 'Trailing']) {
    const pairs = loco.children.filter(node => node.name.startsWith(label));
    expect(pairs).toHaveLength(2);
    for (const wheel of pairs) {
      const { y, z } = wheel.position;
      for (const side of [-1, 1]) {
        // The forged shoulder turns with the wheel. The outer bearing stays on the frame.
        const shoulder = new Raycaster(new Vector3(.6 * side, 0, z), up).intersectObject(wheel)[0];
        expect(shoulder.point.y).toBeLessThan(y - .14);
        const journal = new Raycaster(new Vector3(2 * side, y, z), new Vector3(-side, 0, 0))
          .intersectObject(loco)[0];
        expect(journal.object).not.toBe(wheel);
        expect(journal.point.x * side).toBeGreaterThan(1.16);
      }
    }
    const centre = pairs[0].position.clone().lerp(pairs[1].position, .5);
    const pivot = new Raycaster(new Vector3(0, 0, centre.z), up).intersectObject(loco)[0];
    expect(pivot.point.y).toBeGreaterThan(0);
    expect(pivot.point.y).toBeLessThan(centre.y);
  }
});

test('all eight driver axles have fixed inboard axleboxes clear of the moving wheel backs', async () => {
  const loco = await stock('locomotive');
  loco.updateMatrixWorld();
  const drivers = loco.children.filter(node => node.name.startsWith('Drivers'));
  expect(drivers).toHaveLength(8);
  for (const wheel of drivers) {
    const { y, z } = wheel.position;
    for (const side of [-1, 1]) {
      const below = (x: number) => new Raycaster(new Vector3(side * x, 0, z), new Vector3(0, 1, 0))
        .intersectObject(loco)[0];
      const box = below(.49);
      expect(box.object).not.toBe(wheel);
      expect(box.point.y).toBeLessThan(y - .22);
      expect(below(.21).object).toBe(wheel);
      expect(below(.76).object).toBe(wheel);
    }
  }
});

function joint(root: Group, name: string, i: number) {
  const batch = root.getObjectByName(name) as InstancedMesh;
  const position = new Vector3(), rotation = new Quaternion(), matrix = new Matrix4();
  batch.getMatrixAt(i, matrix);
  matrix.decompose(position,rotation,new Vector3());
  return { position, rotation };
}

// Each joint occupies its own plane across the engine. Check that the pins
// coincide in side elevation, including the exported pivots and batch order.
function endpoints(root: Group, name: string, i: number, span: number) {
  const { position, rotation } = joint(root, name, i);
  position.x = 0;
  return [-span/2, span/2].map(z => new Vector3(0,0,z).applyQuaternion(rotation).add(position));
}

test('all four rigid rods, eight cranks and slide guides stay aligned through a turn and a service wrap', async () => {
  const { root, motion, update } = await consist();
  const initial = motion.travel;
  const wheels = root.getObjectByName('Drivers0') as InstancedMesh;
  expect(wheels.count).toBe(8);
  const rest = [0,4].map(i=>joint(root,'Drivers0',i).rotation);
  expect(rest[0].angleTo(rest[1])).toBeGreaterThan(.5);
  for (let i=0; i<=16; ++i) {
    const phase=i*Math.PI/8;
    motion.travel=initial+.8636*phase;
    update('train',motion,i===9 ? 5100 : 0,1/60);
    root.updateMatrixWorld();
    for (const bank of [0,1]) {
      for (const side of ['Right','Left']) {
        const link = joint(root,'LinkRear'+side,bank);
        const rod = joint(root,'MainRodRear'+side,bank);
        const slide = joint(root,'SlideRear'+side,bank);
        for (let k=0; k<4; k++) {
          const wheel = joint(root,'Drivers0',bank*4+k);
          const expectRoll = rest[bank].clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),phase));
          expect(wheel.rotation.angleTo(expectRoll)).toBeLessThan(.001);
          const pin = side==='Right' ? new Vector3(0,.4064,0) : new Vector3(0,0,.4064);
          pin.applyQuaternion(wheel.rotation).add(wheel.position);
          expect(pin.y).toBeCloseTo(link.position.y,3);
          expect(pin.z).toBeCloseTo(link.position.z+(k-1.5)*1.8288,3);
          if (k===1) {
            const heel = new Vector3(0,0,-1.905).applyQuaternion(rod.rotation).add(rod.position);
            heel.x=0;
            expect(heel.distanceTo(pin)).toBeLessThan(.0005);
            const index = 2*bank + Number(side === 'Left');
            const [base, crank] = endpoints(root,'ReturnRearRight',index,Math.hypot(.4064,.168));
            const [eye, elbow] = endpoints(root,'EccentricRearRight',index,2.392);
            const [lower, upper] = endpoints(root,'RockerRearRight',index,.628);
            const pivot = new Vector3(0,1.741,wheel.position.z+2.367);
            expect(base.distanceTo(pin)).toBeLessThan(.0005);
            expect(eye.distanceTo(crank)).toBeLessThan(.0005);
            expect(elbow.distanceTo(lower)).toBeLessThan(.0005);
            expect(upper.distanceTo(pivot)).toBeLessThan(.0005);
          }
        }
        const tip = new Vector3(0,0,1.905).applyQuaternion(rod.rotation).add(rod.position);
        expect(tip.y).toBeCloseTo(.8636,3);
        expect(slide.position.y).toBeCloseTo(tip.y,3);
        // GLB centres the slide, including the piston stem from -0.159 to 2.08 m.
        expect(tip.z+.9605).toBeCloseTo(slide.position.z,3);
      }
    }
  }
});

test('distant wheels keep both rails and rejoin the moving rods at the current phase', async () => {
  const { root, motion, update } = await consist();
  const wheels = root.getObjectByName('Drivers0') as InstancedMesh;
  const far = root.getObjectByName('DistantWheels') as InstancedMesh;
  const origin = motion.travel;
  update('train',motion,-500,0);
  expect(wheels.visible).toBe(false);
  expect(far.visible).toBe(true);
  expect(far.count).toBe(38);
  for (let i=0; i<far.count; i++) {
    const {position}=joint(root,far.name,i);
    expect(Math.abs(position.x)).toBeCloseTo(.76,4);
  }
  const rest=joint(root,wheels.name,1).rotation;
  motion.travel=origin+Math.PI*.8636;
  update('train',motion,0,0);
  expect(wheels.visible).toBe(true);
  expect(far.visible).toBe(false);
  expect(joint(root,wheels.name,1).rotation.angleTo(rest)).toBeCloseTo(Math.PI,3);
});

test('passenger stock is instanced and a paused switch leaves only the right lights and plume active', async () => {
  const { root, motion, update } = await consist();
  update('train', motion, 0, .6);
  const ordinary = root.getObjectByName('endless-ordinary-train')!;
  const express = root.getObjectByName('endless-highspeed-train')!;
  const plume = ordinary.getObjectByName('StackSteam') as Mesh<BufferGeometry, ShaderMaterial>;
  const boiler = ordinary.getObjectByName('AL16') as Mesh<BufferGeometry, MeshStandardMaterial>;
  expect(boiler.castShadow && boiler.receiveShadow).toBe(true);
  expect(boiler.material.shadowSide).toBe(BackSide);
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
  const shells: Mesh<BufferGeometry, MeshStandardMaterial>[] = [];
  express.traverse(part => {
    if (part instanceof Mesh && ['Arrow', 'ArrowTrailer'].includes(part.name)) shells.push(part);
  });
  expect(shells).toHaveLength(3);
  for (const shell of shells) {
    expect(shell.castShadow && shell.receiveShadow).toBe(true);
    expect(shell.material.shadowSide).toBe(BackSide);
  }
  const lamps: Color[] = [];
  express.traverse(part => {
    if (part instanceof Mesh && part.name === 'ArrowBeams') lamps.push(part.material.emissive);
  });
  expect(lamps).toHaveLength(2);
  expect(lamps[0].b).toBeGreaterThan(lamps[0].r);
  expect(lamps[1].r).toBeGreaterThan(lamps[1].b);
});
