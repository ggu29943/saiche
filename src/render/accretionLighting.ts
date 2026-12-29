import * as THREE from 'three';
import type { CarView } from './carView';
import { ACCRETION_MASS_SCALE, ACCRETION_METRES_PER_RADIUS, ACCRETION_ORBIT_RADIUS } from './accretionOrbit';

// Critical photon impact parameter for a Schwarzschild radius Rs.
export const PHOTON_IMPACT = 1.5 * Math.sqrt(3) * ACCRETION_MASS_SCALE;
export const TILE_SIZE = 256; // Power of two. All angular frequencies span whole tiles.

// One definition of the lensed sky for the background and the two clear surfaces.
export const starlight = `
  uniform vec2 orbitBasis;
  uniform float carX;
  uniform sampler2D noiseMap;
  const float TILE=${TILE_SIZE.toFixed(1)};
  const float RS=${ACCRETION_MASS_SCALE};
  const float CRITICAL=${PHOTON_IMPACT};
  const float ORBIT=${ACCRETION_ORBIT_RADIUS.toFixed(1)};
  const float METRES=${ACCRETION_METRES_PER_RADIUS.toFixed(1)};
  const float TAU=6.283185307;
  float gauss(float x,float w){float q=x/w;return exp(-q*q);}
  vec2 rotateOrbit(vec2 p,vec2 basis){
    return mat2(basis,vec2(-basis.y,basis.x))*p;
  }

  // Fade subpixel features to their mean using the projected footprint.
  // One bilinear sample per layer also works on the lensed, divergent rays.
  vec4 noiseAt(vec2 p,float footprint){
    float resolved=1.-smoothstep(1.,2.6,footprint);
    return (textureLod(noiseMap,(p+.5)/TILE,0.)-.5)*resolved;
  }
  vec3 stars(vec2 p,float coverage){
    // Cell seeds are never interpolated. Wrap the integer address explicitly.
    vec4 seed=texelFetch(noiseMap,ivec2(floor(p))&ivec2(${TILE_SIZE-1}),0);
    vec2 delta=fract(p)-(.18+.64*seed.xy);
    float lum=seed.z*seed.z;
    lum*=lum;lum*=lum;
    float variance=.00030+.0016*lum+.22*coverage*coverage;
    float d2=dot(delta,delta),invVariance=1./variance;
    float core=exp(-d2*invVariance)*.002*invVariance;
    float glow=.024*exp(-d2*47.)*lum;
    return mix(vec3(.55,.75,1.),vec3(1.,.87,.64),seed.w)*(core+glow)*lum;
  }
  // The narrow axis follows the radial lens gradient. Project the tangent
  // into the stellar atlas so each stretched image turns with the ray plane.
  vec3 arcStars(vec2 uv,vec3 d,vec3 tangent,float magnification,float pixel){
    vec2 p=uv*96.;
    vec4 seed=texelFetch(noiseMap,ivec2(floor(p))&ivec2(${TILE_SIZE-1}),0);
    vec2 delta=fract(p)-(.29+.42*seed.xy);
    float fade=1.-smoothstep(.22,.29,max(abs(delta.x),abs(delta.y)));
    float latitude=max(.01,length(d.xz));
    delta.x*=latitude;
    vec2 along=vec2(dot(vec2(-d.z,d.x),tangent.xz),tangent.y)/latitude;
    float x=dot(delta,along),y=dot(delta,vec2(-along.y,along.x));
    float strength=seed.z*seed.z;
    strength*=strength;
    float lengthScale=.019+(.052+.115*strength)*magnification;
    float width=.012+.009*strength;
    float resolved=sqrt(width*width+.22*pixel*pixel);
    float streak=gauss(x,lengthScale)*gauss(y,resolved)*width/resolved;
    float core=gauss(x,.026)*gauss(y,1.65*resolved);
    fade*=smoothstep(.18,.62,latitude);
    return mix(vec3(.48,.71,1.),vec3(1.,.83,.61),seed.w)*fade*strength*(.8*streak+.18*core);
  }
  vec3 cosmos(vec3 d,float pixel,vec3 tangent,float shear,float sourceSine){
    // An inclined, irregular stellar cloud. The 3D projection stays fixed
    // against the sky when the driver rotates the camera.
    vec2 q=vec2(d.x-.47*d.z,d.y+.56*d.z);
    vec4 a=noiseAt(q*3.7,1.);
    vec4 b=noiseAt(q*13.+a.xy,1.);
    vec4 c=noiseAt(q*44.+b.xy,1.);
    float lat=dot(d,normalize(vec3(.28,1.,-.18)))+.10*a.x+.06*b.y;
    float dust=max(0.,.52+.57*a.z+.51*b.x+.37*c.w);
    vec3 sky=vec3(.0018,.0031,.008);
    sky+=vec3(.022,.040,.089)*gauss(lat,.21)*dust*dust;
    vec4 f=noiseAt(q*158.+1.5*c.xz,1.);
    float band=gauss(lat+.027*b.z+.012*c.x,.048);
    float cluster=max(.01,dust+.20*f.y);
    sky+=vec3(.099,.080,.11)*band*(cluster*cluster*cluster);
    vec2 uv=vec2(atan(d.z,d.x)/TAU,asin(clamp(d.y,-1.,1.))/TAU);
    float size=pixel/TAU;
    sky+=stars(uv*256.,size*256.)*.64;
    sky+=stars(uv*768.+21.3,size*768.)*(.35+band*dust*2.1);
    sky+=stars(uv*1536.+57.8,size*1536.)*(.25+band*dust*2.8);
    // At exact alignment the ray map itself already stretches a point
    // into an arc. Limit the kernel there so nearby stars stay distinct.
    if(shear>0.)sky+=shear*arcStars(uv,d,tangent,shear*min(1.,sourceSine*4.8),size*96.);
    return sky;
  }

  // Finite-eye weak deflection with a logarithmic strong-field limit.
  vec3 deflect(vec3 D,vec3 axis,vec3 across,float u,float ca,float sa,float critical){
    float cotHalf=sa/max(.00001,1.-ca);
    float t=critical/(1.+sqrt(1.-critical*critical));
    float bend=u*cotHalf-log(max(.0001,1.-t*cotHalf))-t*cotHalf;
    return D*cos(bend)-(axis*sa+across*ca)*sin(bend);
  }
  vec3 lensedSky(vec3 bent,vec3 axis,vec3 across,float ca,float b,float pixel){
    float stretch=1.+.11*max(ca,0.)/max(.001,b-1.);
    // The source solid angle collapses tangentially near alignment.
    // Suppress unresolved higher-order images right on the critical curve.
    float sourceSine=abs(dot(bent,across));
    float aligned=1.-smoothstep(.04,.66,sourceSine);
    float shear=smoothstep(.28,.82,ca)*smoothstep(.008,.065,b-1.)*(.56+.44*aligned);
    return cosmos(bent,pixel*stretch,cross(axis,across),shear,sourceSine);
  }
`;

