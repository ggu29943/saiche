/** Canvas-only orbit gesture. Touch pedals/menus are separate hit targets and
 * never enter this handler. Pointer capture allows a drag to finish outside
 * the canvas without claiming any other finger or keyboard input. */
export class OrbitPointer {
  private pointer: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private pointerType = '';
  private readonly previousTouchAction: string;
  constructor(private readonly canvas: HTMLCanvasElement, private readonly active: () => boolean,
    private readonly drag: (dx: number, dy: number) => void) {
    this.previousTouchAction = canvas.style.touchAction;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this.down);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerup', this.up);
    canvas.addEventListener('pointercancel', this.up);
    canvas.addEventListener('lostpointercapture', this.up);
    window.addEventListener('blur', this.cancel);
    window.addEventListener('touchend', this.lastTouch, {capture:true, passive:true});
    window.addEventListener('touchcancel', this.lastTouch, {capture:true, passive:true});
  }
  private down = (event: PointerEvent) => {
    if (this.pointer !== null || !this.active() || (event.pointerType === 'mouse' && event.button !== 0)) return;
    this.pointer = event.pointerId;
    this.pointerType = event.pointerType;
    this.lastX = event.clientX; this.lastY = event.clientY;
    if (event.isTrusted) {
      try { this.canvas.setPointerCapture(event.pointerId); } catch { /* canceled before capture */ }
    }
    event.preventDefault();
  };
  private move = (event: PointerEvent) => {
    if (this.pointer !== event.pointerId) return;
    if (!this.active()) { this.cancel(); return; }
    this.drag(event.clientX - this.lastX, event.clientY - this.lastY);
    this.lastX = event.clientX; this.lastY = event.clientY;
    event.preventDefault();
  };
  private up = (event: PointerEvent) => {
    if (event.pointerId === this.pointer) this.cancel();
  };
  // Safari can omit the last pointerup; do not leave an invisible captured gesture.
  private lastTouch = (event: TouchEvent) => {
    if (this.pointerType === 'touch' && event.touches.length === 0) this.cancel();
  };
  cancel = () => {
    const id = this.pointer;
    this.pointer = null; this.pointerType = '';
    if (id !== null && this.canvas.hasPointerCapture(id)) {
      try { this.canvas.releasePointerCapture(id); } catch { /* already released */ }
    }
  };
  dispose() {
    this.cancel();
    this.canvas.removeEventListener('pointerdown', this.down);
    this.canvas.removeEventListener('pointermove', this.move);
    this.canvas.removeEventListener('pointerup', this.up);
    this.canvas.removeEventListener('pointercancel', this.up);
    this.canvas.removeEventListener('lostpointercapture', this.up);
    window.removeEventListener('blur', this.cancel);
    window.removeEventListener('touchend', this.lastTouch, true);
    window.removeEventListener('touchcancel', this.lastTouch, true);
    this.canvas.style.touchAction = this.previousTouchAction;
  }
}
