import type { TouchControl } from '@/input/touch';
import { clamp } from '@/math/scalar';
import { button } from './components';
import { h } from './dom';
import { touchHudPlaceholder } from './hud';
import { S, touchEditorStrings as copy } from './strings';
import {
  TOUCH_GRID, TOUCH_IDS, TOUCH_OPACITY, TOUCH_SCALE, anchorTouchBox, defaultTouchLayout, mirrorTouchLayout,
  resizeTouchBox, saveTouchLayout, snapTouchBox, touchBox, touchBoxesOverlap,
  type ResizeCorner, type SteerMode, type TouchBox, type TouchLayout, type TouchViewport,
} from './touchLayout';
import { TouchPads, placeTouchBox } from './touchPads';

type RangeField = 'scale' | 'opacity';
type Preview = { box: TouchBox; scale: number };
interface PointerEdit {
  id: TouchControl;
  pointer: number;
  target: HTMLElement;
  x: number;
  y: number;
  start: TouchBox;
  viewport: TouchViewport;
  corner?: ResizeCorner;
  preview?: Preview & { overlap: boolean };
}

function layoutBox(element: HTMLElement): TouchBox {
  return { left: element.offsetLeft, top: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight };
}

export class TouchEditor {
  private readonly pads = new TouchPads();
  private readonly hud = touchHudPlaceholder();
  private readonly outlines = new Map<TouchControl, HTMLElement>();
  private readonly corners: HTMLElement[] = [];
  private readonly ghost = h('div', { class: 'touch-editor-ghost', hidden: true, 'aria-hidden': 'true' });
  private readonly labelText = h('span', { class: 'unskew' });
  private readonly label = h('div', { class: 'touch-editor-label', hidden: true }, [this.labelText]);
  private readonly name = h('b');
  private readonly scale = this.range('scale', TOUCH_SCALE.min, TOUCH_SCALE.max);
  private readonly opacity = this.range('opacity', TOUCH_OPACITY.min, TOUCH_OPACITY.max);
  private readonly modeButtons = (['bar', 'buttons'] as const).map(mode =>
    button(copy[mode], () => this.changeMode(mode), 'touch-editor-button'));
  private readonly modes = h('div', { class: 'touch-editor-modes' }, [h('span', {}, [copy.steerMode]), ...this.modeButtons]);
  private readonly panel = h('section', { class: 'touch-properties', hidden: true }, [
    h('div', { class: 'unskew' }, [
      h('header', {}, [this.name, h('span', {}, [copy.selected])]),
      this.scale.row, this.opacity.row, this.modes,
    ]),
  ]);
  private readonly done = button(copy.done, () => this.finish(), 'touch-editor-button touch-editor-done');
  readonly element = h('div', {
    class: 'touch-editor', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'touch-editor-title', hidden: true,
  });
  private layout = defaultTouchLayout();
  private selected?: TouchControl;
  private drag?: PointerEdit;
  private sizeEdit?: { id: TouchControl; scale: number; overlap: boolean };

  constructor(private readonly apply: (layout: TouchLayout) => void, private readonly dismiss: () => void) {
    const toolbar = h('header', { class: 'touch-editor-toolbar' }, [
      h('h2', { id: 'touch-editor-title' }, [copy.title]), h('span', { class: 'touch-editor-hint' }, [copy.hint]),
      h('div', { class: 'touch-editor-actions' }, [
        button(copy.reset, () => this.replaceLayout(defaultTouchLayout()), 'touch-editor-button'),
        button(copy.mirror, () => this.replaceLayout(mirrorTouchLayout(this.layout)), 'touch-editor-button'),
        this.done,
      ]),
    ]);
    for (const id of TOUCH_IDS) {
      this.pads.controls[id].onpointerdown = event => this.beginDrag(event, id, this.pads.controls[id]);
      this.outlines.set(id, h('div', { class: 'touch-editor-outline', 'aria-hidden': 'true' }));
    }
    for (const x of [-1, 1] as const) for (const y of [-1, 1] as const) {
      const corner = h('div', {
        class: `touch-editor-grip ${x < 0 ? 'left' : 'right'} ${y < 0 ? 'top' : 'bottom'}`, 'aria-hidden': 'true',
      });
      corner.onpointerdown = event => {
        if (this.selected) this.beginDrag(event, this.selected, corner, { x, y });
      };
      this.corners.push(corner);
    }
    this.element.style.setProperty('--touch-grid', TOUCH_GRID + 'px');
    this.element.append(toolbar, this.hud.element, this.pads.element, this.ghost, ...this.outlines.values(), this.label, this.panel);
    this.element.addEventListener('pointermove', this.moveDrag);
    this.element.addEventListener('pointerup', event => {
      if (event.pointerId !== this.drag?.pointer) return;
      this.moveDrag(event);
      this.endDrag(true);
    });
    const cancel = (event: PointerEvent) => {
      if (event.pointerId === this.drag?.pointer) this.endDrag(false);
    };
    this.element.addEventListener('pointercancel', cancel);
    this.element.addEventListener('lostpointercapture', cancel);
    window.addEventListener('resize', () => {
      if (!this.isOpen) return;
      this.endDrag(false);
      this.endSizeEdit(false);
      this.draw();
    });
  }

