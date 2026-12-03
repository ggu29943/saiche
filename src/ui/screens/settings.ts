import * as settings from '@/game/settings';
import { button, keyHint, panel, segments, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { menuStrings, S, touchEditorStrings } from '../strings';
import type { Screen } from './screen';

type Direction = -1 | 1;
const copy = S.settings;

export class SettingsScreen implements Screen {
  readonly id = 'settings';
  private root?: HTMLElement;
  private focus?: FocusList;
  private unsubscribe?: () => void;
  private touchEntry?: HTMLButtonElement;
  private readonly adjustments = new Map<HTMLElement, (direction: Direction) => void>();

  constructor(private readonly back: () => void, private readonly editTouch: () => void) {}

  mount(parent: HTMLElement) {
    const focusables: HTMLElement[] = [];
    const refresh: (() => void)[] = [];
    const control = (element: HTMLElement, update: () => void, adjust?: (direction: Direction) => void) => {
      focusables.push(element);
      refresh.push(update);
      if (adjust) this.adjustments.set(element, adjust);
      return element;
    };

    const toggle = (label: string, read: () => boolean, write: (value: boolean) => void) => {
      const element = button(label, () => write(!read()), 'setting-toggle');
      element.setAttribute('role', 'switch');
      element.firstElementChild?.append(h('span', { class: 'tag switch-track', 'aria-hidden': 'true' }, [
        h('i', { class: 'switch-thumb' }),
      ]));
      return control(element, () => element.setAttribute('aria-checked', String(read())));
    };
    const group = (label: string, className: string, children: readonly Node[]) =>
      h('section', { class: 'settings-group ' + className }, [h('h2', {}, [label]), ...children]);

    const quality = segments(copy.quality, copy.q, () => settings.get().quality, quality => settings.update({ quality }));
    const qualityRow = group(copy.quality, 'settings-inline', [control(quality.element, quality.refresh, quality.adjust)]);

    const driving = (['abs', 'tcs', 'esc', 'autoGear'] as const).map(key =>
      toggle(copy[key], () => settings.get().assists[key], value => settings.update({ assists: { [key]: value } })));
    const steering = (['keyboard', 'gamepad', 'touch'] as const).map(device =>
      toggle(copy[device], () => settings.get().steeringAssist[device], value => settings.update({ steeringAssist: { [device]: value } })));
    const cameras = segments(copy.camera, copy.cam, () => settings.get().camera, camera => settings.update({ camera }));
    const cameraRow = h('div', { class: 'camera-row' }, [
      h('span', {}, [copy.camera]), control(cameras.element, cameras.refresh, cameras.adjust),
    ]);
    const ghost = toggle(copy.ghost, () => settings.get().showGhost, showGhost => settings.update({ showGhost }));
    const touchEntry = this.touchEntry = button(touchEditorStrings.edit, this.editTouch, 'touch-edit-entry');
    focusables.push(touchEntry);
    const touchRow = group(touchEditorStrings.title, 'settings-inline settings-touch-editor', [touchEntry]);

    const volumeRows = (['master', 'engine', 'effects'] as const).map(key => {
      const id = 'volume-' + key;
      const range = h('input', { id, class: 'volume-range', type: 'range', min: 0, max: 100 });
      const value = h('output', { class: 'num volume-value', for: id });
      const save = () => settings.update({ volume: { [key]: range.valueAsNumber / 100 } });
      range.addEventListener('input', save);
      control(range, () => {
        const percent = Math.round(settings.get().volume[key] * 100);
        range.value = String(percent);
        range.style.setProperty('--level', percent + '%');
        value.textContent = percent + '%';
      }, direction => {
        range.stepUp(direction);
        save();
      });
      return h('div', { class: 'volume-row' }, [h('label', { for: id }, [copy[key]]), range, value]);
    });

    const back = button(copy.back, this.back, 'dialog-back');
    focusables.push(back);
    this.root = h('main', { class: 'menu-stage menu-dialog', 'aria-labelledby': 'settings-title' }, [
      panel('dialog-panel settings-panel', [
        h('header', { class: 'dialog-header' }, [h('h1', { id: 'settings-title' }, [copy.title]), stripes()]),
        h('div', { class: 'panel-scroll' }, [
          qualityRow,
          group(copy.assists, '', [h('div', { class: 'setting-grid assists-grid' }, driving)]),
          group(copy.steerAssist, '', [h('div', { class: 'setting-grid steering-grid' }, steering)]),
          group(copy.display, 'display-settings', [cameraRow, ghost]),
          touchRow,
          group(copy.volume, '', volumeRows),
          h('p', { class: 'settings-note' }, [copy.note]),
        ]),
        h('footer', { class: 'dialog-footer' }, [
          back,
          h('div', { class: 'dialog-hints' }, [
            keyHint(menuStrings.selectKeys, menuStrings.nextSection),
            keyHint(menuStrings.adjustKeys, menuStrings.adjust),
            keyHint(menuStrings.backKey, menuStrings.back),
          ]),
        ]),
      ]),
    ]);
    parent.append(this.root);
    this.focus = new FocusList(focusables);
    const sync = () => { refresh.forEach(update => update()); };
    sync();
    this.unsubscribe = settings.onChange(sync);
    this.focus.focus();
  }

  onAction(action: MenuAction) {
    if (action === 'back') this.back();
    if (!this.focus) return;
    if (action === 'up' || action === 'down') {
      const direction = action === 'up' ? -1 : 1;
      this.focus.move(direction);
      if (this.focus.current === this.touchEntry && !this.touchEntry?.offsetParent) this.focus.move(direction);
    }
    if (action === 'left' || action === 'right') this.adjustments.get(this.focus.current)?.(action === 'left' ? -1 : 1);
    if (action === 'confirm') this.focus.confirm();
  }

  unmount() {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.focus?.dispose();
    this.focus = undefined;
    this.touchEntry = undefined;
    this.adjustments.clear();
    this.root?.remove();
    this.root = undefined;
  }
}
