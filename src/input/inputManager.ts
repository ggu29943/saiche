import { KeyboardInput } from './keyboard';
import { GamepadInput } from './gamepad';
import type { ActionEvent, DeviceKind, RawIntent } from './types';

export class InputManager {
  private readonly keyboard: KeyboardInput;
  private readonly gamepad: GamepadInput;
  private device: DeviceKind = 'keyboard';
  private enabled = true;

  constructor(target: Window = window, gamepad = new GamepadInput()) {
    this.keyboard = new KeyboardInput(target, () => { this.device = 'keyboard'; });
    this.gamepad = gamepad;
  }

  get activeDevice(): DeviceKind {
    return this.device;
  }

  get controller() { return this.gamepad.current; }

  poll(): void {
    this.gamepad.poll();
    if (this.gamepad.active) this.device = 'gamepad';
    else if (!this.gamepad.current && this.device === 'gamepad') this.device = 'keyboard';
    if (!this.enabled) this.gamepad.consumeEvents();
  }

  intent(): RawIntent {
    return this.device === 'gamepad' ? this.gamepad.intent() : this.keyboard.intent();
  }

  consumeEvents(): ActionEvent[] {
    const keyboard = this.keyboard.consumeEvents(), gamepad = this.gamepad.consumeEvents();
    return this.device === 'gamepad' ? gamepad : keyboard;
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    this.keyboard.setEnabled(enabled);
    this.gamepad.consumeEvents();
  }

  dispose(): void {
    this.keyboard.dispose();
  }
}
