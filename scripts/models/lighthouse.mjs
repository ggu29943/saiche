// node scripts/models/lighthouse.mjs [output.glb]
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rename, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = resolve(process.argv[2] ?? join(root, 'public/assets/scenery/lighthouse.glb'));
const fromCLI = createRequire(import.meta.resolve('@gltf-transform/cli'));
const { Document, NodeIO } = fromCLI('@gltf-transform/core');
const { KHRMaterialsEmissiveStrength } = fromCLI('@gltf-transform/extensions');
const doc = new Document();
const buffer = doc.createBuffer();
const mesh = doc.createMesh('lighthouse');
doc.getRoot().setDefaultScene(doc.createScene('lighthouse').addChild(doc.createNode('lighthouse').setMesh(mesh)));

const pieces = new Map();
function finish(name, color, roughness, metallic = 0, alpha = 1) {
  const material = doc.createMaterial(name)
    .setBaseColorFactor([...new THREE.Color(color).toArray(), alpha])
    .setRoughnessFactor(roughness).setMetallicFactor(metallic);
  if (alpha < 1) material.setAlphaMode('BLEND');
  pieces.set(material, []);
  return material;
}
const plaster = finish('white_limewash', '#FFFFFF', 0.88);
const red = finish('red_daymark', '#B22222', 0.76);
const iron = finish('painted_iron', '#29343D', 0.52, 0.42);
const glass = finish('lantern_glass', '#BBDBDC', 0.19, 0.06, 0.24);
const lightColor = '#FFE9A8';
const optic = finish('fresnel_lens', lightColor, 0.26);
optic.setEmissiveFactor(new THREE.Color(lightColor).toArray()).setExtension('KHR_materials_emissive_strength',
  doc.createExtension(KHRMaterialsEmissiveStrength).createEmissiveStrength().setEmissiveStrength(2));

function part(material, geometry) {
  geometry.deleteAttribute('uv');
  geometry.clearGroups();
  pieces.get(material).push(geometry);
}

const tau = 2 * Math.PI, up = new THREE.Vector3(0, 1, 0);
const polar = (radius, y, angle) => new THREE.Vector3(radius * Math.sin(angle), y, -radius * Math.cos(angle));
function turn(material, profile, sides = 24) {
  const geometry = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides);
  part(material, geometry);
}
function tube(material, a, b, radius, sides = 6) {
  const axis = b.clone().sub(a);
  const geometry = new THREE.CylinderGeometry(radius, radius, axis.length(), sides, 1, true);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, axis.normalize()));
  part(material, geometry.translate(...a.clone().lerp(b, 0.5).toArray()));
}
function boxAt(material, angle, radius, y, width, height, depth, sideways = 0) {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  part(material, geometry.translate(sideways, y, -radius).rotateY(-angle));
}
function surface(material, points, indices, normals) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points).setIndex(indices);
  if (normals) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  else geometry.computeVertexNormals();
  part(material, geometry);
}

