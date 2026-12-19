import { Capacitor } from '@capacitor/core';
import { version as currentVersion } from '../../package.json';
import { STORAGE_PREFIX } from '@/config/constants';
import { getString, setString } from '@/game/storage';

// 测试版 APK 由 GitHub Actions 发布到固定的 latest-debug 发行版，标题形如「极限线 v1.2.0 最新测试版（debug APK）」。
export const RELEASE_API = 'https://api.github.com/repos/ggu29943/saiche/releases/tags/latest-debug';
export const APK_NAME = 'apex-line-debug.apk';
export const APP_VERSION = currentVersion;
const DISMISSED_KEY = STORAGE_PREFIX + 'update.dismissed';

export interface UpdateInfo { version: string; url: string }
/** patch：只有 z 变；release：x 或 y 变。 */
export type UpdateKind = 'patch' | 'release';
export type UpdateResult = { status: 'latest' } | { status: 'update'; info: UpdateInfo } | { status: 'error' };

/** 只有安卓 APK 需要检查；网页版打开就是最新的。地址带 ?updatecheck 时在浏览器里也启用，方便测试。 */
export function updatesEnabled() {
  // TapTap 版（带 TapCompliance 插件）由 TapTap 负责更新；GitHub 上的普通版签名不同，装不上去，所以不查。
  if (Capacitor.isPluginAvailable('TapCompliance')) return false;
  return Capacitor.isNativePlatform() || new URLSearchParams(location.search).has('updatecheck');
}

function parts(version: string) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match ? match.slice(1).map(Number) : null;
}

/** 比较 x.y.z 版本号：a 较新返回正数，相同返回 0，较旧返回负数。 */
export function compareVersions(a: string, b: string) {
  const pa = parts(a), pb = parts(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** newer 比 current 新时，判断是补丁（只有 z 变）还是新版本（x 或 y 变）。 */
export function updateKind(newer: string, current: string): UpdateKind {
  const a = parts(newer), b = parts(current);
  return a && b && a[0] === b[0] && a[1] === b[1] ? 'patch' : 'release';
}

/** 提示里显示的版本号：新版本只显示 x.y。 */
export function releaseName(version: string) {
  return version.split('.').slice(0, 2).join('.');
}

/** 从发行版 JSON 里取版本号和 APK 下载地址；APK 还没上传完时视为没有可用版本。 */
export function parseRelease(json: unknown): UpdateInfo | null {
  const release = record(json);
  const version = typeof release.name === 'string' ? /v(\d+\.\d+\.\d+)/.exec(release.name)?.[1] : undefined;
  const assets = Array.isArray(release.assets) ? release.assets.map(record) : [];
  const apk = assets.find(asset => asset.name === APK_NAME);
  const url = typeof apk?.browser_download_url === 'string' ? apk.browser_download_url : undefined;
  return version && url?.startsWith('https://') ? { version, url } : null;
}

export async function checkForUpdate(current = APP_VERSION, fetchImpl: typeof fetch = fetch, timeoutMs = 8000): Promise<UpdateResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(RELEASE_API, { signal: controller.signal, headers: { Accept: 'application/vnd.github+json' } });
    if (!response.ok) return { status: 'error' };
    const info = parseRelease(await response.json());
    if (!info) return { status: 'error' };
    return compareVersions(info.version, current) > 0 ? { status: 'update', info } : { status: 'latest' };
  } catch {
    return { status: 'error' };
  } finally {
    clearTimeout(timer);
  }
}

/** 点过「×」的版本不再自动提示；手动检查不受影响。 */
export const isDismissed = (version: string) => getString(DISMISSED_KEY) === version;
export const dismiss = (version: string) => setString(DISMISSED_KEY, version);
