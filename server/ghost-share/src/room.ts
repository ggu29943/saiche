// 联机房间（1.3.0）：每个房间码对应一个 Durable Object。用可休眠 WebSocket，
// 房间状态存进 DO 存储（休眠醒来后从存储恢复），每个连接用 attachment 记住玩家 id。
// 比赛中的位置消息只转发、不落盘。
import { DurableObject } from 'cloudflare:workers';
import { STATE_HZ, parseClient, type ClientMessage, type ServerMessage } from '../../../src/net/protocol';
import { RoomState, type StoredRoom } from './roomState';

/** 每个连接每秒最多处理的消息数（位置消息每秒 10 次，留出余量）。 */
const MESSAGE_BUDGET = STATE_HZ * 3;

interface Attachment { id?: string }

function playerId(ws: WebSocket) {
  return (ws.deserializeAttachment() as Attachment | null)?.id;
}

export class RaceRoom extends DurableObject<Env> {
  private state?: RoomState;
  private readonly budget = new Map<WebSocket, { second: number; count: number }>();

  /** POST /rooms 调用：房间码未被占用时初始化并返回 true。 */
  async create(code: string): Promise<boolean> {
    if (await this.load()) return false;
    this.state = RoomState.create(code, Date.now());
    await this.save(this.state);
    return true;
  }

  private async load() {
    if (!this.state) {
      const data = await this.ctx.storage.get<StoredRoom>('room');
      if (data) this.state = new RoomState(data);
    }
    return this.state;
  }

  private async save(state: RoomState) {
    const storage = this.ctx.storage;
    const alarm = state.nextAlarm();
    // 将快照和下一次唤醒一起提交，休眠后两者仍对应同一次变更。
    await Promise.all([
      storage.put('room', state.data),
      alarm === undefined ? storage.deleteAlarm() : storage.setAlarm(alarm),
    ]);
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({} satisfies Attachment);
    if (!(await this.load())) {
      this.send(server, { type: 'error', code: 'not_found' });
      server.close(4404, 'not_found');
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  private send(ws: WebSocket, message: ServerMessage) {
    try { ws.send(JSON.stringify(message)); } catch { /* 连接已断开 */ }
  }

  private broadcast(message: ServerMessage, except?: WebSocket) {
    const text = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except || !playerId(ws)) continue;
      try { ws.send(text); } catch { /* 连接已断开 */ }
    }
  }

  private async publish(state: RoomState) {
    await this.save(state);
    this.broadcast({ type: 'room', room: state.room });
  }

  private socketsOf(id: string) {
    return this.ctx.getWebSockets().filter(ws => playerId(ws) === id);
  }

  private overBudget(ws: WebSocket) {
    const second = Math.floor(Date.now() / 1000);
    const entry = this.budget.get(ws);
    if (!entry || entry.second !== second) { this.budget.set(ws, { second, count: 1 }); return false; }
    return ++entry.count > MESSAGE_BUDGET;
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string') return;
    if (this.overBudget(ws)) return;
    const message = parseClient(raw);
    if (!message) { this.send(ws, { type: 'error', code: 'bad_message' }); return; }
    const state = await this.load();
    if (!state) { this.send(ws, { type: 'error', code: 'not_found' }); ws.close(4404, 'not_found'); return; }
    const { room } = state;
    const id = playerId(ws);
    if (message.type === 'ping') { this.send(ws, { type: 'pong', c: message.c, s: Date.now() }); return; }
    if (message.type === 'hello') {
      if (id) { this.send(ws, { type: 'error', code: 'bad_message' }); return; }
      await this.hello(ws, state, message);
      return;
    }
    if (!id) { this.send(ws, { type: 'error', code: 'bad_message' }); return; }
    const player = room.players.find(item => item.id === id);
    if (!player) { ws.close(4400, 'gone'); return; }
    if (message.type === 'signal') {
      // 直连握手只转给同房间的另一个玩家，不落盘。
      if (message.to !== id && room.players.some(item => item.id === message.to)) {
        for (const target of this.socketsOf(message.to)) this.send(target, { type: 'signal', from: id, data: message.data });
      }
      return;
    }
    if (message.type === 'state') {
      if ((room.phase === 'countdown' || room.phase === 'racing') && player.status !== 'dnf') {
        this.broadcast({ ...message, id }, ws);
      }
      return;
    }
    const result = state.handle(player, message, Date.now());
    if (result === 'changed') {
      if (message.type === 'leave') ws.close(1000, 'left');
      await this.publish(state);
    } else if (result) this.send(ws, { type: 'error', code: result });
    else if (message.type === 'finish') this.send(ws, { type: 'room', room: state.room });
  }

  private async hello(ws: WebSocket, state: RoomState, message: Extract<ClientMessage, { type: 'hello' }>) {
    const player = state.join(message.name, message.playerId, () => crypto.randomUUID(), message.resumeToken);
    if (typeof player === 'string') {
      this.send(ws, { type: 'error', code: player });
      ws.close(player === 'full' ? 4429 : player === 'bad_message' ? 4400 : 4409, player);
      return;
    }
    // 顶替的旧连接不得再发消息，其迟到的 close 事件也不能把新连接判为掉线。
    for (const old of this.socketsOf(player.id)) {
      old.serializeAttachment({} satisfies Attachment);
      old.close(4000, 'replaced');
    }
    ws.serializeAttachment({ id: player.id } satisfies Attachment);
    await this.save(state);
    this.send(ws, { type: 'welcome', you: player.id, resumeToken: state.data.resumeTokens![player.id], room: state.room });
    this.broadcast({ type: 'room', room: state.room }, ws);
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code, reason);
    else ws.close();
    await this.disconnected(ws);
  }

  async webSocketError(ws: WebSocket) { await this.disconnected(ws); }

  private async disconnected(ws: WebSocket) {
    this.budget.delete(ws);
    const id = playerId(ws);
    if (!id) return;
    const state = await this.load();
    if (state?.disconnect(id, Date.now())) await this.publish(state);
  }

  async alarm() {
    const state = await this.load();
    if (!state) return;
    if (state.advance(Date.now()) === 'expired') {
      this.state = undefined;
      await this.ctx.storage.deleteAll();
    } else await this.publish(state);
  }
}
