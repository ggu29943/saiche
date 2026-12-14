import { Vector2, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import { smoothstep } from '@/math/scalar';
import type { CameraMode } from './cameraRig';

export interface DriverView {
  car: Object3D;
  camera: PerspectiveCamera;
  mode: CameraMode;
  dt: number;
}

// 与车车接触盒相同的占地。只看渲染位姿，不用延迟补偿的物理位置。
const halfWidth = .9, halfLength = 2.1;

// 将对方的四边形逐边裁剪到本车矩形内，贴边的面积为零。
function clip(points: Vector2[], axis: 'x' | 'y', sign: number, limit: number) {
  const result: Vector2[] = [];
  let a = points[points.length - 1];
  for (const b of points) {
    const from = limit - sign * a[axis], to = limit - sign * b[axis];
    if ((from < 0) !== (to < 0)) result.push(a.clone().lerp(b, from / (from - to)));
    if (to >= 0) result.push(b);
    a = b;
  }
  return result;
}

/** 在本车所在平面求两辆车的重叠面积占比，避免并排、坡道和斜角时按中心距离误判。 */
export function footprintOverlap(car: Object3D, other: Object3D) {
  if (car.position.distanceToSquared(other.position) > 25) return 0;
  const inverse = car.quaternion.clone().invert();
  const center = other.position.clone().sub(car.position).applyQuaternion(inverse);
  // 规格未指定：悬挂和不同车型的质心高度允许相差 20 cm，垂直错开一个车身高度就不再重叠。
  const vertical = 1 - smoothstep(.2, 1.4, Math.abs(center.y));
  if (!vertical) return 0;
  const forward = new Vector3(0, 0, 1).applyQuaternion(other.quaternion).applyQuaternion(inverse);
  const angle = Math.atan2(forward.x, forward.z);
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const corner = (x: number, z: number) => new Vector2(center.x + cos * x + sin * z, center.z - sin * x + cos * z);
  let points = [corner(-halfWidth, -halfLength), corner(halfWidth, -halfLength),
    corner(halfWidth, halfLength), corner(-halfWidth, halfLength)];
  for (const sign of [-1, 1]) {
    points = clip(points, 'x', sign, halfWidth);
    points = clip(points, 'y', sign, halfLength);
    if (points.length < 3) return 0;
  }
  let twiceArea = 0;
  for (let i = 0; i < points.length; i++) twiceArea += points[i].cross(points[(i + 1) % points.length]);
  return vertical * Math.abs(twiceArea) / (8 * halfWidth * halfLength);
}

/** 追尾视角看向本车近端，车载视角只检查镜头正前方，不能把正常领跑的车变透明。 */
function obstruction({ car, camera, mode }: DriverView, other: Object3D) {
  const target = new Vector3();
  if (mode === 'hood' || mode === 'bumper') {
    // 规格未指定：车载镜头只保护前方 2.5 m 的视线。
    target.set(0, 0, -2.5).applyQuaternion(camera.quaternion).add(camera.position);
  } else {
    target.subVectors(camera.position, car.position);
    target.y = 0;
    target.setLength(1.2).add(car.position);
  }
  if (camera.position.distanceTo(other.position) > target.distanceTo(camera.position) + 2.6) return 0;
  const inverse = other.quaternion.clone().invert();
  const point = camera.position.clone().sub(other.position).applyQuaternion(inverse);
  const step = target.sub(camera.position).applyQuaternion(inverse);
  // 规格未指定：沿视线每 20 cm 取一点，以进入外形盒的深度软化轮廓，避免擦边时明暗跳变。
  const count = Math.max(1, Math.ceil(step.length() / .2));
  step.divideScalar(count);
  let depth = 0;
  for (let i = 0; i <= count; i++, point.add(step)) {
    depth = Math.max(depth, Math.min(halfWidth - Math.abs(point.x), halfLength - Math.abs(point.z),
      .95 - point.y, point.y + .4));
    if (depth >= .35) return 1;
  }
  return smoothstep(0, .35, depth);
}

/** 联机实体车和两种录像幽灵共用，返回各自基础不透明度的倍率。 */
export class CarVisibility {
  private opacity = 1;

  update(view: DriverView, other: Object3D) {
    // 规格未指定：重叠 90% 时完全隐藏，单纯遮挡最多淡至 20%，离开后用 150 ms 平滑恢复。
    const overlap = footprintOverlap(view.car, other);
    const target = (1 - smoothstep(0, .9, overlap)) * (1 - .8 * obstruction(view, other));
    this.opacity = Math.min(target, this.opacity + view.dt / .15);
    return this.opacity;
  }
}
