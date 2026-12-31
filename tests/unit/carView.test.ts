import { expect, test, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Box3, Color, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PerspectiveCamera, Quaternion, Raycaster, Vector3 } from 'three';
import { EMPTY_MANIFEST } from '@/assets/manifest';
import { CARS } from '@/data';
import { Vehicle } from '@/physics/vehicle';
import { CarView } from '@/render/carView';
import { GhostView } from '@/render/ghostView';
import { buildPlaceholderCar } from '@/render/placeholderCar';

const cfg = CARS.hatch;
const manifest = { ...EMPTY_MANIFEST, cars: { hatch: { model: 'custom/hatch.glb' } } };
const assets = (model: Group | null) => ({
  loadManifest: async () => manifest,
  loadGLB: vi.fn(async () => model),
});

test.each(['#7FD1FF', '#C9A2FF'])('ghost %s keeps its tint and fades with actual overlap', async color => {
  const car = await CarView.load(cfg, 'valley', assets(null));
  const ghost = new GhostView(car, color);
  const body = ghost.root.getObjectByName('body') as Mesh;
  const material = body.material as MeshStandardMaterial;
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.75, -5.6);
  const driver = { car: car.carRoot, camera, mode: 'chase' as const, dt: 1 / 60 };
  expect(material.color.equals(new Color(color))).toBe(true);
  const move = (x: number, z: number) => {
    ghost.update({ pos: [x, 0, z], q: [1, 0, 0, 0] }, driver);
    return material.opacity;
  };
  expect(move(2, 0)).toBe(.35);
  expect(move(1.8, 0)).toBe(.35);
  const quarter = move(1.35, 0);
  const half = move(.9, 0);
  expect(quarter).toBeLessThan(.35);
  expect(half).toBeLessThan(quarter);
  expect(half).toBeGreaterThan(0);
  expect(move(.15, 0)).toBe(0);
  expect(ghost.root.visible).toBe(false);
  expect(move(0, 0)).toBe(0);
  expect(move(2, 0)).toBeGreaterThan(0);
  expect(material.opacity).toBeLessThan(.35);
  for (let i = 0; i < 10; i++) move(2, 0);
  expect(material.opacity).toBe(.35);
  expect(move(0, -4.3)).toBeLessThan(.35);
  expect(material.opacity).toBeGreaterThan(0);
  ghost.update(null, driver);
  expect(ghost.root.visible).toBe(false);
  ghost.dispose();
});

test('loads the manifest model, prepares all materials, and updates paint and lamps per car', async () => {
  const model = buildPlaceholderCar(cfg);
  const tail = new Mesh(undefined, new MeshStandardMaterial({ name: 'light_tail' }));
  model.getObjectByName('body')!.add(tail);
  const coastModel = model.clone();
  const loader = assets(model);
  const view = await CarView.load(cfg, 'valley', loader);
  const coast = await CarView.load(cfg, 'coast', assets(coastModel));
  expect(loader.loadGLB).toHaveBeenCalledWith('custom/hatch.glb');
  expect(view.source).toBe('glb');
  expect(view.modelOffset.children[0]).toBe(model);
  expect(cfg.wheels.map(w => model.getObjectByName('wheel_' + w.id)?.name))
    .toEqual(['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']);
  const material = (group: Group, name: string) => (group.getObjectByName(name) as Mesh).material as MeshStandardMaterial;
  expect(material(model, 'body')).toBeInstanceOf(MeshPhysicalMaterial);
  expect(view.paint).toMatchObject({ metalness: .05, roughness: .35, clearcoat: 1, clearcoatRoughness: .06 });
  view.setPaint(2);
  expect(material(model, 'body')).toBe(view.paint);
  expect(view.paint.color.equals(new Color(cfg.visual.paints[2]))).toBe(true);
  view.setPaint(99);
  expect(view.selectedPaint).toBe(2);
  expect(coast.selectedPaint).toBe(0);
  expect(coast.paint.color.equals(new Color(cfg.visual.paints[0]))).toBe(true);
  expect(material(model, 'cabin')).toMatchObject({ name: 'glass', transparent: true, opacity: 0.45 });
  expect(material(model, 'head_L').emissiveIntensity).toBe(0.3);
  expect(material(coastModel, 'head_L').emissiveIntensity).toBe(2);
  expect(tail.material.emissiveIntensity).toBe(0.8);
  const wheels = new Vehicle(cfg).wheels;
  view.update({ pos: [0, 0, 0], q: [1, 0, 0, 0] }, wheels, 1, 0.06);
  expect(material(model, 'brake_L').emissiveIntensity).toBe(4);
  expect(material(coastModel, 'brake_L').emissiveIntensity).toBe(0.4);
  view.update({ pos: [0, 0, 0], q: [1, 0, 0, 0] }, wheels, 1, 0.05);
  expect(material(model, 'brake_L').emissiveIntensity).toBe(0.4);
});

