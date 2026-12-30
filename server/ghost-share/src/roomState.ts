// 房间规则只依赖持久化数据和调用者提供的服务器时间，不持有连接、存储或定时器。
import {
  COUNTDOWN_MS, DROP_GRACE_MS, FINISH_WINDOW_MS, LOAD_TIMEOUT_MS, MAX_PLAYERS, PAUSE_MAX_MS, RESUME_COUNTDOWN_MS,
  isFrozen, raceElapsed, type ClientMessage, type ErrorCode, type PlayerInfo, type ResultRow, type RoomInfo,
} from '../../../src/net/protocol';

const EMPTY_ROOM_MS = 10 * 60_000;

type RoomCommand = Exclude<ClientMessage, { type: 'hello' | 'ping' | 'state' | 'signal' }>;

export interface StoredRoom {
  room: RoomInfo;
  /** Private server state: never serialize either field as part of the public room snapshot. */
  resumeTokens?: Record<string, string>;
  raceRows?: ResultRow[];
  deadlines: {
    load?: number; go?: number; finish?: number; empty?: number; drop: Record<string, number>;
    /** 房主暂停太久时自动继续；恢复倒数结束时收尾。 */
    autoResume?: number; resume?: number;
  };
}

export class RoomState {
  constructor(readonly data: StoredRoom) {
    // A pre-upgrade room has no resume credentials. Never grant its old slots by ID alone.
    data.resumeTokens ??= {};
    if (data.room.phase !== 'lobby' && !data.raceRows) {
      data.raceRows = data.room.players.filter(p => p.status !== 'lobby').map(RoomState.resultRow);
    }
  }

  private static resultRow({ id, name, car, slot, place, raceMs }: PlayerInfo): ResultRow {
    return { id, name, car, slot, place, raceMs };
  }

  static create(code: string, now: number) {
    return new RoomState({
      room: { code, phase: 'lobby', host: '', track: 'valley', laps: 3, collisions: false, race: 0, goAt: null,
        pausedAt: null, resumeAt: null, pausedMs: 0, players: [], results: null },
      deadlines: { drop: {}, empty: now + EMPTY_ROOM_MS },
    });
  }

  get room() { return this.data.room; }

  nextAlarm() {
    const { load, go, finish, empty, autoResume, resume, drop } = this.data.deadlines;
    // 暂停时冲线窗口冻结，不能让过期的冲线时刻反复唤醒房间。
    const times = [load, go, this.room.pausedAt === null ? finish : undefined, empty, autoResume, resume, ...Object.values(drop)]
      .filter((time): time is number => time !== undefined);
    return times.length ? Math.min(...times) : undefined;
  }

  join(name: string, playerId: string | undefined, newId: () => string, resumeToken?: string): PlayerInfo | 'in_progress' | 'full' | 'bad_message' {
    const { room, deadlines } = this.data;
    let player = playerId ? room.players.find(item => item.id === playerId) : undefined;
    if (player) {
      // The public roster identifies a slot, not its owner.
      if (!resumeToken || this.data.resumeTokens?.[player.id] !== resumeToken) return 'bad_message';
      player.connected = true;
      player.name = name;
      delete deadlines.drop[player.id];
    } else {
      if (room.phase !== 'lobby') return 'in_progress';
      if (room.players.length >= MAX_PLAYERS) return 'full';
      player = {
        id: newId(), name, car: 'hatch', paint: 0, ready: false, connected: true,
        status: 'lobby', slot: room.players.length, place: null, raceMs: null,
      };
      this.data.resumeTokens![player.id] = crypto.randomUUID();
      room.players.push(player);
    }
    if (!room.players.some(item => item.id === room.host && item.connected)) room.host = player.id;
    delete deadlines.empty;
    return player;
  }

