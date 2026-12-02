import { KeyboardInput } from './keyboard';
import { GamepadInput } from './gamepad';
import { TouchInput } from './touch';
import type { ActionEvent, DeviceKind, RawIntent } from './types';

export class InputManager {
  private readonly keyboard: KeyboardInput;
  private readonly gamepad: GamepadInput;
  readonly touch = new TouchInput();
  private readonly coarse: MediaQueryList;
  private touched = false;
  private device: DeviceKind = 'keyboard';
  private enabled = true;

  constructor(private readonly target: Window = window, gamepad = new GamepadInput()) {
    this.keyboard = new KeyboardInput(target, () => { this.device = 'keyboard'; });
    this.gamepad = gamepad;
    this.coarse = target.matchMedia('(pointer: coarse)');
    if (this.coarse.matches) this.device = 'touch';
    target.addEventListener('touchstart', this.activateTouch, { passive: true });
    target.addEventListener('blur', this.touch.clear);
  }

  get activeDevice(): DeviceKind {
    return this.device;
  }

  get controller() { return this.gamepad.current; }
  get touchAvailable() { return this.coarse.matches || this.touched; }

  activateTouch = () => {
    this.touched = true;
    this.device = 'touch';
  };

  poll(): void {
    this.gamepad.poll();
    if (this.gamepad.active) this.device = 'gamepad';
    else if (!this.gamepad.current && this.device === 'gamepad') this.device = this.touchAvailable ? 'touch' : 'keyboard';
    if (!this.enabled) this.gamepad.consumeEvents();
  }

  intent(): RawIntent {
    if (this.device === 'touch') return this.touch.intent();
    return this.device === 'gamepad' ? this.gamepad.intent() : this.keyboard.intent();
  }

  consumeEvents(): ActionEvent[] {
    const keyboard = this.keyboard.consumeEvents(), gamepad = this.gamepad.consumeEvents(), touch = this.touch.consumeEvents();
    if (this.device === 'touch') return touch;
    return this.device === 'gamepad' ? gamepad : keyboard;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    this.keyboard.setEnabled(enabled);
    this.gamepad.consumeEvents();
    this.touch.clear();
  }

  dispose(): void {
    this.keyboard.dispose();
    this.target.removeEventListener('touchstart', this.activateTouch);
    this.target.removeEventListener('blur', this.touch.clear);
    this.touch.clear();
  }
}