test('wheel centres follow suspension and rotations preserve the loaded rest orientation', () => {
  const model = buildPlaceholderCar(cfg);
  const front = model.getObjectByName('wheel_FL')!;
  const rest = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.25);
  front.quaternion.copy(rest);
  const caliper = new Group();
  caliper.name = 'caliper_FL';
  model.add(caliper);
  const view = new CarView(cfg, model);
  const wheels = new Vehicle(cfg).wheels;
  Object.assign(wheels[0], { lenPrev: 0.12, len: 0.22, steer: 0.3, rot: Math.PI / 2 });
  view.update({ pos: [0, cfg.cgHeight, 0], q: [1, 0, 0, 0] }, wheels, 0.5);
  const [x, y, z] = cfg.wheels[0].mount;
  const center = front.getWorldPosition(new Vector3());
  expect(center.x).toBeCloseTo(x);
  expect(center.y).toBeCloseTo(y - 0.17 + cfg.cgHeight);
  expect(center.z).toBeCloseTo(z);
  const steer = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.3);
  const spin = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  expect(front.quaternion.angleTo(steer.clone().multiply(spin).multiply(rest))).toBeCloseTo(0);
  expect(caliper.quaternion.angleTo(steer)).toBeCloseTo(0);
  expect(caliper.position.equals(front.position)).toBe(true);
});

test('a missing or incomplete GLB uses the same animated placeholder hierarchy', async () => {
  for (const unavailable of [null, new Group()]) {
    const car = await CarView.load(cfg, 'valley', assets(unavailable));
    expect(car.source).toBe('placeholder');
    expect(car.carRoot.getObjectByName('body')).toBeInstanceOf(Mesh);
    expect(car.carRoot.getObjectByName('wheel_RR')).toBeDefined();
  }
});

function sectionBounds(mesh: Mesh, axis: 'x' | 'y' | 'z', value: number) {
  const positions = mesh.geometry.getAttribute('position');
  const points = Array.from({ length: positions.count }, (_, i) =>
    new Vector3().fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld));
  const indices = mesh.geometry.getIndex()!;
  const bounds = new Box3(), point = new Vector3();
  for (let i = 0; i < indices.count; i += 3) {
    for (let edge = 0; edge < 3; edge++) {
      const a = points[indices.getX(i + edge)], b = points[indices.getX(i + (edge + 1) % 3)];
      if ((a[axis] > value) === (b[axis] > value)) continue;
      point.lerpVectors(a, b, (value - a[axis]) / (b[axis] - a[axis]));
      bounds.expandByPoint(point);
    }
  }
  return bounds;
}

function expectRoundedOutline(splitter: Mesh, halfWidth: number, radius: number) {
  // A vertical cut through the leading lip gives the silhouette seen from above.
  const centerX = halfWidth - radius;
  const joinX = centerX + radius * Math.sin(Math.PI / 12);
  for (const sign of [-1, 1]) {
    const centerZ = sectionBounds(splitter, 'x', sign * joinX).max.z - radius * Math.cos(Math.PI / 12);
    for (const angle of [30, 50, 70, 85]) {
      const x = centerX + radius * Math.sin(angle * Math.PI / 180);
      const z = sectionBounds(splitter, 'x', sign * x).max.z;
      expect(Math.abs(Math.hypot(x - centerX, z - centerZ) - radius)).toBeLessThan(.01);
    }
  }
  return joinX;
}

