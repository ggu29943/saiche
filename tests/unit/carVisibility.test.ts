import { expect, test } from 'vitest';
import { Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene } from 'three';
import { CARS } from '@/data';
import { CarView } from '@/render/carView';
import { CarVisibility, footprintOverlap, type DriverView } from '@/render/carVisibility';

function chase(): DriverView {
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.75, -5.6);
  camera.lookAt(0, .9, 2);
  return { car: new Group(), camera, mode: 'chase', dt: .2 };
}

test('overlap uses oriented footprints, not a sphere or an axis-aligned rectangle', () => {
  const a = new Group(), b = new Group();
  b.position.x = 2.1;
  expect(footprintOverlap(a, b)).toBe(0);
  b.position.set(0, 0, 2.1);
  expect(footprintOverlap(a, b)).toBeCloseTo(.5);
  b.position.set(.9, 0, 2.1);
  expect(footprintOverlap(a, b)).toBeCloseTo(.25);
  b.position.set(0, 0, 0);
  b.rotation.y = Math.PI / 2;
  expect(footprintOverlap(a, b)).toBeCloseTo(1.8 / 4.2);
  b.rotation.y = .45;
  b.position.x = 1.3;
  expect(footprintOverlap(a, b)).toBeGreaterThan(0);
  expect(footprintOverlap(a, b)).toBeCloseTo(footprintOverlap(b, a));
  b.position.y = 3;
  expect(footprintOverlap(a, b)).toBe(0);
});

test('only cars cutting the actual sightline fade when clear of the player', () => {
  const driver = chase(), other = new Group(), visibility = new CarVisibility();
  const move = (x: number, z: number) => {
    other.position.set(x, 0, z);
    return visibility.update(driver, other);
  };
  expect(move(1.81, 0)).toBe(1);
  expect(move(0, 4.3)).toBe(1);
  expect(move(0, -4.3)).toBeCloseTo(.2);
  expect(move(2, -4.3)).toBe(1);
  expect(move(0, -9)).toBe(1);
  driver.mode = 'chaseFar';
  driver.camera.position.set(0, 2.4, 7.6);
  expect(move(0, 4.3)).toBeLessThan(1);
  expect(move(0, -4.3)).toBe(1);
  for (const mode of ['hood', 'bumper'] as const) {
    driver.mode = mode;
    driver.camera.position.set(0, mode === 'hood' ? .7 : .1, mode === 'hood' ? 1 : 2.2);
    driver.camera.lookAt(0, driver.camera.position.y, 10);
    expect(move(0, 4.3)).toBeLessThan(1);
    expect(move(0, 8)).toBe(1);
    expect(move(2, 4.3)).toBe(1);
  }
});

test('paint, glass, lights and wheels fade on one opponent without changing the local or a second copy', () => {
  const scene = new Scene(), player = new CarView(CARS.hatch);
  const first = player.opponent(scene, 'valley', 1);
  const second = player.opponent(scene, 'valley', 2);
  const driver = { ...chase(), car: player.carRoot };
  const color = first.paint.color.clone();
  const move = (x: number) => first.updateOpponent({ pos: [x, 0, 0], q: [1, 0, 0, 0] }, driver);
  move(.9);
  const check = (car: CarView, fading: boolean) => {
    car.carRoot.traverse(node => {
      if (!(node instanceof Mesh)) return;
      const mat = node.material as MeshStandardMaterial;
      if (!mat.colorWrite) {
        expect(node.visible).toBe(fading);
        expect(mat.depthWrite).toBe(true);
        expect(node.geometry).toBe((node.parent as Mesh).geometry);
        if (fading) expect(node.renderOrder).toBeLessThan(node.parent!.renderOrder);
        return;
      }
      expect(mat.transparent).toBe(fading);
      expect(mat.depthWrite).toBe(!fading);
      expect(mat.opacity).toBe(car.paint.opacity);
      expect(node.castShadow).toBe(!fading);
    });
  };
  check(first, true);
  check(second, false);
  expect(first.paint.color).toEqual(color);
  expect(first.paint.opacity).toBeGreaterThan(0);
  expect(first.paint.opacity).toBeLessThan(1);
  expect(player.paint.opacity).toBe(1);
  expect(second.paint.opacity).toBe(1);
  expect((player.carRoot.getObjectByName('cabin') as Mesh).material).toMatchObject({ opacity: .45 });
  move(.1);
  expect(first.carRoot.visible).toBe(false);
  move(3.2);
  expect(first.carRoot.visible).toBe(true);
  check(first, false);
  expect(first.paint.opacity).toBe(1);
  expect(first.paint.color).toEqual(color);
});
