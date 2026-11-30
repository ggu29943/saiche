import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [input, output, ...extra] = process.argv.slice(2);
const precise = extra.length === 1 && extra[0] === '--precise-positions';
if (!input || !output || (extra.length && !precise)) {
  console.error('Usage: npm run assets:optimize -- <input.glb> <output.glb> [--precise-positions]');
  process.exitCode = 1;
} else {
  const transform = (...args) => execFileSync('npx', ['gltf-transform', ...args],
    { stdio: 'inherit', shell: process.platform === 'win32' });
  const staging = precise && await mkdtemp(join(tmpdir(), 'apex-meshopt-'));
  try {
    const clean = staging ? join(staging, 'clean.glb') : output;
    transform('optimize', input, clean, '--compress', precise ? 'false' : 'meshopt',
      '--flatten', 'false', '--join', 'false', '--palette', 'false', '--instance', 'false', '--simplify', 'false',
      '--texture-compress', 'webp', '--texture-size', '2048');
    // optimize uses a fixed 14-bit grid. The standalone Meshopt command lets
    // dimensioned body panels retain their overhangs and millimetre seams.
    if (precise) transform('meshopt', clean, output, '--quantize-position', '16');
  } finally {
    if (staging) await rm(staging, { recursive: true, force: true });
  }
}
