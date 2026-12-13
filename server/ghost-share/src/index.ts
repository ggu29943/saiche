// 极限线在线服务。
// 幽灵车分享（1.2.0）：数据格式见游戏仓库 src/game/ghostShare.ts；这里只校验文件头，不解压帧数据。
//   POST /ghosts          body: 分享格式的字节（≤ 24 KB） → 201 { code, expiresAt }
//   GET  /ghosts/:code    → 200 分享格式的字节；不存在或已过期 → 404
// 联机房间（1.3.0）：协议见游戏仓库 src/net/protocol.ts，房间逻辑见 ./room.ts。
//   POST /rooms           → 201 { code }
//   GET  /rooms/:code/ws  → WebSocket
import { ROOM_ALPHABET, ROOM_CODE } from '../../../src/net/protocol';
export { RaceRoom } from './room';
const MAX_BYTES = 24 * 1024;
const TTL_SECONDS = 90 * 24 * 60 * 60;
// 去掉 0/O、1/I/L 这类容易看错的字符，31 个字符取 6 位约 8.9 亿种组合。
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;
const TRACKS = new Set(['valley', 'coast']);
const CARS = new Set(['hatch', 'coupe', 'rally']);

interface GhostMeta { track: string; car: string; lapMs: number; name: string }

function newCode() {
  // 取 [0, 248) 的随机字节再对 31 取模（248 = 31 × 8），每个字符等概率。
  let code = '';
  while (code.length < 6) {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    for (const b of bytes) if (b < 248 && code.length < 6) code += ALPHABET[b % 31];
  }
  return code;
}

function readMeta(bytes: Uint8Array): GhostMeta | null {
  if (bytes.length < 8 || bytes[0] !== 0x41 || bytes[1] !== 0x50 || bytes[2] !== 0x58 || bytes[3] !== 0x47 || bytes[4] !== 1) return null;
  const length = bytes[5] | (bytes[6] << 8);
  if (length === 0 || 7 + length >= bytes.length) return null;
  try {
    const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(7, 7 + length))) as Partial<GhostMeta>;
    if (!TRACKS.has(String(meta.track)) || !CARS.has(String(meta.car))) return null;
    if (typeof meta.lapMs !== 'number' || !(meta.lapMs > 0 && meta.lapMs < 3_600_000)) return null;
    if (typeof meta.name !== 'string' || meta.name.length > 40) return null;
    return { track: meta.track!, car: meta.car!, lapMs: Math.round(meta.lapMs), name: meta.name };
  } catch { return null; }
}

function cors(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin');
  const allowed = env.ALLOWED_ORIGINS.split(',').map(value => value.trim());
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}

async function readBody(request: Request) {
  // 逐块读取并在超过上限时立即停止，不把超大请求整个读进内存。
  const declared = Number(request.headers.get('Content-Length') ?? 0);
  if (declared > MAX_BYTES || !request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

async function upload(request: Request, env: Env, headers: Record<string, string>) {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (!(await env.UPLOAD_LIMIT.limit({ key: ip })).success) return json({ error: 'rate_limited' }, 429, headers);
  const bytes = await readBody(request);
  if (!bytes) return json({ error: 'too_large' }, 413, headers);
  const meta = readMeta(bytes);
  if (!meta) return json({ error: 'invalid_ghost' }, 400, headers);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode();
    if (await env.GHOSTS.get(code, 'stream') !== null) continue;
    await env.GHOSTS.put(code, bytes, { expirationTtl: TTL_SECONDS, metadata: meta });
    const expiresAt = new Date(Date.now() + TTL_SECONDS * 1000).toISOString();
    console.log(JSON.stringify({ event: 'upload', code, track: meta.track, car: meta.car, lapMs: meta.lapMs, bytes: bytes.length }));
    return json({ code, expiresAt }, 201, headers);
  }
  return json({ error: 'busy' }, 503, headers);
}

async function fetchGhost(request: Request, env: Env, code: string, headers: Record<string, string>) {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (!(await env.FETCH_LIMIT.limit({ key: ip })).success) return json({ error: 'rate_limited' }, 429, headers);
  if (!CODE.test(code)) return json({ error: 'not_found' }, 404, headers);
  const value = await env.GHOSTS.get(code, 'arrayBuffer');
  if (value === null) return json({ error: 'not_found' }, 404, headers);
  return new Response(value, {
    headers: { ...headers, 'Content-Type': 'application/octet-stream', 'Cache-Control': 'public, max-age=3600' },
  });
}

function newRoomCode() {
  let code = '';
  while (code.length < 5) {
    for (const b of crypto.getRandomValues(new Uint8Array(10))) if (b < 248 && code.length < 5) code += ROOM_ALPHABET[b % 31];
  }
  return code;
}

async function createRoom(request: Request, env: Env, headers: Record<string, string>) {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  if (!(await env.ROOM_LIMIT.limit({ key: ip })).success) return json({ error: 'rate_limited' }, 429, headers);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newRoomCode();
    if (await env.ROOMS.getByName(code).create(code)) {
      console.log(JSON.stringify({ event: 'room', code }));
      return json({ code }, 201, headers);
    }
  }
  return json({ error: 'busy' }, 503, headers);
}

function joinRoom(request: Request, env: Env, code: string) {
  if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
  // 浏览器发起的 WebSocket 一定带 Origin：只接受网页版和 APK。
  const origin = request.headers.get('Origin');
  if (origin && !env.ALLOWED_ORIGINS.split(',').map(value => value.trim()).includes(origin)) return new Response('forbidden', { status: 403 });
  if (!ROOM_CODE.test(code)) return new Response('not found', { status: 404 });
  return env.ROOMS.getByName(code).fetch(request);
}

export default {
  async fetch(request, env): Promise<Response> {
    const headers = cors(request, env);
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (url.pathname === '/rooms' && request.method === 'POST') return createRoom(request, env, headers);
    const room = /^\/rooms\/([^/]+)\/ws$/.exec(url.pathname);
    if (room && request.method === 'GET') return joinRoom(request, env, room[1].toUpperCase());
    if (url.pathname === '/ghosts' && request.method === 'POST') return upload(request, env, headers);
    const match = /^\/ghosts\/([^/]+)$/.exec(url.pathname);
    if (match && request.method === 'GET') return fetchGhost(request, env, match[1].toUpperCase(), headers);
    return json({ error: 'not_found' }, 404, headers);
  },
} satisfies ExportedHandler<Env>;
