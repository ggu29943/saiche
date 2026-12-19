import { describe, expect, it } from 'vitest';
import { COMPLIANCE, gateState } from '@/platform/tapGate';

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
});
