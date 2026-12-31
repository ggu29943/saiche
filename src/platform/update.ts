import { Capacitor } from '@capacitor/core';
import { version as currentVersion } from '../../package.json';
import { STORAGE_PREFIX } from '@/config/constants';
import { getString, setString } from '@/game/storage';

// 版本清单和旧版客户端的固定入口一同更新。超出镜像容量时普通版直连 GitHub。
export const UPDATE_MANIFEST = 'https://download.apexlineas.com/latest.json';
export const APK_URL = 'https://download.apexlineas.com/apex-line-debug.apk';
export const RELEASE_APK_URL = 'https://github.com/ggu29943/saiche/releases/download/latest-debug/apex-line-debug.apk';
export const APP_VERSION = currentVersion;
const DISMISSED_KEY = STORAGE_PREFIX + 'update.dismissed';

export interface UpdateInfo { version: string; url: string }
/** patch：只有 z 变；release：x 或 y 变。 */
export type UpdateKind = 'patch' | 'release';
export type UpdateResult = { status: 'latest' } | { status: 'update'; info: UpdateInfo } | { status: 'error' };

/** 只有安卓 APK 需要检查；网页版打开就是最新的。地址带 ?updatecheck 时在浏览器里也启用，方便测试。 */
export function updatesEnabled() {
  // TapTap 版（带 TapCompliance 插件）由 TapTap 负责更新；普通版签名不同，装不上去，所以不查。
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

/** 只接受内置的两个普通版入口，旧清单仍按原规则处理。 */
export function parseManifest(json: unknown): UpdateInfo | null {
  const { version, source } = record(json);
  if (typeof version !== 'string' || !parts(version)) return null;
  if (source !== undefined && source !== 'github') return null;
  return { version, url: source === 'github' ? RELEASE_APK_URL : APK_URL };
}

export async function checkForUpdate(current = APP_VERSION, fetchImpl: typeof fetch = fetch, timeoutMs = 8000): Promise<UpdateResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(UPDATE_MANIFEST, { signal: controller.signal, cache: 'no-store' });
    if (!response.ok) return { status: 'error' };
    const info = parseManifest(await response.json());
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