const dimensions = [
  { id: 'hatch', length: 4.263189, width: 1.80, bumper: 1.743817, roof: 1.24, height: 1.498, hood: [1.178, 1.425], edge: .84, glass: .93790, exposure: .10 },
  { id: 'rally', length: 4.658799, width: 1.84, bumper: 1.743239, roof: 1.26, height: 1.47, hood: [1.219, 1.238], edge: .84, glass: .98439, exposure: .15 },
  { id: 'coupe', length: 4.443928, width: 1.87, bumper: 1.806020, roof: 1.22, height: 1.30, hood: [1.107, 1.150], edge: .73, glass: .87096, exposure: .15 },
] as const;

async function loadPackedCar(id: string) {
  const bytes = await readFile(`public/assets/cars/${id}/${id}.glb`);
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(new Uint8Array(bytes).buffer, '');
  gltf.scene.updateMatrixWorld(true);
  return gltf;
}

test('the depth pass reuses one simplified shell and restores the full paint for both drivers', async () => {
  const { scene } = await loadPackedCar('coupe');
  const other = scene.clone();
  const body = scene.getObjectByName('body_paint') as Mesh;
  const opponent = other.getObjectByName('body_paint') as Mesh;
  const geometry = body.geometry;
  const surface = geometry.index!;
  new CarView(CARS.coupe, scene);
  const combined = geometry.index!;
  new CarView(CARS.coupe, other, 'valley', true);
  expect(opponent.geometry).toBe(geometry);
  expect(geometry.index).toBe(combined);
  expect(combined.array.subarray(0, surface.count)).toEqual(surface.array);
  const shadow = combined.count - surface.count;
  expect(shadow).toBeGreaterThan(0);
  expect(shadow).toBeLessThan(surface.count);
  for (const mesh of [body, opponent]) {
    const pass: Parameters<Mesh['onBeforeShadow']> =
      [null!, null!, null!, null!, geometry, mesh.material as MeshPhysicalMaterial, null!];
    expect(geometry.drawRange).toEqual({ start: 0, count: surface.count });
    mesh.onBeforeShadow(...pass);
    expect(geometry.drawRange).toEqual({ start: surface.count, count: shadow });
    mesh.onAfterShadow(...pass);
    expect(geometry.drawRange).toEqual({ start: 0, count: surface.count });
  }
});

