// Bake the actual course without a player car. One strip per station, in the
// road's local frame, with linear radiance stored as sqrt(rgb/6). Reflection
// probes are offline assets. No cube camera or readback runs on the phone.
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const sharp = createRequire(import.meta.resolve('@gltf-transform/cli'))('sharp');
const stops = JSON.parse(await readFile('src/render/roadProbes.json','utf8'));
const courses = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(stops);

const api = 'virtual:road-probes';
const cacheDir = await mkdtemp(join(tmpdir(),'apex-reflections-'));
const server = await createServer({
  cacheDir,
  server:{ host:'127.0.0.1', port:0, hmr:false },
  plugins:[{
    name:'road-probes',
    resolveId(name) { if (name === api) return '\0'+name; },
    load(name) {
      if (name !== '\0'+api) return;
      return `
        import * as T from 'three';
        import { trackData } from '/src/data/index.ts';
        import { Track } from '/src/track/track.ts';
        import { AssetManager } from '/src/assets/assetManager.ts';
        import { buildTrackScene } from '/src/render/trackScene.ts';
        export async function setup(course) {
          const renderer = new T.WebGLRenderer({ antialias:false });
          renderer.setSize(512,256);
          renderer.shadowMap.enabled = true;
          renderer.shadowMap.type = T.PCFShadowMap;
          const track = new Track(trackData(course));
          const assets = new AssetManager('/assets/');
          const load = assets.loadTexture.bind(assets);
          assets.loadTexture = (path, srgb) => path?.startsWith('env/road-') ? null : load(path,srgb);
          const view = await buildTrackScene(track,{ renderer,quality:'medium' },assets);
          const {scene,environment,water} = view;
          const cube = new T.WebGLCubeRenderTarget(192,{type:T.HalfFloatType});
          // Both planar reflectors restore a two-dimensional render target.
          // During capture also restore the active face, not always positive X.
          // Keep this compatibility patch confined to the offline renderer.
          let activeFace = 0;
          const setTarget = renderer.setRenderTarget.bind(renderer);
          renderer.setRenderTarget = (target, face, mip) => {
            if (target === cube) {
              if (face !== undefined) activeFace = face;
              else face = activeFace;
            }
            setTarget(target, face, mip);
          };
          const camera = new T.CubeCamera(.15,3000,cube);
          const plane = new T.Scene();
          const uniforms = { probe:{value:cube.texture}, forward:{value:new T.Vector2()} };
          plane.add(new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
            uniforms,
            vertexShader: 'varying vec2 st; void main(){ st=uv; gl_Position=vec4(position.xy,0.,1.); }',
            fragmentShader: [
              'uniform samplerCube probe; uniform vec2 forward; varying vec2 st;',
              'void main(){',
              '  vec2 a=(st-.5)*vec2(6.283185307,3.141592654);',
              '  vec2 xz = (forward*cos(a.x)+vec2(forward.y,-forward.x)*sin(a.x))*cos(a.y);',
              '  vec3 c=textureCube(probe,vec3(xz.x,sin(a.y),xz.y)).rgb;',
              '  gl_FragColor=vec4(sqrt(clamp(c/6.,0.,1.)),1.);',
              '}'
            ].join('\\n')
          })));
          const ortho = new T.OrthographicCamera(-1,1,1,-1,0,1);
          const flat = new T.WebGLRenderTarget(512,256);
          water?.update(1.2);
          return async stop => {
            if (track.data.endless) {
              track.timeOfDay = stop;
              environment.setTime(stop);
              camera.position.set(0,1.2,72);
              uniforms.forward.value.set(0,1);
              view.updateEndless(72,0);
              // A moving train does not belong in a static light probe.
              const train = scene.getObjectByName('endless-train');
              if (train) train.visible = false;
            } else {
              const i = Math.round(stop/track.step)%track.count;
              camera.position.fromArray(track.pos[i]);
              camera.position.y += 1.2;
              uniforms.forward.value.set(track.tan[i][0],track.tan[i][2]).normalize();
            }
            environment.update(camera.position);
            const clouds = scene.getObjectByName('clouds');
            if (clouds) clouds.material.uniforms.elapsed.value=5;
            cube.clear(renderer,true,true,true);
            camera.update(renderer,scene);
            renderer.setRenderTarget(flat);
            renderer.render(plane,ortho);
            const rgba = new Uint8Array(512*256*4);
            renderer.readRenderTargetPixels(flat,0,0,512,256,rgba);
            renderer.setRenderTarget(null);
            if (!rgba.some((n,i)=>i%4 !== 3 && n)) throw new Error('Empty probe at '+stop);
            const gl = renderer.getContext();
            if (gl.getError() !== gl.NO_ERROR) throw new Error('Probe rendering failed');
            const reader = new FileReader();
            return new Promise(resolve=>{
              reader.onload=()=>resolve(reader.result.split(',')[1]);
              reader.readAsDataURL(new Blob([rgba]));
            });
          };
        }`;
    }
  }]
});
let browser;
try {
  await server.listen();
  const url='http://127.0.0.1:'+server.httpServer.address().port;
  browser = await chromium.launch({executablePath:process.env.CHROMIUM, args:[
    '--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'
  ]});
  for (const id of courses) {
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror', e=>errors.push(e.message));
    page.on('console', msg=>{if(msg.type()==='error')errors.push(msg.text());});
    await page.route(url+'/',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><link rel="icon" href="data:,">'}));
    await page.goto(url);
    await page.evaluate(async ([api,id])=>{ window.capture=await (await import('/@id/'+api)).setup(id); },[api,id]);
    const strips=[];
    for(const stop of stops[id]) {
      const b64=await page.evaluate(s=>window.capture(s),stop);
      if(errors.length)throw Error(errors.join('\n'));
      console.log(id,stop);
      strips.push(Buffer.from(b64,'base64'));
    }
    const pixels=Buffer.concat(strips);
    // Readback starts on the bottom row. Invert once for TextureLoader.
    const file='public/assets/env/road-'+id+'.webp';
    await sharp(pixels,{raw:{width:512,height:256*strips.length,channels:4}})
      .removeAlpha().flip().webp({quality:94,smartSubsample:true,effort:5}).toFile(file);
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir,{recursive:true,force:true});
}
