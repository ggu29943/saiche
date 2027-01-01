import {
  BufferGeometry, Color, Float32BufferAttribute, MeshStandardMaterial,
  RepeatWrapping, Vector3, type Texture
} from 'three';
import { hash2, valueNoise } from '@/math/noise';
import { smoothstep } from '@/math/scalar';
import type { TrackMaterials } from './materials';

// Gneiss base colour and twice fractured bedding. All faces in a formation
// share the strike of the rock, even when a talus block rotates away from it.
export function stoneMaterial(mats: TrackMaterials, strata: Texture | null, waterline?: number) {
  if (strata) {
    strata.wrapS = strata.wrapT = RepeatWrapping;
    strata.needsUpdate = true;
  }
  const stone = new MeshStandardMaterial({
    name:'weathered-stone', map:mats.terrain.userData.rockMap ?? null,
    normalMap:strata, roughness:.87, vertexColors:true,
  });
  // The menu can replace its one-texel placeholder after the first frame.
  stone.onBeforeRender = () => { stone.map = mats.terrain.userData.rockMap ?? null; };
  if(waterline !== undefined)stone.defines.TIDAL_STONE=1;
  stone.onBeforeCompile = shader => {
    shader.uniforms.tideLevel={ value: waterline ?? 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float shoreHeight;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef TIDAL_STONE
          vec4 slab=vec4(transformed,1.);
          #ifdef USE_INSTANCING
            slab=instanceMatrix * slab;
          #endif
          shoreHeight=(modelMatrix*slab).y;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float tideLevel; varying float shoreHeight;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        #ifdef USE_NORMALMAP
          vec2 chip=vec2(vNormalMapUv.x*1.21+vNormalMapUv.y*.34, vNormalMapUv.y*.88);
          vec3 joint = texture2D(normalMap,chip).rgb;
          vec3 strata = texture2D(normalMap,vNormalMapUv*2.88+vec2(.16,.5)).rgb;
          float patina = mix(.30,1.35,smoothstep(.21,.76,joint.b));
          float cavity = smoothstep(.045,.51,strata.b*.53+joint.b*.47);
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.139,.149,.173),.26);
          diffuseColor.rgb *= patina * (.15+.94*cavity) * (.48+1.02*strata.b);
        #endif
        #ifdef TIDAL_STONE
          float seaSpray = 1.-smoothstep(.12,.88,shoreHeight-tideLevel+.15*diffuseColor.r);
          diffuseColor.rgb *= mix(vec3(1.),vec3(.32,.395,.424),seaSpray);
        #endif`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        #ifdef TIDAL_STONE
          roughnessFactor -= .57*seaSpray;
        #endif`)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP
          vec2 dp = (joint.xy-.5)*1.28 + (strata.xy-.5)*.84;
          normal = normalize(tbn * vec3(dp,1.));
        #endif`);
  };
  return stone;
}

export type HeightAt = (x:number,z:number)=>number;
export interface CutPoint {
  x:number; z:number; // toe of the exposed rock
  nx:number; nz:number; // points into the hillside
  scale:number;
}

// A cut exposes both massive and thin beds. A retreat at each broken edge
// makes a shelf that catches the key light. The final rows roll over onto
// the ground so the face still has volume from a reverse/free camera.
const profile = [
  [-.12,.00],[.13,.044],[.22,.126],[.25,.106],[.36,.129],
  [.43,.214],[.46,.193],[.63,.19],[.65,.26],[.71,.235],
  [.86,.29],[.94,.39],[1.,.57],[.89,.85],[.51,1.18],[-.21,1.59],
];

