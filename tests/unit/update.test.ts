import { expect, test } from 'vitest';
import { APK_NAME, RELEASE_API, checkForUpdate, compareVersions, parseRelease, releaseName, updateKind } from '@/platform/update';
import { updateText } from '@/ui/updateNotice';

const apk = 'https://github.com/ggu29943/saiche/releases/download/latest-debug/apex-line-debug.apk';
const release = (name: string, assets = [{ name: APK_NAME, browser_download_url: apk }]) => ({ name, assets });
const fakeFetch = (body: unknown, ok = true) => (async (url: string | URL | Request) => {
  expect(String(url)).toBe(RELEASE_API);
  return { ok, json: async () => body } as Response;
}) as typeof fetch;

test('compares x.y.z versions numerically', () => {
  expect(compareVersions('1.2.0', '1.1.9')).toBeGreaterThan(0);
  expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
  expect(compareVersions('2.0.0', '10.0.0')).toBeLessThan(0);
  expect(compareVersions('1.1.1', '1.1.1')).toBe(0);
  expect(compareVersions('abc', '1.0.0')).toBe(0);
});

test('reads the version from the release title and the APK download address', () => {
  expect(parseRelease(release('极限线 v1.2.0 最新测试版（debug APK）'))).toEqual({ version: '1.2.0', url: apk });
  expect(parseRelease(release('极限线 最新测试版'))).toBeNull();
  expect(parseRelease(release('极限线 v1.2.0', []))).toBeNull();
  expect(parseRelease(release('极限线 v1.2.0', [{ name: APK_NAME, browser_download_url: 'http://example.com/a.apk' }]))).toBeNull();
  expect(parseRelease(null)).toBeNull();
});

test('reports a newer version, the latest version, or a failure', async () => {
  expect(await checkForUpdate('1.1.1', fakeFetch(release('极限线 v1.2.0 最新测试版')))).toEqual({
    status: 'update', info: { version: '1.2.0', url: apk } });
  expect(await checkForUpdate('1.2.0', fakeFetch(release('极限线 v1.2.0 最新测试版')))).toEqual({ status: 'latest' });
  expect(await checkForUpdate('1.3.0', fakeFetch(release('极限线 v1.2.0 最新测试版')))).toEqual({ status: 'latest' });
  expect(await checkForUpdate('1.1.1', fakeFetch({ message: 'Not Found' }, false))).toEqual({ status: 'error' });
  expect(await checkForUpdate('1.1.1', fakeFetch(release('极限线 v1.2.0', [])))).toEqual({ status: 'error' });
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
