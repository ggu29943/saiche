import { afterEach, expect, test, vi } from 'vitest';
import { initializeNative } from '@/platform/native';

const { isNativePlatform, addListener, exitApp } = vi.hoisted(() => ({
  isNativePlatform: vi.fn<() => boolean>(),
  addListener: vi.fn<(name: string, listener: () => void) => Promise<void>>(),
  exitApp: vi.fn<() => Promise<void>>(),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform } }));
vi.mock('@capacitor/app', () => ({ App: { addListener, exitApp } }));

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

test('skips back-button registration in the browser', async () => {
  isNativePlatform.mockReturnValue(false);
  await initializeNative(() => 'title');
  expect(addListener).not.toHaveBeenCalled();
});

test('exits the native app when back is pressed on the title screen', async () => {
  isNativePlatform.mockReturnValue(true);
  addListener.mockResolvedValue(undefined);
  exitApp.mockResolvedValue(undefined);
  await initializeNative(() => 'title');

  expect(addListener).toHaveBeenCalledWith('backButton', expect.any(Function));
  addListener.mock.calls[0][1]();
  expect(exitApp).toHaveBeenCalledTimes(1);
});

test.each(['racing', 'settings'] as const)('dispatches an Escape keydown on the native %s screen', async screen => {
  isNativePlatform.mockReturnValue(true);
  addListener.mockResolvedValue(undefined);
  const target = new EventTarget();
  const keydown = vi.fn();
  target.addEventListener('keydown', keydown);
  vi.stubGlobal('window', target);
  vi.stubGlobal('KeyboardEvent', class extends Event {
    readonly key?: string;
    readonly code?: string;
    constructor(type: string, init: KeyboardEventInit) {
      super(type, init);
      this.key = init.key;
      this.code = init.code;
    }
  });

  await initializeNative(() => screen);
  addListener.mock.calls[0][1]();
  expect(keydown).toHaveBeenCalledTimes(1);
  expect(keydown).toHaveBeenCalledWith(expect.objectContaining({
    type: 'keydown', key: 'Escape', code: 'Escape', bubbles: true, cancelable: true,
  }));
  expect(exitApp).not.toHaveBeenCalled();
});
