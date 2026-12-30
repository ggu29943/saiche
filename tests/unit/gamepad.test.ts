import { expect, test } from 'vitest';
import { GamepadInput } from '@/input/gamepad';
import { InputManager } from '@/input/inputManager';
import { MenuNav, type MenuAction } from '@/ui/dom';

function fakePad(index = 0, mapping: GamepadMappingType = 'standard') {
  return {
    index, mapping, id: 'Test controller', connected: true, timestamp: 0,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    vibrationActuator: undefined as unknown as Gamepad['vibrationActuator'],
    hapticActuators: [],
  };
}

test('uses the first standard pad, applies the steering curve, and filters the triggers', () => {
  const pad = fakePad(2), other = fakePad(3);
  other.axes[0] = 1;
  const input = new GamepadInput(() => [null, fakePad(1, ''), pad, other]);
  for (const [axis, steer] of [[-1, 1], [-.08, 0], [-.54, .329877], [.54, -.329877]]) {
    pad.axes[0] = axis;
    input.poll();
    expect(input.current).toBe(pad);
    expect(input.intent().steer).toBeCloseTo(steer, 6);
  }
  pad.buttons[6].value = .039;
  pad.buttons[7].value = .52;
  pad.buttons[0].pressed = true;
  input.poll();
  const { brake, throttle, handbrake } = input.intent();
  expect(brake).toBe(0);
  expect(throttle).toBe((.52 - .04) / .96);
  expect(handbrake).toBe(1);
});

test('emits each driving action once per press and clears a disconnected pad', () => {
  const pad = fakePad();
  let current: Gamepad | null = pad;
  const input = new GamepadInput(() => [current]);
  input.poll();
  for (const [index, action] of [[0, 'handbrake'], [5, 'shiftUp'], [4, 'shiftDown'], [3, 'camera'], [2, 'reset'], [9, 'pause'], [8, 'ghost']] as const) {
    for (let press = 0; press < 2; press++) {
      pad.buttons[index].pressed = true;
      input.poll();
      input.poll();
      expect(input.consumeEvents()).toEqual([action]);
      input.poll();
      expect(input.consumeEvents()).toEqual([]);
      pad.buttons[index].pressed = false;
      input.poll();
    }
  }
  current = null;
  input.poll();
  expect(input.active).toBe(false);
  expect(input.intent()).toMatchObject({ steer: 0, throttle: 0, brake: 0, handbrake: 0 });
});

test('navigates on D-pad and A/B edges and rearms the stick in its centre band', () => {
  const pad = fakePad(), actions: MenuAction[] = [];
  const nav = new MenuNav(action => actions.push(action), new EventTarget() as Window);
  pad.buttons[7].pressed = true;
  nav.poll(pad, true);
  nav.poll(pad);
  pad.buttons[7].pressed = false;
  pad.buttons[13].pressed = true;
  nav.poll(pad);
  nav.poll(pad);
  pad.buttons[13].pressed = false;
  for (const axis of [.6, .61, .31, -.9, .3, -.9, .29, -.61]) {
    pad.axes[0] = axis;
    nav.poll(pad);
  }
  pad.buttons[0].pressed = true;
  nav.poll(pad);
  pad.buttons[1].pressed = true;
  nav.poll(pad);
  nav.dispose();
  expect(actions).toEqual(['confirm', 'down', 'right', 'left', 'confirm', 'back']);
});

test.each(['steer', 'throttle', 'brake'] as const)('a light %s movement claims the gamepad at its actual driving deadzone', control => {
  const pad = fakePad();
  let connected = true;
  const target = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }) as unknown as Window;
  const input = new InputManager(target, new GamepadInput(() => [connected ? pad : null]));
  const axis = control === 'steer';
  const set = (value: number) => {
    if (axis) pad.axes[0] = -value;
    else pad.buttons[control === 'throttle' ? 7 : 6].value = value;
  };
  set(axis ? .08 : .04);
  input.poll();
  expect(input.activeDevice).toBe('keyboard');
  set(axis ? .09 : .05);
  input.poll();
  expect(input.activeDevice).toBe('gamepad');
  expect(input.intent()[control]).toBeGreaterThan(0);
  expect(pad.buttons.every(button => !button.pressed)).toBe(true);
  connected = false;
  input.poll();
  expect(input.activeDevice).toBe('keyboard');
  input.dispose();
});
