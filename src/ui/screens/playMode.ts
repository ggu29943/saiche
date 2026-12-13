import { button, keyHint, panel, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { menuStrings, S } from '../strings';
import type { Screen } from './screen';

const copy = S.online;

// 点「开始驾驶」后弹出：单人（原来的选车流程）或多人（联机大厅）。
export class PlayModeScreen implements Screen {
  readonly id = 'playMode';
  private root?: HTMLElement;
  private focus?: FocusList;
  private selected = 0;

  constructor(private readonly choose: (mode: 'single' | 'multi' | 'back') => void) {}

  mount(parent: HTMLElement) {
    const choices = (['single', 'multi'] as const).map((mode, i) => {
      const item = button(copy[mode], () => { this.selected = i; this.choose(mode); }, 'main-menu-button play-mode-choice');
      item.firstElementChild!.replaceChildren(
        h('span', { class: 'menu-number num', 'aria-hidden': 'true' }, [String(i + 1).padStart(2, '0')]),
        h('span', { class: 'play-mode-text' }, [h('b', {}, [copy[mode]]), h('small', {}, [copy[mode === 'single' ? 'singleHint' : 'multiHint']])]),
        h('span', { class: 'menu-chevron', 'aria-hidden': 'true' }, ['›']),
      );
      return item;
    });
    const back = button(S.settings.back, () => this.choose('back'), 'dialog-back');
    this.root = h('main', { class: 'menu-stage menu-dialog settings-screen play-mode-screen', 'aria-labelledby': 'play-mode-title' }, [
      panel('dialog-panel settings-panel play-mode-panel', [
        h('header', { class: 'dialog-header' }, [h('h1', { id: 'play-mode-title' }, [copy.mode]), stripes()]),
        h('div', { class: 'play-mode-choices' }, choices),
        h('footer', { class: 'dialog-footer' }, [back, h('div', { class: 'dialog-hints' }, [
          keyHint(menuStrings.selectKeys, menuStrings.move), keyHint(menuStrings.backKey, menuStrings.back),
        ])]),
      ]),
    ]);
    parent.append(this.root);
    this.focus = new FocusList([...choices, back]);
    this.focus.focus(this.selected);
  }

  onAction(action: MenuAction) {
    if (action === 'back') this.choose('back');
    if (action === 'up' || action === 'down') this.focus?.move(action === 'up' ? -1 : 1);
    if (action === 'confirm') this.focus?.confirm();
  }

  unmount() { this.focus?.dispose(); this.focus = undefined; this.root?.remove(); this.root = undefined; }
}
