// 联机房间（1.3.0）在 Cloudflare 上的外壳：每个房间码对应一个 Durable Object。
// 规则在 server/rooms/roomCore.ts（和 TapTap 云引擎版共用），这里只负责：
// 可休眠 WebSocket（每个连接用 attachment 记住玩家 id）、把房间状态存进 DO 存储（休眠醒来后恢复）、用 DO 闹钟定时。
import { DurableObject } from 'cloudflare:workers';
import { Budget, RoomCore, newRoom, wakeTime, type Conn, type Stored } from '../../rooms/roomCore';

interface Attachment { id?: string }

function conn(ws: WebSocket): Conn {
  return {
    key: ws,
    get id() { return (ws.deserializeAttachment() as Attachment | null)?.id; },
    bind(id) { ws.serializeAttachment({ id } satisfies Attachment); },
    send(text) { ws.send(text); },
    close(code, reason) { ws.close(code, reason); },
  };
}

export class RaceRoom extends DurableObject<Env> {
  private data?: Stored;
  private readonly budget = new Budget();

  /** POST /rooms 调用：房间码未被占用时初始化并返回 true。 */
  async create(code: string): Promise<boolean> {
    if (await this.load()) return false;
    this.data = newRoom(code);
    await this.persist(this.data, wakeTime(this.data));
    return true;
  }

  private async load() {
    this.data ??= await this.ctx.storage.get<Stored>('room');
    return this.data;
  }

  private async persist(data: Stored, wake: number | null) {
    await this.ctx.storage.put('room', data);
    if (wake !== null) await this.ctx.storage.setAlarm(wake);
    else await this.ctx.storage.deleteAlarm();
  }

  private core(data: Stored) {
    return new RoomCore(data, {
      conns: () => this.ctx.getWebSockets().map(conn),
      save: (next, wake) => this.persist(next, wake),
      destroy: async () => { this.data = undefined; await this.ctx.storage.deleteAll(); },
    });
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({} satisfies Attachment);
    if (!(await this.load())) {
      server.send(JSON.stringify({ type: 'error', code: 'not_found' }));
      server.close(4404, 'not_found');
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || this.budget.over(ws)) return;
    const data = await this.load();
    if (!data) { ws.send(JSON.stringify({ type: 'error', code: 'not_found' })); ws.close(4404, 'not_found'); return; }
    await this.core(data).message(conn(ws), raw);
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code, reason);
    else ws.close();
    await this.disconnected(ws);
  }

  async webSocketError(ws: WebSocket) { await this.disconnected(ws); }

  private async disconnected(ws: WebSocket) {
    this.budget.forget(ws);
    const data = await this.load();
    if (data) await this.core(data).closed(conn(ws));
  }

  async alarm() {
    const data = await this.load();
    if (data) await this.core(data).alarm();
  }
}
