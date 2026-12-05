import { AssetManager } from '@/assets/assetManager';
import { DEFAULT_SETTINGS, type Settings } from '@/game/settings';
import { expDecay } from '@/math/scalar';
import type { CarConfig } from '@/physics/types';
import type { Vehicle } from '@/physics/vehicle';
import { SynthEngine, whiteNoise, type EngineSource } from './synthEngine';
import { loadEngineRecordings, SampledEngine, type EngineRecording } from './engineSound';
import { loadEffectRecordings, RaceEffects, playUiSound, type EffectRecordings, type UiSound } from './sfx';

export function engineLoad(current: number, throttle: number, tcsScale: number, limiterCut: boolean, dt: number) {
  const target = limiterCut ? 0 : throttle * tcsScale;
  return current + (target - current) * expDecay(10, dt);
}

export class AudioEngine {
  private readonly assets = new AssetManager(import.meta.env.BASE_URL + 'assets/');
  private readonly recordings = new Map<CarConfig['id'], {
    pending: Promise<EngineRecording[] | null>;
    ready?: EngineRecording[];
  }>();
  private graph?: { context: AudioContext; master: GainNode; engine: GainNode; fx: GainNode; ui: GainNode; noise: AudioBuffer };
  private volume = DEFAULT_SETTINGS.volume;
  private paused = false;
  private car?: CarConfig;
  private voice?: EngineSource;
  private effects?: RaceEffects;
  private pendingEffects?: Promise<EffectRecordings>;
  private effectRecordings?: EffectRecordings;
  private load = 0;
  private rpm = 0;
  private shiftGain = 1;

  prepareMenuAudio() {
    if (!this.graph) {
      if (typeof AudioContext === 'undefined') return;
      const context = new AudioContext();
      const master = new GainNode(context, { gain: this.volume.master });
      const engine = new GainNode(context, { gain: this.volume.engine });
      const fx = new GainNode(context, { gain: this.volume.effects });
      const ui = new GainNode(context, { gain: this.volume.effects });
      const limiter = new DynamicsCompressorNode(context, { threshold: -14, knee: 10, ratio: 4, attack: .003, release: .25 });
      engine.connect(master);
      fx.connect(master);
      ui.connect(master);
      master.connect(limiter).connect(context.destination);
      this.graph = { context, master, engine, fx, ui, noise: whiteNoise(context, .18) };
    }
  }

  unlock() {
    this.prepareMenuAudio();
    if (this.car && !this.voice) this.startVoice();
    // Safari requires resume() inside the original keyboard/touch gesture.
    this.resumeFromGesture();
  }

  // 会在标题页的手势中调用，也能在手柄先进入菜单后接受首次触摸或键盘手势。
  resumeFromGesture = () => {
    const context = this.graph?.context;
    if (!this.paused && context && context.state !== 'running') void context.resume().catch(() => {});
  };

  setVolume(volume: Settings['volume']) {
    this.volume = volume;
    if (!this.graph) return;
    const { context, ui, master, engine, fx } = this.graph;
    master.gain.setTargetAtTime(volume.master, context.currentTime, .03);
    engine.gain.setTargetAtTime(volume.engine * this.shiftGain, context.currentTime, .03);
    fx.gain.setTargetAtTime(volume.effects, context.currentTime, .03);
    ui.gain.setTargetAtTime(volume.effects, context.currentTime, .03);
  }

  setPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    const context = this.graph?.context;
    if (context) void (paused ? context.suspend() : context.resume()).catch(() => {});
  }

  startRace(car: CarConfig) {
    this.endRace();
    this.car = car;
    this.rpm = car.engine.idleRpm;
    this.startVoice();
  }

  endRace() {
    this.voice?.stop();
    this.voice = undefined;
    this.effects?.stop();
    this.effects = undefined;
    this.car = undefined;
    this.load = 0;
    this.shiftGain = 1;
    this.setVolume(this.volume);
  }

  prepareRace(id: CarConfig['id']) {
    if (!this.graph) return;
    this.pendingEffects ??= loadEffectRecordings(this.graph.context, this.assets).then(recordings => {
      this.effectRecordings = recordings;
      return recordings;
    });
    const cached = this.recordings.get(id);
    if (cached) return cached;
    const entry = {
      ready: undefined as EngineRecording[] | undefined,
      pending: loadEngineRecordings(this.graph.context, this.assets, id).then(recordings => {
        entry.ready = recordings ?? undefined;
        return recordings;
      }),
    };
    this.recordings.set(id, entry);
    return entry;
  }

  private startVoice() {
    if (!this.graph || !this.car) return;
    const { context, engine, fx } = this.graph;
    const id = this.car.id, prepared = this.prepareRace(id);
    const effects = this.effects = new RaceEffects(context, fx, this.effectRecordings);
    if (!this.effectRecordings) void this.pendingEffects?.then(recordings => {
      if (this.effects === effects) effects.useRecordings(recordings);
    });
    if (prepared?.ready) {
      this.voice = new SampledEngine(context, engine, prepared.ready, this.rpm, this.load);
      return;
    }
    const fallback = this.voice = new SynthEngine(context, engine, id, this.rpm);
    void prepared?.pending.then(recordings => {
      if (!recordings || this.voice !== fallback) return;
      const replacement = new SampledEngine(context, engine, recordings, this.rpm, this.load);
      fallback.stop();
      this.voice = replacement;
    });
  }

  update(dt: number, vehicle: Vehicle, throttle: number, lastImpact: number) {
    if (!this.graph || !this.voice || this.paused) return;
    this.load = engineLoad(this.load, throttle, vehicle.tcsScale, vehicle.limiterCut, dt);
    this.rpm = vehicle.rpm;
    this.voice.update(this.rpm, this.load);
    this.effects?.update(vehicle, lastImpact);
    const shiftGain = vehicle.shiftTimer > 0 ? .7 : 1;
    if (shiftGain !== this.shiftGain) {
      this.shiftGain = shiftGain;
      this.graph.engine.gain.setTargetAtTime(this.volume.engine * shiftGain, this.graph.context.currentTime, .03);
    }
  }

  swoosh() {
    if (!this.graph || this.paused) return;
    const { context, ui, noise } = this.graph, now = context.currentTime;
    const source = new AudioBufferSourceNode(context, { buffer: noise });
    const filter = new BiquadFilterNode(context, { type: 'bandpass', frequency: 2000, Q: .85 });
    const envelope = new GainNode(context, { gain: 0 });
    filter.frequency.setTargetAtTime(400, now, .03);
    envelope.gain.setTargetAtTime(.48, now, .006);
    envelope.gain.setTargetAtTime(0, now + .018, .035);
    source.connect(filter).connect(envelope).connect(ui);
    source.start(now);
    source.stop(now + .18);
  }

  play(sound: UiSound) {
    if (!this.graph || this.paused) return;
    playUiSound(this.graph.context, this.graph.ui, sound);
  }
}
