// 幽灵车分享与好友幽灵车（1.2.0）：上传自己的最佳圈换短码，凭短码导入好友的幽灵车并永久存在本机。
import { version } from '../../package.json';
import { STORAGE_PREFIX } from '@/config/constants';
import type { CarConfig } from '@/physics/types';
import type { TrackData } from '@/track/types';
import { decodeGhost } from './ghost';
import { cleanName, decodeSharedGhost, encodeSharedGhost, fromBase64, readSharedMeta, toBase64, type SharedGhostMeta } from './ghostShare';
import { bestRecordKey, getJSON, getString, setJSON, setString, type BestRecord } from './storage';

export const GHOST_API = 'https://apex-ghost-share.apex-ghost-share.workers.dev';
export const SHARE_PAGE = 'https://ggu29943.github.io/saiche/';
export const CODE_PATTERN = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;

type TrackId = TrackData['id'];
type CarId = CarConfig['id'];
export interface FriendGhost extends SharedGhostMeta { code: string; importedIso: string; data: string }
interface ShareCache { lapMs: number; name: string; code: string; expiresAt: string }
export type GhostError = 'network' | 'not_found' | 'invalid' | 'rate_limited' | 'no_ghost' | 'too_large';

const friendsKey = STORAGE_PREFIX + 'friendGhosts.v1';
const nicknameKey = STORAGE_PREFIX + 'nickname.v1';
const ownGhostKey = (track: TrackId, car: CarId) => STORAGE_PREFIX + 'ghost.v1.' + track + '.' + car;
const shareKey = (track: TrackId, car: CarId) => STORAGE_PREFIX + 'shared.v1.' + track + '.' + car;
const DAY_MS = 24 * 60 * 60 * 1000;

export const nickname = () => cleanName(getString(nicknameKey) ?? '');
export const setNickname = (name: string) => setString(nicknameKey, cleanName(name));
export const shareLink = (code: string) => SHARE_PAGE + '?ghost=' + code;

export function normalizeCode(text: string) {
  // 接受整条分享链接或手打的短码；容忍小写、空格和连字符。短码字母表里没有 0/O/1/I/L，打错了就判无效。
  const fromLink = /[?&]ghost=([^&#\s]+)/i.exec(text)?.[1] ?? text;
  const code = fromLink.toUpperCase().replace(/[\s-]/g, '');
  return CODE_PATTERN.test(code) ? code : null;
}

export function friends(): FriendGhost[] {
  const stored = getJSON<unknown>(friendsKey);
  if (!Array.isArray(stored)) return [];
  return stored.filter((item): item is FriendGhost => {
    if (typeof item !== 'object' || item === null) return false;
    const ghost = item as Partial<FriendGhost>;
    if (typeof ghost.code !== 'string' || typeof ghost.data !== 'string' || typeof ghost.importedIso !== 'string') return false;
    const bytes = fromBase64(ghost.data);
    const meta = bytes && readSharedMeta(bytes);
    return Boolean(meta && meta.track === ghost.track && meta.car === ghost.car && meta.lapMs === ghost.lapMs);
  });
}

export const friendsOn = (track: TrackId) => friends().filter(ghost => ghost.track === track);

export function removeFriend(code: string) {
  setJSON(friendsKey, friends().filter(ghost => ghost.code !== code));
}

export async function friendFrames(ghost: FriendGhost) {
  const bytes = fromBase64(ghost.data);
  return bytes ? (await decodeSharedGhost(bytes))?.frames ?? null : null;
}

async function request(path: string, init?: RequestInit): Promise<Response | GhostError> {
  try {
    const response = await fetch(GHOST_API + path, { ...init, signal: AbortSignal.timeout(15000) });
    if (response.status === 404) return 'not_found';
    if (response.status === 429) return 'rate_limited';
    if (response.status === 413) return 'too_large';
    if (response.status === 400) return 'invalid';
    return response.ok ? response : 'network';
  } catch { return 'network'; }
}

export async function importGhost(text: string): Promise<FriendGhost | GhostError> {
  const code = normalizeCode(text);
  if (!code) return 'not_found';
  const response = await request('/ghosts/' + code);
  if (typeof response === 'string') return response;
  const bytes = new Uint8Array(await response.arrayBuffer());
  const shared = await decodeSharedGhost(bytes);
  if (!shared) return 'invalid';
  const { frames: _frames, ...meta } = shared;
  const ghost: FriendGhost = { ...meta, code, importedIso: new Date().toISOString(), data: toBase64(bytes) };
  setJSON(friendsKey, [ghost, ...friends().filter(item => item.code !== code)]);
  return ghost;
}

export function ownRecord(track: TrackId, car: CarId) {
  const best = getJSON<BestRecord>(bestRecordKey(track, car));
  const encoded = getString(ownGhostKey(track, car));
  if (!best || !(best.lapMs > 0) || !encoded) return null;
  const frames = decodeGhost(encoded);
  // 与 RaceController 相同：末帧时间要和记录对得上，否则是写入失败留下的旧录像。
  if (!frames || Math.abs(frames[frames.length - 9] * 1000 - best.lapMs) > 35) return null;
  return { best, frames };
}

export function cachedShare(track: TrackId, car: CarId) {
  const record = ownRecord(track, car), cache = getJSON<ShareCache>(shareKey(track, car));
  if (!record || !cache || cache.lapMs !== record.best.lapMs || cache.name !== nickname()) return null;
  return Date.parse(cache.expiresAt) - Date.now() > DAY_MS ? cache : null;
}

export async function shareGhost(track: TrackId, car: CarId): Promise<ShareCache | GhostError> {
  const cached = cachedShare(track, car);
  if (cached) return cached;
  const record = ownRecord(track, car);
  if (!record) return 'no_ghost';
  const name = nickname();
  const bytes = await encodeSharedGhost({ track, car, lapMs: record.best.lapMs, name, game: version, frames: record.frames });
  const response = await request('/ghosts', { method: 'POST', body: bytes, headers: { 'Content-Type': 'application/octet-stream' } });
  if (typeof response === 'string') return response;
  const result = await response.json() as { code?: unknown; expiresAt?: unknown };
  if (typeof result.code !== 'string' || typeof result.expiresAt !== 'string') return 'network';
  const share: ShareCache = { lapMs: record.best.lapMs, name, code: result.code, expiresAt: result.expiresAt };
  setJSON(shareKey(track, car), share);
  return share;
}

/** 读出地址栏里的 ?ghost=短码 并把它从地址栏去掉，刷新页面时不会重复导入。 */
export function takeLinkedGhost() {
  try {
    const url = new URL(location.href);
    const code = normalizeCode(url.searchParams.get('ghost') ?? '');
    if (!url.searchParams.has('ghost')) return undefined;
    url.searchParams.delete('ghost');
    history.replaceState(history.state, '', url);
    return code ?? undefined;
  } catch { return undefined; }
}
