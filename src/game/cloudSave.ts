import { STORAGE_PREFIX } from '@/config/constants';
import { version } from '../../package.json';

// TapTap 云存档（1.4.1）：把本机所有存档（键名以 apex. 开头的 localStorage）打成一个 JSON。
// 包括最佳圈和录像、好友幽灵车、设置、触屏布局、名字和头像。

const FORMAT = 'apexline-save';
/** 这些只跟这台设备有关，不上传也不覆盖。 */
const DEVICE_ONLY = [STORAGE_PREFIX + 'update.dismissed'];

export interface SaveFile { format: typeof FORMAT; version: 1; game: string; savedAt: string; items: Record<string, string> }

function keys(storage: Storage) {
  const out: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(STORAGE_PREFIX) && !DEVICE_ONLY.includes(key)) out.push(key);
  }
  return out;
}

export function packSave(storage: Storage = localStorage, now = new Date()): SaveFile {
  const items: Record<string, string> = {};
  for (const key of keys(storage)) items[key] = storage.getItem(key) ?? '';
  return { format: FORMAT, version: 1, game: version, savedAt: now.toISOString(), items };
}

/** 读出云端存档；格式不对返回 null。 */
export function parseSave(text: string): SaveFile | null {
  try {
    const data = JSON.parse(text) as Partial<SaveFile>;
    if (data.format !== FORMAT || data.version !== 1 || !data.items || typeof data.items !== 'object') return null;
    const items: Record<string, string> = {};
    for (const [key, value] of Object.entries(data.items)) {
      if (key.startsWith(STORAGE_PREFIX) && !DEVICE_ONLY.includes(key) && typeof value === 'string') items[key] = value;
    }
    return { format: FORMAT, version: 1, game: String(data.game ?? ''), savedAt: String(data.savedAt ?? ''), items };
  } catch {
    return null;
  }
}

/** 用云端存档整个替换本机存档（本机多出来的存档项会删掉，和云端完全一致）。 */
export function applySave(save: SaveFile, storage: Storage = localStorage) {
  for (const key of keys(storage)) if (!(key in save.items)) storage.removeItem(key);
  for (const [key, value] of Object.entries(save.items)) storage.setItem(key, value);
}

/** 给人看的一句话摘要，存在云端存档的说明里。 */
export function saveSummary(save: SaveFile) {
  const bests = Object.keys(save.items).filter(key => key.startsWith(STORAGE_PREFIX + 'best.')).length;
  return `极限线 ${save.game} · ${bests} 条最佳圈`;
}
