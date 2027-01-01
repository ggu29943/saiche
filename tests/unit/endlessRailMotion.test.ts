import { describe, expect, it } from 'vitest';
import { EndlessRailMotion, endlessRailPosition, ENDLESS_RAIL_START_Z } from '@/game/endlessRailMotion';

describe('endless rail motion', () => {
  it.each([['train', 60, 200], ['highSpeed', 90, 350]] as const)(
    '%s starts stationary, ramps linearly and cruises at its cap', (rail, duration, cap) => {
      const motion = new EndlessRailMotion();
      expect(motion.speedKmh).toBe(0);
      expect(motion.travel).toBe(ENDLESS_RAIL_START_Z);
      motion.advance(duration / 4, rail);
      expect(motion.speedKmh).toBeCloseTo(cap / 4, 10);
      expect(motion.travel).toBeCloseTo(ENDLESS_RAIL_START_Z + (cap / 8) / 3.6 * duration / 4, 8);
      motion.advance(duration / 4, rail);
      expect(motion.speedKmh).toBeCloseTo(cap / 2, 10);
      // One step crosses the end of the ramp; only its remainder is at cruise speed.
      motion.advance(duration / 2 + 2, rail);
      expect(motion.speedKmh).toBe(cap);
      expect(motion.travel).toBeCloseTo(ENDLESS_RAIL_START_Z + cap / 3.6 * (duration / 2 + 2), 8);
      motion.advance(50, rail);
      expect(motion.speedKmh).toBe(cap);
    },
  );

  it.each([['train', 61.25], ['highSpeed', 91.25]] as const)(
    '%s produces the same speed and distance regardless of step subdivision', (rail, duration) => {
      const coarse = new EndlessRailMotion(), fine = new EndlessRailMotion();
      coarse.advance(duration, rail);
      const steps = Math.round(duration * 120);
      for (let i = 0; i < steps; i++) fine.advance(duration / steps, rail);
      expect(fine.speedKmh).toBeCloseTo(coarse.speedKmh, 9);
      expect(fine.travel).toBeCloseTo(coarse.travel, 7);
    },
  );

  it('switches service without jumping, accelerates and decelerates smoothly, and pauses', () => {
    const motion = new EndlessRailMotion();
    motion.advance(30, 'train');
    const z = motion.travel;
    motion.advance(0, 'highSpeed');
    expect(motion.speedKmh).toBe(100);
    expect(motion.travel).toBe(z);
    motion.advance(9, 'highSpeed');
    expect(motion.speedKmh).toBeCloseTo(135, 8);
    expect(motion.travel).toBeCloseTo(z + 117.5 / 3.6 * 9, 8);
    motion.advance(100, 'highSpeed');
    expect(motion.speedKmh).toBe(350);
    const beforeDeceleration = motion.travel;
    motion.advance(0, 'train');
    expect(motion.speedKmh).toBe(350);
    expect(motion.travel).toBe(beforeDeceleration);
    // Decelerating from 350 to 200 at the steam engine's rate takes 45 s.
    motion.advance(15, 'train');
    expect(motion.speedKmh).toBe(300);
    expect(motion.travel).toBeCloseTo(beforeDeceleration + 325 / 3.6 * 15, 8);
    motion.advance(32, 'train');
    expect(motion.speedKmh).toBe(200);
    expect(motion.travel).toBeCloseTo(beforeDeceleration + (325 * 15 + 250 * 30 + 200 * 2) / 3.6, 8);
    motion.reset();
    expect(motion.speedKmh).toBe(0);
    expect(motion.travel).toBe(ENDLESS_RAIL_START_Z);
  });

  it('preserves the visible initial train and repeats only beyond the fog range', () => {
    expect(endlessRailPosition(95, 0)).toBe(95);
    expect(endlessRailPosition(95, 400)).toBe(95);
    expect(endlessRailPosition(95, 2600)).toBe(5095);
    expect(endlessRailPosition(95, -2600)).toBe(-4905);
  });
});
