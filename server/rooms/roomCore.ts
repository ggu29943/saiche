// 联机房间规则（1.3.0）：和运行平台无关的一份。
// Cloudflare（Durable Object，server/ghost-share/src/room.ts）和 TapTap 云引擎（Node.js，server/taptap/）都用它，
// 各自只负责：管理连接、保存房间状态、按 wake 时刻定时调用 alarm()。
// 比赛中的位置消息只转发、不保存。
import {
  COUNTDOWN_MS, DROP_GRACE_MS, FINISH_WINDOW_MS, LOAD_TIMEOUT_MS, MAX_PLAYERS, PAUSE_MAX_MS, RESUME_COUNTDOWN_MS, STATE_HZ,
  parseClient, raceElapsed,
  type ClientMessage, type ErrorCode, type PlayerInfo, type RoomInfo, type ServerMessage,
} from '../../src/net/protocol';

export const EMPTY_ROOM_MS = 10 * 60_000;
/** 每个连接每秒最多处理的消息数（位置消息每秒 10 次，留出余量）。 */
const MESSAGE_BUDGET = STATE_HZ * 3;

export interface Stored {
  room: RoomInfo;
  deadlines: {
    load?: number; go?: number; finish?: number; empty?: number; drop: Record<string, number>;
    /** 房主暂停太久时自动继续；恢复倒数结束时收尾。 */
    autoResume?: number; resume?: number;
  };
}

/** 一条玩家连接。key 用来判断两条连接是不是同一条（平台各自给）。 */
export interface Conn {
  readonly key: unknown;
  readonly id: string | undefined;
  bind(id: string): void;
  send(text: string): void;
  close(code: number, reason: string): void;
}

export interface RoomHost {
  conns(): Conn[];
  /** 保存房间，并在 wake 时刻（null 为不需要）调用 alarm()。 */
  save(data: Stored, wake: number | null): Promise<void> | void;
  /** 空房间到期：删除房间。 */
  destroy(): Promise<void> | void;
}

export function newRoom(code: string): Stored {
  return {
    room: { code, phase: 'lobby', host: '', track: 'valley', laps: 3, collisions: false, race: 0, goAt: null,
      pausedAt: null, resumeAt: null, pausedMs: 0, players: [], results: null },
    deadlines: { drop: {}, empty: Date.now() + EMPTY_ROOM_MS },
  };
}

/** 下一次需要叫醒房间的时刻。 */
export function wakeTime(data: Stored) {
  const { load, go, finish, empty, autoResume, resume, drop } = data.deadlines;
  // 暂停期间冲线窗口不走，不能拿它定闹钟，否则过期的时刻会让闹钟反复立刻触发。
  const times = [load, go, data.room.pausedAt === null ? finish : undefined, empty, autoResume, resume, ...Object.values(drop)]
    .filter((time): time is number => typeof time === 'number');
  return times.length ? Math.min(...times) : null;
}

/** 每个连接的消息频率限制。 */
export class Budget {
  private readonly entries = new Map<unknown, { second: number; count: number }>();
  over(key: unknown) {
    const second = Math.floor(Date.now() / 1000);
    const entry = this.entries.get(key);
    if (!entry || entry.second !== second) { this.entries.set(key, { second, count: 1 }); return false; }
    return ++entry.count > MESSAGE_BUDGET;
  }
  forget(key: unknown) { this.entries.delete(key); }
}

export class RoomCore {
  constructor(readonly data: Stored, private readonly host: RoomHost) {}

  private send(conn: Conn, message: ServerMessage) {
    try { conn.send(JSON.stringify(message)); } catch { /* 连接已断开 */ }
  }

  private broadcast(message: ServerMessage, except?: Conn) {
    const text = JSON.stringify(message);
    for (const conn of this.host.conns()) {
      if (conn.key === except?.key || !conn.id) continue;
      try { conn.send(text); } catch { /* 连接已断开 */ }
    }
  }

  private async save() { await this.host.save(this.data, wakeTime(this.data)); }

  private async publish() {
    await this.save();
    this.broadcast({ type: 'room', room: this.data.room });
  }

  private connsOf(id: string) { return this.host.conns().filter(conn => conn.id === id); }

