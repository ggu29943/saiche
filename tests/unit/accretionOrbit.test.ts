import { expect, test } from 'vitest';
import { ACCRETION_ORBIT_RADIUS, ACCRETION_METRES_PER_RADIUS, ACCRETION_ORBIT_PERIOD,
  ACCRETION_INNER_RADIUS, ACCRETION_INNER_RIM, accretionOrbitFrame, localAccretionPosition } from '@/render/accretionOrbit';

test('the black hole is exactly to the left and straight travel is strictly tangent',()=>{
  for(const x of [-10,0,10]) for(const z of [0,31,-85,10000,ACCRETION_ORBIT_PERIOD]){
    const f=accretionOrbitFrame(x,z);
    const radius=ACCRETION_ORBIT_RADIUS-x/ACCRETION_METRES_PER_RADIUS;
    expect(Math.hypot(...f.position)).toBeCloseTo(radius,10);
    expect(f.position[0]*f.forward[0]+f.position[1]*f.forward[1]).toBeCloseTo(0,10);
    expect(f.inward[0]*f.forward[0]+f.inward[1]*f.forward[1]).toBeCloseTo(0,10);
    expect(f.forward[1]*f.inward[0]-f.forward[0]*f.inward[1]).toBeCloseTo(1,10);
    expect(radius).toBeGreaterThan(ACCRETION_INNER_RADIUS+ACCRETION_INNER_RIM);
    const next=accretionOrbitFrame(x,z+.001);
    const dx=next.position[0]-f.position[0], dz=next.position[1]-f.position[1];
    const length=Math.hypot(dx,dz);
    expect(dx/length*f.forward[0]+dz/length*f.forward[1]).toBeCloseTo(1,8);
    expect(Math.hypot(...next.position)).toBeCloseTo(radius,10);
  }
  expect(localAccretionPosition(0,0,0)).toEqual([-ACCRETION_ORBIT_RADIUS,0,0]);
});

test('orbital frame is periodic across forward and reverse wraps',()=>{
  for(const z of [0,219,-112,1e7]){
    const f=accretionOrbitFrame(3,z);
    for(const wrap of [-2,-1,1,5]){
      const g=accretionOrbitFrame(3,z+wrap*ACCRETION_ORBIT_PERIOD);
      for(const key of ['position','inward','forward'] as const){
        expect(g[key][0]).toBeCloseTo(f[key][0],8);
        expect(g[key][1]).toBeCloseTo(f[key][1],8);
      }
    }
  }
});
