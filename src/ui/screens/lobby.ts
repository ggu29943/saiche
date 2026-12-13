import { nickname, setNickname } from '@/game/ghostLibrary';
import { OnlineSession } from '@/game/onlineSession';
import type { JoinError } from '@/net/onlineClient';
import { MAX_NAME, ROOM_CODE } from '@/net/protocol';
import { button, keyHint, panel, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { menuStrings, S } from '../strings';
import type { Screen } from './screen';

const copy = S.online;

// 多人大厅：昵称、创建房间、凭房间码加入。成功后交给 enter() 进入房间页。
export class LobbyScreen implements Screen {
  readonly id = 'lobby';
  private root?: HTMLElement;
  private focus?: FocusList;
  private status?: HTMLElement;
  private name?: HTMLInputElement;
  private code?: HTMLInputElement;
  private busy = false;

  constructor(private readonly enter: (session: OnlineSession) => void, private readonly back: () => void) {}

  mount(parent: HTMLElement) {
    this.status = h('p', { class: 'ghosts-status', role: 'status', 'aria-live': 'polite' });
    this.name = h('input', {
      class: 'ghosts-input', type: 'text', maxlength: String(MAX_NAME * 2), autocomplete: 'nickname', enterkeyhint: 'done',
      placeholder: copy.nicknamePlaceholder, 'aria-label': copy.nickname,
    }) as HTMLInputElement;
    this.name.value = nickname();
    this.name.addEventListener('change', () => { setNickname(this.name!.value); this.name!.value = nickname(); });
    this.code = h('input', {
      class: 'ghosts-input ghosts-code', type: 'text', maxlength: '8', autocomplete: 'off', autocapitalize: 'characters',
      spellcheck: 'false', enterkeyhint: 'go', placeholder: copy.codePlaceholder, 'aria-label': copy.join,
    }) as HTMLInputElement;
    this.code.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); void this.run('join'); }
    });
    const create = button(copy.create, () => { void this.run('create'); }, 'ghost-action lobby-create');
    const join = button(copy.join, () => { void this.run('join'); }, 'ghost-action');
    const back = button(S.settings.back, this.back, 'dialog-back');
    const group = (title: string, children: Node[]) => h('section', { class: 'settings-group ghosts-group' }, [h('h2', {}, [title]), ...children]);
    this.root = h('main', { class: 'menu-stage menu-dialog settings-screen lobby-screen', 'aria-labelledby': 'lobby-title' }, [
      panel('dialog-panel settings-panel ghosts-panel', [
        h('header', { class: 'dialog-header' }, [h('h1', { id: 'lobby-title' }, [copy.lobby]), stripes()]),
        h('div', { class: 'panel-scroll' }, [
          group(copy.nickname, [this.name]),
          group(copy.create, [create]),
          group(copy.join, [h('div', { class: 'ghost-import' }, [this.code, join])]),
        ]),
        h('footer', { class: 'dialog-footer' }, [back, this.status,
          h('div', { class: 'dialog-hints' }, [keyHint(menuStrings.selectKeys, menuStrings.move), keyHint(menuStrings.backKey, menuStrings.back)])]),
      ]),
    ]);
    parent.append(this.root);
    this.focus = new FocusList([this.name, create, this.code, join, back]);
    this.focus.focus(1);
  }

  private say(text: string, error = false) {
    if (!this.status) return;
    this.status.textContent = text;
    this.status.classList.toggle('is-error', error);
  }

  private async run(kind: 'create' | 'join') {
    if (this.busy || !this.name || !this.code) return;
    setNickname(this.name.value);
    if (!nickname()) { this.say(copy.needName, true); this.name.focus(); return; }
    const code = this.code.value.toUpperCase().replace(/[\s-]/g, '');
    if (kind === 'join' && !ROOM_CODE.test(code)) { this.say(copy.errors.not_found, true); return; }
    this.busy = true;
    this.say(kind === 'create' ? copy.creating : copy.joining);
    const result: OnlineSession | JoinError = kind === 'create' ? await OnlineSession.create() : await OnlineSession.join(code);
    this.busy = false;
    if (!this.root) { if (typeof result !== 'string') result.leave(); return; }
    if (typeof result === 'string') { this.say(copy.errors[result], true); return; }
    this.enter(result);
  }

  onAction(action: MenuAction) {
    if (action === 'back') { this.back(); return; }
    if (!this.focus) return;
    if (action === 'up' || action === 'down') this.focus.move(action === 'up' ? -1 : 1);
    if (action === 'confirm' && !(this.focus.current instanceof HTMLInputElement)) this.focus.confirm();
  }

  unmount() {
    this.focus?.dispose();
    this.focus = undefined;
    this.root?.remove();
    this.root = this.status = this.name = this.code = undefined;
  }
}
