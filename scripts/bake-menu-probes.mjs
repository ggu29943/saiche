// Re-bake after changing the procedural sky, showroom lighting environment or Three.js.
// The cache contains the actual FP16 PMREM atlas, including every roughness level.
import { gzipSync, gunzipSync } from 'node:zlib';
import { writeFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const moduleId = 'virtual:menu-probe-bake';
const server = await createServer({ server: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'bake-menu-probes',
    resolveId(id) { if (id === moduleId) return '\0' + id; },
    load(id) {
      if (id !== '\0' + moduleId) return;
      return `
        import * as THREE from 'three';
        import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
        import { setupEnvironment } from '/src/render/environment.ts';
        import { Track } from '/src/track/track.ts';
        import { TRACKS } from '/src/data/index.ts';
        export async function bake(id) {
          const renderer = new THREE.WebGLRenderer();
          let target;
          if (id === 'showroom') {
            const room = new RoomEnvironment(), pmrem = new THREE.PMREMGenerator(renderer);
            target = pmrem.fromScene(room, .04);
            pmrem.dispose(); room.dispose();
          } else {
            const targets = new Map(), setTarget = renderer.setRenderTarget.bind(renderer);
            renderer.setRenderTarget = (t, ...args) => {
              if (t) targets.set(t.texture, t);
              return setTarget(t, ...args);
            };
            const scene = new THREE.Scene();
            const assets = { loadManifest: async () => ({ env: {} }), loadHDR: async () => null };
            await setupEnvironment(scene, renderer, new Track(TRACKS[id]), assets, 'medium');
            target = targets.get(scene.environment);
          }
          const { width, height } = target;
          const pixels = new Uint16Array(4 * width * height);
          await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height, pixels);
          if (!pixels.some(Boolean)) throw new Error('Empty reflection probe: ' + id);
          const data = new Blob([new Uint32Array([width, height]), pixels]);
          const compressed = await new Response(data.stream().pipeThrough(new CompressionStream('gzip'))).blob();
          return await new Promise(resolve => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.readAsDataURL(compressed);
          });
        }`;
    },
  }] });
let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const kind of ['coast', 'valley', 'showroom']) {
    const page = await browser.newPage();
    await page.route(origin + '/', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await page.goto(origin);
    const base64 = await page.evaluate(async ({ moduleId, kind }) => (await import('/@id/' + moduleId)).bake(kind), { moduleId, kind });
    const file = 'public/assets/env/menu-' + kind + '.bin.gz';
    const raw = gunzipSync(Buffer.from(base64, 'base64'));
    const width = raw.readUInt32LE(0), count = width * raw.readUInt32LE(4);
    // Delta-code each FP16 channel along a row; gzip handles the resulting byte planes well.
    const packed = Buffer.alloc(raw.length);
    raw.copy(packed, 0, 0, 8);
    for (let c = 0; c < 4; c++) {
      let previous = 0;
      for (let i = 0; i < count; i++) {
        if (i % width === 0) previous = 0;
        const value = raw.readUInt16LE(8 + 2 * (4*i+c)), delta = value - previous;
        packed[8+c*count+i] = delta & 255;
        packed[8+(4+c)*count+i] = (delta >>> 8) & 255;
        previous = value;
      }
    }
    const bytes = gzipSync(packed, { level: 9 });
    await writeFile(file, bytes);
    console.log(file, bytes.length);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
