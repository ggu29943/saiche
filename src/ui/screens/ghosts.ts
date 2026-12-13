import { CAR_IDS, CARS, TRACK_IDS, TRACKS } from '@/data';
import { formatLap } from '@/game/formatTime';
import {
  cachedShare, friends, importGhost, nickname, ownRecord, removeFriend, setNickname, shareGhost, shareLink,
  type GhostError,
} from '@/game/ghostLibrary';
import { MAX_NAME_LENGTH } from '@/game/ghostShare';
import { button, keyHint, panel, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { menuStrings, S } from '../strings';
import type { Screen } from './screen';

const copy = S.ghosts;
const isError = (value: unknown): value is GhostError => typeof value === 'string';
const date = (iso: string) => new Date(iso).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });

// 「幽灵车」页：昵称、分享自己的最佳圈、凭分享码导入好友幽灵车、管理已导入的好友幽灵车。
export class GhostsScreen implements Screen {
  readonly id = 'ghosts';
  private root?: HTMLElement;
  private focus?: FocusList;
  private scroll?: HTMLElement;
  private status?: HTMLElement;
  private codeInput?: HTMLInputElement;
  private pendingCode?: string;
  private busy = false;
  private focusKey?: string;

  constructor(private readonly back: () => void) {}

  /** 从分享链接进入：打开本页时自动导入。 */
  importOnOpen(code: string) { this.pendingCode = code; }

  mount(parent: HTMLElement) {
    this.status = h('p', { class: 'ghosts-status', role: 'status', 'aria-live': 'polite' });
    this.scroll = h('div', { class: 'panel-scroll' });
    const back = button(S.settings.back, this.back, 'dialog-back');
    back.dataset.key = 'back';
    this.root = h('main', { class: 'menu-stage menu-dialog settings-screen ghosts-screen', 'aria-labelledby': 'ghosts-title' }, [
      panel('dialog-panel settings-panel ghosts-panel', [
        h('header', { class: 'dialog-header' }, [h('h1', { id: 'ghosts-title' }, [copy.title]), stripes()]),
        this.scroll,
        h('footer', { class: 'dialog-footer' }, [
          back,
          this.status,
          h('div', { class: 'dialog-hints' }, [
            keyHint(menuStrings.selectKeys, menuStrings.move),
            keyHint(menuStrings.backKey, menuStrings.back),
          ]),
        ]),
      ]),
    ]);
    parent.append(this.root);
    this.render();
    const code = this.pendingCode;
    this.pendingCode = undefined;
    if (code) {
      this.codeInput!.value = code;
      void this.runImport();
    }
  }

  private say(text: string, error = false) {
    if (!this.status) return;
    this.status.textContent = text;
    this.status.classList.toggle('is-error', error);
  }

