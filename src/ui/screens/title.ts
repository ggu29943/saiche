import { version } from '../../../package.json';
import { stripes } from '../components';
import { h, type MenuAction } from '../dom';
import { menuStrings, S } from '../strings';
import type { StartupProgress } from '@/game/startupProgress';
import type { Screen } from './screen';

// 启动开场：黑底正中显示游戏名和加载进度，加载完进度条收拢成「轻触屏幕开始」；
// 点按后游戏名归位到标题页左上，同时黑底从中心圆形扩开露出标题页。只在启动时演一次。
type IntroState = 'loading' | 'ready' | 'reveal';

// 游戏名至少浮现这么久才变成提示，防止缓存命中时一闪而过。
const MIN_INTRO_MS = 1400;
const INTRO_SCALE = 1.12;
// 居中时游戏名中心落在舞台高度的这个比例处，下方留给进度条和提示。
const INTRO_CENTER_Y = .44;
const PROMPT_GAP = .14;
// 提示文字展开到可读后才接受点按（条收拢 500 ms 延迟 + 250 ms 错开）。
const ARM_DELAY_MS = 1000;
// 游戏名归位 1800 ms，圆洞和对焦 1500 ms，同时起步。
const REVEAL_MS = 1800;
const REDUCED_REVEAL_MS = 220;

export class Title implements Screen {
  readonly id = 'title';
  private element?: HTMLElement;
  private overlay?: HTMLElement;
  private focus?: HTMLElement;
  private leaving = false;
  private introPending = true;
  private intro?: IntroState;
  private armed = false;
  private mountedAt = 0;
  private readonly timers = new Set<number>();
  private unsubscribe?: () => void;
  private placeFrame = 0;
  private readonly progress = h('span', {
    class: 'intro-bar', role: 'progressbar', 'aria-label': S.title, 'aria-valuemin': '0', 'aria-valuemax': '100',
  });
  private readonly progressFill = h('i');

  constructor(private readonly start: () => void, private readonly startup: StartupProgress) {
    this.progress.append(this.progressFill);
  }

