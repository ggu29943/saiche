import { avatar, clearAvatar, saveAvatar } from '@/game/account';
import { nickname, setNickname } from '@/game/ghostLibrary';
import { tapLoginAvailable, tapLogout } from '@/platform/tapGate';
import { MAX_NAME_LENGTH } from '@/game/ghostShare';
import { button, keyHint, panel, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { menuStrings, S } from '../strings';
import type { Screen } from './screen';

const copy = S.account;

// 本地账号（1.3.2）：名字和头像，只存在这台设备上。第一次进多人或分享幽灵车时弹出，之后点主菜单右上角改。
export class AccountScreen implements Screen {
  readonly id = 'account';
  private root?: HTMLElement;
  private focus?: FocusList;
  private input?: HTMLInputElement;
  private status?: HTMLElement;
  private picture?: HTMLElement;

  constructor(private readonly done: (saved: boolean) => void) {}

  mount(parent: HTMLElement) {
    this.status = h('p', { class: 'ghosts-status', role: 'status', 'aria-live': 'polite' });
    this.input = h('input', {
      class: 'ghosts-input', type: 'text', maxlength: String(MAX_NAME_LENGTH * 2), autocomplete: 'nickname',
      enterkeyhint: 'done', placeholder: copy.placeholder, 'aria-label': copy.name,
    }) as HTMLInputElement;
    this.input.value = nickname();
    this.input.addEventListener('input', () => this.drawAvatar());
    this.input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); this.save(); }
    });
    const ok = button(copy.confirm, () => this.save(), 'ghost-action');
    const file = h('input', { type: 'file', accept: 'image/*', hidden: '' }) as HTMLInputElement;
    file.addEventListener('change', () => {
      const chosen = file.files?.[0];
      file.value = '';
      if (!chosen) return;
      void saveAvatar(chosen).then(saved => {
        if (!saved) this.say(copy.avatarFailed, true);
        else { this.say(''); this.drawAvatar(); }
      });
    });
    const upload = button(copy.upload, () => file.click(), 'ghost-action');
    const remove = button(copy.removeAvatar, () => { clearAvatar(); this.drawAvatar(); }, 'ghost-action ghost-remove');
    this.picture = h('span', { class: 'account-avatar account-avatar-large' });
    this.drawAvatar();
    const back = button(S.settings.back, () => this.done(false), 'dialog-back');
    // 只有 TapTap 版有：退出 TapTap 登录（退出后盖回登录遮罩，可以换号登录）。
    const logout = tapLoginAvailable() ? button(S.tap.logout, () => { void tapLogout(); }, 'ghost-action ghost-remove') : undefined;
    this.root = h('main', { class: 'menu-stage menu-dialog settings-screen account-screen', 'aria-labelledby': 'account-title' }, [
      panel('dialog-panel settings-panel ghosts-panel account-panel', [
        h('header', { class: 'dialog-header' }, [h('h1', { id: 'account-title' }, [copy.title]), stripes()]),
        h('div', { class: 'panel-scroll' }, [
          h('section', { class: 'settings-group ghosts-group' }, [
            h('h2', {}, [copy.name]),
            h('p', { class: 'ghosts-empty' }, [copy.hint]),
            h('div', { class: 'ghost-import' }, [this.input, ok]),
          ]),
          h('section', { class: 'settings-group ghosts-group' }, [
            h('h2', {}, [copy.avatar]),
            h('div', { class: 'account-avatar-row' }, [this.picture, upload, remove, file]),
          ]),
          ...(logout ? [h('section', { class: 'settings-group ghosts-group' }, [h('h2', {}, [S.tap.account]), logout])] : []),
        ]),
        h('footer', { class: 'dialog-footer' }, [back, this.status,
          h('div', { class: 'dialog-hints' }, [keyHint(menuStrings.selectKeys, menuStrings.move), keyHint(menuStrings.backKey, menuStrings.back)])]),
      ]),
    ]);
    parent.append(this.root);
    this.focus = new FocusList([this.input, ok, upload, remove, ...(logout ? [logout] : []), back]);
    this.focus.focus(0);
  }

  private say(text: string, error = false) {
    if (!this.status) return;
    this.status.textContent = text;
    this.status.classList.toggle('is-error', error);
  }

  private drawAvatar() {
    if (!this.picture) return;
    const picture = avatar();
    const name = this.input?.value.trim() || nickname();
    this.picture.replaceChildren(picture ? h('img', { src: picture, alt: '' }) : (name ? [...name][0] : '?'));
  }

  private save() {
    if (!this.input) return;
    setNickname(this.input.value);
    if (!nickname()) {
      this.say(copy.empty, true);
      this.input.focus();
      return;
    }
    this.done(true);
  }

  onAction(action: MenuAction) {
    if (action === 'back') { this.done(false); return; }
    if (!this.focus) return;
    if (action === 'up' || action === 'down') this.focus.move(action === 'up' ? -1 : 1);
    if (action === 'confirm' && !(this.focus.current instanceof HTMLInputElement)) this.focus.confirm();
  }

  unmount() {
    this.focus?.dispose();
    this.focus = undefined;
    this.root?.remove();
    this.root = this.input = this.status = this.picture = undefined;
  }
}
