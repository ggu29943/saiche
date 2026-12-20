import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { S } from '@/ui/strings';

// TapTap 版专用（1.4.0）：进游戏前先 TapTap 登录 + 防沉迷（合规认证）。
// 普通版（GitHub 测试包）和网页版没有这个插件，什么都不做。
// 安卓端插件见 android/app/src/taptap/java/.../TapCompliancePlugin.java。

export type TapEvent =
  | { kind: 'init-fail'; code: number; message?: string }
  | { kind: 'login-cancel' }
  | { kind: 'login-fail'; message?: string }
  | { kind: 'compliance'; code: number };

interface TapCompliancePlugin {
  start(): Promise<void>;
  restart(): Promise<void>;
  logout(): Promise<void>;
  cloudInfo(): Promise<{ exists: boolean; modifiedTime?: number; summary?: string }>;
  cloudUpload(options: { data: string; summary: string }): Promise<{ modifiedTime?: number }>;
  cloudDownload(): Promise<{ data?: string | null }>;
  switchAccount(): Promise<void>;
  addListener(event: 'tap', listener: (event: TapEvent) => void): Promise<PluginListenerHandle>;
}

/** 防沉迷回调码（TapSDK 4.11.3 的 ComplianceMessage）。 */
export const COMPLIANCE = {
  ok: 500, exited: 1000, switchAccount: 1001, period: 1030, duration: 1050, alertTip: 1095, ageLimit: 1100,
  network: 1200, tokenExpired: 9001, realNameStop: 9002,
} as const;

/** 闸门的几种状态：等待中、可以玩、需要玩家操作（带按钮）。 */
export type GateState =
  | { kind: 'busy'; text: string }
  | { kind: 'open' }
  | { kind: 'action'; text: string; action: 'login' | 'retry' | 'switch'; error?: boolean };

const copy = S.tap;
const BUSY_TIMEOUT_MS = 15_000;

/** 把插件事件翻译成闸门状态。返回 null 表示这个事件不改变状态（比如健康提醒弹窗）。 */
export function gateState(event: TapEvent): GateState | null {
  if (event.kind === 'init-fail') return { kind: 'action', text: copy.initFail(event.code), action: 'retry', error: true };
  if (event.kind === 'login-cancel') return { kind: 'action', text: copy.needLogin, action: 'login' };
  if (event.kind === 'login-fail') return { kind: 'action', text: copy.loginFail, action: 'login', error: true };
  switch (event.code) {
    case COMPLIANCE.ok: return { kind: 'open' };
    case COMPLIANCE.period: return { kind: 'action', text: copy.period, action: 'switch', error: true };
    case COMPLIANCE.duration: return { kind: 'action', text: copy.duration, action: 'switch', error: true };
    case COMPLIANCE.ageLimit: return { kind: 'action', text: copy.ageLimit, action: 'switch', error: true };
    case COMPLIANCE.realNameStop: return { kind: 'action', text: copy.realName, action: 'retry' };
    case COMPLIANCE.network: return { kind: 'action', text: copy.network, action: 'retry', error: true };
    case COMPLIANCE.exited:
    case COMPLIANCE.switchAccount:
    case COMPLIANCE.tokenExpired: return { kind: 'action', text: copy.needLogin, action: 'switch' };
    // 1095 是 SDK 自己弹的健康提醒，不拦游戏。
    default: return null;
  }
}

let overlay: HTMLElement | undefined;

let logoutHook: (() => Promise<void>) | undefined;
let cloudPlugin: TapCompliancePlugin | undefined;

/** TapTap 云存档（只有 TapTap 版有）。失败时抛出的错误带 code（如 400001 上传太频繁）。 */
export const tapCloud = () => cloudPlugin;

/** 是否是 TapTap 版（有 TapTap 登录，可以退出登录）。 */
export const tapLoginAvailable = () => !!logoutHook;

/** 退出 TapTap 登录：清掉登录，盖回登录遮罩，等玩家重新登录。 */
export const tapLogout = () => logoutHook?.() ?? Promise.resolve();

/** 闸门是否挡着（安卓返回键用：挡着时直接退出游戏）。 */
export const tapGateOpen = () => !!overlay && !overlay.hidden;

/** TapTap 版启动时调用一次：盖一层全屏遮罩，登录并通过防沉迷后才揭开；游戏中被防沉迷拦下时重新盖上。 */
export async function startTapGate(onBlocked: (blocked: boolean) => void) {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('TapCompliance')) return;
  const plugin = registerPlugin<TapCompliancePlugin>('TapCompliance');

  const text = document.createElement('p');
  text.className = 'tap-gate-text';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tap-gate-button';
  const exit = document.createElement('button');
  exit.type = 'button';
  exit.className = 'tap-gate-exit';
  exit.textContent = copy.exit;
  const box = document.createElement('div');
  box.className = 'tap-gate-box';
  box.append(text, button, exit);
  overlay = document.createElement('div');
  overlay.className = 'tap-gate';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', copy.title);
  overlay.append(box);
  document.body.append(overlay);

  let action: 'login' | 'retry' | 'switch' = 'login';
  let stuck: number | undefined;
  const show = (state: GateState) => {
    if (!overlay) return;
    // 等待超过 15 秒还没结果（SDK 没回话），换成「重试」按钮，不让玩家一直干等。
    window.clearTimeout(stuck);
    if (state.kind === 'busy') {
      stuck = window.setTimeout(() => show({ kind: 'action', text: copy.stuck, action: 'retry', error: true }), BUSY_TIMEOUT_MS);
    }
    overlay.hidden = state.kind === 'open';
    if (state.kind === 'open') return;
    text.textContent = state.text;
    text.classList.toggle('is-error', state.kind === 'action' && !!state.error);
    button.hidden = state.kind === 'busy';
    exit.hidden = state.kind === 'busy';
    if (state.kind === 'action') {
      action = state.action;
      button.textContent = state.action === 'login' ? copy.login : state.action === 'retry' ? copy.retry : copy.switchAccount;
    }
  };
  const run = (next: 'login' | 'retry' | 'switch') => {
    show({ kind: 'busy', text: copy.busy });
    void (next === 'switch' ? plugin.switchAccount() : next === 'retry' ? plugin.restart() : plugin.start());
  };
  button.addEventListener('click', () => run(action));
  cloudPlugin = plugin;
  logoutHook = async () => {
    show({ kind: 'busy', text: copy.busy });
    await plugin.logout();
    show({ kind: 'action', text: copy.loggedOut, action: 'login' });
  };
  exit.addEventListener('click', () => {
    void import('@capacitor/app').then(({ App }) => App.exitApp());
  });

  let interrupted = false;
  await plugin.addListener('tap', event => {
    const state = gateState(event);
    if (!state) return;
    // 只通知已放行后的防沉迷拦截。切换账号期间保持锁定，直到 SDK 再次放行。
    try {
      if (overlay?.hidden && event.kind === 'compliance' &&
          (event.code === COMPLIANCE.period || event.code === COMPLIANCE.duration || event.code === COMPLIANCE.ageLimit)) {
        interrupted = true;
        onBlocked(true);
      } else if (interrupted && state.kind === 'open') {
        interrupted = false;
        onBlocked(false);
      }
    } finally {
      show(state);
    }
  });
  run('login');
}
