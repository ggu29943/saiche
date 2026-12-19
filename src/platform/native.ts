import { Capacitor } from '@capacitor/core';
import { tapGateOpen } from './tapGate';

export async function initializeNative(menuId: () => string | undefined) {
  if (!Capacitor.isNativePlatform()) return;

  const { App } = await import('@capacitor/app');
  await App.addListener('backButton', () => {
    // TapTap 版的登录/防沉迷遮罩挡着时，下面的菜单不能操作，返回键直接退出。
    if (menuId() === 'title' || tapGateOpen()) {
      void App.exitApp();
      return;
    }

    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape', code: 'Escape', bubbles: true, cancelable: true,
    }));
  });
}
