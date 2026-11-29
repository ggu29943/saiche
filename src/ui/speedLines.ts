import { mulberry32 } from '@/math/rng';
import { clamp } from '@/math/scalar';
import { h } from './dom';

export const MENU_WIDTH = 1440;
export const MENU_HEIGHT = 810;

export class SpeedLines {
  readonly canvas = h('canvas', { class: 'menu-speed-lines', 'aria-hidden': 'true' });
  private readonly context = this.canvas.getContext('2d');
  private readonly motion = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly rng = mulberry32(42);
  private readonly lines = Array.from({ length: 45 }, () => {
    const angle = this.rng() * Math.PI * 2;
    return {
      dx: Math.cos(angle), dy: Math.sin(angle), distance: 0, edge: 0,
      length: 60 + 260 * this.rng(), width: 1 + 2 * this.rng(),
    };
  });
  private width = MENU_WIDTH;
  private height = MENU_HEIGHT;
  private originX = MENU_WIDTH * .62;
  private originY = MENU_HEIGHT * .50;

  resize(scale: number) {
    const density = Math.min(2, devicePixelRatio);
    this.canvas.width = Math.round(innerWidth * density);
    this.canvas.height = Math.round(innerHeight * density);
    this.width = innerWidth / scale;
    this.height = innerHeight / scale;
    this.originX = this.width * .62;
    this.originY = this.height * .50;
    this.context?.setTransform(scale * density, 0, 0, scale * density, 0, 0);
    for (const line of this.lines) {
      const edgeX = ((line.dx > 0 ? this.width : 0) - this.originX) / line.dx;
      const edgeY = ((line.dy > 0 ? this.height : 0) - this.originY) / line.dy;
      line.edge = Math.min(edgeX, edgeY);
      line.distance = this.rng() * (line.edge + line.length);
    }
  }

  draw(dt: number) {
    const context = this.context;
    if (!context) return;
    this.canvas.hidden = this.motion.matches;
    if (this.motion.matches) return;
    const { originX: x, originY: y } = this;
    context.clearRect(0, 0, this.width, this.height);
    for (const line of this.lines) {
      line.distance += 1400 * dt;
      if (line.distance - line.length > line.edge) line.distance = 32 + 94 * this.rng();
      const tail = Math.max(0, line.distance - line.length);
      const x0 = x + line.dx * tail, y0 = y + line.dy * tail;
      const x1 = x + line.dx * line.distance, y1 = y + line.dy * line.distance;
      const fade = context.createLinearGradient(x0, y0, x1, y1);
      fade.addColorStop(0, 'rgba(255,230,200,0)');
      fade.addColorStop(1, 'rgba(255,230,200,.5)');
      context.globalAlpha = clamp((line.distance - 118) / 230, 0, 1);
      context.strokeStyle = fade;
      context.lineWidth = line.width;
      context.beginPath();
      context.moveTo(x0, y0);
      context.lineTo(x1, y1);
      context.stroke();
    }
    context.globalAlpha = 1;
  }
}