  mount(root: HTMLElement) {
    this.leaving = false;
    const lockup = h('header', { class: 'hero-lockup' }, [
      stripes(),
      h('h1', { class: 'hero-title', id: 'hero-title', 'data-title': S.title }, [S.title]),
      h('p', { class: 'hero-name-en', lang: 'en' }, [S.titleEn]),
    ]);
    this.element = h('main', { class: 'menu-stage title-screen', 'aria-labelledby': 'hero-title' }, [
      lockup,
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
    if (this.introPending) this.mountIntro(root, lockup);
    root.append(this.element);
    if (this.intro) {
      // 网页字体加载前后游戏名宽度不同，等字体就绪再量，否则居中位置会偏。
      void document.fonts.ready.then(() => {
        if (this.intro) this.placeFrame = requestAnimationFrame(this.placeIntro);
      });
      window.addEventListener('resize', this.placeIntro);
    }
    this.element.addEventListener('click', this.begin);
    window.addEventListener('keydown', this.onKey, true);
  }

  private mountIntro(root: HTMLElement, lockup: HTMLElement) {
    this.introPending = false;
    this.intro = 'loading';
    this.armed = false;
    this.mountedAt = performance.now();
    // 开场自己负责入场，黑底不跟着菜单层的横向滑入。
    root.classList.add('intro-layer');
    this.overlay = h('div', { class: 'boot-intro', 'aria-hidden': 'true' });
    // 宽屏时舞台两侧露出的黑底也要能点。
    this.overlay.addEventListener('click', this.begin);
    this.focus = h('div', { class: 'intro-focus', 'aria-hidden': 'true' });
    root.append(this.focus, this.overlay);
    this.element!.append(h('div', { class: 'intro-prompt' }, [
      this.progress,
      h('span', { class: 'intro-text' }, [
        h('span', { class: 'intro-key-label' }, [S.pressAnyKey]),
        h('span', { class: 'intro-touch-label' }, [menuStrings.introTouchStart]),
      ]),
    ]));
    this.setIntro('loading');
    lockup.classList.add('intro-lockup');
    this.unsubscribe = this.startup.subscribe(this.refresh);
    this.refresh();
  }

  // 舞台排好版后再量：把游戏名中心移到舞台水平中央，进度条和提示放在它下方。
  // 电脑上舞台是 1440×810 整体缩放，手机横屏铺满屏幕，所以只能量，不能写死。
  private placeIntro = () => {
    this.placeFrame = 0;
    const stage = this.element;
    const lockup = stage?.querySelector<HTMLElement>('.hero-lockup');
    const title = lockup?.querySelector<HTMLElement>('.hero-title');
    if (!stage || !lockup || !title || !this.intro) return;
    if (!stage.offsetWidth || !title.offsetWidth) {
      this.placeFrame = requestAnimationFrame(this.placeIntro);
      return;
    }
    const originX = title.offsetLeft + title.offsetWidth / 2;
    const originY = title.offsetTop + title.offsetHeight / 2;
    const centerY = stage.offsetHeight * INTRO_CENTER_Y;
    lockup.style.transformOrigin = `${originX}px ${originY}px`;
    lockup.style.setProperty('--intro-x', `${stage.offsetWidth / 2 - lockup.offsetLeft - originX}px`);
    lockup.style.setProperty('--intro-y', `${centerY - lockup.offsetTop - originY}px`);
    stage.style.setProperty('--intro-prompt-top',
      `${centerY + title.offsetHeight * INTRO_SCALE / 2 + stage.offsetHeight * PROMPT_GAP}px`);
    stage.dataset.placed = '';
  };

  private setIntro(state: IntroState) {
    this.intro = state;
    this.element!.dataset.intro = state;
    this.overlay!.dataset.state = state;
    this.focus!.dataset.state = state;
  }

  private later(callback: () => void, ms: number) {
    const id = window.setTimeout(() => { this.timers.delete(id); callback(); }, ms);
    this.timers.add(id);
  }

  private refresh = () => {
    if (this.intro !== 'loading') return;
    const percent = Math.round(this.startup.value * 100);
    this.progressFill.style.transform = `scaleX(${percent / 100})`;
    this.progress.setAttribute('aria-valuenow', String(percent));
    if (!this.startup.ready) return;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.later(() => {
      this.setIntro('ready');
      this.later(() => { this.armed = true; }, ARM_DELAY_MS);
    }, Math.max(0, MIN_INTRO_MS - (performance.now() - this.mountedAt)));
  };

  private reveal() {
    // 软边从 60% 半径开始变黑，所以终点半径 = 对角线一半 ÷ 0.6，圆洞结束时四角刚好全透。
    this.overlay!.style.setProperty('--intro-end', `${Math.ceil(Math.hypot(innerWidth, innerHeight) / 2 / .6) + 2}px`);
    this.setIntro('reveal');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced && typeof CSS.registerProperty !== 'function') this.overlay!.classList.add('fade-only');
    this.later(() => {
      window.removeEventListener('resize', this.placeIntro);
      this.element?.parentElement?.classList.remove('intro-layer');
      this.overlay?.remove();
      this.overlay = undefined;
      this.focus?.remove();
      this.focus = undefined;
      this.intro = undefined;
      if (this.element) delete this.element.dataset.intro;
      this.element?.querySelector('.intro-prompt')?.remove();
      this.element?.querySelector('.intro-lockup')?.classList.remove('intro-lockup');
    }, reduced ? REDUCED_REVEAL_MS : REVEAL_MS + 80);
  }

  private begin = () => {
    if (this.leaving || this.element?.closest('[inert]')) return;
    if (this.intro) {
      if (this.intro === 'ready' && this.armed) this.reveal();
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
    for (const id of this.timers) window.clearTimeout(id);
    this.timers.clear();
    cancelAnimationFrame(this.placeFrame);
    window.removeEventListener('resize', this.placeIntro);
    this.intro = undefined;
    window.removeEventListener('keydown', this.onKey, true);
    this.element?.removeEventListener('click', this.begin);
    this.element?.remove();
    this.element = undefined;
    this.overlay?.remove();
    this.overlay = undefined;
    this.focus?.remove();
    this.focus = undefined;
  }
}
