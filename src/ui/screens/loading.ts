import { CARS, trackData } from '@/data';
import type { LoadStep } from '@/game/raceScene';
import { Track } from '@/track/track';
import { h } from '../dom';
import { svg } from '../minimap';
import type { Selection } from '../selection';
import { loadingStrings as text, S } from '../strings';
import type { Screen } from './screen';
import { trackFacts } from './trackSelect';

function point(value: number, radius: number) {
  const angle=(135+value/8*270)*Math.PI/180;
  return [260+Math.cos(angle)*radius,260+Math.sin(angle)*radius];
}
function arc(from: number,to: number,r: number) {
  return 'M '+point(from,r).join(' ')+' A '+r+' '+r+' 0 '+(to-from>16/3?1:0)+' 1 '+point(to,r).join(' ');
}

export class LoadingScreen implements Screen {
  readonly id='loading';
  private root?: HTMLElement;
  private readonly percent=h('strong',{class:'load-percent num'});
  private readonly step=h('span',{class:'load-step'});
  private readonly fill=svg('path',{d:arc(0,8,208),pathLength:1,'stroke-dasharray':1,stroke:'url(#rpm-fill)','stroke-width':9,fill:'none'});
  private readonly needle=svg('path',{d:'M 405 258 L 465 260 L 405 264 Z',fill:'var(--accent)'});
  constructor(private readonly selection: Selection) {}
  mount(parent: HTMLElement) {
    const track=new Track(trackData(this.selection.trackId)), car=CARS[this.selection.carId];
    const dial=svg('svg',{viewBox:'0 0 520 520','aria-hidden':'true'});
    const defs=svg('defs'), gradient=svg('linearGradient',{id:'rpm-fill',x1:'0%',x2:'100%',y1:'80%',y2:'20%'});
    gradient.append(svg('stop',{offset:'0%','stop-color':'#FFB020'}),svg('stop',{offset:'100%','stop-color':'#FF4D2E'}));
    defs.append(gradient); dial.append(defs,svg('path',{d:arc(0,8,208),stroke:'rgba(255,255,255,.17)','stroke-width':9,fill:'none'}),
      svg('path',{d:arc(7,8,220),stroke:'#FF453A','stroke-width':4,fill:'none'}),this.fill);
    for(let i=0;i<=40;i++) {
      const v=i/5, major=i%5===0, [x1,y1]=point(v,major?174:185),[x2,y2]=point(v,197);
      dial.append(svg('line',{x1,y1,x2,y2,stroke:i>=35?'#FF5A49':'#C5C8CD','stroke-width':major?3:1}));
      if(major) {
        const [x,y]=point(v,154),label=svg('text',{x,y,fill:i>=35?'#FF5A49':'#EEE','text-anchor':'middle','dominant-baseline':'middle'});
        label.textContent=String(v);dial.append(label);
      }
    }
    dial.append(this.needle);
    this.root=h('main',{class:'menu-stage load-screen'},[
      h('div',{class:'load-copy'},[h('p',{class:'load-kicker'},[text.starting]),h('h1',{},[track.data.name]),
        h('p',{class:'load-description'},[track.data.description]),h('div',{class:'load-tags'},[...trackFacts(track),car.name].map(v=>
          h('span',{class:'tag'},[h('span',{class:'unskew'},[v])])))]),
      h('div',{class:'load-dial',role:'progressbar','aria-valuemin':0,'aria-valuemax':100},[dial,
        h('div',{class:'dial-centre'},[h('small',{},[text.rpm]),this.percent,this.step])]),
      h('aside',{class:'load-tip'},[h('b',{},[text.tip]),h('span',{},[text.tips[car.drivetrain.type]])])]);
    parent.style.backgroundImage='linear-gradient(rgba(5,7,10,.45),rgba(5,7,10,.45)),url("'+import.meta.env.BASE_URL+'assets/ui/load-'+track.data.id+'.webp")';
    parent.classList.add('load-background'); parent.append(this.root); this.update(0,'assets');
  }
  update(value: number, step: LoadStep) {
    const percent=Math.round(value*100);
    this.percent.textContent=percent+'%'; this.step.textContent=S.loading[step];
    this.root?.querySelector('[role=progressbar]')?.setAttribute('aria-valuenow',String(percent));
    this.fill.setAttribute('stroke-dashoffset',String(1-value));
    this.needle.setAttribute('transform','rotate('+(135+270*value)+' 260 260)');
  }
  /** 联机：自己加载完了，等别人。 */
  waiting(note: string) { this.step.textContent = note; }
  unmount() { this.root?.remove(); }
}
