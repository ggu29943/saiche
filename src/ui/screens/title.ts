import { version } from '../../../package.json';
import { stripes } from '../components';
import { h, type MenuAction } from '../dom';
import { menuStrings, S } from '../strings';
import type { Screen } from './screen';

export class Title implements Screen {
  readonly id = 'title';
  private element?: HTMLElement;
  private leaving = false;

  constructor(private readonly start: () => void) {}

  mount(root: HTMLElement) {
    this.leaving = false;
    this.element = h('main', { class: 'menu-stage title-screen', 'aria-labelledby': 'hero-title' }, [
      h('header', { class: 'hero-lockup' }, [
        stripes(),
        h('h1', { class: 'hero-title', id: 'hero-title', 'data-title': S.title }, [S.title]),
        h('p', { class: 'hero-name-en', lang: 'en' }, [S.titleEn]),
      ]),
      h('div', { class: 'hero-prompt' }, [
        h('button', { class: 'tag title-start', type: 'button' }, [
          h('span', { class: 'unskew title-key-label' }, [S.pressAnyKey]),
          h('span', { class: 'unskew title-touch-label' }, [S.touch.start]),
        ]),
        h('span', { class: 'prompt-en', lang: 'en' }, [menuStrings.pressAnyKeyEn]),
      ]),
      h('span', { class: 'title-version num' }, ['v' + version]),
      h('footer', { class: 'title-details num', lang: 'en' }, [
        h('span', {}, [menuStrings.tracksAndCars]), h('span', {}, [menuStrings.timeAttack]),
      ]),
    ]);
    root.append(this.element);
    this.element.addEventListener('click', this.begin);
    window.addEventListener('keydown', this.onKey, true);
  }

  private begin = () => {
    if (this.leaving || this.element?.closest('[inert]')) return;
    this.leaving = true;
    this.start();
  };

  onAction(action: MenuAction) {
    if (action === 'confirm') this.begin();
  }

  private onKey = (event: KeyboardEvent) => {
    if (this.element?.closest('[inert]') || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
        ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(event.key)) return;
    event.preventDefault();
    this.begin();
  };

  unmount() {
    window.removeEventListener('keydown', this.onKey, true);
    this.element?.removeEventListener('click', this.begin);
    this.element?.remove();
    this.element = undefined;
  }
}
