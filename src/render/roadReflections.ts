import { RepeatWrapping, Vector2, Vector3, Vector4, type Texture } from 'three';
import { smoothstep, pmod } from '@/math/scalar';
import type { Track } from '@/track/track';
import type { CarView } from './carView';
import stations from './roadProbes.json';

// A parallax-corrected local reflection on top of the distant (PMREM) sky.
// Both the camera and paint normals are in world space. Bending only near
// the horizon keeps the clouds fixed as the trees and barriers pass the car.
const sampling = `
  uniform sampler2D roadStrip;
  uniform vec3 roadBasis;
  uniform vec2 probeOffset;
  uniform float motionBlend, panelSky;
  uniform vec4 probePair;
  uniform vec3 bodyOrigin;
  varying vec3 panelPoint;
  vec3 roadside(vec3 normal, vec3 viewDir, float roughness) {
    vec3 R = inverseTransformDirection(reflect(-viewDir,normal), viewMatrix);
    vec3 delta = panelPoint - bodyOrigin;
    vec2 F = normalize(roadBasis.xy);
    float nearby = 1.-smoothstep(.02,.58,abs(R.y));
    vec3 at = R + delta * (.015+.052*nearby);
    vec2 left = vec2(F.y,-F.x);
    at.xz += left * (.046 * roadBasis.z * nearby);
    vec3 local = vec3(dot(at.xz,left), at.y, dot(at.xz,F));
    float mip = clamp(log2(1.+roughness*roughness*118.), .0, 4.);
    vec2 shift = probeOffset * nearby;
    vec2 front = local.z+shift;
    vec2 u = atan(vec2(local.x),front) * RECIPROCAL_PI2 + .5;
    vec2 v = atan(vec2(local.y),sqrt(local.x*local.x+front*front)) * RECIPROCAL_PI + .5;
    // Clamp within each equirectangular strip, including its mip footprint.
    float border = exp2(ceil(mip)) * (1./256.);
    v = clamp(v,border,1.-border);
    #ifdef MOVING_ROAD
      // Along the straight, probes index time instead of distance. Move
      // two near-field projections backwards with the passing scenery,
      // retiring the earlier projection before wrapping to the next.
      vec2 first = (probePair.x + v) * probePair.w;
      vec3 a = textureLod(roadStrip,vec2(u.x,first.x),mip).rgb;
      vec3 b = textureLod(roadStrip,vec2(u.y,first.y),mip).rgb;
      vec3 light = mix(a*a,b*b,motionBlend);
      if (probePair.z > 0.) {
        vec2 second = (probePair.y + v) * probePair.w;
        a = textureLod(roadStrip,vec2(u.x,second.x),mip).rgb;
        b = textureLod(roadStrip,vec2(u.y,second.y),mip).rgb;
        light = mix(light,mix(a*a,b*b,motionBlend),probePair.z);
      }
      return 6.*light;
    #else
      v = (probePair.xy + v) * probePair.w;
      vec3 a = textureLod(roadStrip,vec2(u.x,v.x),mip).rgb;
      vec3 b = textureLod(roadStrip,vec2(u.y,v.y),mip).rgb;
      return mix(a*a, b*b, probePair.z) * 6.;
    #endif
  }
`;

// Patched per car, just like the accretion-disc override. The shader's
// standard GGX lobe still handles view angle, roughness and direct sun.
export function roadReflections(track: Track, car: CarView, atlas: Texture) {
  const stops = stations[track.data.endless ? 'endless' : track.data.id];
  const motionBlend = { value:0 };
  const offset = new Vector2(), basis = new Vector3(0,1,0), pair = new Vector4(0,1,0,1/stops.length);
  atlas.wrapS = RepeatWrapping;
  atlas.needsUpdate = true;
  for (const material of [car.paint,car.glass]) {
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, {
        roadBasis:{ value:basis }, probePair:{ value:pair }, probeOffset:{ value:offset }, roadStrip:{ value:atlas }, motionBlend,
        bodyOrigin:{ value:car.carRoot.position },
        panelSky:{ value:track.data.id==='coast' ? 2.38 : 1.65 },
      });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 panelPoint;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          panelPoint=(modelMatrix*vec4(transformed,1.)).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n'+(track.data.endless?'#define MOVING_ROAD\n':'')+sampling)
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          #ifdef USE_CLEARCOAT
            vec3 scenery=roadside(geometryClearcoatNormal, geometryViewDir, material.clearcoatRoughness);
            vec3 reflection=inverseTransformDirection(reflect(-geometryViewDir,geometryClearcoatNormal),viewMatrix);
            float belt=1.-smoothstep(.06,.49,abs(reflection.y));
            // Separate diffuse skylight from the much narrower clearcoat.
            // A little more diffuse sky keeps the base pigment legible in
            // shade. Only grazing roadside rays carry the bright streaks.
            iblIrradiance *= panelSky;
            clearcoatRadiance=mix(clearcoatRadiance,scenery*(.93+2.39*belt),.97);
            radiance=mix(radiance,scenery*.49,.41);
          #else
            // The laminated glass has partial coverage. Account for this on
            // its reflection only, leaving the cabin visible in transmission.
            vec3 scenery=roadside(geometryNormal,geometryViewDir,material.roughness);
            radiance=mix(radiance,scenery*vec3(3.19,3.13,2.96),.98);
          #endif`);
    };
    const road = material.onBeforeCompile;
    material.customProgramCacheKey = () => material.onBeforeCompile === road
      ? (track.data.endless ? 'rolling-reflection' : 'circuit-reflection')
      : material.onBeforeCompile.toString();
    material.needsUpdate = true;
  }
  return () => {
    const {x,z}=car.carRoot.position;
    const segment=track.project(x,z);
    if (!segment) return;
    const {a,f,s,d}=segment;
    if (track.data.endless) basis.set(0,1,d);
    else {
      const A=track.tan[a], B=track.tan[(a+1)%track.count];
      basis.set(A[0]+(B[0]-A[0])*f,A[2]+(B[2]-A[2])*f,d);
    }
    const key=track.data.endless ? pmod(track.timeOfDay,24) : s;
    let idx=0;
    while(idx+1<stops.length && key>=stops[idx+1]) idx++;
    const end=stops[idx+1] ?? (track.data.endless ? 24 : track.length);
    const t=(key-stops[idx])/(end-stops[idx]);
    pair.set(idx,(idx+1)%stops.length,smoothstep(0,1,t),1/stops.length);
    if (track.data.endless) {
      const phase = pmod(z/19,1);
      motionBlend.value = smoothstep(0,1,phase);
      offset.set(.94*phase,.94*(phase-1));
    } else {
      // Limit the projection to a few metres near each stop. A smooth
      // cross-fade retires the previous stop before its origin wraps.
      offset.set(.66*Math.tanh((key-stops[idx])*.068),.66*Math.tanh((key-end)*.068));
    }
  };
}
