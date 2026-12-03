import './ui/styles.css';
import './ui/menus.css';
import './ui/selection.css';
import './ui/hud.css';
import './ui/raceMenus.css';
import './ui/touch.css';
import { App } from './app';
import { initializeNative } from './platform/native';

const app = new App(document.getElementById('game')!, document.getElementById('ui')!);
void initializeNative(() => app.menuId).catch(console.error);
