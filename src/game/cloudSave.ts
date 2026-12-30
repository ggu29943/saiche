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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 读出云端存档；遇到损坏的结构或项目时整份拒绝，不能静默丢掉一部分存档。 */
export function parseSave(text: string): SaveFile | null {
  try {
    const data: unknown = JSON.parse(text);
    if (!isRecord(data) || data.format !== FORMAT || data.version !== 1 ||
        typeof data.game !== 'string' || !/^\d+\.\d+\.\d+$/.test(data.game) ||
        typeof data.savedAt !== 'string' || !Number.isFinite(Date.parse(data.savedAt)) ||
        !isRecord(data.items)) return null;
    const items: Record<string, string> = {};
    for (const [key, value] of Object.entries(data.items)) {
      if (!key.startsWith(STORAGE_PREFIX) || DEVICE_ONLY.includes(key) || typeof value !== 'string') return null;
      items[key] = value;
    }
    return { format: FORMAT, version: 1, game: data.game, savedAt: data.savedAt, items };
  } catch {
    return null;
  }
}

export type RestoreResult = 'restored' | 'failed' | 'rollback_failed' | 'invalid';

/** 同步恢复。localStorage 不支持事务；先取本机快照，写入失败时还原原始键和值。 */
export function applySave(save: SaveFile, storage: Storage = localStorage): RestoreResult {
  let validated: SaveFile | null;
  try { validated = parseSave(JSON.stringify(save)); } catch { return 'invalid'; }
  if (!validated) return 'invalid';
  let previous: Record<string, string>;
  try {
    previous = packSave(storage).items;
  } catch {
    return 'failed';
  }
  // 只记录真正成功的写入/删除；失败的单个 Storage 操作本身不会改数据。
  const changed = new Set<string>();
  try {
    for (const key of Object.keys(previous)) {
      if (previous[key] !== validated.items[key]) {
        storage.removeItem(key);
        changed.add(key);
      }
    }
    for (const [key, value] of Object.entries(validated.items)) {
      if (previous[key] !== value) {
        storage.setItem(key, value);
        changed.add(key);
      }
    }
    return 'restored';
  } catch {
    // 先释放新数据占用的空间，再写回原数据，避免因配额不足阻止回滚。
    try {
      for (const key of changed) storage.removeItem(key);
      for (const key of changed) if (key in previous) storage.setItem(key, previous[key]);
      return 'failed';
    } catch {
      // 若底层存储已不可用，无法保证回滚成功。绝不能显示为成功或自动刷新。
      return 'rollback_failed';
    }
  }
}

/** 给人看的一句话摘要，存在云端存档的说明里。 */
export function saveSummary(save: SaveFile) {
  const bests = Object.keys(save.items).filter(key => key.startsWith(STORAGE_PREFIX + 'best.')).length;
  return `极限线 ${save.game} · ${bests} 条最佳圈`;
}
