import { formatLap } from '@/game/formatTime';
import type { RaceController } from '@/game/raceController';
import { button, panel, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { S } from '../strings';
import type { Screen } from './screen';

function lapTable(race: RaceController | undefined) {
  if (race?.track.data.endless) return h('div',{class:'result-times num'},['驾驶距离 '+(race.timer.distanceTravelled/1000).toFixed(2)+' km · 用时 '+formatLap(race.timer.raceTime*1000)]);
  const headings = [S.results.lap, S.results.time, S.hud.sector(1), S.hud.sector(2), S.hud.sector(3), S.results.status];
  const best = race?.timer.fastestValidLap;
  const rows = (race?.timer.laps ?? []).map((lap, index) =>
    h('tr', { class: !lap.valid ? 'invalid-lap' : lap === best ? 'fastest-lap' : '' }, [
      h('th', { scope: 'row' }, [index + 1]),
      h('td', {}, [formatLap(lap.timeMs)]),
      ...lap.sectorsMs.map(time => h('td', {}, [formatLap(time)])),
      h('td', {}, [lap.valid ? S.results.valid : S.results.invalid]),
    ]));
  if (!rows.length) rows.push(h('tr', {}, [h('td', { colspan: headings.length, class: 'no-laps' }, [S.results.noLaps])]));
  return h('div', { class: 'result-times' }, [
    h('table', { class: 'num', 'aria-labelledby': 'results-title' }, [
      h('thead', {}, [h('tr', {}, headings.map(label => h('th', { scope: 'col' }, [label])))]),
      h('tbody', {}, rows),
    ]),
  ]);
}

export class ResultsScreen implements Screen {
  readonly id = 'results';
  private root?: HTMLElement;
  private focus?: FocusList;

  constructor(private readonly race: () => RaceController | undefined,
    private readonly choose: (screen: 'countdown' | 'mainMenu') => void) {}

  mount(parent: HTMLElement) {
    const race = this.race();
    const choices = [
      button(S.results.again, () => this.choose('countdown'), 'main-menu-button result-choice'),
      button(S.results.menu, () => this.choose('mainMenu'), 'main-menu-button result-choice'),
    ];
    const badge = h('span', { class: 'tag record-badge' }, [h('span', { class: 'unskew' }, [S.results.newRecord])]);
    this.root = h('main', { class: 'menu-stage menu-dialog results-screen', 'aria-labelledby': 'results-title' }, [
      panel('result-panel', [
        h('header', { class: 'race-menu-header' }, [
          h('div', {}, [race?.newRecord ? badge : null, h('h1', { id: 'results-title' }, [S.results.title])]), stripes(),
        ]),
        lapTable(race),
        h('footer', { class: 'result-actions' }, choices),
      ]),
    ]);
    parent.append(this.root);
    this.focus = new FocusList(choices);
    this.focus.focus(0);
  }

  onAction(action: MenuAction) {
    if (action === 'up' || action === 'left') this.focus?.move(-1);
    if (action === 'down' || action === 'right') this.focus?.move(1);
    if (action === 'confirm') this.focus?.confirm();
    if (action === 'back') this.choose('mainMenu');
  }

  unmount() {
    this.focus?.dispose();
    this.focus = undefined;
    this.root?.remove();
    this.root = undefined;
  }
}