// Front-view columns through each lens' lower and upper extrema and through
// the closest points of the flange/splitter and main/upper grille pairs.
test.each([
  { id: 'hatch', glassX: [.64323, .67873], base: .57145, height: .190, gaps: [[.50941, .18815, .010], [0, .51722, .030]] },
  { id: 'coupe', glassX: [.51475, .80106], base: .47129, height: .1773, gaps: [[.64365, .18539, .005]] },
  { id: 'rally', glassX: [.55604, .63302], base: .56127, height: .190, gaps: [[.44486, .22172, .010], [0, .49745, .030]] },
])('the packed $id exposes the taller lenses and leaves paint between the intake trims', async ({ id, glassX, base, height, gaps }) => {
  const { scene } = await loadPackedCar(id);
  const front = ['front_bumper', 'headlamp_cover', 'headlamp_seal', 'satin_graphite', 'lamp_housing', 'weatherstrip']
    .map(name => scene.getObjectByName('body_' + name)!);
  const [paint, glass] = front;
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
  function surface(x: number, y: number) {
    ray.ray.origin.set(x, y, 3);
    return ray.intersectObjects(front)[0]?.object;
  }
  function boundary(x: number, inside: number, outside: number, part: typeof glass) {
    expect(surface(x, inside)).toBe(part);
    expect(surface(x, outside)).not.toBe(part);
    for (let i = 0; i < 10; i++) {
      const y = (inside + outside) / 2;
      if (surface(x, y) === part) inside = y;
      else outside = y;
    }
    return (inside + outside) / 2;
  }
  const box = new Box3().setFromObject(glass, true);
  if (id === 'coupe') {
    expect(box.min.y).toBeCloseTo(.470, 4);
    expect(box.max.y).toBeCloseTo(.650, 4);
    const positions = (glass as Mesh).geometry.getAttribute('position');
    const right = new Box3(), point = new Vector3();
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(glass.matrixWorld);
      if (point.x > 0) right.expandByPoint(point);
    }
    expect(right.max.x - right.min.x).toBeCloseTo(.5916, 4);
  }
  if (id === 'rally') {
    // The lower bonnet rolls onto the existing lamps at their original depth.
    expect(box.min.z).toBeCloseTo(1.98910, 4);
    expect(box.max.z).toBeCloseTo(2.19626, 4);
  }
  for (const sign of [-1, 1]) {
    // The packed cover includes a hidden skirt. Measure the exposed glass.
    const bottom = boundary(sign*glassX[0], box.min.y+.018, box.min.y-.001, glass);
    const top = boundary(sign*glassX[1], box.max.y-.018, box.max.y+.001, glass);
    expect(bottom).toBeCloseTo(base, 3);
    expect(top-bottom).toBeCloseTo(height, 3);
    for (const [col, lower, gap] of gaps) {
      const x = sign*col, upper = lower+gap;
      const a = boundary(x, lower+.0002, lower-.002, paint);
      const b = boundary(x, upper-.001, upper+.002, paint);
      expect(b-a).toBeGreaterThanOrEqual(gap);
      expect(b-a).toBeCloseTo(gap, 3);
    }
    if (id === 'coupe') {
      // Closest vertical clearance between the corner duct and the lamp aperture.
      const x = sign*.77379;
      const duct = boundary(x, .426, .419, paint);
      const aperture = boundary(x, .486, .495, paint);
      expect(aperture-duct).toBeGreaterThanOrEqual(.030);
      // The pointed main surround passes beneath the inner lip of each duct.
      expect(surface(sign*.605, .241)).toBe(paint);
    }
  }
});

test.each(dimensions)('the $id bonnet and fenders crown outwards all the way to the fixed windscreen', async ({ id, edge, glass, exposure }) => {
  const { scene } = await loadPackedCar(id);
  const bonnet = scene.getObjectByName('body_bonnet') as Mesh;
  const front = sectionBounds(bonnet, 'x', 0).max.z - .0001; // Ray just inside the rolled lip.
  const screen = sectionBounds(scene.getObjectByName('body_windscreen') as Mesh, 'x', 0);
  const rear = screen.max.z;
  const axle = scene.getObjectByName('wheel_FL')!.getWorldPosition(new Vector3()).z;
  const down = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  function height(x: number, z: number) {
    down.ray.origin.set(x, 2, z);
    return down.intersectObject(bonnet)[0].point.y;
  }
  const nose = height(0, front), foot = screen.min.y, axleY = height(0, axle);
  expect(nose).toBeCloseTo(edge, 3);
  expect(foot).toBeCloseTo(glass, 4);
  expect(height(0, rear + .0001)).toBeCloseTo(foot, 3);
  expect(foot - nose).toBeLessThanOrEqual(exposure);
  const crown = height(0, (front + rear) / 2) - (foot + nose) / 2;
  expect(crown).toBeGreaterThanOrEqual(.015);
  expect(crown).toBeLessThanOrEqual(.025);
  expect((axleY - nose) / (front - axle)).toBeGreaterThan((foot - axleY) / (axle - rear));
  for (const offset of [0, .05]) {
    let lastRise = Infinity;
    for (let z = front - offset; z - .1 > rear; z -= .1) {
      const rise = height(0, z - .1) - height(0, z);
      expect(rise).toBeGreaterThan(0);
      expect(rise).toBeLessThan(lastRise);
      lastRise = rise;
    }
  }
  // Probe the painted metal alone so the rally intake cannot mask a low centre.
  for (const z of [rear + .001, axle, axle + .20, front - .10]) {
    const side = sectionBounds(bonnet, 'z', z).max.x;
    for (const sign of [-1, 1]) {
      let previous = height(0, z);
      for (const fraction of [.10, .25, .50, .75, .90, .98, .997]) {
        const y = height(sign * fraction * side, z);
        expect(y).toBeLessThan(previous);
        previous = y;
      }
    }
  }
  // The flank must close on the fender above the wheel opening on both sides.
  const half = sectionBounds(bonnet, 'z', axle).max.x;
  const flank = scene.getObjectByName('body_paint')!;
  for (const sign of [-1, 1]) {
    const ray = new Raycaster(new Vector3(sign * 1.5, height(sign * .995 * half, axle) - .008, axle), new Vector3(-sign, 0, 0));
    expect(sign * ray.intersectObject(flank)[0].point.x).toBeGreaterThan(half - .01);
  }
});

