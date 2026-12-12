import { HalfFloatType, type Camera, type Scene, type WebGLRenderer } from 'three';
import { BloomEffect, BrightnessContrastEffect, HueSaturationEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset,
  ToneMappingEffect, ToneMappingMode, VignetteEffect } from 'postprocessing';
import { QUALITY, type Quality } from './quality';
import { RadialRushEffect } from './radialRush';

export type SceneMode = boolean | 'race' | 'showroom';

export function createPostFX(renderer: WebGLRenderer, scene: Scene, camera: Camera, quality: Quality, mode: SceneMode = false) {
  const composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType, multisampling: 0 });
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  composer.addPass(new RenderPass(scene, camera));
  const low = QUALITY[quality].postfx === 'low';
  if (low) composer.addPass(new EffectPass(camera, tone));
  else composer.addPass(new EffectPass(camera,
    new BloomEffect({ intensity: .6, luminanceThreshold: .85, luminanceSmoothing: .2, mipmapBlur: true }),
    new VignetteEffect({ offset: .3, darkness: .45 }), tone));
  if (scene.name === 'valley') {
    composer.addPass(new EffectPass(camera,
      new HueSaturationEffect({ saturation: .15 }), new BrightnessContrastEffect({ contrast: .08 })));
  }
  const preset = quality === 'high' ? SMAAPreset.HIGH : SMAAPreset.MEDIUM;
  // 1.1.6：低画质也用 SMAA（原为 FXAA），远处细边缘更干净。
  const aa = new EffectPass(camera, new SMAAEffect({ preset }));
  composer.addPass(aa);
  const rush = (mode === true || mode === 'race') && new RadialRushEffect();
  const pass = rush && new EffectPass(camera,rush);
  if (pass) composer.addPass(pass);
  function setLaunchRush(value: number) {
    if (mode !== 'race' || !rush || !pass) return;
    rush.strength.value=value;
    pass.enabled=value>0;
    aa.renderToScreen=!pass.enabled;
  }
  setLaunchRush(0);
  // While a menu scene is drawing, leave the visible canvas available to the UI compositor.
  const buffered = mode === true || mode === 'showroom';
  if (buffered) composer.passes[composer.passes.length - 1].renderToScreen = false;
  const swaps = composer.passes.filter(pass => pass.enabled && pass.needsSwap).length;
  const menuBuffer = buffered ? (swaps % 2 ? composer.outputBuffer : composer.inputBuffer) : undefined;
  return Object.assign(composer, { setLaunchRush, menuBuffer });
}
