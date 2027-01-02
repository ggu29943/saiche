import { expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { endlessRiverMaterial, RIVER_WARP } from '@/render/endlessRiver';
import { forestCover, TREE_NAMES, type EndlessTree } from '@/render/endlessForest';
import { treeSize } from '@/track/trees';
import { reflectCamera, riverReflection, scissorRiver } from '@/render/riverReflection';
import { QUALITY } from '@/render/quality';
import { buildEndlessRoad, ROAD_CHUNK, endlessTrees } from '@/render/endlessRoad';
import { AssetManager } from '@/assets/assetManager';

test('reflected rays meet the same point on the river even with a rolled free camera', () => {
  const view = new THREE.PerspectiveCamera(67, 2.16, .1, 2200);
  view.position.set(42,16,-25);
  view.lookAt(64,-2.2,55);
  view.rotateZ(.27);
  view.updateMatrixWorld();
  const mirror = new THREE.PerspectiveCamera();
  const original = view.matrixWorld.clone();
  reflectCamera(view,mirror,-2.2);
  expect(view.matrixWorld.equals(original)).toBe(true);
  expect(mirror.position.y).toBeCloseTo(-20.4);
  for (const p of [[28,-2.2,12],[75,-2.2,111],[102,-2.2,253]]) {
    const actual = new THREE.Vector3(...p).project(view);
    const reflected = new THREE.Vector3(...p).project(mirror);
    expect(reflected.x).toBeCloseTo(actual.x,7);
    expect(reflected.y).toBeCloseTo(-actual.y,7);
  }
});

test('a rolled river reflection keeps both banks, ripple lookups and their bilinear neighbours', () => {
  const y = -2.2;
  const band = new THREE.Box3(new THREE.Vector3(18,y,-540), new THREE.Vector3(156,y,540));
  const view = new THREE.PerspectiveCamera(62, 896/414, .1, 1400);
  const mirror = new THREE.PerspectiveCamera();
  const target = new THREE.WebGLRenderTarget(512,256);
  const p = new THREE.Vector3();
  const warp = RIVER_WARP;
  for (const [x, height, lookX, lookZ, roll] of [
    [0, 2.23, 0, 30, 0], [0, 1.4, 38, 20, .4], [29, 5, 64, 45, -.46],
    [92, 21, 83, 6, 1.4], [184, 4, 63, -42, -.25], [5, 3, 4, -80, .16],
  ]) {
    view.position.set(x,height,0);
    view.up.set(0,1,0);
    view.lookAt(lookX,0,lookZ);
    view.rotateZ(roll);
    view.updateMatrixWorld();
    reflectCamera(view,mirror,y);
    scissorRiver(mirror,y,band,target);
    const {x: x0, y: y0, z: w, w: h} = target.scissor;
    expect(target.scissorTest).toBe(true);
    if (x===0 && roll===0) expect(w*h).toBeLessThan(target.width*target.height*.5);
    let visible = 0;
    for (let z=-500; z<=500; z+=10) for (let x=18; x<=156; x+=6) {
      p.set(x,y,z).project(view);
      if (Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))>1) continue;
      visible++;
      const u = .5+.5*p.x, v = .5-.5*p.y;
      if (x0 > Math.max(0,(u-warp)*target.width-1) || y0 > Math.max(0,(v-warp)*target.height-1) ||
          x0+w < Math.min(target.width,(u+warp)*target.width+1) ||
          y0+h < Math.min(target.height,(v+warp)*target.height+1)) {
        throw new Error(`river reflection clipped at ${x}, ${z} with camera roll ${roll}`);
      }
    }
    expect(visible).toBeGreaterThan(0);
  }
  target.dispose();
});

