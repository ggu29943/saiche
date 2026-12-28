import { Vector3 } from 'three';
import type { DriveScene } from '@/game/driveScene';
import { formatDelta, formatLap } from '@/game/formatTime';
import { clamp } from '@/math/scalar';
import { get } from '@/game/settings';
import { DriftGauge } from './driftGauge';
import { panel } from './components';
import { h } from './dom';
import { Minimap } from './minimap';
import { tachSegments } from './selection';
import { S, touchEditorStrings } from './strings';
import { HUD_PANELS, type HudPanel, type TouchLayout } from './touchLayout';

/** 昵称标签的显示距离（米）。 */
const TAG_RANGE=150;

function text(element: HTMLElement, next: string) {
  if (element.textContent !== next) element.textContent=next;
}

function deltaText(label: HTMLElement, ms: number) {
  text(label,formatDelta(ms));
  label.style.color=ms<0?'var(--good)':ms>0?'var(--bad)':'var(--text)';
}

function assistLight(element: HTMLElement, active: boolean) {
  const color = active ? 'var(--amber)' : '';
  element.style.color = element.style.borderColor = color;
}

function lapDisplay() {
  const lap=h('div',{class:'hud-lap-label num'},[S.hud.lap(1)]);
  const current=h('strong',{class:'hud-time num'},[formatLap(0)]);
  const last=h('dd',{class:'num'},[S.empty]);
  const best=h('dd',{class:'num'},[S.empty]);
  const element=panel('hud-lap',[lap,current,h('dl',{},[
    h('dt',{},[S.hud.last]),last,h('dt',{},[S.hud.best]),best])]);
  return { element, lap, current, last, best };
}

export function touchHudPlaceholder() {
  const lap=lapDisplay().element;
  const speed=panel('hud-instruments',[]);
  lap.append(h('span',{class:'unskew touch-hud-label'},[touchEditorStrings.lap]));
  speed.append(h('span',{class:'unskew touch-hud-label'},[touchEditorStrings.speed]));
  return { element:h('div',{class:'hud touch-hud-placeholder','aria-hidden':'true'},[lap,speed]), boxes:[lap,speed],
    panels:{ lap, speed } satisfies Record<HudPanel,HTMLElement> };
}

/** 把布局里的 HUD 大小和位置写成 touch.css 使用的 CSS 变量（--hud-lap-k/-x/-y、--hud-speed-k/-x/-y）。 */
export function applyHudLayout(target: HTMLElement, hud: TouchLayout['hud']) {
  for (const id of HUD_PANELS) {
    target.style.setProperty(`--hud-${id}-k`,String(hud[id].scale));
    target.style.setProperty(`--hud-${id}-x`,hud[id].dx+'px');
    target.style.setProperty(`--hud-${id}-y`,hud[id].dy+'px');
  }
}

export class Hud {
  private readonly laps=lapDisplay();
  private readonly deltaValue=h('strong',{class:'num'});
  private readonly splitName=h('b');
  private readonly splitTime=h('span',{class:'num'});
  private readonly splitDelta=h('b',{class:'num'});
  private readonly delta=panel('hud-delta',[this.deltaValue]);
  private readonly sector=panel('hud-sector',[this.splitName,this.splitTime,this.splitDelta]);
  private readonly message=h('strong',{class:'num'});
  private readonly notice=panel('hud-notice',[this.message]);
  private readonly speed=h('strong',{class:'hud-speed num'});
  private readonly gear=h('span',{class:'unskew num'});
  private readonly gearFrame=h('div',{class:'hud-gear tag'},[this.gear]);
  private readonly abs=h('span',{class:'tag'},[h('b',{class:'unskew'},['ABS'])]);
  private readonly tcs=h('span',{class:'tag'},[h('b',{class:'unskew'},['TCS'])]);
  private readonly tach=tachSegments();
  private readonly tachBars=this.tach.querySelectorAll('i');
  private litBars=0;
  private atLimiter=false;
  private readonly map?: Minimap;
  readonly element: HTMLElement;
  private gearNumber?: number;
  private flashUntil=0;
  // 联机：实时名次和其他玩家头顶的昵称。
  private readonly placeValue=h('strong',{class:'num'});
  private readonly placeNote=h('small');
  private readonly position=panel('hud-position',[h('span',{class:'hud-position-label'},[S.online.positionLabel]),this.placeValue,this.placeNote]);
  private readonly tagLayer=h('div',{class:'hud-tags'});
  private readonly tags=new Map<string,HTMLElement>();
  private readonly visibleTags=new Set<string>();
  private readonly projected=new Vector3();

