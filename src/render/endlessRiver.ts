import * as THREE from 'three';

// Shared, world-scale normal layers keep the river moving without rendering
// a reflected copy of the scene. The material receives the real sun, fog,
// scene environment and shadow map just like the nearby road.
export function endlessRiverMaterial(normals:THREE.Texture|null, time:{value:number}) {
  if(normals){
    normals.wrapS=normals.wrapT=THREE.RepeatWrapping;
    normals.anisotropy=2;normals.needsUpdate=true;
  }
  const water=new THREE.MeshPhysicalMaterial({
    color:0xffffff,normalMap:normals,normalScale:new THREE.Vector2(.66,.66),
    roughness:.27,metalness:.05,reflectivity:.30,envMapIntensity:.78,
  });
  water.customProgramCacheKey=()=> 'endless-river-v1';
  water.onBeforeCompile=shader=>{
    shader.uniforms.riverTime=time;
    shader.uniforms.riverDeep={value:new THREE.Color('#215664')};
    shader.uniforms.riverShallow={value:new THREE.Color('#608774')};
    shader.uniforms.riverLace={value:new THREE.Color('#94b9b1')};
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
        attribute float bedDepth;
        varying float vBedDepth;
        varying vec2 vRiverCoord;`)
      .replace('#include <project_vertex>',`#include <project_vertex>
        vBedDepth=bedDepth;vRiverCoord=position.xz;`);
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        varying float vBedDepth;
        varying vec2 vRiverCoord;
        uniform float riverTime;
        uniform vec3 riverDeep,riverShallow,riverLace;`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        // Every longitudinal frequency spans an integer number of periods per
        // 400m chunk: no discontinuity appears where streamed water tiles meet.
        vec2 p=vRiverCoord;
        vec2 f=vec2(.114*p.x+.0125*p.y,.07*p.y)-riverTime*vec2(.009,.035);
        vec2 g=vec2(.065*p.x-.015*p.y,.0375*p.y)-riverTime*vec2(-.013,.021);
        #ifdef USE_NORMALMAP
          vec2 riverA=texture2D(normalMap,f).xy*2.0-1.0;
          vec2 riverB=texture2D(normalMap,g).xy*2.0-1.0;
        #else
          vec2 riverA=sin(6.2831853*f),riverB=cos(6.2831853*g);
        #endif
        vec2 riverNormal=riverA*.70+riverB*.46;
        float streak=smoothstep(-.35,.42,.63*riverA.x+.48*riverB.y);
        float swell=smoothstep(-.48,.55,.72*riverA.y+.28*riverB.x);
        float depth=max(0.0,vBedDepth);
        vec3 riverColor=mix(riverShallow,riverDeep,smoothstep(.05,2.0,depth));
        // Uneven bands of surface scattering retain their texture even where
        // the sky reflection would otherwise make the entire river flat blue.
        riverColor*=.60+.53*streak+.17*swell;
        float foam=(1.0-smoothstep(.03,.42,depth))*smoothstep(.56,.87,streak*swell);
        diffuseColor.rgb=mix(riverColor,riverLace,foam*.42);
      `)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor*=.76+.35*swell;`)
      .replace('#include <normal_fragment_maps>',`
        #ifdef USE_NORMALMAP_TANGENTSPACE
          normal=normalize(tbn*normalize(vec3(riverNormal*normalScale,1.0)));
        #else
          #include <normal_fragment_maps>
        #endif
      `);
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
