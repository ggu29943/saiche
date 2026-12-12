import { version } from '../../../package.json';
import { stripes } from '../components';
import { h, type MenuAction } from '../dom';
import { menuStrings, S } from '../strings';
import type { StartupProgress } from '@/game/startupProgress';
import type { Screen } from './screen';

export class Title implements Screen {
  readonly id = 'title';
  private element?: HTMLElement;
  private leaving = false;
  // 加载期间的点按或按键先记下，准备完成后再进入主菜单。
  private pending = false;
  private unsubscribe?: () => void;
  private readonly startButton = h('button', { class: 'tag title-start', type: 'button' });
  private readonly loadingLabel = h('span', { class: 'unskew title-loading-label' });
  private readonly progressFill = h('i');
  private readonly promptEn = h('span', { class: 'prompt-en', lang: 'en' });

  constructor(private readonly start: () => void, private readonly startup: StartupProgress) {
    this.startButton.append(
      h('span', { class: 'unskew title-key-label' }, [S.pressAnyKey]),
      h('span', { class: 'unskew title-touch-label' }, [S.touch.start]),
      this.loadingLabel,
      h('span', { class: 'title-progress', 'aria-hidden': 'true' }, [this.progressFill]),
    );
  }

  mount(root: HTMLElement) {
    this.leaving = false;
    this.element = h('main', { class: 'menu-stage title-screen', 'aria-labelledby': 'hero-title' }, [
      h('header', { class: 'hero-lockup' }, [
        stripes(),
        h('h1', { class: 'hero-title', id: 'hero-title', 'data-title': S.title }, [S.title]),
        h('p', { class: 'hero-name-en', lang: 'en' }, [S.titleEn]),
      ]),
      h('div', { class: 'hero-prompt' }, [this.startButton, this.promptEn]),
      h('span', { class: 'title-version num' }, ['v' + version]),
      h('footer', { class: 'title-details num', lang: 'en' }, [
        h('span', {}, [menuStrings.tracksAndCars]), h('span', {}, [menuStrings.timeAttack]),
      ]),
    ]);
    root.append(this.element);
    this.element.addEventListener('click', this.begin);
    window.addEventListener('keydown', this.onKey, true);
    this.pending = false;
    this.unsubscribe = this.startup.subscribe(this.refresh);
    this.refresh();
  }

  private refresh = () => {
    const ready = this.startup.ready;
    this.startButton.classList.toggle('is-loading', !ready);
    this.startButton.setAttribute('aria-busy', String(!ready));
    this.loadingLabel.textContent = ready ? '' : menuStrings.startupLoading(Math.round(this.startup.value * 100));
    this.progressFill.style.width = Math.round(this.startup.value * 100) + '%';
    this.promptEn.textContent = ready ? menuStrings.pressAnyKeyEn : menuStrings.startupLoadingEn;
    if (ready && this.pending) {
      this.pending = false;
      this.begin();
    }
  };

  private begin = () => {
    if (this.leaving || this.element?.closest('[inert]')) return;
    if (!this.startup.ready) {
      this.pending = true;
      return;
    }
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
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.pending = false;
    window.removeEventListener('keydown', this.onKey, true);
    this.element?.removeEventListener('click', this.begin);
    this.element?.remove();
    this.element = undefined;
  }
}
