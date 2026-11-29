export function formatLap(ms: number): string {
  const time = Math.round(ms);
  const minutes = Math.floor(time / 60000);
  const seconds = String(Math.floor(time / 1000) % 60).padStart(2, '0');
  return minutes + ':' + seconds + '.' + String(time % 1000).padStart(3, '0');
}

export function formatDelta(ms: number): string {
  const time = Math.round(Math.abs(ms));
  return (time === 0 ? '±' : ms < 0 ? '−' : '+') + (time / 1000).toFixed(3);
}
