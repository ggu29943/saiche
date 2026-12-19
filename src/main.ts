import './ui/styles.css';
import './ui/menus.css';
import './ui/selection.css';
import './ui/hud.css';
import './ui/raceMenus.css';
import './ui/touch.css';
import { App } from './app';
import { initializeNative } from './platform/native';
import { startTapGate } from './platform/tapGate';

// iOS Safari 的双指缩放手势事件，拦下后网页版不会被缩放。
for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, event => event.preventDefault());

const app = new App(document.getElementById('game')!, document.getElementById('ui')!);
void initializeNative(() => app.menuId).catch(console.error);
void startTapGate(blocked => app.setTapBlocked(blocked)).catch(console.error);
