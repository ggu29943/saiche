import { formatLap } from '@/game/formatTime';
import type { RaceController } from '@/game/raceController';
import { button, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { S } from '../strings';
import type { Screen } from './screen';

export class PauseScreen implements Screen {
  readonly id = 'paused';
  private root?: HTMLElement;
  private focus?: FocusList;

  constructor(private readonly race: () => RaceController | undefined,
    private readonly choose: (screen: 'racing' | 'countdown' | 'settings' | 'results' | 'quit') => void,
    private readonly online: () => boolean = () => false) {}

  mount(parent: HTMLElement) {
    const timer = this.race()?.timer;
    const best = timer?.fastestValidLap;
    // 联机比赛不能重来、不冻结时间：只能继续或退出（判 DNF）。
    const actions = this.online() ? [[S.online.resume, 'racing'], [S.online.quit, 'quit']] as const : [
      [S.pause.resume, 'racing'], [S.pause.restart, 'countdown'],
      [S.pause.settings, 'settings'], [S.pause.end, 'results'],
    ] as const;
    const choices = actions.map(([label, screen]) => button(label, () => this.choose(screen), 'main-menu-button pause-choice'));
    this.root = h('main', { class: 'menu-stage menu-dialog pause-screen', 'aria-labelledby': 'pause-title' }, [
      h('section', { class: 'pause-menu' }, [
        h('header', { class: 'race-menu-header' }, [h('h1', { id: 'pause-title' }, [S.pause.title]), stripes()]),
        h('nav', { class: 'pause-actions', 'aria-labelledby': 'pause-title' }, choices),
        ...(this.online() ? [] : [h('p', { class: 'pause-summary num' }, [S.pause.summary(timer?.laps.length ?? 0, best ? formatLap(best.timeMs) : S.empty)])]),
      ]),
    ]);
    parent.append(this.root);
    this.focus = new FocusList(choices);
    this.focus.focus(0);
    window.addEventListener('keydown', this.resumeKey);
  }

  private resumeKey = (event: KeyboardEvent) => {
    if (event.code === 'KeyP' && !this.root?.closest('[inert]') && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      this.choose('racing');
    }
  };

  onAction(action: MenuAction) {
    if (action === 'up' || action === 'down') this.focus?.move(action === 'up' ? -1 : 1);
    if (action === 'confirm') this.focus?.confirm();
    if (action === 'back') this.choose('racing');
  }

  unmount() {
    window.removeEventListener('keydown', this.resumeKey);
    this.focus?.dispose();
    this.focus = undefined;
    this.root?.remove();
    this.root = undefined;
  }
}
