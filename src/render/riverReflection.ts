import * as THREE from 'three';
import { QUALITY, type Quality } from './quality';
import type { CanopyLight } from './foliage';
import { RIVER_WARP } from './endlessRiver';

// Reflect both the world and the camera's up axis. This keeps a right-handed
// view matrix. A water point therefore projects to (u, 1-v) in the mirror.
export function reflectCamera(source: THREE.PerspectiveCamera, target: THREE.PerspectiveCamera, level: number) {
  target.copy(source, false);
  const m = target.matrixWorld.elements;
  m[1] *= -1; m[6] *= -1; m[4] *= -1; m[9] *= -1;
  m[13] = 2 * level - m[13];
  target.matrixWorld.decompose(target.position, target.quaternion, target.scale);
  target.far = 540;
  target.updateProjectionMatrix();
  target.updateMatrixWorld();
}

// 规格未指定：倒影仍按原分辨率绘制，只裁掉水面与波纹都取不到的像素。
// In the reflected camera, a ray D reaches the river at
// x = eye.x + (level - eye.y) * D.x / D.y. Project the two banks as
// half-planes in screen space. The bounds stay conservative even with roll.
export function scissorRiver(camera: THREE.PerspectiveCamera, level: number, band: THREE.Box3,
  buffer: THREE.WebGLRenderTarget) {
  const m = camera.matrixWorld.elements, p = camera.projectionMatrix.elements;
  const x = camera.position.x, height = level - camera.position.y;
  let left = -1, right = 1, bottom = -1, top = 1;
  function clip(nx: number, ny: number) {
    // nx*D.x + ny*D.y >= 0  =>  a*ndc.x + b*ndc.y + c >= 0.
    const a = (nx*m[0] + ny*m[1]) / p[0], b = (nx*m[4] + ny*m[5]) / p[5];
    const c = a*p[8] + b*p[9] - nx*m[8] - ny*m[9];
    const dx = -c - b*(b < 0 ? bottom : top);
    if (a > 0) left = Math.max(left, dx/a);
    if (a < 0) right = Math.min(right, dx/a);
    const dy = -c - a*(a < 0 ? left : right);
    if (b > 0) bottom = Math.max(bottom, dy/b);
    if (b < 0) top = Math.min(top, dy/b);
  }
  clip(0, 1);
  if (x < band.min.x) clip(1, 0);
  if (x > band.max.x) clip(-1, 0);
  clip(height, x - band.min.x);
  clip(-height, band.max.x - x);
  const w = buffer.width, h = buffer.height;
  const lo = (n: number, size: number) => Math.max(0, Math.floor((.5 + n*.5 - RIVER_WARP)*size) - 1);
  const hi = (n: number, size: number) => Math.min(size, Math.ceil((.5 + n*.5 + RIVER_WARP)*size) + 1);
  const x0 = lo(left,w), y0 = lo(bottom,h);
  buffer.scissor.set(x0, y0, Math.max(0, hi(right,w) - x0), Math.max(0, hi(top,h) - y0));
  buffer.scissorTest = true;
}

