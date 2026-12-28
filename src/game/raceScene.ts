import { AssetManager } from '@/assets/assetManager';
import { CARS, trackData, type SoloTrackId } from '@/data';
import { resolveBarriers, resolveBodyGround } from '@/physics/collision';
import { resetToTrack } from '@/physics/reset';
import { Vehicle } from '@/physics/vehicle';
import { PhysicsWorld } from '@/physics/world';
import { CameraRig } from '@/render/cameraRig';
import { TyreEffects } from '@/render/tyreEffects';
import { CarView } from '@/render/carView';
import type { Quality } from '@/render/quality';
import type { RaceRenderer } from '@/render/renderer';
import { buildTrackScene } from '@/render/trackScene';
import { Track } from '@/track/track';
import type { DemoDrive } from './menuDriver';
import { get } from './settings';

export type LoadStep = 'assets' | 'mesh' | 'terrain' | 'scenery' | 'shaders';
export type LoadProgress = (value: number, step: LoadStep) => void;
const starts = { assets: 0, mesh: .45, terrain: .60, scenery: .75, shaders: .85 };
interface RaceResources {
  display: RaceRenderer; manager: AssetManager; beforeCompile?: () => void;
  paint?: number; demo?: DemoDrive; deferCompile?: boolean; track?: Track; signal?: AbortSignal;
  restore?: { track: Track; world: PhysicsWorld };
}

export async function buildRaceScene(trackId: SoloTrackId, carId: keyof typeof CARS,
  resources: RaceResources, quality: Quality, onProgress?: LoadProgress) {
  const { display, manager, demo, restore } = resources;
  let downloading = true, value = 0;
  const report = (fraction: number, step: LoadStep) => { value = Math.max(value, fraction); onProgress?.(value, step); };
  const stage = async (step: LoadStep) => {
    downloading = false;
    report(starts[step], step);
    if (onProgress) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  };
  report(0,'assets');
  manager.onProgress = (loaded,total) => { if (downloading && total) report(.43 * loaded/total,'assets'); };
  const track = restore?.track ?? resources.track ?? new Track(trackData(trackId));
  const [level, carView] = await Promise.all([
    buildTrackScene(track, display, manager, quality, stage, resources.signal),
    CarView.load(CARS[carId], track.data.id, manager),
  ]);
  try {
    carView.setPaintEnvironment(level.scene);
    carView.setPaint(resources.paint ?? get().paint[carId]);
    level.scene.add(carView.carRoot);
    const vehicle = restore?.world.vehicle ?? new Vehicle(carView.cfg, track.query);
    if (!restore) resetToTrack(vehicle, track, demo?.spawnS ?? track.data.startS - track.data.spawnBehindStart);
    const world = restore?.world ?? new PhysicsWorld(vehicle, v => resolveBarriers(v, track), v => resolveBodyGround(v, track.query));
    const cameraRig = new CameraRig(display.camera, track, level.heightAt, demo?.framing);
    const tyreEffects = demo ? undefined : new TyreEffects(level.scene);
    resources.beforeCompile?.();
    await stage('shaders');
    if (!resources.deferCompile) await display.prepareScene(level.scene, demo ? true : onProgress || restore ? 'race' : false);
    return { ...level, track, vehicle, world, carView, cameraRig, tyreEffects, env: level.environment };
  } catch (error) { level.dispose(); throw error; }
}
export type RaceScene = Awaited<ReturnType<typeof buildRaceScene>>;
