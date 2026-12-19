// 联机比赛（1.3.0）：发车格、发送自己的位置、显示其他玩家、碰撞、实时名次。
import { Mesh, type Scene } from 'three';
import { qNorm, type Q } from '@/math/quat';
import { clamp, lerp, pmod, smoothstep } from '@/math/scalar';
import { add, length, mul, sub, type V3 } from '@/math/vec3';
import { resolveCarContact, type KinematicCar } from '@/physics/carCollision';
import type { Vehicle } from '@/physics/vehicle';
import type { CarView } from '@/render/carView';
import type { DriverView } from '@/render/carVisibility';
import type { Track } from '@/track/track';
import { REMOTE_DELAY_MS, STATE_HZ, rankPlayers, type CarId, type CarState, type PlayerStatus } from '@/net/protocol';
import type { OnlineSession } from './onlineSession';
import { playerColor } from './playerColors';
import type { RaceController } from './raceController';

/** 发车格：两列交错，左右各偏 1.6 m，每排相距 8 m。 */
const ROW_SPACING = 8, LANE_OFFSET = 1.6;
const STALE_MS = 1500;
const EXTRAPOLATE_MS = 250;
const RESET_GRACE_MS = 3000;

/** 碰撞使用最新包而非延后插值；到达上限后位置和接触面的速度一起冻结。 */
export function predictCar(state: CarState, now: number): KinematicCar {
  const age = now - state.t;
  return {
    pos: add(state.p, mul(state.w, clamp(age, 0, EXTRAPOLATE_MS) / 1000)),
    q: qNorm(state.q),
    vel: age > EXTRAPOLATE_MS ? [0, 0, 0] : state.w,
  };
}

export function canCollide(now: number, status: PlayerStatus | undefined, latest: CarState, localReset?: number) {
  return now >= 0 && status === 'racing' && now - latest.t <= STALE_MS &&
    (localReset === undefined || now - localReset >= RESET_GRACE_MS) &&
    (latest.resetAt === undefined || now - latest.resetAt >= RESET_GRACE_MS);
}

function blendRotation(a: Q, b: Q, k: number) {
  // 四元数 nlerp：两端异号时先翻转，走短弧。
  const sign = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  return qNorm([0, 1, 2, 3].map(j => lerp(a[j], sign * b[j], k)) as Q);
}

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
  const q = blendRotation(a.q, b.q, k);
  return { pos, q, state: k < .5 ? a : b };
}

export interface RemoteMarker { id: string; name: string; color: string; pos: V3; tagOpacity: number }
interface Remote extends Omit<RemoteMarker, 'tagOpacity'> {
  view: CarView;
  visible: boolean;
  lap: number;
  dist: number;
}

export class OnlineRace {
  private readonly remotes: Remote[] = [];
  private nextSend = 0;
  private resetAt?: number;
  readonly collisions: boolean;
  /** 仅记录本场车车接触的最大冲量，供联机调试区分护栏撞击。 */
  peakCarImpact = 0;
  /** 本场的服务器比赛编号；用来判断结果是不是这一场的。 */
  readonly race: number;

  constructor(readonly session: OnlineSession, readonly slot: number, readonly laps: number,
    private readonly views: ReadonlyMap<CarId, CarView>) {
    this.race = session.room.race;
    this.collisions = session.room.collisions;
  }