test('the reflection stays within the quality budget, skips an invisible river and restores the active target', () => {
  const scene = new THREE.Scene(), view = new THREE.PerspectiveCamera(55, 2.16, .1, 1400);
  scene.fog = new THREE.Fog(0xffffff, 32, 920);
  const sky = new THREE.Color(), sun = new THREE.Vector3(1,1,0);
  const river = riverReflection(scene,{sky,sun},new THREE.DirectionalLight(),'low',-2.2);
  const previous = new THREE.WebGLRenderTarget();
  const render = vi.fn(), setRenderTarget = vi.fn();
  const renderer = {getRenderTarget:()=>previous,setRenderTarget,render} as unknown as THREE.WebGLRenderer;
  view.position.set(0,3,0);
  view.lookAt(-100,0,0);
  view.updateMatrixWorld();
  river.render(renderer,view);
  expect(render).not.toHaveBeenCalled();
  view.lookAt(50,-2,0);
  view.updateMatrixWorld();
  for (const quality of ['low','medium','high','low'] as const) {
    river.setQuality(quality);
    river.render(renderer,view);
    expect(river.texture.image.width).toBeLessThanOrEqual(QUALITY[quality].waterTex);
    expect(setRenderTarget).toHaveBeenLastCalledWith(previous);
  }
  expect(render).toHaveBeenCalledTimes(4);
  river.dispose();
  previous.dispose();
});

test('canopy cover crosses a negative chunk boundary and clears recycled slots', () => {
  const cover = forestCover(ROAD_CHUNK);
  const {width, height, data} = cover.texture.image;
  const tree: EndlessTree = {x:151,y:0,z:.01,scale:1.4,variant:1,cell:'forest1',rotation:0};
  const column = Math.floor((tree.x+216)*cover.step.x*width);
  cover.add(-1,[]);
  const remove = cover.add(0,[tree]);
  expect(data[column]).toBeGreaterThan(120);
  expect(Math.abs(data[(height-1)*width+column] - data[column])).toBeLessThanOrEqual(2);
  remove();
  cover.add(12,[]);
  expect(data[column]).toBe(0);
  cover.texture.dispose();
});

test('the two rows leave shared train sightlines without moving the trees into either corridor', () => {
  for (let index=-3; index<=3; ++index) {
    const trees = endlessTrees(index).filter(t => t.cell.startsWith('road') && t.x < 0);
    const near = trees.filter(t => t.x > -26);
    expect(near.length).toBeLessThan(trees.length);
    expect(near.length).toBeGreaterThan(trees.length * .6);
    expect(trees.every(t => t.x <= -39 || (t.x >= -21 && t.x <= -15))).toBe(true);
    const height=(t:EndlessTree)=>treeSize(TREE_NAMES[t.variant]).height*t.scale;
    // Check the full tree fallback as well as the clear gaps between plants.
    expect(Math.max(...near.map(height))).toBeLessThan(1.55);
    expect(trees.some(t=>t.x<=-39 && height(t)>7)).toBe(true);
    for (let start=0; start<ROAD_CHUNK; start+=100) {
      const z = [start, ...near.map(t=>t.z).filter(z=>z>start && z<start+100), start+100].sort((a,b)=>a-b);
      expect(z.some((x,i) => i>0 && x-z[i-1] >= 20)).toBe(true);
    }
  }
});