export function rockCut(length:number, peak:number, seed:number,
  line:(at:number)=>CutPoint, heightAt:HeightAt, coastal=false) {
  const p:number[]=[], uv:number[]=[], colours:number[]=[], index:number[]=[];
  const columns = Math.ceil(length/1.85);
  const rows = profile.length;
  const colour = new Color();
  for (let i=0;i<=columns;i++) {
    const s=length*(i+.27*(hash2(i,1,seed)-.5))/columns;
    const u=i/columns;
    const end=smoothstep(0,.15,Math.min(u,1-u));
    const {x,z,nx,nz,scale}=line(s);
    const ground=heightAt(x,z);
    const factor=1 + .32*valueNoise(s*.026,1,seed)+.19*valueNoise(s*.104,.7,seed)
      + .08*valueNoise(s*.43,.41,seed);
    const h=peak*end*factor*scale;
    const strike=peak*(.17*valueNoise(s*.041,.7,seed+1)+.034*valueNoise(s*.45,.1,seed+2));
    const split=hash2(Math.floor(s/6.8),7,seed);
    const vein=valueNoise(s*.027,4,seed+2);
    for (let j=0;j<rows;j++) {
      const [f,offset]=profile[j];
      const flop=hash2(i,j,seed+64)-.5;
      const rift=valueNoise(s*.29+f*.63,j*.23,seed+4);
      const jog=f*peak*.082*(.32+vein)+.38*flop;
      const setback=Math.max(0,peak*(offset+.081*rift+.052*flop+.144*(.5-split))+strike);
      const X=x+setback*nx-jog*nz, Z=z+setback*nz+jog*nx;
      const y=ground+h*(f+.047*flop+.075*rift+.055*vein);
      const root=i===0||i===columns||j===0||j===rows-1;
      p.push(X,root?heightAt(X,Z)-2.6:y,Z);
      uv.push(s*.078+f*.19,(y+s*.13)*.089+vein*.08);
      const occlusion=[.22,.36,.50,1.2,.85,.38,1.13,.83,.36,1.17,.96,.99,1.,.73,.55,.26][j];
      const crown=smoothstep(.74,.99,f+.13*rift+.21*vein);
      colour.setRGB(1.28+.32*split,1.22+.22*split,1.18+.16*split);
      if (coastal) colour.multiplyScalar(1.28);
      colour.r *= 1-.70*crown; colour.g *= 1-.42*crown; colour.b *= 1-.69*crown;
      colour.multiplyScalar(occlusion*(.93+rift*.44+.27*flop));
      colours.push(colour.r,colour.g,colour.b);
      if(i && j) {
        const a=i*rows+j-rows-1, b=a+rows;
        const facing = (p[b*3]-p[a*3])*nz-(p[b*3+2]-p[a*3+2])*nx;
        if (facing<0) index.push(a,b,a+1,b,b+1,a+1);
        else index.push(a,a+1,b,b,a+1,b+1);
      }
    }
  }
  // On a concave bend, the perspective can flatten the whole cut into
  // one sheet. Put broken, interlocking slabs on the actual front face.
  // Each slab has a buried back, a dark foot, a split face and a sun lip.
  // They share the bedding of the parent and are part of the same draw.
  for(let i=3;i<columns-2;i++) {
    const s=length*i/columns, {nx,nz}=line(s);
    // The fractured beds on the headland dip more sharply. Alternate
    // between broad ledges and steep interlocking buttresses.
    const dip=valueNoise(.034*s,.4,seed+90);
    const slope=.09+(coastal?.57:.39)*dip;
    for(const j of [3,7,9]){
      const q=i*rows+j;
      const hash=(k:number)=>hash2(q,k,seed+217);
      const h=p[(i*rows+12)*3+1]-p[(i*rows)*3+1]-2.6;
      if(h<3.2 || hash(0)<(j===9?.75:.39))continue;
      const x=p[3*q],y=p[3*q+1],z=p[3*q+2];
      const upright=coastal ? smoothstep(-.6,.23,dip+.52*hash(8))
        : smoothstep(-.75,.3,dip+.56*hash(8));
      const width=Math.min(6.8,.194*h+.82)*(.49+hash(1))*(1-.47*upright);
      const thick=Math.min(4.2,.104*h+.38)*(.51+hash(2));
      const rise=h*(.048+.092*hash(3)+.155*upright);
      const skew=(hash(4)-.5)*.65;
      const skew2=(hash(5)-.5)*.45;
      const shade=.62+.56*hash(6);
      const part=p.length/3;
      // Local X cross local Y points out of the bank. Successive courses
      // lean into the cut and shear along a common line of fracture.
      // Root the blocks into the wall along the whole tilted upper edge,
      // leaving a short, sharp cap and a long irregular vertical fracture.
      for (const [k,w,d,v] of [[-1.82,1.11,.74,.16],[-.61,1,1,.64],[.71,.89,.84,.99],[.94,.82,.61,1.11]]) {
        for(const [side,depth] of [[-1,-2.74],[-1,.73],[.34,1],[.85,.42],[1,-2.68]]) {
          const a=side*w+.18*(hash(p.length-part*3+10)-.5);
          const dx=width*(a+k*skew);
          const dz=thick*(depth*d-k*skew2-.19);
          const top=j===9 ? .56 : 1;
          const dy=rise*Math.min(k,k*top)+dx*slope+.28*(hash(p.length-part*3+80)-.5)
            +h*(.12+.21*upright)*(hash(7)-.61);
          p.push(x-dx*nz-dz*nx,y+dy,z+dx*nx-dz*nz);
          uv.push(uv[q*2]+dx*.095,uv[q*2+1]+(dy-.31*dz)*.106);
          const c=shade*v*(1.-.16*a);
          colours.push(c*1.06,c,c*.96);
        }
      }
      for(let v=0;v<3;v++) for(let u=0;u<4;u++){
        const a=part+5*v+u;
        index.push(a,a+1,a+5,a+1,a+6,a+5);
      }
      for(let u=1;u<4;u++)index.push(part+15,part+15+u,part+16+u,part,part+u+1,part+u);
    }
  }
  return weatherFaces(geometry(p,uv,colours,index),.30);
}

