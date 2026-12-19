import { GHOST_HZ, PHYSICS_DT } from '@/config/constants';
import { qNorm, type Q } from '@/math/quat';
import { clamp, lerp } from '@/math/scalar';
import type { V3 } from '@/math/vec3';
import { fromBase64, toBase64 } from './base64';

const stride = 9;
const sampleSteps = Math.round(1 / (GHOST_HZ * PHYSICS_DT));
export interface GhostPose { pos: V3; q: Q }

export class GhostRecorder {
  private readonly values: number[] = [];
  private steps = 0;

  reset() { this.values.length = this.steps = 0; }

  mark(time: number, distance: number, pose: GhostPose) {
    if (this.values.length && this.values[this.values.length - stride] === time) return;
    this.values.push(time, distance, ...pose.pos, ...pose.q);
  }

  step(time: number, distance: number, pose: GhostPose) {
    if (++this.steps % sampleSteps === 0) this.mark(time, distance, pose);
  }

  finish() { return Float32Array.from(this.values); }
}

export function encodeGhost(frames: Float32Array) {
  const bytes = new Uint8Array(frames.buffer, frames.byteOffset, frames.byteLength);
  return toBase64(bytes);
}

export function decodeGhost(encoded: string): Float32Array | null {
  const bytes = fromBase64(encoded);
  if (!bytes?.length || bytes.length % (stride * 4) !== 0) return null;
  const frames = new Float32Array(bytes.buffer);
  if (!frames.every(Number.isFinite)) return null;
  for (let i = 0; i < frames.length; i += stride) {
    if (frames[i] < 0 || (i > 0 && frames[i] <= frames[i - stride])) return null;
    if (Math.hypot(frames[i+5], frames[i+6], frames[i+7], frames[i+8]) < .001) return null;
  }
  return frames;
}

/** 存储写入失败时可能留下旧录像，末帧必须与当前最佳圈相符。 */
export function matchingGhost(encoded: string | null, lapMs: number) {
  const frames = encoded && decodeGhost(encoded);
  return frames && Math.abs(frames[frames.length - stride] * 1000 - lapMs) <= 35 ? frames : null;
}

export class GhostTrack {
  // First crossings give an unambiguous target time even when the driver reversed.
  private readonly distancePeaks: number[] = [];
  constructor(readonly frames: Float32Array) {
    for (let i = 0; i < frames.length; i += stride) {
      const previous = this.distancePeaks.at(-1);
      if (previous === undefined || frames[i+1] > frames[previous+1]) this.distancePeaks.push(i);
    }
  }

  private bracket(value: number, byDistance: boolean) {
    const frames = this.frames;
    let lo = 0, hi = (byDistance ? this.distancePeaks.length : frames.length / stride) - 1;
    if (hi < 0) return null;
    const offset = (i: number) => byDistance ? this.distancePeaks[i] : i * stride;
    const field = byDistance ? 1 : 0;
    if (value > frames[offset(hi) + field]) return null;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (frames[offset(mid) + field] < value) lo = mid + 1;
      else hi = mid;
    }
    const b = offset(lo), a = Math.max(0, b - stride);
    const span = frames[b + field] - frames[a + field];
    return { a, b, t: span > 0 ? clamp((value - frames[a + field]) / span, 0, 1) : 0 };
  }

  sample(time: number): GhostPose | null {
    const segment = this.bracket(time, false);
    if (!segment) return null;
    const { a, b, t } = segment, f = this.frames;
    const pos: V3 = [0, 0, 0], q: Q = [0, 0, 0, 0];
    let dot = 0;
    for (let i = 0; i < 4; i++) dot += f[a+5+i] * f[b+5+i];
    for (let i = 0; i < 3; i++) pos[i] = lerp(f[a+2+i], f[b+2+i], t);
    for (let i = 0; i < 4; i++) q[i] = lerp(f[a+5+i], dot < 0 ? -f[b+5+i] : f[b+5+i], t);
    return { pos, q: qNorm(q) };
  }

  deltaAt(lapDist: number, lapTime: number) {
    if (lapDist < 0) return null;
    const segment = this.bracket(lapDist, true);
    return segment ? lapTime - lerp(this.frames[segment.a], this.frames[segment.b], segment.t) : null;
  }
}
