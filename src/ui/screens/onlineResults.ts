import { CARS, TRACKS } from '@/data';
import { formatLap } from '@/game/formatTime';
import type { OnlineSession } from '@/game/onlineSession';
import { playerColor } from '@/game/playerColors';
import { button, panel, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { S } from '../strings';
import type { Screen } from './screen';

const copy = S.online;

// 联机结算：名次、车手、赛车、用时（服务器从绿灯到冲线的时间），未完成的排在最后。
export class OnlineResultsScreen implements Screen {
  readonly id = 'onlineResults';
  private root?: HTMLElement;
  private focus?: FocusList;

  constructor(private readonly session: () => OnlineSession | undefined, private readonly back: () => void) {}

  mount(parent: HTMLElement) {
    const session = this.session();
    const results = session?.room.results;
    const rows = (results?.rows ?? []).map(row => h('tr', { class: row.id === session?.you ? 'is-you' : '' }, [
      h('th', { scope: 'row', class: 'num' }, [row.place === null ? '—' : String(row.place)]),
      h('td', {}, [h('i', { class: 'room-dot', style: `background:${playerColor(row.slot)}` }), ' ', row.name]),
      h('td', {}, [CARS[row.car].name]),
      h('td', { class: 'num' }, [row.raceMs === null ? copy.dnf : formatLap(row.raceMs)]),
    ]));
    const back = button(copy.backToRoom, this.back, 'main-menu-button result-choice');
    this.root = h('main', { class: 'menu-stage menu-dialog results-screen online-results', 'aria-labelledby': 'online-results-title' }, [
      panel('dialog-panel online-results-panel', [
        h('header', { class: 'race-menu-header' }, [h('h1', { id: 'online-results-title' }, [copy.results]), stripes()]),
        ...(results ? [h('p', { class: 'online-results-track' }, [`${TRACKS[results.track].name} · ${copy.lapsValue(results.laps)}`])] : []),
        h('table', { class: 'online-results-table' }, [
          h('thead', {}, [h('tr', {}, [copy.place, copy.player, copy.car, copy.time].map(label => h('th', { scope: 'col' }, [label])))]),
          h('tbody', {}, rows),
        ]),
        h('nav', { class: 'online-results-actions' }, [back]),
      ]),
    ]);
    parent.append(this.root);
    this.focus = new FocusList([back]);
    this.focus.focus(0);
  }

  onAction(action: MenuAction) {
    if (action === 'confirm' || action === 'back') this.back();
  }

  unmount() { this.focus?.dispose(); this.focus = undefined; this.root?.remove(); this.root = undefined; }
}
