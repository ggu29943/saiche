import { describe, expect, test } from 'vitest';
import { DynamicResolution } from '@/render/dynamicResolution';

function simulation() {
  const resolution = new DynamicResolution();
  let now = 0;
  resolution.sample(now);
  function frames(count: number, ms: number) {
    const changes = [];
    for (let i = 0; i < count; i++) if (resolution.sample(now += ms)) changes.push(resolution.scale);
    return changes;
  }
  return { resolution, frames };
}

describe('dynamic 3D resolution', () => {
  test('holds native resolution at 30 FPS and ignores isolated stalls', () => {
    const { resolution, frames } = simulation();
    expect(frames(120, 1000/30)).toEqual([]);
    frames(1, 225);
    expect(frames(120, 1000/30)).toEqual([]);
    expect(resolution.scale).toBe(1);
  });

  test('responds to slow submitted frames and stops at the floor', () => {
    const { frames } = simulation();
    expect(frames(9, 100)).toEqual([]);
    expect(frames(1, 100)).toEqual([.85]);
    expect(frames(70, 100)).toEqual([.72, .60]);
    expect(frames(180, 1000/30)).toEqual([]);
  });

  test('only increases with sustained headroom and never exceeds the configured ratio', () => {
    const { frames } = simulation();
    frames(20, 50);
    expect(frames(151, 20)).toEqual([]);
    expect(frames(40, 25)).toEqual([]);
    expect(frames(150, 20)).toEqual([]);
    expect(frames(200, 20)).toEqual([1]);
  });

  test('resuming or switching scenes discards stale timings', () => {
    const { resolution, frames } = simulation();
    frames(19, 50);
    frames(1, 1200);
    expect(frames(1, 50)).toEqual([]);
    frames(19, 50);
    expect(resolution.scale).toBe(.85);
    frames(19, 50);
    resolution.suspend();
    expect(frames(2, 50)).toEqual([]);
    expect(resolution.scale).toBe(.85);
    resolution.reset();
    expect(resolution.scale).toBe(1);
  });
});
