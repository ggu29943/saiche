// 联机协议（1.3.0）。游戏和 server/ghost-share 的房间服务共用这一份类型与校验。
// 不 import 任何游戏模块，服务器打包时可以直接引用。
//
// 房间状态都由服务器的 room 快照下发：大厅 → 加载 → 倒计时 → 比赛 → 回到大厅（带上一场结果）。
// 比赛中只有位置（state）走单独的转发消息。

export const ROOM_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const ROOM_CODE = new RegExp(`^[${ROOM_ALPHABET}]{5}$`);
export const GHOST_CODE = new RegExp(`^[${ROOM_ALPHABET}]{6}$`);
export const MAX_PLAYERS = 8;
export const LAP_CHOICES = [1, 3, 5] as const;
export const TRACKS = ['valley', 'coast'] as const;
export const CARS = ['hatch', 'coupe', 'rally'] as const;
/** 每秒发送自己位置的次数。 */
export const STATE_HZ = 10;
/** 显示其他玩家时延后的毫秒数（约两次发送间隔），用来插值。 */
export const REMOTE_DELAY_MS = 200;
/** 倒计时：服务器发出发车时间后，再过这么久亮绿灯。 */
export const COUNTDOWN_MS = 3500;
export const LOAD_TIMEOUT_MS = 30_000;
export const FINISH_WINDOW_MS = 60_000;
export const DROP_GRACE_MS = 15_000;
/** 房主暂停后，点「继续」再过这么久所有车同时恢复。 */
export const RESUME_COUNTDOWN_MS = 3000;
/** 暂停最长这么久，之后自动继续（同样倒数）。 */
export const PAUSE_MAX_MS = 180_000;
export const MAX_NAME = 12;
export const MAX_MESSAGE_BYTES = 512;
/** 直连握手（WebRTC 的 SDP / ICE）比普通消息大，单独放宽。 */
export const MAX_SIGNAL_BYTES = 4096;

export type TrackId = typeof TRACKS[number];
export type CarId = typeof CARS[number];
export type LapCount = typeof LAP_CHOICES[number];
export type Phase = 'lobby' | 'loading' | 'countdown' | 'racing';
export type PlayerStatus = 'lobby' | 'loading' | 'loaded' | 'racing' | 'finished' | 'dnf';

export interface PlayerInfo {
  id: string;
  name: string;
  car: CarId;
  paint: number;
  ready: boolean;
  connected: boolean;
  status: PlayerStatus;
  /** 发车格（0 起）；只在加载和比赛期间有意义。 */
  slot: number;
  place: number | null;
  raceMs: number | null;
}

/** slot：发车格位，结算页按它取玩家颜色，和比赛中一致。 */
export interface ResultRow { id: string; name: string; car: CarId; slot: number; place: number | null; raceMs: number | null }
export interface RaceResults { race: number; track: TrackId; laps: LapCount; rows: ResultRow[] }

export interface RoomConfig {
  track: TrackId;
  laps: LapCount;
  collisions: boolean;
}

export interface RoomInfo extends RoomConfig {
  code: string;
  phase: Phase;
  host: string;
  /** 第几场比赛，从 1 开始；每次开始比赛加 1。 */
  race: number;
  /** 服务器时间（ms）：绿灯亮起的时刻。倒计时和比赛期间有值。 */
  goAt: number | null;
  /** 房主暂停的服务器时间；没暂停为 null。 */
  pausedAt: number | null;
  /** 暂停后定好的恢复时刻（倒数结束）；还没点继续为 null。 */
  resumeAt: number | null;
  /** 本场已结束的暂停累计时长（ms），比赛时间要扣掉。 */
  pausedMs: number;
  players: PlayerInfo[];
  /** 最近一场比赛的结果，回到大厅后仍保留。 */
  results: RaceResults | null;
}

/** 位置快照。t 是发送方自己的比赛时间（ms，绿灯为 0）。 */
export interface CarState {
  t: number;
  p: [number, number, number];
  q: [number, number, number, number];
  v: number;
  /** 世界坐标速度（m/s）。 */
  w: [number, number, number];
  /** 复位保护期间重复携带复位时刻（与 t 同一时钟）。 */
  resetAt?: number;
  lap: number;
  dist: number;
}

export type ClientMessage =
  | { type: 'hello'; name: string; playerId?: string; resumeToken?: string; version: string }
  | { type: 'pick'; car: CarId; paint: number }
  | { type: 'ready'; value: boolean }
  | ({ type: 'config' } & RoomConfig)
  | { type: 'start' }
  | { type: 'pause' }
  /** 直连握手：服务器原样转给房间里的 to。 */
  | { type: 'signal'; to: string; data: string }
  | { type: 'resume' }
  | { type: 'loaded' }
  | ({ type: 'state' } & CarState)
  | { type: 'finish'; race?: number }
  | { type: 'quit' }
  | { type: 'leave' }
  | { type: 'ping'; c: number };

export type ErrorCode = 'not_found' | 'full' | 'in_progress' | 'not_host' | 'not_ready' | 'bad_message' | 'rate_limited';

export type ServerMessage =
  | { type: 'welcome'; you: string; resumeToken: string; room: RoomInfo }
  | { type: 'room'; room: RoomInfo }
  | ({ type: 'state'; id: string } & CarState)
  | { type: 'pong'; c: number; s: number }
  | { type: 'signal'; from: string; data: string }
  | { type: 'error'; code: ErrorCode };

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const vector = (value: unknown, length: number): value is number[] =>
  Array.isArray(value) && value.length === length && value.every(item => finite(item) && Math.abs(item) < 1e6);
