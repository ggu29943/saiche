import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';
import * as THREE from 'three';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const destination = resolve(process.argv[2] ?? join(root, 'public/assets/scenery/start_gantry.glb'));
const doc = new Document();
const buffer = doc.createBuffer();
const mesh = doc.createMesh('start_gantry');
doc.getRoot().setDefaultScene(doc.createScene('start_gantry')
  .addChild(doc.createNode('start_gantry').setMesh(mesh)));

const pieces = new Map();
function finish(name, color, roughness, metalness) {
  const material = doc.createMaterial(name)
    .setBaseColorFactor([...new THREE.Color(color).toArray(), 1])
    .setMetallicFactor(metalness).setRoughnessFactor(roughness);
  pieces.set(material, []);
  return material;
}
const frame = finish('powder_coated_frame', '#1C1C1E', 0.66, 0.36);
const metal = finish('galvanized_bracing', '#66717A', 0.5, 0.50);
const white = finish('white_lettering', '#FFFFFF', 0.67, 0);
const lens = finish('unlit_red_lenses', '#642629', 0.34, 0.09);

function part(material, geometry) {
  geometry.deleteAttribute('uv');
  geometry.clearGroups();
  pieces.get(material).push(geometry.index ? geometry.toNonIndexed() : geometry);
}

function box(material, x, y, z, width, height, depth) {
  part(material, new THREE.BoxGeometry(width, height, depth).translate(x, y, z));
}

const up = new THREE.Vector3(0, 1, 0);
function tube(material, from, to, radius, sides = 6) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
  const direction = b.clone().sub(a);
  const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), sides);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, direction.normalize()));
  part(material, geometry.translate(...a.lerp(b, 0.5).toArray()));
}

// 规格未指定：以柱脚内侧为 ±8 m 定位面，柱身和地脚向赛道外展开，保留 16 m 净宽。
const towerX = 8.46, frontZ = -0.50, backZ = 0.50;
// 柱脚每侧留 0.5 mm 的压缩量化余量，16 位解码后内侧净宽仍至少 16 m。
const footWidth = 0.919;
const tiers = [1.20, 2.56, 3.92, 5.28, 6.49, 7.58];
for (const side of [-1, 1]) {
  const x = side * towerX, inner = x - side * 0.33, outer = x + side * 0.33;
  box(frame, x, -0.12, 0, footWidth, 0.76, 1.24);
  box(metal, x, 0.29, 0, footWidth, 0.06, 1.24);
  box(frame, x, 0.78, 0, 0.80, 0.92, 1.09);
  box(metal, x, 1.215, 0, 0.84, 0.07, 1.14);
  for (const tx of [inner, outer]) {
    for (const z of [frontZ, backZ]) {
      box(frame, tx, (1.20 + 7.62) / 2, z, 0.125, 7.62 - 1.20, 0.125);
    }
  }
  for (let i = 1; i < tiers.length; i++) {
    const bottom = tiers[i - 1], top = tiers[i];
    const [a, b] = i % 2 ? [inner, outer] : [outer, inner];
    for (const z of [frontZ, backZ]) {
      tube(metal, [a, bottom, z], [b, top, z], 0.051);
      box(frame, x, top, z, 0.78, 0.10, 0.10);
    }
    for (const tx of [inner, outer]) {
      tube(metal, [tx, bottom, i % 2 ? frontZ : backZ],
        [tx, top, i % 2 ? backZ : frontZ], 0.047);
      box(frame, tx, top, 0, 0.10, 0.10, 1.06);
    }
  }
}

