import { Group, InstancedMesh, Object3D, type MeshStandardMaterial } from 'three';
import { Construction, cladding } from '@/render/construction';
import { boulder, type HeightAt } from '@/render/geology';
import { valueNoise } from '@/math/noise';
import { mulberry32 } from '@/math/rng';
import type { Track } from './track';
import type { Quality } from '@/render/quality';
import type { Understory } from '@/render/understory';

const lime = 0xe7debf, clay = 0xa0412b, sill = 0x586062, slate = 0x28333e;
const timber = 0xd9d6bf, brass = 0xc78e5a;

// Two whitewashed keepers' buildings. Foundations are driven into the actual
// terrain mesh rather than sitting on the average height of the promontory.
function keeperHouse(wall: Construction, fittings: Construction, x: number, y: number, z: number,
  width: number, depth: number, eaves: number) {
  const pitch=.41, span=width/2, front=z-depth/2;
  wall.box(x,y+eaves/2-1,z,width,eaves+2,depth,lime);
  wall.box(x,y-.37,z,width+.25,1.22,depth+.24,sill);
  for(const sign of [-1,1]) {
    const end=z+sign*depth/2, a=x+span*sign;
    wall.quad([x-span*sign,y+eaves,end],[a,y+eaves,end],
      [x+.034*sign,y+eaves+span*pitch,end],[x-.034*sign,y+eaves+span*pitch,end],lime);
    wall.box(x+span*sign*.514,y+span*pitch*.486+eaves,z,
      Math.hypot(span,span*pitch)+.68,.19,depth+.82,clay,0,-sign*Math.atan(pitch));
    fittings.box(a+.26*sign,y+eaves-.14,z,.145,.18,depth+.7,slate);
    for(const along of [-.29,0,.29]){
      const h=z+along*depth;
      fittings.box(a+.03*sign,y+eaves*.55,h,.19,1.54,1.25,slate);
      fittings.box(a+.11*sign,y+eaves*.55,h,.051,1.24,.091,timber);
      fittings.box(a+.10*sign,y+eaves*.55-.72,h,.28,.13,1.48,timber);
    }
    for(const end of [front,z+depth/2]){
      const center=x+width*.29*sign;
      fittings.box(center,y+1.92,end,1.32,1.58,.18,slate);
      fittings.box(center,y+1.92,end,.09,1.49,.207,timber);
      fittings.box(center,y+1.92,end,1.36,.07,.212,timber);
      fittings.box(center,y+1.13,end,1.53,.166,.29,timber);
    }
  }
  wall.box(x,y+eaves+span*pitch+.042,z,.31,.21,depth+.91,0x7c3021);
  wall.box(x,y+1.23,front,1.42,2.63,.19,0x1c464c);
  fittings.box(x,y+2.38,front-.09,1.19,.31,.056,brass);
  fittings.box(x,y+2.64,front-.14,1.67,.17,.47,slate);
  wall.box(x,y+.13,front-.55,1.97,.24,1.18,sill);
  const chimneyX=x+.22*width, chimneyZ=z+.23*depth;
  wall.box(chimneyX,y+eaves+1.06,chimneyZ,.78,3.18,.76,lime);
  wall.box(chimneyX,y+eaves+2.7,chimneyZ,.94,.26,.96,slate);
}

// Cross the zero contour from the open sea. The rocky south-west nose is
// subsequently pierced by the road itself; keep every rock off the ribbon.
function shoreline(x: number, ground: HeightAt) {
  let lo=-705, hi=-355;
  for(let k=0;k<10;k++){
    const mid=(lo+hi)/2;
    if (ground(x,mid)>0) hi=mid;
    else lo=mid;
  }
  return (hi+lo)/2;
}

export function headland(track: Track, ground: HeightAt, stone: MeshStandardMaterial,
  garden: Understory | undefined, quality: Quality) {
  const base = new Group();
  base.name='light-station';
  const masonry = new Construction(), iron = new Construction();
  const foot=ground(60,-495);
  keeperHouse(masonry,iron,42,ground(42,-491),-491,8.6,13.9,4.9);
  keeperHouse(masonry,iron,78,ground(78,-490),-490,6.9,9.4,3.42);
  // A low stone curtain and an iron parapet carry across the point.
  for(let i=0;i<24;i++){
    const x=24+2.78*i;
    const z=-505.25+Math.abs(x-59)**2*.0043;
    const n=z+.0043*(2*2.78*(x-59)+2.78**2);
    const y=ground(x,z), next=ground(x+2.78,n);
    masonry.box(x+1.39,(y+next)*.5-.52,(z+n)*.5,2.92,1.85,.74,sill,
      -Math.atan2(n-z,2.78),Math.atan2(next-y,2.78));
    iron.box(x,y+.88,z,.096,1.27,.096,slate);
    iron.beam([x,y+1.5,z],[x+2.78,next+1.5,n],.083,timber);
    iron.beam([x,y+1.08,z],[x+2.78,next+1.08,n],.052,slate);
  }
  masonry.box(60,foot-.73,-495,9.35,1.55,9.35,0x988976);
  masonry.box(60,foot+.064,-495,9.50,.17,9.51,lime);
  base.add(masonry.mesh('light-station-houses',cladding()),
    iron.mesh('light-station-metal',cladding(.41,.38)));

  // Alternating coves, skerries and talus. Both long swells and local
  // joints influence the size, colour and clustering of the boulders.
  const rng=mulberry32(71587);
  const block=boulder(6281), cobble=boulder(9746,true);
  const pose=new Object3D();
  for(let band=-4;band<5;band++) {
    const shore=new InstancedMesh(block,stone,120);
    const reef=new InstancedMesh(cobble,stone,240);
    shore.count=reef.count=0;
    for(let k=0;k<120;k++) {
      const x=150*band+(k+rng())*1.25;
      const nearTower=Math.exp(-(((x-60)/49)**2));
      const reefiness=.58+.74*valueNoise(x/53,1,1991)+.38*valueNoise(x/13,1,91);
      if(reefiness+.53*nearTower < rng()*.85) continue;
      const radius=.46+(1.37+nearTower)*rng()**2*(.86+reefiness);
      const z=shoreline(x,ground);
      for(let j=0;j<(quality==='low'?2:3);j++) {
        const X=x+(rng()-.5)*radius*1.74;
        const Z=z+(rng()-.39)*(j===0?9:13)-rng()*.74*radius;
        const r=j===0?radius:radius*(.11+.45*rng());
        const at=track.project(X,Z);
        if(at && Math.abs(at.d)<track.barrierOffset(at.a)+3*r+4)continue;
        const y=ground(X,Z);
        if(y+r<-.4 || y>5)continue;
        pose.position.set(X,y-.22*r,Z);
        pose.rotation.set(.33*rng(),.72+.54*valueNoise(X/18,Z/21,713)+rng(),rng()-.5);
        pose.scale.set(r*1.54,r*(.49+.62*rng()),r*.86);
        pose.updateMatrix();
        const mesh=j===0?shore:reef;
        mesh.setMatrixAt(mesh.count++,pose.matrix);
        if(!j && garden && y>.46){
          const h=.39+.85*rng(), d=Z+r*1.35;
          garden.add(X,ground(X,d)-.14,d,h*1.92,h,2,rng());
        }
      }
    }
    for(const mesh of [shore,reef]) {
      if(!mesh.count)continue;
      mesh.name=mesh===shore?'coastal-breakers':'tidal-pools';
      mesh.castShadow=mesh===shore;
      mesh.receiveShadow=true;
      mesh.computeBoundingSphere();
      base.add(mesh);
    }
  }
  return base;
}
