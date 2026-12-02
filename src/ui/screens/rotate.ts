import { h } from '../dom';
import { S } from '../strings';

export class RotateScreen {
  readonly element = h('div', { class: 'rotate-screen', role: 'status', hidden: true }, [
    h('span', { class: 'rotate-phone', 'aria-hidden': 'true' }),
    h('p', {}, [S.rotate]),
  ]);

  setVisible(visible: boolean) { this.element.hidden = !visible; }
}