  get isOpen() { return !this.element.hidden; }

  open(layout: TouchLayout) {
    this.layout = layout;
    this.select(undefined);
    this.element.hidden = false;
    this.draw();
    this.done.focus({ preventScroll: true });
  }

  close() {
    this.endDrag(false);
    this.endSizeEdit(false);
    this.element.hidden = true;
  }

  finish() {
    this.endDrag(true);
    this.endSizeEdit(true);
    this.save();
    this.dismiss();
  }

  private save() {
    saveTouchLayout(this.layout);
    this.apply(this.layout);
  }

  private replaceLayout(layout: TouchLayout) {
    this.endDrag(false);
    this.endSizeEdit(false);
    this.layout = layout;
    this.save();
    this.draw();
  }

  private changeMode(steerMode: SteerMode) {
    this.replaceLayout({ ...this.layout, steerMode });
  }

  private range(field: RangeField, min: number, max: number) {
    const id = 'touch-editor-' + field;
    const input = h('input', { id, class: 'touch-editor-range', type: 'range', min: min * 100, max: max * 100, step: 1 });
    const value = h('output', { class: 'num', for: id });
    input.addEventListener('input', () => {
      if (!this.selected || this.drag) return;
      const next = input.valueAsNumber / 100;
      if (field === 'scale') {
        const id = this.selected, viewport = this.pads.viewport();
        const box = touchBox(id, { ...this.layout.controls[id], scale: next }, viewport);
        this.sizeEdit = { id, scale: next, overlap: this.showPreview(id, { box, scale: next }, viewport) };
      } else {
        this.setPlacement(this.selected, { opacity: next });
        if (this.sizeEdit) {
          const { id, scale } = this.sizeEdit, viewport = this.pads.viewport();
          const box = touchBox(id, { ...this.layout.controls[id], scale }, viewport);
          this.showPreview(id, { box, scale }, viewport);
        } else this.draw();
      }
    });
    input.addEventListener('change', () => {
      if (field === 'scale') this.endSizeEdit(true);
      else this.save();
    });
    if (field === 'scale') input.addEventListener('pointercancel', () => this.endSizeEdit(false));
    const row = h('div', { class: 'touch-editor-range-row' }, [h('label', { for: id }, [copy[field]]), input, value]);
    return {
      row,
      set(next: number) {
        const percent = Math.round(next * 100);
        input.value = String(percent);
        input.style.setProperty('--level', (next - min) * 100 / (max - min) + '%');
        value.textContent = percent + '%';
      },
    };
  }

  private select(id: TouchControl | undefined) {
    if (this.selected === id) return;
    if (this.selected) this.outlines.get(this.selected)?.classList.remove('selected');
    this.selected = id;
    const outline = id ? this.outlines.get(id) : undefined;
    if (outline) {
      outline.classList.add('selected');
      outline.append(...this.corners);
    } else {
      for (const corner of this.corners) corner.remove();
    }
  }

  private setPlacement(id: TouchControl, update: Partial<TouchLayout['controls'][TouchControl]>) {
    const controls = { ...this.layout.controls, [id]: { ...this.layout.controls[id], ...update } };
    this.layout = { ...this.layout, controls };
  }