  /** 收到一条消息（调用方已做过频率限制）。 */
  async message(conn: Conn, raw: string) {
    const message = parseClient(raw);
    if (!message) { this.send(conn, { type: 'error', code: 'bad_message' }); return; }
    const id = conn.id;
    if (message.type === 'ping') { this.send(conn, { type: 'pong', c: message.c, s: Date.now() }); return; }
    if (message.type === 'hello') { await this.hello(conn, message); return; }
    if (!id) { this.send(conn, { type: 'error', code: 'bad_message' }); return; }
    const player = this.data.room.players.find(item => item.id === id);
    if (!player) { conn.close(4400, 'gone'); return; }
    if (message.type === 'signal') {
      // 直连握手只转给同房间的另一个玩家，不保存。
      if (message.to !== id && this.data.room.players.some(item => item.id === message.to)) {
        for (const target of this.connsOf(message.to)) this.send(target, { type: 'signal', from: id, data: message.data });
      }
      return;
    }
    if (message.type === 'state') {
      const { room } = this.data;
      if ((room.phase === 'countdown' || room.phase === 'racing') && player.status !== 'dnf') {
        const { type: _type, ...state } = message;
        this.broadcast({ type: 'state', id, ...state }, conn);
      }
      return;
    }
    const error = await this.handle(player, message);
    if (error) this.send(conn, { type: 'error', code: error });
  }

  private async hello(conn: Conn, message: Extract<ClientMessage, { type: 'hello' }>) {
    const { room, deadlines } = this.data;
    let player = message.playerId ? room.players.find(item => item.id === message.playerId) : undefined;
    if (player) {
      // 断线重连：同一个玩家的旧连接关掉，接上新的。
      for (const old of this.connsOf(player.id)) if (old.key !== conn.key) old.close(4000, 'replaced');
      player.connected = true;
      player.name = message.name;
      delete deadlines.drop[player.id];
    } else {
      if (room.phase !== 'lobby') { this.send(conn, { type: 'error', code: 'in_progress' }); conn.close(4409, 'in_progress'); return; }
      if (room.players.length >= MAX_PLAYERS) { this.send(conn, { type: 'error', code: 'full' }); conn.close(4429, 'full'); return; }
      player = {
        id: crypto.randomUUID(), name: message.name, car: 'hatch', paint: 0, ready: false, connected: true,
        status: 'lobby', slot: room.players.length, place: null, raceMs: null,
      };
      room.players.push(player);
    }
    if (!room.host || !room.players.some(item => item.id === room.host && item.connected)) room.host = player.id;
    delete deadlines.empty;
    conn.bind(player.id);
    await this.save();
    this.send(conn, { type: 'welcome', you: player.id, room });
    this.broadcast({ type: 'room', room }, conn);
  }