test.each(dimensions)('the packed $id meets its body dimensions and covers all four tyres', async ({ id, length, width, bumper, roof, height, hood }) => {
  const gltf = await loadPackedCar(id);
  expect(gltf.parser.json.extensionsRequired).toContain('EXT_meshopt_compression');
  const bounds = new Box3().setFromObject(gltf.scene, true);
  expect(bounds.max.z - bounds.min.z).toBeCloseTo(length, 4);
  expect(bounds.max.y).toBeCloseTo(height, 3);
  const body = gltf.scene.getObjectByName('body')!;
  const shell = new Box3();
  for (const part of body.children) if (!part.name.startsWith('body_mirror_')) shell.expandByObject(part, true);
  expect(shell.max.x - shell.min.x).toBeCloseTo(width, 3);
  if (id === 'rally') {
    const paint = body.getObjectByName('body_paint') as Mesh;
    for (const z of [-.45, 0, .45]) expect(sectionBounds(paint, 'z', z).getSize(new Vector3()).x).toBeCloseTo(1.8, 3);
  }
  const roofBox = new Box3().setFromObject(body.getObjectByName('body_crowned_roof_panel')!, true);
  expect(roofBox.max.x - roofBox.min.x).toBeCloseTo(roof, 3);
  if (id === 'hatch') {
    const panel = body.getObjectByName('body_crowned_roof_panel')!;
    const down = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
    const roofY = (x: number) => {
      down.ray.origin.set(x, 2, -.62); // Across the same section near the B pillar.
      return down.intersectObject(panel)[0].point.y;
    };
    const center = roofY(0);
    for (const sign of [-1, 1]) {
      expect(center - roofY(sign*.1)).toBeGreaterThan(0);
      expect(center - roofY(sign*.2)).toBeLessThan(.01);
      expect(center - roofY(sign*.4)).toBeGreaterThan(.02);
      expect(center - roofY(sign*.4)).toBeLessThan(.03);
    }
  }
  const cornerX = expectRoundedOutline(body.getObjectByName('body_satin_graphite') as Mesh, bumper / 2, id === 'coupe' ? .30 : .25);
  for (const [end, lamp] of [['front', 'head'], ['rear', 'tail']]) {
    const skin = body.getObjectByName('body_' + end + '_bumper') as Mesh;
    const light = new Box3().setFromObject(body.getObjectByName('body_light_' + lamp)!, true);
    for (const y of [light.min.y, (light.min.y + light.max.y) / 2, light.max.y]) {
      const span = sectionBounds(skin, 'y', y).getSize(new Vector3()).x;
      expect(span).toBeGreaterThanOrEqual(width - .10);
      if (end === 'front') {
        expect(span).toBeCloseTo(bumper, 3);
        // The headlamps sit in openings in the paint. Their flush cover and seal form the face there.
        const face = [skin, ...['headlamp_cover', 'headlamp_seal'].map(name => body.getObjectByName('body_' + name)!)];
        const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
        const noseZ = (x: number) => {
          ray.ray.origin.set(x, y, 3);
          return ray.intersectObjects(face)[0].point.z;
        };
        for (const sign of [-1, 1]) {
          const lead = noseZ(0) - noseZ(sign * cornerX);
          expect(lead).toBeGreaterThanOrEqual(.08);
          expect(lead).toBeLessThanOrEqual(.10);
        }
      }
    }
  }
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  for (const wheel of CARS[id].wheels) {
    const hub = gltf.scene.getObjectByName('wheel_' + wheel.id)!;
    const tyre = hub.children.find(part => part instanceof Mesh && part.material.name === 'tyre_rubber')!;
    const box = new Box3().setFromObject(tyre, true);
    expect(box.max.x - box.min.x).toBeCloseTo(id === 'rally' ? .255 : CARS[id].wheel.width, 3);
    const edgeInset = id === 'rally' ? .003 : .001;
    const x = wheel.mount[0] > 0 ? box.max.x - edgeInset : box.min.x + edgeInset;
    for (const t of [.1, .2, .3, .4, .5, .6, .7, .8, .9]) {
      ray.ray.origin.set(x, 2, box.min.z + (box.max.z - box.min.z)*t);
      const rubber = ray.intersectObject(tyre)[0], arch = ray.intersectObject(body)[0];
      expect(arch?.point.y).toBeGreaterThan(rubber.point.y);
    }
  }
  for (const pane of ['windscreen', 'rear_windscreen', 'door_glass_L', 'door_glass_R', 'quarter_glass_L', 'quarter_glass_R']) {
    const window = gltf.scene.getObjectByName('body_' + pane) as Mesh;
    expect(window.geometry.getAttribute('position').count).toBeGreaterThan(2);
    expect(window.material).toMatchObject({ name: 'glass' });
  }
  const view = new CarView(CARS[id], gltf.scene);
  expect(view.hoodMount.y).toBeCloseTo(hood[0], 3);
  expect(view.hoodMount.z).toBeCloseTo(hood[1], 3);
});

