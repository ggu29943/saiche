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
import { cleanName } from '@/net/protocol';
import { MAX_SHARE_BYTES, packGhost, readGhostHeader, type SharedGhostMeta } from '@/net/ghostFormat';

export { cleanName, MAX_NAME as MAX_NAME_LENGTH } from '@/net/protocol';
export { MAX_SHARE_BYTES, type SharedGhostMeta } from '@/net/ghostFormat';
export { toBase64, fromBase64 } from './base64';

const STRIDE = 9;
const SCALE = [1000, 100, 100, 100, 100, 10000, 10000, 10000, 10000] as const;
export interface SharedGhost extends SharedGhostMeta { frames: Float32Array }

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
  return packGhost(meta, body);
}

function readShare(bytes: Uint8Array) {
  const header = readGhostHeader(bytes);
  if (!header || typeof header.game !== 'string') return null;
  const { track, car, lapMs, name, game, offset } = header;
  return { meta: { track, car, lapMs, name: cleanName(name), game: game.slice(0, 16) }, offset };
}

export function readSharedMeta(bytes: Uint8Array): SharedGhostMeta | null {
  return readShare(bytes)?.meta ?? null;
}

export async function decodeSharedGhost(bytes: Uint8Array): Promise<SharedGhost | null> {
  if (bytes.length > MAX_SHARE_BYTES) return null;
  const share = readShare(bytes);
  if (!share) return null;
  const { meta, offset } = share;
  try {
    const reader = new Reader(await pipe(bytes.subarray(offset), new DecompressionStream('deflate-raw')));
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