// 两条纵深桁架和顶部横撑组成箱梁，正反面中央各留出同一块标牌的可读面。
const bottomChord = 5.96, topChord = 7.58, bays = 12;
for (const z of [frontZ, backZ]) {
  for (const y of [bottomChord, topChord]) {
    box(frame, 0, y, z, 2 * towerX, 0.19, 0.16);
  }
  for (let i = 0; i < bays; i++) {
    const a = -towerX + i * 2 * towerX / bays, b = a + 2 * towerX / bays;
    tube(metal, [a, i % 2 ? topChord : bottomChord, z],
      [b, i % 2 ? bottomChord : topChord, z], 0.075, 8);
    if (i > 0 && i % 2 === 0) box(frame, a, (topChord + bottomChord) / 2, z, 0.08, topChord - bottomChord, 0.10);
  }
}
for (let i = 0; i <= bays; i++) {
  const x = towerX * (2 * i / bays - 1);
  box(frame, x, topChord, 0, 0.12, 0.10, 1.0);
  if (i < bays) tube(metal, [x, topChord, i % 2 ? backZ : frontZ],
    [x + 2 * towerX / bays, topChord, i % 2 ? frontZ : backZ], 0.039);
}

const signY = 6.89, signWidth = 8.52;
box(frame, 0, signY, 0, signWidth, 1.18, 1.19);
for (const z of [-0.602, 0.602]) {
  for (const y of [signY - 0.55, signY + 0.55]) box(metal, 0, y, z, signWidth, 0.035, 0.035);
}

// 规格未指定：沿用 Three.js 随包的矢量字形，导出时烘成三角面，两面都从各自迎面方向可读。
const fontDir = new URL('../examples/fonts/', import.meta.resolve('three'));
const font = new FontLoader().parse(JSON.parse(await readFile(new URL('helvetiker_bold.typeface.json', fontDir), 'utf8')));
const letters = new THREE.ShapeGeometry(font.generateShapes('APEX LINE', 1), 3);
letters.applyMatrix4(new THREE.Matrix4().makeShear(0, 0, 0.14, 0, 0, 0));
letters.center();
letters.computeBoundingBox();
const textSize = letters.boundingBox.getSize(new THREE.Vector3());
letters.scale(6.20 / textSize.x, 0.76 / textSize.y, 1);
part(white, letters.clone().rotateY(Math.PI).translate(0, signY, -0.62));
part(white, letters.translate(0, signY, 0.62));
mesh.setExtras({ letteringLicense: await readFile(new URL('LICENSE', fontDir), 'utf8') });

// 规格未指定：五个不发光的深红透镜装在驾驶员一侧，灯体、压圈和遮光檐全部高于净空线。
for (let i = -2; i <= 2; i++) {
  const x = i * 0.79, y = 5.83;
  box(frame, x, 6.17, -0.53, 0.17, 0.34, 0.26);
  box(frame, x, y, -0.60, 0.68, 0.65, 0.45);
  tube(metal, [x, y, -0.819], [x, y, -0.857], 0.253, 20);
  tube(lens, [x, y, -0.85], [x, y, -0.874], 0.213, 20);
  box(frame, x, y + 0.289, -0.86, 0.62, 0.048, 0.30);
}

for (const [material, parts] of pieces) {
  const geometry = mergeGeometries(parts);
  const primitive = doc.createPrimitive().setMaterial(material);
  for (const [attribute, semantic] of [['position', 'POSITION'], ['normal', 'NORMAL']]) {
    primitive.setAttribute(semantic, doc.createAccessor().setBuffer(buffer).setType('VEC3')
      .setArray(geometry.getAttribute(attribute).array));
  }
  mesh.addPrimitive(primitive);
}
await mkdir(dirname(destination), { recursive: true });
const stage = await mkdtemp(join(dirname(destination), '.start-gantry-'));
try {
  const raw = join(stage, 'source.glb'), packed = join(stage, 'packed.glb');
  await new NodeIO().write(raw, doc);
  execFileSync(process.execPath, [join(root, 'scripts/optimize-assets.mjs'), raw, packed, '--precise-positions'], { stdio: 'inherit' });
  await rename(packed, destination);
  console.log(destination + ' (' + (await stat(destination)).size + ' bytes)');
} finally {
  await rm(stage, { recursive: true, force: true });
}
