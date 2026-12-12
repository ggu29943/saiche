// A prepared menu scene has one owner. Entering early joins the background load.
export class MenuPreload<T extends { dispose(): void }> {
  private entry?: { controller: AbortController; promise: Promise<T>; loading: Promise<T> };

  constructor(private readonly load: (signal: AbortSignal) => Promise<T>) {}

  get(): Promise<T> {
    if (!this.entry) {
      const controller = new AbortController();
      const loading = this.load(controller.signal);
      const cancelled = new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true });
      });
      const promise = Promise.race([loading, cancelled]).catch(error => {
        if (this.entry?.controller === controller) this.entry = undefined;
        throw error;
      });
      this.entry = { controller, promise, loading };
    }
    return this.entry.promise;
  }

  async take() {
    const pending = this.get();
    const result = await pending;
    if (this.entry?.promise !== pending) throw new DOMException('Menu preload cancelled', 'AbortError');
    this.entry = undefined;
    return result;
  }

  cancel() {
    const entry = this.entry;
    if (!entry) return;
    this.entry = undefined;
    entry.controller.abort();
    void entry.loading.then(value => value.dispose(), () => {});
  }
}

// 规格未指定：触屏网页版优先下载两张菜单的首帧素材，本地 APK 不走网络调度。
export function streamMenuAssets() {
  return import.meta.env.MODE !== 'android' && matchMedia('(pointer: coarse)').matches;
}

export function menuIdle(work: () => void) {
  requestAnimationFrame(() => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(work, { timeout: 250 });
    else window.setTimeout(work);
  });
}
