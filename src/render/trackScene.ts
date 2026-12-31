import * as THREE from 'three';
import { streamMenuAssets } from '@/game/menuPreload';
import { buildBarriers } from '@/track/barriers';
import { buildProps } from '@/track/props';
import { placeScenery } from '@/track/scenery';
import { TreeShadows } from '@/track/treeShadows';
import { TreeCluster } from '@/track/trees';
import { circuitMeadow } from '@/track/meadow';
import { brushMaterial } from './understory';
import { paddock } from '@/track/paddock';
import { headland } from '@/track/headland';
import { cuttings } from '@/track/cuttings';
import { stoneMaterial } from './geology';
import { buildRange } from './range';
import { planScenery } from '@/track/sceneryPlan';
import { groundLight } from '@/track/groundLight';
import { dressGroves } from '@/track/groves';
import { liftFoothills, surfaceHeight } from '@/track/relief';
import { buildTerrain } from '@/track/terrain';
import type { Track } from '@/track/track';
import { buildTrackMeshes } from '@/track/trackMesh';
import { disposeScene } from './disposeScene';
import { QUALITY, type Quality } from './quality';
import { createMaterials, MenuTextures, setTrackAnisotropy } from './materials';
import type { RaceRenderer } from './renderer';
import type { AssetManager } from '@/assets/assetManager';
import { menuLandscape } from './menuLandscape';
import { setupEnvironment } from './environment';
import { buildWater } from './water';
import { roadReflections } from './roadReflections';
import { roadContact } from './roadContact';
import { buildEndlessRoad } from './endlessRoad';
import type { EndlessRailMotion } from '@/game/endlessRailMotion';
import type { CarView } from './carView';
import { buildAccretionRoad } from './accretionRoad';

