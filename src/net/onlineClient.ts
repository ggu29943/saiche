// 联机连接（1.3.0）：一个房间一条 WebSocket。负责断线重连和对时（估算本机与服务器的时钟差）。
import { version } from '../../package.json';
import { onlineBase } from './endpoint';
import { ROOM_CODE, parseCarState, type CarState, type ClientMessage, type ErrorCode, type RoomInfo, type ServerMessage } from './protocol';

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';
export type JoinError = ErrorCode | 'network';

export interface OnlineEvents {
  room(room: RoomInfo, welcome?: boolean): void;
  state(id: string, state: CarState): void;
  error(code: ErrorCode): void;
  status(status: ConnectionStatus): void;
  /** 其他玩家发来的直连握手。 */
  signal(from: string, data: string): void;
}

const MAX_RETRIES = 3;
// 规格未指定：建房和等待 welcome 沿用同一个请求时限。
const CONNECT_TIMEOUT_MS = 15_000;
const playerKey = (code: string) => 'apex.online.player.' + code;

export async function createRoom(signal?: AbortSignal): Promise<string | 'network' | 'rate_limited'> {
  if (signal?.aborted) return 'network';
  const request = new AbortController();
  const abort = () => request.abort();
  const timeout = window.setTimeout(abort, CONNECT_TIMEOUT_MS);
  signal?.addEventListener('abort', abort);
  try {
    const response = await fetch(onlineBase() + '/rooms', { method: 'POST', signal: request.signal });
    if (response.status === 429) return 'rate_limited';
    if (!response.ok) return 'network';
    const { code } = await response.json() as { code?: unknown };
    return typeof code === 'string' && ROOM_CODE.test(code) ? code : 'network';
  } catch { return 'network'; }
  finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export class OnlineClient {
  private socket?: WebSocket;
  private retries = 0;
  private closedByUs = false;
  private pingTimer?: number;
  private welcomeTimer?: number;
  private retryTimer?: number;
  /** 最近几次对时样本：[往返时间, 时钟差]。取往返最短的那次，最不受网络抖动影响。 */
  private samples: [number, number][] = [];
  private offset = 0;
  private resumeToken?: string;
  you = '';
  room?: RoomInfo;

  constructor(readonly code: string, private readonly name: string, private readonly events: OnlineEvents) {}

  /** 服务器当前时间（ms）。 */
  serverNow() { return Date.now() + this.offset; }

  /** 首次连接：成功收到 welcome 时 resolve，被拒绝或连不上时返回错误码。 */
  connect(signal?: AbortSignal): Promise<JoinError | null> {
    return new Promise(resolve => {
      if (signal?.aborted) { resolve('network'); return; }
      const abort = () => settle('network');
      const settle = (result: JoinError | null) => {
        signal?.removeEventListener('abort', abort);
        resolve(result);
      };
      signal?.addEventListener('abort', abort);
      this.open(settle);
    });
  }

  private open(settle?: (result: JoinError | null) => void) {
    const url = onlineBase().replace(/^http/, 'ws') + '/rooms/' + this.code + '/ws';
    let socket: WebSocket;
    try { socket = new WebSocket(url); }
    catch {
      if (settle) settle('network');
      else this.retry();
      return;
    }
    this.socket = socket;
    this.welcomeTimer = window.setTimeout(() => {
      settle?.('network');
      socket.close(3000, 'welcome timeout');
    }, CONNECT_TIMEOUT_MS);
    this.events.status(this.retries ? 'reconnecting' : 'connecting');
    socket.onopen = () => {
      if (socket !== this.socket) return;
      // Legacy ID-only data is not a credential. Without the complete pair, join as a new player.
      let playerId = this.you || undefined, resumeToken = this.resumeToken;
      if (!playerId) {
        try {
          const saved = JSON.parse(sessionStorage.getItem(playerKey(this.code)) ?? 'null');
          if (typeof saved?.id === 'string' && typeof saved?.token === 'string' && /^[0-9a-f-]{36}$/i.test(saved.token)) {
            playerId = saved.id; resumeToken = saved.token;
          }
        } catch { /* legacy value or private browsing */ }
      }
      this.raw({ type: 'hello', name: this.name, version, ...(playerId && resumeToken ? { playerId, resumeToken } : {}) });
      this.ping();
    };
    socket.onmessage = event => {
      if (socket !== this.socket) return;
      let message: ServerMessage;
      try { message = JSON.parse(String(event.data)) as ServerMessage; } catch { return; }
      if (!message || typeof message !== 'object') return;
      switch (message.type) {
        case 'welcome':
          window.clearTimeout(this.welcomeTimer);
          this.you = message.you;
          this.resumeToken = typeof message.resumeToken === 'string' && /^[0-9a-f-]{36}$/i.test(message.resumeToken) ? message.resumeToken : undefined;
          this.retries = 0;
          try {
            // An old worker still permits fresh play; do not fall back to ID-only reconnect.
            if (this.resumeToken) sessionStorage.setItem(playerKey(this.code), JSON.stringify({ id: this.you, token: this.resumeToken }));
            else sessionStorage.removeItem(playerKey(this.code));
          } catch { /* memory credentials still allow reconnect */ }
          this.room = message.room;
          this.events.status('open');
          this.events.room(message.room, true);
          settle?.(null);
          break;
        case 'room':
          this.room = message.room;
          this.events.room(message.room);
          break;
        case 'state': {
          const state = parseCarState(message);
          if (state && typeof message.id === 'string') this.events.state(message.id, state);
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
      if (this.socket !== socket) return;
      this.socket = undefined;
      window.clearTimeout(this.welcomeTimer);
      window.clearTimeout(this.pingTimer);
      // 4xxx：服务器明确拒绝（房间不存在、已满、比赛进行中、被顶替），不重连。
      if (event.code >= 4000) {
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
    if (!Number.isFinite(sent) || !Number.isFinite(server) || rtt < 0 || rtt > 10_000) return;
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
    if (this.closedByUs) return;
    this.closedByUs = true;
    window.clearTimeout(this.welcomeTimer);
    window.clearTimeout(this.pingTimer);
    window.clearTimeout(this.retryTimer);
    if (this.socket?.readyState === WebSocket.OPEN) this.raw({ type: 'leave' });
    const socket = this.socket;
    this.socket = undefined;
    socket?.close(1000, 'bye');
    if (this.you) {
      try { sessionStorage.removeItem(playerKey(this.code)); } catch { /* 隐私模式 */ }
    }
  }
}
