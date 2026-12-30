import * as THREE from 'three';
import { CopyPass } from 'postprocessing';
import { DynamicResolution } from './dynamicResolution';
import { QUALITY, type Quality } from './quality';
import { createPostFX, type SceneMode } from './postfx';

type Pipeline = ReturnType<typeof createPostFX>;
class MenuCopyPass extends CopyPass {
  constructor(renderer: THREE.WebGLRenderer) {
    super(undefined, false);
    this.initialize(renderer, false, THREE.HalfFloatType);
    this.renderToScreen = true;
  }

  compile(renderer: THREE.WebGLRenderer) { return renderer.compileAsync(this.scene, this.camera); }
}

export interface PreparedMenuScene {
  scene: THREE.Scene; mode: true | 'showroom'; pipeline: Pipeline;
}

export class RaceRenderer {
  readonly renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
  readonly camera = new THREE.PerspectiveCamera(55, 1, 0.1, 2200);
  private composer?: Pipeline;
  private readonly resolution = new DynamicResolution();
  private basePixelRatio = 1;
  private copy?: MenuCopyPass;
  private coldQueue: Promise<unknown> = Promise.resolve();
  private coldBatches = 0;
  private pendingFrame?: THREE.WebGLRenderTarget;
  private scene?: THREE.Scene;
  private menu: SceneMode = false;
  private inFlight: WebGLSync | null = null;
  private worldRevision = 0;
  private submittedRevision = 0;
  private presentedRevision = 0;
  /** Ticket for the first frame submitted after a visual-only scene change. */
  markWorldChange() { return ++this.worldRevision; }
  hasPresentedWorld(ticket:number) { return this.presentedRevision >= ticket; }
  private submittedAt = 0;
  private nextSoftwareFrame = 0;
  readonly software: boolean;
  private firstSoftwareFrame: boolean;

