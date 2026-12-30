import { expect, test, vi } from 'vitest';
import { PerspectiveCamera } from 'three';
import { EMPTY_MANIFEST } from '@/assets/manifest';
import { CARS } from '@/data';
import type { GhostPose } from '@/game/ghost';
import { CarView } from '@/render/carView';
import { GhostView } from '@/render/ghostView';

test('ghost wheels roll by signed movement along the nose, not total displacement', async () => {
  const cfg = CARS.hatch;
  const car = await CarView.load(cfg, 'valley', {
    loadManifest: async () => EMPTY_MANIFEST, loadGLB: async () => null,
  });
  const ghost = new GhostView(car);
  const camera = new PerspectiveCamera();
  const driver = { car: car.carRoot, camera, mode: 'chase' as const, dt: 1 / 60 };
  const wheels = cfg.wheels.map(w => vi.spyOn(ghost.root.getObjectByName('wheel_' + w.id)!, 'rotateX'));
  const step = (pos: GhostPose['pos'], q: GhostPose['q'] = [1, 0, 0, 0]) => ghost.update({ pos, q }, driver);
  const expectRoll = (distance: number) => {
    for (const rotate of wheels) expect(rotate.mock.calls.at(-1)?.[0]).toBeCloseTo(distance / cfg.wheel.radius);
  };

  step([0, 0, 0]);
  for (const rotate of wheels) expect(rotate).not.toHaveBeenCalled();
  step([0, 0, 1]); expectRoll(1);
  step([0, 0, 0]); expectRoll(-1);
  step([1, 0, 0]); expectRoll(0);
  step([1, 1, 0]); expectRoll(0);

  // A 90-degree yaw points local +Z along world +X.
  const yaw: GhostPose['q'] = [Math.SQRT1_2, 0, Math.SQRT1_2, 0];
  step([2, 1, 0], yaw); expectRoll(1);
  step([2, 1, 1], yaw); expectRoll(0);
  step([1, 1, 1], yaw); expectRoll(-1);

  // A new sample stream must not spin across a gap.
  ghost.update(null, driver);
  for (const rotate of wheels) rotate.mockClear();
  step([100, 0, 100]);
  for (const rotate of wheels) expect(rotate).not.toHaveBeenCalled();
  ghost.dispose();
});
