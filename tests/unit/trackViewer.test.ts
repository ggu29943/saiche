import { expect, test, vi } from 'vitest';
import { PerspectiveCamera } from 'three';
import { ENDLESS_TRACK } from '@/data';
import * as settings from '@/game/settings';
import { ENDLESS_RAIL_START_Z, type EndlessRailMotion } from '@/game/endlessRailMotion';
import type { RaceRenderer } from '@/render/renderer';
import type { TrackScene } from '@/render/trackScene';
import { TrackViewer } from '@/render/trackViewer';
import { Track } from '@/track/track';

vi.mock('three/examples/jsm/controls/OrbitControls.js', async () => {
  const { Vector3 } = await import('three');
  return { OrbitControls: class {
    target = new Vector3();
    update() {}
    dispose() {}
  } };
});

test('an endless preview advances its own train and respects a service change', () => {
  const get = vi.spyOn(settings, 'get').mockReturnValue({ ...settings.DEFAULT_SETTINGS, endlessRail: 'train' });
  const states: { speed: number; travel: number }[] = [];
  const level = {
    environment: { update: vi.fn() },
    updateEndless: vi.fn((_z: number, _dt: number, _speed: number, _reduced: boolean,
      _car: unknown, motion: Readonly<EndlessRailMotion>) => {
      states.push({ speed: motion.speedKmh, travel: motion.travel });
    }),
    dispose: vi.fn(),
  };
  const display = { camera: new PerspectiveCamera(), renderer: { domElement: {} }, draw: vi.fn() };
  const makeViewer = () => new TrackViewer(display as unknown as RaceRenderer,
    new Track(ENDLESS_TRACK), level as unknown as TrackScene);
  const viewer = makeViewer();
  try {
    viewer.draw(0);
    expect(states.at(-1)).toEqual({ speed: 0, travel: ENDLESS_RAIL_START_Z });
    viewer.draw(6);
    expect(states.at(-1)?.speed).toBeCloseTo(20);
    const travel = ENDLESS_RAIL_START_Z + 10 / 3.6 * 6;
    expect(states.at(-1)?.travel).toBeCloseTo(travel);

    get.mockReturnValue({ ...settings.DEFAULT_SETTINGS, endlessRail: 'highSpeed' });
    viewer.draw(9);
    expect(states.at(-1)?.speed).toBeCloseTo(55);
    expect(states.at(-1)?.travel).toBeCloseTo(travel + 37.5 / 3.6 * 9);
    expect(display.draw).toHaveBeenCalledTimes(3);

    const another = makeViewer();
    another.draw(0);
    expect(states.at(-1)).toEqual({ speed: 0, travel: ENDLESS_RAIL_START_Z });
    another.dispose();
  } finally {
    viewer.dispose();
    get.mockRestore();
  }
});
