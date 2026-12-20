import { nickname } from '@/game/ghostLibrary';
import { OnlineSession } from '@/game/onlineSession';
import { ROOM_CODE } from '@/net/protocol';
import { button, keyHint, panel, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { menuStrings, S } from '../strings';
import type { Screen } from './screen';

const copy = S.online;

// 多人大厅：显示本地账号名字、创建房间、凭房间码加入。成功后交给 enter() 进入房间页。
export class LobbyScreen implements Screen {
  readonly id = 'lobby';
  private root?: HTMLElement;
  private focus?: FocusList;
  private status?: HTMLElement;
  private code?: HTMLInputElement;
  private pending?: AbortController;

  constructor(private readonly enter: (session: OnlineSession) => void, private readonly back: () => void) {}

  mount(parent: HTMLElement) {
    this.status = h('p', { class: 'ghosts-status', role: 'status', 'aria-live': 'polite' });
    this.code = h('input', {
      class: 'ghosts-input ghosts-code', type: 'text', maxlength: '8', autocomplete: 'off', autocapitalize: 'characters',
      spellcheck: 'false', enterkeyhint: 'go', placeholder: copy.codePlaceholder, 'aria-label': copy.join,
    }) as HTMLInputElement;
    this.code.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); void this.run('join'); }
    });
    const create = button(copy.create, () => { void this.run('create'); }, 'ghost-action lobby-create');
    const join = button(copy.join, () => { void this.run('join'); }, 'ghost-action');
    const back = button(S.settings.back, this.cancelAndBack, 'dialog-back');
    const group = (title: string, children: Node[]) => h('section', { class: 'settings-group ghosts-group' }, [h('h2', {}, [title]), ...children]);
    this.root = h('main', { class: 'menu-stage menu-dialog settings-screen lobby-screen', 'aria-labelledby': 'lobby-title' }, [
      panel('dialog-panel settings-panel ghosts-panel', [
        h('header', { class: 'dialog-header' }, [h('h1', { id: 'lobby-title' }, [copy.lobby]), stripes()]),
        h('div', { class: 'panel-scroll' }, [
          h('p', { class: 'ghosts-empty lobby-name' }, [copy.playingAs(nickname())]),
          group(copy.create, [create]),
          group(copy.join, [h('div', { class: 'ghost-import' }, [this.code, join])]),
        ]),
        h('footer', { class: 'dialog-footer' }, [back, this.status,
          h('div', { class: 'dialog-hints' }, [keyHint(menuStrings.selectKeys, menuStrings.move), keyHint(menuStrings.backKey, menuStrings.back)])]),
      ]),
    ]);
    parent.append(this.root);
    this.focus = new FocusList([create, this.code, join, back]);
    this.focus.focus(0);
  }

  private say(text: string, error = false) {
    if (!this.status) return;
    this.status.textContent = text;
    this.status.classList.toggle('is-error', error);
  }

  private async run(kind: 'create' | 'join') {
    if (this.pending || !this.code) return;
    const code = this.code.value.toUpperCase().replace(/[\s-]/g, '');
    if (kind === 'join' && !ROOM_CODE.test(code)) { this.say(copy.errors.not_found, true); return; }
    this.pending = new AbortController();
    const { signal } = this.pending;
    this.say(kind === 'create' ? copy.creating : copy.joining);
    const result = kind === 'create' ? await OnlineSession.create(signal) : await OnlineSession.join(code, signal);
    if (signal.aborted) { if (typeof result !== 'string') result.leave(); return; }
    this.pending = undefined;
    if (typeof result === 'string') { this.say(copy.errors[result], true); return; }
    this.enter(result);
  }

  private cancelAndBack = () => {
    this.pending?.abort();
    this.back();
  };

  onAction(action: MenuAction) {
    if (action === 'back') { this.cancelAndBack(); return; }
    if (!this.focus) return;
    if (action === 'up' || action === 'down') this.focus.move(action === 'up' ? -1 : 1);
    if (action === 'confirm' && !(this.focus.current instanceof HTMLInputElement)) this.focus.confirm();
  }

  unmount() {
    this.pending?.abort();
    this.pending = undefined;
    this.focus?.dispose();
    this.focus = undefined;
    this.root?.remove();
    this.root = this.status = this.code = undefined;
  }
}
