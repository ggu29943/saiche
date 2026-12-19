import { qRot, type Q } from '@/math/quat';
import { add, cross, dot, length, mul, sub, type V3 } from '@/math/vec3';
import { applyContact } from './collision';
import type { Vehicle } from './vehicle';

interface Pose { pos: V3; q: Q }
export interface KinematicCar extends Pose { vel: V3 }

// 对齐 bodyPoints 的底板和车顶（质心局部 y = -0.25 … 0.55）。
const HALF: V3 = [.9, .4, 2.1];
const DIAMETER = 2 * (length(HALF) + .15);
// 规格未指定：车身变形吸能，恢复系数低于护栏；摩擦也较小，让侧擦时两车能沿车身滑开。
const RESTITUTION = .08;
const FRICTION = .2;

function box({ pos, q }: Pose) {
  const axes = [qRot(q, [1, 0, 0]), qRot(q, [0, 1, 0]), qRot(q, [0, 0, 1])];
  return { axes, center: add(pos, mul(axes[1], .15)) };
}

function radius(body: ReturnType<typeof box>, axis: V3) {
  const [x, y, z] = body.axes;
  return HALF[0] * Math.abs(dot(x, axis)) + HALF[1] * Math.abs(dot(y, axis)) + HALF[2] * Math.abs(dot(z, axis));
}

/** 外接球粗筛。联网时远处的车辆可在生成完整碰撞姿态之前排除。 */
export function inCarRange(a: V3, b: V3) {
  const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2];
  return x * x + y * y + z * z <= DIAMETER * DIAMETER;
}

/** 两个有向盒的分离轴测试。最短分离法线从对方指向本车，贴边不算穿透。 */
export function carContact(local: Pose, other: Pose) {
  if (!inCarRange(local.pos, other.pos)) return null;
  const a = box(local), b = box(other);
  const delta = sub(a.center, b.center);
  let penetration = Infinity, normal: V3 = [0, 0, 0];
  function overlap(axis: V3) {
    const distance = dot(delta, axis);
    const depth = radius(a, axis) + radius(b, axis) - Math.abs(distance);
    if (depth <= 0) return false;
    if (depth < penetration) {
      penetration = depth;
      normal = distance < 0 ? mul(axis, -1) : axis;
    }
    return true;
  }
  // 6 个面法线，9 个棱叉积。平行棱没有新的分离轴。
  for (const axis of a.axes) if (!overlap(axis)) return null;
  for (const axis of b.axes) if (!overlap(axis)) return null;
  for (const u of a.axes) for (const v of b.axes) {
    const axis = cross(u, v), len = length(axis);
    if (len > 1e-7 && !overlap(mul(axis, 1 / len))) return null;
  }

  // 规格未指定：用接触面上重叠区间的中点近似单个接触点，正撞时不会偏向某个角。
  const tangent = cross(normal, Math.abs(normal[1]) < .9 ? [0, 1, 0] : [1, 0, 0]);
  const side = mul(tangent, 1 / length(tangent));
  const up = cross(normal, side);
  function midpoint(axis: V3) {
    const ra = radius(a, axis), rb = radius(b, axis), d = -dot(delta, axis);
    return mul(axis, (Math.max(-ra, d - rb) + Math.min(ra, d + rb)) * .5);
  }
  const point = add(a.center, add(midpoint(normal), add(midpoint(side), midpoint(up))));
  return { normal, penetration, point };
}

/** 对方是运动学物体：只读取其世界速度，绝不改变远端状态。 */
export function resolveCarContact(vehicle: Vehicle, other: KinematicCar) {
  const hit = carContact(vehicle, other);
  return hit ? applyContact(vehicle, hit.point, hit.normal, hit.penetration, RESTITUTION, FRICTION, other.vel) : 0;
}