  /** 只有状态变化才落盘和广播。过期或重复的操作忽略，权限错误只回复发起人。 */
  handle(player: PlayerInfo, message: RoomCommand, now: number): 'changed' | ErrorCode | undefined {
    const { room, deadlines } = this.data;
    const isHost = room.host === player.id;
    switch (message.type) {
      case 'pick':
        if (room.phase !== 'lobby') return;
        player.car = message.car; player.paint = message.paint;
        break;
      case 'ready':
        if (room.phase !== 'lobby') return;
        player.ready = message.value;
        break;
      case 'config':
        if (!isHost) return 'not_host';
        if (room.phase !== 'lobby') return 'in_progress';
        room.track = message.track; room.laps = message.laps; room.collisions = message.collisions;
        break;
      case 'start': {
        if (!isHost) return 'not_host';
        if (room.phase !== 'lobby') return;
        const racers = room.players.filter(item => item.connected);
        if (racers.some(item => item.id !== player.id && !item.ready)) return 'not_ready';
        room.phase = 'loading';
        room.race += 1;
        room.goAt = null;
        Object.assign(room, { pausedAt: null, resumeAt: null, pausedMs: 0 });
        racers.forEach((item, slot) => Object.assign(item, { status: 'loading', slot, place: null, raceMs: null }));
        this.data.raceRows = racers.map(RoomState.resultRow);
        deadlines.load = now + LOAD_TIMEOUT_MS;
        break;
      }
      case 'loaded':
        if (room.phase !== 'loading' || player.status !== 'loading') return;
        player.status = 'loaded';
        this.checkProgress(now);
        break;
      case 'finish': {
        if ((room.phase !== 'racing' && room.phase !== 'countdown') || player.status !== 'racing' || room.goAt === null || now < room.goAt) return;
        if ((message.race !== undefined && message.race !== room.race) || isFrozen(room, now)) return;
        this.settlePause(now);
        // A delayed alarm cannot extend an already expired finish window.
        if (deadlines.finish !== undefined && now >= deadlines.finish) {
          this.finishRace(now);
          return 'changed';
        }
        const rows = this.data.raceRows;
        const row = rows?.find(item => item.id === player.id);
        if (!rows || !row || row.place !== null) return;
        player.status = 'finished';
        player.raceMs = row.raceMs = Math.max(0, Math.round(raceElapsed(room, now)));
        player.place = row.place = 1 + rows.reduce((max, item) => Math.max(max, item.place ?? 0), 0);
        deadlines.finish ??= now + FINISH_WINDOW_MS;
        this.checkProgress(now);
        break;
      }
      case 'pause':
        if (!isHost) return 'not_host';
        this.settlePause(now);
        if (room.phase !== 'racing' || room.pausedAt !== null) return;
        room.pausedAt = now;
        deadlines.autoResume = room.pausedAt + PAUSE_MAX_MS;
        break;
      case 'resume':
        if (!isHost) return 'not_host';
        if (!this.startResume(now)) return;
        break;
      case 'quit':
        if (room.phase === 'lobby') return;
        if (isHost) this.startResume(now);
        this.dnf(player);
        this.checkProgress(now);
        break;
      case 'leave':
        this.remove(player, now);
        break;
    }
    return 'changed';
  }

  /** 加载完成、退出和掉线超时都可能消除最后一个等待项。 */
  private checkProgress(now: number) {
    const { phase, players } = this.room;
    if (phase === 'loading' && !players.some(item => item.status === 'loading')) this.beginCountdown(now);
    if ((phase === 'countdown' || phase === 'racing') && !players.some(item => item.status === 'racing')) this.finishRace(now);
  }

  private beginCountdown(now: number) {
    const { room, deadlines } = this.data;
    delete deadlines.load;
    for (const item of room.players) if (item.status === 'loading') item.status = 'dnf';
    if (!room.players.some(item => item.status === 'loaded')) { this.finishRace(now); return; }
    room.phase = 'countdown';
    room.goAt = now + COUNTDOWN_MS;
    for (const item of room.players) if (item.status === 'loaded') item.status = 'racing';
    deadlines.go = room.goAt;
  }

  private dnf(player: PlayerInfo) {
    if (player.status === 'finished' || player.status === 'lobby') return;
    player.status = 'dnf';
    player.place = null;
  }