const oneOf = <T extends string | number>(list: readonly T[], value: unknown): value is T => list.includes(value as T);

export function cleanName(name: string) {
  return [...name.replace(/[\u0000-\u001f\u007f]/g, '').trim()].slice(0, MAX_NAME).join('');
}

/** 中转和直连的封包不同，进入插值、碰撞缓冲的快照必须遵守同一组约束。 */
export function parseCarState(value: unknown): CarState | null {
  if (!value || typeof value !== 'object') return null;
  const { t, p, q, v, w, lap, dist, resetAt } = value as Partial<CarState>;
  if (!finite(t) || !vector(p, 3) || !vector(q, 4) || !finite(v) || !vector(w, 3)) return null;
  if (Math.hypot(...q) < 1e-6 || !finite(lap) || !Number.isSafeInteger(lap) || !finite(dist)) return null;
  if (resetAt !== undefined && (!finite(resetAt) || resetAt < 0 || resetAt > t)) return null;
  return { t, p, q, v, w, lap, dist, ...(resetAt !== undefined ? { resetAt } : {}) };
}

/** ASCII 状态包的长度就是字节数。 */
export function messageBytes(raw: string) {
  return /[^\x00-\x7f]/.test(raw) ? new TextEncoder().encode(raw).length : raw.length;
}

/** 校验客户端消息；不合法返回 null。服务器对每条消息都调用。 */
export function parseClient(raw: string): ClientMessage | null {
  if (raw.length > MAX_SIGNAL_BYTES) return null;
  const bytes = messageBytes(raw);
  if (bytes > MAX_SIGNAL_BYTES) return null;
  let data: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    data = parsed as Record<string, unknown>;
  } catch { return null; }
  if (data.type === 'signal') {
    return typeof data.to === 'string' && /^[\w-]{8,64}$/.test(data.to) && typeof data.data === 'string'
      ? { type: 'signal', to: data.to, data: data.data } : null;
  }
  if (bytes > MAX_MESSAGE_BYTES) return null;
  switch (data.type) {
    case 'hello': {
      if (typeof data.name !== 'string' || typeof data.version !== 'string') return null;
      const name = cleanName(data.name);
      if (!name) return null;
      const playerId = typeof data.playerId === 'string' && /^[\w-]{8,64}$/.test(data.playerId) ? data.playerId : undefined;
      const token = data.resumeToken;
      if (token !== undefined && (typeof token !== 'string' || !/^[0-9a-f-]{36}$/i.test(token))) return null;
      return { type: 'hello', name, playerId, version: data.version.slice(0, 16), ...(typeof token === 'string' ? { resumeToken: token } : {}) };
    }
    case 'pick':
      return oneOf(CARS, data.car) && Number.isSafeInteger(data.paint) && (data.paint as number) >= 0 && (data.paint as number) < 16
        ? { type: 'pick', car: data.car, paint: data.paint as number } : null;
    case 'ready': return typeof data.value === 'boolean' ? { type: 'ready', value: data.value } : null;
    case 'config':
      return oneOf(TRACKS, data.track) && oneOf(LAP_CHOICES, data.laps) && typeof data.collisions === 'boolean'
        ? { type: 'config', track: data.track, laps: data.laps, collisions: data.collisions } : null;
    case 'state': {
      const state = parseCarState(data);
      return state ? { type: 'state', ...state } : null;
    }
    case 'ping': return finite(data.c) ? { type: 'ping', c: data.c } : null;
    case 'finish':
      if (data.race === undefined) return { type: 'finish' }; // legacy clients never replay finishes
      return typeof data.race === 'number' && Number.isSafeInteger(data.race) && data.race > 0 ? { type: 'finish', race: data.race } : null;
    case 'start': case 'loaded': case 'quit': case 'leave': case 'pause': case 'resume':
      return { type: data.type };
    default: return null;
  }
}

export type Progress = Pick<PlayerInfo, 'id' | 'status' | 'place'> & Pick<CarState, 'lap' | 'dist'>;

function group(p: Progress) {
  return p.status === 'finished' ? 0 : p.status === 'dnf' ? 2 : 1;
}

/** 名次排序：已完成的按完成先后；其余按圈数、圈内距离从高到低；DNF 最后。 */
export function compareProgress(a: Progress, b: Progress) {
  return group(a) - group(b) ||
    (a.status === 'finished' ? (a.place ?? 0) - (b.place ?? 0) : b.lap - a.lap || b.dist - a.dist) || a.id.localeCompare(b.id);
}

export function rankPlayers<T extends Progress>(players: readonly T[]) {
  return [...players].sort(compareProgress);
}

/** 车是否处于房主暂停中：暂停后到恢复倒数结束之前都算。 */
export function isFrozen(room: Pick<RoomInfo, 'pausedAt' | 'resumeAt'>, now: number) {
  return room.pausedAt !== null && (room.resumeAt === null || now < room.resumeAt);
}

/** 扣掉暂停后的比赛时间（ms，绿灯为 0）。暂停中停在暂停那一刻；恢复倒数结束后接着走。 */
export function raceElapsed(room: Pick<RoomInfo, 'goAt' | 'pausedAt' | 'resumeAt' | 'pausedMs'>, now: number) {
  if (room.goAt === null) return -Infinity;
  let paused = room.pausedMs;
  if (room.pausedAt !== null) paused += (room.resumeAt !== null && now >= room.resumeAt ? room.resumeAt : now) - room.pausedAt;
  return now - room.goAt - paused;
}