export async function buildTrackScene(track: Track, display: RaceRenderer, assets: AssetManager,
  quality = display.quality, stage?: (step: 'mesh' | 'terrain' | 'scenery') => Promise<void>, signal?: AbortSignal) {
  const scene = new THREE.Scene();
  scene.name = track.data.id;
  scene.userData.endless = !!track.data.endless;
  const shadowBatches: TreeShadows[] = [];
  // Water installs its own temporary mirror hook. Keep contact updates in the
  // original callback so they still run after the first reflection has drawn.
  let contact: (() => void) | undefined;
  function lightCar(car: CarView) {
    car.setPaintEnvironment(scene);
    const reflect = atlas && roadReflections(track, car, atlas);
    const update = roadContact(mats, car);
    let paintTime = track.timeOfDay;
    contact = () => {
      if (track.accretion) return;
      if (track.data.endless && paintTime !== track.timeOfDay) {
        car.setPaintEnvironment(scene);
        paintTime = track.timeOfDay;
      }
      reflect?.();
      update();
    };
  }
  // 在 WebGL 上传实例矩阵之前选择投影树，跳过没有提交 3D 画面的帧。
  scene.onBeforeRender = (graphics, _scene, camera) => {
    if (endless?.root.visible) endless.prepare(graphics, camera);
    contact?.();
    for (const batch of shadowBatches) if (batch.visible) batch.select(environment.sun.target.position, environment.sun.shadow.camera.right);
  };
  const { renderer } = display;
  // 只有菜单预热传入 signal。比赛、赛道查看器和本地 APK 仍等待完整贴图。
  const queue = signal && streamMenuAssets() ? new MenuTextures() : undefined;
  const [environment, mats, water, landscape, range, strata, brush, atlas] = await Promise.all([
    setupEnvironment(scene, renderer, track, assets, quality, signal),
    createMaterials(assets, quality, track.data.environment.sea?.level, queue),
    buildWater(scene, track.data, assets, quality),
    signal && menuLandscape(track.data, quality, signal),
    assets.loadTexture('env/range.webp'),
    assets.loadTexture('track/strata.webp'),
    assets.loadTexture('scenery/understory.webp', true),
    assets.loadTexture(`env/road-${track.data.endless ? 'endless' : track.data.id}.webp`),
  ]);
  let disposed = false;
  let endless: Awaited<ReturnType<typeof buildEndlessRoad>> | undefined;
  let accretion: ReturnType<typeof buildAccretionRoad> | undefined;
  function dispose() {
    disposed = true;
    accretion?.dispose();
    endless?.dispose();
    water?.dispose();
    environment.dispose();
    atlas?.dispose();
    disposeScene(scene, Object.values(mats));
    renderer.renderLists.dispose();
  }
  async function checkpoint(step: 'mesh' | 'terrain' | 'scenery') {
    if (signal) {
      await new Promise(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
    }
    await stage?.(step);
  }
  // The terrain owns both shared maps even if preparation is cancelled
  // before the first bush / rock has been attached to the scene.
  mats.terrain.userData.understory = brush;
  if (strata) {
    strata.wrapS = strata.wrapT = THREE.RepeatWrapping;
    mats.terrain.userData.lithology = strata;
    mats.terrain.defines.ROCK_FACES = 1;
  }
  try {
    signal?.throwIfAborted();
    // 规格未指定：提前上传路面和地形纹理，让 GPU 上传与 CPU 生成地形重叠，缩短首帧等待。
    for (const texture of [mats.terrain.map, mats.terrain.userData.rockMap, mats.asphalt.map,
      mats.asphalt.normalMap, mats.asphalt.roughnessMap, mats.kerb.map]) {
      if (texture instanceof THREE.Texture) renderer.initTexture(texture);
    }
    await checkpoint('mesh');
    const skyline = range && buildRange(range,quality,environment.sun,environment.canopy.sun,
      track.data.endless ? 'endless' : track.data.id,scene.fog?.color);
    if (skyline) scene.add(skyline);
    if (track.data.endless) {
      await checkpoint('terrain');
      endless=await buildEndlessRoad(scene,assets,mats,quality,environment.canopy,environment.sun,{strata,brush});
      await checkpoint('scenery');
      let inSpace=false;
      const updateEndless=(z:number,dt:number,speed=0,reduced=false,car?:CarView,railMotion?:Readonly<EndlessRailMotion>)=>{
        if(track.accretion!==inSpace){
          inSpace=track.accretion;
          scene.userData.accretion=inSpace;
          endless!.root.visible=!inSpace;
          if(skyline)skyline.visible=!inSpace;
          if(inSpace&&!accretion)accretion=buildAccretionRoad(scene,renderer,z,car?.carRoot.position.x);
          environment.setSpace(inSpace ? accretion!.reflection : null);
          accretion?.setVisible(inSpace);
        }
        if(inSpace)accretion!.update(z,dt,speed,display.camera,reduced,car);
        else endless!.update(z,dt,railMotion);
      };
      // Graphics-context restoration reuses the same track and preserves its hidden world.
      if(track.accretion)updateEndless(0,0);
      return { scene, lightCar, heightAt:(x:number,z:number)=>track.accretion?0:endless!.heightAt(x,z), environment, water, mats, setQuality(next:Quality) {
        environment.setQuality(next); endless!.setQuality(next); setTrackAnisotropy(mats,QUALITY[next].anisotropy);
      }, updateEndless, dispose };
    }
    scene.add(buildTrackMeshes(track,mats),buildBarriers(track,mats));
    await checkpoint('terrain');
    const { mesh, heightAt } = buildTerrain(track, quality, mats, landscape?.heights);
    if (!landscape) liftFoothills(track, {mesh, heightAt});
    scene.add(mesh);
    water?.setTerrain(mesh.geometry);
    await checkpoint('scenery');
    const ground = surfaceHeight(mesh);
    const stone = stoneMaterial(mats, strata, track.data.environment.sea?.level);
    const cuts = cuttings(track,ground,stone);
    scene.add(cuts.group);
    const meadow = brush ? circuitMeadow(track,ground,cuts.height,quality) : undefined;
    if(track.data.id === 'valley') scene.add(paddock());
    else scene.add(headland(track,ground,stone,meadow,quality));
    if (brush && meadow) scene.add(meadow.build(brushMaterial(brush),quality));
    const plan = dressGroves(track,ground,quality,landscape?.scenery ?? planScenery(track,ground,quality), cuts.height);
    groundLight(track,plan,cuts.height,ground,quality,[...Object.values(mats), stone]);
    const [props, scenery] = await Promise.all([
      buildProps(track, ground, assets), placeScenery(track, ground, quality, assets, environment.canopy, plan, stone),
    ]);
    scene.add(props, scenery);
    scenery.traverse(node => { if (node instanceof TreeShadows) shadowBatches.push(node); });
    if (queue && signal) void queue.load(mats, () => disposed || signal.aborted);
    function setQuality(next: Quality) {
      environment.setQuality(next);
      water?.setQuality(next);
      setTrackAnisotropy(mats, QUALITY[next].anisotropy);
      scenery.traverse(node => {
        if (node instanceof TreeShadows) node.visible = next !== 'high';
        else if (node instanceof TreeCluster) node.setShadowDetail(next);
        else if (node instanceof THREE.InstancedMesh && !(node.parent instanceof TreeCluster) && node.name.startsWith('tree_')) {
          node.castShadow = QUALITY[next].treeShadows;
        }
      });
    }
    return { scene, lightCar, heightAt, environment, water, mats, setQuality, updateEndless:undefined, dispose };
  } catch (error) { dispose(); throw error; }
}

export type TrackScene = Awaited<ReturnType<typeof buildTrackScene>>;
