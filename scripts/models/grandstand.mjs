import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('grandstand');
doc.getRoot().setDefaultScene(scene);
const mesh = doc.createMesh('grandstand');
const model = doc.createNode('grandstand').setMesh(mesh);
scene.addChild(model);

const finishes = new Map();
function finish(name, color, roughness, metalness = 0) {
  const material = doc.createMaterial(name)
    .setBaseColorFactor([...new THREE.Color(color).toArray(), 1])
    .setRoughnessFactor(roughness).setMetallicFactor(metalness);
  finishes.set(material, []);
  return material;
}
const concrete = finish('precast_concrete', '#8A8F96', 0.93);
const orange = finish('apex_orange', '#FF4D2E', 0.47);
const charcoal = finish('charcoal_seats', '#3A3F46', 0.48);
const steel = finish('coated_steel', '#333C46', 0.58, 0.38);
const silver = finish('satin_aluminium', '#DFE4E3', 0.48, 0.36);

function part(material, geometry) {
  // Bake every piece in metres into one primitive per finish, including all seats.
  geometry.deleteAttribute('uv');
  const triangles = geometry.index ? geometry.toNonIndexed() : geometry;
  triangles.clearGroups();
  finishes.get(material).push(triangles);
}

function box(material, size, center, pitch = 0) {
  const geometry = new THREE.BoxGeometry(...size);
  geometry.rotateX(pitch).translate(...center);
  part(material, geometry);
}

function tube(material, start, end, radius) {
  const a = new THREE.Vector3(...start), b = new THREE.Vector3(...end);
  const direction = b.clone().sub(a);
  const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), 6);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), direction.normalize()));
  geometry.translate(...a.lerp(b, 0.5).toArray());
  part(material, geometry);
}

// 规格未指定：两块座区各有 13 座，中间和侧面通道每级座席分四个踏步。
const rows = 6, tierDepth = 1.5, rise = 0.72, apron = 0.20, firstZ = -4.55;
const banks = [[-12.75, -0.85], [0.85, 12.75]];
const aisles = [[-14.35, -12.75], [-0.85, 0.85], [12.75, 14.35]];
function steppedSection(x0, x1, subdivisions, edgeHeight = 0) {
  const outline = new THREE.Shape();
  outline.moveTo(firstZ, apron);
  for (let i = 0; i < rows * subdivisions; i++) {
    const z = firstZ + i * tierDepth / subdivisions;
    const top = apron + (i + 1) * rise / subdivisions + edgeHeight;
    outline.lineTo(z, top);
    outline.lineTo(z + tierDepth / subdivisions, top);
  }
  outline.lineTo(firstZ + rows * tierDepth, apron);
  outline.closePath();
  const section = new THREE.ExtrudeGeometry(outline, { depth: x1 - x0, bevelEnabled: false });
  section.rotateY(-Math.PI / 2).translate(x1, 0, 0);
  part(concrete, section);
}
box(concrete, [29.4, apron, 11.4], [0, apron / 2, 0]);
for (const [a, b] of banks) steppedSection(a, b, 1);
for (const [a, b] of aisles) {
  steppedSection(a, b, 4);
  // A light nosing at each seat level makes the stairs visible from the circuit.
  for (let row = 0; row < rows; row++) {
    const top = apron + (row + 1) * rise;
    const z = firstZ + (row + 0.75) * tierDepth;
    box(silver, [b - a - 0.12, 0.016, 0.085], [(a + b) / 2, top + 0.008, z + 0.06]);
  }
}
for (const [a, b] of [[-14.68, -14.35], [14.35, 14.68]]) steppedSection(a, b, 1, 0.42);
const rearTop = apron + rows * rise;
box(concrete, [29.36, rearTop + 0.35 - apron, 0.32], [0, (apron + rearTop + 0.35) / 2, 4.61]);