  constructor(root: HTMLElement, public quality: Quality, automatic: boolean) {
    const gl = this.renderer.getContext();
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    this.software = Boolean(extension && /swiftshader|llvmpipe|software rasterizer/i.test(
      String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL))));
    this.firstSoftwareFrame = this.software && automatic;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.info.autoReset = false;
    root.append(this.renderer.domElement);
    this.setQuality(quality);
    window.addEventListener('resize', this.resize);
  }

  setQuality(quality: Quality) {
    this.quality = quality;
    this.renderer.shadowMap.enabled = QUALITY[quality].shadows;
    this.renderer.shadowMap.type = quality === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.pendingFrame = undefined;
    this.composer?.dispose();
    this.composer = undefined;
    this.resize();
    if (this.scene) this.composer = createPostFX(this.renderer, this.scene, this.camera, quality, this.menu);
  }

  private resize = () => {
    const { innerWidth: width, innerHeight: height } = window;
    const ratio = Math.min(window.devicePixelRatio, QUALITY[this.quality].maxPixelRatio);
    // 规格未指定：软件驱动冷启动时先显示一帧较小的完整场景，下一帧恢复所选档位的分辨率。
    const startupRatio = this.firstSoftwareFrame ? Math.sqrt(640 * 360 / (width * height)) : ratio;
    this.resolution.reset();
    this.basePixelRatio = Math.min(ratio, startupRatio);
    this.renderer.setPixelRatio(this.basePixelRatio);
    this.renderer.setSize(width, height);
    this.pendingFrame = undefined;
    this.composer?.setSize(width, height);
    this.camera.far = QUALITY[this.quality].viewDistance;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  };

  setScene(scene?: THREE.Scene, menu: SceneMode = false, prepared?: Pipeline) {
    this.pendingFrame = undefined;
    this.composer?.dispose();
    if (this.resolution.scale !== 1) this.renderer.setPixelRatio(this.basePixelRatio);
    this.resolution.reset();
    this.scene = scene;
    this.menu = menu;
    this.composer = prepared ?? (scene && createPostFX(this.renderer, scene, this.camera, this.quality, menu));
    if (this.inFlight) (this.renderer.getContext() as WebGL2RenderingContext).deleteSync(this.inFlight);
    this.inFlight = null;
    this.nextSoftwareFrame = 0;
    delete this.renderer.domElement.dataset.ready;
    this.renderer.renderLists.dispose();
  }

  /** 取下当前菜单场景但不释放它的后期管线，之后可以原样交回 activateMenuScene；释放由调用方负责。 */
  detachMenuScene(): PreparedMenuScene | undefined {
    const { scene, composer: pipeline, menu: mode } = this;
    if (!scene || !pipeline?.menuBuffer || (mode !== true && mode !== 'showroom')) return undefined;
    this.composer = undefined;
    this.setScene();
    return { scene, mode, pipeline };
  }

  prepareScene(scene: THREE.Scene, menu: boolean | 'race' = false) {
    if (this.renderer.getContext().isContextLost()) throw new Error('WebGL context is lost');
    this.setScene(scene, menu);
    this.composer!.warmLaunch();
    const previous = this.renderer.getRenderTarget();
    // Compile the same linear HDR shaders used by RenderPass on the first frame.
    this.renderer.setRenderTarget(this.composer!.inputBuffer);
    try {
      return this.renderer.compileAsync(scene, this.camera);
    } finally {
      this.renderer.setRenderTarget(previous);
    }
  }

  async warmMenuScene(scene: THREE.Scene, camera: THREE.PerspectiveCamera, mode: true | 'showroom',
    signal: AbortSignal, park?: () => void): Promise<PreparedMenuScene> {
    signal.throwIfAborted();
    const r = this.renderer;
    const pipeline = await this.coldBatch(signal, () => createPostFX(r, scene, camera, this.quality, mode));
    try {
      await this.coldBatch(signal, () => {
        const target = r.getRenderTarget();
        try {
          r.setRenderTarget(null);
          this.copy ??= new MenuCopyPass(r);
          const copyCompiled = this.copy.compile(r);
          r.setRenderTarget(pipeline.inputBuffer);
          return Promise.all([copyCompiled, r.compileAsync(scene, camera)]);
        } finally { r.setRenderTarget(target); }
      });
      await this.coldBatch(signal, () => {
        const target = r.getRenderTarget();
        try {
          // Link and use every pass before issuing a full-resolution frame. Otherwise looking
          // up uniforms in a new program can synchronously drain the previous expensive pass.
          pipeline.inputBuffer.setSize(16, 16);
          pipeline.outputBuffer.setSize(16, 16);
          for (const pass of pipeline.passes) pass.setSize(16, 16);
          const shadows: THREE.DirectionalLightShadow[] = [];
          scene.traverse(node => {
            if (node instanceof THREE.DirectionalLight && node.castShadow) shadows.push(node.shadow);
          });
          const sizes = shadows.map(shadow => shadow.mapSize.clone());
          try {
            for (const shadow of shadows) shadow.mapSize.set(16, 16);
            pipeline.render(0);
          } finally {
            shadows.forEach((shadow, i) => {
              shadow.dispose();
              shadow.map = null;
              shadow.mapSize.copy(sizes[i]);
            });
          }
          park?.();
          pipeline.setSize(innerWidth, innerHeight);
        } finally { r.setRenderTarget(target); }
      });
      await this.coldBatch(signal, () => {
        const target = r.getRenderTarget();
        try { pipeline.render(0); }
        finally { r.setRenderTarget(target); }
      });
      await this.waitForGpu(signal);
      return { scene, mode, pipeline };
    } catch (error) { pipeline.dispose(); throw error; }
  }

  // Give each cold batch the next free GPU slot. A synchronous uniform lookup must not
  // sit behind another complete track frame. DOM animation and input continue meanwhile.
  private coldBatch<T>(signal: AbortSignal, work: () => T) {
    this.coldBatches++;
    const batch = this.coldQueue.then(async () => {
      signal.throwIfAborted();
      await this.waitForGpu(signal);
      return work();
    });
    this.coldQueue = batch.catch(() => {});
    return batch.finally(() => { this.coldBatches--; });
  }

  private async waitForGpu(signal: AbortSignal) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (fence) {
      try {
        while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) {
          signal.throwIfAborted();
          await new Promise(resolve => setTimeout(resolve, 8));
        }
      } finally { gl.deleteSync(fence); }
    }
    signal.throwIfAborted();
  }

  activateMenuScene({ scene, mode, pipeline }: PreparedMenuScene) {
    this.setScene(scene, mode, pipeline);
    pipeline.setMainCamera(this.camera);
    this.present(pipeline.menuBuffer!);
    pipeline.setSize(innerWidth, innerHeight);
    this.renderer.domElement.dataset.ready = 'true';
  }

  private present(frame: THREE.WebGLRenderTarget) {
    this.copy ??= new MenuCopyPass(this.renderer);
    this.copy.render(this.renderer, frame, null, 0, false);
  }

  setLaunchRush(strength: number) { this.composer?.setLaunchRush(strength); }

  invalidateContext() {
    // A fence from the lost context cannot be polled after restoration.
    this.inFlight = null;
    this.pendingFrame = undefined;
    this.nextSoftwareFrame = 0;
    delete this.renderer.domElement.dataset.ready;
  }

  draw(dt: number, touchDriving = false) {
    if (!this.composer) return;
    const adaptive = touchDriving && this.quality === 'medium';
    if (!adaptive) this.resolution.suspend();
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl.isContextLost()) return;
    const canvas = this.renderer.domElement;
    if (this.inFlight) {
      const status = gl.clientWaitSync(this.inFlight, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) return;
      gl.deleteSync(this.inFlight);
      this.inFlight = null;
      if (status !== gl.WAIT_FAILED) {
        if (this.pendingFrame) this.present(this.pendingFrame);
        canvas.dataset.ready = 'true';
        this.presentedRevision=this.submittedRevision;
      }
      this.pendingFrame = undefined;
      if (this.software) {
        // 规格未指定：纯软件光栅化与物理争用 CPU，给输入和物理留出上一帧的绘制时间。
        const now = performance.now();
        this.nextSoftwareFrame = now + Math.min(500, now - this.submittedAt);
      }
    }
    if (this.coldBatches && this.composer.menuBuffer) return;
    this.submittedAt = performance.now();
    if (this.software && this.submittedAt < this.nextSoftwareFrame) return;
    if (this.firstSoftwareFrame && canvas.dataset.ready) {
      this.firstSoftwareFrame = false;
      this.resize();
    }
    // GPU 忙时跳过的 RAF 不算新帧。只在旧帧完成后、绘制新帧之前改尺寸。
    if (adaptive && this.resolution.sample(this.submittedAt)) {
      this.renderer.setPixelRatio(this.basePixelRatio * this.resolution.scale);
      this.composer.setSize(innerWidth, innerHeight);
    }
    this.renderer.info.reset();
    this.submittedRevision=this.worldRevision;
    this.composer.render(dt);
    this.pendingFrame = this.composer.menuBuffer;
    if (this.pendingFrame) this.renderer.setRenderTarget(null);
    this.inFlight = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!this.inFlight && !gl.isContextLost()) {
      if (this.pendingFrame) this.present(this.pendingFrame);
      this.pendingFrame = undefined;
      canvas.dataset.ready = 'true';
      this.presentedRevision=this.submittedRevision;
    }
  }

  dispose() {
    window.removeEventListener('resize', this.resize);
    this.setScene();
    this.copy?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