// 规格未指定：塔身分成 20 面。门窗在墙面中实际开洞，玻璃和门扇退入洞内。
const faces = 20, halfAngle = Math.PI / faces;
const radiusAt = y => 3.5 - Math.max(0, y) / 24;
const planeRadius = y => radiusAt(y) * Math.cos(halfAngle);
const halfWidth = y => radiusAt(y) * Math.sin(halfAngle);
function onWall(angle, p, inset) {
  return new THREE.Vector3(p.x, p.y, -planeRadius(p.y) + inset).applyAxisAngle(up, -angle);
}
function arch(width, sill, spring) {
  const r = width / 2;
  const outline = [new THREE.Vector2(-r, sill), new THREE.Vector2(r, sill)];
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI * i / 8;
    outline.push(new THREE.Vector2(r * Math.cos(a), spring + r * Math.sin(a)));
  }
  return outline;
}
function faceWithHoles(material, angle, outer, holes, inset = 0, roundWall = false) {
  const indices = THREE.ShapeUtils.triangulateShape(outer, holes).flatMap(([a,b,c]) => [c,b,a]);
  const points = [...outer, ...holes.flat()].map(p => onWall(angle, p, inset));
  const normals = roundWall ? points.flatMap(p =>
    new THREE.Vector3(p.x, Math.hypot(p.x, p.z) / 24, p.z).normalize().toArray()) : undefined;
  surface(material, points, indices, normals);
}
function reveal(material, angle, contour, front, back, inside) {
  const vertices = [], indices = [];
  for (let i = 0; i < contour.length; i++) {
    const a = contour[i], b = contour[(i + 1) % contour.length], j = vertices.length;
    vertices.push(onWall(angle,a,front), onWall(angle,a,back), onWall(angle,b,back), onWall(angle,b,front));
    if (inside) indices.push(j,j+1,j+2, j,j+2,j+3);
    else indices.push(j,j+2,j+1, j,j+3,j+2);
  }
  surface(material, vertices, indices);
}
const openings = [
  { face: 0, sill: 0.10, spring: 2.04, width: 0.87, door: true },
  { face: 18, sill: 4.32, spring: 5.27, width: 0.66 },
  { face: 7, sill: 5.05, spring: 5.97, width: 0.60 },
  { face: 0, sill: 10.74, spring: 11.76, width: 0.66 },
  { face: 11, sill: 12.42, spring: 13.38, width: 0.62 },
  { face: 18, sill: 18.57, spring: 19.58, width: 0.60 },
  { face: 5, sill: 18.94, spring: 19.91, width: 0.60, insetTrim: true },
];
const trimContour = ({ width, sill, spring }) => arch(width + 0.16, sill - 0.055, spring);
function fitOpening(angle, opening) {
  const { width, sill, spring, door } = opening, inset = door ? 0.30 : 0.27;
  const hole = arch(width, sill, spring), surround = trimContour(opening);
  // 规格未指定：上层侧窗的石框退入墙面 24 mm，窗洞的下侧面兼作内窗台。
  const trimDepth = opening.insetTrim ? 0.024 : -0.065;
  faceWithHoles(plaster, angle, surround, [hole], trimDepth);
  if (opening.insetTrim) reveal(plaster, angle, surround, 0, trimDepth, true);
  else reveal(plaster, angle, surround, trimDepth, 0.005, false);
  reveal(plaster, angle, hole, trimDepth, inset, true);
  faceWithHoles(iron, angle, hole, [], inset + 0.025);
  const top = spring + width / 2, middle = (sill + top) / 2;
  if (door) {
    for (const x of [-0.30, 0, 0.30]) boxAt(iron, angle, planeRadius(middle)-inset+0.02, middle-0.16,
      0.04, top-sill-0.51, 0.05, x);
    boxAt(plaster, angle, planeRadius(sill+0.99)-inset+0.065, sill+0.99, 0.13, 0.032, 0.065, 0.24);
  } else {
    faceWithHoles(glass, angle, hole, [], inset);
    const r = planeRadius(middle) - inset + 0.026;
    boxAt(iron, angle, r, middle, 0.043, top - sill, 0.055);
    boxAt(iron, angle, r, middle-0.05, width, 0.048, 0.06);
    if (!opening.insetTrim) boxAt(plaster, angle, planeRadius(sill)+0.035, sill-0.055, width+0.24, 0.11, 0.21);
  }
}

// 红色日标与白色塔面共用相邻边，环带中心分别为 8 m 和 16 m。
const wallTop = 23.03;
for (let side = 0; side < faces; side++) {
  const angle = side * tau / faces, local = openings.filter(o => o.face === side);
  const levels = [-1.5, 0, 0.26, 0.72, 1.40, 3.3, 7, 9, 15, 17, 20.65, 21.80, 22.67, wallTop];
  for (const o of local) levels.push(o.sill-0.09, o.spring+o.width/2+0.15);
  const cuts = levels.filter(y => !local.some(o => y > o.sill-0.09 && y < o.spring+o.width/2+0.15))
    .sort((a,b) => a-b);
  for (let i = 1; i < cuts.length; i++) {
    const lo = cuts[i-1], hi = cuts[i];
    const outer = [[-halfWidth(lo),lo],[halfWidth(lo),lo],[halfWidth(hi),hi],[-halfWidth(hi),hi]]
      .map(([x,y]) => new THREE.Vector2(x,y));
    const holes = local.filter(o => o.sill>lo && o.spring+o.width/2<hi)
      .map(o => o.insetTrim ? trimContour(o) : arch(o.width,o.sill,o.spring));
    const daymark = (lo >= 7 && hi <= 9) || (lo >= 15 && hi <= 17);
    faceWithHoles(daymark ? red : plaster, angle, outer, holes, 0, true);
  }
  for (const o of local) fitOpening(angle, o);
}
// Cap the buried tip; a virtual ground plane is used only by the AO baker below.
const foundation = new THREE.CircleGeometry(3.5, faces, halfAngle).rotateX(Math.PI / 2);
part(plaster, foundation.translate(0,-1.5,0));