// One closed moulded bucket: rounded shoulders, a dished pan and a raked back.
// Each section has four points across the visible surface and two on its underside.
function bucketSeat() {
  const points = [], indices = [];
  const profile = [
    // z, height, half-width, raised sides, skin offset in z/y
    [-0.34, 0.34, 0.27, 0.035, 0, -0.050],
    [-0.23, 0.37, 0.34, 0.065, 0, -0.055],
    [0.07, 0.33, 0.34, 0.075, 0.025, -0.055],
    [0.16, 0.38, 0.32, 0.095, 0.050, -0.030],
    [0.24, 0.72, 0.34, 0.055, 0.050, 0],
    [0.28, 0.82, 0.285, 0.016, 0.042, -0.015],
  ];
  for (const [z, y, w, lip, dz, dy] of profile) {
    for (const u of [-1, -0.52, 0.52, 1]) points.push(u * w, y + (Math.abs(u) === 1 ? lip : 0), z);
    points.push(-w, y + dy, z + dz, w, y + dy, z + dz);
  }
  function quad(a, b, c, d) { indices.push(a, b, c, a, c, d); }
  for (let row = 0; row < profile.length - 1; row++) {
    const a = row * 6, b = a + 6;
    for (let i = 0; i < 3; i++) quad(a+i, b+i, b+i+1, a+i+1);
    quad(a+4, a+5, b+5, b+4);
    quad(a, a+4, b+4, b);
    quad(a+3, b+3, b+5, a+5);
  }
  // End caps follow the crowned lip without crossing the seat pan.
  for (const [row, reverse] of [[0, false], [profile.length - 1, true]]) {
    const s = row * 6;
    for (const face of [[0,1,4], [1,2,4], [2,5,4], [2,3,5]]) {
      if (reverse) face.reverse();
      indices.push(...face.map(i => s+i));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
const seat = bucketSeat();
for (let row = 0; row < rows; row++) {
  const y = apron + (row + 1) * rise, z = firstZ + (row + 0.52) * tierDepth;
  for (const [a, b] of banks) {
    box(steel, [b - a - 0.40, 0.12, 0.20], [(a + b) / 2, y + 0.265, z]);
    for (const fraction of [0.10, 0.50, 0.90]) {
      box(steel, [0.12, 0.22, 0.20], [a + fraction * (b-a), y + 0.11, z]);
    }
    for (let col = 0; col < 13; col++) {
      const x = a + (col + 0.5) * (b - a) / 13;
      part(row % 2 === 0 ? orange : charcoal, seat.clone().translate(x, y, z));
    }
    if (row === 0) {
      const front = -5.46;
      for (let i = 0; i <= 5; i++) {
        const x = a + (b - a) * i / 5;
        tube(silver, [x, apron, front], [x, apron + 1.02, front], 0.046);
      }
      for (const h of [0.46, 1.02]) tube(silver, [a, apron + h, front], [b, apron + h, front], 0.048);
    }
  }
}
for (const x of [-13.91, 0, 13.91]) {
  for (const step of [0, 6, 12, 18, 23]) {
    const z = firstZ + (step + 0.5) * tierDepth / 4, y = apron + (step + 1) * rise / 4;
    tube(silver, [x,y,z], [x,y+0.88,z], 0.041);
  }
  tube(silver, [x,apron+rise/4+0.88,firstZ+tierDepth/8],
    [x,rearTop+0.88,firstZ+rows*tierDepth-tierDepth/8], 0.048);
}

// 规格未指定：挑篷从后方四个支点向前伸出，前缘较低，前排视线保持开阔。
const roofPitch = 0.065;
const roofY = z => 8.05 + roofPitch * z;
box(steel, [29.8, 0.24, 11.5], [0, roofY(0), 0], -Math.atan(roofPitch));
for (const x of [-13.6, -4.55, 4.55, 13.6]) {
  box(steel, [0.36, roofY(4.96)-apron, 0.42], [x,(apron+roofY(4.96))/2,4.96]);
  const top = z => roofY(z) - 0.14;
  const bottom = z => top(z) - (0.39 + 0.055 * (z + 5.5));
  tube(silver, [x,bottom(-5.5),-5.5], [x,bottom(4.96),4.96], 0.075);
  for (let i=0; i<6; i++) {
    const a = -5.5 + 10.46 * i/6, b = -5.5 + 10.46 * (i+1)/6;
    tube(steel, [x,bottom(a),a], [x,top((a+b)/2),(a+b)/2], 0.055);
    tube(steel, [x,top((a+b)/2),(a+b)/2], [x,bottom(b),b], 0.055);
  }
}
for (const z of [-5.48, -0.25, 4.96]) {
  box(steel, [29.45, 0.19, 0.17], [0, roofY(z)-0.20, z]);
}

// The front fascia and its vector lettering travel in the GLB without fonts or textures.
const signZ = -5.80, signY = roofY(signZ);
box(steel, [29.8, 0.45, 0.16], [0, signY-0.03, signZ]);
box(orange, [29.8, 0.085, 0.03], [0, signY-0.20, signZ-0.09]);
box(steel, [9.4, 1.10, 0.13], [0, signY-0.27, signZ-0.07]);
const glyphs = {
  A: [[[0,0],[0.34,1],[0.59,1],[0.93,0],[0.72,0],[0.63,0.27],[0.29,0.27],[0.20,0]],
      [[0.35,0.45],[0.57,0.45],[0.46,0.80]]],
  P: [[[0,0],[0,1],[0.57,1],[0.77,0.83],[0.77,0.54],[0.59,0.38],[0.20,0.38],[0.20,0]],
      [[0.20,0.56],[0.53,0.56],[0.58,0.61],[0.58,0.76],[0.52,0.82],[0.20,0.82]]],
  E: [[[0,0],[0,1],[0.72,1],[0.72,0.82],[0.20,0.82],[0.20,0.59],[0.63,0.59],[0.63,0.42],[0.20,0.42],[0.20,0.18],[0.72,0.18],[0.72,0]]],
  X: [[[0,0],[0.31,0.51],[0.02,1],[0.25,1],[0.44,0.67],[0.64,1],[0.87,1],[0.56,0.51],[0.87,0],[0.63,0],[0.43,0.35],[0.22,0]]],
  L: [[[0,0],[0,1],[0.20,1],[0.20,0.18],[0.70,0.18],[0.70,0]]],
  I: [[[0,0],[0,1],[0.20,1],[0.20,0]]],
  N: [[[0,0],[0,1],[0.22,1],[0.64,0.34],[0.64,1],[0.84,1],[0.84,0],[0.63,0],[0.20,0.67],[0.20,0]]],
};
const lettering = [];
let pen = 0;
for (const letter of 'APEX LINE') {
  if (letter === ' ') { pen += 0.40; continue; }
  const [outer, ...holes] = glyphs[letter].map(poly => poly.map(([x,y]) => new THREE.Vector2(pen+x+0.14*y, y)));
  const outline = new THREE.Shape(outer);
  outline.holes = holes.map(points => new THREE.Path(points));
  lettering.push(new THREE.ShapeGeometry(outline));
  pen += Math.max(...glyphs[letter][0].map(([x]) => x)) + 0.17;
}
for (const letter of lettering) {
  letter.translate(-pen/2,-0.5,0).scale(1.08,0.79,1).rotateY(Math.PI);
  part(silver, letter.translate(0,signY-0.27,signZ-0.146));
}

// 规格未指定：沿顶点法线的余弦加权半球采 64 条射线，12 m 外的遮挡不参与烘焙。
function makeOcclusionBaker() {
  const radius = 12, sampleCount = 64;
  const directions = Array.from({ length: sampleCount }, (_, i) => {
    const r = Math.sqrt((i + 0.5) / sampleCount);
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    return new THREE.Vector3(r * Math.cos(angle), Math.sqrt(1 - r * r), r * Math.sin(angle));
  });
  const blockers = [];
  const doubleSided = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for (const pieces of finishes.values()) {
    for (const piece of pieces) {
      piece.computeBoundingBox();
      blockers.push(new THREE.Mesh(piece, doubleSided));
    }
  }
  const raycaster = new THREE.Raycaster();
  raycaster.near = 0.001;
  raycaster.far = radius;
  const up = new THREE.Vector3(0, 1, 0), rotation = new THREE.Quaternion();
  const position = new THREE.Vector3(), normal = new THREE.Vector3();
  const hits = [], cache = new Map();
  return geometry => {
    const positions = geometry.getAttribute('position'), normals = geometry.getAttribute('normal');
    const colors = new Uint8Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      position.fromBufferAttribute(positions, i);
      normal.fromBufferAttribute(normals, i).normalize();
      const key = [...position.toArray(), ...normal.toArray()].join(',');
      let shade = cache.get(key);
      if (shade === undefined) {
        rotation.setFromUnitVectors(up, normal);
        raycaster.ray.origin.copy(position).addScaledVector(normal, 0.003);
        const nearby = blockers.filter(blocker =>
          blocker.geometry.boundingBox.distanceToPoint(raycaster.ray.origin) <= radius);
        let blocked = 0;
        for (const direction of directions) {
          raycaster.ray.direction.copy(direction).applyQuaternion(rotation);
          raycaster.intersectObjects(nearby, false, hits);
          if (hits.length) blocked += 1 - (hits[0].distance / radius) ** 2;
          hits.length = 0;
        }
        // Round up so even the 8-bit packed colour preserves the 55% floor.
        shade = Math.ceil(255 * Math.max(0.55, 1 - 0.8 * blocked / sampleCount));
        cache.set(key, shade);
      }
      colors.fill(shade, 3 * i, 3 * i + 3);
    }
    return colors;
  };
}

const bounds = new THREE.Box3();
const bakeOcclusion = makeOcclusionBaker();
for (const [material, pieces] of finishes) {
  const geometry = mergeGeometries(pieces);
  geometry.computeBoundingBox();
  bounds.union(geometry.boundingBox);
  const primitive = doc.createPrimitive().setMaterial(material);
  for (const [attr, semantic] of [['position','POSITION'], ['normal','NORMAL']]) {
    primitive.setAttribute(semantic, doc.createAccessor().setBuffer(buffer).setType('VEC3')
      .setArray(geometry.getAttribute(attr).array));
  }
  primitive.setAttribute('COLOR_0', doc.createAccessor().setBuffer(buffer).setType('VEC3')
    .setArray(bakeOcclusion(geometry)).setNormalized(true));
  mesh.addPrimitive(primitive);
}
// Centre the footprint and seat the decoded plinth on y=0. Meshopt maps each
// position component to signed 16-bit coordinates spanning the longest axis.
const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
const step = Math.max(size.x, size.y, size.z) / (2 * 32767);
const decodedFloor = center.y + Math.round((bounds.min.y - center.y) / step) * step;
model.setTranslation([-center.x, -decodedFloor, -center.z]);
const dir = join(root, 'public/assets/scenery');
await mkdir(dir, {recursive: true});
const stage = await mkdtemp(join(dir, '.grandstand-'));
try {
  const raw = join(stage, 'source.glb'), packed = join(stage, 'grandstand.glb');
  await new NodeIO().write(raw, doc);
  execFileSync(process.execPath, [join(root,'scripts/optimize-assets.mjs'),raw,packed,'--precise-positions'], {stdio:'inherit'});
  const file = join(dir, 'grandstand.glb');
  await rename(packed, file);
  console.log('public/assets/scenery/grandstand.glb (' + (await stat(file)).size + ' bytes)');
} finally {
  await rm(stage, {recursive:true, force:true});
}
