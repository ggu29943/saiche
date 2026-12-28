import { CAR_IDS, CARS, SOLO_TRACK_IDS } from '@/data';
import { formatLap } from '@/game/formatTime';
import { friendsOn } from '@/game/ghostLibrary';
import { bestRecordKey, getJSON, type BestRecord } from '@/game/storage';
import { pmod } from '@/math/scalar';
import type { Track } from '@/track/track';
import { button, keyHint, panel } from '../components';
import { h, type MenuAction } from '../dom';
import { circuitMap } from '../minimap';
import { arrows, menuTrack, stepBar, type Selection } from '../selection';
import { S, menuStrings, selectionStrings as text } from '../strings';
import type { Screen } from './screen';

export function trackFacts(track: Track) {
  const heights = track.pos.map(p=>p[1]);
  if (track.data.endless) return ['∞ km', '0 m', '时间可调'];
  return [(track.length/1000).toFixed(2)+' km', Math.round(Math.max(...heights)-Math.min(...heights))+' m', S.track.time[track.data.id]];
}

export class TrackSelect implements Screen {
  readonly id = 'trackSelect';
  private root?: HTMLElement;
  constructor(private readonly selection: Selection, private readonly next: () => void, private readonly back: () => void) {}
  mount(parent: HTMLElement) {
    this.root=h('main',{class:'menu-stage track-select'}); parent.append(this.root); this.refresh();
  }
  private refresh() {
    const id = this.selection.trackId;
    const track = menuTrack(id);
    const records = id === 'endless' ? [] : CAR_IDS.flatMap(car => {
      const time = getJSON<BestRecord>(bestRecordKey(id,car))?.lapMs;
      const selected = car===this.selection.carId ? 'current-car' : '';
      return [h('dt',{class:selected},[CARS[car].name]),h('dd',{class:'num '+selected},[time && time>0 ? formatLap(time) : S.empty])];
    });
    const facts = trackFacts(track);
    this.root!.replaceChildren(stepBar(2),h('div',{class:'circuit-chart'},[circuitMap(track,540,38)]),
      panel('selection-info track-info',[h('span',{class:'drive-tag'},[facts[2]]),h('h1',{},[track.data.name]),
        h('p',{class:'selection-description'},[track.data.description]),h('dl',{class:'track-facts'},[
          h('dt',{},[S.track.length]),h('dd',{class:'num'},[facts[0]]),h('dt',{},[S.track.elevation]),h('dd',{class:'num'},[facts[1]])]),
        ...(id === 'endless' ? [h('p',{class:'selection-description'},['自由驾驶 · 无圈速与幽灵车'])] : [h('h2',{},[S.track.bests]),h('dl',{class:'track-records'},records),...this.opponentRow()])]),
      ...arrows(d=>this.change(d)),h('footer',{class:'select-footer'},[
        h('div',{class:'select-pages'},SOLO_TRACK_IDS.map(trackId=>h('i',{class:trackId===id?'selected':''}))),
        keyHint('← →',text.track),keyHint('Esc',menuStrings.back)]),button(S.settings.back,this.back,'select-back'),
      button(text.confirm,this.next,'select-confirm'));
  }
  // 对手：我的最佳圈，或本赛道上导入过的好友幽灵车。点按或上下键循环切换。
  private opponents() {
    if (this.selection.trackId === 'endless') return [undefined];
    return [undefined, ...friendsOn(this.selection.trackId).map(ghost => ghost.code)];
  }
  private opponentRow() {
    if (this.selection.trackId === 'endless') return [];
    const friends = friendsOn(this.selection.trackId);
    if (!friends.some(ghost => ghost.code === this.selection.opponent)) this.selection.opponent = undefined;
    // 本赛道没有导入过好友幽灵车时只能和自己比，不显示这一行。
    if (friends.length === 0) return [];
    const ghost = friends.find(item => item.code === this.selection.opponent);
    const label = ghost ? S.opponent.friend(ghost.name || S.ghosts.anonymous, formatLap(ghost.lapMs)) : S.opponent.mine;
    const choice = button(label, () => this.cycleOpponent(1), 'opponent-choice' + (ghost ? ' is-friend' : ''));
    choice.firstElementChild!.append(h('span',{class:'opponent-chevron','aria-hidden':'true'},['›']));
    return [h('div',{class:'opponent-row'},[h('span',{class:'opponent-label'},[S.opponent.label]),choice])];
  }
  private cycleOpponent(dir: -1 | 1) {
    const list = this.opponents();
    if (list.length < 2) return;
    this.selection.opponent = list[pmod(list.indexOf(this.selection.opponent) + dir, list.length)];
    this.refresh();
  }
  private change(dir: -1 | 1) {
    this.selection.trackId=SOLO_TRACK_IDS[pmod(SOLO_TRACK_IDS.indexOf(this.selection.trackId)+dir,SOLO_TRACK_IDS.length)]; this.selection.opponent=undefined; this.refresh();
  }
  onAction(a: MenuAction) {
    if(a==='left'||a==='right') this.change(a==='left'?-1:1);
    if(a==='up'||a==='down') this.cycleOpponent(a==='up'?-1:1);
    if(a==='confirm') this.next();
    if(a==='back') this.back();
  }
  unmount() { this.root?.remove(); }
}
