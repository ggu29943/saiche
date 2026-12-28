import { Hud } from './hud';
import type { DriveScene } from '@/game/driveScene';
import type { AudioEngine } from '@/audio/audioEngine';
import type { InputManager } from '@/input/inputManager';
import { h, MenuNav } from './dom';
import { GhostsScreen } from './screens/ghosts';
import { LobbyScreen } from './screens/lobby';
import { AccountScreen } from './screens/account';
import { nickname } from '@/game/ghostLibrary';
import { PlayModeScreen } from './screens/playMode';
import { RoomScreen } from './screens/room';
import { OnlineResultsScreen } from './screens/onlineResults';
import type { OnlineSession } from '@/game/onlineSession';
import { get as settingsGet } from '@/game/settings';
import { takeLinkedGhost } from '@/game/ghostLibrary';
import { HelpScreen } from './screens/help';
import { MainMenu } from './screens/mainMenu';
import { PauseScreen } from './screens/pause';
import { ResultsScreen } from './screens/results';
import type { Screen } from './screens/screen';
import { SettingsScreen } from './screens/settings';
import { TrackSelect } from './screens/trackSelect';
import { Countdown } from './screens/countdown';
import { LoadingScreen } from './screens/loading';
import { CarSelect } from './screens/carSelect';
import type { Selection } from './selection';
import type { Showroom } from '@/render/showroom';
import type { StartupProgress } from '@/game/startupProgress';
import { Title } from './screens/title';
import { MENU_HEIGHT, MENU_WIDTH, SpeedLines } from './speedLines';
import { TouchEditor } from './touchEditor';
import { readTouchLayout, type TouchLayout } from './touchLayout';
import type { TouchOverlay } from './touchOverlay';
import { UpdateNotice } from './updateNotice';
import { checkForUpdate, isDismissed, updatesEnabled } from '@/platform/update';

export type MenuId = 'title' | 'mainMenu' | 'settings' | 'account' | 'help' | 'ghosts' | 'playMode' | 'lobby' | 'room' | 'onlineResults' | 'carSelect' | 'trackSelect' | 'loading' |
  'countdown' | 'racing' | 'paused' | 'results';

// 对话框和成绩板的排版顺着斜边走（1.3.2，行错开 9°，见 styles.css）：面板内容不再整体摆正，而是跟着面板一起斜；
// 再把每一「行」（不超过 ROW_MAX 高的最外层元素）单独反向斜回来，字和控件是正的，
// 每行的起点则沿着斜边一级级错开，像楼梯一样贴着斜边。按钮本来自带 -10° 斜切，在斜的空间里就不用再斜。
const ROW_MAX = 72;
const SLANTED = '.dialog-panel, .best-board';
const FLAT = '.btn, .tag, .swatch';
function markRows(content: HTMLElement) {
  content.querySelectorAll('.slant-row, .slant-flat').forEach(element => element.classList.remove('slant-row', 'slant-flat'));
  const visit = (parent: Element) => {
    for (const child of parent.children) {
      if (!(child instanceof HTMLElement) || getComputedStyle(child).display === 'none') continue;
      if (child.matches(FLAT)) child.classList.add('slant-flat');
      else if (child.offsetHeight <= ROW_MAX || !child.children.length) child.classList.add('slant-row');
      else visit(child);
    }
  };
  visit(content);
}
function slantLayout(layer: HTMLElement) {
  for (const panel of layer.querySelectorAll<HTMLElement>(SLANTED)) {
    const content = panel.querySelector<HTMLElement>(':scope > .panel-content');
    if (!content) continue;
    panel.classList.add('is-slanted');
    let queued = false;
    const update = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; observer.disconnect(); markRows(content); watch(); });
    };
    const observer = new MutationObserver(update);
    const watch = () => observer.observe(content, { childList: true, subtree: true });
    markRows(content);
    watch();
    new ResizeObserver(update).observe(panel);
  }
}

