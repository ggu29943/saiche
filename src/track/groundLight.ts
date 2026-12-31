import {
  DataTexture, LinearFilter, LinearMipmapLinearFilter, RGFormat, ShaderChunk, Vector4,
  type MeshStandardMaterial
} from 'three';
import { sunVector } from '@/render/daylight';
import type { HeightAt } from '@/render/geology';
import type { Quality } from '@/render/quality';
import type { Track } from './track';
import type { TreePoint } from './forest';
import type { planScenery } from './sceneryPlan';
import { treeSize } from './trees';

// The circuits have a constant sun. In a sun-aligned grid every shadow
// is a 1D horizon sweep. R stores root occlusion and G the height below
// which the sun is obstructed. No extra camera or shadow pass per frame.
export function groundLight(track: Track, plan: ReturnType<typeof planScenery>, stone: HeightAt,
  ground: HeightAt, quality: Quality, materials: MeshStandardMaterial[]) {
  const size={low:640,medium:960,high:1280}[quality];
  const metres=1712;
  const [sx,sy,sz]=sunVector(track.data);
  const horizontal=Math.hypot(sx,sz), xDir=sx/horizontal, zDir=sz/horizontal;
  const resolution=size/metres;
  const drop=sy/horizontal/resolution;
  const pixels=new Uint8Array(size*size*2);
  const tops=new Float32Array(size*size).fill(-32);
  const {id}=track.data;
  // Only landforms matter at this scale. The near shadow map continues to
  // resolve split twigs, fencing and contact shadows on the car.
  for(let j=0;j<size;j+=2){
    const v=(j+.5-size/2)/resolution;
    for(let i=0;i<size;i+=2){
      const u=(i+.5-size/2)/resolution;
      const x=u*xDir+v*zDir, z=u*zDir-v*xDir;
      let height=Math.max(ground(x,z),stone(x,z));
      if (id==='valley') {
        if (x>76 && x<196 && z>17 && z<35) height=x>81 && x<97 ? 13.6 : 7.2;
        if (z < -16 && z > -28 && (Math.abs(x-110)<15 || Math.abs(x-170)<15)) height=8;
      }
      const k=j*size+i;
      tops[k]=tops[k+1]=tops[k+size]=tops[k+size+1]=height;
    }
  }
  function stamp(p:TreePoint, height:number,radius:number){
    const cx=(p.x*xDir+p.z*zDir)*resolution+size/2-.5;
    const cy=(p.x*zDir-p.z*xDir)*resolution+size/2-.5;
    const r=.84+radius*resolution, inv=1/(r*r);
    for(let y=Math.max(0,Math.ceil(cy-r));y<=Math.min(size-1,cy+r);y++) {
      for(let x=Math.max(0,Math.ceil(cx-r));x<=Math.min(size-1,cx+r);x++){
        const d2=((x-cx)**2+(y-cy)**2)*inv;
        if(d2>=1) continue;
        const k=y*size+x;
        pixels[k*2]+=(255-pixels[k*2])*(1-d2)**2;
        const elevation=p.y+height*(1-1.03*Math.sqrt(d2));
        if(elevation>tops[k])tops[k]=elevation;
      }
    }
  }
  for(const band of [plan.trees,plan.forest])for(const p of band) {
    const tree=treeSize(p.model), h=tree.height*p.scale;
    stamp(p,h,h*tree.aspect*.62);
  }
  for(const p of plan.rocks)stamp(p,p.scale,p.scale*1.6);
  for(let j=0;j<size;j++) {
    let y=-32;
    for(let i=size-1;i>=0;i--){
      const k=j*size+i;
      y=Math.max(tops[k],y-drop);
      pixels[2*k+1]=Math.min(255,(y+32)*255/192);
    }
  }
  const mask=new DataTexture(pixels,size,size,RGFormat);
  mask.generateMipmaps=true;
  mask.magFilter=LinearFilter;
  mask.minFilter=LinearMipmapLinearFilter;
  mask.needsUpdate=true;
  const axes=new Vector4(xDir/metres,zDir/metres,zDir/metres,-xDir/metres);
  for (const mat of materials) {
    mat.userData.canopyFloor=mask;
    const compile=mat.onBeforeCompile, key=mat.customProgramCacheKey();
    mat.customProgramCacheKey=()=>key+'-horizon';
    mat.onBeforeCompile=(shader,renderer)=>{
      compile.call(mat,shader,renderer);
      shader.uniforms.groveMask={value:mask};
      shader.uniforms.groveBounds={value:axes};
      shader.vertexShader=shader.vertexShader.replace('#include <common>',
        '#include <common>\nvarying vec3 groundPoint;').replace('#include <begin_vertex>',`#include <begin_vertex>
          vec4 site=vec4(position,1.);
          #ifdef USE_INSTANCING
            site=instanceMatrix*site;
          #endif
          groundPoint=(modelMatrix*site).xyz;`);
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>',`#include <common>
          uniform sampler2D groveMask;
          uniform vec4 groveBounds;
          varying vec3 groundPoint;`)
        .replace('#include <lights_fragment_begin>',`
          vec2 field=vec2(dot(groundPoint.xz,groveBounds.xy),dot(groundPoint.xz,groveBounds.zw));
          vec2 occurrence=texture2D(groveMask,field+.5).rg;
          float fade=1.-smoothstep(.46,.5,max(abs(field.x),abs(field.y)));
          float blocked=smoothstep(.58,3.8,192.*occurrence.g-32.-groundPoint.y)*fade;
          ${farSun}`)
        .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
          reflectedLight.indirectDiffuse*=1.-.71*occurrence.r*fade;`);
    };
  }
}

// Blend at the edge of the moving shadow frustum in light space, where
// the atlas and live shadow refer to the same sun. Use its actual bounds
// so an automatic quality change doesn't move a band across the road.
const split = ShaderChunk.lights_fragment_begin.indexOf('getDirectionalLightInfo(');
const farSun=ShaderChunk.lights_fragment_begin.slice(0,split)+
  ShaderChunk.lights_fragment_begin.slice(split).replace('RE_Direct( directLight,',`
    #if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
      vec2 uvSun=vDirectionalShadowCoord[i].xy/vDirectionalShadowCoord[i].w-.5;
      float fringe=smoothstep(.32,.49,max(abs(uvSun.x),abs(uvSun.y)));
      directLight.color=mix(directLight.color,directionalLights[i].color*(1.-.89*blocked),fringe);
    #endif
    RE_Direct( directLight,`);
