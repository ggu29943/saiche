// 联机连接（1.3.0）：一个房间一条 WebSocket。负责断线重连和对时（估算本机与服务器的时钟差）。
import { version } from '../../package.json';
import { onlineBase } from './endpoint';
import type { CarState, ClientMessage, ErrorCode, RoomInfo, ServerMessage } from './protocol';

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';
export type JoinError = ErrorCode | 'network';

export interface OnlineEvents {
  room(room: RoomInfo): void;
  state(id: string, state: CarState): void;
  error(code: ErrorCode): void;
  status(status: ConnectionStatus): void;
  /** 其他玩家发来的直连握手。 */
  signal(from: string, data: string): void;
}

const MAX_RETRIES = 3;
const playerKey = (code: string) => 'apex.online.player.' + code;

export async function createRoom(): Promise<string | 'network' | 'rate_limited'> {
  try {
    const response = await fetch(onlineBase() + '/rooms', { method: 'POST', signal: AbortSignal.timeout(15000) });
    if (response.status === 429) return 'rate_limited';
    if (!response.ok) return 'network';
    const { code } = await response.json() as { code?: unknown };
    return typeof code === 'string' ? code : 'network';
  } catch { return 'network'; }
}

export class OnlineClient {
  private socket?: WebSocket;
  private retries = 0;
  private closedByUs = false;
  private pingTimer?: number;
  private retryTimer?: number;
  /** 最近几次对时样本：[往返时间, 时钟差]。取往返最短的那次，最不受网络抖动影响。 */
  private samples: [number, number][] = [];
  private offset = 0;
  you = '';
  room?: RoomInfo;

  constructor(readonly code: string, private readonly name: string, private readonly events: OnlineEvents) {}

  /** 服务器当前时间（ms）。 */
  serverNow() { return Date.now() + this.offset; }

  /** 首次连接：成功收到 welcome 时 resolve，被拒绝或连不上时返回错误码。 */
  connect(): Promise<JoinError | null> {
    return new Promise(resolve => {
      let settled = false;
      const settle = (result: JoinError | null) => { if (!settled) { settled = true; resolve(result); } };
      this.open(settle);
    });
  }

  private open(settle?: (result: JoinError | null) => void) {
    const url = onlineBase().replace(/^http/, 'ws') + '/rooms/' + this.code + '/ws';
    let socket: WebSocket;
    try { socket = new WebSocket(url); }
    catch { settle?.('network'); this.retry(); return; }
    this.socket = socket;
    this.events.status(this.retries ? 'reconnecting' : 'connecting');
    socket.onopen = () => {
      let playerId: string | undefined;
      try { playerId = sessionStorage.getItem(playerKey(this.code)) ?? undefined; } catch { /* 隐私模式 */ }
      this.raw({ type: 'hello', name: this.name, playerId, version });
      this.ping();
    };
    socket.onmessage = event => {
      let message: ServerMessage;
      try { message = JSON.parse(String(event.data)) as ServerMessage; } catch { return; }
      switch (message.type) {
        case 'welcome':
          this.you = message.you;
          this.retries = 0;
          try { sessionStorage.setItem(playerKey(this.code), message.you); } catch { /* 隐私模式 */ }
          this.room = message.room;
          this.events.status('open');
          this.events.room(message.room);
          settle?.(null);
          break;
        case 'room':
          this.room = message.room;
          this.events.room(message.room);
          break;
        case 'state': {
          const { type: _type, id, ...state } = message;
          this.events.state(id, state);
          break;
        }
        case 'pong': this.sample(message.c, message.s); break;
        case 'signal': this.events.signal(message.from, message.data); break;
        case 'error':
          settle?.(message.code);
          this.events.error(message.code);
          break;
      }
    };
    socket.onclose = event => {
      window.clearTimeout(this.pingTimer);
      if (this.socket !== socket) return;
      // 4xxx：服务器明确拒绝（房间不存在、已满、比赛进行中、被顶替），不重连。
      if (this.closedByUs || event.code >= 4000) {
        settle?.(event.code === 4404 ? 'not_found' : event.code === 4429 ? 'full' : event.code === 4409 ? 'in_progress' : 'network');
        this.events.status('closed');
        return;
      }
      if (settle && !this.you) { settle('network'); this.events.status('closed'); return; }
      this.retry();
    };
  }

  private retry() {
    if (this.closedByUs) return;
    if (this.retries >= MAX_RETRIES) { this.events.status('closed'); return; }
    this.retries++;
    this.events.status('reconnecting');
    this.retryTimer = window.setTimeout(() => this.open(), 1000 * this.retries);
  }

  private ping = () => {
    this.raw({ type: 'ping', c: Date.now() });
    // 刚连上时密集对时，之后每 5 秒一次。
    this.pingTimer = window.setTimeout(this.ping, this.samples.length < 5 ? 400 : 5000);
  };

  private sample(sent: number, server: number) {
    const now = Date.now(), rtt = now - sent;
    if (rtt < 0 || rtt > 10_000) return;
    this.samples.push([rtt, server - (sent + rtt / 2)]);
    if (this.samples.length > 8) this.samples.shift();
    this.offset = this.samples.reduce((best, item) => item[0] < best[0] ? item : best)[1];
  }

  /** 最近一次估算的往返延迟（ms）。 */
  get latency() { return this.samples.length ? Math.min(...this.samples.map(item => item[0])) : null; }

  private raw(message: ClientMessage) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  send(message: Exclude<ClientMessage, { type: 'hello' | 'ping' }>) { this.raw(message); }

  close() {
    this.closedByUs = true;
    window.clearTimeout(this.pingTimer);
    window.clearTimeout(this.retryTimer);
    if (this.socket?.readyState === WebSocket.OPEN) this.raw({ type: 'leave' });
    this.socket?.close(1000, 'bye');
    try { sessionStorage.removeItem(playerKey(this.code)); } catch { /* 隐私模式 */ }
  }
}
