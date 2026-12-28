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

// 车左侧的四分之一圆。零度靠车，侧滑越深，指针越向左上旋转。
export const markerRotation = (degrees: number) => 90 * clamp(degrees / DRIFT_MAX_DEG, 0, 1);

function arcPoint(degrees: number, radius: number) {
  const angle = markerRotation(degrees) * Math.PI / 180;
  return [184 - radius * Math.sin(angle), 16 + radius * Math.cos(angle)];
}

function arc(from: number, to: number, radius: number) {
  return 'M ' + arcPoint(from, radius).join(' ') + ' A ' + radius + ' ' + radius + ' 0 0 1 ' + arcPoint(to, radius).join(' ');
}

let nextDialId = 0;
function makeArc() {
  const dial = svg('svg', { viewBox: '0 0 200 200', fill: 'none', 'aria-hidden': 'true' });
  const id = ++nextDialId, bandId = 'drift-color-' + id, needleId = 'drift-needle-' + id;
  const defs = svg('defs');
  const color = svg('linearGradient', {
    id: bandId, gradientUnits: 'userSpaceOnUse', x1: 184, y1: 174, x2: 26, y2: 16,
  });
  for (const [offset, ink] of [[0, 'good'], [.5, 'amber'], [1, 'bad']] as const)
    color.append(svg('stop', { offset, 'stop-color': 'var(--' + ink + ')' }));
  const needle = svg('linearGradient', {
    id: needleId, gradientUnits: 'userSpaceOnUse', x1: 184, y1: 16, x2: 184, y2: 181,
  });
  for (const [offset, opacity] of [[0, 0], [.18, 0], [.65, .45], [1, .88]])
    needle.append(svg('stop', { offset, 'stop-color': '#fff', 'stop-opacity': opacity }));
  defs.append(color, needle);
  dial.append(defs, svg('path', {
    class: 'drift-arc', d: arc(0, DRIFT_MAX_DEG, 158), stroke: 'url(#' + bandId + ')',
    'stroke-width': 9, opacity: .82,
  }));
  const ticks = svg('g', { class: 'drift-ticks', stroke: '#fff', opacity: .8 });
  for (let degrees = 0; degrees <= DRIFT_MAX_DEG; degrees += 5) {
    const major = degrees % 20 === 0;
    const [x1, y1] = arcPoint(degrees, 167), [x2, y2] = arcPoint(degrees, major ? 177 : 173);
    ticks.append(svg('line', { x1, y1, x2, y2, 'stroke-width': major ? 2.4 : 1.5 }));
  }
  const marker = svg('g', { class: 'drift-marker', transform: 'rotate(0 184 16)' });
  marker.append(svg('path', { d: 'M 184 16 L 181 167 L 184 181 L 187 167 Z', fill: 'url(#' + needleId + ')' }));
  dial.append(ticks, marker);
  return { dial, marker };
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
  private lastRotation = 0;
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
    // 指针使用未取整的角度，读数与三级区间保留原有逻辑。
    const rotation = markerRotation(Math.abs(angleDeg));
    if (rotation !== this.lastRotation) {
      this.arc.marker.setAttribute('transform', 'rotate(' + rotation + ' 184 16)');
      this.lastRotation = rotation;
    }
    const angle = Math.sign(angleDeg) * Math.round(Math.abs(angleDeg));
    if (angle === this.lastAngle) return;
    this.lastAngle = angle;
    const degrees = Math.abs(angle);
    this.number.textContent = copy.degrees(degrees);
    this.arrow.hidden = angle === 0;
    this.arrow.setAttribute('aria-label', angle < 0 ? copy.tailLeft : copy.tailRight);
    this.element.dataset.zone = degrees <= 20 ? 'green' : degrees <= 40 ? 'yellow' : 'red';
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
