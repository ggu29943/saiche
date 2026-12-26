import { Capacitor } from '@capacitor/core';
import { expect, test, vi } from 'vitest';
import { APK_URL, UPDATE_MANIFEST, checkForUpdate, compareVersions, parseManifest, releaseName, updateKind, updatesEnabled } from '@/platform/update';
import { updateText } from '@/ui/updateNotice';

const apk = APK_URL;
const manifest = (version: string) => ({ version });
const fakeFetch = (body: unknown, ok = true) => (async (url: string | URL | Request) => {
  expect(String(url)).toBe(UPDATE_MANIFEST);
  return { ok, json: async () => body } as Response;
}) as typeof fetch;

test('compares x.y.z versions numerically', () => {
  expect(compareVersions('1.2.0', '1.1.9')).toBeGreaterThan(0);
  expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
  expect(compareVersions('2.0.0', '10.0.0')).toBeLessThan(0);
  expect(compareVersions('1.1.1', '1.1.1')).toBe(0);
  expect(compareVersions('abc', '1.0.0')).toBe(0);
});

test('reads the version and uses the fixed Cloudflare APK address', () => {
  expect(parseManifest(manifest('1.2.0'))).toEqual({ version: '1.2.0', url: apk });
  expect(parseManifest(manifest('latest'))).toBeNull();
  expect(parseManifest({})).toBeNull();
  expect(parseManifest(null)).toBeNull();
});

test('reports a newer version, the latest version, or a failure', async () => {
  expect(await checkForUpdate('1.1.1', fakeFetch(manifest('1.2.0')))).toEqual({
    status: 'update', info: { version: '1.2.0', url: apk } });
  expect(await checkForUpdate('1.2.0', fakeFetch(manifest('1.2.0')))).toEqual({ status: 'latest' });
  expect(await checkForUpdate('1.3.0', fakeFetch(manifest('1.2.0')))).toEqual({ status: 'latest' });
  expect(await checkForUpdate('1.1.1', fakeFetch({ message: 'Not Found' }, false))).toEqual({ status: 'error' });
  expect(await checkForUpdate('1.1.1', fakeFetch({}))).toEqual({ status: 'error' });
  const offline = (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;
  expect(await checkForUpdate('1.1.1', offline)).toEqual({ status: 'error' });
});

test('gives up after the timeout', async () => {
  const hanging = ((_: unknown, init?: RequestInit) => new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  })) as typeof fetch;
  expect(await checkForUpdate('1.1.1', hanging, 20)).toEqual({ status: 'error' });
});

test('tells a patch (z only) from a new version (x or y)', () => {
  expect(updateKind('1.1.4', '1.1.3')).toBe('patch');
  expect(updateKind('1.1.9', '1.1.3')).toBe('patch');
  expect(updateKind('1.2.0', '1.1.3')).toBe('release');
  expect(updateKind('1.2.1', '1.1.3')).toBe('release');
  expect(updateKind('2.0.0', '1.9.9')).toBe('release');
  expect(releaseName('1.2.0')).toBe('1.2');
  expect(updateText('1.1.4', '1.1.3')).toBe('检测到新的补丁');
  expect(updateText('1.2.1', '1.1.3')).toBe('检测到新版本 v1.2');
  expect(updateText('2.0.0', '1.1.3')).toBe('检测到新版本 v2.0');
});

test('only standard native builds use the Cloudflare updater', () => {
  const plugin = vi.spyOn(Capacitor, 'isPluginAvailable');
  const native = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
  try {
    plugin.mockImplementation(name => name === 'TapCompliance');
    expect(updatesEnabled()).toBe(false);
    plugin.mockReturnValue(false);
    expect(updatesEnabled()).toBe(true);
  } finally {
    plugin.mockRestore();
    native.mockRestore();
  }
});
