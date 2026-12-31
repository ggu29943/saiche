import { hash2, valueNoise } from '@/math/noise';
import { smoothstep } from '@/math/scalar';
import type { Quality } from '@/render/quality';
import { treeSize } from './trees';
import { occupied } from './meadow';
import type { Track } from './track';
import type { planScenery } from './sceneryPlan';

// Break up the continuous conifer hedge. Near the course, individual trees
// keep their original anchors and real branches. The distant slopes take
// tightly spaced stands of saplings using the existing mixed-species atlas.
export function dressGroves(track: Track, heightAt: (x:number,z:number)=>number, quality: Quality,
  plan: ReturnType<typeof planScenery>, stone: (x:number,z:number)=>number) {
  const seed = track.data.scenery.seed;
  const coast = track.data.id === 'coast';
  const forest = plan.forest.slice();
  const trees = plan.trees.filter(p => {
    if (occupied(track,p.x,p.z)) return false;
    // Salt spray keeps the open, seaward side of the point windswept. It
    // also leaves a clear line of sight to the tower from the hairpin.
    if (coast && p.z < -443 && (p.y<6.4 || p.z< -548 || Math.abs(p.x-60)<41)) return false;
    const top=stone(p.x,p.z);
    if(top > p.y + .7){
      const size=treeSize(p.model).height*p.scale;
      // Keep some wind-trimmed saplings on broad shelves, never perched
      // on a vertical facet or half buried in a freshly cut wall.
      if(size>10 || top-stone(p.x-1.6,p.z)>1 || top-stone(p.x+1.6,p.z)>1 ||
          top-stone(p.x,p.z-1.6)>1 || top-stone(p.x,p.z+1.6)>1) return false;
      forest.push({...p,y:top-.66,scale:p.scale*.72});
      return false;
    }
    if (p.fromBarrier > 168) {
      forest.push(p);
      return false;
    }
    return true;
  });
  // Windward folds take short, isolated crowns; pockets in their lee grow
  // in families. Keep the feature in the inland belt, well away from both
  // the playable corridor and the lighthouse's open line of sight.
  if (coast) {
    const conifers=track.data.scenery.trees.models;
    for(const p of plan.trees) {
      if(p.fromBarrier<58 || p.z< -407 || p.y<12)continue;
      const patch=valueNoise(p.x/71,p.z/59,seed+52);
      if(patch<-.1)continue;
      const count=Math.floor((quality==='low'?2:4)*(patch+.48));
      for(let k=0;k<count;k++) {
        const hash=(slot:number)=>hash2(Math.floor(p.x)+k*73,Math.floor(p.z),seed+slot);
        const bearing=hash(54)*Math.PI*2, radius=4+hash(55)*13;
        const x=p.x+Math.sin(bearing)*radius,z=p.z+Math.cos(bearing)*radius;
        const y=heightAt(x,z);
        if(y<9 || stone(x,z)>y+.2 || Math.abs(y-p.y)>radius*.78)continue;
        const model=conifers[Math.floor(hash(56)*conifers.length)];
        forest.push({x,y:y-.39,z,model,scale:.43+hash(57)*.68,sunFloor:p.sunFloor});
      }
    }
  }
  {
    // A warped treeline follows the incised slopes. The grid is jittered
    // rather than rotated with the road, so gaps open up at different bends.
    const spacing = (quality === 'low' ? 12 : quality === 'medium' ? 9.2 : 7.6) * (coast?1.12:1);
    const n = Math.ceil(815/spacing);
    const models = track.data.scenery.trees.models;
    for (let i=-n; i<=n; i++) for (let j=-n; j<=n; j++) {
      const x = (coast?-20:68)+(i+hash2(i,j,seed+71))*spacing;
      const z = (coast?-214:231)+(j+hash2(i,j,seed+72))*spacing;
      const y = heightAt(x,z);
      if (y<29) continue;
      const radius = Math.hypot(x-(coast?-20:68),z-(coast?-214:231));
      const grove = .74*valueNoise(x/128,z/94,201)+.26*valueNoise(x/36,z/49,220);
      const chance = smoothstep(29,60,y)*smoothstep(-.64,.18,grove)*(1-smoothstep(654,835,radius));
      if (hash2(i,j,seed+73)>chance) continue;
      // Only the outer mountain belt. Never enter the road corridor or facilities.
      if (track.nearestIndex(x,z) !== -1) continue;
      const slope = Math.hypot(heightAt(x+3,z)-heightAt(x-3,z),heightAt(x,z+3)-heightAt(x,z-3))/6;
      if (slope>.89) continue;
      const model = models[Math.floor(hash2(i,j,seed+74)*models.length)];
      const scale = (.78+.82*hash2(i,j,seed+75))*(1.-.32*slope);
      const cover = Math.min(.82, .07+.36*slope+.28*grove);
      forest.push({x,y:y-.45,z,model,scale,sunFloor:[cover,cover,cover]});
    }
  }
  // Exposed broad shelves take smaller wind-pruned trees. Thin crests
  // have nowhere for roots, however high the lookup returned.
  const models=track.data.scenery.trees.models;
  const step=quality==='low'?6.5:4.2;
  const count=Math.ceil(628/step);
  for(let i=-count;i<=count;i++) for(let j=-count;j<=count;j++){
    const x=step*(i+hash2(i,j,181)), z=step*(j+hash2(i,j,182));
    const y=stone(x,z);
    if(!Number.isFinite(y) || y<heightAt(x,z)+1.5 || hash2(i,j,183)<.24+.35*valueNoise(x/23,z/29,150)) continue;
    if(y-stone(x-1.65,z)>1.72 || y-stone(x+1.65,z)>1.72 ||
       y-stone(x,z-1.65)>1.72 || y-stone(x,z+1.65)>1.72) continue;
    const model=models[Math.floor(hash2(i,j,184)*models.length)];
    forest.push({x,y:y-.67,z,model,scale:.34+.76*hash2(i,j,185),sunFloor:[.01,0,.04]});
  }
  return { trees, forest, rocks:plan.rocks.filter(p=>!occupied(track,p.x,p.z)) };
}
