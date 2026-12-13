import { COUNTDOWN_S, PHYSICS_DT, STORAGE_PREFIX, WRONG_WAY_S } from '@/config/constants';
import { qRot } from '@/math/quat';
import { dot, length } from '@/math/vec3';
import type { Vehicle } from '@/physics/vehicle';
import type { Projection, Track } from '@/track/track';
import { decodeGhost, encodeGhost, GhostRecorder, GhostTrack } from './ghost';
import { LapTimer } from './lapTimer';
import { get } from './settings';
import { bestRecordKey, getJSON, getString, setJSON, setString, type BestRecord } from './storage';

export const startGridInput = { steer: 0, throttle: 0, brake: 0, handbrake: 1, shift: 0 } as const;
type Notice = { type: 'reset' | 'best'; until: number; timeMs?: number };
/** 联机比赛（1.3.0）：发车由服务器时间决定，跑满 laps 圈就报完成。 */
export interface OnlineRules { startIn: () => number; laps: number; finish: () => void }
export class RaceController {
  readonly timer: LapTimer;
  readonly recorder = new GhostRecorder();
  best: BestRecord | null;
  ghost: GhostTrack | null = null;
  phase: 'countdown' | 'racing' = 'countdown';
  newRecord = false;
  notice?: Notice;
  sector?: { index: number; timeMs: number; deltaMs: number | null; until: number };
  private wrongWayTime = 0;
  private countdownSteps = 0;
  private readonly bestKey: string;
  private readonly ghostKey: string;

  // opponent：好友幽灵车的录像。有它时幽灵车和实时差值都对比好友，破纪录也不换成自己的。
  /** 联机：已跑完规定圈数。 */
  finished = false;
  private onlineLights = 1;

  constructor(readonly track: Track, readonly vehicle: Vehicle, private readonly light: (count: number) => void,
    private readonly opponent?: Float32Array, readonly online?: OnlineRules) {
    this.timer = new LapTimer(track);
    this.bestKey = bestRecordKey(track.data.id, vehicle.cfg.id);
    this.ghostKey = STORAGE_PREFIX+'ghost.v1.'+track.data.id+'.'+vehicle.cfg.id;
    const saved = getJSON<BestRecord>(this.bestKey);
    this.best = saved && Number.isFinite(saved.lapMs) && saved.lapMs > 0 && Array.isArray(saved.sectorsMs)
      && saved.sectorsMs.length === 3 && saved.sectorsMs.every(Number.isFinite) ? saved : null;
    const encoded = getString(this.ghostKey);
    const frames = encoded && this.best ? decodeGhost(encoded) : null;
    // A failed storage write can leave a ghost from an older lap next to the new record.
    if (frames && this.best && Math.abs(frames[frames.length-9]*1000-this.best.lapMs) <= 35) this.ghost = new GhostTrack(frames);
    if (opponent) this.ghost = new GhostTrack(opponent);
  }

  get lights() {
    if (this.phase === 'racing') return 4;
    return this.online ? this.onlineLights : 1+Math.floor(this.countdownSteps*PHYSICS_DT);
  }
  get wrongWay() { return this.wrongWayTime >= WRONG_WAY_S; }
  get deltaMs() {
    if (this.timer.lapTime < 3) return null;
    const delta = this.ghost?.deltaAt(this.timer.lapDist,this.timer.lapTime);
    return delta == null ? null : Math.round(delta*1000);
  }

  go() {
    if (this.phase !== 'countdown') return;
    this.phase='racing'; this.timer.start();
    this.recorder.mark(0,this.timer.lapDist,this.vehicle);
    this.light(4);
  }

  step(projection: Projection | null) {
    if (this.phase === 'countdown' && this.online) {
      // 绿灯时刻由服务器给出：剩 3 秒内每秒亮一盏，到点发车。
      const left = this.online.startIn();
      if (left <= 0) { this.go(); return; }
      const lights = Math.max(1, Math.min(3, 1 + Math.floor(COUNTDOWN_S - left / 1000)));
      if (lights !== this.onlineLights) { this.onlineLights = lights; this.light(lights); }
      return;
    }
    if (this.phase === 'countdown') {
      const before=this.lights;
      this.countdownSteps++;
      if (this.countdownSteps >= Math.round(COUNTDOWN_S/PHYSICS_DT)) this.go();
      else if (before !== this.lights) this.light(this.lights);
      return;
    }
    const { vehicle, timer } = this;
    const wrong = projection && length(vehicle.vel)>5 && dot(qRot(vehicle.q,[0,0,1]),this.track.tan[projection.a]) < -.5;
    this.wrongWayTime = wrong ? this.wrongWayTime+PHYSICS_DT : 0;
    const endTime = timer.lapTime+PHYSICS_DT;
    const events = timer.step(PHYSICS_DT,projection?.s ?? null);
    for (const event of events) {
      if (event.type==='invalid') this.notice={type:event.reason,until:timer.raceTime+2.5};
      if (event.type==='sector') this.split(event.index,event.timeMs);
      if (event.type==='lap') {
        this.split(2,event.sectorsMs[2]);
        this.recorder.mark(endTime,this.track.length+timer.lapDist,vehicle);
        if (event.valid && (!this.best || event.timeMs < this.best.lapMs)) {
          const frames=this.recorder.finish();
          this.best={ lapMs:event.timeMs,sectorsMs:event.sectorsMs,dateIso:new Date().toISOString(),assists:{...get().assists} };
          if (!this.opponent) this.ghost=new GhostTrack(frames);
          setString(this.ghostKey,encodeGhost(frames)); setJSON(this.bestKey,this.best);
          this.newRecord=true; this.notice={type:'best',timeMs:event.timeMs,until:timer.raceTime+2.5};
        }
        if (this.online && !this.finished && timer.laps.length >= this.online.laps) {
          this.finished = true;
          this.online.finish();
        }
        this.recorder.reset();
        this.recorder.mark(0,timer.lapDist,vehicle);
        return;
      }
    }
    this.recorder.step(timer.lapTime,timer.lapDist,vehicle);
  }

  private split(index: number,timeMs: number) {
    this.sector={index,timeMs,deltaMs:this.best ? timeMs-this.best.sectorsMs[index] : null,until:this.timer.raceTime+2};
  }
}
