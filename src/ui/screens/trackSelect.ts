import { CAR_IDS, CARS, TRACK_IDS, TRACKS } from '@/data';
import { formatLap } from '@/game/formatTime';
import { bestRecordKey, getJSON, type BestRecord } from '@/game/storage';
import { pmod } from '@/math/scalar';
import { Track } from '@/track/track';
import { button, keyHint, panel } from '../components';
import { h, type MenuAction } from '../dom';
import { circuitMap } from '../minimap';
import { arrows, stepBar, type Selection } from '../selection';
import { S, menuStrings, selectionStrings as text } from '../strings';
import type { Screen } from './screen';

export function trackFacts(track: Track) {
  const heights = track.pos.map(p=>p[1]);
  return [(track.length/1000).toFixed(2)+' km', Math.round(Math.max(...heights)-Math.min(...heights))+' m', S.track.time[track.data.id]];
}

export class TrackSelect implements Screen {
  readonly id = 'trackSelect';
  private readonly tracks = new Map<string,Track>();
  private root?: HTMLElement;
  constructor(private readonly selection: Selection, private readonly next: () => void, private readonly back: () => void) {}
  mount(parent: HTMLElement) {
    this.root=h('main',{class:'menu-stage track-select'}); parent.append(this.root); this.refresh();
  }
  private refresh() {
    const id = this.selection.trackId;
    if (!this.tracks.has(id)) this.tracks.set(id,new Track(TRACKS[id]));
    const track = this.tracks.get(id)!;
    const records = CAR_IDS.flatMap(car => {
      const time = getJSON<BestRecord>(bestRecordKey(id,car))?.lapMs;
      const selected = car===this.selection.carId ? 'current-car' : '';
      return [h('dt',{class:selected},[CARS[car].name]),h('dd',{class:'num '+selected},[time && time>0 ? formatLap(time) : S.empty])];
    });
    const facts = trackFacts(track);
    this.root!.replaceChildren(stepBar(2),h('div',{class:'circuit-chart'},[circuitMap(track,540,38)]),
      panel('selection-info track-info',[h('span',{class:'drive-tag'},[S.track.time[id]]),h('h1',{},[track.data.name]),
        h('p',{class:'selection-description'},[track.data.description]),h('dl',{class:'track-facts'},[
          h('dt',{},[S.track.length]),h('dd',{class:'num'},[facts[0]]),h('dt',{},[S.track.elevation]),h('dd',{class:'num'},[facts[1]])]),
        h('h2',{},[S.track.bests]),h('dl',{class:'track-records'},records)]),
      ...arrows(d=>this.change(d)),h('footer',{class:'select-footer'},[
        h('div',{class:'select-pages'},TRACK_IDS.map(trackId=>h('i',{class:trackId===id?'selected':''}))),
        keyHint('← →',text.track),keyHint('Esc',menuStrings.back)]),button(S.settings.back,this.back,'select-back'),
      button(text.confirm,this.next,'select-confirm'));
  }
  private change(dir: -1 | 1) {
    this.selection.trackId=TRACK_IDS[pmod(TRACK_IDS.indexOf(this.selection.trackId)+dir,TRACK_IDS.length)]; this.refresh();
  }
  onAction(a: MenuAction) {
    if(a==='left'||a==='right') this.change(a==='left'?-1:1);
    if(a==='confirm') this.next();
    if(a==='back') this.back();
  }
  unmount() { this.root?.remove(); }
}
