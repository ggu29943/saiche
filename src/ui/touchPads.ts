import type { TouchControl } from '@/input/touch';
import { h } from './dom';
import { S } from './strings';
import { STEER_KNOB_WIDTH, TOUCH_IDS, touchBox, touchSize, type TouchBox, type TouchLayout, type TouchViewport } from './touchLayout';

const svgNS = 'http://www.w3.org/2000/svg';
function svgElement<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>) {
  const element = document.createElementNS(svgNS, name);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  return element;
}

function icon(width: number, height: number, viewBox: string, children: SVGElement[]) {
  const svg = svgElement('svg', { width, height, viewBox, 'aria-hidden': 'true' });
  svg.append(...children);
  return svg;
}

const stroke = (d: string, width: number, color = '#fff') =>
  svgElement('path', { d, fill: 'none', stroke: color, 'stroke-width': width });

function button(id: Exclude<TouchControl, 'steer'>, graphic: SVGElement, label?: string, sub?: string) {
  const content = h('span', { class: 'unskew touch-copy' }, [
    graphic, label && h('span', { class: 'touch-label' }, [label]),
    sub && h('span', { class: 'touch-subtitle' }, [sub]),
  ]);
  return h('button', {
    type: 'button', class: `touch-control touch-button touch-${id}`, 'data-control': id, 'aria-label': S.touch[id], tabindex: -1,
  }, [h('span', { class: 'touch-face' }, [h('span', { class: 'touch-pad' }, [content])])]);
}

export function placeTouchBox(element: HTMLElement, box: TouchBox) {
  element.style.left = box.left + 'px';
  element.style.top = box.top + 'px';
  element.style.width = box.width + 'px';
  element.style.height = box.height + 'px';
}

export class TouchPads {
  readonly element = h('div', { class: 'touch-surface' });
  readonly leftKey = this.steerKey('left');
  readonly rightKey = this.steerKey('right');
  readonly controls: Record<TouchControl, HTMLElement>;
  private steering = NaN;

  constructor() {
    const steer = h('div', { class: 'touch-control touch-steer', 'data-control': 'steer' }, [
      h('div', { class: 'touch-face' }, [
        h('div', { class: 'touch-pad touch-bar', 'aria-hidden': 'true' }, [
          h('span', { class: 'touch-fill' }),
          h('span', { class: 'unskew touch-chevron left' }, [S.touch.leftGlyph]),
          h('span', { class: 'unskew touch-chevron right' }, [S.touch.rightGlyph]),
        ]),
        h('span', { class: 'touch-knob', 'aria-hidden': 'true' }),
        h('span', { class: 'touch-caption touch-subtitle' }, [S.touch.drag]),
        h('div', { class: 'touch-steer-buttons' }, [this.leftKey, this.rightKey]),
      ]),
    ]);
    this.controls = {
      throttle: button('throttle', icon(26, 30, '0 0 26 30', [
        stroke('M3 13 L13 3 L23 13 M3 21 L13 11 L23 21 M3 29 L13 19 L23 29', 2.6),
      ]), S.touch.throttle, S.touch.throttleSub),
      brake: button('brake', icon(22, 18, '0 0 22 18', [
        stroke('M3 3 L11 11 L19 3 M3 9 L11 17 L19 9', 2.2),
      ]), S.touch.brake, S.touch.brakeSub),
      handbrake: button('handbrake', icon(20, 12, '0 0 20 12', [
        stroke('M2 10 L10 2 L18 10', 2.2, '#FFB020'),
      ]), S.touch.handbrake),
      steer,
      pause: button('pause', icon(13, 13, '0 0 14 14', [2, 8.5].map(x =>
        svgElement('rect', { x, y: 1, width: 3.5, height: 12, fill: '#fff' })))),
      camera: button('camera', icon(18, 13, '0 0 18 13', [
        svgElement('rect', { x: 1, y: 2, width: 11, height: 9, rx: 1.5, fill: 'none', stroke: '#fff', 'stroke-width': 1.6 }),
        svgElement('path', { d: 'M12 5.5 L17 3 V10 L12 7.5Z', fill: '#fff' }),
      ])),
      reset: button('reset', icon(15, 15, '0 0 16 16', [
        stroke('M13 8a5 5 0 1 1-1.6-3.7', 1.8), stroke('M12.6 1.5 V5 H9.1', 1.8),
      ])),
    };
    for (const id of TOUCH_IDS) {
      const control = this.controls[id], { width, height } = touchSize(id);
      control.style.setProperty('--touch-width', width + 'px');
      control.style.setProperty('--touch-height', height + 'px');
      this.element.append(control);
    }
    this.setSteering(0);
  }

  private steerKey(side: 'left' | 'right') {
    const symbol = side === 'left' ? S.touch.leftGlyph : S.touch.rightGlyph;
    return h('button', {
      class: `touch-pad touch-steer-key ${side}`, type: 'button', 'aria-label': S.touch[side], tabindex: -1,
    }, [h('span', { class: 'unskew touch-copy' }, [symbol])]);
  }

  viewport(): TouchViewport {
    const style = getComputedStyle(this.element);
    return {
      width: this.element.clientWidth, height: this.element.clientHeight,
      insets: {
        left: parseFloat(style.paddingLeft), top: parseFloat(style.paddingTop),
        right: parseFloat(style.paddingRight), bottom: parseFloat(style.paddingBottom),
      },
    };
  }

  layout(layout: TouchLayout, viewport = this.viewport()) {
    this.controls.steer.dataset.mode = layout.steerMode;
    for (const id of TOUCH_IDS) {
      const placement = layout.controls[id];
      this.place(id, touchBox(id, placement, viewport), placement.scale, placement.opacity);
    }
  }

  place(id: TouchControl, box: TouchBox, scale: number, opacity: number) {
    const control = this.controls[id];
    placeTouchBox(control, box);
    control.style.setProperty('--touch-scale', String(scale));
    control.style.opacity = String(opacity);
  }

  setSteering(steer: number) {
    if (steer === this.steering) return;
    this.steering = steer;
    const bar = this.controls.steer;
    const width = touchSize('steer').width;
    const travel = -steer * (width - STEER_KNOB_WIDTH) / 2;
    bar.dataset.steer = steer.toFixed(2);
    bar.style.setProperty('--knob-x', width / 2 + travel + 'px');
    bar.style.setProperty('--fill-width', Math.abs(travel) + 'px');
    bar.style.setProperty('--fill-from', 'calc(50% + ' + Math.min(0, travel) + 'px)');
  }
}
