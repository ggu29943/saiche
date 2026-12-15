// 极限线联机房间服务器的 Node.js 版（给 TapTap 云引擎用，国内机房）。
// 和 Cloudflare 版共用同一套房间规则（../../rooms/roomCore.ts），协议见游戏仓库 src/net/protocol.ts。
//   POST /rooms           → 201 { code }
//   GET  /rooms/:code/ws  → WebSocket
// 房间只放在内存里：一个实例跑所有房间；实例重启时进行中的房间会丢失（玩家重新建房即可）。
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { ROOM_ALPHABET, ROOM_CODE } from '../../../src/net/protocol';
import { Budget, RoomCore, newRoom, wakeTime, type Conn, type Stored } from '../../rooms/roomCore';

// 云引擎通过环境变量告诉程序监听哪个端口；本地默认 8788。
const PORT = Number(process.env.LEANCLOUD_APP_PORT ?? process.env.PORT ?? 8788);
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS
  ?? 'https://ggu29943.github.io,https://localhost,http://localhost:4173,http://localhost:5173').split(',').map(item => item.trim());
/** 同时存在的房间上限，防止被刷爆内存。 */
const MAX_ROOMS = 2000;
/** 每个 IP 每分钟最多建 10 个房间（和 Cloudflare 版一致）。 */
const ROOM_LIMIT = 10;
/** setTimeout 最长只能等约 24.8 天。 */
const MAX_DELAY = 2 ** 31 - 1;

interface Room { data: Stored; sockets: Set<WebSocket>; timer?: NodeJS.Timeout }
const rooms = new Map<string, Room>();
const ids = new WeakMap<WebSocket, string>();
const budget = new Budget();
const created = new Map<string, { minute: number; count: number }>();

function conn(ws: WebSocket): Conn {
  return {
    key: ws,
    get id() { return ids.get(ws); },
    bind(id) { ids.set(ws, id); },
    send(text) { ws.send(text); },
    close(code, reason) { ws.close(code, reason); },
  };
}

function core(code: string, room: Room) {
  return new RoomCore(room.data, {
    conns: () => [...room.sockets].map(conn),
    save: (_data, wake) => schedule(code, room, wake),
    destroy: () => { clearTimeout(room.timer); rooms.delete(code); },
  });
}

/** 到 wake 时刻叫醒房间处理计时（发车、暂停、掉线、冲线窗口、空房间清理）。 */
function schedule(code: string, room: Room, wake: number | null) {
  clearTimeout(room.timer);
  room.timer = undefined;
  if (wake === null) return;
  room.timer = setTimeout(() => {
    if (rooms.get(code) === room) void core(code, room).alarm().catch(error => console.error('[alarm]', code, error));
  }, Math.min(MAX_DELAY, Math.max(0, wake - Date.now())));
}

function newRoomCode() {
  let code = '';
  while (code.length < 5) {
    for (const b of crypto.getRandomValues(new Uint8Array(10))) if (b < 248 && code.length < 5) code += ROOM_ALPHABET[b % 31];
  }
  return code;
}

/** 云引擎在负载均衡后面：真实 IP 在 X-Forwarded-For 的第一个。 */
function clientIp(request: IncomingMessage) {
  const forwarded = request.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return first || request.socket.remoteAddress || 'unknown';
}

function rateLimited(ip: string) {
  const minute = Math.floor(Date.now() / 60_000);
  const entry = created.get(ip);
  if (!entry || entry.minute !== minute) { created.set(ip, { minute, count: 1 }); return false; }
  return ++entry.count > ROOM_LIMIT;
}

function allowed(origin: string | undefined) { return !origin || ALLOWED_ORIGINS.includes(origin); }

function corsHeaders(request: IncomingMessage): Record<string, string> {
  const origin = request.headers.origin;
  if (!origin || !ALLOWED_ORIGINS.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin',
  };
}

function json(response: ServerResponse, status: number, body: unknown, headers: Record<string, string>) {
  response.writeHead(status, { ...headers, 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

const server = createServer((request, response) => {
  const headers = corsHeaders(request);
  const path = new URL(request.url ?? '/', 'http://localhost').pathname;
  if (request.method === 'OPTIONS') { response.writeHead(204, headers); response.end(); return; }
  // 云引擎的健康检查。
  if (request.method === 'GET' && (path === '/' || path === '/__engine/1/ping')) { json(response, 200, { ok: true }, headers); return; }
  if (request.method === 'POST' && path === '/rooms') {
    if (rateLimited(clientIp(request))) { json(response, 429, { error: 'rate_limited' }, headers); return; }
    if (rooms.size >= MAX_ROOMS) { json(response, 503, { error: 'busy' }, headers); return; }
    let code = newRoomCode();
    while (rooms.has(code)) code = newRoomCode();
    const room: Room = { data: newRoom(code), sockets: new Set() };
    rooms.set(code, room);
    schedule(code, room, wakeTime(room.data));
    console.log(JSON.stringify({ event: 'room', code }));
    json(response, 201, { code }, headers);
    return;
  }
  json(response, 404, { error: 'not_found' }, headers);
});

const sockets = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 });

server.on('upgrade', (request, socket, head) => {
  const match = /^\/rooms\/([^/]+)\/ws$/.exec(new URL(request.url ?? '/', 'http://localhost').pathname);
  // 浏览器发起的 WebSocket 一定带 Origin：只接受网页版和 APK。
  if (!match || !allowed(request.headers.origin) || !ROOM_CODE.test(match[1].toUpperCase())) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  const code = match[1].toUpperCase();
  sockets.handleUpgrade(request, socket, head, ws => {
    const room = rooms.get(code);
    if (!room) { ws.send(JSON.stringify({ type: 'error', code: 'not_found' })); ws.close(4404, 'not_found'); return; }
    room.sockets.add(ws);
    ws.on('message', (raw, binary) => {
      if (binary || budget.over(ws) || rooms.get(code) !== room) return;
      void core(code, room).message(conn(ws), raw.toString()).catch(error => console.error('[message]', code, error));
    });
    ws.on('close', () => {
      room.sockets.delete(ws);
      budget.forget(ws);
      if (rooms.get(code) === room) void core(code, room).closed(conn(ws)).catch(error => console.error('[close]', code, error));
    });
    ws.on('error', () => ws.terminate());
  });
});

server.listen(PORT, () => console.log(`apex rooms listening on ${PORT}`));
