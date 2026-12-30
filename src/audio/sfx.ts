import type { AssetManager } from '@/assets/assetManager';
import { slideAngle, tyreSlide } from '@/game/tyreSlide';
import { clamp } from '@/math/scalar';
import type { CarConfig, WheelState } from '@/physics/types';
import type { Vehicle } from '@/physics/vehicle';
import { whiteNoise } from './synthEngine';
import { loopTarget } from './loopTarget';

type Slip = Pick<WheelState, 'kappa' | 'beta' | 'contact' | 'surface'>;

export function skidAmount(wheels: readonly Slip[], kp: number, ap: number) {
  let peak = 0;
  for (const wheel of wheels) {
    if (!wheel.contact || (wheel.surface !== 'asphalt' && wheel.surface !== 'kerb')) continue;
    const longitudinal = Math.max(0, Math.abs(wheel.kappa) - .9 * kp) / .4;
    const lateral = Math.max(0, Math.abs(Math.atan(wheel.beta)) - .9 * ap) / .3;
    peak = Math.max(peak, longitudinal + lateral);
  }
  return clamp(peak, 0, 1);
}

// 普通制动、起步仍按原有滑移量播放。持续横滑时，轮胎打滑声到顶后仍随负载和滑速变化。
export function skidMix(vehicle: Vehicle, speed: number) {
  const { wheels, kp, ap, cfg } = vehicle;
  const skid = skidAmount(wheels, kp, ap);
  const angle = slideAngle(vehicle);
  const slide = Math.max(tyreSlide(wheels[2], cfg.mass, angle), tyreSlide(wheels[3], cfg.mass, angle));
  return {
    level: Math.max(.7 * skid, .94 * Math.sqrt(slide)) * Math.min(1, speed / 8),
    rate: .9 + .2 * skid + slide * (.05 + .12 * Math.min(1, speed / 30)),
  };
}

// 规格未指定：从现有路面录音分出低频滚动声，路缘稍粗，侧滑时让出空间。
// 仅压到路缘、碎石或草地的车轮贡献左右偏移，普通柏油保持居中。
export function roadMix(wheels: readonly Pick<WheelState, 'contact' | 'surface'>[],
  mounts: CarConfig['wheels'], speed: number, skid: number) {
  let loose = 0, hard = 0, kerb = 0, balance = 0;
  for (let i = 0; i < wheels.length; i++) {
    const { contact, surface } = wheels[i];
    if (!contact) continue;
    if (surface === 'gravel' || surface === 'grass') loose++;
    else hard++;
    if (surface === 'kerb') kerb++;
    if (surface !== 'asphalt') balance += mounts[i].side === 'left' ? -1 : 1;
  }
  const pace = clamp((speed - 2) / 53, 0, 1);
  return {
    loose,
    roll: .36 * pace * ((hard + .5 * kerb) / 4) * (1 - .8 * skid),
    frequency: 145 + 175 * pace + 240 * kerb / Math.max(1, hard),
    pan: .32 * balance / Math.max(1, loose + kerb),
  };
}

const loopNames = ['tyre_skid', 'surface_gravel'] as const;
const burstNames = ['impact_light', 'impact_heavy', 'shift'] as const;
type LoopName = typeof loopNames[number];
type BurstName = typeof burstNames[number];
export type EffectRecordings = Partial<Record<LoopName | BurstName, AudioBuffer>>;

export async function loadEffectRecordings(context: AudioContext, assets: AssetManager): Promise<EffectRecordings> {
  const manifest = await assets.loadManifest();
  const recordings: EffectRecordings = {};
  await Promise.all([...loopNames, ...burstNames].map(async name => {
    const path = manifest.audio[name];
    if (!path) console.info('[assets] missing', name);
    const buffer = await assets.loadAudio(context, path);
    if (buffer) recordings[name] = buffer;
  }));
  return recordings;
}

function brownNoise(context: AudioContext) {
  const buffer = whiteNoise(context, 2), samples = buffer.getChannelData(0);
  let previous = 0;
  for (let i = 0; i < samples.length; i++) {
    previous = (previous + .02 * samples[i]) / 1.02;
    samples[i] = previous * 3.5;
  }
  return buffer;
}

type Loop = { source: AudioBufferSourceNode; gain: GainNode; filter?: BiquadFilterNode };
const filters: Record<LoopName, BiquadFilterOptions> = {
  tyre_skid: { type: 'bandpass', frequency: 1100, Q: 1.2 },
  surface_gravel: { type: 'lowpass', frequency: 600 },
};

export class RaceEffects {
  private readonly loops: Record<LoopName, Loop>;
  private readonly impactNoise: AudioBuffer;
  private readonly tread: BiquadFilterNode;
  private readonly treadGain: GainNode;
  private readonly roadPan?: StereoPannerNode;
  private recordings: EffectRecordings;
  private lastImpactTime = -Infinity;
  private previousGear?: number;