test.each(dimensions)('the $id finish survives instancing, recolour and separate wheel rotation', async ({ id }) => {
  const { scene } = await loadPackedCar(id);
  const body = scene.getObjectByName('body_paint') as Mesh;
  const original = body.material as MeshPhysicalMaterial;
  const colours = body.geometry.getAttribute('color');
  expect(colours.count).toBe(body.geometry.getAttribute('position').count);
  const visibility = Array.from({ length: colours.count }, (_, i) => colours.getX(i));
  expect(Math.min(...visibility)).toBeLessThan(.9);
  expect(Math.max(...visibility)).toBeCloseTo(1, 2);
  const car = new CarView(CARS[id], scene);
  expect(car.paint).not.toBe(original);
  expect(body.castShadow).toBe(true);
  expect(car.paint.vertexColors).toBe(true);
  expect(car.paint.roughness).toBe(original.roughness);
  expect(car.paint.clearcoatRoughness).toBe(original.clearcoatRoughness);
  car.setPaint(1);
  expect(car.paint.color.equals(new Color(CARS[id].visual.paints[1]))).toBe(true);
  expect(body.geometry.getAttribute('color')).toBe(colours);
  for (const side of ['L', 'R']) {
    const wheel = scene.getObjectByName('wheel_F' + side)!;
    const rear = scene.getObjectByName('wheel_R' + side)!;
    const caliper = scene.getObjectByName('caliper_F' + side)!;
    const hub = (node: typeof wheel) => node.children.find(o =>
      o instanceof Mesh && o.material.name === 'rotor_steel') as Mesh;
    expect(hub(wheel).geometry).toBe(hub(rear).geometry);
    expect(hub(wheel).castShadow).toBe(false);
    expect(hub(wheel).receiveShadow).toBe(true);
    const reference = caliper.matrixWorld.clone();
    wheel.rotateX(.4);
    scene.updateMatrixWorld(true);
    expect(caliper.matrixWorld.equals(reference)).toBe(true);
  }
});
