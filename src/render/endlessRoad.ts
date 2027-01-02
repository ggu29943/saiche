import * as THREE from 'three';
import type { AssetManager } from '@/assets/assetManager';
import { hash2, valueNoise } from '@/math/noise';
import { get } from '@/game/settings';
import { EndlessRailMotion } from '@/game/endlessRailMotion';
import type { TrackMaterials } from './materials';
import type { Quality } from './quality';
import type { CanopyLight } from './foliage';
import { makeTreeModel, TreeCluster } from '@/track/trees';
import { endlessRiverGeometry, endlessRiverMaterial } from './endlessRiver';
import { endlessForest, forestCover, TREE_NAMES, type EndlessTree } from './endlessForest';
import { riverReflection } from './riverReflection';
import { electrify } from './railway';
import { rollingStock } from './rollingStock';
import { riverBanks, type BankMaps } from './riverBanks';
import { smoothstep as smooth } from '@/math/scalar';

export const ROAD_CHUNK = 400;
const RAIL_X = -26, WATER_Y = -2.2;
const LAND_LEFT=-920,LAND_RIGHT=920,LAND_COLS=144,LAND_ROWS=32;
export { ENDLESS_RAIL_SPEED_KMH } from '@/game/endlessRailMotion';
// The ridge line and both banks are constant along one row of the terrain grid.
function crossSection(z: number) {
  const ridge = 38 + 19*Math.sin(z*.0031) + 9*Math.sin(z*.009);
  // 规格未指定：只在行驶区外塑造河床，两岸的弯曲尺度和冲刷深度各不相同。
  const bank = Math.max(31, 46 + 8*Math.sin(z*.005) + 12*valueNoise(3,z/86,316) + 4*valueNoise(5,z/23,715));
  const opposite = 94 + 11*Math.sin(z*.006) + 9*valueNoise(7,z/72,134) + 3*valueNoise(2,z/28,740);
  // Several receding ridges, broken up by erosion along the fall line.
  // Work in absolute metres, including the two seam rows of each section.
  const wash=43*valueNoise(15,z/123,734)+15*valueNoise(13,z/45,119);
  const spine=(x:number,start:number)=>{
    const d=Math.abs(x);
    if (d<=start)return 0;
    const ravine=1-Math.abs(valueNoise((x+wash)/108,z/112,527));
    const crags=1-Math.abs(valueNoise(x/52,z/46+ravine,367));
    const fold=.5+.5*valueNoise((x-wash)/218,z/193,754);
    // Cut gullies across the lower slopes, leaving broken, glancing
    // faces above the forest and breathing space for the distant divide.
    return smooth(start,start+168,d)*(7+65*fold+55*ravine*ravine+34*crags*crags);
  };
  return (x: number) => {
    if (x < -34) {
      const d = -x;
      const bluff=9+ridge*(.55+.45*Math.sin(d*.012+z*.002))+17*Math.sin(d*.006-z*.004)**2;
      return smooth(34,112,d)*(bluff+6.5*valueNoise(x/42+z*.011,z/59,231))+spine(x,148);
    }
    if (x > 18) {
      const river = smooth(18,bank,x)*(1-smooth(opposite,opposite+35,x));
      const relief = 22+28*Math.sin(x*.011+z*.003)**2+20*Math.sin(x*.006-z*.002)**2;
      const foothill = 124 + 8*Math.sin(z*.005);
      const hills = smooth(foothill,foothill+95,x)*relief;
      return hills + spine(x,207) - river*(4.6 + 1.24*valueNoise(x/26,z/55,971) + .48*valueNoise(x/16,z/17,514));
    }
    return 0;
  };
}
export function endlessTerrain(x:number,z:number) {
  return x >= -34 && x <= 18 ? 0 : crossSection(z)(x);
}
export function endlessChunkIndices(z:number, radius:number) {
  const center=Math.floor(z/ROAD_CHUNK);
  return Array.from({length:2*radius+1},(_,i)=>center-radius+i);
}
// Match the actual triangles of the coarse streamed terrain rather than its
// analytic height at the roots. Trees remain planted, even on steep hills.
export function endlessGround(x:number,z:number, height=endlessTerrain) {
  const dx=(LAND_RIGHT-LAND_LEFT)/LAND_COLS,dz=ROAD_CHUNK/LAND_ROWS;
  const ix=Math.floor((x-LAND_LEFT)/dx),iz=Math.floor(z/dz);
  const x0=LAND_LEFT+ix*dx,z0=iz*dz;
  const u=(x-x0)/dx,v=(z-z0)/dz;
  const a=height(x0,z0),b=height(x0,z0+dz);
  const c=height(x0+dx,z0+dz),d=height(x0+dx,z0);
  return (u+v<=1?a+(d-a)*u+(b-a)*v:c+(b-c)*(1-u)+(d-c)*(1-v))-.07;
}
// One grid feeds the ground, river depth, trees and rocks. An extra row at
// either end gives neighbouring chunks identical normals at their shared edge.
function terrainGrid(index: number) {
  const stride = LAND_COLS+1, offset = index*ROAD_CHUNK;
  const samples = new Float32Array(stride*(LAND_ROWS+3));
  const dx = (LAND_RIGHT-LAND_LEFT)/LAND_COLS, dz=ROAD_CHUNK/LAND_ROWS;
  for (let row=-1; row<=LAND_ROWS+1; ++row) {
    const heightAt = crossSection(offset + row*dz);
    for (let col=0; col<=LAND_COLS; ++col) samples[(row+1)*stride + col] = heightAt(LAND_LEFT+col*dx);
  }
  function height(x: number,z: number) {
    return samples[(Math.round((z-offset)/dz)+1)*stride + Math.round((x-LAND_LEFT)/dx)];
  }
  function fill(geo: THREE.PlaneGeometry) {
    const position = geo.getAttribute('position'), normal = geo.getAttribute('normal');
    const n = new THREE.Vector3();
    for (let i=0; i<position.count; ++i) {
      const j=i+stride, col=i%stride;
      const left = samples[col>0 ? j-1 : j], right = samples[col<LAND_COLS ? j+1 : j];
      n.set((left-right)/(2*dx),1,(samples[j-stride]-samples[j+stride])/(2*dz)).normalize();
      position.setY(i,samples[j]-.07);
      normal.setXYZ(i,n.x,n.y,n.z);
    }
  }
  return {height,fill,ground:(x:number,z:number) => endlessGround(x,z,height)};
}

