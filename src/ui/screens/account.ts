import { avatar, clearAvatar, saveAvatar } from '@/game/account';
import { nickname, setNickname } from '@/game/ghostLibrary';
import { applySave, packSave, parseSave, saveSummary } from '@/game/cloudSave';
import { tapCloud, tapLoginAvailable, tapLogout } from '@/platform/tapGate';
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
    const cloud = this.cloudSection();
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
          ...(cloud ? [cloud.section] : []),
          ...(logout ? [h('section', { class: 'settings-group ghosts-group' }, [h('h2', {}, [S.tap.account]), logout])] : []),
        ]),
        h('footer', { class: 'dialog-footer' }, [back, this.status,
          h('div', { class: 'dialog-hints' }, [keyHint(menuStrings.selectKeys, menuStrings.move), keyHint(menuStrings.backKey, menuStrings.back)])]),
      ]),
    ]);
    parent.append(this.root);
    this.focus = new FocusList([this.input, ok, upload, remove, ...(cloud ? cloud.buttons : []), ...(logout ? [logout] : []), back]);
    this.focus.focus(0);
  }

  /** TapTap 版的云存档：上传、从云端恢复（恢复要连点两次确认，恢复后重新载入游戏）。 */
  private cloudSection() {
    const plugin = tapCloud();
    if (!plugin) return undefined;
    const tap = S.tap;
    const status = h('p', { class: 'ghosts-empty cloud-status' }, [tap.cloudChecking]);
    let busy = false;
    let confirmRestore = false;
    const fail = (error: unknown) => {
      const code = String((error as { code?: unknown })?.code ?? '');
      this.say(tap.cloudErrors[code] ?? tap.cloudFail(code || '?'), true);
    };
    const when = (ms?: number) => (ms && ms > 0 ? new Date(ms > 1e12 ? ms : ms * 1000).toLocaleString('zh-CN', { hour12: false }) : '');
    const refresh = () => plugin.cloudInfo().then(info => {
      status.textContent = info.exists ? tap.cloudAt(when(info.modifiedTime) || info.summary || '') : tap.cloudNone;
    }, () => { status.textContent = '暂时无法查看云端存档，请检查网络后重试'; });
    const uploadButton = button(tap.upload, () => {
      if (busy) return;
      busy = true;
      confirmRestore = false;
      restoreButton.querySelector('.unskew')!.textContent = tap.restore;
      this.say(tap.uploading);
      Promise.resolve().then(() => {
        const save = packSave();
        return plugin.cloudUpload({ data: JSON.stringify(save), summary: saveSummary(save) });
      })
        .then(() => { this.say(tap.uploaded); void refresh(); }, fail)
        .finally(() => { busy = false; });
    }, 'ghost-action');
    const restoreButton = button(tap.restore, () => {
      if (busy) return;
      if (!confirmRestore) {
        confirmRestore = true;
        restoreButton.querySelector('.unskew')!.textContent = tap.restoreConfirm;
        this.say(tap.restoreWarn, true);
        return;
      }
      busy = true;
      this.say(tap.downloading);
      plugin.cloudDownload().then(result => {
        const save = result.data ? parseSave(result.data) : null;
        if (!result.data) { this.say(tap.cloudNone, true); return; }
        if (!save) { this.say(tap.badSave, true); return; }
        const restored = applySave(save);
        if (restored !== 'restored') {
          const message = restored === 'rollback_failed'
            ? '恢复失败，且本机存储无法完整回滚。请勿继续覆盖存档，检查设备存储后重新恢复。'
            : restored === 'invalid' ? tap.badSave : '恢复失败，本机原存档已保留。请检查可用存储空间后重试。';
          this.say(message, true);
          return;
        }
        location.reload();
      }).catch(fail).finally(() => {
        busy = false;
        confirmRestore = false;
        restoreButton.querySelector('.unskew')!.textContent = tap.restore;
      });
    }, 'ghost-action');
    void refresh();
    const section = h('section', { class: 'settings-group ghosts-group' }, [
      h('h2', {}, [tap.cloud]), h('p', { class: 'ghosts-empty' }, [tap.cloudHint]), status,
      h('div', { class: 'account-avatar-row' }, [uploadButton, restoreButton]),
    ]);
    return { section, buttons: [uploadButton, restoreButton] };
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
