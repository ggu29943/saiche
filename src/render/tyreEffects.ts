import * as THREE from 'three';
import { PHYSICS_DT } from '@/config/constants';
import { slideAngle, tyreSlide } from '@/game/tyreSlide';
import { smoothstep } from '@/math/scalar';
import type { WheelState } from '@/physics/types';
import type { Vehicle } from '@/physics/vehicle';

// 在加载赛道时生成一次。烟团使用带多尺度扰动的软边，胎痕左右收淡并留两道胎纹。
function texture(smoke: boolean) {
  const size = 64, bytes = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + .5) / size * 2 - 1, v = (y + .5) / size * 2 - 1;
    const noise = Math.sin(9 * u + 4 * v) * Math.cos(8 * v - 3 * u)
      + .5 * Math.sin(17 * v + 13 * u) * Math.cos(19 * u) + .25 * Math.sin(39 * u - 34 * v);
    const alpha = smoke ? (1 - smoothstep(.04, .94, Math.hypot(u, v) + noise * .1)) * (.76 + .16 * noise)
      : (1 - smoothstep(.72, 1, Math.abs(u))) * (Math.abs(Math.abs(u) - .36) < .06 ? .45 : 1);
    bytes.set([255, 255, 255, Math.round(255 * alpha)], (y * size + x) * 4);
  }
  const map = new THREE.DataTexture(bytes, size, size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// 两种效果各一批。顶点颜色的第四个分量是透明度，无需逐粒切换材质。
function batch(capacity: number, smoke: boolean) {
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(capacity * 12), 3).setUsage(THREE.DynamicDrawUsage);
  const color = new THREE.BufferAttribute(new Float32Array(capacity * 16).fill(1), 4).setUsage(THREE.DynamicDrawUsage);
  const uv = new Float32Array(capacity * 8), indices = new Uint16Array(capacity * 6);
  for (let i = 0; i < capacity; i++) {
    const k = i * 4;
    uv.set([0,0, 1,0, 0,1, 1,1], i * 8);
    indices.set([k,k+1,k+2, k+2,k+1,k+3], i * 6);
  }
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', color);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setDrawRange(0, 0);
  const material = new THREE.MeshBasicMaterial({
    map: texture(smoke), color: smoke ? 0xd9dce0 : 0x121115, transparent: true, vertexColors: true,
    depthWrite: false, side: THREE.DoubleSide, polygonOffset: !smoke, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  material.forceSinglePass = true;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = smoke ? 'tyre-smoke' : 'tyre-marks';
  mesh.renderOrder = smoke ? 2 : 1;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return {
    mesh, position, color,
    finish(count: number) {
      mesh.visible = count > 0;
      geometry.setDrawRange(0, count * 6);
      if (!count) return;
      // GPU 忙时可能跳过一帧，不能让未消费的上传范围不断累加。
      for (const attribute of [position, color]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * 4 * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    },
  };
}

const trail = () => ({ left: new THREE.Vector3(), right: new THREE.Vector3(), strength: 0 });

export class TyreEffects {
  private readonly rear = [0, 1].map(() => ({ ...trail(), connected: false, nextPuff: 0 }));
  private readonly puffs = Array.from({ length: 96 }, () => ({
    origin: new THREE.Vector3(), born: -Infinity, strength: 0, spin: 0,
  }));
  private readonly strips = Array.from({ length: 768 }, () => ({ from: trail(), to: trail(), born: -Infinity }));
  private readonly smoke = batch(this.puffs.length, true);
  private readonly marks = batch(this.strips.length, false);
  private readonly center = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private time = 0;
  private puff = 0;
  private strip = 0;
  private lastPuff = -Infinity;
  private lastStrip = -Infinity;

  constructor(scene: THREE.Scene) {
    scene.add(this.marks.mesh, this.smoke.mesh);
  }

  reset() {
    for (const wheel of this.rear) { wheel.connected = false; wheel.nextPuff = 0; }
    for (const puff of this.puffs) puff.born = -Infinity;
    for (const strip of this.strips) strip.born = -Infinity;
    this.smoke.finish(0);
    this.marks.finish(0);
    this.lastPuff = this.lastStrip = -Infinity;
  }

  // 发射与接地点取样走物理时钟，跳过绘制不会把弯道上的胎痕拉直，暂停时烟也暂停。
  step(car: Vehicle) {
    this.time += PHYSICS_DT;
    const angle = slideAngle(car);
    for (let i = 0; i < 2; i++) {
      const wheel = car.wheels[i + 2];
      const strength = tyreSlide(wheel, car.cfg.mass, angle);
      const track = this.rear[i];
      if (strength > .015 && this.time >= track.nextPuff) {
        const p = this.puffs[this.puff++ % this.puffs.length];
        p.origin.fromArray(wheel.contactPoint);
        p.spin = this.puff * 2.4;
        p.strength = strength;
        p.born = this.lastPuff = this.time;
        track.nextPuff = this.time + 1 / (12 + 28 * strength);
      }
      if (angle <= 20 || strength < .05) track.connected = false;
      else this.mark(wheel, track, strength * smoothstep(20, 26, angle));
    }
  }

  private mark(wheel: WheelState, track: typeof this.rear[number], strength: number) {
    const point = this.center.fromArray(wheel.contactPoint);
    point.addScaledVector(this.up.fromArray(wheel.normal), .012);
    const width = this.side.fromArray(wheel.l).multiplyScalar(.13);
    if (track.connected) {
      const distanceSq = this.up.addVectors(track.left, track.right).multiplyScalar(.5).distanceToSquared(point);
      if (distanceSq < .4 ** 2) return;
      if (distanceSq < 2 ** 2) {
        const strip = this.strips[this.strip++ % this.strips.length];
        strip.from.left.copy(track.left);
        strip.from.right.copy(track.right);
        strip.from.strength = track.strength;
        strip.to.left.copy(point).add(width);
        strip.to.right.copy(point).sub(width);
        strip.to.strength = strength;
        strip.born = this.lastStrip = this.time;
      }
    }
    track.left.copy(point).add(width);
    track.right.copy(point).sub(width);
    track.strength = strength;
    track.connected = true;
  }

  draw(camera: THREE.Camera) {
    if (this.time - this.lastStrip < 6 || this.marks.mesh.visible) {
      const { position, color } = this.marks;
      let count = 0;
      for (const strip of this.strips) {
        const age = this.time - strip.born;
        if (age >= 6) continue;
        const fade = .87 * (1 - smoothstep(4, 6, age));
        for (let j = 0; j < 4; j++) {
          const end = j < 2 ? strip.from : strip.to;
          const v = j % 2 ? end.right : end.left;
          position.setXYZ(count * 4 + j, v.x, v.y, v.z);
          color.setW(count * 4 + j, end.strength * fade);
        }
        count++;
      }
      this.marks.finish(count);
    }
    if (this.time - this.lastPuff >= 1.15 && !this.smoke.mesh.visible) return;
    const { position, color } = this.smoke;
    let count = 0;
    for (const p of this.puffs) {
      const age = this.time - p.born;
      if (age >= 1.15) continue;
      // 横向铺开、底边贴地。旋转纹理时保持烟团高度，避免路面切出一道道横线。
      const a = p.spin + age * .8;
      const r = .32 + (.85 + .72 * p.strength) * Math.sqrt(age);
      const h = .21 + (.52 + .26 * p.strength) * Math.sqrt(age);
      const u = this.side.set(r * Math.cos(a), h * Math.sin(a), 0).applyQuaternion(camera.quaternion);
      const v = this.up.set(-r * Math.sin(a), h * Math.cos(a), 0).applyQuaternion(camera.quaternion);
      const c = this.center.copy(p.origin);
      c.y += .94 * h + age * (.24 + .2 * Math.cos(p.spin));
      c.x += age * Math.sin(p.spin);
      c.z += age * Math.cos(p.spin);
      // 跟车镜头穿过尾烟时收淡，避免遮住弯心。
      const alpha = .21 * p.strength * (1 - smoothstep(.08, 1.15, age)) * smoothstep(1, 4, camera.position.distanceTo(c));
      for (let j = 0; j < 4; j++) {
        const x = j % 2 ? 1 : -1, y = j < 2 ? -1 : 1;
        position.setXYZ(count * 4 + j, c.x + x * u.x + y * v.x, c.y + x * u.y + y * v.y, c.z + x * u.z + y * v.z);
        color.setW(count * 4 + j, alpha);
      }
      count++;
    }
    this.smoke.finish(count);
  }
}
