// 联机比赛（1.3.0）：发车格、发送自己的位置、显示其他玩家、碰撞、实时名次。
import { Mesh, type Scene } from 'three';
import { pmod } from '@/math/scalar';
import type { V3 } from '@/math/vec3';
import { inCarRange, resolveCarContact } from '@/physics/carCollision';
import type { Vehicle } from '@/physics/vehicle';
import type { CarView } from '@/render/carView';
import type { DriverView } from '@/render/carVisibility';
import type { Track } from '@/track/track';
import { STATE_HZ, compareProgress, type CarId, type PlayerInfo, type Progress } from '@/net/protocol';
import { canCollide, displayPose, predictCar, predictPosition, RESET_GRACE_MS } from './remotePose';
import type { OnlineSession } from './onlineSession';
import { playerColor } from './playerColors';
import type { RaceController } from './raceController';

export { canCollide, predictCar, sampleState } from './remotePose';

/** 发车格：两列交错，左右各偏 1.6 m，每排相距 8 m。 */
const ROW_SPACING = 8, LANE_OFFSET = 1.6;
export function gridPose(track: Track, slot: number) {
  const s = track.data.startS - track.data.spawnBehindStart - Math.floor(slot / 2) * ROW_SPACING;
  const i = pmod(Math.round(s / track.step), track.count);
  const lane = slot % 2 === 0 ? LANE_OFFSET : -LANE_OFFSET;
  const [px, py, pz] = track.pos[i], [lx, , lz] = track.left[i], [tx, , tz] = track.tan[i];
  const x = px + lx * lane, z = pz + lz * lane;
  return { s, pos: [x, track.height(x, z) ?? py, z] as V3, yaw: Math.atan2(tx, tz) };
}

export interface RemoteMarker { id: string; name: string; color: string; pos: V3; tagOpacity: number }
interface Remote {
  marker: RemoteMarker;
  view: CarView;
  progress: Progress;
}

export class OnlineRace {
  private readonly remotes: Remote[] = [];
  private readonly visibleMarkers: RemoteMarker[] = [];
  private readonly projectedPosition: V3 = [0, 0, 0];
  private readonly players = new Map<string, PlayerInfo>();
  private roster?: readonly PlayerInfo[];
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
      this.remotes.push({
        view,
        marker: { id: player.id, name: player.name, color, pos: [0, 0, 0], tagOpacity: 0 },
        progress: { id: player.id, status: player.status, place: player.place, lap: 0, dist: -Infinity },
      });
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
      const pos = predictPosition(latest, now, this.projectedPosition);
      if (inCarRange(vehicle.pos, pos)) impact = Math.max(impact, resolveCarContact(vehicle, predictCar(latest, now, pos)));
    }
    this.peakCarImpact = Math.max(this.peakCarImpact, impact);
    return impact;
  };

  update(vehicle: Vehicle, race: RaceController, driver: DriverView) {
    const now = this.session.raceNow();
    if (!this.collisions) this.sendState(vehicle, race);
    const active = this.active && race.phase === 'racing' && !race.finished;
    // 只有收到房间快照时才会换名单，位置包只更新缓冲。
    const { players } = this.session.room;
    if (players !== this.roster) {
      this.roster = players;
      this.players.clear();
      for (const player of players) this.players.set(player.id, player);
    }
    this.visibleMarkers.length = 0;
    for (const { marker, progress, view } of this.remotes) {
      const player = this.players.get(marker.id);
      progress.status = player?.status ?? 'dnf';
      progress.place = player?.place ?? null;
      const sample = displayPose(this.session.remote.get(marker.id), now, player?.status,
        vehicle.pos, this.collisions, active, this.resetAt);
      view.updateOpponent(sample, driver);
      if (!sample) continue;
      marker.pos = sample.pos;
      marker.tagOpacity = view.opponentOpacity;
      this.visibleMarkers.push(marker);
      progress.lap = sample.state.lap;
      progress.dist = sample.state.dist;
    }
  }

  /** 调试时检查实际可见的网格和材质，不用房间开关代替渲染结果。 */
  inspectCars() {
    return this.remotes.map(({ marker: { id }, view }) => {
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
  markers(): readonly RemoteMarker[] { return this.visibleMarkers; }

  /** HUD 只需要本机名次，逐个数出领先本车的对手，无需每帧复制、排序整份名单。 */
  standing(race: RaceController) {
    const { me, you } = this.session;
    const local: Progress = { id: you, status: me?.status ?? 'dnf', place: me?.place ?? null,
      lap: race.timer.laps.length, dist: race.timer.lapDist };
    let place = 1, total = 1;
    for (const { progress } of this.remotes) {
      if (progress.status === 'lobby') continue;
      total++;
      if (compareProgress(progress, local) < 0) place++;
    }
    return { place, total };
  }

  dispose() {
    for (const remote of this.remotes) remote.view.carRoot.removeFromParent();
    this.remotes.length = this.visibleMarkers.length = 0;
    this.players.clear();
    this.roster = undefined;
  }
}
