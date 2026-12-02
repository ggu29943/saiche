import { CAR_IDS, CARS } from '@/data';
import * as settings from '@/game/settings';
import { pmod } from '@/math/scalar';
import type { Showroom } from '@/render/showroom';
import { button, keyHint, panel } from '../components';
import { h, type MenuAction } from '../dom';
import { arrows, stepBar, tachSegments, type Selection } from '../selection';
import { S, carAccelerationSeconds, menuStrings, selectionStrings as text } from '../strings';
import type { Screen } from './screen';

export class CarSelect implements Screen {
  readonly id = 'carSelect';
  private root?: HTMLElement;
  private info = panel('selection-info car-info', []);
  private readonly pages = h('div', {class:'select-pages'});
  private confirmTimer?: number;

  constructor(private readonly selection: Selection, private readonly showroom: () => Showroom | undefined,
    private readonly next: () => void, private readonly back: () => void) {}

  mount(parent: HTMLElement) {
    const drag = h('div',{class:'showroom-drag'});
    let lastX = 0;
    drag.onpointerdown = e => { drag.setPointerCapture(e.pointerId); lastX=e.clientX; this.showroom()?.drag(0,true); };
    drag.onpointermove = e => { if (drag.hasPointerCapture(e.pointerId)) {
      this.showroom()?.drag(e.clientX-lastX,true); lastX=e.clientX;
    } };
    drag.onlostpointercapture = () => this.showroom()?.drag(0,false);
    this.root = h('main',{class:'menu-stage car-select'},[stepBar(1),drag,this.info,...arrows(d => this.change(d)),
      h('footer',{class:'select-footer'},[this.pages,keyHint('← →',text.changeCar),keyHint('↑ ↓',text.changePaint),
        keyHint('Esc',menuStrings.back)]),button(S.settings.back,this.back,'select-back'),
      button(text.confirm,() => this.confirm(),'select-confirm')]);
    parent.append(this.root); this.refresh();
  }

  private refresh() {
    const cfg = CARS[this.selection.carId], curve = cfg.engine.torqueCurve;
    const power = Math.round(Math.max(...curve.map(([rpm,t]) => rpm*t))/9549);
    const torque = Math.max(...curve.map(([,t]) => t));
    const accel = carAccelerationSeconds[cfg.id];
    const stat = (label: string, value: string, ratio: number, high = false) => {
      const meter = tachSegments(), lit = Math.round(Math.min(1,ratio)*24);
      Array.from(meter.children).forEach((el,i) => {
        el.className = i >= lit ? '' : high && i >= 18 ? 'lit amber' : 'lit';
      });
      return h('div',{class:'car-stat'},[h('div',{},[h('span',{},[label]),h('strong',{class:'num'},[value])]),meter]);
    };
    this.info.firstElementChild!.replaceChildren(h('span',{class:'drive-tag'},[S.car.drive[cfg.drivetrain.type]]),
      h('h1',{},[cfg.name]),h('p',{class:'selection-description'},[cfg.description]),
      stat(S.car.power,power+' kW',power/320,true),stat(S.car.torque,torque+' N·m',torque/550,true),
      stat(S.car.mass,cfg.mass+' kg',cfg.mass/1600),stat(S.car.accel,accel.toFixed(1)+' s',(8-accel)/4),
      h('div',{class:'paint-label'},[S.car.paint]),h('div',{class:'paint-swatches'},cfg.visual.paints.map((color,i) => {
        const el = button('',() => this.paint(i),'swatch'); el.style.backgroundColor = color;
        el.setAttribute('aria-label',text.paintNumber(i+1)); return el;
      })));
    this.pages.replaceChildren(...CAR_IDS.map(id => h('i',{class:id === cfg.id ? 'selected' : ''})));
    this.reflectPaint();
  }

  private reflectPaint() {
    const paint = settings.get().paint[this.selection.carId];
    this.info.querySelectorAll('.swatch').forEach((el,i) => el.setAttribute('aria-pressed',String(i === paint)));
  }

  paint(index: number) {
    const id = this.selection.carId;
    if (!Number.isInteger(index) || !CARS[id].visual.paints[index]) return;
    settings.update({paint:{[id]:index}});
    this.showroom()?.select(id,index); this.reflectPaint();
  }

  private change(dir: -1 | 1) {
    if (this.confirmTimer !== undefined) return;
    const id = this.selection.carId = CAR_IDS[pmod(CAR_IDS.indexOf(this.selection.carId)+dir,CAR_IDS.length)];
    this.showroom()?.select(id,settings.get().paint[id],dir);
    this.refresh();
  }

  private confirm() {
    if (this.confirmTimer !== undefined) return;
    this.showroom()?.confirm();
    this.confirmTimer = window.setTimeout(this.next,250);
  }

  onAction(action: MenuAction) {
    if (action === 'back') this.back();
    if (action === 'left' || action === 'right') this.change(action === 'left' ? -1 : 1);
    if (action === 'up' || action === 'down') {
      const id = this.selection.carId;
      this.paint(pmod(settings.get().paint[id] + (action === 'down' ? 1 : -1), CARS[id].visual.paints.length));
    }
    if (action === 'confirm') this.confirm();
  }

  unmount() { clearTimeout(this.confirmTimer); this.confirmTimer=undefined; this.root?.remove(); }
}
