import * as THREE from 'three';
import type { CanopyLight } from './foliage';

// Maximum displacement in screen UVs, shared with the reflection pass.
export const RIVER_WARP = .16;

// The Lambert pass supplies visibility from the same shadow map as the banks.
// Reflection, transmission through the shallows and glints are combined in linear light.
export function endlessRiverMaterial(normals: THREE.Texture | null, time: {value:number},
  reflection: THREE.Texture, light: CanopyLight, stone: THREE.Texture | null) {
  if (normals) {
    normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
    normals.anisotropy = 2;
    normals.needsUpdate = true;
  }
  const water = new THREE.MeshLambertMaterial({map:normals});
  if (stone) water.defines = {BED_ROCK:1};
  water.customProgramCacheKey = () => 'endless-current';
  water.onBeforeCompile = shader => {
    shader.uniforms.riverTime = time;
    shader.uniforms.bedRock = {value:stone};
    shader.uniforms.riverMirror = {value:reflection};
    shader.uniforms.riverSky = {value:light.sky};
    shader.uniforms.riverSun = {value:light.sun};
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float bedDepth;
        varying vec3 vRiver, vScreen;
        varying vec2 bedUV;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vRiver = vec3(position.xz, bedDepth);
        bedUV = (modelMatrix * vec4(position,1.)).xz / 9.;
        vScreen = gl_Position.xyw;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>
        uniform float riverTime;
        uniform vec3 riverSky, riverSun;
        uniform sampler2D riverMirror, bedRock;
        varying vec3 vRiver, vScreen;
        varying vec2 bedUV;
        vec2 wave(vec2 p) {
          #ifdef USE_MAP
            return texture2D(map,p).rg * 2. - vec2(.986,1.05);
          #else
            return .15 * sin(p * 6.2831853);
          #endif
        }`)
      .replace('#include <map_fragment>', '')
      .replace('#include <opaque_fragment>', `
        // Integer repeats along 400 m tiles and across the 2000 s clock wrap.
        // A slow current bends the two faster, oblique capillary layers.
        vec2 p = vRiver.xy;
        vec2 current = wave(vec2(.009*p.x+.0025*p.y, .010*p.y-.005*p.x) - riverTime*vec2(.001,.004));
        vec2 swell = wave(vec2(.033*p.x-.0075*p.y, .035*p.y+.009*p.x)
                         - riverTime*vec2(-.003,.014) + current*.073);
        vec2 ripple = wave(vec2(.068*p.x+.015*p.y, .0875*p.y-.023*p.x)
                          - riverTime*vec2(.006,.036) + current*.13);
        float depth = max(0.,vRiver.z);
        float wind = clamp(.78 + current.x + swell.y*.33,.28,1.3);
        vec2 tilt = (current*.052 + swell*.142 + ripple*.118) * wind;
        vec3 n = normalize(vec3(tilt.x,1.,tilt.y));
        vec3 eye = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
        float facing = clamp(dot(eye,n),0.,1.);
        vec2 screen = .5 + vec2(.5,-.5)*vScreen.xy/vScreen.z;
        vec2 bend = (viewMatrix * vec4(n.x,0.,n.z,0.)).xy;
        // Constrain the refracted lookup to the wet side of the projected
        // shoreline, including the half texel used by bilinear filtering.
        vec2 offsetUV = vec2(.16*bend.x,.48*dot(tilt,eye.xz) - .12*bend.y) * smoothstep(.0,.4,depth);
        vec2 gradient = vec2(dFdx(vRiver.z), dFdy(vRiver.z)) / vec2(dFdx(screen.x), dFdy(screen.y));
        vec2 texel = 1. / vec2(textureSize(riverMirror,0));
        float margin = .83 * length(gradient*texel);
        float spill = max(0.,margin - depth - dot(gradient,offsetUV));
        vec2 displaced = offsetUV + gradient * (spill / max(1.,dot(gradient,gradient)));
        screen += clamp(displaced, -${RIVER_WARP}, ${RIVER_WARP});
        vec3 reflection = texture2D(riverMirror,clamp(screen,.002,.998)).rgb;
        float fresnel = (.045 + .86 * pow(1.-facing,3.7)) * smoothstep(0.,.46,depth);
        // The visible bottom follows the actual land triangles. Sand gives way
        // to suspended green-blue light as the optical path becomes longer.
        float path = depth / max(.62,facing);
        vec3 floorColor = vec3(.117,.127,.081) * (1. + .63*current.y + .38*swell.x);
        #ifdef BED_ROCK
          // The riverbed continues the wet bank's texture at the very same
          // world coordinates. Refraction and attenuation grow with depth.
          vec3 gravel = texture2D(bedRock, bedUV + tilt * min(.26, .6*depth)).rgb;
          floorColor = mix(gravel*vec3(.35,.32,.26),floorColor,smoothstep(.0,1.45,path));
        #endif
        vec3 water = mix(vec3(.024,.084,.090), floorColor, exp(-1.38*path));
        vec3 sun = reflectedLight.directDiffuse;
        vec3 scatter = water * (riverSky*.92 + sun) * (1. + .37*current.y + .20*swell.y);
        float glint = max(dot(reflect(-eye,n),riverSun),0.);
        vec3 shine = sun * (5. * pow(glint,380.) + .19 * pow(glint,24.));
        outgoingLight = mix(scatter,reflection,fresnel) + shine;
        #include <opaque_fragment>`);
  };
  return water;
}

/** Vertices coincide with the land mesh grid and share its triangle diagonal.
 * Interpolated signed bed depth is therefore the real visible shoreline. */
export function endlessRiverGeometry(index:number, chunk:number, waterY:number,
  left:number,right:number,cols:number,rows:number, terrain:(x:number,z:number)=>number) {
  const dx=(right-left)/cols;
  const start=Math.floor((18-left)/dx),end=Math.ceil((240-left)/dx);
  const x0=left+start*dx,x1=left+end*dx;
  const geometry=new THREE.PlaneGeometry(x1-x0,chunk,end-start,rows);
  geometry.rotateX(-Math.PI/2);geometry.translate((x0+x1)/2,waterY,chunk/2);
  const p=geometry.getAttribute('position'),depth=new Float32Array(p.count);
  for(let i=0;i<p.count;i++)depth[i]=waterY-(terrain(p.getX(i),index*chunk+p.getZ(i))-.07);
  geometry.setAttribute('bedDepth',new THREE.BufferAttribute(depth,1));
  return geometry;
}
