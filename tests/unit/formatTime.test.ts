import { expect, test } from 'vitest';
import { formatDelta, formatLap } from '@/game/formatTime';

test.each([[83456, '1:23.456'], [5123, '0:05.123'], [600000, '10:00.000']])('formats lap time %s ms', (ms, formatted) => {
  expect(formatLap(ms)).toBe(formatted);
});

test.each([[234, '+0.234'], [-512, '−0.512'], [0, '±0.000']])('formats signed delta %s ms', (ms, formatted) => {
  expect(formatDelta(ms)).toBe(formatted);
});
