import { GRAVITY } from '@/config/constants';
import { qInvRot } from '@/math/quat';
import { smoothstep } from '@/math/scalar';
import type { WheelState } from '@/physics/types';
import type { Vehicle } from '@/physics/vehicle';

// 与漂移表同一坐标系，但不依赖辅助开关，纯手动甩尾也有反馈。
export function slideAngle(car: Vehicle) {
  if (car.gear <= 0) return 0;
  const [side, , forward] = qInvRot(car.q, car.vel);
  if (forward <= 0 || Math.abs(side) < 1) return 0;
  return Math.atan2(Math.abs(side), forward) * 180 / Math.PI;
}

// 用每个后轮的横滑速度（m/s）与静载比例控制烟量、胎痕和胎噪。只踩刹车不会冒漂移烟。
export function tyreSlide(wheel: WheelState, mass: number, angle: number) {
  if (!wheel.contact || wheel.surface !== 'asphalt' || wheel.Fz <= 0 || angle <= 5) return 0;
  const load = Math.min(1.2, Math.sqrt(4 * wheel.Fz / (mass * GRAVITY)));
  const slip = smoothstep(1, 5, Math.abs(wheel.vy));
  return Math.min(1, load * slip * (.25 * smoothstep(5, 18, angle) + .75 * smoothstep(18, 46, angle)));
}