// The rim is fixed in the local chart, the stars are not. Only the two
// glossy layers resolve individual stars. Use the same sky ray as the
// background, without tracing disk crossings or redrawing a cubemap.
const glossySky = `
  vec3 skyReflection(vec3 ray, float rough, vec3 filtered, float intensity, float glossGain){
    float gloss=1.-smoothstep(.09,.24,rough);
    vec3 D=inverseTransformDirection(ray,viewMatrix);
    float pixel=max(.8*length(fwidth(D)),1.6*rough*rough);
    if(gloss<=0.||intensity<=0.)return filtered;

    vec3 light=filtered/intensity;
    float ca=D.x,sa=length(D.yz);
    float eye=ORBIT-carX/METRES,u=RS/eye;
    float critical=CRITICAL*sqrt(1.-u)/eye;
    float b=sa/critical;
    // Keep the PMREM across the horizon and the lensed ring, including
    // its dark centre. Only clear lines of sight receive moving stars.
    float sky=smoothstep(.015,.10,D.y);
    if(ca>0.)sky*=smoothstep(1.13,1.34,b);
    if(sky>0.){
      vec3 axis=vec3(-1.,0.,0.),across=vec3(0.,D.yz/sa);
      vec3 bent=deflect(D,axis,across,u,ca,sa,critical);
      bent.xz=rotateOrbit(bent.xz,orbitBasis);
      axis.xz=rotateOrbit(axis.xz,orbitBasis);
      across.xz=rotateOrbit(across.xz,orbitBasis);
      light=mix(light,lensedSky(bent,axis,across,ca,b,pixel),sky);
    }
    // The thin scattering layer above the disk only lights low panels
    // facing down towards it. Feed linear radiance into Three's BRDF.
    float height=cameraPosition.y-(vec4(vViewPosition,0.)*viewMatrix).y;
    float bounce=(1.-smoothstep(.05,.74,height))*smoothstep(0.,.22,-D.y);
    light+=vec3(.078,.064,.054)*bounce;
    // Lift faint sky reflections without multiplying the white-hot rim
    // by the same amount. ACES still runs just once, with the whole scene.
    float gain=mix(intensity,glossGain,1./(1.+.5*max3(light)));
    return mix(filtered,light*gain,gloss);
  }
`;

interface ReflectionUniforms {
  noiseMap: { value: THREE.Texture };
  orbitBasis: { value: THREE.Vector2 };
  carX: { value: number };
}

/** Only the player's own paint and glass are patched. Leave shared GLB materials alone. */
export function lightClearSurfaces(car: CarView, uniforms: ReflectionUniforms) {
  const materials = [car.paint, car.glass];
  const previous = materials.map(m => m.onBeforeCompile);
  for (const material of materials) {
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${starlight}\n${glossySky}`)
        .replace('#include <lights_fragment_maps>', `
          #include <lights_fragment_maps>
          #ifdef USE_CLEARCOAT
            vec3 ray=reflect(-geometryViewDir,geometryClearcoatNormal);
            clearcoatRadiance=skyReflection(ray,material.clearcoatRoughness,clearcoatRadiance,envMapIntensity,3.1);
          #else
            // The glass layer has 45% coverage and no second specular lobe.
            vec3 ray=reflect(-geometryViewDir,geometryNormal);
            radiance=skyReflection(ray,material.roughness,radiance,envMapIntensity,9.);
          #endif
        `);
    };
    material.needsUpdate = true;
  }
  return () => materials.forEach((material, i) => {
    material.onBeforeCompile = previous[i];
    material.needsUpdate = true;
  });
}

// Capture just the HDR sky and disk before adding the vehicle or its contact patches.
// The local chart keeps the inner rim fixed at +X. A single filtered probe serves all
// camera angles; the PBR shader selects its blur level from each surface's roughness.
export function captureDisk(renderer: THREE.WebGLRenderer, sky: THREE.Mesh) {
  const probeScene = new THREE.Scene();
  probeScene.add(sky);
  // 规格未指定：每面 128 px，预过滤后的 384 × 512 半浮点图集占用 1.5 MiB。
  const cube = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, depthBuffer: false });
  const pmrem = new THREE.PMREMGenerator(renderer);
  try {
    new THREE.CubeCamera(.1, 1200, cube).update(renderer, probeScene);
    return pmrem.fromCubemap(cube.texture);
  } finally {
    cube.dispose();
    pmrem.dispose();
    sky.removeFromParent();
  }
}
