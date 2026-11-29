import { expect, test } from 'vitest';
import { TRACKS } from '@/data';
import { LapTimer, type LapEvent } from '@/game/lapTimer';
import { pmod } from '@/math/scalar';
import { Track } from '@/track/track';

const track = new Track(TRACKS.valley);
const spawn = track.data.startS - 6;

test('counts one lap and both sectors from six metres behind the line', () => {
  const timer = new LapTimer(track);
  expect(timer.lapDist).toBe(-6);
  expect(timer.step(3, spawn, false)).toEqual([]);
  expect(timer.lap).toBe(1);
  timer.start();
  const crossings: { event: LapEvent; distance: number }[] = [];
  for (let i = 1; i <= Math.ceil((track.length + 6) / .2); i++) {
    const distance = i * .2;
    const s = pmod(spawn + distance, track.length);
    for (const event of timer.step(.01, s, false)) crossings.push({ event, distance });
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
  expect(timer.step(.1, track.length - .1, false)).toEqual([]);
  expect(timer.lapDist).toBeCloseTo(distance - .2);
  const afterReverse = timer.lapDist;
  expect(timer.step(.2, null, false)).toEqual([]);
  expect(timer.lapDist).toBe(afterReverse);
  expect(timer.raceTime).toBeCloseTo(.3);
  expect(timer.laps).toHaveLength(0);
});

test('reset and off-track events invalidate one lap each', () => {
  const timer = new LapTimer(track);
  timer.start();
  timer.invalidate('reset');
  expect(timer.step(.1, spawn, false)).toEqual([{ type: 'invalid', reason: 'reset' }]);
  expect(timer.step(.1, spawn + 1, true)).toEqual([]);
  let distance = 1;
  while (timer.lap < 3) {
    distance += 2;
    timer.step(.1, pmod(spawn + distance, track.length), false);
  }
  expect(timer.laps.map(lap => lap.valid)).toEqual([false, true]);
  expect(timer.fastestValidLap).toBe(timer.laps[1]);
  expect(timer.step(.1, pmod(spawn + distance, track.length), true)).toEqual([{ type: 'invalid', reason: 'offtrack' }]);
  expect(timer.step(.1, pmod(spawn + distance, track.length), true)).toEqual([]);
  timer.reset(spawn);
  expect(timer.lap).toBe(1);
  expect(timer.lapDist).toBe(-6);
  expect(timer.laps).toHaveLength(0);
  expect(timer.fastestValidLap).toBeUndefined();
  expect(timer.invalid).toBe(false);
});
