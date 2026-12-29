import { DRIFT_ENTRY_KMH } from '@/input/driftAssist';
import * as settings from '@/game/settings';
import { button, keyHint, panel, segments, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { APP_VERSION, checkForUpdate, updatesEnabled } from '@/platform/update';
import { menuStrings, S, touchEditorStrings, updateStrings } from '../strings';
import { updateText } from '../updateNotice';
import { readTouchLayout, saveTouchLayout, type SteerMode, type TouchLayout } from '../touchLayout';
import type { Screen } from './screen';

type Direction = -1 | 1;
const copy = S.settings;

export class SettingsScreen implements Screen {
  readonly id = 'settings';
  private root?: HTMLElement;
  private focus?: FocusList;
  private unsubscribe?: () => void;
  private touchGroup?: HTMLElement;
  private refreshSteerMode?: () => void;
  private readonly adjustments = new Map<HTMLElement, (direction: Direction) => void>();

  constructor(private readonly back: () => void, private readonly editTouch: () => void,
    private readonly applyTouchLayout: (layout: TouchLayout) => void) {}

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

    const driving = (['abs', 'tcs', 'esc', 'autoGear', 'driftAssist'] as const).map(key => {
      const item = toggle(copy[key], () => settings.get().assists[key], value => settings.update({ assists: { [key]: value } }));
      if (key === 'driftAssist') item.setAttribute('aria-describedby', 'drift-hint');
      return item;
    });
    const hint = h('small', { id: 'drift-hint' }, [copy.driftHint(DRIFT_ENTRY_KMH)]);
    const steering = (['keyboard', 'gamepad', 'touch'] as const).map(device =>
      toggle(copy[device], () => settings.get().steeringAssist[device], value => settings.update({ steeringAssist: { [device]: value } })));
    const cameras = segments(copy.camera, copy.cam, () => settings.get().camera, camera => settings.update({ camera }));
    const cameraRow = h('div', { class: 'camera-row' }, [
      h('span', {}, [copy.camera]), control(cameras.element, cameras.refresh, cameras.adjust),
    ]);
    const rails = segments<settings.EndlessRail>(copy.endlessRail, copy.rail, () => settings.get().endlessRail, endlessRail => settings.update({ endlessRail }));
    const railRow = h('div', { class: 'camera-row' }, [
      h('span', {}, [copy.endlessRail]), control(rails.element, rails.refresh, rails.adjust),
    ]);
    const ghost = toggle(copy.ghost, () => settings.get().showGhost, showGhost => settings.update({ showGhost }));
    const touchEntry = button(touchEditorStrings.edit, this.editTouch, 'touch-edit-entry');
    focusables.push(touchEntry);
    const steerModes = segments<SteerMode>(touchEditorStrings.steerMode,
      { buttons: touchEditorStrings.buttons, bar: touchEditorStrings.bar },
      () => readTouchLayout().steerMode, steerMode => {
        const layout = { ...readTouchLayout(), steerMode };
        saveTouchLayout(layout);
        this.applyTouchLayout(layout);
      });
    this.refreshSteerMode = steerModes.refresh;
    const touchGroup = this.touchGroup = h('section', {
      class: 'settings-group settings-touch-editor', 'aria-labelledby': 'settings-touch-title',
    }, [
      h('div', { class: 'settings-inline' }, [
        h('h2', { id: 'settings-touch-title' }, [touchEditorStrings.title]), touchEntry,
      ]),
      h('div', { class: 'camera-row' }, [
        h('span', {}, [touchEditorStrings.steerMode]),
        control(steerModes.element, steerModes.refresh, steerModes.adjust),
      ]),
    ]);

    const volumeRows = (['master', 'engine', 'effects', 'music'] as const).map(key => {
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

    // 只在安卓 APK（或 ?updatecheck 调试参数）里显示「版本」组：网页版打开就是最新的。
    let versionGroup: HTMLElement | undefined;
    if (updatesEnabled()) {
      const status = h('p', { class: 'update-status', role: 'status' });
      const check = button(updateStrings.check, () => {
        if (check.disabled) return;
        check.disabled = true;
        status.replaceChildren(updateStrings.checking);
        void checkForUpdate().then(result => {
          check.disabled = false;
          if (result.status === 'update') {
            status.replaceChildren(updateText(result.info.version), ' ',
              h('a', { class: 'update-download', href: result.info.url, target: '_blank', rel: 'noopener' }, [updateStrings.download]));
          } else status.replaceChildren(result.status === 'latest' ? updateStrings.latest : updateStrings.failed);
        });
      }, 'update-check');
      focusables.push(check);
      versionGroup = h('section', { class: 'settings-group settings-version', 'aria-labelledby': 'settings-version-title' }, [
        h('div', { class: 'settings-inline' }, [
          h('h2', { id: 'settings-version-title' }, [updateStrings.title]),
          h('span', { class: 'update-current num' }, [updateStrings.current(APP_VERSION)]), check,
        ]),
        status,
      ]);
    }

    const back = button(copy.back, this.back, 'dialog-back');
    focusables.push(back);
    this.root = h('main', { class: 'menu-stage menu-dialog settings-screen', 'aria-labelledby': 'settings-title' }, [
      panel('dialog-panel settings-panel', [
        h('header', { class: 'dialog-header' }, [h('h1', { id: 'settings-title' }, [copy.title]), stripes()]),
        h('div', { class: 'panel-scroll' }, [
          qualityRow,
          group(copy.assists, '', [h('div', { class: 'setting-grid assists-grid' }, [...driving, hint])]),
          group(copy.steerAssist, '', [h('div', { class: 'setting-grid steering-grid' }, steering)]),
          group(copy.display, 'display-settings', [cameraRow, railRow, ghost]),
          touchGroup,
          group(copy.volume, '', volumeRows),
          ...(versionGroup ? [versionGroup] : []),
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

  refreshTouchLayout() { this.refreshSteerMode?.(); }

  onAction(action: MenuAction) {
    if (action === 'back') this.back();
    if (!this.focus) return;
    if (action === 'up' || action === 'down') {
      const direction = action === 'up' ? -1 : 1;
      this.focus.move(direction);
      while (this.touchGroup?.contains(this.focus.current) && !this.touchGroup.offsetParent) this.focus.move(direction);
    }
    if (action === 'left' || action === 'right') this.adjustments.get(this.focus.current)?.(action === 'left' ? -1 : 1);
    if (action === 'confirm') this.focus.confirm();
  }

  unmount() {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.focus?.dispose();
    this.focus = undefined;
    this.touchGroup = undefined;
    this.refreshSteerMode = undefined;
    this.adjustments.clear();
    this.root?.remove();
    this.root = undefined;
  }
}
