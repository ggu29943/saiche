import type { TouchControl } from '@/input/touch';
import { clamp } from '@/math/scalar';
import { button } from './components';
import { h } from './dom';
import { applyHudLayout, touchHudPlaceholder } from './hud';
import { S, touchEditorStrings as copy } from './strings';
import {
  HUD_PANELS, TOUCH_GRID, TOUCH_IDS, TOUCH_OPACITY, TOUCH_SCALE, anchorTouchBox, defaultTouchLayout, isHudPanel,
  mirrorTouchLayout, resizeTouchBox, saveTouchLayout, snapTouchBox, touchBox, touchBoxesOverlap,
  type HudPanel, type HudPlacement, type ResizeCorner, type TouchBox, type TouchLayout, type TouchViewport,
} from './touchLayout';
import { TouchPads, placeTouchBox } from './touchPads';

type RangeField = 'scale' | 'opacity';
type Preview = { box: TouchBox; scale: number };
/** 编辑器里可选中的对象：触屏按键，或者只能调大小的圈速框、速度表。 */
type Selection = TouchControl | HudPanel;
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
  private readonly panel = h('section', { class: 'touch-properties', hidden: true }, [
    h('div', { class: 'unskew' }, [
      h('header', {}, [this.name, h('span', {}, [copy.selected])]),
      this.scale.row, this.opacity.row,
    ]),
  ]);
  private readonly done = button(copy.done, () => this.finish(), 'touch-editor-button touch-editor-done');
  readonly element = h('div', {
    class: 'touch-editor', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'touch-editor-title', hidden: true,
  });
  private layout = defaultTouchLayout();
  private selected?: Selection;
  private drag?: PointerEdit;
  // 拖动圈速框或速度表（1.2.0）。start 为按下时的位置，dx/dy 为按下时已保存的偏移。
  private hudDrag?: {
    id: HudPanel; pointer: number; x: number; y: number; start: TouchBox; dx: number; dy: number; moved: boolean;
    preview?: { dx: number; dy: number; overlap: boolean };
  };
  private sizeEdit?: { id: Selection; scale: number; overlap: boolean };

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
        if (this.selected && !isHudPanel(this.selected)) this.beginDrag(event, this.selected, corner, { x, y });
      };
      this.corners.push(corner);
    }
    for (const id of HUD_PANELS) {
      // 圈速框和速度表：点一下选中，按住拖动可移动（松手吸附网格，重叠或出界时退回）。
      const panel = this.hud.panels[id];
      panel.onpointerdown = event => {
        if (this.drag || this.hudDrag || this.sizeEdit || event.button !== 0) return;
        this.select(id);
        this.draw();
        const { dx, dy } = this.layout.hud[id];
        this.hudDrag = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY, start: layoutBox(panel), dx, dy, moved: false };
        if (event.isTrusted) panel.setPointerCapture(event.pointerId);
        event.preventDefault();
      };
    }
    this.element.style.setProperty('--touch-grid', TOUCH_GRID + 'px');
    this.element.append(toolbar, this.hud.element, this.pads.element, this.ghost, ...this.outlines.values(), this.label, this.panel);
    this.element.addEventListener('pointermove', this.moveDrag);
    this.element.addEventListener('pointerup', event => {
      if (event.pointerId === this.hudDrag?.pointer) {
        this.moveHud(event);
        this.endHudDrag(true);
        return;
      }
      if (event.pointerId !== this.drag?.pointer) return;
      this.moveDrag(event);
      this.endDrag(true);
    });
    const cancel = (event: PointerEvent) => {
      if (event.pointerId === this.drag?.pointer) this.endDrag(false);
      if (event.pointerId === this.hudDrag?.pointer) this.endHudDrag(false);
    };
    this.element.addEventListener('pointercancel', cancel);
    this.element.addEventListener('lostpointercapture', cancel);
    window.addEventListener('resize', () => {
      if (!this.isOpen) return;
      this.endDrag(false);
      this.endHudDrag(false);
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

  private range(field: RangeField, min: number, max: number) {
    const id = 'touch-editor-' + field;
    const input = h('input', { id, class: 'touch-editor-range', type: 'range', min: min * 100, max: max * 100, step: 1 });
    const value = h('output', { class: 'num', for: id });
    input.addEventListener('input', () => {
      if (!this.selected || this.drag) return;
      const next = input.valueAsNumber / 100;
      if (field === 'scale') {
        const id = this.selected;
        this.sizeEdit = { id, scale: next, overlap: this.previewScale(id, next) };
      } else if (!isHudPanel(this.selected)) {
        this.setPlacement(this.selected, { opacity: next });
        if (this.sizeEdit) this.previewScale(this.sizeEdit.id, this.sizeEdit.scale);
        else this.draw();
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

  /** 选中项的描边元素：按键用独立的描边层，圈速框和速度表直接用占位框本身。 */
  private frame(id: Selection) {
    return isHudPanel(id) ? this.hud.panels[id] : this.outlines.get(id);
  }

  private select(id: Selection | undefined) {
    if (this.selected === id) return;
    if (this.selected) this.frame(this.selected)?.classList.remove('selected', 'overlap');
    this.selected = id;
    if (id) this.frame(id)?.classList.add('selected');
    // 四角缩放把手只给按键；圈速框和速度表用「大小」滑条调整。
    if (id && !isHudPanel(id)) this.outlines.get(id)?.append(...this.corners);
    else for (const corner of this.corners) corner.remove();
    this.opacity.row.hidden = Boolean(id && isHudPanel(id));
  }

  private setPlacement(id: TouchControl, update: Partial<TouchLayout['controls'][TouchControl]>) {
    const controls = { ...this.layout.controls, [id]: { ...this.layout.controls[id], ...update } };
    this.layout = { ...this.layout, controls };
  }

  private setHud(id: HudPanel, update: Partial<HudPlacement>) {
    this.layout = { ...this.layout, hud: { ...this.layout.hud, [id]: { ...this.layout.hud[id], ...update } } };
  }

  private previewScale(id: Selection, scale: number) {
    const viewport = this.pads.viewport();
    if (isHudPanel(id)) return this.showHudPreview(id, scale, viewport);
    const box = touchBox(id, { ...this.layout.controls[id], scale }, viewport);
    return this.showPreview(id, { box, scale }, viewport);
  }

  private showHudPreview(id: HudPanel, scale: number, viewport: TouchViewport) {
    this.hud.element.style.setProperty(`--hud-${id}-k`, String(scale));
    return this.hudOverlap(id, viewport, scale);
  }

  /** 按当前预览量出面板实际位置：压到按键、另一块面板或超出安全区都算重叠。 */
  private hudOverlap(id: HudPanel, viewport: TouchViewport, scale: number) {
    const box = layoutBox(this.hud.panels[id]);
    const { insets } = viewport;
    const outside = box.left < (insets?.left ?? 0) - .5 || box.top < (insets?.top ?? 0) - .5 ||
      box.left + box.width > viewport.width - (insets?.right ?? 0) + .5 ||
      box.top + box.height > viewport.height - (insets?.bottom ?? 0) + .5;
    const overlap = outside || TOUCH_IDS.some(control => touchBoxesOverlap(box, layoutBox(this.pads.controls[control]))) ||
      HUD_PANELS.some(other => other !== id && touchBoxesOverlap(box, layoutBox(this.hud.panels[other])));
    this.drawSelection(id, box, viewport, scale, overlap);
    return overlap;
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

  private moveHud(event: PointerEvent) {
    const drag = this.hudDrag;
    if (!drag || event.pointerId !== drag.pointer) return;
    const mx = event.clientX - drag.x, my = event.clientY - drag.y;
    // 4 px 以内算点按：只选中，不移动。
    if (!drag.moved && Math.hypot(mx, my) < 4) return;
    drag.moved = true;
    const viewport = this.pads.viewport();
    const box = snapTouchBox({ ...drag.start, left: drag.start.left + mx, top: drag.start.top + my }, viewport);
    const dx = drag.dx + box.left - drag.start.left, dy = drag.dy + box.top - drag.start.top;
    this.ghost.hidden = false;
    placeTouchBox(this.ghost, drag.start);
    this.hud.element.style.setProperty(`--hud-${drag.id}-x`, dx + 'px');
    this.hud.element.style.setProperty(`--hud-${drag.id}-y`, dy + 'px');
    drag.preview = { dx, dy, overlap: this.hudOverlap(drag.id, viewport, this.layout.hud[drag.id].scale) };
  }

  private endHudDrag(save: boolean) {
    const drag = this.hudDrag;
    if (!drag) return;
    this.hudDrag = undefined;
    this.ghost.hidden = true;
    const panel = this.hud.panels[drag.id];
    if (panel.hasPointerCapture(drag.pointer)) panel.releasePointerCapture(drag.pointer);
    if (save && drag.preview && !drag.preview.overlap) {
      this.setHud(drag.id, { dx: drag.preview.dx, dy: drag.preview.dy });
      this.save();
    }
    this.draw();
  }

  private moveDrag = (event: PointerEvent) => {
    if (event.pointerId === this.hudDrag?.pointer) { this.moveHud(event); return; }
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
      if (isHudPanel(edit.id)) this.setHud(edit.id, { scale: edit.scale });
      else this.setPlacement(edit.id, { scale: edit.scale });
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
    // 占位框按布局里的 HUD 大小排版，按键的重叠检测才和比赛中一致；也会撤销未提交的预览。
    applyHudLayout(this.hud.element, this.layout.hud);
    for (const id of TOUCH_IDS) {
      const placement = this.layout.controls[id];
      const box = touchBox(id, placement, viewport);
      placeTouchBox(this.outlines.get(id)!, box);
      if (id === this.selected) this.drawSelection(id, box, viewport, placement.scale);
    }
    if (this.selected && isHudPanel(this.selected)) {
      this.drawSelection(this.selected, layoutBox(this.hud.panels[this.selected]), viewport, this.layout.hud[this.selected].scale);
    }
    this.panel.hidden = this.label.hidden = !this.selected;
  }

  private drawSelection(id: Selection, box: TouchBox, viewport: TouchViewport, scale: number, overlap = false) {
    this.panel.hidden = this.label.hidden = false;
    const name = isHudPanel(id) ? copy[id] : id === 'steer' && this.layout.steerMode === 'buttons' ? S.touch.steerKeys : S.touch[id];
    this.name.textContent = name;
    this.frame(id)?.classList.toggle('overlap', overlap);
    this.label.classList.toggle('overlap', overlap);
    this.labelText.textContent = overlap ? copy.overlap : copy.label(name, Math.round(scale * 100));
    this.label.style.left = box.left + 6 + 'px';
    // 规格未指定：上方放不下（如贴着屏幕顶边的圈速框、工具钮）时，标签改放到下方。
    const above = box.top - 7 - this.label.offsetHeight;
    this.label.style.top = (above >= (viewport.insets?.top ?? 0) ? above : box.top + box.height + 7) + 'px';
    this.scale.set(scale);
    if (!isHudPanel(id)) this.opacity.set(this.layout.controls[id].opacity);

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