  private beginDrag(event: PointerEvent, id: TouchControl, target: HTMLElement, corner?: ResizeCorner) {
    if (this.drag || this.sizeEdit || event.button !== 0) return;
    const viewport = this.pads.viewport();
    this.select(id);
    this.draw();
    this.drag = {
      id, target, pointer: event.pointerId, x: event.clientX, y: event.clientY, viewport, corner,
      start: touchBox(id, this.layout.controls[id], viewport),
    };
    if (event.isTrusted) target.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  private moveDrag = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointer) return;
    const { id, viewport, start, corner } = drag;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (dx === 0 && dy === 0 && !drag.preview) return;
    const { scale } = this.layout.controls[id];
    const preview = corner ? resizeTouchBox(id, start, viewport, corner, dx, dy) : {
      box: snapTouchBox({ ...start, left: start.left + dx, top: start.top + dy }, viewport), scale,
    };
    this.ghost.hidden = false;
    placeTouchBox(this.ghost, start);
    drag.preview = { ...preview, overlap: this.showPreview(id, preview, viewport) };
  };

  private showPreview(id: TouchControl, preview: Preview, viewport: TouchViewport) {
    const { box, scale } = preview;
    this.pads.place(id, box, scale, this.layout.controls[id].opacity);
    placeTouchBox(this.outlines.get(id)!, box);
    const actual = layoutBox(this.pads.controls[id]);
    const overlap = TOUCH_IDS.some(other => other !== id && touchBoxesOverlap(actual, layoutBox(this.pads.controls[other]))) ||
      this.hud.boxes.some(element => touchBoxesOverlap(actual, layoutBox(element)));
    this.drawSelection(id, box, viewport, scale, overlap);
    return overlap;
  }

  private endSizeEdit(commit: boolean) {
    const edit = this.sizeEdit;
    if (!edit) return;
    this.sizeEdit = undefined;
    if (commit && !edit.overlap) {
      this.setPlacement(edit.id, { scale: edit.scale });
      this.save();
    }
    this.draw();
  }

  private endDrag(save: boolean) {
    const drag = this.drag;
    if (!drag) return;
    this.drag = undefined;
    this.ghost.hidden = true;
    if (drag.target.hasPointerCapture(drag.pointer)) drag.target.releasePointerCapture(drag.pointer);
    if (save && drag.preview && !drag.preview.overlap) {
      const { box, scale } = drag.preview;
      this.setPlacement(drag.id, anchorTouchBox(box, drag.viewport, scale, this.layout.controls[drag.id].opacity));
      this.save();
    }
    this.draw();
  }

  private draw() {
    const viewport = this.pads.viewport();
    this.pads.layout(this.layout, viewport);
    for (const id of TOUCH_IDS) {
      const placement = this.layout.controls[id];
      const box = touchBox(id, placement, viewport);
      placeTouchBox(this.outlines.get(id)!, box);
      if (id === this.selected) this.drawSelection(id, box, viewport, placement.scale);
    }
    this.panel.hidden = this.label.hidden = !this.selected;
  }

  private drawSelection(id: TouchControl, box: TouchBox, viewport: TouchViewport, scale: number, overlap = false) {
    this.panel.hidden = this.label.hidden = false;
    const name = S.touch[id];
    this.name.textContent = name;
    this.outlines.get(id)?.classList.toggle('overlap', overlap);
    this.label.classList.toggle('overlap', overlap);
    this.labelText.textContent = overlap ? copy.overlap : copy.label(name, Math.round(scale * 100));
    this.label.style.left = box.left + 6 + 'px';
    this.label.style.top = box.top - 7 - this.label.offsetHeight + 'px';
    this.scale.set(scale);
    this.opacity.set(this.layout.controls[id].opacity);
    this.modes.hidden = id !== 'steer';
    this.modeButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(this.layout.steerMode === (i === 0 ? 'bar' : 'buttons'))));

    const { offsetWidth: width, offsetHeight: height } = this.panel;
    let left = (viewport.width - width) / 2;
    const top = (viewport.height - height) / 2;
    if (touchBoxesOverlap(box, { left, top, width, height })) {
      // 规格未指定：另一半屏幕的居中位置仍重叠时，沿水平方向留出 12 px。
      const onLeft = box.left + box.width / 2 < viewport.width / 2;
      left = onLeft
        ? Math.max(viewport.width * .75 - width / 2, box.left + box.width + 12)
        : Math.min(viewport.width * .25 - width / 2, box.left - width - 12);
    }
    const { insets } = viewport;
    this.panel.style.left = clamp(left, insets?.left ?? 0, viewport.width - width - (insets?.right ?? 0)) + 'px';
    this.panel.style.top = clamp(top, insets?.top ?? 0, viewport.height - height - (insets?.bottom ?? 0)) + 'px';
  }
}
