import {
  Color, DoubleSide, Float32BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedMesh,
  LOD, MeshLambertMaterial, Object3D, type Texture
} from 'three';
import type { Quality } from './quality';

// A single mixed-species atlas. Rounded vertex normals on the three
// splayed blades shade each crown as a volume, independent of card angle.
export function brushMaterial(map: Texture) {
  const material=new MeshLambertMaterial({
    name:'understory', map, alphaTest:.36, side:DoubleSide,
  });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>',`#include <common>
        attribute float species;
        varying float growth;`)
      .replace('#include <uv_vertex>',`#include <uv_vertex>
        growth=uv.y;
        vMapUv=(uv*.96+.02+vec2(mod(species,2.),1.-floor(species*.5)))*.5;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>','#include <common>\nvarying float growth;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        diffuseColor.rgb *= .41+.70*smoothstep(.04,.74,growth);`)
      .replace('#include <normal_fragment_begin>',`#include <normal_fragment_begin>
        // Keep the same hemisphere on the back of a leaf.
        normal *= faceDirection;`);
  };
  return material;
}

function rosette() {
  const p:number[]=[], n:number[]=[], uv:number[]=[], indices:number[]=[];
  for(let i=0;i<3;i++){
    const a=i*Math.PI/3, c=Math.cos(a), s=Math.sin(a);
    for(let j=0;j<2;j++) for(let k=0;k<3;k++) {
      const dx=(k-1)*(.42+j*.08);
      const dz=j*(.12*Math.abs(k-1)-.055)*(i===1?-1:1);
      p.push(dx*c-dz*s,j-.07,dx*s+dz*c);
      n.push(dx*c,.32+j*.56,dx*s);
      uv.push(k*.5,j);
      if(j && k){
        const v=i*6+3+k;
        indices.push(v-4,v-3,v,v-4,v,v-1);
      }
    }
  }
  const g=new BufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute(p,3));
  g.setAttribute('normal',new Float32BufferAttribute(n,3));
  g.normalizeNormals();
  g.setAttribute('uv',new Float32BufferAttribute(uv,2));
  g.setIndex(indices);
  return g;
}

interface Plant {
  x:number; y:number; z:number; width:number; height:number;
  kind:number; tone:number; castShadow:boolean;
}

// One draw for each visible cell, including flowers, straw, scrub and
// broadleaf saplings. Cull whole groups before paying the alpha-test cost.
export class Understory {
  private readonly tiles = new Map<number,Plant[]>();

  add(x:number,y:number,z:number,width:number,height:number,kind:number,tone:number,castShadow=false) {
    const key=Math.floor(x/88)*4096+Math.floor(z/88);
    let tile=this.tiles.get(key);
    if(!tile){ tile=[]; this.tiles.set(key,tile); }
    tile.push({x,y,z,width,height,kind,tone,castShadow});
  }

  build(material: MeshLambertMaterial, quality:Quality, offsetZ=0) {
    const group=new Group();
    group.name='undergrowth';
    const template=rosette(), pose=new Object3D(), color=new Color();
    const radius={low:165,medium:215,high:268}[quality];
    for(const batch of this.tiles.values()){
      const g=template.clone();
      g.setAttribute('species',new InstancedBufferAttribute(Uint8Array.from(batch,p=>p.kind),1));
      const mesh=new InstancedMesh(g,material,batch.length);
      mesh.name='meadow';
      mesh.receiveShadow=true;
      mesh.castShadow=batch.some(p=>p.castShadow);
      const lod=new LOD();
      for(const p of batch){ lod.position.x+=p.x; lod.position.z+=p.z; lod.position.y+=p.y; }
      lod.position.divideScalar(batch.length);
      batch.forEach((p,i)=>{
        pose.position.set(p.x,p.y,p.z).sub(lod.position);
        pose.rotation.y=p.tone*13.73;
        pose.scale.set(p.width,p.height,p.width);
        pose.updateMatrix();
        mesh.setMatrixAt(i,pose.matrix);
        color.setRGB(.75+.51*p.tone,.86+.23*p.tone,.88-.29*p.tone);
        mesh.setColorAt(i,color);
      });
      mesh.computeBoundingSphere();
      lod.addLevel(mesh,0);
      lod.addLevel(new Object3D(),radius,.095);
      lod.position.z-=offsetZ;
      group.add(lod);
    }
    template.dispose();
    return group;
  }
}
