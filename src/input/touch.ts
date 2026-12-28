import { clamp } from '@/math/scalar';
import type { ActionEvent, RawIntent } from './types';

export type TouchControl = 'steer' | 'throttle' | 'brake' | 'handbrake' | 'pause' | 'camera' | 'reset';
export type TouchTarget = TouchControl | 'steerLeft' | 'steerRight';

export class TouchInput {
  private readonly fingers = new Map<number, TouchTarget>();
  private events: ActionEvent[] = [];
  private bar?: { center: number; range: number; steer: number };

  get steering() {
    return this.bar?.steer ?? (Number(this.held('steerLeft')) - Number(this.held('steerRight')));
  }

  held(control: TouchTarget) {
    for (const target of this.fingers.values()) if (target === control) return true;
    return false;
  }

  press(control: TouchTarget, id: number, axis?: { x: number; center: number; range: number }) {
    if (this.fingers.has(id) || this.held(control)) return false;
    if (control === 'steer') {
      if (!axis || axis.range <= 0) return false;
      this.bar = { center: axis.center, range: axis.range, steer: 0 };
    }
    this.fingers.set(id, control);
    if (control === 'handbrake') this.events.push(control);
    if (axis) this.move(id, axis.x);
    return true;
  }

  move(id: number, x: number) {
    if (this.fingers.get(id) !== 'steer' || !this.bar) return;
    this.bar.steer = clamp((this.bar.center - x) / this.bar.range, -1, 1);
  }

  release(id: number, cancelled = false) {
    const control = this.fingers.get(id);
    this.fingers.delete(id);
    if (cancelled && control === 'handbrake') this.events = this.events.filter(event => event !== control);
    if (control === 'steer') this.bar = undefined;
    if (!cancelled && (control === 'pause' || control === 'camera' || control === 'reset')) this.events.push(control);
  }

  intent(): RawIntent {
    return {
      device: 'touch', steer: this.steering,
      throttle: Number(this.held('throttle')), brake: Number(this.held('brake')), handbrake: Number(this.held('handbrake')),
    };
  }

  consumeEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  // 兜底：浏览器漏发手指抬起时（iPad Safari 偶发），所有手指离开屏幕就松开全部按键。
  // 按取消处理，不触发暂停、视角、重置。
  releaseAll() {
    if (this.fingers.size === 0) return false;
    for (const id of this.fingers.keys()) this.release(id, true);
    return true;
  }

  clear = () => {
    this.bar = undefined;
    this.fingers.clear();
    this.events = [];
  };
}
