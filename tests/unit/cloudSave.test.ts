import { describe, expect, it } from 'vitest';
import { applySave, packSave, parseSave, saveSummary } from '@/game/cloudSave';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length() { return this.data.size; }
  clear() { this.data.clear(); }
  getItem(key: string) { return this.data.get(key) ?? null; }
  key(index: number) { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string) { this.data.delete(key); }
  setItem(key: string, value: string) { this.data.set(key, value); }
}

describe('cloud save', () => {
  it('packs only game keys and skips device-only ones', () => {
    const storage = new MemoryStorage();
    storage.setItem('apex.best.v1.valley.hatch', '{"lapMs":80000}');
    storage.setItem('apex.nickname.v1', '大小姐');
    storage.setItem('apex.update.dismissed', '1.4.0');
    storage.setItem('other.app', 'x');
    const save = packSave(storage, new Date('2026-12-20T00:00:00Z'));
    expect(Object.keys(save.items).sort()).toEqual(['apex.best.v1.valley.hatch', 'apex.nickname.v1']);
    expect(save.savedAt).toBe('2026-12-20T00:00:00.000Z');
    expect(saveSummary(save)).toContain('1 条最佳圈');
  });

  it('round-trips through JSON and replaces local data exactly', () => {
    const source = new MemoryStorage();
    source.setItem('apex.best.v1.coast.coupe', 'A');
    source.setItem('apex.avatar.v1', 'data:image/jpeg;base64,xx');
    const save = parseSave(JSON.stringify(packSave(source)))!;
    const target = new MemoryStorage();
    target.setItem('apex.best.v1.valley.hatch', 'old');
    target.setItem('apex.update.dismissed', '1.3.2');
    target.setItem('other.app', 'keep');
    applySave(save, target);
    expect(target.getItem('apex.best.v1.coast.coupe')).toBe('A');
    expect(target.getItem('apex.avatar.v1')).toBe('data:image/jpeg;base64,xx');
    expect(target.getItem('apex.best.v1.valley.hatch')).toBeNull();
    expect(target.getItem('apex.update.dismissed')).toBe('1.3.2');
    expect(target.getItem('other.app')).toBe('keep');
  });

  it('rejects broken or foreign files and drops foreign keys', () => {
    expect(parseSave('not json')).toBeNull();
    expect(parseSave(JSON.stringify({ format: 'x', version: 1, items: {} }))).toBeNull();
    const save = parseSave(JSON.stringify({ format: 'apexline-save', version: 1, game: '1.4.1', savedAt: '', items: { 'apex.a': '1', evil: '2', 'apex.b': 3 } }));
    expect(save?.items).toEqual({ 'apex.a': '1' });
  });
});
