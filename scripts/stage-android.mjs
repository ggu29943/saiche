/** Prepare the download host only. The signed GitHub release asset is never modified. */
import { copyFile, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const [apk, version, directory] = process.argv.slice(2);
const maxAssetBytes = 25 * 1024 * 1024;
const name = 'apex-line-debug.apk';
const release = 'https://github.com/ggu29943/saiche/releases/download/latest-debug/' + name;
if (!apk || !directory || !version || !/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid APK staging arguments');
const file = await stat(apk);
if (!file.isFile() || file.size === 0) throw Error('Empty or invalid APK');

await mkdir(directory, { recursive: true });
const mirror = join(directory, name);
const redirects = join(directory, '_redirects');
if (resolve(apk) === resolve(mirror)) throw Error('Stage outside the input directory');
if (file.size > maxAssetBytes) {
  // Legacy clients know only the old URL. Do not leave an older build at that URL.
  await rm(mirror, { force: true });
  await writeFile(redirects, `/${name} ${release} 302\n`);
  console.log(`GitHub only (${file.size} bytes). Keeping update metadata and the legacy redirect.`);
} else {
  await rm(redirects, { force: true });
  await copyFile(apk, mirror);
}
const manifest = file.size > maxAssetBytes ? { version, source: 'github' } : { version };
await copyFile(new URL('../server/apk/_headers', import.meta.url), join(directory, '_headers'));
await writeFile(join(directory, 'latest.json'), JSON.stringify(manifest) + '\n');
