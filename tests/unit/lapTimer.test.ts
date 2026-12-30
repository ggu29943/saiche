import { expect, test } from 'vitest';
import { ENDLESS_TRACK, TRACKS } from '@/data';
import { LapTimer, type LapEvent } from '@/game/lapTimer';
import { pmod } from '@/math/scalar';
import { Track } from '@/track/track';

const track = new Track(TRACKS.valley);
const spawn = track.data.startS - 6;

test('counts one lap and both sectors from six metres behind the line', () => {
  const timer = new LapTimer(track);
  expect(timer.lapDist).toBe(-6);
  expect(timer.step(3, spawn)).toEqual([]);
  expect(timer.lap).toBe(1);
  timer.start();
  const crossings: { event: LapEvent; distance: number }[] = [];
  for (let i = 1; i <= Math.ceil((track.length + 6) / .2); i++) {
    const distance = i * .2;
    const s = pmod(spawn + distance, track.length);
    for (const event of timer.step(.01, s)) crossings.push({ event, distance });
  }
  expect(crossings.map(row => row.event.type)).toEqual(['sector', 'sector', 'lap']);
  const expected = [track.length * .3333 + 6, track.length * .6667 + 6, track.length + 6];
  crossings.forEach((row, i) => expect(Math.abs(row.distance - expected[i])).toBeLessThanOrEqual(.2));
  expect(timer.lap).toBe(2);
  const [record] = timer.laps;
  expect(record.valid).toBe(true);
  expect(record.sectorsMs.reduce((sum, ms) => sum + ms, 0)).toBe(record.timeMs);
});

test('backing over the track seam reduces lap distance and a missing projection only advances time', () => {
  const timer = new LapTimer(track);
  timer.reset(.1);
  timer.start();
  const distance = timer.lapDist;
  expect(timer.step(.1, track.length - .1)).toEqual([]);
  expect(timer.lapDist).toBeCloseTo(distance - .2);
  const afterReverse = timer.lapDist;
  expect(timer.step(.2, null)).toEqual([]);
  expect(timer.lapDist).toBe(afterReverse);
  expect(timer.raceTime).toBeCloseTo(.3);
  expect(timer.laps).toHaveLength(0);
});

test('a reset invalidates one lap and leaving the track does not', () => {
  const timer = new LapTimer(track);
  timer.start();
  timer.invalidate('reset');
  expect(timer.step(.1, spawn)).toEqual([{ type: 'invalid', reason: 'reset' }]);
  expect(timer.step(.1, spawn + 1)).toEqual([]);
  let distance = 1;
  while (timer.lap < 3) {
    distance += 2;
    timer.step(.1, pmod(spawn + distance, track.length));
  }
  expect(timer.laps.map(lap => lap.valid)).toEqual([false, true]);
  expect(timer.fastestValidLap).toBe(timer.laps[1]);
  expect(timer.step(.1, pmod(spawn + distance, track.length))).toEqual([]);
  expect(timer.invalid).toBe(false);
  timer.reset(spawn);
  expect(timer.lap).toBe(1);
  expect(timer.lapDist).toBe(-6);
  expect(timer.laps).toHaveLength(0);
  expect(timer.fastestValidLap).toBeUndefined();
  expect(timer.invalid).toBe(false);
});

test('endless distance counts actual horizontal travel, not displacement or teleports', () => {
  const timer = new LapTimer(new Track(ENDLESS_TRACK));
  timer.step(1, 12, [10, 0, 12]); // countdown is not driving
  expect(timer.distanceTravelled).toBe(0);
  timer.start([0, 0, 0]);
  timer.step(.01, 4, [3, 10, 4]); // 3-4-5 across the road; ignore height
  timer.step(.01, 0, [0, 0, 0]); // return to start
  expect(timer.lapDist).toBe(0);
  expect(timer.distanceTravelled).toBe(10);
  timer.invalidate('reset', [0, 0, 100]); // skip reset displacement
  timer.step(.01, 103, [0, 0, 103]);
  timer.invalidate('reset', [0, 0, 200]); // repeated reset already invalid
  timer.step(.01, 202, [0, 0, 202]);
  expect(timer.distanceTravelled).toBe(15);
  timer.reset(0);
  expect(timer.distanceTravelled).toBe(0);
});