export class Menu {
  private readonly lines = new SpeedLines();
  private readonly shell = h('div', { class: 'menu-shell' }, [
    this.lines.canvas, h('div', { class: 'menu-scrim', 'aria-hidden': 'true' }),
  ]);
  readonly countdown = new Countdown();
  readonly loading: LoadingScreen;
  readonly carSelect: CarSelect;
  private readonly help: HelpScreen;
  private pause?: PauseScreen;
  readonly ghosts: GhostsScreen;
  private linkedGhost = takeLinkedGhost();
  private readonly touchEditor: TouchEditor;
  private readonly updateNotice = new UpdateNotice();
  private readonly screens: Record<MenuId, Screen>;
  private settingsReturn: 'mainMenu' | 'paused' = 'mainMenu';
  private hud?: Hud;
  private active?: { screen: Screen; layer: HTMLElement };
  private readonly nav: MenuNav;
  private transitioning = false;
  private portalTransition = false;
  private changes = Promise.resolve();
  private carEntry?: Promise<void>;
  /** 当前所在的联机房间；不在房间里时为 undefined。 */
  online?: OnlineSession;
  /** 从房间点「选车」进的展厅：确认或返回都回房间。 */
  private carForRoom = false;
  /** 起名页确定或返回后去哪儿。 */
  private accountReturn: { saved: MenuId; cancel: MenuId } = { saved: 'mainMenu', cancel: 'mainMenu' };

