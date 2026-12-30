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
    expect(applySave(save, target)).toBe('restored');
    expect(target.getItem('apex.best.v1.coast.coupe')).toBe('A');
    expect(target.getItem('apex.avatar.v1')).toBe('data:image/jpeg;base64,xx');
    expect(target.getItem('apex.best.v1.valley.hatch')).toBeNull();
    expect(target.getItem('apex.update.dismissed')).toBe('1.3.2');
    expect(target.getItem('other.app')).toBe('keep');
  });

  it('rejects malformed or foreign saves before deleting anything', () => {
    const valid = { format: 'apexline-save', version: 1, game: '1.4.1', savedAt: '2026-12-20T00:00:00Z' };
    expect(parseSave('not json')).toBeNull();
    for (const items of [null, [], 'data', { 'apex.a': 3 }, { evil: '2' }, { 'apex.update.dismissed': '1.4.0' }]) {
      expect(parseSave(JSON.stringify({ ...valid, items }))).toBeNull();
    }
    expect(parseSave(JSON.stringify({ ...valid, format: 'x', items: {} }))).toBeNull();
    expect(parseSave(JSON.stringify({ ...valid, savedAt: '', items: {} }))).toBeNull();
    expect(parseSave(JSON.stringify({ ...valid, game: 'garbage', items: {} }))).toBeNull();

    const storage = new MemoryStorage();
    storage.setItem('apex.best.v1.valley.hatch', 'original');
    const malformed = { ...packSave(storage), items: [] } as unknown as ReturnType<typeof packSave>;
    expect(applySave(malformed, storage)).toBe('invalid');
    expect(storage.getItem('apex.best.v1.valley.hatch')).toBe('original');
  });

  it('rolls back all changed keys after a partial quota failure', () => {
    class QuotaStorage extends MemoryStorage {
      override setItem(key: string, value: string) {
        if (value === 'too large') throw new Error('QuotaExceededError');
        super.setItem(key, value);
      }
    }
    const storage = new QuotaStorage();
    storage.setItem('apex.best.v1.valley.hatch', 'old best');
    storage.setItem('apex.nickname.v1', 'old name');
    storage.setItem('apex.update.dismissed', '1.4.0');
    storage.setItem('other.app', 'keep');
    const original = packSave(storage).items;
    const save = { ...packSave(storage), items: {
      'apex.nickname.v1': 'new name',
      'apex.best.v1.coast.coupe': 'new best',
      'apex.avatar.v1': 'too large',
    } };
    expect(applySave(save, storage)).toBe('failed');
    expect(packSave(storage).items).toEqual(original);
    expect(storage.getItem('apex.best.v1.coast.coupe')).toBeNull();
    expect(storage.getItem('apex.update.dismissed')).toBe('1.4.0');
    expect(storage.getItem('other.app')).toBe('keep');
  });

  it('reports an unavailable storage during rollback distinctly', () => {
    class BrokenStorage extends MemoryStorage {
      blocked = false;
      override setItem(key: string, value: string) {
        if (this.blocked || value === 'trigger') { this.blocked = true; throw new Error('Blocked'); }
        super.setItem(key, value);
      }
    }
    const storage = new BrokenStorage();
    storage.setItem('apex.best.v1.valley.hatch', 'original');
    const save = { ...packSave(storage), items: { 'apex.avatar.v1': 'trigger' } };
    expect(applySave(save, storage)).toBe('rollback_failed');
  });
});
