import { mulberry32 } from '@/math/rng';
import { valueNoise } from '@/math/noise';
import type { HeightAt } from '@/render/geology';
import type { Quality } from '@/render/quality';
import { Understory } from '@/render/understory';
import { insideFootprints, propFootprints } from './propPlacement';
import type { Track } from './track';

export function occupied(track:Track,x:number,z:number) {
  return track.data.id==='valley'
    ? x>65 && x<212 && z>13 && z<44
    : x>30 && x<92 && z> -507 && z< -477;
}

export function circuitMeadow(track:Track, ground:HeightAt, stone:HeightAt, quality:Quality) {
  const garden=new Understory();
  const boxes=propFootprints(track);
  const rng=mulberry32(track.data.scenery.seed+981);
  const seaside=track.data.id==='coast';
  const density={low:3,medium:6,high:9}[quality];
  for(let i=0;i<track.count;i+=2) {
    const [x,,z]=track.pos[i];
    const [nx,,nz]=track.left[i];
    const [tx,,tz]=track.tan[i];
    const wall=track.barrierOffset(i);
    for(const side of [-1,1]){
      const line=track.heightOrEdge(x+side*wall*nx,z+side*wall*nz);
      const thicket=.51+.48*valueNoise(x/27+side,z/39,674);
      const coastEdge=seaside && z < -300 && (side*nz < -.12 || side*nx < -.38);
      for(let j=0;j<density;j++){
        const d=1.1+36*rng()**2.2;
        const t=(rng()-.5)*5.7;
        const X=x+(wall+d)*nx*side+t*tx, Z=z+(wall+d)*nz*side+t*tz;
        if (occupied(track,X,Z) || insideFootprints(boxes,X,Z,1.2)) continue;
        const fringe=d<4 || rng()>.24+thicket;
        const kind=fringe ? (rng()<.28 ? 2 : rng()<.46 ? 1 : 0) :
          (rng()<.2 && !coastEdge ? 3 : 2);
        if (kind===3 && d<7) continue;
        const y=Math.max(ground(X,Z),line-track.data.terrain.vergeDrop*d/track.data.terrain.vergeWidth);
        if(y<.21 && seaside) continue;
        const ledge=stone(X,Z);
        if (ledge>y+1.1) {
          // Roots run into horizontal fissures. Reject a vertical drop on
          // either side so scrub cannot float off the face of a cliff.
          if (d<6 || Math.abs(ledge-stone(X+1.7,Z))>2.4 || Math.abs(ledge-stone(X,Z+1.7))>2.4) continue;
          const size=.57+2.8*rng();
          garden.add(X,ledge-.32*size,Z,1.56*size,size,2,rng());
          continue;
        }
        const h=(kind===3?4.7:kind===2?1.98:.66) * (.52+.93*rng()) * (.83+.67*thicket);
        const w=h*(kind===3?1.08:kind===2?1.44:1.84);
        if (d<.72*w+.75) continue;
        garden.add(X,y-.04,Z,w,h,kind,rng());
      }
      if(seaside || thicket<.62) continue;
      // Mown runoff is clear. Only a narrow, broken strip of uncut grass
      // remains in the expansion joint at the toe of the pit wall.
      for(let k=0;k<density;k++){
        const d=wall-.13-.07*rng(), t=(rng()-.5)*3.8;
        garden.add(x+side*d*nx+t*tx,line-.019,z+side*d*nz+t*tz,.48+rng()*.7,
          .11+.18*rng(),rng()<.94?1:0,rng());
      }
    }
  }
  return garden;
}
