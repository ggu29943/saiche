import type { ActionEvent, RawIntent } from './types';

const actions: ReadonlyArray<readonly [number, ActionEvent]> = [
  [0, 'handbrake'], [5, 'shiftUp'], [4, 'shiftDown'], [3, 'camera'], [2, 'reset'], [9, 'pause'], [8, 'ghost'],
];

function steering(axis: number) {
  const x = -axis, magnitude = Math.abs(x);
  return magnitude <= .08 ? 0 : Math.sign(x) * ((magnitude - .08) / .92) ** 1.6;
}

function trigger(value: number) {
  return value < .04 ? 0 : (value - .04) / .96;
}

export class GamepadInput {
  current?: Gamepad;
  private previous: boolean[] = [];
  private events: ActionEvent[] = [];

  constructor(private readonly read = () => navigator.getGamepads?.() ?? []) {}

  get active() {
    const pad = this.current;
    if (!pad) return false;
    // 设备切换采用与实际驾驶意图相同的死区，轻推方向或扳机也能接管。
    const { steer, throttle, brake } = this.intent();
    return Boolean(steer || throttle || brake || pad.axes.some(axis => Math.abs(axis) > .25) || this.previous.some(Boolean));
  }

  poll() {
    const pad = Array.from(this.read()).find(pad => pad?.mapping === 'standard') ?? undefined;
    if (pad?.index !== this.current?.index || pad?.id !== this.current?.id) this.previous = [];
    const pressed = pad?.buttons.map(button => button.pressed) ?? [];
    for (const [index, event] of actions) {
      if (pressed[index] && !this.previous[index]) this.events.push(event);
    }
    this.current = pad;
    this.previous = pressed;
  }

  intent(): RawIntent {
    return {
      device: 'gamepad',
      steer: steering(this.current?.axes[0] ?? 0),
      throttle: trigger(this.current?.buttons[7]?.value ?? 0),
      brake: trigger(this.current?.buttons[6]?.value ?? 0),
      handbrake: this.previous[0] ? 1 : 0,
    };
  }

  consumeEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }
}