// 托檐和环形走廊。白色塔身在灯室底部收成六段石垛，顶缘在 y=24、半径约 2.5 m。
turn(plaster, [[2.52,21.56],[2.68,21.58],[2.72,21.71],[2.77,21.75],[2.80,21.93],
  [3.02,22.14],[3.33,22.30],[3.43,22.42],[3.43,22.58],[3.36,22.63],[2.95,22.63],[2.48,22.63]], 32);
turn(iron, [[3.43,22.41],[3.46,22.43],[3.46,22.48],[3.43,22.49]], 32);
for (const y of [23.14,23.66]) {
  const rail = new THREE.TorusGeometry(3.24, y > 23.2 ? 0.055 : 0.038, 6, 32);
  part(iron, rail.rotateX(Math.PI/2).translate(0,y,0));
}
for (let i = 0; i < 16; i++) {
  const a = i*tau/16;
  tube(iron, polar(3.24,22.63,a), polar(3.24,23.66,a), 0.046, 8);
  boxAt(iron,a,3.24,22.67,0.18,0.08,0.18);
}
turn(iron, [[2.55,22.88],[2.58,22.91],[2.58,23.01],[2.48,23.09],[2.20,23.09],[0,23.09]]);
const paneCount = 12, glazingRadius = 2.40;
for (let i = 0; i < paneCount; i++) {
  const a = i*tau/paneCount, b = (i+1)*tau/paneCount;
  if (i % 2 === 0) {
    // A raked face continues the taper of the shaft while leaving the optic visible between piers.
    const pier = new THREE.CylinderGeometry(0.19,0.25,24-23.03,4,1,false,Math.PI/4);
    const center = polar(2.50-0.19*Math.SQRT1_2,(24+23.03)/2,a);
    part(plaster, pier.rotateY(-a).translate(...center.toArray()));
  }
  boxAt(iron, a, glazingRadius, (23.04+25.36)/2, 0.095, 25.36-23.04, 0.105);
  surface(glass, [polar(glazingRadius,23.08,a),polar(glazingRadius,25.35,a),
    polar(glazingRadius,25.35,b),polar(glazingRadius,23.08,b)], [0,1,2,0,2,3]);
}
turn(iron, [[0.40,23.08],[0.47,23.14],[0.34,23.23],[0.31,23.31],[0.69,23.36],[0.69,23.42]]);
// 规格未指定：灯芯做成带同心棱纹的鼓形菲涅尔透镜，中心 y=24 m，不加场景光源。
turn(optic, [[0,23.39],[0.56,23.39],[0.65,23.47],[0.57,23.50],[0.70,23.61],[0.62,23.65],
  [0.76,23.76],[0.68,23.80],[0.78,23.91],[0.79,24.06],[0.67,24.19],[0.76,24.23],
  [0.62,24.35],[0.71,24.39],[0.56,24.50],[0.64,24.54],[0.54,24.61],[0,24.61]], 20);
turn(iron, [[0.56,24.60],[0.62,24.63],[0.48,24.70],[0.26,24.73],[0.13,24.83],[0,24.83]], 16);

// Dark metal dome, rolled eaves and a ventilator. The roof seams follow the curve of the dome.
const dome = [[2.68,25.55],[2.48,25.95],[2.07,26.43],[1.49,26.86],[0.87,27.10],[0.22,27.23]];
turn(iron, [[0,25.33],[2.46,25.33],[2.64,25.29],[2.78,25.31],[2.81,25.39],[2.79,25.46],
  ...dome,[0,27.23]], 24);
for (let i=0; i<8; i++) {
  const a = i*tau/8;
  for (let j=1; j<dome.length; j++) {
    const [r0,y0] = dome[j-1], [r1,y1] = dome[j];
    tube(iron, polar(r0,y0+0.018,a), polar(r1,y1+0.018,a), 0.032, 5);
  }
}
turn(iron, [[0.22,27.18],[0.25,27.22],[0.25,27.28],[0.16,27.31],[0.16,27.47],
  [0.23,27.48],[0.23,27.52],[0.09,27.62],[0,27.71]], 12);