  /** 全部到终点或退出，或第一名到终点 60 秒后，结算并回到大厅。 */
  private finishRace(now: number) {
    const { room, deadlines } = this.data;
    for (const item of room.players) if (item.status === 'racing') this.dnf(item);
    // Keep all starters, even after they leave the room. Unfinished slots are DNF.
    const rows = [...(this.data.raceRows ?? [])].sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity));
    delete this.data.raceRows;
    room.results = { race: room.race, track: room.track, laps: room.laps, rows };
    room.phase = 'lobby';
    room.goAt = null;
    Object.assign(room, { pausedAt: null, resumeAt: null, pausedMs: 0 });
    delete deadlines.load; delete deadlines.go; delete deadlines.finish; delete deadlines.autoResume; delete deadlines.resume;
    // 比赛中掉线没回来的人，回大厅时移出房间。
    for (const item of [...room.players]) if (!item.connected) this.remove(item, now);
    for (const item of room.players) Object.assign(item, { status: 'lobby', ready: false });
  }

  /** 房主点继续（或房主离开、暂停太久）：倒数 3 秒后所有车同时恢复。已在倒数中就不重复。 */
  private startResume(now: number) {
    const { room, deadlines } = this.data;
    if (room.pausedAt === null || room.resumeAt !== null) return false;
    room.resumeAt = now + RESUME_COUNTDOWN_MS;
    deadlines.resume = room.resumeAt;
    delete deadlines.autoResume;
    return true;
  }

  /** 恢复倒数结束：把这次暂停时长记进累计，第一名冲线后的 60 秒窗口也顺延。 */
  private settlePause(now: number) {
    const { room, deadlines } = this.data;
    if (room.pausedAt === null || room.resumeAt === null || room.resumeAt > now) return;
    const length = room.resumeAt - room.pausedAt;
    room.pausedMs += length;
    if (deadlines.finish) deadlines.finish += length;
    room.pausedAt = room.resumeAt = null;
    delete deadlines.resume;
  }

  private remove(player: PlayerInfo, now: number) {
    const { room, deadlines } = this.data;
    if (room.host === player.id) this.startResume(now);
    room.players = room.players.filter(item => item.id !== player.id);
    if (this.data.resumeTokens) delete this.data.resumeTokens[player.id];
    delete deadlines.drop[player.id];
    if (room.host === player.id) room.host = room.players.find(item => item.connected)?.id ?? room.players[0]?.id ?? '';
    this.checkProgress(now);
    if (!room.players.length) deadlines.empty = now + EMPTY_ROOM_MS;
  }

  disconnect(id: string, now: number) {
    const { room, deadlines } = this.data;
    const player = room.players.find(item => item.id === id);
    if (!player?.connected) return false;
    player.connected = false;
    if (room.host === id) {
      this.startResume(now);
      room.host = room.players.find(item => item.connected)?.id ?? id;
    }
    if (room.phase === 'lobby') this.remove(player, now);
    else deadlines.drop[id] = now + DROP_GRACE_MS;
    return true;
  }

  /** 一次唤醒处理所有已经到期的事件。只有空房间过期才能清除持久化记录。 */
  advance(now: number): 'expired' | 'active' {
    const { room, deadlines } = this.data;
    if (deadlines.empty && deadlines.empty <= now && !room.players.length) return 'expired';
    if (deadlines.load && deadlines.load <= now && room.phase === 'loading') this.beginCountdown(now);
    if (deadlines.go && deadlines.go <= now && room.phase === 'countdown') { room.phase = 'racing'; delete deadlines.go; }
    if (deadlines.autoResume && deadlines.autoResume <= now) this.startResume(now);
    this.settlePause(now);
    for (const [id, time] of Object.entries(deadlines.drop)) {
      if (time > now) continue;
      delete deadlines.drop[id];
      const player = room.players.find(item => item.id === id);
      if (player && !player.connected) { this.dnf(player); this.checkProgress(now); }
    }
    // 暂停期间不结算：60 秒窗口在恢复时顺延。
    if (deadlines.finish && deadlines.finish <= now && room.pausedAt === null) this.finishRace(now);
    return 'active';
  }
}
