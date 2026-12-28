import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { valueNoise } from '@/math/noise';
import { clamp, expDecay, lerp } from '@/math/scalar';
import type { Vehicle } from '@/physics/vehicle';
import type { CarView } from './carView';
import type { Track } from '@/track/track';

const modes = ['chase', 'chaseFar', 'hood', 'bumper'] as const;
export type CameraMode = typeof modes[number];
export interface ChaseFraming {
  distance: number; height: number; lookAhead: number; lookHeight: number;
  fov: number; speedFov: number; left: number; lookLeft: number;
}
const chaseParameters = {
  chase: { distance: 5.6, height: 1.75, lookAhead: 2, lookHeight: 0.9, fov: 62, speedFov: 10 },
  chaseFar: { distance: 7.6, height: 2.40, lookAhead: 2.5, lookHeight: 1.0, fov: 58, speedFov: 8 },
};
// The hidden annulus is viewed from its outer, oblique chase side. A purely
// tangential normal chase camera would put the central hole outside the frame.
// This is a visual framing only, not a changed car orientation or trajectory.
const accretionParameters = {
  chase: { distance: 8.6, height: 4.9, lookAhead: 4.4, lookHeight: 1.1, fov: 68, speedFov: 5, left: -7.0, lookLeft: 12.6 },
  chaseFar: { distance: 12.2, height: 7.2, lookAhead: 5.5, lookHeight: 1.3, fov: 68, speedFov: 5, left: -9.9, lookLeft: 17.5 },
};
const bumperMounts = { hatch: [0.55, 2.20], coupe: [0.50, 2.25], rally: [0.58, 2.20] } as const;
const up = new Vector3(0, 1, 0);
const cameraFacing = new Quaternion().setFromAxisAngle(up, Math.PI);
const followRate = 12;
// 规格未指定：以原 60 Hz 追尾镜头的匀速滞后时间为基准，保留其构图。
const followLag = (1 / 60) / Math.expm1(followRate / 60);

export class CameraRig {
  mode: CameraMode = 'chase';
  private snap = true;
  private readonly forward = new Vector3();
  private readonly left = new Vector3();
  private readonly smoothed = new Vector3();
  private readonly target = new Vector3();
  private readonly chasePosition = new Vector3();
  private readonly previousTarget = new Vector3();
  private readonly offsetAxis = new Vector3();
  private elapsed = 0;
  private impactAmplitude = 0;

  constructor(private readonly camera: PerspectiveCamera, private readonly track: Track,
    private readonly heightAt: (x: number, z: number) => number, private readonly framing?: ChaseFraming) {}

  cycle() {
    this.mode = modes[(modes.indexOf(this.mode) + 1) % modes.length];
    this.reset();
  }

  reset() {
    this.snap = true;
    this.impactAmplitude = 0;
  }

  private follow(dt: number) {
    if (this.snap) this.chasePosition.copy(this.target);
    else if (dt > 0) {
      const blend = expDecay(followRate, dt);
      this.chasePosition.lerp(this.target, blend);
      if (!this.framing) {
        // 将移动目标在本帧内的直线位移按指数权重累加，等价于按 60 Hz 分步跟随。
        // 余下不足一帧的部分也连续计算，使匀速时的距离始终是 车速 × followLag。
        const correction = followLag * blend / dt - (1 - blend);
        this.chasePosition.addScaledVector(this.previousTarget.sub(this.target), correction);
      }
    }
    this.previousTarget.copy(this.target);
  }

  update(dt: number, car: CarView, vehicle: Vehicle, lastImpact = 0, reducedMotion = false) {
    const { position, quaternion } = car.carRoot;
    const camera = this.camera;
    this.elapsed += dt;
    this.forward.set(0, 0, 1).applyQuaternion(quaternion);
    const yaw = Math.atan2(this.forward.x, this.forward.z);
    let fov: number;
    if (this.mode === 'hood' || this.mode === 'bumper') {
      if (this.mode === 'hood') camera.position.copy(car.hoodMount);
      else {
        const [height, z] = bumperMounts[vehicle.cfg.id];
        camera.position.set(0, height, z);
      }
      camera.position.add(car.modelOffset.position).applyQuaternion(quaternion).add(position);
      camera.quaternion.setFromAxisAngle(up, yaw).slerp(quaternion, 0.5).multiply(cameraFacing);
      fov = 72;
    } else {
      const orbital = this.track.accretion ? accretionParameters[this.mode] : undefined;
      const view = orbital ?? this.framing ?? chaseParameters[this.mode];
      const speed = vehicle.speedKmh();
      this.forward.set(Math.sin(yaw), 0, Math.cos(yaw));
      if (Math.hypot(...vehicle.vel) > 3 && speed / 3.6 < -1) this.forward.negate();
      if (this.snap) this.smoothed.copy(this.forward);
      else if (this.smoothed.dot(this.forward) < -0.9999) {
        // 直线倒车时两个方向恰好相反，归一化线性插值会停在原方向。
        this.smoothed.applyAxisAngle(up, Math.PI * expDecay(6, dt));
      } else this.smoothed.lerp(this.forward, expDecay(6, dt)).normalize();
      this.left.set(this.smoothed.z, 0, -this.smoothed.x);
      this.target.copy(position).addScaledVector(this.smoothed, -view.distance);
      if (orbital) this.target.x += orbital.left;
      else if (this.framing) this.target.addScaledVector(this.left, this.framing.left);
      this.target.y += view.height;
      this.follow(dt);
      const { x, z } = this.chasePosition;
      this.chasePosition.y = Math.max(this.chasePosition.y, this.heightAt(x, z) + 0.4,
        (this.track.height(x, z) ?? -Infinity) + 0.4);
      camera.position.copy(this.chasePosition);
      this.target.copy(position).addScaledVector(this.smoothed, view.lookAhead);
      if (orbital) this.target.x += orbital.lookLeft;
      else if (this.framing) this.target.addScaledVector(this.left, this.framing.lookLeft);
      this.target.y += view.lookHeight;
      camera.lookAt(this.target);
      this.impactAmplitude = Math.max(
        this.impactAmplitude * Math.exp(-8 * dt), .12 * clamp(lastImpact / 8000, 0, 1),
      );
      if (!reducedMotion) {
        const amplitude = .015 * clamp((speed - 120) / 180, 0, 1) + this.impactAmplitude;
        const time = this.elapsed * 9;
        const localX = this.offsetAxis.set(1, 0, 0).applyQuaternion(camera.quaternion);
        camera.position.addScaledVector(localX, amplitude * valueNoise(time, 0, 1));
        const localY = this.offsetAxis.set(0, 1, 0).applyQuaternion(camera.quaternion);
        camera.position.addScaledVector(localY, amplitude * valueNoise(time, 5, 1));
      }
      fov = view.fov + view.speedFov * clamp(speed / 300, 0, 1);
      if (orbital && camera.aspect < 1.45) fov = Math.max(fov, 80);
      if (!this.snap) fov = lerp(camera.fov, fov, expDecay(4, dt));
    }
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    this.snap = false;
  }
}
