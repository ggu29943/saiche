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

export class MenuNav {
  constructor(private readonly dispatch: (action: MenuAction) => void, private readonly target: Window = window) {
    target.addEventListener('keydown', this.keydown);
  }

  private keydown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const action = keyActions.get(event.key.toLowerCase());
    if (!action) return;
    event.preventDefault();
    if (!event.repeat || (action !== 'confirm' && action !== 'back')) this.dispatch(action);
  };

  dispose() { this.target.removeEventListener('keydown', this.keydown); }
}
