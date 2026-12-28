/** Each actual endpoint change counts once; traversing intermediate slider values does not. */
type Endpoint = 0 | 24;
const endpoint = (hour: number): Endpoint | undefined => hour === 0 || hour === 24 ? hour : undefined;
export const PORTAL_SWITCHES = 5;
export const PORTAL_WINDOW_MS = 3000;

export class EndlessPortalGesture {
  private last?: Endpoint;
  private readonly switches: number[] = [];
  private triggered = false;
  constructor(initialHour: number) { this.last = endpoint(initialHour); }

  sample(hour: number, now: number): boolean {
    const next = endpoint(hour);
    if (this.triggered || next === undefined || next === this.last) return false;
    if (this.last === undefined) { this.last = next; return false; }
    this.last = next;
    while (this.switches.length && now - this.switches[0] > PORTAL_WINDOW_MS) this.switches.shift();
    this.switches.push(now);
    if (this.switches.length < PORTAL_SWITCHES) return false;
    this.triggered = true;
    return true;
  }
}
