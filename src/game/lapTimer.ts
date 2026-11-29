import type { Track } from '@/track/track';

type InvalidReason = 'offtrack' | 'reset';
interface LapRecord { timeMs: number; sectorsMs: [number, number, number]; valid: boolean }
export type LapEvent =
  | { type: 'sector'; index: 0 | 1; timeMs: number }
  | ({ type: 'lap' } & LapRecord)
  | { type: 'invalid'; reason: InvalidReason };

export class LapTimer {
  readonly laps: LapRecord[] = [];
  private lapNumber = 1;
  private elapsed = 0;
  private lapStart = 0;
  private distance = 0;
  private previousS = 0;
  private running = false;
  private invalidLap = false;
  private pendingInvalid?: InvalidReason;
  private sectors: number[] = [];

  constructor(private readonly track: Track) {
    this.reset(track.data.startS - track.data.spawnBehindStart);
  }

  get lap() { return this.lapNumber; }
  get raceTime() { return this.elapsed; }
  get lapTime() { return this.elapsed - this.lapStart; }
  get lapDist() { return this.distance; }
  get invalid() { return this.invalidLap; }
  get fastestValidLap() {
    let fastest: LapRecord | undefined;
    for (const lap of this.laps) {
      if (lap.valid && (!fastest || lap.timeMs < fastest.timeMs)) fastest = lap;
    }
    return fastest;
  }

  private progressDelta(from: number, to: number) {
    const { length } = this.track;
    const difference = to - from;
    if (difference > length / 2) return difference - length;
    if (difference < -length / 2) return difference + length;
    return difference;
  }

  reset(spawnS: number) {
    this.running = false;
    this.lapNumber = 1;
    this.elapsed = this.lapStart = 0;
    this.previousS = spawnS;
    this.distance = this.progressDelta(this.track.data.startS, spawnS);
    this.invalidLap = false;
    this.pendingInvalid = undefined;
    this.sectors.length = this.laps.length = 0;
  }

  start() {
    this.elapsed = this.lapStart = 0;
    this.running = true;
  }

  invalidate(reason: InvalidReason) {
    if (this.invalidLap) return;
    this.invalidLap = true;
    this.pendingInvalid = reason;
  }

  step(dt: number, s: number | null, allWheelsOff: boolean): LapEvent[] {
    if (!this.running) return [];
    this.elapsed += dt;
    if (s !== null) {
      this.distance += this.progressDelta(this.previousS, s);
      this.previousS = s;
    }
    const events: LapEvent[] = [];
    if (allWheelsOff) this.invalidate('offtrack');
    if (this.pendingInvalid) {
      events.push({ type: 'invalid', reason: this.pendingInvalid });
      this.pendingInvalid = undefined;
    }

    const timeMs = Math.round(this.lapTime * 1000);
    const { data, length } = this.track;
    for (const index of [0, 1] as const) {
      if (index === this.sectors.length && this.distance >= data.sectorFractions[index + 1] * length) {
        const time = timeMs - (index === 1 ? this.sectors[0] : 0);
        this.sectors.push(time);
        events.push({ type: 'sector', index, timeMs: time });
      }
    }
    if (this.distance >= length) {
      const [first, second] = this.sectors;
      const record: LapRecord = { timeMs, sectorsMs: [first, second, timeMs - first - second], valid: !this.invalidLap };
      events.push({ type: 'lap', ...record });
      this.laps.push(record);
      this.distance -= length;
      this.lapNumber++;
      this.lapStart = this.elapsed;
      this.invalidLap = false;
      this.sectors.length = 0;
    }
    return events;
  }
}
