import type { DriveScene } from '@/game/driveScene';
import { formatDelta, formatLap } from '@/game/formatTime';
import { clamp } from '@/math/scalar';
import { panel } from './components';
import { h } from './dom';
import { Minimap } from './minimap';
import { tachSegments } from './selection';
import { S } from './strings';

function text(element: HTMLElement, next: string) {
  if (element.textContent !== next) element.textContent=next;
}

function deltaText(label: HTMLElement, ms: number) {
  text(label,formatDelta(ms));
  label.style.color=ms<0?'var(--good)':ms>0?'var(--bad)':'var(--text)';
}

export class Hud {
  private readonly lap=h('div',{class:'hud-lap-label num'});
  private readonly current=h('strong',{class:'hud-time num'});
  private readonly last=h('dd',{class:'num'});
  private readonly best=h('dd',{class:'num'});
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
  private readonly map: Minimap;
  readonly element: HTMLElement;
  private gearNumber?: number;
  private flashUntil=0;

  constructor(private readonly drive: DriveScene) {
    this.map=new Minimap(drive.track);
    const lapPanel=panel('hud-lap',[this.lap,this.current,h('dl',{},[
      h('dt',{},[S.hud.last]),this.last,h('dt',{},[S.hud.best]),this.best])]);
    const speedPanel=panel('hud-instruments',[
      h('div',{class:'hud-assists'},[this.abs,this.tcs]),this.gearFrame,this.speed,h('span',{class:'hud-kmh'},[S.hud.kmh]),this.tach]);
    const { limiterRpm,redlineRpm }=drive.vehicle.cfg.engine;
    Array.from(this.tach.children).forEach((el,i)=>{
      const rpm=(i+1)*limiterRpm/24;
      el.classList.toggle('amber',rpm>=.85*redlineRpm && rpm<redlineRpm); el.classList.toggle('red',rpm>=redlineRpm);
    });
    this.element=h('div',{class:'hud'},[lapPanel,h('div',{class:'hud-centre'},[this.delta,this.sector]),
      panel('hud-map',[this.map.element]),speedPanel,this.notice]);
    this.update();
  }

  update() {
    const { vehicle, race, car, ghostView }=this.drive;
    if(!race) return;
    const {timer}=race;
    text(this.lap,S.hud.lap(timer.lap)); text(this.current,formatLap(timer.lapTime*1000));
    const previous=timer.laps.at(-1);
    text(this.last,previous?formatLap(previous.timeMs):S.empty);
    text(this.best,race.best?formatLap(race.best.lapMs):S.empty);
    this.best.classList.toggle('personal-best',race.newRecord);
    const delta=race.deltaMs;
    this.delta.hidden=delta===null;
    if(delta!==null) deltaText(this.deltaValue,delta);
    const split=race.sector;
    this.sector.hidden=!split || split.until<=timer.raceTime;
    if(split && !this.sector.hidden) {
      text(this.splitName,S.hud.sector(split.index+1)); text(this.splitTime,formatLap(split.timeMs));
      if(split.deltaMs===null) text(this.splitDelta,S.empty); else deltaText(this.splitDelta,split.deltaMs);
      this.sector.classList.toggle('faster-sector',split.deltaMs!==null && split.deltaMs<0);
    }
    const notice=race.notice;
    this.notice.hidden=!race.wrongWay && (!notice || notice.until<=timer.raceTime);
    if(!this.notice.hidden) {
      let msg:string=S.hud.wrongWay;
      if(!race.wrongWay && notice) {
        msg=notice.type==='best'?S.hud.newBest(formatLap(notice.timeMs!)):notice.type==='reset'?S.hud.invalidReset:S.hud.invalidOff;
      }
      text(this.message,msg);
      this.notice.style.opacity=race.wrongWay?'1':String(clamp(((notice?.until??0)-timer.raceTime)/.22,0,1));
    }
    text(this.speed,String(Math.round(Math.abs(vehicle.speedKmh()))));
    if(this.gearNumber!==vehicle.gear) {
      if(this.gearNumber!==undefined) this.flashUntil=timer.raceTime+.12;
      this.gearNumber=vehicle.gear; text(this.gear,vehicle.gear<0?'R':vehicle.gear===0?'N':String(vehicle.gear));
    }
    this.gearFrame.classList.toggle('shifted',timer.raceTime<this.flashUntil);
    this.abs.classList.toggle('active',vehicle.wheels.some(w=>w.absScale<1));
    this.tcs.classList.toggle('active',vehicle.tcsScale<1);
    const lit=Math.round(24*vehicle.rpm/vehicle.cfg.engine.limiterRpm);
    for(let i=0;i<24;i++) this.tach.children[i].classList.toggle('lit',i<lit);
    this.tach.classList.toggle('at-limiter',vehicle.limiterCut);
    this.map.update(car.carRoot.position,ghostView?.root.visible?ghostView.root.position:null);
  }
}
