import type { AssetManager } from '@/assets/assetManager';
import type { EngineVoice } from '@/assets/manifest';
import { clamp } from '@/math/scalar';
import type { CarConfig } from '@/physics/types';
import type { EngineSource } from './synthEngine';

type Voice = Pick<EngineVoice, 'rpm' | 'load'>;
export type EngineRecording = Voice & { buffer: AudioBuffer };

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
    return buffer ? { rpm: voice.rpm, load: voice.load, buffer } : null;
  }));
  return recordings.every(voice => voice !== null) ? recordings : null;
}

export class SampledEngine implements EngineSource {
  private readonly loops: { source: AudioBufferSourceNode; gain: GainNode }[];

  constructor(private readonly context: AudioContext, bus: GainNode, private readonly recordings: readonly EngineRecording[],
    rpm: number, load: number) {
    const mix = engineMix(rpm, load, recordings), now = context.currentTime;
    this.loops = recordings.map(({ buffer }, i) => {
      const source = new AudioBufferSourceNode(context, { buffer, loop: true, playbackRate: mix[i].playbackRate });
      const gain = new GainNode(context, { gain: mix[i].gain });
      source.connect(gain).connect(bus);
      return { source, gain };
    });
    for (const { source } of this.loops) source.start(now);
  }

  update(rpm: number, load: number) {
    const mix = engineMix(rpm, load, this.recordings), now = this.context.currentTime;
    this.loops.forEach(({ source, gain }, i) => {
      source.playbackRate.setTargetAtTime(mix[i].playbackRate, now, .03);
      gain.gain.setTargetAtTime(mix[i].gain, now, .03);
    });
  }

  stop() {
    for (const { source, gain } of this.loops) {
      source.stop();
      gain.disconnect();
    }
  }
}
