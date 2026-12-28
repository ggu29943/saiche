import { formatLap } from '@/game/formatTime';
import type { RaceController } from '@/game/raceController';
import { button, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { S } from '../strings';
import type { Screen } from './screen';

/** 联机暂停页需要的房间状态。 */
export interface OnlinePause { host: boolean; frozen: boolean; resumeIn: number | null }
type Choice = 'racing' | 'countdown' | 'settings' | 'results' | 'quit' | 'resumeAll';

export class PauseScreen implements Screen {
  readonly id = 'paused';
  private root?: HTMLElement;
  private focus?: FocusList;
  private note?: HTMLElement;
  /** 当前显示的联机状态（变了就重建按钮）。 */
  private mode = '';

  constructor(private readonly race: () => RaceController | undefined,
    private readonly choose: (screen: Choice) => void,
    private readonly online: () => OnlinePause | undefined = () => undefined) {}

  mount(parent: HTMLElement) {
    const timer = this.race()?.timer;
    const best = timer?.fastestValidLap;
    const online = this.online();
    this.note = h('p', { class: 'pause-summary' });
    this.root = h('main', { class: 'menu-stage menu-dialog pause-screen', 'aria-labelledby': 'pause-title' }, [
      h('section', { class: 'pause-menu' }, [
        h('header', { class: 'race-menu-header' }, [h('h1', { id: 'pause-title' }, [this.title(online)]), stripes()]),
        h('nav', { class: 'pause-actions', 'aria-labelledby': 'pause-title' }),
        online ? this.note : h('p', { class: 'pause-summary num' }, [S.pause.summary(timer?.laps.length ?? 0, best ? formatLap(best.timeMs) : S.empty)]),
      ]),
    ]);
    const track = this.race()?.track;
    if (track?.data.endless) {
      const summary = this.root.querySelector('.pause-summary')!;
      summary.textContent = '已行驶 '+(Math.abs(timer?.lapDist ?? 0)/1000).toFixed(2)+' km';
      const label = h('label',{class:'endless-time'},['时间 ']);
      const input = h('input',{type:'range',min:0,max:24,step:.25,'aria-label':'地图时间'});
      input.value=String(track.timeOfDay);
      const value=h('span',{class:'num'});
      const refresh=()=>{ const minutes=Math.round(Number(input.value)*60)%1440; value.textContent=String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0'); };
      input.addEventListener('input',()=>{track.timeOfDay=Number(input.value); refresh();});
      input.addEventListener('keydown',event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight')event.stopPropagation();});
      label.append(input,value); summary.after(label); refresh();
    }
    parent.append(this.root);
    this.mode = '';
    this.refresh();
    window.addEventListener('keydown', this.resumeKey);
  }

  private actions(online: OnlinePause | undefined): (readonly [string, Choice])[] {
    if (!online) return [[S.pause.resume, 'racing'], [S.pause.restart, 'countdown'], [S.pause.settings, 'settings'], [S.pause.end, 'results']];
    // 房主暂停中：只有房主能点继续（倒数开始后就只剩退出）。没暂停时比赛照常进行。
    if (online.frozen) return online.host && online.resumeIn === null ? [[S.online.resumeAll, 'resumeAll'], [S.online.quit, 'quit']] : [[S.online.quit, 'quit']];
    return [[S.online.back, 'racing'], [S.online.quit, 'quit']];
  }

  /** 每帧调用：联机状态变了就换按钮，倒数时更新秒数。 */
  refresh() {
    if (!this.root) return;
    const online = this.online();
    const mode = online ? `${online.host}${online.frozen}${online.resumeIn !== null}` : 'solo';
    if (online && this.note) {
      const note = online.resumeIn !== null ? S.online.resumeIn(Math.ceil(online.resumeIn / 1000))
        : online.frozen ? (online.host ? '' : S.online.waitHost) : online.host ? S.online.pausing : S.online.stillRacing;
      if (this.note.textContent !== note) this.note.textContent = note;
      const title = this.root.querySelector('#pause-title')!;
      const heading = this.title(online);
      if (title.textContent !== heading) title.textContent = heading;
    }
    if (mode === this.mode) return;
    this.mode = mode;
    const choices = this.actions(online).map(([label, screen]) => button(label, () => this.choose(screen), 'main-menu-button pause-choice'));
    this.root.querySelector('.pause-actions')!.replaceChildren(...choices);
    this.focus?.dispose();
    this.focus = new FocusList(choices);
    this.focus.focus(0);
  }

  private title(online: OnlinePause | undefined) {
    return online?.frozen ? (online.host ? S.online.hostPaused : S.online.roomPaused) : S.pause.title;
  }

  /** 房主暂停中不能用 P / 返回键自己回到比赛。 */
  private get canResume() { return !this.online()?.frozen; }

  private resumeKey = (event: KeyboardEvent) => {
    if (event.code === 'KeyP' && this.canResume && !this.root?.closest('[inert]') && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      this.choose('racing');
    }
  };

  onAction(action: MenuAction) {
    if (action === 'up' || action === 'down') this.focus?.move(action === 'up' ? -1 : 1);
    if (action === 'confirm') this.focus?.confirm();
    if (action === 'back' && this.canResume) this.choose('racing');
  }

  unmount() {
    window.removeEventListener('keydown', this.resumeKey);
    this.focus?.dispose();
    this.focus = undefined;
    this.root?.remove();
    this.root = undefined;
    this.note = undefined;
  }
}
