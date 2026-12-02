import type { TouchControl, TouchInput } from '@/input/touch';
import { h } from './dom';
import { S } from './strings';

export class TouchOverlay {
  private readonly ring = h('div', { class: 'touch-ring', hidden: true, 'aria-hidden': 'true' });
  private readonly knob = h('div', { class: 'touch-knob', hidden: true, 'aria-hidden': 'true' });
  private readonly buttons = new Map<TouchControl, HTMLButtonElement>();
  readonly element = h('div', { class: 'touch-overlay', hidden: true });

  constructor(private readonly input: TouchInput, private readonly activate: () => void) {
    const steer = h('div', { class: 'touch-steer', 'aria-hidden': 'true' });
    this.bind(steer, 'steer');
    const tools = h('div', { class: 'touch-tools' }, [
      this.button('pause', S.touch.pause, '⏸'), this.button('camera', S.touch.camera, '🎥'),
      this.button('reset', S.touch.reset, '↺'),
    ]);
    this.element.append(steer, this.ring, this.knob, tools,
      this.button('throttle', S.touch.throttle), this.button('brake', S.touch.brake),
      this.button('handbrake', S.touch.handbrake));
  }

  private button(control: TouchControl, name: string, label = name) {
    const button = h('button', { class: `touch-button touch-${control}`, type: 'button', 'aria-label': name, tabindex: -1 }, [label]);
    this.buttons.set(control, button);
    this.bind(button, control);
    return button;
  }

  private bind(element: HTMLElement, control: TouchControl) {
    element.onpointerdown = event => {
      if (event.pointerType !== 'touch') return;
      this.activate();
      if (!this.input.press(control, event.pointerId, event.clientX, event.clientY)) return;
      if (event.isTrusted) element.setPointerCapture(event.pointerId);
      event.preventDefault();
      this.draw();
    };
    element.onpointermove = event => {
      this.input.move(event.pointerId, event.clientX);
      if (control === 'steer') this.draw();
    };
    element.onpointerup = event => { this.input.release(event.pointerId); this.draw(); };
    const cancel = (event: PointerEvent) => { this.input.release(event.pointerId, true); this.draw(); };
    element.onpointercancel = cancel;
    element.onlostpointercapture = cancel;
  }

  setVisible(visible: boolean) {
    if (this.element.hidden === !visible) return;
    this.element.hidden = !visible;
    if (!visible) this.input.clear();
    this.draw();
  }

  draw() {
    const origin = this.input.steering;
    this.ring.hidden = this.knob.hidden = !origin;
    if (origin) {
      this.ring.style.left = origin.x + 'px';
      this.knob.style.left = origin.x + origin.offset + 'px';
      this.ring.style.top = this.knob.style.top = origin.y + 'px';
    }
    for (const [action, button] of this.buttons) button.classList.toggle('held', this.input.held(action));
  }
}
