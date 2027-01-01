import type { EndlessRail } from './settings';

/** Speeds are targets, not the speed at the moment the race starts. */
export const ENDLESS_RAIL_SPEED_KMH: Readonly<Record<EndlessRail, number>> = { train: 200, highSpeed: 350 };
export const ENDLESS_RAIL_RAMP_S: Readonly<Record<EndlessRail, number>> = { train: 60, highSpeed: 90 };
export const ENDLESS_RAIL_START_Z = 95;
const SERVICE_SPACING = 5000;

/** Integrate linear ramps exactly using simulation time, including the step that reaches the target. */
export class EndlessRailMotion {
  speedKmh = 0;
  travel = ENDLESS_RAIL_START_Z;

  reset() {
    this.speedKmh = 0;
    this.travel = ENDLESS_RAIL_START_Z;
  }

  advance(dt: number, rail: EndlessRail) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const target = ENDLESS_RAIL_SPEED_KMH[rail];
    const rate = target / ENDLESS_RAIL_RAMP_S[rail];
    const start = this.speedKmh;
    const delta = target - start;
    const toTarget = Math.abs(delta) / rate;
    const ramp = Math.min(dt, toTarget);
    this.speedKmh = dt >= toTarget ? target : start + Math.sign(delta) * rate * ramp;
    this.travel += ((start + this.speedKmh) * 0.5 * ramp + target * (dt - ramp)) / 3.6;
  }
}

/** Reuse the nearest train beyond the fog range, without resetting its service motion. */
export function endlessRailPosition(travel: number, playerZ: number) {
  return travel + Math.round((playerZ - travel) / SERVICE_SPACING) * SERVICE_SPACING;
}
