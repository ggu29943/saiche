import { dismiss, type UpdateInfo } from '@/platform/update';
import { h } from './dom';
import { updateStrings as copy } from './strings';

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
    this.text.textContent = copy.available(info.version);
    this.link.setAttribute('href', info.url);
    this.element.hidden = false;
  }
}
