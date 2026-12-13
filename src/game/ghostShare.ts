// 幽灵车分享格式（1.2.0）。本机存档仍是 ghost.ts 的原始 Float32Array，只有分享和好友幽灵车用这个格式。
//
// 字节布局：
//   'APXG'  4 字节魔数
//   u8      格式版本（当前 1）
//   u16LE   头部 JSON 的字节数 n
//   n 字节  头部 JSON（UTF-8）：{ track, car, lapMs, name, game }
//   其余    deflate-raw 压缩的帧数据
//
// 帧数据（压缩前）：varint 帧数，随后每帧 9 个整数，都以「二阶差分 + zigzag + varint」写入：
//   时间（ms）、圈内距离（cm）、位置 xyz（cm）、四元数 wxyz（×10000，解码后重新归一化）。
// 录像是 30 Hz，分享时隔帧保留（15 Hz），首帧和末帧始终保留，末帧时间就是圈速。
import type { CarConfig } from '@/physics/types';
import type { TrackData } from '@/track/types';

const MAGIC = [0x41, 0x50, 0x58, 0x47]; // APXG
const FORMAT = 1;
const STRIDE = 9;
const SCALE = [1000, 100, 100, 100, 100, 10000, 10000, 10000, 10000] as const;
export const MAX_NAME_LENGTH = 12;
// 服务器同样按这个上限拒收；一圈 90 秒约 10 KB，留足余量。
export const MAX_SHARE_BYTES = 24 * 1024;
const TRACKS = new Set<string>(['valley', 'coast']);
const CARS = new Set<string>(['hatch', 'coupe', 'rally']);

export interface SharedGhostMeta {
  track: TrackData['id'];
  car: CarConfig['id'];
  lapMs: number;
  name: string;
  game: string;
}
export interface SharedGhost extends SharedGhostMeta { frames: Float32Array }

export function cleanName(name: string) {
  // 去掉控制字符和首尾空白，按字符（不是 UTF-16 单元）截断，表情不会被切半。
  return [...name.replace(/[\u0000-\u001f\u007f]/g, '').trim()].slice(0, MAX_NAME_LENGTH).join('');
}

function shareFrames(frames: Float32Array) {
  const count = frames.length / STRIDE;
  const keep: number[] = [];
  for (let i = 0; i < count; i += 2) keep.push(i);
  if (keep.at(-1) !== count - 1) keep.push(count - 1);
  return keep;
}

class Writer {
  private bytes: number[] = [];
  varint(value: number) {
    let v = value >>> 0;
    while (v >= 0x80) { this.bytes.push((v & 0x7f) | 0x80); v >>>= 7; }
    this.bytes.push(v);
  }
  signed(value: number) { this.varint(value >= 0 ? value * 2 : -value * 2 - 1); }
  finish() { return Uint8Array.from(this.bytes); }
}

class Reader {
  private offset = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) { this.bytes = bytes; }
  varint() {
    let result = 0, shift = 0;
    for (;;) {
      if (this.offset >= this.bytes.length || shift > 28) throw new Error('truncated');
      const byte = this.bytes[this.offset++];
      result += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return result;
      shift += 7;
    }
  }
  signed() { const v = this.varint(); return v % 2 ? -(v + 1) / 2 : v / 2; }
  get done() { return this.offset === this.bytes.length; }
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const input = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(input).arrayBuffer());
}

export async function encodeSharedGhost(ghost: SharedGhost): Promise<Uint8Array> {
  const writer = new Writer();
  const keep = shareFrames(ghost.frames);
  writer.varint(keep.length);
  const prev = new Array<number>(STRIDE).fill(0), prev2 = new Array<number>(STRIDE).fill(0);
  keep.forEach((frame, n) => {
    for (let k = 0; k < STRIDE; k++) {
      const value = Math.round(ghost.frames[frame * STRIDE + k] * SCALE[k]);
      // 二阶差分：用前两帧线性外推作为预测，匀速运动时残差接近 0。
      const predicted = n === 0 ? 0 : n === 1 ? prev[k] : 2 * prev[k] - prev2[k];
      writer.signed(value - predicted);
      prev2[k] = prev[k]; prev[k] = value;
    }
  });
  const body = await pipe(writer.finish(), new CompressionStream('deflate-raw'));
  const meta: SharedGhostMeta = {
    track: ghost.track, car: ghost.car, lapMs: Math.round(ghost.lapMs), name: cleanName(ghost.name), game: ghost.game,
  };
  const header = new TextEncoder().encode(JSON.stringify(meta));
  const out = new Uint8Array(4 + 1 + 2 + header.length + body.length);
  out.set(MAGIC, 0);
  out[4] = FORMAT;
  new DataView(out.buffer).setUint16(5, header.length, true);
  out.set(header, 7);
  out.set(body, 7 + header.length);
  return out;
}

export function readSharedMeta(bytes: Uint8Array): SharedGhostMeta | null {
  try {
    if (bytes.length < 7 || MAGIC.some((b, i) => bytes[i] !== b) || bytes[4] !== FORMAT) return null;
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint16(5, true);
    if (7 + length > bytes.length) return null;
    const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(7, 7 + length))) as Partial<SharedGhostMeta>;
    if (!TRACKS.has(String(meta.track)) || !CARS.has(String(meta.car))) return null;
    if (typeof meta.lapMs !== 'number' || !Number.isFinite(meta.lapMs) || meta.lapMs <= 0) return null;
    if (typeof meta.name !== 'string' || typeof meta.game !== 'string') return null;
    return { track: meta.track!, car: meta.car!, lapMs: meta.lapMs, name: cleanName(meta.name), game: meta.game.slice(0, 16) };
  } catch { return null; }
}

export async function decodeSharedGhost(bytes: Uint8Array): Promise<SharedGhost | null> {
  const meta = readSharedMeta(bytes);
  if (!meta || bytes.length > MAX_SHARE_BYTES) return null;
  try {
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint16(5, true);
    const reader = new Reader(await pipe(bytes.subarray(7 + length), new DecompressionStream('deflate-raw')));
    const count = reader.varint();
    if (count < 2 || count > 20000) return null;
    const frames = new Float32Array(count * STRIDE);
    const prev = new Array<number>(STRIDE).fill(0), prev2 = new Array<number>(STRIDE).fill(0);
    for (let n = 0; n < count; n++) {
      for (let k = 0; k < STRIDE; k++) {
        const predicted = n === 0 ? 0 : n === 1 ? prev[k] : 2 * prev[k] - prev2[k];
        const value = predicted + reader.signed();
        prev2[k] = prev[k]; prev[k] = value;
        frames[n * STRIDE + k] = value / SCALE[k];
      }
      const q = n * STRIDE + 5;
      const norm = Math.hypot(frames[q], frames[q + 1], frames[q + 2], frames[q + 3]);
      if (!(norm > .5)) return null;
      for (let j = 0; j < 4; j++) frames[q + j] /= norm;
      if (frames[n * STRIDE] < 0 || (n > 0 && frames[n * STRIDE] <= frames[(n - 1) * STRIDE])) return null;
    }
    if (!reader.done || !frames.every(Number.isFinite)) return null;
    return { ...meta, frames };
  } catch { return null; }
}

export function toBase64(bytes: Uint8Array) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function fromBase64(text: string): Uint8Array | null {
  try { return Uint8Array.from(atob(text), c => c.charCodeAt(0)); }
  catch { return null; }
}
