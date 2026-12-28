import * as THREE from 'three';
import type { AssetManager } from '@/assets/assetManager';
import { hash2 } from '@/math/noise';
import type { TrackMaterials } from './materials';
import { QUALITY, type Quality } from './quality';

export const ROAD_CHUNK = 400;
const RAIL_X = -26, WATER_Y = -2.2;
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
interface Part { geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }
type Box = [x:number,y:number,z:number,w:number,h:number,l:number];
export async function buildEndlessRoad(scene:THREE.Scene, assets:AssetManager, mats:TrackMaterials, initialQuality:Quality) {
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
  const sleepers=material(0x524c45), river=material(0x315c73,.2,.18);
  const gravel=material(0x77736b);
  const parts:Part[][]=[];
  const train=new THREE.Group(); train.name='endless-train'; root.add(train);
  const [trees, engine, coach]=await Promise.all([
    Promise.all(['tree_a','tree_b','tree_c'].map(id=>assets.loadScenery(id))),
    assets.loadGLB('scenery/endless-locomotive.glb'),assets.loadGLB('scenery/endless-coach.glb'),
  ]);
  for (const model of trees) {
    const list:Part[]=[];
    if (model) {
      model.updateMatrixWorld(true);
      model.traverseVisible(node=>{
        if (!(node instanceof THREE.Mesh)) return;
        const geo=node.geometry.clone().applyMatrix4(node.matrixWorld); sharedGeo.add(geo);
        // AssetManager owns the original model. The instanced meshes share a geometry copy.
        const mats=Array.isArray(node.material)?node.material:[node.material]; mats.forEach(m=>sharedMats.add(m));
        list.push({geometry:geo,material:node.material});
        sharedGeo.add(node.geometry);
      });
    }
    parts.push(list);
  }
  if (parts.every(p=>!p.length)) {
    const cone=new THREE.ConeGeometry(2.7,7,6);cone.translate(0,4.7,0);sharedGeo.add(cone);
    const stem=new THREE.CylinderGeometry(.22,.33,3,6);stem.translate(0,1.5,0);sharedGeo.add(stem);
    parts[0]=[{geometry:cone,material:material(0x315a3b)},{geometry:stem,material:material(0x6c4e33)}];
  }
  const fallbackCar=(locomotive:boolean)=>{
    const group=new THREE.Group();
    const body=new THREE.Mesh(box,material(locomotive?0x2b5163:0x8d9b91));
    body.scale.set(3,3,locomotive?16:20);body.position.y=2;group.add(body);
    const stripe=new THREE.Mesh(box,line);stripe.scale.set(3.02,.32,locomotive?14:19);stripe.position.y=2.4;group.add(stripe);
    return group;
  };
  train.add(engine??fallbackCar(true));
  for(let i=0;i<5;i++){ const car=coach?.clone(true)??fallbackCar(false);car.position.z=-19.5-i*21;train.add(car); }
  train.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true;}});

  const pose=new THREE.Object3D();
  function instances(parent:THREE.Group, geometry:THREE.BufferGeometry, mat:THREE.Material|THREE.Material[], boxes:Box[], name:string) {
    if(!boxes.length)return;
    const m=new THREE.InstancedMesh(geometry,mat,boxes.length);m.name=name;
    boxes.forEach(([x,y,z,w,h,l],i)=>{pose.position.set(x,y,z);pose.rotation.set(0,0,0);pose.scale.set(w,h,l);pose.updateMatrix();m.setMatrixAt(i,pose.matrix);});
    m.receiveShadow=true;m.computeBoundingSphere();parent.add(m);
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
    const cols=144,rows=32,left=-920,right=920;
    const geo=new THREE.PlaneGeometry(right-left,ROAD_CHUNK,cols,rows);geo.rotateX(-Math.PI/2);
    geo.translate((left+right)/2,0,ROAD_CHUNK/2);
    const positions=geo.getAttribute('position');
    for(let i=0;i<positions.count;i++){
      const x=positions.getX(i),z=positions.getZ(i);
      positions.setY(i,endlessTerrain(x,index*ROAD_CHUNK+z)-.07);
    }
    geo.computeVertexNormals();const land=new THREE.Mesh(geo,mats.terrain);land.receiveShadow=true;land.name='hills';group.add(land);
    strip(group,18,240,WATER_Y,river,'river');
    const placements:THREE.Matrix4[][]=parts.map(()=>[]);
    for(let j=0;j<100;j++){
      const z=hash2(index,j,135)*ROAD_CHUNK;
      const side=j%3===0?1:-1;
      const x=side===1?150+hash2(index,j,137)*170:-38-hash2(index,j,136)*230;
      const y=endlessTerrain(x,index*ROAD_CHUNK+z);
      if(y<=WATER_Y+.6)continue;
      const variant=Math.floor(hash2(index,j,138)*parts.length)%parts.length;
      if(!parts[variant].length)continue;
      pose.position.set(x,y-.1,z);pose.rotation.set(0,hash2(index,j,139)*2*Math.PI,0);
      pose.scale.setScalar(.7+hash2(index,j,140)*.8);pose.updateMatrix();placements[variant].push(pose.matrix.clone());
    }
    for(let variant=0;variant<parts.length;variant++)for(const part of parts[variant]){
      const matrices=placements[variant];if(!matrices.length)continue;
      const m=new THREE.InstancedMesh(part.geometry,part.material,matrices.length);m.name='tree_endless';
      matrices.forEach((matrix,i)=>m.setMatrixAt(i,matrix));m.castShadow=QUALITY[quality].treeShadows;
      m.receiveShadow=true;m.computeBoundingSphere();group.add(m);
    }
    return group;
  }
  function removeChunk(group:THREE.Group) {
    group.traverse(node=>{
      if(node instanceof THREE.InstancedMesh)node.dispose();
      if(node instanceof THREE.Mesh&&!sharedGeo.has(node.geometry))node.geometry.dispose();
    });group.removeFromParent();
  }
  let time=0,lastCenter=NaN,lastRadius=0;
  function update(z:number,dt:number){
    time+=Math.max(0,dt);
    const radius=quality==='low'?4:5,center=Math.floor(z/ROAD_CHUNK);
    if(center!==lastCenter||radius!==lastRadius){
      const wanted=new Set(endlessChunkIndices(z,radius));
      for(const [index,chunk] of chunks) if(!wanted.has(index)){removeChunk(chunk);chunks.delete(index);}
      for(const index of wanted)if(!chunks.has(index))chunks.set(index,createChunk(index));
      lastCenter=center;lastRadius=radius;
    }
    // Reuse the nearest train from an evenly spaced service. Index changes beyond the fog range.
    const period=5000, travel=time*48+95;
    const service=Math.round((z-travel)/period);
    train.position.set(RAIL_X,.36,travel+service*period);
  }
  function setQuality(next:Quality){quality=next;for(const g of chunks.values())g.traverse(o=>{if(o instanceof THREE.InstancedMesh&&o.name==='tree_endless')o.castShadow=QUALITY[next].treeShadows;});lastCenter=NaN;}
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
