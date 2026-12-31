import * as THREE from 'three';
import { treeSize } from '@/track/trees';
import type { CanopyLight } from './foliage';

export const TREE_NAMES = ['tree_a','tree_b','tree_c'] as const;
export interface EndlessTree {
  x: number; y: number; z: number; scale: number; variant: number; rotation: number; cell: string;
}

// 规格未指定：远坡与倒影共用一个树冠图集。仅画原交叉树片的一个面，
// 朝向相机，树根不动。按树冠弧面和太阳方向在顶点上计算明暗。
export function endlessForest(cards: (THREE.Texture | null)[], light: CanopyLight, sun: THREE.DirectionalLight) {
  const canvas = document.createElement('canvas');
  canvas.width = 384; canvas.height = 224;
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  cards.forEach((card,i) => { if (card) context.drawImage(card.image, i * 128 + 1, 1, 126, 222); });
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({map:atlas, alphaTest:.36, side:THREE.DoubleSide});
  material.customProgramCacheKey = () => 'endless-canopy';
  material.onBeforeCompile = shader => {
    shader.uniforms.forestSky = {value:light.sky};
    shader.uniforms.forestSun = {value:light.sun};
    shader.uniforms.forestColor = {value:sun.color};
    shader.uniforms.forestPower = {get value() { return sun.intensity; }};
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 rootHeight;
      attribute vec3 crown;
      uniform vec3 forestSun, forestSky, forestColor;
      uniform float forestPower;
      varying vec3 treeLight;`)
      .replace('#include <project_vertex>', `
        vec3 base = (modelMatrix * vec4(rootHeight.xyz, 1.)).xyz;
        vec2 face = normalize(cameraPosition.xz - base.xz + vec2(.0001));
        vec2 side = vec2(face.y, -face.x);
        vec3 p = base + vec3(side.x, 0., side.y) * (position.x * crown.x);
        p.y += position.y * rootHeight.w;
        vec4 mvPosition = viewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * mvPosition;
        vMapUv.x = (vMapUv.x + crown.y) / 3.;
        float height = position.y;
        vec2 arc = face * .6 + side * (uv.x - .5) * 1.7;
        float lit = clamp(.28 + .59 * dot(arc, forestSun.xz) + .46 * forestSun.y, .07, 1.);
        treeLight = forestSky * .97 + forestColor * (forestPower * .34 * lit);
        // The same instance has the same needles in the main and mirror
        // passes. Avoid a continuous wall of identical green skylines.
        vec3 needles = mix(vec3(.72,.89,1.), vec3(1.20,1.06,.72),
                           fract(crown.z*8.82+crown.y*.17));
        treeLight *= (.32 + .83 * height) * crown.z * needles;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 treeLight;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= treeLight;');
  };

  function tile(trees: EndlessTree[], reflected = false) {
    const geometry = new THREE.InstancedBufferGeometry();
    // Use the existing cutout's pointed top. Below the waterline two
    // triangles are sufficient because the normal map breaks up the edge.
    if (reflected) {
      geometry.setAttribute('position',new THREE.Float32BufferAttribute([-.5,0,0, .5,0,0, -.5,1,0, .5,1,0],3));
      geometry.setAttribute('uv',new THREE.Float32BufferAttribute([0,0, 1,0, 0,.89, 1,.89],2));
      geometry.setIndex([0,1,2, 2,1,3]);
    } else {
      geometry.setAttribute('position',new THREE.Float32BufferAttribute([
        -.5,0,0, .5,0,0, -.448,.698,0, .448,.698,0, 0,1,0,
      ],3));
      geometry.setAttribute('uv',new THREE.Float32BufferAttribute([
        0,0, 1,0, .052,.631, .948,.631, .51,.89,
      ],2));
      geometry.setIndex([0,1,2, 2,1,3, 2,3,4]);
    }
    const roots = new THREE.InstancedBufferAttribute(new Float32Array(trees.length * 4),4);
    const crowns = new THREE.InstancedBufferAttribute(new Float32Array(trees.length * 3),3);
    const bounds = new THREE.Box3(), point = new THREE.Vector3();
    let padding = 0;
    for (let i=0; i<trees.length; ++i) {
      const t = trees[i], species = treeSize(TREE_NAMES[t.variant]);
      const height = species.height * t.scale;
      roots.setXYZW(i,t.x,t.y,t.z,height);
      crowns.setXYZ(i,height * species.aspect, t.variant, .82 + .055 * t.rotation);
      bounds.expandByPoint(point.set(t.x,t.y,t.z));
      bounds.expandByPoint(point.set(t.x,t.y+height,t.z));
      padding = Math.max(padding, height * species.aspect * .5);
    }
    geometry.setAttribute('rootHeight',roots);
    geometry.setAttribute('crown',crowns);
    geometry.instanceCount = trees.length;
    geometry.boundingSphere = bounds.expandByScalar(padding).getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(geometry,material);
    mesh.name = 'endless-forest-tile';
    return mesh;
  }
  function dispose() {
    material.dispose();
    atlas.dispose();
  }
  return {tile,dispose};
}

// 规格未指定：每个两米左右的地表像素只存一个冠幅覆盖量。环形纹理在换段时
// 才更新，超出实时阴影范围的林下仍有接地暗部。跨段的树冠写进相邻行。
export function forestCover(chunkLength: number) {
  const width = 256, rows = 160, slots = 12, height = rows * slots;
  const pixels = new Uint8Array(width * height);
  const texture = new THREE.DataTexture(pixels, width, height, THREE.RedFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapT = THREE.RepeatWrapping;
  const step = new THREE.Vector2(1 / (2 * width), 1 / (chunkLength * slots));
  const stands = new Map<number, EndlessTree[]>();
  function stamp(index: number) {
    const top = ((index % slots + slots) % slots) * rows;
    pixels.fill(0,top*width,(top+rows)*width);
    for (let source=index-1; source<=index+1; source++) {
      const trees = stands.get(source);
      if (!trees) continue;
      for (const tree of trees) {
        const u = (tree.x + 216) * .5 - .5;
        const v = ((source-index) + tree.z/chunkLength)*rows - .5;
        if (u < 0 || u >= width || v < -5 || v > rows+5) continue;
        const radius = 2.1 * tree.scale;
        for (let y=Math.max(0,Math.ceil(v-radius)); y<=Math.min(rows-1,v+radius); y++) {
          for (let x=Math.max(0,Math.ceil(u-radius)); x<=Math.min(width-1,u+radius); x++) {
            const d = ((x-u)**2 + (y-v)**2 * 1.56) / (radius * radius);
            const i = (top+y)*width+x;
            pixels[i] = Math.max(pixels[i], (1-d)*255);
          }
        }
      }
    }
  }
  function add(index: number, trees: EndlessTree[]) {
    stands.set(index,trees);
    for (let i=index-1; i<=index+1; ++i) if (stands.has(i)) stamp(i);
    texture.needsUpdate = true;
    return () => { stands.delete(index); };
  }
  return {texture, step, add};
}
