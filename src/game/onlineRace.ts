// 联机比赛（1.3.0）：发车格、发送自己的位置、显示其他玩家（延后插值，半透明）、实时名次。
import type { Scene, Vector3 } from 'three';
import { qNorm, type Q } from '@/math/quat';
import { lerp, pmod } from '@/math/scalar';
import type { V3 } from '@/math/vec3';
import type { Vehicle } from '@/physics/vehicle';
import type { CarView } from '@/render/carView';
import { GhostView } from '@/render/ghostView';
import type { Track } from '@/track/track';
import { REMOTE_DELAY_MS, STATE_HZ, rankPlayers, type CarId, type CarState, type PlayerStatus } from '@/net/protocol';
import type { OnlineSession } from './onlineSession';
import { playerColor } from './playerColors';
import type { RaceController } from './raceController';

/** 发车格：两列交错，左右各偏 1.6 m，每排相距 8 m。 */
const ROW_SPACING = 8, LANE_OFFSET = 1.6;
/** 超过这么久没收到某人的新位置，就先把他藏起来。 */
const STALE_MS = 1500;

export function gridPose(track: Track, slot: number) {
  const s = track.data.startS - track.data.spawnBehindStart - Math.floor(slot / 2) * ROW_SPACING;
  const i = pmod(Math.round(s / track.step), track.count);
  const lane = slot % 2 === 0 ? LANE_OFFSET : -LANE_OFFSET;
  const [px, py, pz] = track.pos[i], [lx, , lz] = track.left[i], [tx, , tz] = track.tan[i];
  const x = px + lx * lane, z = pz + lz * lane;
  return { s, pos: [x, track.height(x, z) ?? py, z] as V3, yaw: Math.atan2(tx, tz) };
}

/** 在按 t 升序的缓冲里插值出 time 时刻的位姿；超出最新一包太久返回 null。 */
export function sampleState(buffer: readonly CarState[], time: number): { pos: V3; q: Q; state: CarState } | null {
  if (!buffer.length) return null;
  const last = buffer[buffer.length - 1];
  if (time - last.t > STALE_MS) return null;
  if (time <= buffer[0].t) return { pos: [...buffer[0].p], q: [...buffer[0].q], state: buffer[0] };
  if (time >= last.t) return { pos: [...last.p], q: [...last.q], state: last };
  let hi = buffer.findIndex(item => item.t >= time);
  if (hi <= 0) hi = 1;
  const a = buffer[hi - 1], b = buffer[hi], k = (time - a.t) / Math.max(1e-6, b.t - a.t);
  const pos: V3 = [lerp(a.p[0], b.p[0], k), lerp(a.p[1], b.p[1], k), lerp(a.p[2], b.p[2], k)];
  // 四元数 nlerp：两端异号时先翻转，走短弧。
  const sign = a.q[0] * b.q[0] + a.q[1] * b.q[1] + a.q[2] * b.q[2] + a.q[3] * b.q[3] < 0 ? -1 : 1;
  const q = qNorm([0, 1, 2, 3].map(j => lerp(a.q[j], sign * b.q[j], k)) as Q);
  return { pos, q, state: k < .5 ? a : b };
}

interface Remote { id: string; name: string; color: string; view: GhostView; visible: boolean; pos: V3; lap: number; dist: number }
export interface RemoteMarker { id: string; name: string; color: string; pos: V3 }

export class OnlineRace {
  private readonly remotes: Remote[] = [];
  private nextSend = 0;
  /** 本场的服务器比赛编号；用来判断结果是不是这一场的。 */
  readonly race: number;

  constructor(readonly session: OnlineSession, readonly slot: number, readonly laps: number,
    private readonly views: ReadonlyMap<CarId, CarView>) {
    this.race = session.room.race;
  }

  /** 发车前在场景里为其他参赛者各建一辆半透明车。 */
  attach(scene: Scene, own: CarView) {
    this.dispose();
    const { room } = this.session;
    room.players.forEach(player => {
      if (player.id === this.session.you || player.status === 'lobby') return;
      const color = playerColor(player.slot);
      const view = new GhostView(this.views.get(player.car) ?? own, color);
      scene.add(view.root);
      this.remotes.push({ id: player.id, name: player.name, color, view, visible: false, pos: [0, 0, 0], lap: 0, dist: -Infinity });
    });
  }

  rules(race: () => RaceController | undefined) {
    return {
      startIn: () => this.session.room.goAt === null ? Infinity : this.session.room.goAt - this.session.serverNow(),
      laps: this.laps,
      finish: () => { if (race()) this.session.finish(); },
    };
  }

  /** 每帧调用：按服务器时间发自己的位置，并更新其他玩家的显示。 */
  update(vehicle: Vehicle, race: RaceController, player: Vector3) {
    const now = this.session.raceNow();
    // 倒计时期间也发：发车前大家就能看到停在格子里的其他车。
    if (performance.now() >= this.nextSend) {
      this.nextSend = performance.now() + 1000 / STATE_HZ;
      this.session.sendState({
        t: Math.round(now), p: [...vehicle.pos] as V3, q: [...vehicle.q] as Q, v: vehicle.speedKmh() / 3.6,
        lap: race.timer.laps.length, dist: race.timer.lapDist,
      });
    }
    const statuses = new Map(this.session.room.players.map(item => [item.id, item.status]));
    const target = now - REMOTE_DELAY_MS;
    for (const remote of this.remotes) {
      const status = statuses.get(remote.id);
      const sample = status && status !== 'dnf' ? sampleState(this.session.remote.get(remote.id) ?? [], target) : null;
      remote.visible = Boolean(sample);
      remote.view.update(sample ? { pos: sample.pos, q: sample.q } : null, player);
      if (sample) { remote.pos = sample.pos; remote.lap = sample.state.lap; remote.dist = sample.state.dist; }
    }
  }

  /** 其他玩家在地图和昵称标签上的位置。 */
  markers(): RemoteMarker[] {
    return this.remotes.filter(remote => remote.visible).map(({ id, name, color, pos }) => ({ id, name, color, pos }));
  }

  /** 实时名次：已到终点的按完成先后，其余按圈数和圈内距离。 */
  standing(race: RaceController) {
    const { room, you } = this.session;
    const status = (id: string): PlayerStatus => room.players.find(item => item.id === id)?.status ?? 'dnf';
    const place = (id: string) => room.players.find(item => item.id === id)?.place ?? null;
    const entries = [
      { id: you, status: status(you), place: place(you), lap: race.timer.laps.length, dist: race.timer.lapDist },
      ...this.remotes.map(remote => ({ id: remote.id, status: status(remote.id), place: place(remote.id), lap: remote.lap, dist: remote.dist })),
    ].filter(entry => entry.status !== 'lobby');
    const order = rankPlayers(entries);
    return { place: order.findIndex(entry => entry.id === you) + 1, total: order.length };
  }

  dispose() {
    for (const remote of this.remotes) remote.view.dispose();
    this.remotes.length = 0;
  }
}
