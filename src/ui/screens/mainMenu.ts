import { Capacitor } from '@capacitor/core';
import { CAR_IDS, CARS, TRACK_IDS } from '@/data';
import { formatLap } from '@/game/formatTime';
import { avatar } from '@/game/account';
import { nickname } from '@/game/ghostLibrary';
import { bestRecordKey, getJSON, type BestRecord } from '@/game/storage';
import type { Track } from '@/track/track';
import { button, keyHint, panel } from '../components';
import { FocusList, h, type MenuAction } from '../dom';
import { menuStrings, S } from '../strings';
import { menuTrack } from '../selection';
import type { Screen } from './screen';

function bestBoard(tracks: readonly Track[]) {
  const groups = tracks.map(track => {
    const records = CAR_IDS.map(id => {
      const time = getJSON<BestRecord>(bestRecordKey(track.data.id, id))?.lapMs;
      return typeof time === 'number' && Number.isFinite(time) && time > 0 ? time : null;
    });
    const fastest = Math.min(...records.map(time => time ?? Infinity));
    const rows = CAR_IDS.flatMap((id, i) => [
      h('dt', {}, [CARS[id].name]),
      h('dd', { class: 'num' + (records[i] === fastest ? ' best-time' : '') },
        [records[i] === null ? S.empty : formatLap(records[i])]),
    ]);
    return h('div', { class: 'best-group' }, [
      h('h3', {}, [
        h('span', {}, [track.data.name]),
        h('span', { class: 'track-distance num' }, [(track.length / 1000).toFixed(2) + ' ' + menuStrings.km]),
      ]),
      h('dl', {}, rows),
    ]);
  });
  const board = panel('best-board', [h('h2', { id: 'best-board-title' }, [S.menu.localBests]), ...groups]);
  board.setAttribute('aria-labelledby', 'best-board-title');
  return board;
}

export class MainMenu implements Screen {
  readonly id = 'mainMenu';
  private root?: HTMLElement;
  private focus?: FocusList;
  private selected = 0;

  constructor(private readonly choose: (id: 'drive' | 'ghosts' | 'settings' | 'help' | 'title' | 'account') => void) {}

  mount(parent: HTMLElement) {
    const choices = (['drive', 'ghosts', 'settings', 'help'] as const).map((id, i) => {
      const item = button(S.menu[id], () => {
        this.selected = i;
        this.choose(id);
      }, 'main-menu-button');
      item.firstElementChild!.replaceChildren(
        h('span', { class: 'menu-number num', 'aria-hidden': 'true' }, [String(i + 1).padStart(2, '0')]),
        h('span', {}, [S.menu[id]]),
        h('span', { class: 'menu-chevron', 'aria-hidden': 'true' }, ['›']),
      );
      return item;
    });
    // 右上角本地账号：头像 + 名字，点开改名、换头像。
    const name = nickname();
    const picture = avatar();
    const account = h('button', { class: 'account-chip', type: 'button', 'aria-label': S.account.title }, [
      picture ? h('img', { class: 'account-avatar', src: picture, alt: '' })
        : h('span', { class: 'account-avatar', 'aria-hidden': 'true' }, [name ? [...name][0] : '?']),
      h('span', { class: 'account-name' }, [name || S.account.noName]),
    ]);
    account.addEventListener('click', () => this.choose('account'));
    this.root = h('main', { class: 'menu-stage main-menu', 'aria-labelledby': 'menu-brand' }, [
      account,
      h('header', { class: 'menu-brand' }, [
        h('h1', { id: 'menu-brand' }, [S.title]),
        h('p', { lang: 'en' }, [S.titleEn]),
      ]),
      h('nav', { class: 'menu-choices', 'aria-labelledby': 'menu-brand' }, choices),
      bestBoard(TRACK_IDS.map(menuTrack)),
      h('footer', { class: 'menu-hints' }, [
        keyHint(menuStrings.selectKeys, menuStrings.move),
        keyHint(menuStrings.confirmKey, menuStrings.confirm),
        keyHint(menuStrings.backKey, menuStrings.back),
      ]),
    ]);
    // iPadOS 请求桌面站点时会报告 Mac 平台，仍会提供多点触控。
    const ipad = /iPad/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    this.root.classList.toggle('ipad-web', ipad && !Capacitor.isNativePlatform());
    parent.append(this.root);
    this.focus = new FocusList([...choices, account]);
    this.focus.focus(this.selected);
  }

  onAction(action: MenuAction) {
    if (action === 'up' || action === 'down') this.focus?.move(action === 'up' ? -1 : 1);
    if (action === 'confirm') this.focus?.confirm();
    if (action === 'back') {
      this.selected = 0;
      this.choose('title');
    }
  }

  unmount() {
    this.focus?.dispose();
    this.focus = undefined;
    this.root?.remove();
    this.root = undefined;
  }
}
