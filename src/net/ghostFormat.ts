// APXG 头部由游戏和分享服务共读。Worker 不需要导入录像编解码器或解压帧数据。
import { CARS, TRACKS, type CarId, type TrackId } from './protocol';

export const MAX_SHARE_BYTES = 24 * 1024;
const signature = [0x41, 0x50, 0x58, 0x47, 1] as const; // APXG，格式版本 1
const prefixBytes = signature.length + 2;

export interface SharedGhostMeta {
  track: TrackId;
  car: CarId;
  lapMs: number;
  name: string;
  game: string;
}

export function packGhost(meta: SharedGhostMeta, body: Uint8Array) {
  const header = new TextEncoder().encode(JSON.stringify(meta));
  const out = new Uint8Array(prefixBytes + header.length + body.length);
  out.set(signature);
  new DataView(out.buffer).setUint16(signature.length, header.length, true);
  out.set(header, prefixBytes);
  out.set(body, prefixBytes + header.length);
  return out;
}

export function readGhostHeader(bytes: Uint8Array) {
  if (bytes.length < prefixBytes || signature.some((b, i) => bytes[i] !== b)) return null;
  const size = new DataView(bytes.buffer, bytes.byteOffset).getUint16(signature.length, true);
  const offset = prefixBytes + size;
  if (!size || offset > bytes.length) return null;
  try {
    const { track, car, lapMs, name, game } = JSON.parse(
      new TextDecoder().decode(bytes.subarray(prefixBytes, offset)),
    ) as Partial<SharedGhostMeta>;
    if (!track || !TRACKS.includes(track) || !car || !CARS.includes(car)) return null;
    if (typeof lapMs !== 'number' || !Number.isFinite(lapMs) || lapMs <= 0 || typeof name !== 'string') return null;
    return { track, car, lapMs, name, game, offset };
  } catch { return null; }
}
