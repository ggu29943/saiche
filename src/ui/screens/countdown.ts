import { keyHint } from '../components';
import { h } from '../dom';
import { S } from '../strings';

export class Countdown {
  private readonly lights = [0,1,2].map(()=>h('i'));
  private readonly go=h('strong',{class:'grid-go'},[S.hud.go]);
  private readonly hints=h('footer',{class:'grid-hints'});
  readonly element=h('div',{class:'grid-overlay'},[h('div',{class:'grid-display'},[
    h('div',{class:'panel grid-lamp-panel'},[h('div',{class:'unskew grid-lamps'},this.lights)]),this.go]),this.hints]);

  mount(parent: HTMLElement) {
    const entries=matchMedia('(pointer: coarse)').matches ? S.help.touch : S.help.keyboard;
    this.hints.replaceChildren(...entries.map(([key,label])=>keyHint(key,label)));
    this.update(1,0); parent.append(this.element);
  }
  update(count: number, raceTime: number) {
    this.element.hidden = count===4 && raceTime>=.8;
    this.element.style.opacity = count===4 ? String(Math.min(1,Math.max(0,(.8-raceTime)/.18))) : '1';
    this.lights.forEach((lamp,i)=>lamp.className=count===4?'green':i<count?'red':'');
    this.go.hidden=count!==4; this.hints.hidden=count===4;
  }
  unmount(){ this.element.remove(); }
}
