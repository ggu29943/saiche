import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMPLIANCE, gateState, startTapGate, tapGateOpen, type TapEvent } from '@/platform/tapGate';

const plugin = vi.hoisted(() => ({
  addListener: vi.fn<(name: string, receive: (event: TapEvent) => void) => void>(), start: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => true },
  registerPlugin: () => plugin,
}));

afterEach(() => vi.unstubAllGlobals());

describe('TapTap gate', () => {
  it('opens only on compliance success', () => {
    expect(gateState({ kind: 'compliance', code: COMPLIANCE.ok })).toEqual({ kind: 'open' });
  });

  it('blocks minors outside play time and offers switching account', () => {
    for (const code of [COMPLIANCE.period, COMPLIANCE.duration, COMPLIANCE.ageLimit]) {
      const state = gateState({ kind: 'compliance', code });
      expect(state).toMatchObject({ kind: 'action', action: 'switch', error: true });
    }
  });

  it('asks to log in again when the account is gone', () => {
    for (const code of [COMPLIANCE.exited, COMPLIANCE.switchAccount, COMPLIANCE.tokenExpired]) {
      expect(gateState({ kind: 'compliance', code })).toMatchObject({ kind: 'action', action: 'switch' });
    }
    expect(gateState({ kind: 'login-cancel' })).toMatchObject({ kind: 'action', action: 'login' });
    expect(gateState({ kind: 'login-fail' })).toMatchObject({ kind: 'action', action: 'login', error: true });
  });

  it('retries after closing real-name, network errors and init failures', () => {
    expect(gateState({ kind: 'compliance', code: COMPLIANCE.realNameStop })).toMatchObject({ action: 'retry' });
    expect(gateState({ kind: 'compliance', code: COMPLIANCE.network })).toMatchObject({ action: 'retry', error: true });
    const init = gateState({ kind: 'init-fail', code: 1001 });
    expect(init).toMatchObject({ action: 'retry', error: true });
    expect(init && 'text' in init ? init.text : '').toContain('1001');
  });

  it('ignores the health reminder popup', () => {
    expect(gateState({ kind: 'compliance', code: COMPLIANCE.alertTip })).toBeNull();
  });

  it.each([1030, 1050, 1100])('notifies before covering an active game on %i and waits for reauthorization', async code => {
    vi.stubGlobal('window', { setTimeout: vi.fn(), clearTimeout: vi.fn() });
    vi.stubGlobal('document', {
      createElement: () => ({ append() {}, setAttribute() {}, addEventListener() {}, classList: { toggle() {} } }),
      body: { append() {} },
    });
    const changes: boolean[] = [];
    await startTapGate(blocked => {
      if (blocked) expect(tapGateOpen()).toBe(false);
      changes.push(blocked);
    });
    const receive = plugin.addListener.mock.lastCall![1];
    const emit = (value: number) => receive({ kind: 'compliance', code: value });
    emit(code); // 首次登录被拒，游戏尚未放行。
    emit(COMPLIANCE.ok);
    emit(COMPLIANCE.alertTip);
    expect(changes).toEqual([]);
    emit(code);
    expect(tapGateOpen()).toBe(true);
    emit(code);
    emit(COMPLIANCE.switchAccount);
    receive({ kind: 'login-cancel' });
    expect(changes).toEqual([true]);
    emit(COMPLIANCE.ok);
    expect(changes).toEqual([true, false]);
    expect(tapGateOpen()).toBe(false);
  });
});
