import * as THREE from 'three';
import { lerp, pmod } from '@/math/scalar';
import type { TrackMaterials } from '@/render/materials';
import { clipCircuit } from '@/render/visibleSpan';
import type { Track } from './track';

function prepareMesh(mesh: THREE.Mesh) {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
}

function beam(track: Track, side: number, wall: boolean, material: THREE.Material) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [], bands: number[] = [];
  const low = wall ? -2 : 0.55 - 0.31 / 2;
  const high = wall ? track.data.barrier.height : 0.55 + 0.31 / 2;
  // Cross-section of a folded W-beam. Its two crests catch the light along the road.
  const front = [[.065,high],[0,.64],[.068,.55],[0,.46],[.065,low]];
  const corners = wall ? [[.12,high],[.079,high-.048],[.068,.40],[0,.21],[0,low],[.4,low],[.4,high]]
    : [...front, ...front.map(([d,h]) => [d+.012,h]).reverse()];
  const stride = corners.length * 2;
  for (let k=0; k<=track.count; k++) {
    const i = pmod(k,track.count), p = track.pos[i], left = track.left[i];
    const offset = side*track.barrierOffset(i);
    const x = p[0]+left[0]*offset, z = p[2]+left[2]*offset;
    const ground = track.heightOrEdge(x,z);
    for (let face=0; face<corners.length; face++) {
      const nextFace = pmod(face+1,corners.length);
      for (const [depth,height] of [corners[face],corners[nextFace]]) {
        positions.push(x+left[0]*side*depth,ground+height,z+left[2]*side*depth);
        if (wall) bands.push(k*track.step,height,-side*track.curv[i]);
        uvs.push(k*track.step/2, (wall ? height+.76*depth : (face % 2 === 0 ? height : depth))/2);
      }
      if (!k) continue;
      const current = k*stride+face*2, previous = current-stride;
      if (side>0) indices.push(previous,previous+1,current, previous+1,current+1,current);
      else indices.push(previous,current,previous+1, previous+1,current,current+1);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geom.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  if (wall) geom.setAttribute('wallProfile', new THREE.Float32BufferAttribute(bands,3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  const mesh = new THREE.Mesh(geom,material);
  mesh.name = wall ? 'concrete-wall' : 'guardrail-beam';
  prepareMesh(mesh);
  clipCircuit(mesh, 24*corners.length*6);
  return mesh;
}

function posts(track: Track) {
  const count = Math.round(track.length/4);
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.12,0.9,0.12),
    new THREE.MeshStandardMaterial({color:'#7D8187',metalness:0.45,roughness:0.55,shadowSide:THREE.DoubleSide}),
    count*2,
  );
  const matrix = new THREE.Matrix4();
  for (let j=0; j<count; j++) {
    // Distribute the closure remainder equally to keep the posts evenly spaced.
    const sample = j*track.count/count;
    const a = Math.floor(sample), f = sample-a, b = pmod(a+1,track.count);
    const left = track.leftAt({a,f});
    const px = lerp(track.pos[a][0],track.pos[b][0],f);
    const pz = lerp(track.pos[a][2],track.pos[b][2],f);
    const d = lerp(track.barrierOffset(a),track.barrierOffset(b),f)+0.10;
    for (const side of [1,-1]) {
      const x = px+side*left[0]*d, z = pz+side*left[2]*d;
      matrix.makeRotationY(Math.atan2(-left[2],left[0]));
      matrix.setPosition(x,track.heightOrEdge(x,z)+0.45,z);
      mesh.setMatrixAt(2*j+(side<0?1:0),matrix);
    }
  }
  mesh.name = 'guardrail-posts';
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  prepareMesh(mesh);
  return mesh;
}

export function buildBarriers(track: Track, mats: TrackMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = 'barriers';
  const wall = track.data.barrier.type === 'wall';
  const material = wall ? mats.concrete :
    new THREE.MeshStandardMaterial({color:'#9EA3A8',metalness:0.38,roughness:0.50,shadowSide:THREE.DoubleSide});
  if (wall) castConcrete(mats.concrete);
  group.add(beam(track,1,wall,material),beam(track,-1,wall,material));
  if (!wall) group.add(posts(track));
  return group;
}

// Chamfer, expansion joints, pour holes and stained lower lip. Alternate
// painted sections only on the outside of bends, where they aid turn-in.
function castConcrete(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 wallProfile; varying vec3 wall;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nwall=wallProfile;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 wall;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float h=wall.y, panel=floor(wall.x/4.);
        float joint=abs(mod(wall.x+2.,4.)-2.);
        float fw=max(.012,fwidth(wall.x)*.60);
        float shade=fract(panel*.618);
        float seam=(1.-smoothstep(0.,fw+.021,joint))*min(1.,.052/fw);
        float bore=length(vec2(joint-.44,abs(h-.54)-.235));
        float hole=(1.-smoothstep(.012,fw+.034,bore))*min(1.,.061/fw);
        float grime = diffuseColor.g*.49;
        float paint = smoothstep(.002,.007,wall.z)*step(.22,h)*step(h,.947);
        vec3 pigment = mix(vec3(.93,.88,.78),vec3(.71,.026,.011),mod(panel,2.));
        diffuseColor.rgb = mix(diffuseColor.rgb*(.76+.21*shade),
          pigment*(.62+diffuseColor.g),paint*.93);
        diffuseColor.rgb *= (.34+.66*smoothstep(.02,.46,h+grime*.47))
          * (1.-.58*seam-.48*hole) * (1.-.17*smoothstep(.54,.89,h));`);
  };
}