export function endlessTrees(index:number, ground=terrainGrid(index).ground): EndlessTree[] {
  const trees:EndlessTree[]=[];
  const add=(j:number,x:number,z:number,scale:number,road:boolean)=>{
    const worldZ=index*ROAD_CHUNK+z;
    // A gap across both rows lets the bogies and connecting rods show.
    // The mature trees continue on the far side of the railway.
    if (road && x < 0) {
      const band = Math.floor(z/100);
      const center = index===0 && band===0 ? 16 : band*100 + 25 + 52*hash2(index,band,148);
      const halfWidth = 12 + 3*hash2(index,band,150);
      // A forward-looking ray crosses the outer row several metres later.
      const forward = x < -19 ? 9 : 0;
      if (z > center-halfWidth && z < center+halfWidth+forward) {
        x = -39 - 6*hash2(index,j,151);
      } else {
        // Group low growth along the cutting. Even the tallest tree
        // fallback (11.6 m) must stay below the windows at this scale.
        const density = smooth(-.74,.68,valueNoise(x/10,worldZ/26,153));
        scale = .048 + .048*density + .036*hash2(index,j,154);
      }
    }
    let y=ground(x,worldZ);
    if (road && x>0 && y<=WATER_Y+.75) { x=14.3; y=ground(x,worldZ); }
    if(y<=WATER_Y+.75)return;
    trees.push({x,y:y-(road ? .12 : .30),z,scale,variant:Math.floor(hash2(index,j,138)*TREE_NAMES.length),
      rotation:hash2(index,j,139)*2*Math.PI,
      cell:road?'road'+Math.floor(z/100):'forest'+(x<-185?-2:x<0?-1:x<265?1:2)});
  };
  // Vary gaps and the stand envelope separately. Keep both the guardrail
  // and railway corridors clear, including the full-grown crowns.
  for(let i=0;i<67;i++){
    const j=i*2,z=(i+.5)*ROAD_CHUNK/67,phase=(i+.5)*2*Math.PI/67;
    const row = valueNoise(0,(index*ROAD_CHUNK+z)/32,353);
    add(j,-15.0-hash2(index,j,136)*2.6,z+2.9*Math.sin(phase*5)+(hash2(index,j,135)-.5)*3.6,
      .74+hash2(index,j,140)*.32+.09*row,true);
    add(j+1,14.3+hash2(index,j+1,136)*2.9,z+3*Math.sin(phase*6)+(hash2(index,j+1,135)-.5)*3.0,
      .66+hash2(index,j+1,140)*.42-.16*row,true);
  }
  for(let i=0;i<36;i++){
    const j=134+i;
    add(j,-19.1-hash2(index,j,136)*1.85,(i+.5)*ROAD_CHUNK/36+(hash2(index,j,135)-.5)*8,.54+hash2(index,j,140)*.34,true);
  }
  for(let i=0;i<20;i++){
    const j=170+i;
    if(hash2(index,j,142)<.65)add(j,18.2+hash2(index,j,136)*1.72,(i+.5)*20+(hash2(index,j,135)-.5)*12,.5+hash2(index,j,140)*.46,true);
  }
  // Much denser woodland on the visible slopes and far bank. Only the
  // roadside bands above need detailed geometry; this entire distant forest
  // is a single atlas of existing cutout trees, instanced per culling tile.
  let id=200;
  for(const [from,to,spacing,density] of [
    [-143,-39,8,.87],[108,237,8,.87],
    [-316,-143,12,.43],[237,386,12,.43],
    [-760,-316,29,.29],[386,760,29,.29],
  ]){
    const nx=Math.floor((to-from)/spacing),nz=Math.floor(ROAD_CHUNK/spacing);
    for(let ix=0;ix<nx;ix++)for(let iz=0;iz<nz;iz++){
      const j=id++;
      const x=from+(ix+.15+.70*hash2(index,j,136))*(to-from)/nx;
      const z=(iz+.15+.70*hash2(index,j,135))*ROAD_CHUNK/nz;
      const worldZ=index*ROAD_CHUNK+z;
      const grove=valueNoise(x/68,worldZ/85,917);
      const fringe=spacing>9;
      const chance=fringe ? smooth(-.10,.42,grove)*density*1.72 : density+.25*grove;
      if(hash2(index,j,141)>chance)continue;
      const slope=Math.hypot(ground(x+3,worldZ)-ground(x-3,worldZ),
        ground(x,worldZ+3)-ground(x,worldZ-3))/6;
      if(slope>(fringe?1.06:1.58))continue;
      add(j,x,z,(.81+hash2(index,j,140)*.91+.31*grove)*(fringe?1.28:1),false);
    }
  }
  return trees;
}
type Box = [x:number,y:number,z:number,w:number,h:number,l:number];
export async function buildEndlessRoad(scene:THREE.Scene, assets:AssetManager, mats:TrackMaterials, initialQuality:Quality,
  light:CanopyLight, sun:THREE.DirectionalLight, maps?: BankMaps) {
  let quality=initialQuality;
  const root=new THREE.Group(); root.name='endless-road'; scene.add(root);
  const chunks=new Map<number,THREE.Group>();
  const sharedGeo=new Set<THREE.BufferGeometry>();
  const sharedMats=new Set<THREE.Material>();
  const box=new THREE.BoxGeometry(1,1,1); sharedGeo.add(box);
  const material=(color:number,roughness=.9,metalness=0)=>{
    const m=new THREE.MeshStandardMaterial({color,roughness,metalness}); sharedMats.add(m);return m;
  };
  const line=material(0xededdf), steel=material(0x829095,.55,.55), post=material(0x65716e,.7,.35);
  const sleepers=material(0x524c45);
  steel.shadowSide=post.shadowSide=THREE.DoubleSide;
  const banks=riverBanks(mats,maps,sharedGeo,sharedMats,WATER_Y,ROAD_CHUNK);
  const riverTime={value:0};
  const gravel=mats.gravel.clone();
  gravel.color.multiplyScalar(.53);
  sharedMats.add(gravel);
  const train=new THREE.Group(); train.name='endless-train'; root.add(train);
  // The closed circuits already use these textured 3D tree species, solid
  // proxies and crossed-card LOD. Reuse them directly instead of the missing
  // scenery GLBs and cone fallback.
  const [sprays, cards, normals, engine, coach, highCab, highCoach]=await Promise.all([
    assets.loadTexture('scenery/tree_sprays.png',true),
    Promise.all(TREE_NAMES.map(id=>assets.loadTexture('scenery/'+id+'.png',true))),
    assets.loadTexture('env/waternormals.jpg'),
    assets.loadGLB('scenery/endless-locomotive.glb'),assets.loadGLB('scenery/endless-coach.glb'),
    assets.loadGLB('scenery/endless-highspeed-cab.glb'),assets.loadGLB('scenery/endless-highspeed-coach.glb'),
  ]);
  const models=TREE_NAMES.map((id,i)=>makeTreeModel(id,sprays,cards[i],light));
  for(const model of models){
    sharedGeo.add(model.canopy);sharedGeo.add(model.distant);sharedGeo.add(model.proxy);
    sharedMats.add(model.solid);sharedMats.add(model.leaves);sharedMats.add(model.plain);
  }
  const treeDistance=(q:Quality)=>q==='high'?125:q==='medium'?93:70;
  const forest = endlessForest(cards,light,sun);
  const reflection = riverReflection(scene,light,sun,quality,WATER_Y);
  const cover = forestCover(ROAD_CHUNK);
  const stone = mats.terrain.userData.rockMap;
  const river = endlessRiverMaterial(normals, riverTime, reflection.texture, light,
    stone instanceof THREE.Texture ? stone : null);
  sharedMats.add(river);
  // Wet soil and gravel on the actual bank (local endless terrain only).
  const compileLand=mats.terrain.onBeforeCompile;
  mats.terrain.customProgramCacheKey=()=> 'endless-riverbank-v1';
  mats.terrain.onBeforeCompile=(shader,renderer)=>{
    compileLand.call(mats.terrain,shader,renderer);
    shader.uniforms.forestMask = {value:cover.texture};
    shader.uniforms.coverStep = {value:cover.step};
    shader.uniforms.landSun = {value:light.sun};
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D forestMask;
        uniform vec2 coverStep;
        uniform vec3 landSun;`)
      .replace('diffuseColor.rgb *= land;',`
      float wooded = max(smoothstep(32.,74.,-vWPos.x),smoothstep(112.,160.,vWPos.x));
      float crown = smoothstep(45.,113.,vWPos.y);
      float cliff = 1. - smoothstep(.71,.954,vWNy + (g2.g-.11)*.48 -.18*crown + .14*(bank-.5));
      vec3 floorColor = grass * vec3(.46,.74,.85) + vec3(.009,.013,.012);
      vec3 gneiss = mix(rock,ledge,.45) * vec3(.74,.81,.93)*(.62+.60*bank);
      land = mix(turf*vec3(.72,.97,1.09), mix(floorColor,gneiss,cliff),wooded);
      if (vWPos.x>16. && vWPos.x<165.) {
        float shore = vWPos.y + 2.2;
        float height = shore + (g1.g-.11)*.71 + (g2.g-.11)*2.4;
        float meadow = smoothstep(.052,.158,g2.g);
        land *= mix(vec3(.61,.78,.91),vec3(1.30,1.18,.91),meadow);
        vec3 gravel = rock * vec3(.66,.60,.49) * (.85+g1.g);
        float wet = smoothstep(.0,.66,max(0.,shore+.23*(height-shore)));
        land = mix(gravel * (.55+.45*wet),land,smoothstep(.0,.80,height)*smoothstep(.0,.24,shore));
      }
      vec2 uvCover = (vWPos.xz + vec2(216.,0.)) * coverStep;
      float occlusion = texture2D(forestMask, uvCover).r;
      vec2 sunOffset = landSun.xz * coverStep * (4. / max(.25,landSun.y));
      float shade = .6*texture2D(forestMask, uvCover+sunOffset).r + .4*texture2D(forestMask, uvCover+.5*sunOffset).r;
      float fade = 1. - smoothstep(.445,.485,abs(uvCover.x-.5));
      land *= 1. - fade * min(.72,.51*occlusion + .37*shade*smoothstep(40.,82.,distance(cameraPosition,vWPos)));
      diffuseColor.rgb *= land;
    `).replace('#include <fog_fragment>', `
      #ifdef USE_FOG
        float mist=smoothstep(fogNear,fogFar,vFogDepth);
        float pass=smoothstep(38.,148.,vWPos.y);
        // Cool the shadowed crags above the warm valley inversion.
        vec3 air=mix(fogColor,fogColor*vec3(.67,.82,1.04),pass*(1.-smoothstep(650.,1100.,vFogDepth)));
        gl_FragColor.rgb=mix(gl_FragColor.rgb,air,mist + (1.-mist)*.13*pass);
      #endif`);
  };
  mats.grass.color.multiply(new THREE.Color('#e0e7ff'));
  // 规格未指定：复用沥青纹理做低频磨耗，车辙带较紧实，靠近路肩积有浅色砂砾。
  mats.asphalt.customProgramCacheKey = () => 'endless-asphalt';
  mats.asphalt.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      #ifdef USE_MAP
        float across = abs(vMapUv.x*8.);
        float grain = texture2D(map, vMapUv * vec2(.29,.12)).r;
        float lane = abs(abs(across - 3.35) - .87);
        float grit = texture2D(map,vMapUv*vec2(2.28,.14)+.6).g;
        float polish = 1. - smoothstep(.075,.62,lane);
        float seal = (1.-smoothstep(.011,.035+fwidth(across),abs(across-3.55+.28*grain)));
        diffuseColor.rgb *= vec3(.868,.94,1.) * (.81+3.6*grain+2.7*grit-.22*polish-.17*seal);
        diffuseColor.rgb += vec3(.034,.026,.016)*smoothstep(5.8,7.,across+grit);
      #endif`).replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      #ifdef USE_MAP
        roughnessFactor=clamp(roughnessFactor-.188*polish-.21*seal,.45,1.);
      #endif`);
  };
  const fallbackCar=(locomotive:boolean)=>{
    const group=new THREE.Group();
    const body=new THREE.Mesh(box,material(locomotive?0x2b5163:0x8d9b91));
    body.scale.set(3,3,locomotive?16:20);body.position.y=2;group.add(body);
    const stripe=new THREE.Mesh(box,line);stripe.scale.set(3.02,.32,locomotive?14:19);stripe.position.y=2.4;group.add(stripe);
    return group;
  };
  const updateTrain = rollingStock(train, light, RAIL_X, fallbackCar, engine, coach, highCab, highCoach);

  const pose=new THREE.Object3D();
  function instances(parent:THREE.Group, geometry:THREE.BufferGeometry, mat:THREE.Material|THREE.Material[], boxes:Box[], name:string) {
    if(!boxes.length)return;
    const m=new THREE.InstancedMesh(geometry,mat,boxes.length);m.name=name;
    boxes.forEach(([x,y,z,w,h,l],i)=>{pose.position.set(x,y,z);pose.rotation.set(0,0,0);pose.scale.set(w,h,l);pose.updateMatrix();m.setMatrixAt(i,pose.matrix);});
    m.receiveShadow=true;m.castShadow=name==='steel-rails'||name==='guard-posts';m.computeBoundingSphere();parent.add(m);
  }
  function strip(parent:THREE.Group,x0:number,x1:number,y:number,mat:THREE.Material, name:string) {
    const geometry=new THREE.PlaneGeometry(x1-x0,ROAD_CHUNK);geometry.rotateX(-Math.PI/2);
    geometry.translate((x0+x1)/2,y,ROAD_CHUNK/2);
    const uv=geometry.getAttribute('uv');
    for(let i=0;i<uv.count;i++) uv.setXY(i,(x0+(x1-x0)*uv.getX(i))/8,(1-uv.getY(i))*ROAD_CHUNK/8);
    sharedGeo.add(geometry);
    const mesh=new THREE.Mesh(geometry,mat);mesh.name=name;mesh.receiveShadow=true;parent.add(mesh);
  }
  function roadTemplate() {
    const group = new THREE.Group();
    strip(group,-7,7,.012,mats.asphalt,'asphalt');
    strip(group,-10,-7,.005,mats.grass,'shoulder-left');strip(group,7,10,.005,mats.grass,'shoulder-right');
    const markings:Box[]=[[-6.7,.026,ROAD_CHUNK/2,.14,.025,ROAD_CHUNK],[6.7,.026,ROAD_CHUNK/2,.14,.025,ROAD_CHUNK]];
    for(let z=4;z<ROAD_CHUNK;z+=12)markings.push([0,.026,z,.14,.025,4]);
    instances(group,box,line,markings,'road-markings');
    const rails:Box[]=[], posts:Box[]=[], ties:Box[]=[];
    for(const x of [-10,10]) {
      for(let z=2;z<ROAD_CHUNK;z+=4) posts.push([x,.39,z,.13,.78,.16]);
    }
    strip(group,RAIL_X-2,RAIL_X+2,.08,gravel,'rail-bed');
    for(const x of [RAIL_X-.76,RAIL_X+.76])rails.push([x,.30,ROAD_CHUNK/2,.10,.12,ROAD_CHUNK]);
    for(let z=.5;z<ROAD_CHUNK;z+=1) ties.push([RAIL_X,.16,z,2.75,.14,.20]);
    instances(group,box,steel,rails,'steel-rails');
    instances(group,box,post,posts,'guard-posts');instances(group,box,sleepers,ties,'rail-sleepers');
    const outline = electrify(group,RAIL_X,ROAD_CHUNK);
    sharedGeo.add(outline);
    group.traverse(node=>{
      if(node instanceof THREE.Mesh) {
        sharedGeo.add(node.geometry);
        if(node.name==='catenary'||node.name==='guard-folds')sharedMats.add(node.material);
      }
    });
    return {group, outline};
  }

  const {group:fixed, outline} = roadTemplate();
  // A far chunk only needs the silhouette of the guard rails and contact wire.
  // Keep the whole profile for telephoto lenses, and use hysteresis for reversals.
  function chunkDetail(group:THREE.Group, land:THREE.Mesh, bankDetail:(near:boolean)=>void) {
    const sleepers=group.getObjectByName('rail-sleepers')!;
    const posts=group.getObjectByName('guard-posts')!;
    const folds=group.getObjectByName('guard-folds') as THREE.Mesh;
    const fine=folds.geometry;
    land.geometry.computeBoundingBox();
    const bounds=land.geometry.boundingBox!.clone().translate(group.position);
    let near=true;
    return (frustum:THREE.Frustum, distance:number)=>{
      // The wide height field's sphere can extend 900 m behind the eye.
      land.visible=frustum.intersectsBox(bounds);
      const detailed=distance<(near?350:305);
      if (detailed===near) return;
      near=detailed;
      sleepers.visible=posts.visible=near;
      folds.geometry=near?fine:outline;
      bankDetail(near);
    };
  }
  const details=new Map<THREE.Group,{prepare:ReturnType<typeof chunkDetail>;release:()=>void}>();
  const groundPlane = new THREE.PlaneGeometry(LAND_RIGHT-LAND_LEFT,ROAD_CHUNK,LAND_COLS,LAND_ROWS);
  groundPlane.rotateX(-Math.PI/2);
  groundPlane.translate((LAND_RIGHT+LAND_LEFT)/2,0,ROAD_CHUNK/2);
  sharedGeo.add(groundPlane);

  // 规格未指定：每帧只准备一部分远景。完成前不加入场景、不写倒影和林下遮蔽，
  // 掉头或切换画质时可直接丢弃未上传的几何，不会改变当前画面。
  function* assembleChunk(index:number) {
    const group = fixed.clone();
    group.name='road-chunk-'+index;
    group.position.z=index*ROAD_CHUNK;
    yield;
    const grid = terrainGrid(index);
    const geo = groundPlane.clone();
    grid.fill(geo);
    const land=new THREE.Mesh(geo,mats.terrain);land.receiveShadow=true;land.name='hills';group.add(land);
    yield;
    const surface=new THREE.Mesh(endlessRiverGeometry(index,ROAD_CHUNK,WATER_Y,LAND_LEFT,LAND_RIGHT,LAND_COLS,LAND_ROWS,grid.height),river);
    surface.name='river';surface.receiveShadow=true;group.add(surface);
    // Batch by species and short roadside cells. The camera selects detailed
    // sprays only close by; distant trees use the same crossed cards/proxy as
    // the closed circuits, including from overhead/free-camera views.
    const batches=new Map<string,EndlessTree[]>(),forestBatches=new Map<string,EndlessTree[]>();
    const {ground} = grid;
    yield;
    const trees = endlessTrees(index,ground);
    yield;
    // Render the low band in the existing verge batches. Keep the planting
    // points for reflections, ground cover and the missing-atlas fallback.
    const shrubs:EndlessTree[]=[];
    for(const tree of trees){
      const road=tree.cell.startsWith('road');
      if(maps?.brush && road && tree.x>RAIL_X && tree.x<0){
        shrubs.push(tree);
        continue;
      }
      if(!road&&!cards[tree.variant])continue;
      const target=road?batches:forestBatches,key=road?tree.cell+':'+tree.variant:tree.cell;
      const batch=target.get(key);
      if(batch)batch.push(tree);else target.set(key,[tree]);
    }
    yield;
    const {rocks:skerries,detail}=yield* banks(group,index,ground,quality,shrubs);
    const prepare=chunkDetail(group,land,detail);
    const mirrored = trees.filter(t=>t.x>=-168 && t.x<=280 && cards[t.variant]);
    const reflectionTrees = forest.tile(mirrored,true);
    yield;
    // 规格未指定：每步最多准备 8 批单面树，或 4 批带独立阴影的近树。
    let count = 0;
    for (const batch of forestBatches.values()) {
      group.add(forest.tile(batch));
      if (++count % 8 === 0) yield;
    }
    count = 0;
    for(const batch of batches.values()){
      const model=models[batch[0].variant];
      const center=new THREE.Vector3();
      for(const tree of batch){center.x+=tree.x;center.y+=tree.y;center.z+=tree.z;}
      center.divideScalar(batch.length);
      const makeMesh=(geo:THREE.BufferGeometry,mat:THREE.Material,name:string)=>{
        const mesh=new THREE.InstancedMesh(geo,mat,batch.length);
        mesh.name=name;mesh.receiveShadow=true;
        return mesh;
      };
      const near=makeMesh(model.canopy,model.solid,'tree_endless');
      const far=makeMesh(model.distant,model.leaves,'tree_endless-distant');
      const proxy=makeMesh(model.proxy,model.plain,'tree_endless-proxy');
      for(let i=0;i<batch.length;i++){
        const tree=batch[i];
        pose.position.set(tree.x-center.x,tree.y-center.y,tree.z-center.z);
        pose.rotation.set(0,tree.rotation,0);pose.scale.setScalar(tree.scale);pose.updateMatrix();
        near.setMatrixAt(i,pose.matrix);far.setMatrixAt(i,pose.matrix);proxy.setMatrixAt(i,pose.matrix);
      }
      for(const mesh of [near,far,proxy])mesh.computeBoundingSphere();
      far.receiveShadow=false;far.visible=proxy.visible=false;
      const cluster=new TreeCluster(model,proxy);
      cluster.addLevel(near,0);cluster.addLevel(far,treeDistance(quality),.10);
      cluster.setShadowDetail(quality);
      cluster.position.copy(center);group.add(cluster);
      // Low/medium keep real alpha-tested canopy shadows, without rendering
      // the full detailed trees twice. The shadow-only batch casts through
      // the current sun's shadow map and is invisible to the color pass.
      const shadow=makeMesh(model.ready?model.distant:model.proxy,model.ready?model.leaves:model.plain,'endless-tree-shadow');
      for(let i=0;i<batch.length;i++){near.getMatrixAt(i,pose.matrix);shadow.setMatrixAt(i,pose.matrix);}
      shadow.position.copy(center);shadow.computeBoundingSphere();
      shadow.castShadow=true;shadow.receiveShadow=false;shadow.visible=quality!=='high';
      shadow.count=0;
      shadow.onBeforeShadow=()=>{shadow.count=batch.length;};
      shadow.onAfterShadow=()=>{shadow.count=0;};
      group.add(shadow);
      if (++count % 4 === 0) yield;
    }
    return {group,geo,trees,reflectionTrees,skerries,prepare};
  }

  function startChunk(index:number) {
    const steps = assembleChunk(index);
    return {index,steps,progress:steps.next()};
  }
  let pending: ReturnType<typeof startChunk> | undefined;
  function attachChunk(index:number) {
    const job = pending?.index === index ? pending : startChunk(index);
    // Loading, teleports and short approaches can cross the boundary without a complete draft.
    while (!job.progress.done) job.progress = job.steps.next();
    const {group,geo,trees,reflectionTrees,skerries,prepare} = job.progress.value;
    const freeMirror = reflection.add(group.position.z,geo,reflectionTrees,skerries);
    const freeCover = cover.add(index,trees);
    details.set(group,{prepare,release(){freeMirror();freeCover();}});
    root.add(group);
    return group;
  }
  function removeChunk(group:THREE.Group) {
    details.get(group)?.release();
    details.delete(group);
    group.traverse(node=>{
      if(node instanceof THREE.InstancedMesh)node.dispose();
      if(node instanceof THREE.Mesh&&!sharedGeo.has(node.geometry))node.geometry.dispose();
    });group.removeFromParent();
  }
  const initialRailMotion=new EndlessRailMotion();
  let lastCenter=NaN,lastRadius=0,lastZ=0;
  function update(z:number,dt:number,motion:Readonly<EndlessRailMotion> = initialRailMotion){
    riverTime.value=(riverTime.value+Math.max(0,dt))%2000;
    const radius=quality==='low'?4:5,center=Math.floor(z/ROAD_CHUNK);
    if(center!==lastCenter||radius!==lastRadius){
      const wanted=new Set(endlessChunkIndices(z,radius));
      for(const [index,chunk] of chunks) if(!wanted.has(index)){removeChunk(chunk);chunks.delete(index);}
      for(const index of wanted)if(!chunks.has(index))chunks.set(index,attachChunk(index));
      pending=undefined;
      lastCenter=center;lastRadius=radius;
    } else if (lastZ !== z) {
      // 规格未指定：距下一段 160 m 时开始预备，始终只保留一个方向。
      const direction = z > lastZ ? 1 : -1;
      const distance = direction > 0 ? (center+1)*ROAD_CHUNK-z : z-center*ROAD_CHUNK;
      if (distance <= 160) {
        const index = center + direction*(radius+1);
        if (pending?.index !== index) pending = startChunk(index);
        else if (!pending.progress.done) pending.progress = pending.steps.next();
      }
    }
    lastZ=z;
    updateTrain(get().endlessRail, motion, z, dt);
  }
  function setQuality(next: Quality) {
    pending = undefined;
    quality = next;
    reflection.setQuality(next);
    for (const g of chunks.values()) g.traverse(o => {
      if (o instanceof TreeCluster) {
        o.levels[1].distance = treeDistance(next);
        o.setShadowDetail(next);
      } else if (o.name === 'endless-tree-shadow') o.visible = next !== 'high';
    });
    lastCenter = NaN;
  }
  function dispose(){
    pending = undefined;
    for(const chunk of chunks.values())removeChunk(chunk);chunks.clear();
    forest.dispose();reflection.dispose();cover.texture.dispose();
    sharedGeo.forEach(g=>g.dispose());
    // Unique materials also used only by the streamed chunks must be disposed after the final chunk.
    for(const mat of sharedMats){for(const v of Object.values(mat))if(v instanceof THREE.Texture)v.dispose(); mat.dispose();}
    // Train meshes are disposed by trackScene's existing scene disposal.
  }
  update(0,0);
  const frustum=new THREE.Frustum(), projection=new THREE.Matrix4();
  const chaseScale=1/Math.tan(THREE.MathUtils.degToRad(62/2));
  function prepare(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    const far = scene.fog instanceof THREE.Fog ? scene.fog.far : Infinity;
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const scale=Math.min(1,chaseScale/camera.projectionMatrix.elements[5]);
    for (const chunk of chunks.values()) {
      const delta = camera.position.z - chunk.position.z;
      chunk.visible = delta >= -far && delta <= far + ROAD_CHUNK;
      if(chunk.visible)details.get(chunk)!.prepare(frustum,Math.max(0,-delta,delta-ROAD_CHUNK)*scale);
    }
    reflection.render(renderer,camera);
  }
  return {root,update,setQuality,dispose,heightAt:endlessTerrain,prepare};
}