function weatherFaces(geo:BufferGeometry, rounding:number) {
  // Blend vertex and face normals. Facets are visible at the major faults
  // without turning the entire outcrop into a low-poly triangulation.
  const face=geo.toNonIndexed(), smoothed=face.getAttribute('normal').clone();
  face.computeVertexNormals();
  const normals=face.getAttribute('normal'), n=new Vector3(), avg=new Vector3();
  for(let i=0;i<normals.count;i++) {
    n.fromBufferAttribute(normals,i).lerp(avg.fromBufferAttribute(smoothed,i),rounding).normalize();
    normals.setXYZ(i,n.x,n.y,n.z);
  }
  geo.dispose();
  return face;
}

function geometry(p:number[], uv:number[], colours:number[], index:number[]) {
  const g=new BufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute(p,3));
  g.setAttribute('uv',new Float32BufferAttribute(uv,2));
  g.setAttribute('color',new Float32BufferAttribute(colours,3));
  g.setIndex(index); g.computeVertexNormals();
  return g;
}

// Split boulders share one geometry per kind and have a buried, dark foot.
// A tilted crown and offset fracture plane read well in silhouette.
export function boulder(seed:number, compact:boolean|'distant'=false) {
  const p:number[]=[], uv:number[]=[], colour:number[]=[], index:number[]=[];
  const sides=compact?6:9;
  const levels=compact==='distant' ? [[-.5,.93],[.47,1],[.99,0]]
    : compact ? [[-.5,.93],[.47,1],[.89,.58],[.99,0]]
    : [[-.67,.96],[.073,1.05],[.58,.84],[.85,.55],[.99,0]];
  const tilt=hash2(seed,5,14)-.5;
  for(let j=0;j<levels.length;j++) for(let i=0;i<=sides;i++){
    const part=i%sides;
    const a=2*Math.PI*(part+.36*hash2(part,3,seed))/sides;
    const [h,r]=levels[j];
    const radius=r*(.69+.42*hash2(part,2,seed)+.23*hash2(part,j,seed+32));
    const x=radius*Math.cos(a), z=radius*Math.sin(a);
    const y=h+r*(.16*hash2(part,j,seed+19)+z*tilt*.55);
    p.push(x+.16*h,y,z-.24*h);
    uv.push(2*i/sides,.45*y+.17*x);
    const v=(.56+.60*smoothstep(.0,.53,h))*(.86+.34*hash2(part,j,seed+51));
    colour.push(v,v*.98,v*.91);
    if(i && j){
      const k=j*(sides+1)+i, b=k-sides-1;
      index.push(b-1,k-1,b);
      if(j!==levels.length-1) index.push(k-1,k,b);
    }
  }
  return geometry(p,uv,colour,index);
}

