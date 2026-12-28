import { DRIFT_MAX_DEG } from '@/input/driftAssist';
import { clamp } from '@/math/scalar';
import { h } from './dom';
import { svg } from './minimap';
import { S } from './strings';
import { touchBoxesOverlap, type TouchBox } from './touchLayout';

const gap = 12;
const copy = S.hud;

// 候选位置只需取原点、障碍物外缘及其上方/左方一表宽高处，不逐像素搜索。
export function gaugePosition(box: TouchBox, bounds: TouchBox, obstacles: TouchBox[]) {
  const maxX = bounds.left + bounds.width - box.width;
  const maxY = bounds.top + bounds.height - box.height;
  if (maxX < bounds.left || maxY < bounds.top) return;
  const xs = [box.left, bounds.left, maxX], ys = [box.top, bounds.top, maxY];
  for (const b of obstacles) {
    xs.push(b.left + b.width + gap, b.left - gap - box.width);
    ys.push(b.top + b.height + gap, b.top - gap - box.height);
  }
  let best: { left: number; top: number } | undefined;
  let distance = Infinity;
  for (const left of xs) for (const top of ys) {
    if (left < bounds.left || left > maxX || top < bounds.top || top > maxY) continue;
    const d = (left - box.left) ** 2 + (top - box.top) ** 2;
    if (d >= distance) continue;
    const padded = { left: left - gap, top: top - gap, width: box.width + gap * 2, height: box.height + gap * 2 };
    if (!obstacles.some(b => touchBoxesOverlap(padded, b))) {
      best = { left, top };
      distance = d;
    }
  }
  return best;
}

function boxOf(el: HTMLElement): TouchBox {
  return { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
}

// 车左侧的四分之一圆。零度靠车，侧滑越深，亮带越向左上延伸。
export const markerRotation = (degrees: number) => 90 * clamp(degrees / DRIFT_MAX_DEG, 0, 1);

function arc(from: number, to: number, radius: number) {
  const point = (degrees: number) => {
    const angle = markerRotation(degrees) * Math.PI / 180;
    return [184 - radius * Math.sin(angle), 16 + radius * Math.cos(angle)].join(' ');
  };
  return 'M ' + point(from) + ' A ' + radius + ' ' + radius + ' 0 0 1 ' + point(to);
}

function makeArc() {
  const dial = svg('svg', { viewBox: '0 0 200 200', fill: 'none', 'aria-hidden': 'true' });
  const bands = ['good', 'amber', 'bad'].map((color, i) => {
    const attrs = {
      d: arc(i * 20 + .25, i * 20 + 19.75, 158), stroke: 'var(--' + color + ')', 'stroke-width': 12,
    };
    const fill = svg('path', { ...attrs, class: 'drift-band', pathLength: 1, 'stroke-dasharray': 1 });
    dial.append(svg('path', { ...attrs, 'stroke-dasharray': '4 2.72', opacity: .63 }), fill);
    return fill;
  });
  const marker = svg('g', { class: 'drift-marker', stroke: '#fff' });
  marker.append(svg('path', { d: 'M 184 151 L 184 191', 'stroke-width': 4 }),
    svg('path', { d: 'M 186 151 L 186 191', 'stroke-width': 1.5, stroke: '#171a20' }));
  dial.append(svg('path', { d: arc(10, 50, 172), stroke: '#fff', 'stroke-width': 1.8, opacity: .85 }), marker);
  return { dial, marker, bands };
}

export class DriftGauge {
  private readonly number = h('strong');
  private readonly arrow = h('span', { class: 'drift-arrow', role: 'img' });
  private readonly arc = makeArc();
  readonly element = h('div', { class: 'hud-drift' }, [
    this.arc.dial, h('span', { class: 'drift-description' }, [copy.drift, this.number, this.arrow]),
  ]);
  private until = -1;
  private lastAngle = 0;
  private viewport = '';

  update(angleDeg: number, time: number) {
    if (Math.abs(angleDeg) >= 5) this.until = time + .6;
    // 淡出和保留时间共用比赛时钟。掉帧时不能靠 CSS 的延迟 visibility 等待下一次绘制。
    if (time >= this.until + .18) {
      if (this.until >= 0) this.element.classList.remove('visible');
      this.until = -1;
      return;
    }
    if (!this.element.isConnected) return;
    const view = innerWidth + '/' + innerHeight + '/' + Boolean(this.element.closest('[data-touch]'));
    if (view !== this.viewport) {
      this.place();
      this.viewport = view;
    }
    this.element.classList.add('visible');
    const opacity = time <= this.until ? '' : String((this.until + .18 - time) / .18);
    if (this.element.style.opacity !== opacity) this.element.style.opacity = opacity;
    const angle = Math.sign(angleDeg) * Math.round(Math.abs(angleDeg));
    if (angle === this.lastAngle) return;
    this.lastAngle = angle;
    const degrees = Math.abs(angle);
    this.number.textContent = copy.degrees(degrees);
    this.arrow.hidden = angle === 0;
    this.arrow.setAttribute('aria-label', angle < 0 ? copy.tailLeft : copy.tailRight);
    this.element.dataset.zone = degrees <= 20 ? 'green' : degrees <= 40 ? 'yellow' : 'red';
    this.arc.bands.forEach((band, i) => {
      band.setAttribute('stroke-dashoffset', String(1 - clamp(degrees / 20 - i, 0, 1)));
    });
    this.arc.marker.setAttribute('transform', 'rotate(' + markerRotation(degrees) + ' 184 16)');
  }

  // 仅第一次显示和视口改变时读布局。编辑触屏布局后返回比赛会重新创建 HUD。
  private place() {
    const hud = this.element.parentElement!;
    const lap = boxOf(hud.querySelector<HTMLElement>('.hud-lap')!);
    const speed = boxOf(hud.querySelector<HTMLElement>('.hud-instruments')!);
    const surface = document.querySelector<HTMLElement>('.touch-overlay:not([hidden]) .touch-surface');
    const padding = surface && getComputedStyle(surface);
    const left = padding ? Math.max(24, parseFloat(padding.paddingLeft) + 14) : 24;
    const top = padding ? parseFloat(padding.paddingTop) + 14 : 24;
    const bottom = padding ? parseFloat(padding.paddingBottom) + 12 : 24;
    const obstacles = [lap, speed];
    surface?.querySelectorAll<HTMLElement>('.touch-control').forEach(control => {
      const box = boxOf(control);
      // 包括斜切外沿、拖动条上方的文字和工具按钮的热区。
      const extra = Math.ceil(box.height * .09) + 5;
      const above = control.dataset.mode === 'bar' ? 16 : 5;
      obstacles.push({ left: box.left - extra, width: box.width + 2 * extra, top: box.top - above, height: box.height + above + 5 });
    });
    const bounds = { left, top, width: hud.clientWidth / 2 - left - 70, height: hud.clientHeight - top - bottom };
    for (const compact of [false, true]) {
      this.element.classList.toggle('compact', compact);
      const box = boxOf(this.element);
      // 以车为参照，先放在车身左上方；非宽屏多给车身留一点横向空间。
      box.left = Math.min(.355 * hud.clientWidth, hud.clientWidth / 2 - .29 * hud.clientHeight) - box.width;
      box.top = .56 * hud.clientHeight - box.height;
      const point = gaugePosition(box, bounds, obstacles);
      if (point) {
        this.element.style.left = point.left + 'px';
        this.element.style.top = point.top + 'px';
        this.element.style.visibility = '';
        return;
      }
    }
    // 极端自定义布局没有空位时，保证原有控件可见。
    this.element.style.visibility = 'hidden';
  }
}