  constructor(private readonly drive: DriveScene) {
    if (!drive.track.data.endless) this.map=new Minimap(drive.track);
    if (drive.track.data.endless) this.laps.element.querySelector('dl')!.style.display='none';
    const speedPanel=panel('hud-instruments',[
      h('div',{class:'hud-assists'},[this.abs,this.tcs]),this.gearFrame,this.speed,h('span',{class:'hud-kmh'},[S.hud.kmh]),this.tach]);
    const { limiterRpm,redlineRpm }=drive.vehicle.cfg.engine;
    this.tachBars.forEach((el,i)=>{
      const rpm=(i+1)*limiterRpm/24;
      el.style.setProperty('--rpm-lit',rpm>=redlineRpm?'#FF3B30':rpm>=.85*redlineRpm?'var(--amber)':'#E8EAED');
    });
    this.element=h('div',{class:'hud'},[this.laps.element,h('div',{class:'hud-centre'},[this.delta,this.sector]),
      ...(this.map ? [panel('hud-map',[this.map.element])] : []),speedPanel,this.notice]);
    if (get().assists.driftAssist) {
      const gauge = new DriftGauge();
      this.element.append(gauge.element);
      drive.onDriftSample = (angle, time) => gauge.update(angle, time);
    }
    if(drive.online) {
      this.element.prepend(this.tagLayer);
      this.element.querySelector('.hud-centre')!.prepend(this.position);
    }
    // 和好友幽灵车比时：小地图圆点用好友色，实时差值下注明对手。
    if(drive.opponent){
      this.element.style.setProperty('--ghost','var(--friend-ghost)');
      this.delta.firstElementChild!.append(h('small',{class:'hud-opponent'},[S.hud.versus(drive.opponent.name||S.ghosts.anonymous)]));
    }
    this.update();
  }

  dispose() {
    this.drive.onDriftSample = undefined;
    this.element.remove();
  }