  constructor(private readonly root: HTMLElement, private readonly change: (id: MenuId) => void,
    selection: Selection, showroom: () => Showroom | undefined, drive: () => DriveScene | undefined,
    private readonly input: InputManager, private readonly audio: AudioEngine, private readonly touch: TouchOverlay,
    startup: StartupProgress, private readonly prepareCarSelect: () => Promise<unknown>, private readonly requestScene: (id: MenuId) => void,
    private readonly onlineChanged: (session: OnlineSession | undefined) => void = () => {}) {
    this.loading = new LoadingScreen(selection);
    this.carSelect = new CarSelect(selection, showroom, () => {
      if (this.carForRoom && this.online) {
        this.carForRoom = false;
        this.online.pick(selection.carId, settingsGet().paint[selection.carId]);
        void this.show('room');
      } else void this.show('trackSelect');
    }, () => {
      const room = this.carForRoom && this.online;
      this.carForRoom = false;
      void this.show(room ? 'room' : 'mainMenu');
    });
    const race = () => drive()?.race;
    this.help = new HelpScreen(() => { void this.show('mainMenu'); });
    this.ghosts = new GhostsScreen(() => { void this.show('mainMenu'); }, () => this.askName('ghosts', 'ghosts'));
    const applyTouchLayout = (layout: TouchLayout) => {
      this.touch.setLayout(layout);
      settingsScreen.refreshTouchLayout();
    };
    const settingsScreen = new SettingsScreen(() => { void this.show(this.settingsReturn); }, this.openTouchEditor, applyTouchLayout);
    this.touchEditor = new TouchEditor(applyTouchLayout, this.closeTouchEditor);
    this.shell.append(this.touchEditor.element, this.updateNotice.element);
    if (updatesEnabled()) {
      // 规格未指定：启动 3 s 后再查，不和标题页、菜单资源的加载抢网络。
      setTimeout(() => {
        void checkForUpdate().then(result => {
          if (result.status === 'update' && !isDismissed(result.info.version)) this.updateNotice.show(result.info);
        });
      }, 3000);
    }
    this.screens = {
      title: new Title(() => {
        this.audio.unlock();
        this.audio.play('confirm');
        // 从分享链接打开：第一次离开标题页直接进「幽灵车」页并自动导入。
        const code = this.linkedGhost;
        this.linkedGhost = undefined;
        if (code) this.ghosts.importOnOpen(code);
        void this.show(code ? 'ghosts' : 'mainMenu');
      }, startup, () => this.audio.unlock()),
      mainMenu: new MainMenu(id => {
        if (id === 'account') this.askName('mainMenu', 'mainMenu');
        else void this.show(id === 'drive' ? 'playMode' : id);
      }),
      playMode: new PlayModeScreen(mode => {
        if (mode === 'multi' && !nickname()) this.askName('lobby', 'playMode');
        else void this.show(mode === 'single' ? 'carSelect' : mode === 'multi' ? 'lobby' : 'mainMenu');
      }),
      account: new AccountScreen(saved => { void this.show(saved ? this.accountReturn.saved : this.accountReturn.cancel); }),
      lobby: new LobbyScreen(session => { this.setOnline(session); void this.show('room'); }, () => { void this.show('playMode'); }),
      room: new RoomScreen(() => this.online, () => { this.carForRoom = true; void this.show('carSelect'); }, () => {
        this.online?.leave();
        this.setOnline(undefined);
        void this.show('mainMenu');
      }),
      carSelect: this.carSelect,
      trackSelect: new TrackSelect(selection, () => { void this.show('loading'); }, () => { void this.show('carSelect'); }),
      loading: this.loading,
      countdown: { id: 'countdown', mount: root => this.countdown.mount(root), unmount: () => this.countdown.unmount() },
      racing: {
        id: 'racing',
        mount: root => {
          const scene=drive();
          if (scene) { this.hud=new Hud(scene); root.append(this.hud.element); }
          this.countdown.mount(root);
        },
        unmount: () => { this.countdown.unmount(); this.hud?.dispose(); this.hud=undefined; },
      },
      paused: this.pause = new PauseScreen(race, id => {
        if (id === 'quit') { this.online?.quit(); void this.show('room'); return; }
        if (id === 'resumeAll') { this.online?.resume(); return; }
        void this.show(id === 'racing' && race()?.phase === 'countdown' ? 'countdown' : id);
      }, () => {
        const session = drive()?.online?.session;
        return session ? { host: session.isHost, frozen: session.frozen(), resumeIn: session.resumeIn() } : undefined;
      }, active => this.travelAccretion(drive, active)),
      onlineResults: new OnlineResultsScreen(() => this.online, () => { void this.show(this.online ? 'room' : 'mainMenu'); }),
      results: new ResultsScreen(race, id => { void this.show(id); }),
      settings: settingsScreen,
      help: this.help,
      ghosts: this.ghosts,
    };
    // 触屏操作时不显示键盘/手柄的「当前选中」高亮，否则点过的按钮看起来像按下去弹不回来；
    // 一用键盘或手柄（MenuNav 只接收这两种输入）就恢复高亮。
    root.addEventListener('pointerdown', event => {
      // 触控笔按手指算；只有真的用鼠标才恢复高亮。
      if (event.pointerType === 'touch' || event.pointerType === 'pen') root.dataset.nav = 'touch';
      else if (event.pointerType === 'mouse') delete root.dataset.nav;
    }, { capture: true });
    this.nav = new MenuNav((action, user = true) => {
      // 安卓返回键/返回手势会被转成一个程序派发的 Esc（native.ts），它不代表玩家改用了键盘，不能恢复高亮。
      if (user) delete root.dataset.nav;
      if (this.touchEditor.isOpen) {
        if (action === 'back') this.touchEditor.finish();
        return;
      }
      const screen = this.active?.screen;
      if (!screen?.onAction) return;
      if (screen.id !== 'title') {
        if (action === 'confirm' || action === 'back') this.audio.play(action);
        else if (screen.id !== 'help') this.audio.play('move');
      }
      if (this.carEntry && action === 'back') {
        this.carEntry = undefined;
        if (screen.id === 'mainMenu') this.change('mainMenu');
        return;
      }
      screen.onAction(action);
    }, window, action => !this.shell.inert && !this.transitioning &&
      (this.touchEditor.isOpen ? action === 'back' : Boolean(this.active?.screen.onAction)));
    root.addEventListener('pointerup', this.audio.resumeFromGesture);
    window.addEventListener('keydown', this.audio.resumeFromGesture);
    this.shell.addEventListener('click', event => {
      if (!event.isTrusted || this.transitioning || !(event.target instanceof Element)) return;
      const button = event.target.closest('button');
      if (!button || button.classList.contains('title-start')) return;
      if (button.matches('.dialog-back, .select-back')) this.audio.play('back');
      else if (button.matches('.select-arrow, .swatch, .segment')) this.audio.play('move');
      else this.audio.play('confirm');
    });
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  setOnline(session: OnlineSession | undefined) {
    this.online = session;
    this.onlineChanged(session);
  }

  get id() { return this.active?.screen.id; }

  setBlocked(blocked: boolean) {
    if (this.shell.inert === blocked) return;
    this.shell.inert = blocked;
    if (!blocked && !this.touchEditor.isOpen) this.active?.layer.querySelector<HTMLElement>('.is-focused')?.focus({ preventScroll: true });
  }

  private openTouchEditor = () => {
    const active = this.active;
    if (active?.screen.id !== 'settings' || !this.input.touchAvailable || this.transitioning) return;
    // 规格未指定：保留设置页的滚动和焦点，编辑时以同一赛道画面为背景。
    active.layer.inert = true;
    this.shell.classList.add('is-touch-editing');
    this.touchEditor.open(readTouchLayout());
  };

  private closeTouchEditor = () => {
    this.touchEditor.close();
    this.shell.classList.remove('is-touch-editing');
    if (this.active) {
      this.active.layer.inert = false;
      this.active.layer.querySelector<HTMLElement>('.touch-edit-entry')?.focus({ preventScroll: true });
    }
  };

  private resize = () => {
    const scale = Math.min(innerWidth / MENU_WIDTH, innerHeight / MENU_HEIGHT);
    if (scale <= 0) return;
    this.shell.style.setProperty('--menu-scale', String(scale));
    this.lines.resize(scale);
  };

  draw(dt: number) {
    this.nav.poll(this.input.controller, this.id === 'title');
    const device = this.input.activeDevice;
    if (this.id === 'countdown') this.countdown.setDevice(device);
    if (this.id === 'help') this.help.setDevice(device);
    this.hud?.update();
    if (this.id === 'paused') this.pause?.refresh();
    if (this.id === 'title' || this.id === 'mainMenu') this.lines.draw(dt);
  }

  signal(count: number) { this.audio.play(count === 4 ? 'beepHigh' : 'beepLow'); }

  show(id: MenuId): Promise<void> {
    if (id === 'carSelect' && this.id !== id) {
      if (this.carEntry) return this.carEntry;
      this.requestScene(id);
      // Keep the current menu interactive while a slow first entry waits for its car.
      const pending: Promise<void> = this.prepareCarSelect().then(() =>
        this.carEntry === pending ? this.enqueue(id) : undefined
      ).catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) console.error(error);
      }).finally(() => { if (this.carEntry === pending) this.carEntry = undefined; });
      this.carEntry = pending;
      return pending;
    }
    this.carEntry = undefined;
    if (this.id !== id) this.requestScene(id);
    return this.enqueue(id);
  }

  // The pause page stays frozen until a rendered frame of the new world is behind the cover.
  private async travelAccretion(getDrive:()=>DriveScene|undefined, active:boolean){
    const drive=getDrive();
    if(this.portalTransition||this.id!=='paused'||!drive?.track.data.endless||drive.track.accretion===active||drive.online)return;
    this.portalTransition=true;
    const canvas=drive.display.renderer.domElement;
    const veil=h('div',{class:'accretion-transition','aria-hidden':'true'});
    this.root.append(veil);
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    const delay=(ms:number)=>new Promise<void>(resolve=>window.setTimeout(resolve,ms));
    const phase=(name:string)=>{
      canvas.dataset.portalPhase=name;this.shell.dataset.portalPhase=name;veil.dataset.phase=name;
    };
    const available=()=>getDrive()===drive&&this.id==='paused'&&!drive.display.renderer.getContext().isContextLost()
      &&document.visibilityState!=='hidden'&&!this.shell.inert;
    try {
      if(reduced){phase('fade');await delay(260);}
      else {
        phase('distort');await delay(340);
        phase('monochrome');await delay(210);
      }
      phase('cover');
      if(!available())return;
      if(!drive.setAccretion(active))return;
      // A pending submission from before the switch cannot fulfill this ticket.
      const ticket=drive.display.markWorldChange();
      const deadline=performance.now()+(drive.display.software?18000:12000);
      while(available()&&!drive.display.hasPresentedWorld(ticket)&&performance.now()<deadline)await delay(25);
      if(!available())return;
      if(!drive.display.hasPresentedWorld(ticket)){drive.setAccretion(!active);return;}
      await this.show('racing');
      phase('reveal');await delay(reduced?300:380);
    } finally {
      delete canvas.dataset.portalPhase;delete this.shell.dataset.portalPhase;
      veil.remove();this.portalTransition=false;
    }
  }

  /** 第一次要用名字（多人、分享幽灵车）或点主菜单右上角的账号时，打开本地账号页。 */
  private askName(saved: MenuId, cancel: MenuId) {
    this.accountReturn = { saved, cancel };
    void this.show('account');
  }

  private enqueue(id: MenuId) {
    this.changes = this.changes.then(() => this.switchScreen(id)).catch(err => console.error(err));
    return this.changes;
  }

  private async switchScreen(id: MenuId) {
    if (this.id === id) return;
    if (this.touchEditor.isOpen) this.closeTouchEditor();
    this.transitioning = true;
    const previous = this.active;
    try {
      if (id === 'settings') this.settingsReturn = previous?.screen.id === 'paused' ? 'paused' : 'mainMenu';
      if (previous) {
        previous.layer.inert = true;
        if (document.visibilityState !== 'hidden' && !(id === 'racing' && previous.screen.id === 'countdown')) {
          previous.layer.classList.remove('screen-enter');
          previous.layer.classList.add('screen-exit');
          this.audio.swoosh();
          await Promise.all(previous.layer.getAnimations().map(animation => animation.finished.catch(() => {})));
        }
        previous.screen.unmount();
        previous.layer.remove();
        this.active = undefined;
      }
      if (!this.shell.isConnected) this.root.prepend(this.shell);
      this.shell.classList.toggle('is-selection', id === 'carSelect' || id === 'trackSelect' || id === 'loading');
      this.shell.classList.toggle('is-live', id === 'countdown' || id === 'racing');
      this.shell.classList.toggle('is-dialog', ['settings', 'account', 'help', 'ghosts', 'playMode', 'lobby', 'room', 'onlineResults'].includes(id));
      this.shell.classList.toggle('is-front', id === 'title' || id === 'mainMenu');
      this.shell.classList.toggle('is-race-dialog', id === 'paused' || id === 'results' || (id === 'settings' && this.settingsReturn === 'paused'));
      const layer = h('div', { class: id === 'racing' ? 'menu-layer race-live-layer' : 'menu-layer screen-enter' });
      const screen = this.screens[id];
      this.shell.append(layer);
      try { screen.mount(layer); slantLayout(layer); }
      catch (error) { layer.remove(); throw error; }
      this.active = { screen, layer };
      this.audio.setMenuMusic(id === 'title' || id === 'mainMenu' ||
        (id === 'settings' && this.settingsReturn === 'mainMenu'));
      this.change(id);
    } finally {
      if (previous && this.active === previous) {
        previous.layer.classList.remove('screen-exit');
        previous.layer.inert = false;
      }
      this.transitioning = false;
    }
  }
}
