import {
  InstancedMesh, Object3D, type BufferGeometry, type Group, type Material, type Texture,
} from 'three';
import { mulberry32 } from '@/math/rng';
import { valueNoise } from '@/math/noise';
import { boulder, graniteRidge, stoneMaterial, type HeightAt } from './geology';
import type { TrackMaterials } from './materials';
import type { Quality } from './quality';
import { brushMaterial, Understory } from './understory';
import type { EndlessTree } from './endlessForest';

export interface BankMaps {
  brush:Texture | null;
  strata:Texture | null;
}

// Sampling the grid which actually fed the river mesh also works on long,
// diagonal shallows where the analytic water contour misses by several metres.
function waterEdge(ground:HeightAt,z:number,side:number,level:number){
  let wet=67, dry=side<0?18:157;
  for(let k=0;k<8;k++){
    const x=(wet+dry)*.5;
    if(ground(x,z)<level)wet=x;
    else dry=x;
  }
  return dry;
}

export function riverBanks(mats:TrackMaterials, maps:BankMaps|undefined,
  sharedGeo:Set<BufferGeometry>, sharedMats:Set<Material>, level:number, length:number){
  const scree=boulder(1125,true), granite=graniteRidge();
  const distantScree=boulder(1125,'distant'), distantGranite=graniteRidge(true);
  const stone=stoneMaterial(mats,maps?.strata ?? null,level);
  const brush=maps?.brush ? brushMaterial(maps.brush) : null;
  sharedGeo.add(scree); sharedGeo.add(granite);
  sharedGeo.add(distantScree); sharedGeo.add(distantGranite);
  sharedMats.add(stone);
  if(brush)sharedMats.add(brush);
  const pose=new Object3D();

  return function* plant(group:Group,index:number,ground:HeightAt,quality:Quality,shrubs:readonly EndlessTree[]) {
    const plants=brush ? new Understory():null;
    const offset=index*length, rng=mulberry32(12752+index);
    const rocks=new InstancedMesh(scree,stone,400);
    const ridge=new InstancedMesh(granite,stone,64);
    rocks.name='river-boulders';
    ridge.name='granite-spurs';
    rocks.count=ridge.count=0;
    for(let i=0;i<100;i++){
      const z=(i+.1+.8*rng())*length/100;
      for(const side of [-1,1]){
        const x=waterEdge(ground,offset+z,side,level);
        const bluff=valueNoise(side*2,(offset+z)/38,817);
        const gravel=valueNoise(side*2,(offset+z)/14,812);
        // Bands of exposed rock give way to low marsh and small isolated
        // headlands. Leave the central channel free to reflect the sky.
        if (bluff+gravel*.46 > -.11) {
          for(let j=0;j<2;j++){
            const X=x+(rng()-.44)*6.7;
            const Y=ground(X,z+offset);
            const r=.23+(.28+1.29*rng()**2)*(.92+.51*bluff);
            if(Y+r<level-.16)continue;
            pose.position.set(X,Y-.23*r,z+rng()-.5);
            pose.scale.set(r*(.7+rng()),r*(.43+.63*rng()),r*1.65);
            pose.rotation.set(.24*rng(),.43+gravel*.58+rng(),.62*(rng()-.5));
            pose.updateMatrix();
            rocks.setMatrixAt(rocks.count++,pose.matrix);
          }
        }
        if(!plants)continue;
        for(let j=0;j<4;j++){
          const X=x+side*(rng()**2*11+.5), Z=z+(rng()-.5)*3;
          const y=ground(X,offset+Z);
          const kind=y<level+.15 ? 1 : bluff < -.29 && j===1 ? 3 : j>1 ? 2 : rng()>.6 ? 0 : 1;
          const h=(kind===3?4.84:kind===2?1.64:.91)*(.68+.63*rng());
          if(y<level-.21 || X<15 || rng()<.32+.36*gravel)continue;
          plants.add(X,y-.03,Z,h*(1.42+.61*rng()),h,kind,rng());
        }
      }
      if(i===49)yield;
    }
    yield;
    for(let i=0;i<64;i++){
      const z=(i+.2+.6*rng())*length/64;
      const side=i%2?-1:1;
      const x=side<0 ? -69-31*rng() : 154+39*rng();
      const rockiness=valueNoise(side*4,(z+offset)/112,981);
      if (rockiness<-.37 || rng()<.12)continue;
      const r=6.6+(8+rockiness*8)*rng();
      pose.position.set(x,ground(x,offset+z)-.32*r,z);
      pose.scale.set(.59*r,r*(.71+rockiness*.46),r*1.32);
      pose.rotation.set(.34*(rng()-.5),side*(.63+.54*rng()),side*.29);
      pose.updateMatrix();
      ridge.setMatrixAt(ridge.count++,pose.matrix);
    }
    for(const mesh of [rocks,ridge]){
      mesh.castShadow=mesh.receiveShadow=true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
    if (plants && brush){
      const n=quality==='low'?72:128;
      // Short grass in the gaps between trunks. A second independent
      // scale of clumps prevents the forest floor reading as a wall.
      for(let i=0;i<n;i++){
        const z=(i+rng())*length/n;
        for(const side of [-1,1]) {
          const thicket=valueNoise(side,(z+offset)/31,118);
          if (thicket<-.25)continue;
          const x=(12.05+rng()*6.8)*side, y=ground(x,z+offset);
          const type=rng()<.44 ? 2 : rng()<.47 ? 0 : 1;
          const h=(type===2 && side>0 ? 1.48 : .6)*(.58+rng()*.75)*(.98+.46*thicket);
          if(y>level+.2 && Math.abs(x)-h>10.4)plants.add(x,y-.06,z,h*1.61,h,type,rng());
        }
      }
      // Keep the line of sight above the rail embankment. Use the existing
      // verge tiles and mix grasses around the off-centre woody core.
      for(const p of shrubs){
        const h=p.scale*10.1;
        const kind=h>1 && p.variant===0 ? 3 : 2;
        plants.add(p.x,p.y+.05,p.z,h*(1.36+rng()),h,kind,rng(),true);
        for(const side of [-1,1]){
          const x=p.x+(rng()-.5)*1.38,z=p.z+side*(.36+rng())*h;
          const size=h*(.28+.47*rng());
          plants.add(x,ground(x,offset+z)-.04,z,1.9*size,size,rng()<.38?2:1,rng());
        }
      }
      yield;
      group.add(plants.build(brush,quality));
    }
    yield;
    return {
      rocks,
      // Keep transforms, colours and the reflection pass intact at every LOD.
      detail(near:boolean) {
        rocks.geometry=near?scree:distantScree;
        ridge.geometry=near?granite:distantGranite;
      },
    };
  };
}
