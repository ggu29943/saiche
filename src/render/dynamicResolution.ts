// 规格未指定：中画质触屏驾驶的目标是 30 FPS。以画质设定的像素比为上限，
// 每秒至多降一档，连续四个窗口有足够余量才升一档，避免来回重建渲染目标。
const scales = [1, .85, .72, .60] as const;

export class DynamicResolution {
  private level = 0;
  private previous?: number;
  private elapsed = 0;
  private slowest = 0;
  private frames = 0;
  private fastWindows = 0;

  get scale() { return scales[this.level]; }

  reset() {
    this.level = 0;
    this.suspend();
  }

  suspend() {
    this.previous = undefined;
    this.fastWindows = 0;
    this.clearWindow();
  }

  private clearWindow() {
    this.elapsed = this.slowest = this.frames = 0;
  }

  /** 仅在准备提交新的 3D 帧时采样。返回 true 时，在绘制该帧前更新缓冲区尺寸。 */
  sample(now: number): boolean {
    const interval = now - (this.previous ?? now);
    if (interval > 500 || interval < 0) this.suspend();
    this.previous = now;
    if (interval <= 0 || interval > 500) return false;

    this.elapsed += interval;
    this.slowest = Math.max(this.slowest, interval);
    this.frames++;
    if (this.elapsed < 1000 || this.frames < 8) return false;

    // 忽略单次卡顿，避免一次加载或切换视角就把画面变糊。
    const mean = (this.elapsed - this.slowest) / (this.frames - 1);
    this.clearWindow();
    const before = this.level;
    this.fastWindows = mean < 24 ? this.fastWindows + 1 : 0;
    if (mean > 35 && this.level < scales.length - 1) this.level++;
    else if (this.fastWindows >= 4 && this.level > 0) this.level--;
    if (this.level === before) return false;
    this.suspend();
    return true;
  }
}