// A group of sheared granite ribs rooted deep into a hillside. Unlike small
// water-worn stones these have continuous joints and steep, planar faces.
export function graniteRidge(distant=false) {
  const p:number[]=[], uv:number[]=[], colors:number[]=[], indices:number[]=[];
  const plan=[[-.94,-.54],[-.81,.53],[-.21,1],[.75,.76],[1,.29],[.79,-.92],[-.27,-.96]];
  const beds=[[-.09,.17,.89,.72,.97],[.53,-.44,.56,.59,.65],[-.51,.49,.51,.64,.46]];
  for(const [id,[ox,oz,width,depth,height]] of beds.entries()) {
    const base=p.length/3;
    let row=0;
    for (const [j,[level,radius,occlusion]] of [[-1.32,1.18,.18],[.12,1,.6],[.88,.81,.95],[1,.66,1.18]].entries()) {
      // Keep the original coordinates, erosion and tint of each crown. At
      // distance the lower beds can join their buried bases in one plane.
      if(distant && (j===1 || (j===2 && id>0)))continue;
      for(const [i,[u,v]] of plan.entries()){
        const cut=hash2(id,i,790);
        const fault=(hash2(id*4+j,i,717)-.5)*.13;
        const x=ox+width*(radius*u-.34*level+fault);
        const z=oz+depth*(radius*v+.19*level+fault);
        const y=height*(level+.08*v-.13*u+.25*(cut-.5)+.062*fault);
        p.push(x,y,z);
        uv.push(i*.82+y*.39+id*.34,y*1.92+z*.36);
        const c=occlusion*(.64+.47*cut);
        colors.push(c*.93,c*.99,c*1.06);
        const k=base+row*plan.length+i, next=base+row*plan.length+(i+1)%plan.length;
        if(row>0)indices.push(k-plan.length,next-plan.length,k, next-plan.length,next,k);
        if(j===3 && i>1)indices.push(base+row*plan.length,k-1,k);
      }
      row++;
    }
  }
  return weatherFaces(geometry(p,uv,colors,indices),.27);
}

// Top envelope of the *finished* triangles in plan view. A hedge or pine
// planted on the underlying terrain can otherwise sprout partway up a wall.
// Sample once while building the course, then release this temporary field.
export class RockSurface {
  private readonly size = 896;
  private readonly heights = new Float32Array(this.size*this.size).fill(-Infinity);

  include(g:BufferGeometry) {
    const p=g.getAttribute('position');
    const n=this.size;
    for(let i=0;i<p.count;i+=3){
      const x=p.getX(i)*.625+n*.5, z=p.getZ(i)*.625+n*.5;
      const ax=p.getX(i+1)*.625+n*.5-x, az=p.getZ(i+1)*.625+n*.5-z;
      const bx=p.getX(i+2)*.625+n*.5-x, bz=p.getZ(i+2)*.625+n*.5-z;
      const det=ax*bz-az*bx;
      if(Math.abs(det)<1e-6) continue;
      const y=p.getY(i), ay=p.getY(i+1)-y, by=p.getY(i+2)-y;
      const x0=Math.max(0,Math.ceil(x+Math.min(0,ax,bx)));
      const x1=Math.min(n-1,x+Math.max(0,ax,bx));
      const z0=Math.max(0,Math.ceil(z+Math.min(0,az,bz)));
      const z1=Math.min(n-1,z+Math.max(0,az,bz));
      for(let v=z0; v<=z1; v++) for(let u=x0; u<=x1; u++) {
        const a=((u-x)*bz-(v-z)*bx)/det;
        const b=((v-z)*ax-(u-x)*az)/det;
        if(a>=0 && b>=0 && a+b<=1) {
          const k=u+v*n;
          this.heights[k]=Math.max(this.heights[k],y+a*ay+b*by);
        }
      }
    }
  }

  height = (x:number,z:number) => {
    const u=Math.round(x*.625)+this.size/2, v=Math.round(z*.625)+this.size/2;
    return u>=0 && u<this.size && v>=0 && v<this.size ? this.heights[u+this.size*v] : -Infinity;
  };
}