  private render() {
    if (!this.scroll || !this.root) return;
    const focusables: HTMLElement[] = [];
    const add = <T extends HTMLElement>(element: T, key: string) => {
      element.dataset.key = key;
      focusables.push(element);
      return element;
    };

    const name = add(h('input', {
      class: 'ghosts-input', type: 'text', maxlength: String(MAX_NAME_LENGTH * 2), autocomplete: 'nickname',
      enterkeyhint: 'done', placeholder: copy.nicknamePlaceholder, 'aria-label': copy.nickname,
    }) as HTMLInputElement, 'name');
    name.value = nickname();
    name.addEventListener('change', () => { setNickname(name.value); name.value = nickname(); this.render(); });

    const mine = TRACK_IDS.flatMap(track => CAR_IDS.map(car => ({ track, car, record: ownRecord(track, car) })))
      .filter(item => item.record);
    const shareRows = mine.map(({ track, car, record }) => {
      const key = `share-${track}-${car}`;
      const cached = cachedShare(track, car);
      const label = h('div', { class: 'ghost-label' }, [
        h('span', {}, [`${TRACKS[track].name} · ${CARS[car].name}`]),
        h('span', { class: 'num ghost-time' }, [formatLap(record!.best.lapMs)]),
      ]);
      if (!cached) {
        const share = add(button(copy.share, () => { void this.runShare(track, car); }, 'ghost-action'), key);
        return h('div', { class: 'ghost-row' }, [label, share]);
      }
      const link = shareLink(cached.code);
      // 分享码只有 6 位，口头念或在聊天里打字都比链接方便；链接点开能直接导入。
      const codeButton = add(button(copy.copyCode, () => { void this.copy(cached.code); }, 'ghost-action'), key + '-code');
      const copyButton = add(button(copy.copy, () => { void this.copy(link); }, 'ghost-action'), key);
      const actions: HTMLElement[] = [codeButton, copyButton];
      if (typeof navigator.share === 'function') {
        actions.push(add(button(copy.system, () => {
          void navigator.share({ title: S.title, text: `${S.title} · ${TRACKS[track].name} ${formatLap(cached.lapMs)}`, url: link })
            .catch(() => {});
        }, 'ghost-action'), key + '-system'));
      }
      return h('div', { class: 'ghost-row is-shared' }, [
        label,
        h('div', { class: 'ghost-code' }, [
          h('strong', { class: 'num' }, [copy.code(cached.code)]),
          h('small', {}, [copy.expires(date(cached.expiresAt))]),
        ]),
        h('div', { class: 'ghost-actions' }, actions),
      ]);
    });

    this.codeInput = add(h('input', {
      class: 'ghosts-input ghosts-code', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false',
      enterkeyhint: 'go', placeholder: copy.codePlaceholder, 'aria-label': copy.import,
    }) as HTMLInputElement, 'code');
    this.codeInput.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); void this.runImport(); }
    });
    const importButton = add(button(copy.importAction, () => { void this.runImport(); }, 'ghost-action'), 'import');

    const friendRows = friends().map(ghost => {
      const remove = add(button(copy.remove, () => {
        removeFriend(ghost.code);
        this.say(copy.removed);
        this.render();
      }, 'ghost-action ghost-remove'), 'remove-' + ghost.code);
      return h('div', { class: 'ghost-row' }, [
        h('div', { class: 'ghost-label' }, [
          h('span', { class: 'ghost-friend' }, [ghost.name || copy.anonymous]),
          h('span', {}, [`${TRACKS[ghost.track].name} · ${CARS[ghost.car].name}`]),
          h('span', { class: 'num ghost-time' }, [formatLap(ghost.lapMs)]),
        ]),
        remove,
      ]);
    });

    const group = (title: string, children: Node[]) => h('section', { class: 'settings-group ghosts-group' }, [h('h2', {}, [title]), ...children]);
    const keep = this.scroll.scrollTop;
    this.scroll.replaceChildren(
      group(copy.nickname, [name]),
      group(copy.mine, shareRows.length ? shareRows : [h('p', { class: 'ghosts-empty' }, [copy.noRecords])]),
      group(copy.import, [h('div', { class: 'ghost-import' }, [this.codeInput, importButton])]),
      group(copy.friends, friendRows.length ? friendRows : [h('p', { class: 'ghosts-empty' }, [copy.noFriends])]),
    );
    this.scroll.scrollTop = keep;
    const back = this.root.querySelector<HTMLElement>('.dialog-back')!;
    focusables.push(back);
    this.focus?.dispose();
    this.focus = new FocusList(focusables);
    // 重新渲染后把焦点留在原来那一项上（或同一行的新按钮上）。没有的话落到第一个按钮，
    // 不落在输入框上，免得手机一进页面就弹出键盘。
    const kept = focusables.findIndex(item => item.dataset.key === this.focusKey);
    const index = kept >= 0 ? kept : Math.max(0, focusables.findIndex(item => !(item instanceof HTMLInputElement)));
    this.focus.focus(index);
    this.focusKey = focusables[index]?.dataset.key;
  }

  private async runShare(track: typeof TRACK_IDS[number], car: typeof CAR_IDS[number]) {
    if (this.busy) return;
    if (!nickname()) {
      this.say(copy.needName, true);
      this.focusKey = 'name';
      this.render();
      return;
    }
    this.busy = true;
    this.focusKey = `share-${track}-${car}`;
    this.say(copy.sharing);
    const result = await shareGhost(track, car);
    this.busy = false;
    if (!this.root) return;
    if (isError(result)) { this.say(copy.errors[result], true); return; }
    this.say(copy.code(result.code));
    this.render();
  }

  private async runImport() {
    if (this.busy || !this.codeInput) return;
    this.busy = true;
    this.focusKey = 'code';
    this.say(copy.importing);
    const result = await importGhost(this.codeInput.value);
    this.busy = false;
    if (!this.root) return;
    if (isError(result)) { this.say(copy.errors[result], true); return; }
    this.say(copy.imported(result.name));
    this.render();
    this.codeInput.value = '';
  }

  private async copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      this.say(copy.copied + '：' + text);
    } catch {
      // 剪贴板不可用（权限或旧浏览器）时把链接显示出来，让玩家手动复制。
      this.say(text);
    }
  }

  onAction(action: MenuAction) {
    if (action === 'back') { this.back(); return; }
    if (!this.focus) return;
    if (action === 'up' || action === 'down') {
      this.focus.move(action === 'up' ? -1 : 1);
      this.focusKey = this.focus.current.dataset.key;
    }
    if (action === 'confirm' && !(this.focus.current instanceof HTMLInputElement)) this.focus.confirm();
  }

  unmount() {
    this.focus?.dispose();
    this.focus = undefined;
    this.root?.remove();
    this.root = this.scroll = this.status = this.codeInput = undefined;
    this.busy = false;
  }
}
