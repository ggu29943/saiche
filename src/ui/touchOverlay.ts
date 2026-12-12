import type { TouchInput, TouchTarget } from '@/input/touch';
import { h } from './dom';
import { applyHudLayout } from './hud';
import { STEER_KNOB_WIDTH, TOUCH_IDS, readTouchLayout, touchBox, type TouchLayout } from './touchLayout';
import { TouchPads } from './touchPads';

export class TouchOverlay {
  private readonly pads = new TouchPads();
  private layout = readTouchLayout();
  readonly element = h('div', { class: 'touch-overlay', hidden: true }, [this.pads.element]);

  constructor(private readonly input: TouchInput, private readonly activate: () => void) {
    applyHudLayout(document.documentElement, this.layout.hud);
    for (const id of TOUCH_IDS) this.bind(this.pads.controls[id], id);
    this.bind(this.pads.leftKey, 'steerLeft');
    this.bind(this.pads.rightKey, 'steerRight');
    // 正常情况下每根手指的 pointerup 先于 touchend 到达；最后一根手指离开时若还有按着的键，说明抬起消息丢了。
    const allUp = (event: TouchEvent) => {
      if (event.touches.length === 0 && this.input.releaseAll()) this.draw();
    };
    window.addEventListener('touchend', allUp, { capture: true, passive: true });
    window.addEventListener('touchcancel', allUp, { capture: true, passive: true });
    window.addEventListener('resize', () => {
      if (this.element.hidden) return;
      this.input.clear();
      this.pads.layout(this.layout);
      this.draw();
    });
  }

  setLayout(layout: TouchLayout) {
    this.layout = layout;
    applyHudLayout(document.documentElement, layout.hud);
    if (!this.element.hidden) this.pads.layout(layout);
  }

  private bind(element: HTMLElement, control: TouchTarget) {
    element.onpointerdown = event => {
      if (event.pointerType !== 'touch' || this.element.hidden ||
          (control === 'steer' && this.layout.steerMode !== 'bar')) return;
      let axis;
      if (control === 'steer') {
        const placement = this.layout.controls.steer;
        const { left, width } = touchBox('steer', placement, this.pads.viewport());
        axis = { x: event.clientX, center: left + width / 2, range: (width - STEER_KNOB_WIDTH * placement.scale) / 2 };
      }
      this.activate();
      if (!this.input.press(control, event.pointerId, axis)) return;
      if (event.isTrusted) element.setPointerCapture(event.pointerId);
      event.preventDefault();
      this.draw();
    };
    if (control === 'steer') element.onpointermove = event => {
      if (event.pointerType !== 'touch') return;
      this.input.move(event.pointerId, event.clientX);
      this.draw();
    };
    element.onpointerup = event => {
      if (event.pointerType !== 'touch') return;
      this.input.release(event.pointerId);
      this.draw();
    };
    const cancel = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') return;
      this.input.release(event.pointerId, true);
      this.draw();
    };
    element.onpointercancel = cancel;
    element.onlostpointercapture = cancel;
  }

  setVisible(visible: boolean) {
    if (this.element.hidden === !visible) return;
    this.element.hidden = !visible;
    if (visible) this.pads.layout(this.layout);
    else this.input.clear();
    this.draw();
  }

  draw() {
    this.pads.setSteering(this.input.steering);
    for (const id of TOUCH_IDS) this.pads.controls[id].classList.toggle('held', this.input.held(id));
    this.pads.leftKey.classList.toggle('held', this.input.held('steerLeft'));
    this.pads.rightKey.classList.toggle('held', this.input.held('steerRight'));
  }
}
