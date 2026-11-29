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
