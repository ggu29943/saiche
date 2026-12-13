import { CARS, TRACKS } from '@/data';
import { playerColor } from '@/game/playerColors';
import type { OnlineSession } from '@/game/onlineSession';
import { LAP_CHOICES, TRACKS as TRACK_IDS, type LapCount, type TrackId } from '@/net/protocol';
import { button, keyHint, panel, segments, stripes } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { menuStrings, S } from '../strings';
import type { Screen } from './screen';

const copy = S.online;
type Direction = -1 | 1;

// 房间页：房间码、玩家列表、房主设置赛道、圈数和碰撞、选车、准备、开始比赛、离开。
export class RoomScreen implements Screen {
  readonly id = 'room';
  private root?: HTMLElement;
  private body?: HTMLElement;
  private status?: HTMLElement;
  private focus?: FocusList;
  private focusKey?: string;
  private unsubscribe?: () => void;
  private readonly adjustments = new Map<HTMLElement, (direction: Direction) => void>();

  constructor(private readonly session: () => OnlineSession | undefined,
    private readonly pickCar: () => void, private readonly leave: () => void) {}

  mount(parent: HTMLElement) {
    this.status = h('p', { class: 'ghosts-status', role: 'status', 'aria-live': 'polite' });
    this.body = h('div', { class: 'panel-scroll room-body' });
    this.root = h('main', { class: 'menu-stage menu-dialog settings-screen room-screen', 'aria-labelledby': 'room-title' }, [
      panel('dialog-panel settings-panel ghosts-panel room-panel', [this.body]),
    ]);
    parent.append(this.root);
    const session = this.session();
    this.unsubscribe = session?.subscribe(this.render);
    this.render();
  }

  private say(text: string, error = false) {
    if (!this.status) return;
    this.status.textContent = text;
    this.status.classList.toggle('is-error', error);
  }

