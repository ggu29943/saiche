import { Group, InstancedMesh, Mesh, Object3D, type MeshStandardMaterial } from 'three';
import { boulder, rockCut, RockSurface, type HeightAt } from '@/render/geology';
import { hash2, valueNoise } from '@/math/noise';
import type { Track } from './track';
import { nearestSample } from './terrain';

// Intermittent outcrops, not a wall around the course. Leave a view down
// each valley on the falling side. The faces are behind the runoff and
// the guard, with the major folds continuing across adjacent cuts.
// Start / end station, bank, peak above the toe, setback from the barrier.
type Cut = [number,number,number,number,number];
const valley: Cut[] = [
  [255,390,-1,11,18], [354,492,1,22,13], [463,597,1,19,26],
  [616,719,-1,8,12], [753,845,1,16,20], [813,903,1,24,28], [941,1054,1,13,12],
  [1112,1252,-1,16,11], [1398,1568,1,11,27], [1591,1714,-1,12,12],
  [1780,1950,1,28,17], [1995,2105,-1,10,24], [2230,2369,1,23,15],
  [2387,2502,1,9,25],
];
const coast: Cut[] = [
  [257,387,1,16,12], [426,554,-1,30,12], [596,780,1,15,17],
  [879,986,1,8,13], [1010,1159,1,12,11], [1242,1405,1,16,15],
  [1445,1530,-1,11,14], [1745,1829,1,18,15], [1942,2095,1,25,13],
  [2160,2275,-1,14,15], [2381,2548,-1,14,23], [2578,2734,1,9,15],
];

export function cuttings(track:Track, heightAt:HeightAt, material:MeshStandardMaterial) {
  const surface = new RockSurface();
  const seaside=track.data.id==='coast';
  const group = new Group();
  group.name = 'road-cuts';
  const pose = new Object3D();
  const loose=boulder(531,true);
  for (const [start,end,side,peak,depth] of seaside?coast:valley) {
    const seed=start*11;
    const at=(s:number)=>{
      const sample=(s+start)/track.step;
      const i=Math.floor(sample), j=(i+1)%track.count, f=sample-i;
      const a=track.pos[i], b=track.pos[j];
      const L=track.leftAt({a:i,f});
      const nx=L[0]*side, nz=L[2]*side;
      const d=track.barrierOffset(i)+depth+4.2*valueNoise(s*.043,1,seed);
      const x=a[0]+(b[0]-a[0])*f+d*nx;
      const z=a[2]+(b[2]-a[2])*f+d*nz;
      const behind=nearestSample(track,x+nx*peak,z+nz*peak);
      // Turn the outcrop down into the hillside near an adjacent hairpin.
      const scale=Math.max(0,Math.min(1,(behind.distance-track.barrierOffset(behind.index)-7)/peak));
      return {x,z,nx,nz,scale};
    };
    const wall = new Mesh(rockCut(end-start,peak,seed,at,heightAt,seaside),material);
    wall.name = 'strata-'+start;
    wall.castShadow=wall.receiveShadow=true;
    group.add(wall);
    surface.include(wall.geometry);
    const count=Math.floor((end-start)*.39);
    const scree=new InstancedMesh(loose,material,count);
    scree.name = 'talus-'+start;
    scree.receiveShadow=true;
    for (let i=0;i<count;i++) {
      const s=(end-start)*(.11+.78*hash2(i,2,seed));
      const {x,z,nx,nz}=at(s);
      const setback=hash2(i,3,seed)*Math.min(4,depth*.32);
      const X=x-nx*setback, Z=z-nz*setback;
      const r=.45+3.1*hash2(i,5,seed)**2;
      pose.position.set(X,heightAt(X,Z)-.16*r,Z);
      pose.rotation.set(hash2(i,6,seed)*.47,hash2(i,7,seed)*6,.29);
      pose.scale.set(r,r*(.46+hash2(i,8,seed)),1.6*r);
      pose.updateMatrix();
      scree.setMatrixAt(i,pose.matrix);
    }
    group.add(scree);
  }
  return {group, height:surface.height};
}