// 规格未指定：单个小反射缓冲供所有河段使用。只绘制天空、岸坡和树片，
// 不重复绘制赛车、列车、近景枝叶、阴影和后处理。
export function riverReflection(scene: THREE.Scene, light: CanopyLight, sun: THREE.DirectionalLight,
  quality: Quality, level: number) {
  const mirror = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const buffer = new THREE.WebGLRenderTarget(1,1);
  const frustum = new THREE.Frustum(), clip = new THREE.Matrix4();
  const band = new THREE.Box3(new THREE.Vector3(18,level,-540),new THREE.Vector3(156,level,540));
  const haze = new THREE.Fog(0, 90, 520);
  mirror.fog = haze;
  mirror.background = haze.color;
  const skyLayers: { source: THREE.Mesh; copy: THREE.Mesh }[] = [];
  for (const name of ['procedural-sky','clouds','glacier-range']) {
    const source = scene.getObjectByName(name);
    if (!(source instanceof THREE.Mesh)) continue;
    const copy = new THREE.Mesh(source.geometry, source.material);
    copy.onBeforeRender = source.onBeforeRender;
    copy.onAfterRender = source.onAfterRender;
    copy.scale.copy(source.scale);
    copy.renderOrder = source.renderOrder;
    copy.frustumCulled = false;
    skyLayers.push({source,copy});
    mirror.add(copy);
  }

  const bank = new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  bank.customProgramCacheKey = () => 'bank-reflection';
  bank.onBeforeCompile = shader => {
    shader.uniforms.level = {value:level};
    shader.uniforms.sunDir = {value:light.sun};
    shader.uniforms.skyFill = {value:light.sky};
    shader.uniforms.radiance = {value:sun.color};
    shader.uniforms.power = {get value() { return sun.intensity; }};
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      uniform vec3 sunDir, skyFill, radiance;
      uniform float level, power;
      varying vec4 reflectedBank;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 surfaceNormal=normal;
        #ifdef USE_INSTANCING
          surfaceNormal=normalize(mat3(instanceMatrix)*normal);
          float elevation=(instanceMatrix*vec4(position,1.)).y;
        #else
          float elevation=position.y;
        #endif
        float slope = 1. - smoothstep(.57,.89,surfaceNormal.y);
        vec3 albedo = mix(vec3(.077,.105,.043), vec3(.15,.139,.108), slope);
        #ifdef USE_INSTANCING
          albedo = vec3(.12,.113,.10)*mix(.41,1.,smoothstep(level,level+.55,elevation));
        #endif
        vec3 lit = skyFill + radiance * (power * .318 * max(0.,dot(surfaceNormal,sunDir)));
        reflectedBank = vec4(albedo * lit, elevation - level);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 reflectedBank;')
      .replace('#include <color_fragment>', `
        if (reflectedBank.w < 0.) discard;
        diffuseColor.rgb = reflectedBank.rgb;`);
  };

  function setQuality(q: Quality) {
    const size = QUALITY[q].waterTex;
    buffer.setSize(size, size / 2);
  }
  setQuality(quality);

  function add(z: number, land: THREE.PlaneGeometry, trees: THREE.Mesh, rocks?: THREE.InstancedMesh) {
    // Keep the actual shore vertices and diagonals, dropping hidden outer ranges.
    const {widthSegments: cols, heightSegments: rows} = land.parameters;
    const indices = land.index!, strip: number[] = [];
    const first = Math.floor(cols * .40), end = Math.ceil(cols * .66);
    for (let i=0; i<rows; ++i) {
      for (let j=(i*cols+first)*6; j<(i*cols+end)*6; ++j) strip.push(indices.getX(j));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', land.getAttribute('position'));
    geometry.setAttribute('normal', land.getAttribute('normal'));
    geometry.setIndex(strip);
    const group = new THREE.Group();
    group.position.z = z;
    group.add(new THREE.Mesh(geometry,bank),trees);
    // Same shoreline positions, no second matrix upload. This material
    // clips submerged vertices and avoids sampling the river itself.
    const skerries = rocks && new THREE.InstancedMesh(rocks.geometry,bank,0);
    if (rocks && skerries) {
      skerries.instanceMatrix=rocks.instanceMatrix;
      skerries.count=rocks.count;
      skerries.boundingSphere=rocks.boundingSphere;
      group.add(skerries);
    }
    mirror.add(group);
    return () => {
      group.removeFromParent();
      skerries?.dispose();
      geometry.dispose();
      trees.geometry.dispose();
    };
  }

  function render(renderer: THREE.WebGLRenderer, view: THREE.Camera) {
    if (!(view instanceof THREE.PerspectiveCamera) || view.position.y <= level || !scene.fog) return;
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(view.projectionMatrix,view.matrixWorldInverse));
    band.min.z = view.position.z - 540;
    band.max.z = view.position.z + 540;
    if (!frustum.intersectsBox(band)) return;
    reflectCamera(view,camera,level);
    scissorRiver(camera,level,band,buffer);
    haze.color.copy(scene.fog.color);
    for (const {source,copy} of skyLayers) {
      copy.position.copy(camera.position);
      copy.visible = source.visible;
    }
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(buffer);
      renderer.render(mirror,camera);
    } finally {
      renderer.setRenderTarget(previous);
    }
  }
  function dispose() {
    bank.dispose();
    buffer.dispose();
    mirror.clear();
  }
  return {texture:buffer.texture,add,render,setQuality,dispose};
}
