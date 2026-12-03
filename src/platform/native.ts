import { Capacitor } from '@capacitor/core';

export async function initializeNative(menuId: () => string | undefined) {
  if (!Capacitor.isNativePlatform()) return;

  const { App } = await import('@capacitor/app');
  await App.addListener('backButton', () => {
    if (menuId() === 'title') {
      void App.exitApp();
      return;
    }

    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape', code: 'Escape', bubbles: true, cancelable: true,
    }));
  });
}
