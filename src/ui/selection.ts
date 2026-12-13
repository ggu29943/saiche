import { TRACKS } from '@/data';
import { Track } from '@/track/track';
import type { CarConfig } from '@/physics/types';
import type { TrackData } from '@/track/types';
import { button } from './components';
import { h } from './dom';
import { selectionStrings as text } from './strings';

// opponent：要比的好友幽灵车分享码；不填就和自己的最佳圈比。
export interface Selection { carId: CarConfig['id']; trackId: TrackData['id']; opponent?: string }
export function stepBar(active: 1 | 2) {
  const step = (i: 1 | 2, label: string) => h('span', { class: 'select-step', 'aria-current': active === i ? 'step' : undefined },
    [h('b', {class:'num'}, ['0' + i]), label]);
  return h('header', {class:'select-steps'}, [step(1,text.car),h('i',{'aria-hidden':'true'}),step(2,text.track)]);
}
export function arrows(switchBy: (direction: -1 | 1) => void) {
  return ([-1,1] as const).map(dir => {
    const el = button(dir < 0 ? '‹' : '›', () => switchBy(dir), 'select-arrow ' + (dir < 0 ? 'previous' : 'next'));
    el.setAttribute('aria-label',dir < 0 ? text.previous : text.next);
    return el;
  });
}
export function tachSegments() {
  return h('div', { class:'tach-segments', 'aria-hidden':'true' }, Array.from({length:24}, () => h('i')));
}

const menuTracks = new Map<Track['data']['id'], Track>();
export function menuTrack(id: Track['data']['id']) {
  let track = menuTracks.get(id);
  if (!track) {
    track = new Track(TRACKS[id]);
    menuTracks.set(id, track);
  }
  return track;
}
