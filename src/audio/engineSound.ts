import type { AssetManager } from '@/assets/assetManager';
import type { EngineVoice } from '@/assets/manifest';
import { clamp } from '@/math/scalar';
import type { CarConfig } from '@/physics/types';
import type { EngineSource } from './synthEngine';
import { loopTarget } from './loopTarget';

type Voice = Pick<EngineVoice, 'rpm' | 'load'>;
export type EngineRecording = Voice & { buffer: AudioBuffer; loopStart: number; loopEnd: number };

// 规格未指定：三车 12 条单声道录音的首尾各有 40 ms 重合。
// 在重合段内匹配接缝两侧的波形，保持完整的发动机周期，不改解码缓存。
export function engineLoop(samples: Float32Array, sampleRate: number) {
  const overlap = Math.round(sampleRate * .04);
  const period = samples.length - overlap;
  if (overlap < 4 || period < overlap) return { loopStart: 0, loopEnd: 0 };
  let start = 0, best = Infinity;
  for (let i = 2; i + 1 < overlap; i++) {
    const jump = samples[i] - samples[period + i - 1];
    let error = jump * jump;
    for (let j = i - 2; j <= i + 1; j++) {
      const delta = samples[j] - samples[period + j];
      error += delta * delta;
    }
    if (error < best) { best = error; start = i; }
  }
  return { loopStart: start / sampleRate, loopEnd: (start + period) / sampleRate };
}

export function engineMix(rpm: number, load: number, voices: readonly Voice[]) {
  const on = voices.filter(voice => voice.load === 'on').sort((a, b) => a.rpm - b.rpm);
  let index = 0;
  while (on[index + 1] && rpm >= on[index + 1].rpm) index++;
  const low = on[index], high = on[index + 1];
  const phase = high ? clamp((rpm - low.rpm) / (high.rpm - low.rpm), 0, 1) * Math.PI / 2 : 0;
  const onGain = .35 + .65 * load;
  return voices.map(voice => ({
    gain: voice.load === 'off' ? (1 - load) * .8
      : (voice === low ? Math.cos(phase) : voice === high ? Math.sin(phase) : 0) * onGain,
    playbackRate: clamp(rpm / voice.rpm, .5, 2),
  }));
}

export async function loadEngineRecordings(context: AudioContext, assets: AssetManager, id: CarConfig['id']) {
  const voices = (await assets.loadManifest()).cars[id]?.engine;
  const on = Array.isArray(voices) ? voices.filter(voice => voice?.load === 'on') : [];
  if (!Array.isArray(voices) || voices.length !== 4 || on.length !== 3 || !voices.some(voice => voice?.load === 'off') ||
      voices.some(voice => !voice?.file || !Number.isFinite(voice.rpm) || voice.rpm <= 0) ||
      new Set(on.map(voice => voice.rpm)).size !== 3) {
    console.info('[assets] missing', id + ' engine recordings');
    return null;
  }
  const recordings = await Promise.all(voices.map(async voice => {
    const buffer = await assets.loadAudio(context, voice.file);
    if (!buffer) return null;
    const loop = engineLoop(buffer.getChannelData(0), buffer.sampleRate);
    return { rpm: voice.rpm, load: voice.load, buffer, ...loop };
  }));
  return recordings.every(voice => voice !== null) ? recordings : null;
}

// 规格未指定：录音中 575–630 Hz 的窄峰容易盖过排气基音。
// 松油时进一步收住这一段。只处理本车录音，不影响轮胎和提示声。
const presenceDb = (load: number) => -6 + 3 * load;

export class SampledEngine implements EngineSource {
  private readonly presence: BiquadFilterNode;
  private readonly body: BiquadFilterNode;
  private readonly loops: { source: AudioBufferSourceNode; gain: GainNode }[];

  constructor(private readonly context: AudioContext, bus: GainNode, private readonly recordings: readonly EngineRecording[],
    rpm: number, load: number) {
    const mix = engineMix(rpm, load, recordings), now = context.currentTime;
    this.presence = new BiquadFilterNode(context, { type: 'peaking', frequency: 590, Q: .9, gain: presenceDb(load) });
    this.body = new BiquadFilterNode(context, { type: 'lowshelf', frequency: 160, gain: 1.8 });
    this.presence.connect(this.body).connect(bus);
    this.loops = recordings.map(({ buffer, loopStart, loopEnd }, i) => {
      const source = new AudioBufferSourceNode(context, {
        buffer, loop: true, loopStart, loopEnd, playbackRate: mix[i].playbackRate,
      });
      const gain = new GainNode(context, { gain: 0 });
      loopTarget(gain.gain, mix[i].gain, now);
      source.connect(gain).connect(this.presence);
      return { source, gain };
    });
    for (const { source } of this.loops) source.start(now);
  }

  update(rpm: number, load: number) {
    const mix = engineMix(rpm, load, this.recordings), now = this.context.currentTime;
    loopTarget(this.presence.gain, presenceDb(load), now);
    this.loops.forEach(({ source, gain }, i) => {
      loopTarget(source.playbackRate, mix[i].playbackRate, now);
      loopTarget(gain.gain, mix[i].gain, now);
    });
  }

  stop() {
    this.presence.disconnect();
    this.body.disconnect();
    for (const { source, gain } of this.loops) {
      source.stop();
      gain.disconnect();
    }
  }
}