  private render = () => {
    const session = this.session();
    if (!session || !this.body || !this.root) return;
    const { room } = session;
    const me = session.me;
    const focusables: HTMLElement[] = [];
    this.adjustments.clear();
    const add = <T extends HTMLElement>(element: T, key: string) => { element.dataset.key = key; focusables.push(element); return element; };

    const copyCode = add(button(copy.copyCode, () => {
      void navigator.clipboard?.writeText(room.code).then(() => this.say(copy.copied), () => this.say(room.code));
    }, 'ghost-action'), 'copy');
    const header = h('header', { class: 'dialog-header' }, [
      h('h1', { id: 'room-title' }, [copy.room(room.code)]), copyCode, stripes(),
    ]);

    const players = room.players.map((player, index) => h('li', { class: 'room-player' + (player.id === session.you ? ' is-you' : '') + (player.connected ? '' : ' is-offline') }, [
      h('i', { class: 'room-dot', style: `background:${playerColor(index)}` }),
      h('span', { class: 'room-name' }, [player.name]),
      ...(player.id === room.host ? [h('span', { class: 'room-tag is-host' }, [copy.host])] : []),
      ...(player.id === session.you ? [h('span', { class: 'room-tag' }, [copy.you])] : []),
      h('span', { class: 'room-car' }, [CARS[player.car].name]),
      h('span', { class: 'room-state' + (player.ready || player.id === room.host ? ' is-ready' : '') },
        [!player.connected ? copy.offline : player.id === room.host ? '' : player.ready ? copy.ready : copy.waiting]),
    ]));

    // 赛道、圈数和碰撞：房主可改，其他人只看。
    const hostOnly = !session.isHost || room.phase !== 'lobby';
    const trackLabels = Object.fromEntries(TRACK_IDS.map(id => [id, TRACKS[id].name])) as Record<TrackId, string>;
    const lapLabels = Object.fromEntries(LAP_CHOICES.map(n => [String(n), copy.lapsValue(n)])) as Record<string, string>;
    const track = segments(copy.track, trackLabels, () => session.room.track, value => session.configure(value, session.room.laps));
    const laps = segments(copy.laps, lapLabels, () => String(session.room.laps), value => session.configure(session.room.track, Number(value) as LapCount));
    const collisions = segments(copy.collisions, { off: copy.off, on: copy.on }, () => session.room.collisions ? 'on' : 'off',
      value => session.configure(session.room.track, session.room.laps, value === 'on'));
    for (const [group, key] of [[track, 'track'], [laps, 'laps'], [collisions, 'collisions']] as const) {
      group.refresh();
      group.element.classList.toggle('is-locked', hostOnly);
      group.element.toggleAttribute('inert', hostOnly);
      if (!hostOnly) { add(group.element, key); this.adjustments.set(group.element, group.adjust); }
    }

    const inRace = room.phase !== 'lobby';
    const actions: HTMLElement[] = [];
    if (!inRace) {
      actions.push(add(button(copy.pickCar, this.pickCar, 'ghost-action room-pick'), 'pick'));
      if (session.isHost) {
        const start = add(button(copy.start, () => session.start(), 'ghost-action room-start'), 'start');
        (start as HTMLButtonElement).disabled = !session.canStart;
        actions.push(start);
      } else if (me) {
        actions.push(add(button(me.ready ? copy.unready : copy.readyUp, () => session.ready(!me.ready), 'ghost-action room-ready'), 'ready'));
      }
    }
    const leave = add(button(copy.leave, this.leave, 'dialog-back'), 'leave');
    const note = inRace ? copy.inRace : session.isHost ? (session.canStart ? '' : copy.needReady) : copy.hostStarts;
    if (session.status === 'reconnecting') this.say(copy.reconnecting, true);
    else if (session.status === 'closed') this.say(copy.disconnected, true);
    else if (session.lastError) this.say(copy.errors[session.lastError], true);
    else this.say(note);

    const group = (title: string, children: Node[]) => h('section', { class: 'settings-group ghosts-group' }, [h('h2', {}, [title]), ...children]);
    const keep = this.body.scrollTop;
    this.root.querySelector('.room-panel > .panel-content')!.replaceChildren(header, this.body, h('footer', { class: 'dialog-footer' }, [
      leave, this.status!, h('div', { class: 'dialog-hints' }, [
        keyHint(menuStrings.selectKeys, menuStrings.move), keyHint(menuStrings.adjustKeys, menuStrings.adjust),
      ]),
    ]));
    this.body.replaceChildren(
      group(copy.players(room.players.length), [h('ol', { class: 'room-players' }, players)]),
      h('div', { class: 'room-settings' }, [group(copy.track, [track.element]), group(copy.laps, [laps.element]),
        group(copy.collisions, [collisions.element])]),
      h('div', { class: 'room-actions' }, actions),
    );
    this.body.scrollTop = keep;
    this.focus?.dispose();
    this.focus = new FocusList(focusables);
    const kept = focusables.findIndex(item => item.dataset.key === this.focusKey);
    const fallback = focusables.findIndex(item => item.dataset.key === (session.isHost ? 'start' : 'ready'));
    const index = kept >= 0 ? kept : Math.max(0, fallback);
    this.focus.focus(index);
    this.focusKey = focusables[index]?.dataset.key;
  };

  onAction(action: MenuAction) {
    if (action === 'back') { this.leave(); return; }
    if (!this.focus) return;
    if (action === 'up' || action === 'down') { this.focus.move(action === 'up' ? -1 : 1); this.focusKey = this.focus.current.dataset.key; }
    if (action === 'left' || action === 'right') this.adjustments.get(this.focus.current)?.(action === 'left' ? -1 : 1);
    if (action === 'confirm') this.focus.confirm();
  }

  unmount() {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.focus?.dispose();
    this.focus = undefined;
    this.root?.remove();
    this.root = this.body = this.status = undefined;
  }
}
