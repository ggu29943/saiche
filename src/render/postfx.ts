import { HalfFloatType, Vector4, type Camera, type Scene, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { BloomEffect, BrightnessContrastEffect, HueSaturationEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, SMAAPreset,
  ToneMappingEffect, ToneMappingMode, VignetteEffect } from 'postprocessing';
import { QUALITY, type Quality } from './quality';
import { RadialRushEffect } from './radialRush';

export type SceneMode = boolean | 'race' | 'showroom';

// 规格未指定：中画质驾驶时从半宽、半高提取亮部，少一级缩放后保留原来最远的光晕。
class HalfSizeBloom extends BloomEffect {
  override setSize(width: number, height: number) {
    super.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
  }
}

// 规格未指定：倒计时后 SMAA 从直出屏幕切到离屏缓冲，起步特效接管屏幕。两个变体
// 都在加载时用空裁剪区走一次实际材质，预取 uniform，不执行整屏采样。
class LaunchPass extends EffectPass {
  warm(renderer: WebGLRenderer, target: WebGLRenderTarget | null) {
    renderer.setRenderTarget(target);
    renderer.setScissor(0, 0, 0, 0);
    renderer.setScissorTest(true);
    renderer.render(this.scene, this.camera);
  }
}

export function createPostFX(renderer: WebGLRenderer, scene: Scene, camera: Camera, quality: Quality, mode: SceneMode = false) {
  const composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType, multisampling: 0 });
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  composer.addPass(new RenderPass(scene, camera));
  const compact = quality === 'medium' && (mode === 'race' || mode === false);
  // The old display-space adjustment is part of the disc palette. The
  // sunlit road now gets its contrast from direct and scattered light.
  // Switching worlds changes two uniforms, not the compiled pass graph.
  const grade: (HueSaturationEffect | BrightnessContrastEffect)[] = [];
  if (scene.userData.endless) {
    const colour = new HueSaturationEffect();
    const toneCurve = new BrightnessContrastEffect();
    colour.update = () => {
      colour.saturation = scene.userData.accretion ? .15 : 0;
      toneCurve.contrast = scene.userData.accretion ? .08 : 0;
    };
    grade.push(colour, toneCurve);
  }
  if (QUALITY[quality].postfx === 'low') composer.addPass(new EffectPass(camera, tone));
  else {
    const options = { intensity: .6, luminanceThreshold: .85, luminanceSmoothing: .2, mipmapBlur: true };
    const bloom = compact ? new HalfSizeBloom({ ...options, levels: 7 }) : new BloomEffect(options);
    const vignette = new VignetteEffect({ offset: .3, darkness: .45 });
    // 保持调色在 ACES 之后，中画质共用一次全屏读写。
    composer.addPass(new EffectPass(camera, bloom, vignette, tone, ...(compact ? grade : [])));
  }
  if (!compact && grade.length) composer.addPass(new EffectPass(camera, ...grade));
  const preset = quality === 'high' ? SMAAPreset.HIGH : SMAAPreset.MEDIUM;
  // 1.1.6：低画质也用 SMAA（原为 FXAA），远处细边缘更干净。
  const aa = new LaunchPass(camera, new SMAAEffect({ preset }));
  composer.addPass(aa);
  const rush = (mode === true || mode === 'race') && new RadialRushEffect();
  const pass = rush && new LaunchPass(camera, rush);
  if (pass) composer.addPass(pass);
  function warmLaunch() {
    if (mode !== 'race' || !pass) return;
    const target = renderer.getRenderTarget();
    const scissor = renderer.getScissor(new Vector4());
    const scissorTest = renderer.getScissorTest();
    try {
      aa.warm(renderer, composer.outputBuffer);
      pass.warm(renderer, null);
    } finally {
      renderer.setScissor(scissor);
      renderer.setScissorTest(scissorTest);
      renderer.setRenderTarget(target);
    }
  }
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
  return Object.assign(composer, { setLaunchRush, warmLaunch, menuBuffer });
}
