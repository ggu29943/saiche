import { APP_VERSION, dismiss, releaseName, updateKind, type UpdateInfo } from '@/platform/update';
import { h } from './dom';
import { updateStrings as copy } from './strings';

/** 只有 z 变时说「新的补丁」，x 或 y 变时说「新版本 vX.Y」。 */
export function updateText(version: string, current = APP_VERSION) {
  return updateKind(version, current) === 'patch' ? copy.patch : copy.release(releaseName(version));
}

/** 标题页和主菜单右上角的新版本提示。下载链接在 APK 里由 Capacitor 交给系统浏览器打开。 */
export class UpdateNotice {
  private readonly text = h('span', { class: 'update-text' });
  private readonly link = h('a', { class: 'update-download', target: '_blank', rel: 'noopener' }, [copy.download]);
  private readonly close = h('button', { class: 'update-close', type: 'button', 'aria-label': copy.close }, ['×']);
  private info?: UpdateInfo;
  readonly element = h('aside', { class: 'update-notice', role: 'status', hidden: true }, [
    h('div', { class: 'unskew update-body' }, [this.text, this.link, this.close]),
  ]);

  constructor() {
    this.close.onclick = () => {
      if (this.info) dismiss(this.info.version);
      this.element.hidden = true;
    };
  }

  show(info: UpdateInfo) {
    this.info = info;
    this.text.textContent = updateText(info.version);
    this.link.setAttribute('href', info.url);
    this.element.hidden = false;
  }
}