// 规格未指定：用 64 条余弦加权半球射线烘焙 2.4 m 内的局部遮蔽；地面参与遮蔽但不导出。
function makeBaker() {
  const range = 2.4, count = 64;
  const directions = Array.from({length:count}, (_,i) => {
    const r = Math.sqrt((i+0.5)/count), a = i*Math.PI*(3-Math.sqrt(5));
    return new THREE.Vector3(r*Math.cos(a),Math.sqrt(1-r*r),r*Math.sin(a));
  });
  const opaque = [], doubleSided = new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  for (const [material, parts] of pieces) {
    if (material === glass || material === optic) continue;
    for (const geometry of parts) {
      geometry.computeBoundingBox();
      opaque.push(new THREE.Mesh(geometry, doubleSided));
    }
  }
  const ray = new THREE.Raycaster(), rotation = new THREE.Quaternion();
  ray.near = 0.002;
  const p = new THREE.Vector3(), n = new THREE.Vector3(), hits = [], cache = new Map();
  function shadePoint() {
    if (p.y < 0) return 141; // first normalized byte at or above the 55% floor
    ray.ray.origin.copy(p).addScaledVector(n,0.004);
    const nearby = opaque.filter(o => o.geometry.boundingBox.distanceToPoint(ray.ray.origin) <= range);
    rotation.setFromUnitVectors(up,n);
    let occlusion = 0;
    for (const direction of directions) {
      const d = ray.ray.direction.copy(direction).applyQuaternion(rotation);
      ray.far = d.y < 0 ? Math.min(range,Math.max(0,-ray.ray.origin.y/d.y)) : range;
      ray.intersectObjects(nearby,false,hits);
      const distance = hits.length ? hits[0].distance : ray.far;
      occlusion += 1 - (distance/range)**2;
      hits.length = 0;
    }
    const shade = 1 - Math.max(0,occlusion/count - 0.035);
    return Math.ceil(255*THREE.MathUtils.clamp(shade,0.55,1));
  }
  return (geometry, material) => {
    const positions = geometry.getAttribute('position'), normals = geometry.getAttribute('normal');
    const colors = new Uint8Array(3*positions.count);
    if (material === optic) return colors.fill(255);
    for (let i=0; i<positions.count; i++) {
      p.fromBufferAttribute(positions,i);
      n.fromBufferAttribute(normals,i).normalize();
      const key = [...p.toArray(),...n.toArray()].join(',');
      if (!cache.has(key)) cache.set(key,shadePoint());
      colors.fill(cache.get(key),3*i,3*i+3);
    }
    return colors;
  };
}

const bake = makeBaker();
let triangles = 0;
for (const [material, parts] of pieces) {
  const geometry = mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g));
  const position = geometry.getAttribute('position');
  triangles += position.count/3;
  const primitive = doc.createPrimitive().setMaterial(material);
  for (const [name, semantic] of [['position','POSITION'],['normal','NORMAL']]) {
    primitive.setAttribute(semantic, doc.createAccessor().setBuffer(buffer).setType('VEC3')
      .setArray(geometry.getAttribute(name).array));
  }
  primitive.setAttribute('COLOR_0', doc.createAccessor().setBuffer(buffer).setType('VEC3')
    .setArray(bake(geometry,material)).setNormalized(true));
  mesh.addPrimitive(primitive);
}
if (triangles>8000 || pieces.size>5) throw new Error('Lighthouse exceeds geometry or material budget');
await mkdir(dirname(output), {recursive:true});
const stage = await mkdtemp(join(dirname(output),'.lighthouse-'));
try {
  const raw = join(stage,'source.glb'), packed = join(stage,'packed.glb');
  await new NodeIO().registerExtensions([KHRMaterialsEmissiveStrength]).write(raw,doc);
  execFileSync(process.execPath,[join(root,'scripts/optimize-assets.mjs'),raw,packed,'--precise-positions'],{stdio:'inherit'});
  const bytes = (await stat(packed)).size;
  if (bytes>200_000) throw new Error('Lighthouse exceeds the 200 KB asset budget');
  await rename(packed,output);
  console.log(output+' ('+triangles+' source triangles, '+pieces.size+' materials, '+bytes+' bytes)');
} finally {
  await rm(stage,{recursive:true,force:true});
}