  private async handle(player: PlayerInfo, message: ClientMessage): Promise<ErrorCode | void> {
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
        deadlines.load = Date.now() + LOAD_TIMEOUT_MS;
        break;
      }
      case 'loaded':
        if (room.phase !== 'loading' || player.status !== 'loading') return;
        player.status = 'loaded';
        if (!room.players.some(item => item.status === 'loading')) this.beginCountdown();
        break;
      case 'finish': {
        if ((room.phase !== 'racing' && room.phase !== 'countdown') || player.status !== 'racing' || room.goAt === null) return;
        const now = Date.now();
        player.status = 'finished';
        player.raceMs = Math.max(0, Math.round(raceElapsed(room, now)));
        player.place = room.players.filter(item => item.status === 'finished').length;
        deadlines.finish ??= now + FINISH_WINDOW_MS;
        this.maybeFinish();
        break;
      }
      case 'pause':
        if (!isHost) return 'not_host';
        this.settlePause(Date.now());
        if (room.phase !== 'racing' || room.pausedAt !== null) return;
        room.pausedAt = Date.now();
        deadlines.autoResume = room.pausedAt + PAUSE_MAX_MS;
        break;
      case 'resume':
        if (!isHost) return 'not_host';
        if (!this.startResume()) return;
        break;
      case 'quit':
        if (room.phase === 'lobby') return;
        if (isHost) this.startResume();
        this.dnf(player);
        this.maybeFinish();
        break;
      case 'leave':
        this.remove(player);
        for (const conn of this.connsOf(player.id)) conn.close(1000, 'left');
        break;
      default: return;
    }
    await this.publish();
  }

  private beginCountdown() {
    const { room, deadlines } = this.data;
    delete deadlines.load;
    for (const item of room.players) if (item.status === 'loading') item.status = 'dnf';
    if (!room.players.some(item => item.status === 'loaded')) { this.backToLobby(); return; }
    room.phase = 'countdown';
    room.goAt = Date.now() + COUNTDOWN_MS;
    for (const item of room.players) if (item.status === 'loaded') item.status = 'racing';
    deadlines.go = room.goAt;
  }

  private dnf(player: PlayerInfo) {
    if (player.status === 'finished' || player.status === 'lobby') return;
    player.status = 'dnf';
    player.place = null;
  }

  /** 全部到终点或退出，或第一名到终点 60 秒后，结算并回到大厅。 */
  private maybeFinish(force = false) {
    const { room } = this.data;
    if (room.phase !== 'racing' && room.phase !== 'countdown') return;
    const running = room.players.some(item => item.status === 'racing');
    if (running && !force) return;
    for (const item of room.players) if (item.status === 'racing') this.dnf(item);
    const rows = [...room.players]
      .filter(item => item.status === 'finished' || item.status === 'dnf')
      .sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity))
      .map(({ id, name, car, slot, place, raceMs }) => ({ id, name, car, slot, place, raceMs }));
    room.results = { race: room.race, track: room.track, laps: room.laps, rows };
    this.backToLobby();
  }

  private backToLobby() {
    const { room, deadlines } = this.data;
    room.phase = 'lobby';
    room.goAt = null;
    Object.assign(room, { pausedAt: null, resumeAt: null, pausedMs: 0 });
    delete deadlines.load; delete deadlines.go; delete deadlines.finish; delete deadlines.autoResume; delete deadlines.resume;
    // 比赛中掉线没回来的人，回大厅时移出房间。
    for (const item of [...room.players]) if (!item.connected) this.remove(item);
    for (const item of room.players) Object.assign(item, { status: 'lobby', ready: false });
  }

  /** 房主点继续（或房主离开、暂停太久）：倒数 3 秒后所有车同时恢复。已在倒数中就不重复。 */
  private startResume() {
    const { room, deadlines } = this.data;
    if (room.pausedAt === null || room.resumeAt !== null) return false;
    room.resumeAt = Date.now() + RESUME_COUNTDOWN_MS;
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

  private remove(player: PlayerInfo) {
    const { room, deadlines } = this.data;
    if (room.host === player.id) this.startResume();
    room.players = room.players.filter(item => item.id !== player.id);
    delete deadlines.drop[player.id];
    if (room.host === player.id) room.host = room.players.find(item => item.connected)?.id ?? room.players[0]?.id ?? '';
    if (room.phase !== 'lobby') this.maybeFinish();
    if (!room.players.length) deadlines.empty = Date.now() + EMPTY_ROOM_MS;
  }

  /** 一条连接断开（关闭或出错）。 */
  async closed(conn: Conn) {
    const id = conn.id;
    if (!id) return;
    // 同一个玩家已经用新连接重连时，旧连接关闭不算掉线。
    if (this.host.conns().some(other => other.key !== conn.key && other.id === id)) return;
    const { room, deadlines } = this.data;
    const player = room.players.find(item => item.id === id);
    if (!player) return;
    player.connected = false;
    if (room.host === id) this.startResume();
    if (room.host === id) room.host = room.players.find(item => item.connected)?.id ?? id;
    if (room.phase === 'lobby') this.remove(player);
    else deadlines.drop[id] = Date.now() + DROP_GRACE_MS;
    await this.publish();
  }

  /** 到了 wakeTime：处理到期的计时（加载超时、发车、暂停、掉线、冲线窗口、空房间）。 */
  async alarm() {
    const { room, deadlines } = this.data;
    const now = Date.now();
    if (deadlines.empty && deadlines.empty <= now && !room.players.length) {
      await this.host.destroy();
      return;
    }
    if (deadlines.load && deadlines.load <= now && room.phase === 'loading') this.beginCountdown();
    if (deadlines.go && deadlines.go <= now && room.phase === 'countdown') { room.phase = 'racing'; delete deadlines.go; }
    if (deadlines.autoResume && deadlines.autoResume <= now) this.startResume();
    this.settlePause(now);
    for (const [id, time] of Object.entries(deadlines.drop)) {
      if (time > now) continue;
      delete deadlines.drop[id];
      const player = room.players.find(item => item.id === id);
      if (player && !player.connected) { this.dnf(player); this.maybeFinish(); }
    }
    // 暂停期间不结算：60 秒窗口在恢复时顺延。
    if (deadlines.finish && deadlines.finish <= now && room.pausedAt === null) this.maybeFinish(true);
    await this.publish();
  }
}