  /** 所有联机车都保留自己的涂装，碰撞开关只控制接触解算与延迟补偿。 */
  attach(scene: Scene, own: CarView) {
    this.dispose();
    const { room } = this.session;
    own.setPaint(this.session.me?.paint ?? 0);
    room.players.forEach(player => {
      if (player.id === this.session.you || player.status === 'lobby') return;
      const color = playerColor(player.slot);
      const source = this.views.get(player.car) ?? own;
      const view = source.opponent(scene, room.track, player.paint);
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

  recover() {
    if (this.collisions) this.resetAt = Math.max(0, Math.round(this.session.raceNow()));
  }

  sendStopped(vehicle: Vehicle, race: RaceController, immediate = false) {
    if (immediate) this.nextSend = 0;
    this.sendState(vehicle, race, true);
  }

  sendState(vehicle: Vehicle, race: RaceController, stopped = false) {
    const clock = performance.now();
    // 房主暂停时车都定住，不用发。
    if (clock < this.nextSend || this.session.frozen()) return;
    const now = Math.round(this.session.raceNow());
    if (!Number.isFinite(now)) return;
    // 规格未指定：个人暂停时每包续用现有的免碰撞保护，不暴露原因。即使断流，
    // 旧包也会在保护结束前过期。倒数中先发绿灯时的静止位姿，避免发车瞬间恢复碰撞。
    const t = stopped && this.collisions ? Math.max(0, now) : now;
    if (stopped && this.collisions) this.resetAt = t;
    this.nextSend = clock + 1000 / STATE_HZ;
    // 复位时刻在整个保护期内重复发送，漏一包也不会提前恢复实体。
    this.session.sendState({
      t, p: [...vehicle.pos], q: [...vehicle.q], v: vehicle.speedKmh() / 3.6, w: [...vehicle.vel],
      lap: race.timer.laps.length, dist: race.timer.lapDist,
      ...(this.resetAt !== undefined && t >= 0 && t - this.resetAt < RESET_GRACE_MS
        ? { resetAt: Math.min(t, this.resetAt) } : {}),
    });
  }

  private get active() {
    return this.collisions && this.session.room.phase === 'racing' && this.session.me?.status === 'racing';
  }

  /** 每个固定物理步只解算本车，不把预测结果写回网络缓冲。 */
  resolveContacts = (vehicle: Vehicle, secondsBehind: number) => {
    if (!this.active) return 0;
    const now = this.session.raceNow() - secondsBehind * 1000;
    let impact = 0;
    for (const player of this.session.room.players) {
      if (player.id === this.session.you) continue;
      const latest = this.session.remote.get(player.id)?.at(-1);
      if (!latest || !canCollide(now, player.status, latest, this.resetAt)) continue;
      impact = Math.max(impact, resolveCarContact(vehicle, predictCar(latest, now)));
    }
    this.peakCarImpact = Math.max(this.peakCarImpact, impact);
    return impact;
  };

  update(vehicle: Vehicle, race: RaceController, driver: DriverView) {
    const now = this.session.raceNow();
    if (!this.collisions) this.sendState(vehicle, race);
    const active = this.active && race.phase === 'racing' && !race.finished;
    const statuses = new Map(this.session.room.players.map(item => [item.id, item.status]));
    const target = now - REMOTE_DELAY_MS;
    for (const remote of this.remotes) {
      const status = statuses.get(remote.id);
      const buffer = this.session.remote.get(remote.id) ?? [];
      const latest = buffer.at(-1);
      // 关闭碰撞时仍按原逻辑隐藏 DNF 和过期的车。开启时保留最后的车和昵称。
      const sample = status && latest && (this.collisions || status !== 'dnf')
        ? sampleState(buffer, this.collisions ? Math.min(target, latest.t) : target) : null;
      const collidable = active && latest && canCollide(now, status, latest, this.resetAt);
      if (sample && latest && (collidable || (this.collisions && now - latest.t > STALE_MS))) {
        const predicted = predictCar(latest, now);
        // 规格未指定：距任一位姿 12 m 内逐渐对准外推位置，6 m 内完全同步，覆盖盒子的最大接触距离。
        const distance = Math.min(length(sub(sample.pos, vehicle.pos)), length(sub(predicted.pos, vehicle.pos)));
        const k = collidable ? 1 - smoothstep(6, 12, distance) : 1;
        if (k === 1) {
          sample.pos = predicted.pos;
          sample.q = predicted.q;
        } else if (k > 0) {
          sample.pos = add(sample.pos, mul(sub(predicted.pos, sample.pos), k));
          sample.q = blendRotation(sample.q, predicted.q, k);
        }
      }
      remote.visible = Boolean(sample);
      remote.view.updateOpponent(sample, driver);
      if (sample) { remote.pos = sample.pos; remote.lap = sample.state.lap; remote.dist = sample.state.dist; }
    }
  }

  /** 调试时检查实际可见的网格和材质，不用房间开关代替渲染结果。 */
  inspectCars() {
    return this.remotes.map(({ id, view }) => {
      let meshes = 0, transparent = 0;
      view.carRoot.traverseVisible(node => {
        if (!(node instanceof Mesh)) return;
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        if (!materials.some(m => m.colorWrite)) return;
        meshes++;
        if (materials.some(m => m.transparent || m.opacity < 1)) transparent++;
      });
      return { id, meshes, transparent, paint: view.selectedPaint };
    });
  }

  /** 有位置数据就保留地图标记，只有车顶昵称跟随车模渐隐。 */
  markers(): RemoteMarker[] {
    return this.remotes.filter(remote => remote.visible).map(({ id, name, color, pos, view }) => ({
      id, name, color, pos, tagOpacity: view.opponentOpacity,
    }));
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
    for (const remote of this.remotes) remote.view.carRoot.removeFromParent();
    this.remotes.length = 0;
  }
}
