import * as THREE from 'three';
import type { AssetManager } from '@/assets/assetManager';
import { hash2, valueNoise } from '@/math/noise';
import { get, type EndlessRail } from '@/game/settings';
import type { TrackMaterials } from './materials';
import type { Quality } from './quality';
import { lightFoliage, type CanopyLight } from './foliage';
import { crossedCard, makeTreeModel, TreeCluster, treeSize } from '@/track/trees';
import { endlessRiverGeometry, endlessRiverMaterial } from './endlessRiver';

export const ROAD_CHUNK = 400;
const RAIL_X = -26, WATER_Y = -2.2;
const LAND_LEFT=-920,LAND_RIGHT=920,LAND_COLS=144,LAND_ROWS=32;
export const ENDLESS_RAIL_SPEED_KMH: Readonly<Record<EndlessRail,number>> = {train:300,highSpeed:400};
const smooth = (a:number,b:number,x:number) => { const t=Math.min(1,Math.max(0,(x-a)/(b-a))); return t*t*(3-2*t); };
export function endlessTerrain(x:number,z:number) {
  const ridge = 38 + 19*Math.sin(z*.0031) + 9*Math.sin(z*.009);
  if (x < -34) {
    const d = -x;
    return smooth(34,100,d)*(9 + ridge*(.55+.45*Math.sin(d*.012+z*.002)) + 17*Math.sin(d*.006-z*.004)**2);
  }
  if (x > 15) {
    const bank = 39 + 8*Math.sin(z*.005);
    const river = smooth(18,bank,x)*(1-smooth(bank+55,bank+90,x));
    const hills = smooth(bank+85,bank+180,x)*(22+28*Math.sin(x*.011+z*.003)**2+20*Math.sin(x*.006-z*.002)**2);
    return hills-5*river;
  }
  return 0;
}
export function endlessChunkIndices(z:number, radius:number) {
  const center=Math.floor(z/ROAD_CHUNK);
  return Array.from({length:2*radius+1},(_,i)=>center-radius+i);
}
const TREE_NAMES = ['tree_a','tree_b','tree_c'] as const;
interface EndlessTree { x:number; y:number; z:number; scale:number; variant:number; rotation:number; cell:string }
// Match the actual triangles of the coarse streamed terrain rather than its
// analytic height at the roots. Trees remain planted, even on steep hills.
export function endlessGround(x:number,z:number) {
  const dx=(LAND_RIGHT-LAND_LEFT)/LAND_COLS,dz=ROAD_CHUNK/LAND_ROWS;
  const ix=Math.floor((x-LAND_LEFT)/dx),iz=Math.floor(z/dz);
  const x0=LAND_LEFT+ix*dx,z0=iz*dz;
  const u=(x-x0)/dx,v=(z-z0)/dz;
  const a=endlessTerrain(x0,z0),b=endlessTerrain(x0,z0+dz);
  const c=endlessTerrain(x0+dx,z0+dz),d=endlessTerrain(x0+dx,z0);
  return (u+v<=1?a+(d-a)*u+(b-a)*v:c+(b-c)*(1-u)+(d-c)*(1-v))-.07;
}
export function endlessTrees(index:number): EndlessTree[] {
  const trees:EndlessTree[]=[];
  const add=(j:number,x:number,z:number,scale:number,road:boolean)=>{
    const worldZ=index*ROAD_CHUNK+z,y=endlessGround(x,worldZ);
    if(y<=WATER_Y+.75)return;
    trees.push({x,y:y-(road ? .12 : .30),z,scale,variant:Math.floor(hash2(index,j,138)*TREE_NAMES.length),
      rotation:hash2(index,j,139)*2*Math.PI,
      cell:road?'road'+Math.floor(z/100):'forest'+Math.floor(x/160)+':'+Math.floor(z/200)});
  };
  // Closely spaced but jittered roadside stands. A sparse second bank row
  // frames the river without covering it or extending roots into the water.
  for(let i=0;i<67;i++){
    const j=i*2,z=(i+.5)*ROAD_CHUNK/67;
    add(j,-15.0-hash2(index,j,136)*1.7,z+(hash2(index,j,135)-.5)*4.8,.74+hash2(index,j,140)*.28,true);
    add(j+1,14.3+hash2(index,j+1,136)*.4,z+(hash2(index,j+1,135)-.5)*4.8,.70+hash2(index,j+1,140)*.26,true);
  }
  for(let i=0;i<36;i++){
    const j=134+i;
    add(j,-20.3-hash2(index,j,136)*.3,(i+.5)*ROAD_CHUNK/36+(hash2(index,j,135)-.5)*2.4,.65+hash2(index,j,140)*.17,true);
  }
  for(let i=0;i<20;i++){
    const j=170+i;
    if(hash2(index,j,142)<.65)add(j,18.8+hash2(index,j,136)*1.1,(i+.5)*20+(hash2(index,j,135)-.5)*3,.66+hash2(index,j,140)*.18,true);
  }
  // Much denser woodland on the visible slopes and far bank. Only the
  // roadside bands above need detailed geometry; this entire distant forest
  // is a single atlas of existing cutout trees, instanced per culling tile.
  let id=200;
  for(const [from,to,spacing,density] of [
    [-320,-39,13,.86],[108,385,13,.88],
    [-880,-320,27,.55],[385,880,27,.55],
  ]){
    const nx=Math.floor((to-from)/spacing),nz=Math.floor(ROAD_CHUNK/spacing);
    for(let ix=0;ix<nx;ix++)for(let iz=0;iz<nz;iz++){
      const j=id++;
      const x=from+(ix+.15+.70*hash2(index,j,136))*(to-from)/nx;
      const z=(iz+.15+.70*hash2(index,j,135))*ROAD_CHUNK/nz;
      const worldZ=index*ROAD_CHUNK+z;
      const grove=valueNoise(x/68,worldZ/85,917);
      if(hash2(index,j,141)>density+.12*grove)continue;
      const slope=Math.hypot(endlessGround(x+3,worldZ)-endlessGround(x-3,worldZ),
        endlessGround(x,worldZ+3)-endlessGround(x,worldZ-3))/6;
      if(slope>1.58)continue;
      add(j,x,z,.84+hash2(index,j,140)*.61,false);
    }
  }
  return trees;
}
type Box = [x:number,y:number,z:number,w:number,h:number,l:number];
export async function buildEndlessRoad(scene:THREE.Scene, assets:AssetManager, mats:TrackMaterials, initialQuality:Quality, light:CanopyLight) {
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
  const riverTime={value:0};
  const gravel=material(0x77736b);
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
  const river=endlessRiverMaterial(normals,riverTime);sharedMats.add(river);
  // Reuse the existing forest atlas strategy (three species, one texture).
  const forestTemplate=crossedCard(1,1);sharedGeo.add(forestTemplate);
  const atlasCanvas=document.createElement('canvas');
  atlasCanvas.width=384;atlasCanvas.height=224;
  const context=atlasCanvas.getContext('2d')!;
  context.imageSmoothingQuality='high';
  cards.forEach((card,i)=>{if(card)context.drawImage(card.image,i*128+1,1,126,222);});
  const forestAtlas=new THREE.CanvasTexture(atlasCanvas);forestAtlas.colorSpace=THREE.SRGBColorSpace;
  const forestMat=new THREE.MeshLambertMaterial({map:forestAtlas,alphaTest:.38,side:THREE.DoubleSide});
  lightFoliage(forestMat,new THREE.Vector2(1,1),light,'atlas');sharedMats.add(forestMat);
  // Wet soil and gravel on the actual bank (local endless terrain only).
  const compileLand=mats.terrain.onBeforeCompile;
  mats.terrain.customProgramCacheKey=()=> 'endless-riverbank-v1';
  mats.terrain.onBeforeCompile=(shader,renderer)=>{
    compileLand.call(mats.terrain,shader,renderer);
    shader.fragmentShader=shader.fragmentShader.replace('diffuseColor.rgb *= land;',`
      if(vWPos.x>16.0&&vWPos.x<242.0){
        float height=vWPos.y+2.2;
        float bank=(1.0-smoothstep(.12,1.05,height))*smoothstep(-.6,-.05,height);
        vec3 wet=vec3(.105,.101,.063)*(.72+.62*g1.g);
        land=mix(land,wet,bank*.84);
      }
      diffuseColor.rgb *= land;
    `);
  };
  const fallbackCar=(locomotive:boolean)=>{
    const group=new THREE.Group();
    const body=new THREE.Mesh(box,material(locomotive?0x2b5163:0x8d9b91));
    body.scale.set(3,3,locomotive?16:20);body.position.y=2;group.add(body);
    const stripe=new THREE.Mesh(box,line);stripe.scale.set(3.02,.32,locomotive?14:19);stripe.position.y=2.4;group.add(stripe);
    return group;
  };
  const ordinary=new THREE.Group(), highSpeed=new THREE.Group();
  ordinary.name='endless-ordinary-train';highSpeed.name='endless-highspeed-train';
  ordinary.add(engine??fallbackCar(true));
  for(let i=0;i<5;i++){ const car=coach?.clone(true)??fallbackCar(false);car.position.z=-19.5-i*21;ordinary.add(car); }
  highSpeed.add(highCab??fallbackCar(true));
  for(let i=1;i<=4;i++){const car=highCoach?.clone(true)??fallbackCar(false);car.position.z=-25.6*i;highSpeed.add(car);}
  const tail=highCab?.clone(true)??fallbackCar(true);
  tail.position.z=-25.6*5;tail.rotation.y=Math.PI;highSpeed.add(tail);
  train.add(ordinary,highSpeed);
  train.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true;}});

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
    const mesh=new THREE.Mesh(geometry,mat);mesh.name=name;mesh.receiveShadow=true;parent.add(mesh);
  }
  function createChunk(index:number) {
    const group=new THREE.Group();group.name='road-chunk-'+index;group.position.z=index*ROAD_CHUNK; root.add(group);
    strip(group,-7,7,.012,mats.asphalt,'asphalt');
    strip(group,-10,-7,.005,mats.grass,'shoulder-left');strip(group,7,10,.005,mats.grass,'shoulder-right');
    const markings:Box[]=[[-6.7,.026,ROAD_CHUNK/2,.14,.025,ROAD_CHUNK],[6.7,.026,ROAD_CHUNK/2,.14,.025,ROAD_CHUNK]];
    for(let z=4;z<ROAD_CHUNK;z+=12)markings.push([0,.026,z,.14,.025,4]);
    instances(group,box,line,markings,'road-markings');
    const rails:Box[]=[], posts:Box[]=[], ties:Box[]=[];
    for(const x of [-10,10]) {
      rails.push([x,.62,ROAD_CHUNK/2,.15,.30,ROAD_CHUNK]);
      for(let z=2;z<ROAD_CHUNK;z+=4) posts.push([x,.39,z,.13,.78,.16]);
    }
    strip(group,RAIL_X-2,RAIL_X+2,.08,gravel,'rail-bed');
    for(const x of [RAIL_X-.76,RAIL_X+.76])rails.push([x,.30,ROAD_CHUNK/2,.10,.12,ROAD_CHUNK]);
    for(let z=.5;z<ROAD_CHUNK;z+=1) ties.push([RAIL_X,.16,z,2.75,.14,.20]);
    instances(group,box,steel,rails,'steel-rails');
    instances(group,box,post,posts,'guard-posts');instances(group,box,sleepers,ties,'rail-sleepers');
    // Shared border samples ensure neighboring chunks meet exactly even on long journeys.
    const cols=LAND_COLS,rows=LAND_ROWS,left=LAND_LEFT,right=LAND_RIGHT;
    const geo=new THREE.PlaneGeometry(right-left,ROAD_CHUNK,cols,rows);geo.rotateX(-Math.PI/2);
    geo.translate((left+right)/2,0,ROAD_CHUNK/2);
    const positions=geo.getAttribute('position');
    for(let i=0;i<positions.count;i++){
      const x=positions.getX(i),z=positions.getZ(i);
      positions.setY(i,endlessTerrain(x,index*ROAD_CHUNK+z)-.07);
    }
    geo.computeVertexNormals();const land=new THREE.Mesh(geo,mats.terrain);land.receiveShadow=true;land.name='hills';group.add(land);
    const surface=new THREE.Mesh(endlessRiverGeometry(index,ROAD_CHUNK,WATER_Y,left,right,cols,rows,endlessTerrain),river);
    surface.name='river';surface.receiveShadow=true;group.add(surface);
    // Batch by species and short roadside cells. The camera selects detailed
    // sprays only close by; distant trees use the same crossed cards/proxy as
    // the closed circuits, including from overhead/free-camera views.
    const batches=new Map<string,EndlessTree[]>(),forestBatches=new Map<string,EndlessTree[]>();
    for(const tree of endlessTrees(index)){
      const road=tree.cell.startsWith('road');
      if(!road&&!cards[tree.variant])continue;
      const target=road?batches:forestBatches,key=road?tree.cell+':'+tree.variant:tree.cell;
      const batch=target.get(key);
      if(batch)batch.push(tree);else target.set(key,[tree]);
    }
    for(const batch of forestBatches.values()){
      const geometry=forestTemplate.clone();
      geometry.setAttribute('forestSlot',new THREE.InstancedBufferAttribute(Uint8Array.from(batch,t=>t.variant),1));
      const mesh=new THREE.InstancedMesh(geometry,forestMat,batch.length);
      mesh.name='endless-forest-tile';mesh.castShadow=mesh.receiveShadow=false;
      const center=new THREE.Vector3();
      for(const t of batch){center.x+=t.x;center.z+=t.z;}
      center.divideScalar(batch.length);mesh.position.copy(center);
      for(let i=0;i<batch.length;i++){
        const t=batch[i],form=treeSize(TREE_NAMES[t.variant]),height=form.height*t.scale;
        pose.position.set(t.x-center.x,t.y,t.z-center.z);
        pose.scale.set(height*form.aspect,height,height*form.aspect);
        pose.rotation.set(0,t.rotation,0);pose.updateMatrix();mesh.setMatrixAt(i,pose.matrix);
      }
      mesh.computeBoundingSphere();group.add(mesh);
    }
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
    }
    return group;
  }
  function removeChunk(group:THREE.Group) {
    group.traverse(node=>{
      if(node instanceof THREE.InstancedMesh)node.dispose();
      if(node instanceof THREE.Mesh&&!sharedGeo.has(node.geometry))node.geometry.dispose();
    });group.removeFromParent();
  }
  let travel=95,lastCenter=NaN,lastRadius=0;
  function update(z:number,dt:number){
    const rail=get().endlessRail;
    const speedKmh=ENDLESS_RAIL_SPEED_KMH[rail];
    ordinary.visible=rail==='train';highSpeed.visible=rail==='highSpeed';
    train.userData.rail=rail;train.userData.speedKmh=speedKmh;
    // Accumulate distance, not elapsed time multiplied by the selected speed.
    // Switching the service while paused therefore never jumps its position.
    travel+=Math.max(0,dt)*speedKmh/3.6;
    riverTime.value=(riverTime.value+Math.max(0,dt))%2000;
    const radius=quality==='low'?4:5,center=Math.floor(z/ROAD_CHUNK);
    if(center!==lastCenter||radius!==lastRadius){
      const wanted=new Set(endlessChunkIndices(z,radius));
      for(const [index,chunk] of chunks) if(!wanted.has(index)){removeChunk(chunk);chunks.delete(index);}
      for(const index of wanted)if(!chunks.has(index))chunks.set(index,createChunk(index));
      lastCenter=center;lastRadius=radius;
    }
    // Reuse the nearest train from an evenly spaced service. Index changes beyond the fog range.
    const period=5000;
    const service=Math.round((z-travel)/period);
    train.position.set(RAIL_X,.36,travel+service*period);
  }
  function setQuality(next:Quality){quality=next;for(const g of chunks.values())g.traverse(o=>{if(o instanceof TreeCluster){o.levels[1].distance=treeDistance(next);o.setShadowDetail(next);}else if(o.name==='endless-tree-shadow')o.visible=next!=='high';});lastCenter=NaN;}
  function dispose(){
    for(const chunk of chunks.values())removeChunk(chunk);chunks.clear();
    sharedGeo.forEach(g=>g.dispose());
    // Unique materials also used only by the streamed chunks must be disposed after the final chunk.
    for(const mat of sharedMats){for(const v of Object.values(mat))if(v instanceof THREE.Texture)v.dispose(); mat.dispose();}
    // Train meshes are disposed by trackScene's existing scene disposal.
  }
  update(0,0);
  return {root,update,setQuality,dispose,heightAt:endlessTerrain};
}
