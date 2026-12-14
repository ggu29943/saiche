// 联机会话（1.3.0）：持有房间连接、最新房间快照和其他玩家的位置缓冲，
// 把房间状态的变化通知给菜单（刷新界面）和 App（加载、发车、结算）。
import { nickname } from './ghostLibrary';
import { OnlineClient, createRoom, type ConnectionStatus, type JoinError } from '@/net/onlineClient';
import { isFrozen, raceElapsed, type CarId, type CarState, type ErrorCode, type PlayerInfo, type RoomInfo, type TrackId } from '@/net/protocol';

/** 每位玩家保留最近 2 秒的位置，足够延后 200 ms 插值。 */
const BUFFER_MS = 2000;

export class OnlineSession {
  room: RoomInfo;
  status: ConnectionStatus = 'open';
  lastError?: ErrorCode;
  /** 其他玩家的位置缓冲，按发送方比赛时间 t 升序。 */
  readonly remote = new Map<string, CarState[]>();
  private readonly listeners = new Set<() => void>();

  private constructor(readonly client: OnlineClient, room: RoomInfo) { this.room = room; }

  static async create(): Promise<OnlineSession | JoinError> {
    const code = await createRoom();
    return code === 'network' || code === 'rate_limited' ? code : OnlineSession.join(code);
  }

  static async join(code: string): Promise<OnlineSession | JoinError> {
    let session: OnlineSession | undefined;
    const client = new OnlineClient(code.toUpperCase(), nickname(), {
      room: room => session?.update(room),
      state: (id, state) => session?.push(id, state),
      error: error => { if (session) { session.lastError = error; session.emit(); } },
      status: status => { if (session) { session.status = status; session.emit(); } },
    });
    const error = await client.connect();
    if (error || !client.room) { client.close(); return error ?? 'network'; }
    session = new OnlineSession(client, client.room);
    return session;
  }

  get code() { return this.client.code; }
  get you() { return this.client.you; }
  get me(): PlayerInfo | undefined { return this.room.players.find(player => player.id === this.you); }
  get isHost() { return this.room.host === this.you; }
  /** 除房主外的在线玩家都准备好了，房主才能开始。 */
  get canStart() {
    return this.isHost && this.room.phase === 'lobby' &&
      this.room.players.every(player => player.id === this.you || !player.connected || player.ready);
  }
  serverNow() { return this.client.serverNow(); }
  /** 以服务器时间计的本场比赛时间（ms，绿灯为 0），扣掉房主暂停的时长。所有玩家用同一把尺子。 */
  raceNow() { return raceElapsed(this.room, this.serverNow()); }
  /** 房主暂停中（含恢复前的 3 秒倒数）：所有车定住。 */
  frozen() { return isFrozen(this.room, this.serverNow()); }
  /** 恢复倒数还剩多少毫秒；没在倒数返回 null。 */
  resumeIn() { return this.room.resumeAt === null ? null : Math.max(0, this.room.resumeAt - this.serverNow()); }

  subscribe(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private emit() { for (const listener of [...this.listeners]) listener(); }

  private update(room: RoomInfo) {
    if (room.race !== this.room.race) this.remote.clear();
    this.room = room;
    this.lastError = undefined;
    for (const id of [...this.remote.keys()]) if (!room.players.some(player => player.id === id)) this.remote.delete(id);
    this.emit();
  }

  private push(id: string, state: CarState) {
    const buffer = this.remote.get(id) ?? [];
    // 乱序到达的旧包直接丢掉。
    if (buffer.length && state.t <= buffer[buffer.length - 1].t) return;
    buffer.push(state);
    while (buffer.length > 2 && buffer[buffer.length - 1].t - buffer[0].t > BUFFER_MS) buffer.shift();
    this.remote.set(id, buffer);
  }

  pick(car: CarId, paint: number) { this.client.send({ type: 'pick', car, paint }); }
  ready(value: boolean) { this.client.send({ type: 'ready', value }); }
  configure(track: TrackId, laps: RoomInfo['laps'], collisions = this.room.collisions) {
    this.client.send({ type: 'config', track, laps, collisions });
  }
  start() { this.client.send({ type: 'start' }); }
  pause() { this.client.send({ type: 'pause' }); }
  resume() { this.client.send({ type: 'resume' }); }
  loaded() { this.client.send({ type: 'loaded' }); }
  sendState(state: CarState) { this.client.send({ type: 'state', ...state }); }
  finish() { this.client.send({ type: 'finish' }); }
  quit() { this.client.send({ type: 'quit' }); }
  leave() { this.client.close(); this.listeners.clear(); }
}
