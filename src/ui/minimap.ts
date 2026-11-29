import type { Track } from '@/track/track';

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

export function circuitMap(track: Track, size: number, padding: number) {
  const map = svg('svg',{viewBox:'0 0 '+size+' '+size, role:'img', 'aria-label':track.data.name});
  const path = svg('path',{d:track.minimapPath(size,padding),fill:'none',stroke:'currentColor','stroke-width':3,'stroke-linejoin':'round'});
  const i = Math.round(track.data.startS/track.step)%track.count;
  const [x,,z] = track.pos[i], [px,py] = track.minimapPoint(x,z);
  const [lx,,lz] = track.left[i];
  const start = svg('line',{x1:px-7*lx,y1:py+7*lz,x2:px+7*lx,y2:py-7*lz,stroke:'var(--accent)','stroke-width':4});
  map.append(path,start);
  return map;
}
