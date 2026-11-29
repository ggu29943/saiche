import { h } from './dom';

export function stripes() {
  return h('div', { class: 'stripe-group', 'aria-hidden': 'true' },
    Array.from({ length: 3 }, () => h('i', { class: 'stripe' })));
}

export function keyHint(keys: string, label: string) {
  return h('span', { class: 'key-hint' }, [h('kbd', { class: 'keycap' }, [keys]), label]);
}

export function button(label: string, activate: () => void, className = '') {
  const element = h('button', { type: 'button', class: 'btn ' + className }, [h('span', { class: 'unskew' }, [label])]);
  element.addEventListener('click', activate);
  return element;
}

export function panel(className: string, children: readonly Node[]) {
  return h('section', { class: 'panel ' + className }, [h('div', { class: 'unskew panel-content' }, children)]);
}

export function segments<T extends string>(label: string, labels: Record<T, string>, read: () => T, select: (value: T) => void) {
  const group = h('div', { class: 'segments', role: 'group', 'aria-label': label, tabindex: 0 });
  const choices = Object.keys(labels) as T[];
  const elements = choices.map(value => {
    const element = button(labels[value], () => {
      select(value);
      group.focus();
    }, 'segment');
    element.tabIndex = -1;
    return element;
  });
  const adjust = (direction: -1 | 1) => {
    const index = (choices.indexOf(read()) + direction + choices.length) % choices.length;
    select(choices[index]);
  };
  group.append(...elements);
  group.addEventListener('click', event => { if (event.target === group) adjust(1); });
  return {
    element: group, adjust,
    refresh() {
      const active = read();
      elements.forEach((element, index) => element.setAttribute('aria-pressed', String(choices[index] === active)));
    },
  };
}
