import { valueNoise } from '@/math/noise';
import { smoothstep } from '@/math/scalar';
import type { Track } from './track';
import type { buildTerrain } from './terrain';

// Shape the visual terrain only. Keep the complete road, the two 12 m
// aprons and their worst-case low-quality interpolation footprint untouched.
export function liftFoothills(track: Track, { mesh }: ReturnType<typeof buildTerrain>) {
  const coast = track.data.id === 'coast';
  const { geometry } = mesh;
  const pos = geometry.getAttribute('position');
  const n = geometry.parameters.widthSegments;
  const spacing = track.data.terrain.size / n;
  const x0 = pos.getX(0), z0 = pos.getZ(0);
  const clearance = new Float32Array(pos.count).fill(200*200);
  const reach = Math.ceil(201 / spacing);
  // Rasterise distance only along the ribbon; no centreline scan per terrain vertex.
  for (let i = 0; i < track.count; i += 4) {
    const [x,,z] = track.pos[i];
    const u = Math.round((x-x0)/spacing), v = Math.round((z-z0)/spacing);
    for (let j = Math.max(0,v-reach); j <= Math.min(n,v+reach); j++) {
      const dz = z0+j*spacing-z;
      for (let k = Math.max(0,u-reach); k <= Math.min(n,u+reach); k++) {
        const dx = x0+k*spacing-x;
        const id = j*(n+1)+k;
        clearance[id] = Math.min(clearance[id], dx*dx+dz*dz);
      }
    }
  }
  for (let i=0; i<pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const d = Math.sqrt(clearance[i]);
    if (d <= 66) continue;
    const r = coast ? Math.hypot(x+20,z+214) : Math.hypot(x-68,z-231);
    const uplift = smoothstep(66,198,d) * (1 - smoothstep(690,932,r));
    // The marine terrace rises only inland. Leave both the underwater
    // triangles and the low promontory around the beacon in place.
    if(coast && z<=-385)continue;
    const broad = valueNoise(x/185,z/160,71);
    const folded = 1-Math.abs(valueNoise(x/123+z*.005,z/85,286));
    const slope = 21 + 19*broad + 22*folded*folded + 8*valueNoise(x/42,z/46,37);
    const exposure=coast ? smoothstep(-385,-82,z)*(.57+.34*folded) : 1;
    pos.setY(i,pos.getY(i)+uplift*slope*exposure);
  }
  geometry.computeVertexNormals();
}

// Place the stand on the same triangle the GPU will draw. A bilinear height
// through a saddle can otherwise put the trunks above a steep bank.
export function surfaceHeight({geometry}: ReturnType<typeof buildTerrain>['mesh']) {
  const a = geometry.getAttribute('position');
  const n = geometry.parameters.widthSegments, stride = n+1;
  const x0 = a.getX(0), z0 = a.getZ(0), k = n/geometry.parameters.width;
  return (x: number, z: number) => {
    const u = Math.max(0,Math.min(n,(x-x0)*k)), v = Math.max(0,Math.min(n,(z-z0)*k));
    const i = Math.min(n-1, Math.floor(u)), j = Math.min(n-1, Math.floor(v));
    const start = j*stride+i, f = u-i, g = v-j;
    const p = a.getY(start+1), q = a.getY(start+stride);
    return f+g < 1 ? (1-f-g)*a.getY(start)+p*f+q*g :
      (f+g-1)*a.getY(start+stride+1)+p*(1-g)+q*(1-f);
  };
}
