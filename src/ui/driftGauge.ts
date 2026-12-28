import { DRIFT_MAX_DEG } from '@/input/driftAssist';
import { clamp } from '@/math/scalar';
import { panel } from './components';
import { h } from './dom';
import { tachSegments } from './selection';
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

export class DriftGauge {
  private readonly number = h('strong', { class: 'num' });
  private readonly arrow = h('i', { class: 'drift-arrow' });
  private readonly scale = tachSegments();
  private readonly bars = this.scale.querySelectorAll('i');
  readonly element = panel('hud-drift', [
    h('div', { class: 'drift-reading' }, [
      h('span', {}, [h('b', {}, [copy.driftEn]), copy.drift]), this.number, this.arrow,
    ]),
    this.scale,
    h('div', { class: 'num drift-ticks' }, [0, 20, 40, DRIFT_MAX_DEG].map(n => h('span', {}, [copy.degrees(n)]))),
  ]);
  private until = -1;
  private lastAngle = 0;
  private viewport = '';

  update(angleDeg: number, time: number) {
    if (Math.abs(angleDeg) >= 5) this.until = time + .6;
    if (time > this.until) {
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
    this.element.classList.toggle('visible', true);
    const angle = Math.sign(angleDeg) * Math.round(Math.abs(angleDeg));
    if (angle === this.lastAngle) return;
    this.lastAngle = angle;
    const degrees = Math.abs(angle);
    this.number.textContent = copy.degrees(degrees);
    this.arrow.hidden = angle === 0;
    this.arrow.classList.toggle('left', angle < 0);
    this.arrow.setAttribute('aria-label', angle < 0 ? copy.tailLeft : copy.tailRight);
    this.element.dataset.zone = degrees <= 20 ? 'green' : degrees <= 40 ? 'yellow' : 'red';
    const lit = clamp(Math.ceil(degrees / DRIFT_MAX_DEG * this.bars.length), 0, this.bars.length);
    this.bars.forEach((bar, i) => bar.classList.toggle('lit', i < lit));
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
    const preferred = lap.left < left + lap.width ? lap.top + lap.height + gap : top;
    for (const compact of [false, true]) {
      this.element.classList.toggle('compact', compact);
      const point = gaugePosition({ ...boxOf(this.element), left, top: preferred }, bounds, obstacles);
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
