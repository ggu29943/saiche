import type { Settings } from '@/game/settings';

type UiSound = 'move' | 'confirm' | 'back' | 'beepLow' | 'beepHigh';
const sounds = {
  beepLow: { notes: [660], length: .18, gain: .25 },
  beepHigh: { notes: [1320], length: .40, gain: .25 },
  move: { notes: [880], length: .03, gain: .15 },
  confirm: { notes: [660, 990], length: .04, gain: .2 },
  back: { notes: [990, 660], length: .04, gain: .2 },
};

export class AudioEngine {
  private graph?: { context: AudioContext; master: GainNode; ui: GainNode; noise: AudioBuffer };
  private paused = false;

  unlock(volume: Settings['volume']) {
    if (!this.graph) {
      if (typeof AudioContext === 'undefined') return;
      const context = new AudioContext();
      const master = context.createGain(), ui = context.createGain();
      ui.connect(master).connect(context.destination);
      const noise = context.createBuffer(1, Math.ceil(context.sampleRate * .18), context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      this.graph = { context, master, ui, noise };
      master.gain.setValueAtTime(volume.master, context.currentTime);
      ui.gain.setValueAtTime(volume.effects, context.currentTime);
    }
    // Keep the resume request in the original gesture for Safari.
    void this.graph.context.resume().catch(() => {});
  }

  setVolume(volume: Settings['volume']) {
    if (!this.graph) return;
    const { context, ui, master } = this.graph;
    master.gain.setTargetAtTime(volume.master, context.currentTime, .03);
    ui.gain.setTargetAtTime(volume.effects, context.currentTime, .03);
  }

  setPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    const context = this.graph?.context;
    if (context) void (paused ? context.suspend() : context.resume()).catch(() => {});
  }

  swoosh() {
    if (!this.graph || this.paused) return;
    const { context, ui, noise } = this.graph, now = context.currentTime;
    const source = context.createBufferSource(), filter = context.createBiquadFilter();
    const envelope = context.createGain();
    source.buffer = noise;
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(.85, now);
    filter.frequency.setValueAtTime(2000, now);
    filter.frequency.linearRampToValueAtTime(400, now + .18);
    envelope.gain.setValueAtTime(0, now);
    envelope.gain.linearRampToValueAtTime(.48, now + .018);
    envelope.gain.linearRampToValueAtTime(0, now + .18);
    source.connect(filter).connect(envelope).connect(ui);
    source.start(now);
    source.stop(now + .18);
  }

  play(sound: UiSound) {
    if (!this.graph || this.paused) return;
    const { context, ui } = this.graph, { notes, length, gain } = sounds[sound];
    notes.forEach((note, i) => {
      const start = context.currentTime + i * length, end = start + length;
      const tone = context.createOscillator(), envelope = context.createGain();
      tone.frequency.setValueAtTime(note, start);
      envelope.gain.setValueAtTime(0, start);
      const beep = sound === 'beepLow' || sound === 'beepHigh';
      envelope.gain.linearRampToValueAtTime(gain, start + (beep ? .005 : .004));
      if (beep) envelope.gain.setTargetAtTime(0,start+.005,.04);
      else envelope.gain.linearRampToValueAtTime(0, end);
      tone.connect(envelope).connect(ui);
      tone.start(start);
      tone.stop(end);
    });
  }
}
