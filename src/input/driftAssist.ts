import { PHYSICS_DT } from '@/config/constants';
import { qInvRot } from '@/math/quat';
import { clamp, smoothstep } from '@/math/scalar';
import { SURFACES } from '@/physics/surfaces';
import { tyreGrip } from '@/physics/tyre';
import type { DriveInput } from '@/physics/types';
import type { Vehicle } from '@/physics/vehicle';

const DEG = Math.PI / 180;
const STEER_THRESHOLD = .15;
export const DRIFT_ENTRY_KMH = 35;
export const DRIFT_MAX_DEG = 60;

// 额外阻力的减速度（m/s²）。颜色分界不影响力，60° 后饱和，避免失控时骤停。
export function driftDeceleration(angleDeg: number) {
  return 4 * Math.min(Math.abs(angleDeg) / DRIFT_MAX_DEG, 1) ** 2;
}

// 以两只前轮能提供的横向力矩为辅助上限。驱动/制动占用摩擦圆，越过纵滑峰值后
// 转向效力继续下降，抱死或离地时归零。力矩交给车身实际偏航惯量积分。
function steeringMoment(car: Vehicle) {
  let moment = 0;
  for (let i = 0; i < 2; i++) {
    const w = car.wheels[i];
    if (!w.contact) continue;
    const grip = tyreGrip(w.Fz, car.cfg.tire, SURFACES[w.surface].mu);
    const lateral = Math.sqrt(Math.max(0, grip * grip - w.Fx * w.Fx));
    const rolling = 1 - smoothstep(car.kp, 1, Math.abs(w.kappa));
    moment += lateral * rolling * car.cfg.wheels[i].mount[2];
  }
  return moment;
}

/** 正值表示车头朝行进方向的左侧，车尾向右滑。所有计时均为物理时间。 */
export class DriftAssist {
  private direction = 0;
  private elapsed = 0;
  private heldTime = 0;
  private exiting = 0;
  private steer = 0;
  private pressed = false;
  private tapped = false;
  angleDeg = 0;

  get active() { return this.direction !== 0; }

  reset() {
    this.direction = this.angleDeg = 0;
    this.pressed = this.tapped = false;
  }

  // 触屏或键盘的按下、抬起可能落在同一帧，保留一次上升沿到下个物理步。
  tap() { this.tapped = true; }

  step(car: Vehicle, input: DriveInput, demand: number): DriveInput {
    const down = input.handbrake > 0;
    const tap = this.tapped || (down && !this.pressed);
    this.tapped = false;
    this.pressed = down;
    if (!this.active && !tap) return input;

    // 车身坐标系中忽略垂直速度，过坡时不把腾空、落地算成侧滑。
    const [side, , forward] = qInvRot(car.q, car.vel);
    const speed = Math.hypot(side, forward);
    if (car.gear <= 0 || forward <= 0 || speed < 20 / 3.6 || !car.wheels.some(w => w.contact)) {
      this.direction = this.angleDeg = 0;
      return input;
    }
    if (!this.active) {
      if (forward < DRIFT_ENTRY_KMH / 3.6 || Math.abs(demand) < STEER_THRESHOLD) return input;
      this.direction = Math.sign(demand);
      this.elapsed = this.heldTime = this.exiting = 0;
      this.steer = input.steer;
    }

    // 将左右漂移映射到同一侧。反打读玩家原始意图，不等输入平滑和高速限幅后的舵量过零。
    const dir = this.direction;
    const turn = demand * dir;
    this.angleDeg = -Math.atan2(side, forward) / DEG;
    const angle = this.angleDeg * dir;
    const yaw = qInvRot(car.q, car.angvel)[1] * dir;
    this.elapsed += PHYSICS_DT;
    if (down) this.heldTime += PHYSICS_DT;
    const exit = this.exiting > 0 || turn < -STEER_THRESHOLD;
    if (exit) this.exiting += PHYSICS_DT;
    // 先给后轮时间失去抓地。角度自然消退、主动收漂完成或救车超时后交还控制。
    if ((angle < 2 && (exit || this.elapsed > .7)) || this.exiting > 1.3) {
      this.direction = this.angleDeg = 0;
      return input;
    }

    // 规格未指定：全舵轻点瞄准约 28°，按得更久可进入红区。低速减小目标以防原地打转。
    const target = exit ? 0 : (9 + 19 * Math.max(0, turn) + 17 * smoothstep(.29, .62, this.heldTime))
      * (.6 + .4 * smoothstep(6, 16, speed));
    // 估算弯中行进方向的角速度（横向加速度 / 速度），再叠加有上限的侧滑角修正。
    const courseRate = (exit ? 5 : 9.6) / speed;
    const targetYaw = courseRate + clamp(3 * (target - angle) * DEG, -1.25, 1.2);
    const slip = clamp(4.5 + 14 * (targetYaw - yaw), -8, 9) * DEG;
    const frontCourse = Math.atan2(side * dir + yaw * car.cfg.wheels[0].mount[2], forward);
    const steer = dir * clamp((frontCourse + slip) / (car.cfg.steering.maxAngleDeg * DEG), -1, 1);
    this.steer += clamp(steer - this.steer, -5 * PHYSICS_DT, 5 * PHYSICS_DT);

    // 轻点也能锁住后轮。预测约 1/4 秒后的侧滑，甩得快就提早释放，长按也逐步防抱死。
    const pulse = this.elapsed < .47 && angle < 8 && angle + .25 * (yaw - courseRate) / DEG < 21;
    const handbrake = exit ? 0 : pulse ? 1 : input.handbrake * (1 - smoothstep(31, 44, angle));
    // 大角度超过前轮反打能力时只阻尼同向过旋。收漂时恢复玩家原有的牵引力控制。
    const excess = Math.max(0, yaw - (exit ? 0 : .9 * courseRate));
    // 规格未指定：最多取前轴可用侧向力矩的六成，深漂时仍需要玩家控油和反打。
    const damping = exit ? 1 : 1.2 * smoothstep(33, 48, angle);
    const yawTorque = damping * excess > 0 ? dir * Math.min(.6, damping * excess) * steeringMoment(car) : 0;
    const tcs = input.assists.tcs && (handbrake > 0 || exit || angle > 31);
    return {
      ...input, steer: this.steer, handbrake, assists: { ...input.assists, esc: false, tcs },
      drift: { deceleration: driftDeceleration(angle), yawTorque },
    };
  }
}
