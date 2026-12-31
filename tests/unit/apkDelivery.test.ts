import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { APK_URL, parseManifest, RELEASE_APK_URL } from '@/platform/update';

test('updates the manifest and retires stale APK bytes when the mirror limit is crossed', () => {
  const work = mkdtempSync(join(tmpdir(), 'apex-apk-'));
  try {
    const file = join(work, 'standard.apk'), host = join(work, 'download');
    const old = join(host, 'apex-line-debug.apk'), redirect = join(host, '_redirects');
    const limit = 25 * 1024 * 1024;
    writeFileSync(file, 'APK');
    const stage = (size: number, version: string) => {
      truncateSync(file, size);
      execFileSync(process.execPath, ['scripts/stage-android.mjs', file, version, host]);
      expect(statSync(file).size).toBe(size);
      return parseManifest(JSON.parse(readFileSync(join(host, 'latest.json'), 'utf8')));
    };
    expect(stage(limit, '1.5.3')).toEqual({ version: '1.5.3', url: APK_URL });
    expect(statSync(old).size).toBe(limit);
    expect(stage(limit+1, '1.6.0')).toEqual({ version: '1.6.0', url: RELEASE_APK_URL });
    expect(existsSync(old)).toBe(false);
    expect(readFileSync(redirect, 'utf8')).toBe(new URL(APK_URL).pathname+' '+RELEASE_APK_URL+' 302\n');
    expect(stage(3, '1.6.1')).toEqual({ version: '1.6.1', url: APK_URL });
    expect(readFileSync(old, 'utf8')).toBe('APK');
    expect(existsSync(redirect)).toBe(false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('never follows an arbitrary URL supplied by a manifest', () => {
  const untrusted = 'https://example.org/not-an-apk';
  expect(parseManifest({ version: '1.6.0', source: untrusted })).toBeNull();
  expect(parseManifest({ version: '1.6.0', source: 'github', url: untrusted })?.url).toBe(RELEASE_APK_URL);
});
