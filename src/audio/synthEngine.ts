import type { CarConfig } from '@/physics/types';

const cylinders: Record<CarConfig['id'], number> = { hatch: 4, coupe: 6, rally: 4 };
const distortion = Float32Array.from({ length: 2048 }, (_, i) => Math.tanh(2.5 * (2 * i / 2047 - 1)));

export function firingFrequency(id: CarConfig['id'], rpm: number) {
  return rpm / 60 * cylinders[id] / 2;
}

export function whiteNoise(context: BaseAudioContext, duration: number) {
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
}

export interface EngineSource {
  update(rpm: number, load: number): void;
  stop(): void;
}

export class SynthEngine implements EngineSource {
  private readonly oscillators: OscillatorNode[];
  private readonly noise: AudioBufferSourceNode;
  private readonly noiseFilter: BiquadFilterNode;
  private readonly noiseGain: GainNode;
  private readonly lowpass: BiquadFilterNode;
  private readonly output: GainNode;

  constructor(private readonly context: AudioContext, bus: GainNode, private readonly id: CarConfig['id'], rpm: number) {
    const frequency = firingFrequency(id, rpm);
    const sum = context.createGain();
    const shape = new WaveShaperNode(context, { curve: distortion });
    this.lowpass = new BiquadFilterNode(context, { type: 'lowpass', frequency: 400 + .2 * rpm, Q: .8 });
    this.output = new GainNode(context, { gain: .12 });
    sum.connect(shape).connect(this.lowpass).connect(this.output).connect(bus);

    const harmonics = [['sawtooth', 1, 1], ['square', .5, .4], ['sawtooth', 2, .25]] as const;
    this.oscillators = harmonics.map(([type, pitch, gain]) => {
      const oscillator = new OscillatorNode(context, { type, frequency: frequency * pitch });
      oscillator.connect(new GainNode(context, { gain })).connect(sum);
      oscillator.start();
      return oscillator;
    });
    this.noise = new AudioBufferSourceNode(context, { buffer: whiteNoise(context, 2), loop: true });
    this.noiseFilter = new BiquadFilterNode(context, { type: 'bandpass', frequency: 2 * frequency, Q: 4 });
    this.noiseGain = new GainNode(context, { gain: 0 });
    this.noise.connect(this.noiseFilter).connect(this.noiseGain).connect(sum);
    this.noise.start();
  }

  update(rpm: number, load: number) {
    const frequency = firingFrequency(this.id, rpm), now = this.context.currentTime;
    this.oscillators[0].frequency.setTargetAtTime(frequency, now, .03);
    this.oscillators[1].frequency.setTargetAtTime(frequency / 2, now, .03);
    this.oscillators[2].frequency.setTargetAtTime(frequency * 2, now, .03);
    this.noiseFilter.frequency.setTargetAtTime(frequency * 2, now, .03);
    this.noiseGain.gain.setTargetAtTime(.05 * load, now, .03);
    this.lowpass.frequency.setTargetAtTime(400 + 2600 * load + .2 * rpm, now, .03);
    this.output.gain.setTargetAtTime(.12 + .18 * load, now, .03);
  }

  stop() {
    for (const oscillator of this.oscillators) oscillator.stop();
    this.noise.stop();
    this.output.disconnect();
  }
}
