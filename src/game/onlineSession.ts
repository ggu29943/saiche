// 联机会话（1.3.0）：持有房间连接、最新房间快照和其他玩家的位置缓冲，
// 把房间状态的变化通知给菜单（刷新界面）和 App（加载、发车、结算）。
import { nickname } from './ghostLibrary';
import { OnlineClient, createRoom, type ConnectionStatus, type JoinError } from '@/net/onlineClient';
import { directAllowed } from '@/net/endpoint';
import { PeerMesh, type Path } from '@/net/peerMesh';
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
  /** 比赛中和其他玩家的直连（只用来发位置）。 */
  private mesh?: PeerMesh;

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
      signal: (from, data) => { void session?.mesh?.handleSignal(from, data); },
    });
    const error = await client.connect();
    if (error || !client.room) { client.close(); return error ?? 'network'; }
    session = new OnlineSession(client, client.room);
    session.syncMesh();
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
    this.syncMesh();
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
  /** 发自己的位置：直连更快的玩家直接发，其余（或还没连上的）靠服务器中转。 */
  sendState(state: CarState) {
    if (!this.mesh || this.mesh.send(state)) this.client.send({ type: 'state', ...state });
  }

  /** 比赛期间（加载到结算）和其他参赛者保持直连，回到大厅就断开。 */
  private syncMesh() {
    const me = this.me;
    const racing = this.room.phase !== 'lobby' && me !== undefined && me.status !== 'lobby' && me.status !== 'dnf';
    if (!racing || !directAllowed()) { this.mesh?.dispose(); this.mesh = undefined; return; }
    this.mesh ??= new PeerMesh(this.you, (to, data) => this.client.send({ type: 'signal', to, data }),
      (id, state) => this.push(id, state), () => this.client.latency);
    this.mesh.sync(this.room.players.filter(player => player.id !== this.you && player.status !== 'lobby' && player.status !== 'dnf')
      .map(player => player.id));
  }

  /** 每位其他玩家的位置现在走哪条路（调试和测试用）。 */
  paths(): Record<string, Path> { return this.mesh?.paths() ?? {}; }
  finish() { this.client.send({ type: 'finish' }); }
  quit() { this.client.send({ type: 'quit' }); }
  leave() { this.mesh?.dispose(); this.mesh = undefined; this.client.close(); this.listeners.clear(); }
}
