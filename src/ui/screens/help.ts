import type { DeviceKind } from '@/input/types';
import { button, keyHint, panel, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { menuStrings, S } from '../strings';
import type { Screen } from './screen';

export class HelpScreen implements Screen {
  readonly id = 'help';
  private root?: HTMLElement;
  private focus?: FocusList;
  private device?: DeviceKind;

  constructor(private readonly back: () => void) {}

  mount(parent: HTMLElement) {
    const columns = (['keyboard', 'gamepad', 'touch'] as const).map(device =>
      h('section', { class: 'help-group', 'data-device': device }, [
        h('h2', {}, [S.settings[device]]),
        h('dl', {}, S.help[device].map(([input, action]) =>
          h('div', { class: 'help-command' }, [
            h('dt', {}, [h('kbd', { class: 'keycap' }, [input])]),
            h('dd', {}, [action]),
          ]),
        )),
      ]),
    );
    const back = button(S.settings.back, this.back, 'dialog-back');
    this.root = h('main', { class: 'menu-stage menu-dialog', 'aria-labelledby': 'help-title' }, [
      panel('dialog-panel help-panel', [
        h('header', { class: 'dialog-header' }, [h('h1', { id: 'help-title' }, [S.help.title]), stripes()]),
        h('div', { class: 'help-grid' }, columns),
        h('p', { class: 'help-credits' }, [S.help.credits]),
        h('footer', { class: 'dialog-footer' }, [back, keyHint(menuStrings.backKey, menuStrings.back)]),
      ]),
    ]);
    parent.append(this.root);
    this.focus = new FocusList([back]);
    this.focus.focus();
  }

  onAction(action: MenuAction) {
    if (action === 'confirm') this.focus?.confirm();
    if (action === 'back') this.back();
  }

  setDevice(device: DeviceKind) {
    if (this.device === device) return;
    this.device = device;
    this.root?.querySelectorAll<HTMLElement>('.help-group').forEach(group => {
      group.classList.toggle('current-device', group.dataset.device === device);
    });
  }

  unmount() {
    this.focus?.dispose();
    this.focus = undefined;
    this.device = undefined;
    this.root?.remove();
    this.root = undefined;
  }
}