test('forward and reverse scenery preparation stays off-scene until the correct boundary', async () => {
  const assets = new AssetManager('/');
  vi.spyOn(assets, 'loadGLB').mockResolvedValue(null);
  vi.spyOn(assets, 'loadTexture').mockResolvedValue(new THREE.Texture());
  const materials = {
    asphalt:new THREE.MeshStandardMaterial(), gravel:new THREE.MeshStandardMaterial(),
    grass:new THREE.MeshStandardMaterial(), kerb:new THREE.MeshStandardMaterial(),
    concrete:new THREE.MeshStandardMaterial(), terrain:new THREE.MeshStandardMaterial(),
  };
  vi.stubGlobal('document', {createElement: () => ({getContext: () => ({drawImage:vi.fn()})})});
  let road: Awaited<ReturnType<typeof buildEndlessRoad>> | undefined;
  try {
    road = await buildEndlessRoad(new THREE.Scene(),assets,materials,'low',
      {sky:new THREE.Color(),sun:new THREE.Vector3(0,1,0)}, new THREE.DirectionalLight());
    const chunks = () => road!.root.children.filter(n => n.name.startsWith('road-chunk-'));
    const clones = vi.spyOn(THREE.PlaneGeometry.prototype,'clone');
    const original = chunks();
    for (let z=240;z<ROAD_CHUNK;z++) road.update(z,1/60);
    expect(clones).toHaveBeenCalledOnce();
    expect(chunks().every((group,i) => group === original[i])).toBe(true);
    expect(chunks()).toHaveLength(9);
    road.update(ROAD_CHUNK,1/60);
    expect(clones).toHaveBeenCalledOnce();
    expect(chunks()).toHaveLength(9);
    expect(road.root.getObjectByName('road-chunk-5')?.getObjectByName('river')).toBeDefined();
    expect(original[0].parent).toBeNull();

    // A direction change must not insert the partly built next forward segment.
    for (let z=650;z<655;z++) road.update(z,1/60);
    for (let z=550;z>=400;z--) road.update(z,1/60);
    road.update(399,1/60);
    expect(road.root.getObjectByName('road-chunk--4')?.getObjectByName('endless-forest-tile')).toBeDefined();
    expect(road.root.getObjectByName('road-chunk-6')).toBeUndefined();
    expect(chunks()).toHaveLength(9);

    // A quality switch and a far jump can invalidate any unfinished work.
    road.update(398,1/60);
    road.setQuality('high');
    road.update(-10*ROAD_CHUNK,1/60);
    expect(chunks()).toHaveLength(11);
    expect(chunks().every(g => Math.abs(g.position.z/ROAD_CHUNK + 10) <= 5)).toBe(true);
    expect(chunks().every(g => !g.getObjectByName('endless-tree-shadow')?.visible)).toBe(true);

    // No river pass without fog. Exercise the same camera selection as a real draw.
    const chunk=road.root.getObjectByName('road-chunk--10')!;
    const view=new THREE.PerspectiveCamera(65,2,.1,2200);
    const viewFrom=(distance:number, direction=1, fov=65)=>{
      view.fov=fov;
      view.updateProjectionMatrix();
      view.position.set(0,3,chunk.position.z-distance);
      view.lookAt(0,3,view.position.z+direction);
      view.updateMatrixWorld();
      road!.prepare({} as THREE.WebGLRenderer,view);
    };
    const rail=chunk.getObjectByName('guard-folds') as THREE.Mesh;
    const stones=chunk.getObjectByName('river-boulders') as THREE.InstancedMesh;
    const sleepers=chunk.getObjectByName('rail-sleepers')!;
    const hill=chunk.getObjectByName('hills')!;
    const fine=rail.geometry,shore=stones.geometry,matrices=stones.instanceMatrix;
    viewFrom(450);
    expect(hill.visible).toBe(true);
    expect(rail.geometry.index!.count).toBeGreaterThan(0);
    expect(rail.geometry.index!.count).toBeLessThan(fine.index!.count);
    expect(stones.geometry).not.toBe(shore);
    expect(stones.instanceMatrix).toBe(matrices);
    expect(sleepers.visible).toBe(false);
    viewFrom(450,-1);
    expect(hill.visible).toBe(false);
    viewFrom(450,1,30);
    expect(hill.visible).toBe(true);
    expect(rail.geometry).toBe(fine);
    expect(sleepers.visible).toBe(true);
    viewFrom(450);
    viewFrom(320);
    expect(sleepers.visible).toBe(false);
    viewFrom(280);
    viewFrom(320);
    expect(sleepers.visible).toBe(true);
    expect(rail.geometry).toBe(fine);
    expect(stones.geometry).toBe(shore);
  } finally {
    road?.dispose();
    Object.values(materials).forEach(material => material.dispose());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

test('the river borrows the bank rock map and works when the optional maps are absent', () => {
  const light = {sun: new THREE.Vector3(0,1,0), sky: new THREE.Color()};
  const mirror = new THREE.Texture(), stone = new THREE.Texture();
  for (const bed of [stone, null]) {
    const water = endlessRiverMaterial(null, {value:0}, mirror, light, bed);
    const shader = {vertexShader:'', fragmentShader:'', uniforms:{}} as THREE.WebGLProgramParametersWithUniforms;
    water.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(Boolean(water.defines?.BED_ROCK)).toBe(!!bed);
    expect(shader.uniforms.bedRock.value).toBe(bed);
    expect(shader.uniforms.riverMirror.value).toBe(mirror);
    water.dispose();
  }
  stone.dispose();
  mirror.dispose();
});