  constructor(private readonly context: AudioContext, private readonly bus: GainNode, recordings: EffectRecordings = {}) {
    this.recordings = recordings;
    this.impactNoise = whiteNoise(context, .12);
    const hiss = whiteNoise(context, 2);
    const now = context.currentTime;
    const start = (name: LoopName): Loop => {
      const recorded = this.recordings[name];
      return this.startLoop(recorded ?? (name === 'surface_gravel' ? brownNoise(context) : hiss),
        new GainNode(context, { gain: 0 }), now, recorded ? undefined : filters[name]);
    };
    this.loops = { tyre_skid: start('tyre_skid'), surface_gravel: start('surface_gravel') };
    // Keep both channels at unity in the centre, including for mono recordings.
    if (typeof StereoPannerNode !== 'undefined') {
      this.roadPan = new StereoPannerNode(context, { channelCount: 2, channelCountMode: 'explicit' });
      this.roadPan.connect(bus);
    }
    this.loops.tyre_skid.gain.connect(bus);
    this.loops.surface_gravel.gain.connect(this.roadPan ?? bus);
    this.tread = new BiquadFilterNode(context, { type: 'lowpass', frequency: 145, Q: -4 });
    this.treadGain = new GainNode(context, { gain: 0 });
    this.tread.connect(this.treadGain).connect(this.roadPan ?? bus);
    if (recordings.surface_gravel) this.loops.surface_gravel.source.connect(this.tread);
  }

  private startLoop(buffer: AudioBuffer, gain: GainNode, now: number, options?: BiquadFilterOptions): Loop {
    const source = new AudioBufferSourceNode(this.context, { buffer, loop: true });
    const filter = options && new BiquadFilterNode(this.context, options);
    if (filter) source.connect(filter).connect(gain);
    else source.connect(gain);
    source.start(now);
    return { source, gain, filter };
  }

  useRecordings(recordings: EffectRecordings) {
    this.recordings = recordings;
    const now = this.context.currentTime;
    for (const name of loopNames) {
      const clip = recordings[name];
      if (!clip) continue;
      const { source, gain, filter } = this.loops[name];
      source.stop();
      source.disconnect();
      filter?.disconnect();
      this.loops[name] = this.startLoop(clip, gain, now);
      if (name === 'surface_gravel') this.loops[name].source.connect(this.tread);
    }
  }

  update(vehicle: Vehicle, lastImpact: number) {
    const { wheels } = vehicle, now = this.context.currentTime;
    const speed = Math.hypot(...vehicle.vel);
    const skid = skidMix(vehicle, speed);
    const { loose, roll, frequency, pan } = roadMix(wheels, vehicle.cfg.wheels, speed, skid.level);
    if (this.roadPan) loopTarget(this.roadPan.pan, pan, now);
    if (this.recordings.surface_gravel) {
      loopTarget(this.tread.frequency, frequency, now);
      loopTarget(this.treadGain.gain, roll, now);
    }
    this.setLoop('tyre_skid', skid.level, skid.rate, now);
    this.setLoop('surface_gravel', loose / 4 * Math.min(1, speed / 20) * .6, .8 + .4 * Math.min(1, speed / 30), now);

    if (lastImpact > 1500 && now - this.lastImpactTime >= .15) {
      this.lastImpactTime = now;
      this.play(lastImpact > 6000 ? 'impact_heavy' : 'impact_light', clamp(lastImpact / 9000, .2, 1), now);
    }
    if (this.previousGear !== undefined && vehicle.gear !== this.previousGear) this.play('shift', .5, now);
    this.previousGear = vehicle.gear;
  }

  private setLoop(name: LoopName, level: number, rate: number, now: number) {
    const { source, gain } = this.loops[name];
    loopTarget(gain.gain, level, now);
    loopTarget(source.playbackRate, rate, now);
  }

  private play(name: BurstName, level: number, now: number) {
    const context = this.context;
    const gain = new GainNode(context, { gain: level });
    gain.connect(this.bus);
    const buffer = this.recordings[name];
    if (buffer) {
      const source = new AudioBufferSourceNode(context, { buffer });
      source.connect(gain);
      source.start(now);
      return;
    }
    gain.gain.setTargetAtTime(0, now, .03);
    if (name === 'shift') {
      const tone = new OscillatorNode(context, { type: 'square', frequency: 90 });
      tone.connect(gain);
      tone.start(now);
      tone.stop(now + .04);
    } else {
      const source = new AudioBufferSourceNode(context, { buffer: this.impactNoise });
      const filter = new BiquadFilterNode(context, { type: 'lowpass', frequency: 900 });
      source.connect(filter).connect(gain);
      source.start(now);
    }
  }

  stop() {
    this.roadPan?.disconnect();
    this.tread.disconnect();
    this.treadGain.disconnect();
    for (const { source, gain } of Object.values(this.loops)) {
      source.stop();
      gain.disconnect();
    }
  }
}

const uiSounds = {
  beepLow: { notes: [660], length: .18, gain: .25 },
  beepHigh: { notes: [1320], length: .40, gain: .25 },
  move: { notes: [880], length: .03, gain: .15 },
  confirm: { notes: [660, 990], length: .04, gain: .2 },
  back: { notes: [990, 660], length: .04, gain: .2 },
};
export type UiSound = keyof typeof uiSounds;

export function playUiSound(context: AudioContext, bus: GainNode, sound: UiSound) {
  const { notes, length, gain } = uiSounds[sound];
  const now = context.currentTime, beep = sound === 'beepLow' || sound === 'beepHigh';
  notes.forEach((note, i) => {
    const start = now + i * length;
    const tone = new OscillatorNode(context, { frequency: note });
    const envelope = new GainNode(context, { gain: 0 });
    envelope.gain.setTargetAtTime(gain, start, (beep ? .005 : .004) / 3);
    envelope.gain.setTargetAtTime(0, start + (beep ? .005 : length * .7), beep ? .04 : .004);
    tone.connect(envelope).connect(bus);
    tone.start(start);
    tone.stop(start + length);
  });
}
