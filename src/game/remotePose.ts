// 同一批位置快照有两条时间线。碰撞看最新包的外推结果，显示看延后插值并在近处对齐。
import { qNorm, type Q } from '@/math/quat';
import { clamp, lerp, smoothstep } from '@/math/scalar';
import { add, length, mul, sub, type V3 } from '@/math/vec3';
import type { KinematicCar } from '@/physics/carCollision';
import { REMOTE_DELAY_MS, type CarState, type PlayerStatus } from '@/net/protocol';

const STALE_MS = 1500;
const EXTRAPOLATE_MS = 250;
export const RESET_GRACE_MS = 3000;

export function predictPosition(state: CarState, now: number, out: V3 = [0, 0, 0]): V3 {
  const dt = clamp(now - state.t, 0, EXTRAPOLATE_MS) / 1000;
  for (let i = 0; i < 3; i++) out[i] = state.p[i] + state.w[i] * dt;
  return out;
}

/** 到达外推上限后位置和接触面的速度一起冻结。 */
export function predictCar(state: CarState, now: number, pos = predictPosition(state, now)): KinematicCar {
  return { pos, q: qNorm(state.q), vel: now - state.t > EXTRAPOLATE_MS ? [0, 0, 0] : state.w };
}

export function canCollide(now: number, status: PlayerStatus | undefined, latest: CarState, localReset?: number) {
  return now >= 0 && status === 'racing' && now - latest.t <= STALE_MS &&
    (localReset === undefined || now - localReset >= RESET_GRACE_MS) &&
    (latest.resetAt === undefined || now - latest.resetAt >= RESET_GRACE_MS);
}

function blendRotation(a: Q, b: Q, k: number) {
  // 四元数 nlerp：两端异号时先翻转，走短弧。
  const sign = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  return qNorm([lerp(a[0], sign * b[0], k), lerp(a[1], sign * b[1], k),
    lerp(a[2], sign * b[2], k), lerp(a[3], sign * b[3], k)]);
}

/** 在按 t 升序的缓冲里插值出 time 时刻的位姿；超出最新一包太久返回 null。 */
export function sampleState(buffer: readonly CarState[], time: number): { pos: V3; q: Q; state: CarState } | null {
  if (!buffer.length) return null;
  const last = buffer[buffer.length - 1];
  if (time - last.t > STALE_MS) return null;
  if (time <= buffer[0].t) return { pos: [...buffer[0].p], q: [...buffer[0].q], state: buffer[0] };
  if (time >= last.t) return { pos: [...last.p], q: [...last.q], state: last };
  // 目标时间通常只比最新包早一两包，从末尾找。
  let hi = buffer.length - 1;
  while (hi > 1 && buffer[hi - 1].t >= time) hi--;
  const a = buffer[hi - 1], b = buffer[hi], k = (time - a.t) / Math.max(1e-6, b.t - a.t);
  const pos: V3 = [lerp(a.p[0], b.p[0], k), lerp(a.p[1], b.p[1], k), lerp(a.p[2], b.p[2], k)];
  const q = blendRotation(a.q, b.q, k);
  return { pos, q, state: k < .5 ? a : b };
}

export function displayPose(buffer: readonly CarState[] | undefined, now: number, status: PlayerStatus | undefined,
  ownPosition: V3, collisions: boolean, active: boolean, resetAt?: number) {
  if (!status || !buffer?.length || (!collisions && status === 'dnf')) return null;
  const latest = buffer[buffer.length - 1];
  const target = now - REMOTE_DELAY_MS;
  // 关闭碰撞时隐藏过期车辆；开启时保留最后的车和昵称。
  const sample = sampleState(buffer, collisions ? Math.min(target, latest.t) : target);
  if (!sample || !collisions) return sample;
  const collidable = active && canCollide(now, status, latest, resetAt);
  if (!collidable && now - latest.t <= STALE_MS) return sample;

  const predicted = predictCar(latest, now);
  // 规格未指定：距任一位姿 12 m 内逐渐对准外推位置，6 m 内完全同步，覆盖盒子的最大接触距离。
  const distance = Math.min(length(sub(sample.pos, ownPosition)), length(sub(predicted.pos, ownPosition)));
  const k = collidable ? 1 - smoothstep(6, 12, distance) : 1;
  if (k === 1) {
    sample.pos = predicted.pos;
    sample.q = predicted.q;
  } else if (k > 0) {
    sample.pos = add(sample.pos, mul(sub(predicted.pos, sample.pos), k));
    sample.q = blendRotation(sample.q, predicted.q, k);
  }
  return sample;
}
