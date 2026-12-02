import { clamp } from '@/math/scalar';
import type { ActionEvent, RawIntent } from './types';

export type TouchControl = 'steer' | 'throttle' | 'brake' | 'handbrake' | 'pause' | 'camera' | 'reset';

export class TouchInput {
  private readonly fingers = new Map<number, TouchControl>();
  private events: ActionEvent[] = [];
  private anchor?: { x: number; y: number; offset: number };

  get steering() { return this.anchor; }

  held(control: TouchControl) {
    return Array.from(this.fingers.values()).includes(control);
  }

  press(control: TouchControl, id: number, x: number, y: number) {
    if (this.fingers.has(id) || this.held(control)) return false;
    this.fingers.set(id, control);
    if (control === 'steer') this.anchor = { x, y, offset: 0 };
    return true;
  }

  move(id: number, x: number) {
    if (this.fingers.get(id) === 'steer' && this.anchor) this.anchor.offset = clamp(x - this.anchor.x, -90, 90);
  }

  release(id: number, cancelled = false) {
    const control = this.fingers.get(id);
    this.fingers.delete(id);
    if (control === 'steer') this.anchor = undefined;
    if (!cancelled && (control === 'pause' || control === 'camera' || control === 'reset')) this.events.push(control);
  }

  intent(): RawIntent {
    return {
      device: 'touch', steer: this.anchor ? this.anchor.offset / -90 : 0,
      throttle: Number(this.held('throttle')), brake: Number(this.held('brake')), handbrake: Number(this.held('handbrake')),
    };
  }

  consumeEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  clear = () => {
    this.anchor = undefined;
    this.fingers.clear();
    this.events = [];
  };
}