  update() {
    const { vehicle, race, car, ghostView }=this.drive;
    if(!race) return;
    const {timer}=race;
    const {lap,current,last,best}=this.laps;
    const online=this.drive.online;
    if (this.drive.track.data.endless) { text(lap,'自由驾驶 · '+formatLap(timer.raceTime*1000)); text(current,(Math.abs(timer.lapDist)/1000).toFixed(2)+' km'); }
    else { text(lap,online?S.online.lap(timer.lap,online.laps):S.hud.lap(timer.lap)); text(current,formatLap(timer.lapTime*1000)); }
    const previous=timer.laps.at(-1);
    text(last,previous?formatLap(previous.timeMs):S.empty);
    text(best,race.best?formatLap(race.best.lapMs):S.empty);
    best.style.color=race.newRecord?'var(--best)':'';
    const delta=race.deltaMs;
    this.delta.style.display=delta===null?'none':'';
    if(delta!==null) deltaText(this.deltaValue,delta);
    const split=race.sector;
    const visibleSplit=split && split.until>timer.raceTime;
    this.sector.style.display=visibleSplit?'':'none';
    if(visibleSplit) {
      text(this.splitName,S.hud.sector(split.index+1)); text(this.splitTime,formatLap(split.timeMs));
      if(split.deltaMs===null) text(this.splitDelta,S.empty); else deltaText(this.splitDelta,split.deltaMs);
      this.sector.style.borderLeft=split.deltaMs!==null && split.deltaMs<0?'4px solid var(--best)':'';
    }
    const notice=race.notice;
    const visibleNotice=race.wrongWay || (notice && notice.until>timer.raceTime);
    this.notice.style.display=visibleNotice?'':'none';
    if(visibleNotice) {
      let msg:string=S.hud.wrongWay;
      if(!race.wrongWay && notice) {
        msg=notice.type==='best'?S.hud.newBest(formatLap(notice.timeMs!)):S.hud.invalidReset;
      }
      text(this.message,msg);
      this.notice.style.opacity=race.wrongWay?'1':String(clamp(((notice?.until??0)-timer.raceTime)/.22,0,1));
    }
    text(this.speed,String(Math.round(Math.abs(vehicle.speedKmh()))));
    if(this.gearNumber!==vehicle.gear) {
      if(this.gearNumber!==undefined) this.flashUntil=timer.raceTime+.12;
      this.gearNumber=vehicle.gear; text(this.gear,vehicle.gear<0?'R':vehicle.gear===0?'N':String(vehicle.gear));
    }
    this.gearFrame.style.borderColor=timer.raceTime<this.flashUntil?'var(--accent)':'';
    assistLight(this.abs,vehicle.wheels.some(w=>w.absScale<1));
    assistLight(this.tcs,vehicle.tcsScale<1);
    const lit=clamp(Math.round(24*vehicle.rpm/vehicle.cfg.engine.limiterRpm),0,this.tachBars.length);
    for(let i=Math.min(lit,this.litBars);i<Math.max(lit,this.litBars);i++) {
      const {style}=this.tachBars[i];
      style.background=i<lit?'var(--rpm-lit)':'';
      style.animation=i<lit?'var(--rpm-flash, none)':'';
    }
    this.litBars=lit;
    if(this.atLimiter!==vehicle.limiterCut) {
      this.atLimiter=vehicle.limiterCut;
      this.tach.style.setProperty('--rpm-flash',this.atLimiter?'rpm-limit .1s steps(1,end) infinite':'none');
    }
    const markers=online?.markers() ?? [];
    this.map?.update(car.carRoot.position,ghostView?.root.visible?ghostView.root.position:null,markers);
    if(online) {
      const {place,total}=online.standing(race);
      text(this.placeValue,S.online.position(place,total));
      text(this.placeNote,race.finished?S.online.finished(place):'');
      this.updateTags(markers);
    }
  }

  /** 把其他玩家的位置投影到屏幕上，在车顶上方显示昵称；太远或在镜头后面就不显示。 */
  private updateTags(markers: ReturnType<NonNullable<DriveScene['online']>['markers']>) {
    const camera=this.drive.display.camera;
    const seen=this.visibleTags;
    seen.clear();
    for(const marker of markers) {
      let tag=this.tags.get(marker.id);
      if(!tag) {
        tag=h('span',{class:'hud-tag'},[marker.name]);
        tag.style.setProperty('--tag-color',marker.color);
        this.tags.set(marker.id,tag);
        this.tagLayer.append(tag);
      }
      const point=this.projected.set(marker.pos[0],marker.pos[1]+1.3,marker.pos[2]);
      if(marker.tagOpacity<=0 || point.distanceToSquared(camera.position)>TAG_RANGE*TAG_RANGE) continue;
      point.project(camera);
      if(!(point.z<1 && Math.abs(point.x)<1.1 && Math.abs(point.y)<1.1)) continue;
      tag.style.display='';
      tag.style.opacity=String(marker.tagOpacity);
      tag.style.left=((point.x+1)*50).toFixed(2)+'%';
      tag.style.top=((1-point.y)*50).toFixed(2)+'%';
      seen.add(marker.id);
    }
    for(const [id,tag] of this.tags) if(!seen.has(id) && tag.style.display!=='none') tag.style.display='none';
  }
}
