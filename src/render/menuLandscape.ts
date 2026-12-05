import type { TrackData } from '@/track/types';
import type { planScenery } from '@/track/sceneryPlan';
import type { Quality } from './quality';

export interface MenuLandscape { heights: Float32Array; scenery: ReturnType<typeof planScenery> }

export function menuLandscape(data: TrackData, quality: Quality, signal: AbortSignal) {
  return new Promise<MenuLandscape | undefined>(resolve => {
    if (signal.aborted || typeof Worker === 'undefined') { resolve(undefined); return; }
    let worker: Worker;
    try { worker = new Worker(new URL('./menuLandscape.worker.ts', import.meta.url), { type: 'module' }); }
    catch { resolve(undefined); return; }
    function finish(result?: MenuLandscape) {
      signal.removeEventListener('abort', cancel);
      worker.terminate();
      resolve(result);
    }
    function cancel() { finish(); }
    signal.addEventListener('abort', cancel, { once: true });
    worker.onmessage = (event: MessageEvent<MenuLandscape>) => finish(event.data);
    worker.onerror = cancel;
    worker.postMessage({ data, quality });
  });
}
