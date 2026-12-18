type Attribute = string | number | boolean | null | undefined;
type Child = Node | string | number | null | undefined;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, Attribute> = {},
  children: readonly Child[] = []): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value == null) continue;
    if (typeof value === 'boolean' && !name.startsWith('aria-')) element.toggleAttribute(name, value);
    else element.setAttribute(name, String(value));
  }
  for (const child of children) {
    if (child != null) element.append(child instanceof Node ? child : String(child));
  }
  return element;
}

export type MenuAction = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back';

export class FocusList {
  private index = 0;

  constructor(private readonly items: readonly HTMLElement[]) {
    for (const item of items) {
      item.addEventListener('focus', this.sync);
      item.addEventListener('click', this.sync);
    }
  }

  get current() { return this.items[this.index]; }

  private select(index: number) {
    if (index < 0) return;
    this.current?.classList.remove('is-focused');
    this.index = index;
    this.current?.classList.add('is-focused');
  }

  private sync = (event: Event) => { this.select(this.items.indexOf(event.currentTarget as HTMLElement)); };

  focus(index = this.index) {
    if (!this.items.length) return;
    this.select((index % this.items.length + this.items.length) % this.items.length);
    this.current.focus();
  }

  move(direction: -1 | 1) { this.focus(this.index + direction); }
  confirm() { this.current?.click(); }

  dispose() {
    this.current?.classList.remove('is-focused');
    for (const item of this.items) {
      item.removeEventListener('focus', this.sync);
      item.removeEventListener('click', this.sync);
    }
  }
}

const keyActions: ReadonlyMap<string, MenuAction> = new Map([
  ['arrowup', 'up'], ['w', 'up'], ['arrowdown', 'down'], ['s', 'down'],
  ['arrowleft', 'left'], ['a', 'left'], ['arrowright', 'right'], ['d', 'right'],
  ['enter', 'confirm'], [' ', 'confirm'], ['escape', 'back'], ['backspace', 'back'],
]);
const padActions: ReadonlyArray<readonly [number, MenuAction]> = [
  [12, 'up'], [13, 'down'], [14, 'left'], [15, 'right'], [0, 'confirm'], [1, 'back'],
];
const stickDirections = [['left', 'right'], ['up', 'down']] as const;

export class MenuNav {
  private buttons: boolean[] = [];
  private padIndex?: number;
  private padId?: string;
  private readonly stickReady = [true, true];

  /** user 为 false：程序派发的按键（安卓返回键转成的 Esc），不算玩家真的用了键盘。 */
  constructor(private readonly dispatch: (action: MenuAction, user?: boolean) => void, private readonly target: Window = window,
    private readonly enabled: (action: MenuAction) => boolean = () => true) {
    target.addEventListener('keydown', this.keydown);
  }

  poll(pad: Gamepad | undefined, title = false) {
    if (pad?.index !== this.padIndex || pad?.id !== this.padId) {
      this.padIndex = pad?.index;
      this.padId = pad?.id;
      this.buttons = [];
      this.stickReady.fill(true);
    }
    const buttons = pad?.buttons.map(button => button.pressed) ?? [];
    const pressed = (index: number) => buttons[index] && !this.buttons[index];
    const buttonAction = title
      ? (buttons.some((_, index) => pressed(index)) ? 'confirm' : undefined)
      : padActions.find(([index]) => pressed(index))?.[1];
    this.buttons = buttons;

    let stickAction: MenuAction | undefined;
    for (const [index, directions] of stickDirections.entries()) {
      const axis = pad?.axes[index] ?? 0;
      if (Math.abs(axis) < .3) this.stickReady[index] = true;
      if (Math.abs(axis) > .6 && this.stickReady[index]) {
        this.stickReady[index] = false;
        stickAction ??= directions[axis < 0 ? 0 : 1];
      }
    }
    const action = buttonAction ?? (title ? undefined : stickAction);
    if (action && this.enabled(action)) this.dispatch(action);
  }

  private keydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    // 在输入框里打字时只保留 Esc 返回和上下方向键换项，其余按键（字母、空格、回车、退格、左右）都交给输入框。
    // 事件也可能直接派发在 window 上，target 不一定是元素。
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('input, textarea, [contenteditable="true"]') &&
        !['Escape', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const action = keyActions.get(event.key.toLowerCase());
    if (!action || !this.enabled(action)) return;
    event.preventDefault();
    if (!event.repeat || (action !== 'confirm' && action !== 'back')) this.dispatch(action, event.isTrusted);
  };

  dispose() { this.target.removeEventListener('keydown', this.keydown); }
}
