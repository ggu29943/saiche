// 启动时标题页要等的后台准备。三样都就绪后才开放「开始」，之后进主菜单、选车都不必再现场构建。
export type StartupStep = 'backdrop' | 'valley' | 'showroom';

// 规格未指定：按各步在手机上的大致耗时分配进度权重（标题背景最重）。
const WEIGHTS: Record<StartupStep, number> = { backdrop: .5, valley: .3, showroom: .2 };

export class StartupProgress {
  private readonly done = new Set<StartupStep>();
  private readonly listeners = new Set<() => void>();
  private forced = false;

  get ready() { return this.forced || this.done.size === Object.keys(WEIGHTS).length; }

  /** 0–1，只随真实完成的步骤增长。 */
  get value() {
    if (this.ready) return 1;
    let sum = 0;
    for (const step of this.done) sum += WEIGHTS[step];
    return sum;
  }

  mark(step: StartupStep) {
    if (this.done.has(step)) return;
    this.done.add(step);
    this.emit();
  }

  /** 准备失败或超时也不能把玩家挡在标题页：直接放行，之后按需现场构建。 */
  finish() {
    if (this.ready) return;
    this.forced = true;
    this.emit();
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit() {
    for (const listener of [...this.listeners]) listener();
  }
}
