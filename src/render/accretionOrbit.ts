// Rendering-only circular chart. Physics still uses the original straight
// world; forward travel advances only the angle, never the orbit radius.
export const ACCRETION_ORBIT_RADIUS=10.4;
export const ACCRETION_METRES_PER_RADIUS=12;
export const ACCRETION_ORBIT_PERIOD=2*Math.PI*ACCRETION_ORBIT_RADIUS*ACCRETION_METRES_PER_RADIUS;
export const ACCRETION_MASS_SCALE=2.20;
export const ACCRETION_INNER_RADIUS=3.02*ACCRETION_MASS_SCALE;
export const ACCRETION_INNER_RIM=.22*ACCRETION_MASS_SCALE;

export function accretionOrbitAngle(z:number) {
  // Reduce travelled distance before dividing, so very long drives and
  // reverse travel retain a continuous periodic chart.
  return -(z%ACCRETION_ORBIT_PERIOD)/(ACCRETION_ORBIT_RADIUS*ACCRETION_METRES_PER_RADIUS);
}

/** Local chart center is at +X: exactly left of the +Z forward direction. */
export function localAccretionPosition(x:number,y:number,relativeZ:number):[number,number,number] {
  return [-ACCRETION_ORBIT_RADIUS+x/ACCRETION_METRES_PER_RADIUS,
    y/ACCRETION_METRES_PER_RADIUS,relativeZ/ACCRETION_METRES_PER_RADIUS];
}

/** Orbital position and orthonormal local axes, in disk XZ coordinates. */
export function accretionOrbitFrame(x:number,z:number) {
  const angle=accretionOrbitAngle(z),c=Math.cos(angle),s=Math.sin(angle);
  const radial=localAccretionPosition(x,0,0)[0];
  return {
    angle,
    position:[radial*c,radial*s] as const,
    inward:[c,s] as const,
    forward:[-s,c] as const,
  };
}
