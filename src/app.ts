import type * as THREE from 'three';
import { RaceRenderer, type PreparedMenuScene } from './render/renderer';
import { CameraRig } from './render/cameraRig';
import { menuIdle, MenuPreload, streamMenuAssets } from './game/menuPreload';
import { StartupProgress, type StartupStep } from './game/startupProgress';
import { buildTrackScene } from './render/trackScene';
import { TrackViewer } from './render/trackViewer';
import { Track } from './track/track';
import { AssetManager } from './assets/assetManager';
import { buildRaceScene, type LoadProgress, type RaceScene } from './game/raceScene';
import type { CarConfig } from './physics/types';
import { AutoQuality, initialQuality, watchQualityOption, type Quality } from './render/quality';
import * as settings from './game/settings';
import { DriveScene, type Opponent } from './game/driveScene';
import type { OnlineSession } from './game/onlineSession';
import { OnlineRace } from './game/onlineRace';
import type { CarId } from './net/protocol';
import { friendFrames, friendsOn } from './game/ghostLibrary';
import { CarView } from './render/carView';
import type { DemoDrive } from './game/menuDriver';
import { CARS, TRACKS, trackData, type SoloTrackId } from './data';
import type { DebugApi } from './debug/debugApi';
import { Menu, type MenuId } from './ui/menu';
import { Showroom } from './render/showroom';
import { menuTrack, type Selection } from './ui/selection';
import { StatsPanel } from './ui/statsPanel';
import { InputManager } from './input/inputManager';
import { TouchOverlay } from './ui/touchOverlay';
import { RotateScreen } from './ui/screens/rotate';
import { AudioEngine } from './audio/audioEngine';
import { h } from './ui/dom';
import { S } from './ui/strings';

type TrackId = Track['data']['id'];
type DriveSelection = { cfg: CarConfig; paintIndex: number; demo?: DemoDrive };
type ParkedBackdrop = { trackId: TrackId; drive: DriveScene; view: PreparedMenuScene; quality: Quality;
  pose: { position: THREE.Vector3; quaternion: THREE.Quaternion; fov: number } };
const menuDrives: Record<TrackId, { cfg: CarConfig; paintIndex: number; demo: DemoDrive }> = {
  // 规格未指定：在能看到海湾和山坡的路段开始演示行驶。
  coast: { cfg: CARS.coupe, paintIndex: 0,
    demo: { spawnS: 1570, framing: { distance: 5.3, height: 1.72, lookAhead: 1.1, lookHeight: .45,
      fov: 58, speedFov: 5, left: 2.2, lookLeft: 1.15 } } },
  valley: { cfg: CARS.rally, paintIndex: 1,
    demo: { spawnS: 1470, framing: { distance: 7.15, height: 2.06, lookAhead: .95, lookHeight: -.68,
      fov: 57, speedFov: 5, left: 3.2, lookLeft: 2.75 } } },
};

const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

export class App {
  private drive?: DriveScene;
  // 联机（1.3.0）：当前房间、本地正在加载或进行的比赛编号、是否已告诉服务器加载完成。
  private online?: OnlineSession;
  private offOnline?: () => void;
  private onlineRace = -1;
  private onlineLoaded = false;
  /** 上一次同步时服务器是否已确认全房暂停。 */
  private roomPaused = false;
  private tapBlocked = false;
  private viewer?: TrackViewer;
  private display?: RaceRenderer;
  private generation = 0;
  private sceneQueue = Promise.resolve();
  private readonly coarse = matchMedia('(pointer: coarse)').matches;
  private readonly forced?: Quality;
  private sampler?: AutoQuality;
  private readonly cycleLimit: number;
  private switches = 0;
  private cycleTimer?: number;
  private reported = false;
  private menu?: Menu;
  private raceLoading?: Promise<void>;
  private requestedBackdrop?: TrackId;
  private trackRequest?: { trackId: SoloTrackId; selection?: DriveSelection };
  private demo = false;
  private showroom?: Showroom;
  // 暂存的菜单赛道背景（标题页海岸、主菜单山谷各一份）。切回时直接复用，不再当场重建（重建会让画面停住 0.5～1 秒）。
  private readonly parked: Partial<Record<TrackId, ParkedBackdrop>> = {};
  // 离开选车页时暂存的展厅，再次进入时直接复用，不在主菜单后台重建。
  private parkedRoom?: { room: Showroom; quality: Quality };
  private readonly roomPreload = new MenuPreload(signal => this.prepareShowroom(signal));
  private readonly backgrounds = {
    coast: new MenuPreload(signal => this.prepareBackdrop('coast', signal)),
    valley: new MenuPreload(signal => this.prepareBackdrop('valley', signal)),
  };
  private readonly selection: Selection = { carId: 'hatch', trackId: 'valley' };
  // 标题页等这几样后台准备完成再开放「开始」，避免点了以后菜单边加载边卡。
  private readonly startup = new StartupProgress();
  private readonly input = new InputManager();
  private readonly touch = new TouchOverlay(this.input.touch, this.input.activateTouch);
  private readonly rotate = new RotateScreen();
  private readonly graphicsStatus = h('div', { class: 'graphics-status', role: 'status', hidden: true }, [S.graphics.restoring]);
  private graphicsEpoch = 0;
  private readonly audio = new AudioEngine();
  private readonly stats?: StatsPanel;
  private readonly intervals: number[] = [];
  private previous = performance.now();
  private previousRender?: number;
  private stepsSinceRender = 0;
  private fps = 0;
  constructor(readonly game: HTMLElement, private readonly ui: HTMLElement) {
    this.input.setEnabled(false);
    this.ui.append(this.touch.element, this.rotate.element, this.graphicsStatus);
    this.syncPresentation();
    const saved = settings.load();
    this.audio.setVolume(saved.volume);
    const params = new URLSearchParams(location.search);
    const requestedTrack = params.get('track');
    const track: SoloTrackId = requestedTrack === 'coast' || requestedTrack === 'endless' ? requestedTrack : 'valley';
    const q = params.get('q');
    this.forced = q === 'low' || q === 'medium' || q === 'high' ? q : undefined;
    const cycles = params.get('view') === 'drive' ? Number(params.get('cycle')) : 0;
    this.cycleLimit = Number.isSafeInteger(cycles) && cycles > 0 ? cycles : 0;
    if (params.get('view') === 'drive') {
      const id = params.get('car');
      const cfg = id === 'coupe' || id === 'rally' ? CARS[id] : CARS.hatch;
      const paintIndex = Number(params.get('paint') ?? saved.paint[cfg.id]);
      void this.openTrack(track, { cfg, paintIndex });
    } else if (params.get('view') === 'track') {
      void this.openTrack(track);
    } else {
      this.menu = this.createMenu();
      void this.menu.show('title');
      // 规格未指定：20 s 仍未准备完（WebGL 丢失、加载失败等）就放行，不把玩家挡在标题页。
      window.setTimeout(() => this.startup.finish(), 20000);
    }
    let defaultCamera = saved.camera;
    const qualityChanged = watchQualityOption(saved.quality, this.applyQuality);
    settings.onChange(next => {
      this.audio.setVolume(next.volume);
      qualityChanged(next.quality);
      if (defaultCamera !== next.camera && this.drive?.race?.phase === 'racing') {
        this.drive.camera.mode = next.camera;
        this.drive.camera.reset();
      }
      defaultCamera = next.camera;
    });
    document.addEventListener('visibilitychange', this.visibilityChanged);
    if (params.get('stats') === '1') this.stats = new StatsPanel(ui);
    const debug: DebugApi = {
      state: () => ({
        screen: this.menu?.id ?? (this.drive && !this.demo ? 'drive' : this.viewer ? 'track' : 'loading'),
        trackId: this.menu?.id === 'trackSelect' || this.menu?.id === 'loading' ? this.selection.trackId : this.drive?.track.data.endless || this.viewer?.track.data.endless ? 'endless' : this.drive?.track.data.id ?? this.viewer?.track.data.id ?? null,
        endlessWorld: this.drive?.track.data.endless ? (this.drive.track.accretion ? 'accretion' : 'road') : null,
        endlessRail: this.drive?.endlessRailState ?? null,
        cameraMode: this.drive?.camera.mode ?? null,
        cameraPosition: this.display ? this.display.camera.position.toArray() : [0,0,0],
        carId: this.menu?.id === 'carSelect' || this.menu?.id === 'trackSelect' || this.menu?.id === 'loading'
          ? this.selection.carId : this.drive?.vehicle.cfg.id ?? null,
        carModel: this.showroom?.car?.source ?? this.drive?.car.source ?? null,
        paint: this.showroom?.car?.selectedPaint ?? this.drive?.car.selectedPaint ?? null,
        speedKmh: this.drive?.vehicle.speedKmh() ?? 0,
        rpm: this.drive?.vehicle.rpm ?? 0, gear: this.drive?.vehicle.gear ?? 0,
        pos: this.drive ? [...this.drive.vehicle.pos] : [0,0,0],
        renderFrame: this.display?.renderer.info.render.frame ?? 0,
        drawCalls: this.display?.renderer.info.render.calls ?? 0,
        triangles: this.display?.renderer.info.render.triangles ?? 0,
        peakCarImpact: this.drive?.online?.peakCarImpact ?? 0,
        q: this.drive ? [...this.drive.vehicle.q] : [1,0,0,0],
        lap: this.drive?.race?.timer.lap ?? 0, lapTimeMs: Math.round((this.drive?.race?.timer.lapTime ?? 0)*1000),
        lastLapMs: this.drive?.race?.timer.laps.at(-1)?.timeMs ?? null, bestLapMs: this.drive?.race?.best?.lapMs ?? null,
        lapInvalid: this.drive?.race?.timer.invalid ?? this.drive?.lapInvalid ?? false, progressS: this.drive?.progressS ?? 0, fps: this.fps, quality: this.display?.quality ?? 'medium',
        onlinePaths: this.online?.paths() ?? {},
      }),
      onlineCars: () => this.drive?.online?.inspectCars() ?? [],
      setPaint: index => {
        if (this.menu?.id === 'carSelect') this.menu.carSelect.paint(index);
        else this.drive?.car.setPaint(index);
      },
      startRace: (track, car) => this.startRace(track, car),
      setInputOverride: input => { if (this.drive && !this.demo) this.drive.override = input; },
      skipCountdown: () => { if (this.menu?.id === 'countdown') this.drive?.race?.go(); },
      ...(import.meta.env.VITE_SCENERY_INSPECTION === '1' && params.get('view') === 'drive' ? {
        inspectCamera: (view: import('./debug/debugApi').InspectionView | null) => {
          if (this.drive && !this.demo && !this.drive.online) this.drive.inspectionView = view;
        },
      } : {}),
    };
    window.__apex = debug;
    window.addEventListener('resize', this.syncPresentation);
    window.addEventListener('touchstart', this.syncPresentation, { passive: true });
    // Chromium 等待触摸手势判定时会推迟 WebGLSync 的状态更新，导致 draw() 连续跳帧。
    // 规格未指定：驾驶时接管按键和空白赛道的 touchstart，单独取消 pointerdown 无效。
    const claimDrivingTouch = (event: TouchEvent) => {
      if (!this.touch.element.hidden && event.cancelable) event.preventDefault();
    };
    this.touch.element.addEventListener('touchstart', claimDrivingTouch, { passive: false });
    this.game.addEventListener('touchstart', claimDrivingTouch, { passive: false });
    this.previous = performance.now();
    requestAnimationFrame(this.frame);
  }
  get menuId() { return this.menu?.id; }

  private createMenu() {
    return new Menu(this.ui, this.changeMenu, this.selection, () => this.showroom, () => this.drive,
      this.input, this.audio, this.touch, this.startup, () => this.prepareRoom(), id => {
        if (id === 'mainMenu') this.backgrounds.coast.cancel();
        if (id === 'carSelect') {
          this.backgrounds.valley.cancel();
          if (this.drive?.track.data.id !== 'valley') this.requestedBackdrop = undefined;
        }
        if (id === 'loading') this.clearPreloads();
      }, session => this.setOnline(session));
  }

  private setOnline(session: OnlineSession | undefined) {
    if (session === this.online) return;
    this.offOnline?.();
    this.offOnline = undefined;
    this.online = session;
    this.onlineRace = -1;
    this.onlineLoaded = false;
    if (session) this.offOnline = session.subscribe(this.onlineUpdate);
  }

  /** 房间状态一变就看看要不要切画面：开始加载、开始倒计时、显示结算。 */
  private onlineUpdate = () => {
    const session = this.online, menu = this.menu;
    if (!session || !menu) return;
    const { room } = session, me = session.me, id = menu.id;
    if (room.phase === 'loading' && me?.status === 'loading' && room.race !== this.onlineRace) {
      this.onlineRace = room.race;
      this.onlineLoaded = false;
      this.selection.trackId = room.track;
      this.selection.carId = me.car;
      this.selection.opponent = undefined;
      void menu.show('loading');
      return;
    }
    if (room.race !== this.onlineRace) return;
    // 软件渲染时物理定时器独立于 RAF。收到暂停广播就停步，不能再等下一帧。
    if (room.phase === 'racing') this.syncOnlinePause();
    if (id === 'loading' && (session.status === 'closed' || me?.status === 'dnf')) {
      // 加载超时或重连耗尽时不能再用迟到的首帧触发发车。
      void menu.show('room');
      return;
    }
    if (me?.status === 'racing' && (room.phase === 'countdown' || room.phase === 'racing') &&
        id === 'loading' && this.onlineLoaded && this.drive?.online) {
      void menu.show('countdown');
      return;
    }
    const inRace = id === 'loading' || id === 'countdown' || id === 'racing' || id === 'paused' || id === 'settings';
    if (room.phase === 'lobby' && room.results?.race === this.onlineRace && inRace && (id !== 'settings' || this.drive?.online)) {
      if (id === 'loading') ++this.generation;
      if (this.drive?.online) {
        this.drive.hold = false;
        this.drive.setPaused(true);
      }
      void menu.show('onlineResults');
    }
  };

  /** 防沉迷只暂停本机。房主也不走按键暂停的房间广播。 */
  setTapBlocked(blocked: boolean) {
    this.tapBlocked = blocked;
    this.previous = performance.now();
    this.previousRender = undefined;
    this.syncPresentation();
    this.syncAudioPause();
  }

  private syncPresentation = () => {
    const available = this.input.touchAvailable;
    const portrait = available && innerHeight > innerWidth;
    const blocked = portrait || !this.graphicsStatus.hidden || document.visibilityState === 'hidden';
    const driving = this.menu?.id === 'racing' || (!this.menu && this.drive && !this.demo);
    this.ui.toggleAttribute('data-touch', available);
    this.menu?.setBlocked(blocked || this.tapBlocked);
    this.rotate.setVisible(portrait);
    if (portrait) this.pauseRace();
    this.drive?.setSuspended(blocked);
    this.drive?.setPersonalPaused(this.tapBlocked);
    this.touch.setVisible(available && Boolean(driving) && !blocked && !this.tapBlocked);
    return blocked;
  };

  private syncAudioPause() {
    const id = this.menu?.id, drive = this.drive;
    const racePaused = id === 'paused' || (id !== 'results' && drive?.race && drive.frozen);
    this.audio.setPaused(this.tapBlocked || Boolean(racePaused) || !this.rotate.element.hidden ||
      !this.graphicsStatus.hidden || document.visibilityState === 'hidden');
  }

  private visibilityChanged = () => {
    this.previous = performance.now();
    this.previousRender = undefined;
    if (document.visibilityState === 'hidden') this.pauseRace();
    this.syncPresentation();
    this.syncAudioPause();
  };

  private getDisplay(quality: Quality, automatic: boolean) {
    if (!this.display) {
      const display = new RaceRenderer(this.game, quality, automatic);
      const canvas = display.renderer.domElement;
      canvas.addEventListener('webglcontextlost', this.contextLost);
      canvas.addEventListener('webglcontextrestored', this.contextRestored);
      this.display = display;
    }
    return this.display;
  }

  private contextLost = (event: Event) => {
    event.preventDefault();
    this.graphicsEpoch++;
    this.clearPreloads();
    this.disposeParked();
    this.display?.invalidateContext();
    this.graphicsStatus.textContent = S.graphics.restoring;
    this.graphicsStatus.hidden = false;
    window.clearTimeout(this.cycleTimer);
    this.reported = false;
    if (this.drive?.race && this.menu?.id !== 'results') {
      this.drive.setPaused(true);
      void this.menu?.show('paused');
    }
    this.syncPresentation();
    this.syncAudioPause();
  };

  private contextRestored = () => {
    const epoch = this.graphicsEpoch;
    this.sceneQueue = this.sceneQueue.then(() => this.rebuildGraphics(epoch)).catch(error => {
      if (epoch !== this.graphicsEpoch) return;
      this.graphicsStatus.textContent = S.graphics.failed;
      console.warn('[graphics] Could not rebuild the scene', error);
    });
  };

  private async rebuildGraphics(epoch: number) {
    const display = this.display;
    if (!display || epoch !== this.graphicsEpoch || this.graphicsStatus.hidden) return;
    const generation = this.generation, drive = this.drive, request = this.trackRequest;
    const retryLoad = this.menu?.id === 'loading' && (!drive || this.demo);
    if (drive && !retryLoad) {
      const { track, world, vehicle } = drive;
      const trackId = track.data.id;
      // GPU-only resources such as the environment maps must be regenerated.
      // The current practice session keeps its vehicle, lap timer and ghost.
      const level = await buildRaceScene(trackId, vehicle.cfg.id, {
        display, manager: new AssetManager(import.meta.env.BASE_URL + 'assets/'),
        paint: drive.car.selectedPaint, demo: this.demo ? menuDrives[trackId].demo : undefined,
        restore: { track, world },
      }, display.quality);
      if (epoch !== this.graphicsEpoch || generation !== this.generation) {
        display.setScene();
        level.dispose();
        return;
      }
      drive.replaceLevel(level);
    } else if (this.menu?.id === 'carSelect') {
      this.unloadTrack();
      await this.enterShowroom(generation);
    } else if (request && !retryLoad) {
      await this.loadTrack(request.trackId, generation, request.selection);
    }
    if (epoch !== this.graphicsEpoch) return;
    this.graphicsStatus.hidden = true;
    this.visibilityChanged();
    if (retryLoad && this.menu?.id === 'loading') this.changeMenu('loading');
  }

  private async startRace(trackId: SoloTrackId, carId: CarConfig['id']) {
    this.selection.trackId=trackId; this.selection.carId=carId;
    this.menu ??= this.createMenu();
    if (this.menu.id==='loading') this.changeMenu('loading');
    else await this.menu.show('loading');
    await this.raceLoading;
  }

  /** 只释放当前画面，暂存的菜单场景由 disposeParked 单独管理。 */
  private unloadTrack() {
    this.audio.endRace();
    this.stepsSinceRender = 0;
    window.clearTimeout(this.cycleTimer);
    this.cycleTimer = undefined;
    this.sampler = undefined;
    this.reported = false;
    this.display?.setScene();
    this.showroom?.dispose();
    this.showroom = undefined;
    this.drive?.dispose();
    this.viewer?.dispose();
    this.drive = undefined;
    this.viewer = undefined;
    this.demo = false;
  }

  private targetQuality(quality = settings.get().quality): Quality {
    return this.forced ?? (quality === 'auto' ? initialQuality(this.coarse) : quality);
  }

  private applyQuality = (option: settings.QualityLevel) => {
    if (this.forced || !this.drive) return;
    const tier = this.targetQuality(option);
    if (option !== 'auto' || this.demo) this.sampler = undefined;
    else this.sampler = new AutoQuality(this.coarse);
    if (this.display?.quality !== tier) {
      this.clearPreloads();
      this.drive.setQuality(tier);
    }
  };

  /** explicit：玩家自己按了暂停（按钮、Esc、手柄），不是切后台或竖屏。 */
  private pauseRace = (explicit = false) => {
    if (this.tapBlocked || this.menu?.id !== 'racing' || !this.drive?.race || this.drive.frozen) return;
    this.drive.pauseForMenu(explicit);
    if (!this.drive.online) this.audio.setPaused(true);
    void this.menu.show('paused');
  };

  /** 房主暂停：服务器一确认就把车定住（物理整个停下，速度原样保留）；恢复倒数结束时所有人同时放开。 */
  private syncOnlinePause() {
    const drive = this.drive, menu = this.menu;
    const frozen = Boolean(drive?.online && drive.race && menu && drive.online.session.frozen());
    if (frozen === this.roomPaused) return;
    this.roomPaused = frozen;
    if (!drive || !menu) return;
    if (frozen) {
      drive.hold = false;
      if (!drive.frozen) {
        drive.setPaused(true);
        if (menu.id === 'racing') void menu.show('paused');
      }
    } else if (menu.id === 'paused' || menu.id === 'racing') {
      drive.setPaused(false);
      if (menu.id === 'paused') void menu.show('racing');
    }
  }

  private changeMenu = (id: MenuId) => {
    if (id === 'paused' || id === 'results' || id === 'onlineResults' || (id === 'settings' && this.drive?.race)) {
      if (id === 'results' || id === 'onlineResults') this.audio.endRace();
      this.syncAudioPause();
      return;
    }
    if (id === 'countdown') {
      if (this.drive) this.audio.startRace(this.drive.vehicle.cfg);
      this.drive?.startGrid(count => {
        this.syncAudioPause();
        this.menu?.signal(count);
        this.menu?.countdown.update(count,0);
        if (count === 4 && this.menu?.id === 'countdown') {
          if (this.drive) this.drive.camera.mode=settings.get().camera;
          void this.menu?.show('racing');
        }
      });
      return;
    }
    if (id === 'racing') {
      // 房主暂停期间不能自己回到比赛：车要一直定住，等恢复倒数结束。
      if (this.drive?.online?.session.frozen()) { void this.menu?.show('paused'); return; }
      if (this.drive) this.drive.hold = false;
      if (this.drive?.frozen) this.drive.setPaused(false);
      this.menu?.countdown.update(4, this.drive?.race?.timer.raceTime ?? 0);
      if (this.syncPresentation()) this.pauseRace();
      this.syncAudioPause();
      return;
    }
    // 离开结算页就释放比赛，避免旧画布的 data-ready 盖过山谷首帧前的预览。
    if ((id === 'mainMenu' || id === 'room') && (this.drive?.race || this.drive?.online)) this.unloadTrack();
    this.syncAudioPause();
    if (id === 'loading') this.raceLoading = this.loadGrid();
    else if (id === 'carSelect' || id === 'trackSelect') this.showSelection(id);
    else this.showBackdrop(id);
  };

  /** 本地和联机共用发车前的首帧预热。联机只有收到服务器发车时间后才进入倒计时。 */
  private async loadGrid() {
    this.clearPreloads();
    this.requestedBackdrop = undefined;
    const { trackId, carId } = this.selection;
    this.audio.prepareRace(carId);
    const progress: LoadProgress = (value, step) => this.menu?.loading.update(value, step);
    const loading = this.openTrack(trackId, { cfg: CARS[carId], paintIndex: settings.get().paint[carId] }, progress);
    const generation = this.generation;
    await loading;
    // 保持在 shaders 阶段，直到用正式的发车相机、阴影和后期通道绘制完首帧。
    while (generation === this.generation && this.drive && !this.demo && !this.display?.renderer.domElement.dataset.ready) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    }
    if (generation !== this.generation || this.menu?.id !== 'loading' || !this.drive || this.demo) return;
    progress(1, 'shaders');
    if (!this.drive.online) return this.menu.show('countdown');
    this.drive.online.session.loaded();
    this.onlineLoaded = true;
    this.menu.loading.waiting(S.online.loadingOthers);
    this.onlineUpdate();
  }

  private showSelection(id: 'carSelect' | 'trackSelect') {
    this.requestedBackdrop = undefined;
    this.trackRequest = undefined;
    const generation = ++this.generation;
    this.backgrounds.coast.cancel();
    this.backgrounds.valley.cancel();
    this.sceneQueue = this.sceneQueue.then(async () => {
      if (generation !== this.generation) return;
      if (id === 'carSelect') await this.enterShowroom(generation);
      else {
        this.parkShowroom();
        this.unloadTrack();
      }
    }).catch(this.preloadError);
  }

  private showBackdrop(id: MenuId) {
    const trackId = id === 'title' ? 'coast' : 'valley';
    menuIdle(() => {
      if (this.menu?.id !== id || !this.graphicsStatus.hidden) return;
      if (id === 'title') {
        this.preloadStartup('showroom', () => this.prepareRoom());
        this.audio.prepareMenuAudio();
        for (const track of ['coast', 'valley'] as const) menuTrack(track);
        // 复用同一个预加载任务，山谷的下载无需等待海岸画面编译完成。
        if (streamMenuAssets() || this.drive?.track.data.id === 'coast') this.preloadValley();
      }
      if (id === 'mainMenu') void this.prepareRoom().catch(this.preloadError);
    });
    if (this.requestedBackdrop === trackId) return;
    this.requestedBackdrop = trackId;
    this.trackRequest = { trackId, selection: menuDrives[trackId] };
    if (trackId === 'valley') this.backgrounds.coast.cancel();
    const generation = ++this.generation;
    this.sceneQueue = this.sceneQueue.then(async () => {
      if (generation !== this.generation) return;
      if (id === 'title' && !this.display) await new Promise<void>(resolve => menuIdle(resolve));
      if (generation !== this.generation) return;
      if (this.restoreBackdrop(trackId)) {
        if (trackId === 'coast') this.startup.mark('backdrop');
        return;
      }
      const { level, view, dispose } = await this.backgrounds[trackId].take();
      if (generation !== this.generation) { dispose(); return; }
      this.parkBackdrop();
      this.parkShowroom();
      this.unloadTrack();
      const display = this.display!;
      display.activateMenuScene(view);
      this.demo = true;
      this.drive = new DriveScene(display, level, this.input, menuDrives[trackId].demo);
      if (trackId === 'coast') {
        this.startup.mark('backdrop');
        if (!streamMenuAssets()) menuIdle(() => {
          if (this.menu?.id === 'title' && this.graphicsStatus.hidden) this.preloadValley();
        });
      }
      this.previous = performance.now();
      this.previousRender = undefined;
      this.intervals.length = 0;
      this.syncPresentation();
    }).catch(error => {
      this.preloadError(error);
      if (trackId === 'coast' && !isAbort(error)) this.startup.mark('backdrop');
    });
  }

  private preloadValley() {
    this.preloadStartup('valley', () => this.parked.valley ? Promise.resolve() : this.backgrounds.valley.get());
  }

  /** 后台准备一项启动内容；失败也算完成，之后按需现场构建，不把玩家挡在标题页。 */
  private preloadStartup(step: StartupStep, load: () => Promise<unknown>) {
    void load().then(() => this.startup.mark(step), error => {
      this.preloadError(error);
      if (!isAbort(error)) this.startup.mark(step);
    });
  }

  private preloadError = (error: unknown) => {
    if (!isAbort(error)) console.warn('[menu scene]', error);
  };

  private clearPreloads() {
    this.roomPreload.cancel();
    this.backgrounds.coast.cancel();
    this.backgrounds.valley.cancel();
  }

  private async prepareBackdrop(trackId: TrackId, signal: AbortSignal):
    Promise<{ level: RaceScene; view: PreparedMenuScene; dispose(): void }> {
    const quality = this.targetQuality();
    const display = this.getDisplay(quality, !this.forced && settings.get().quality === 'auto');
    const { cfg, paintIndex, demo } = menuDrives[trackId];
    const level = await buildRaceScene(trackId, cfg.id, { display, demo, signal, paint: paintIndex,
      manager: new AssetManager(import.meta.env.BASE_URL + 'assets/'), track: menuTrack(trackId), deferCompile: true }, quality);
    try {
      signal.throwIfAborted();
      const camera = display.camera.clone();
      camera.zoom = 1;
      camera.clearViewOffset();
      level.carView.update(level.vehicle, level.vehicle.wheels, 1);
      new CameraRig(camera, level.track, level.heightAt, demo.framing).update(0, level.carView, level.vehicle);
      level.environment.update(level.carView.carRoot.position, camera.position);
      const view = await display.warmMenuScene(level.scene, camera, true, signal);
      return { level, view, dispose() { view.pipeline.dispose(); level.dispose(); } };
    } catch (error) { level.dispose(); throw error; }
  }

  private async prepareShowroom(signal: AbortSignal) {
    const display = this.getDisplay(this.targetQuality(), !this.forced && settings.get().quality === 'auto');
    const room = new Showroom(display);
    try {
      const id = this.selection.carId;
      await room.load(new AssetManager(import.meta.env.BASE_URL + 'assets/'), signal, id, settings.get().paint[id]);
      return room;
    } catch (error) { room.dispose(); throw error; }
  }

  private parkBackdrop() {
    const drive = this.drive, display = this.display;
    if (!drive || !this.demo || !display) return;
    const view = display.detachMenuScene();
    if (!view) return;
    const trackId = drive.track.data.id;
    const previous = this.parked[trackId];
    if (previous) this.releaseParked(previous);
    const camera = display.camera;
    drive.setSuspended(true);
    this.parked[trackId] = { trackId, drive, view, quality: display.quality,
      pose: { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov } };
    this.drive = undefined;
    this.demo = false;
  }

  private restoreBackdrop(trackId: TrackId) {
    const parked = this.parked[trackId], display = this.display;
    delete this.parked[trackId];
    if (!parked) return false;
    if (!display || parked.drive.display !== display ||
      parked.quality !== this.targetQuality() || display.quality !== parked.quality) {
      this.releaseParked(parked);
      return false;
    }
    this.parkBackdrop();
    this.parkShowroom();
    this.unloadTrack();
    // 展厅改过共享摄像机（视角、焦距），恢复成暂存时的样子，避免第一帧跳动。
    const camera = display.camera;
    camera.position.copy(parked.pose.position);
    camera.quaternion.copy(parked.pose.quaternion);
    camera.fov = parked.pose.fov;
    camera.updateProjectionMatrix();
    display.activateMenuScene(parked.view);
    this.demo = true;
    this.drive = parked.drive;
    this.previous = performance.now();
    this.previousRender = undefined;
    this.intervals.length = 0;
    this.syncPresentation();
    return true;
  }

  private parkShowroom() {
    const room = this.showroom, display = this.display;
    if (!room || !display || !room.suspend()) return;
    this.showroom = undefined;
    this.parkedRoom?.room.dispose();
    this.parkedRoom = { room, quality: display.quality };
  }

  private takeParkedRoom() {
    const parked = this.parkedRoom;
    this.parkedRoom = undefined;
    if (!parked) return undefined;
    if (parked.quality === this.targetQuality() && parked.quality === this.display?.quality) return parked.room;
    parked.room.dispose();
    return undefined;
  }

  /** 选车页需要的展厅：优先用暂存的，没有（或画质已变）才后台预建。 */
  private prepareRoom(): Promise<unknown> {
    const parked = this.parkedRoom;
    if (parked && parked.quality === this.targetQuality() && parked.quality === this.display?.quality) {
      return Promise.resolve();
    }
    if (parked) { this.parkedRoom = undefined; parked.room.dispose(); }
    return this.roomPreload.get();
  }

  private disposeParked(keep?: TrackId) {
    for (const id of ['coast', 'valley'] as const) {
      if (id === keep) continue;
      const parked = this.parked[id];
      delete this.parked[id];
      if (parked) this.releaseParked(parked);
    }
    this.parkedRoom?.room.dispose();
    this.parkedRoom = undefined;
  }

  private releaseParked({ drive, view }: ParkedBackdrop) {
    view.pipeline.dispose();
    drive.dispose();
  }

  private async enterShowroom(generation: number) {
    const room = this.takeParkedRoom() ?? await this.roomPreload.take();
    if (generation !== this.generation) { room.dispose(); return; }
    this.parkBackdrop();
    this.unloadTrack();
    room.activate();
    this.showroom = room;
    const id = this.selection.carId;
    room.select(id, settings.get().paint[id]);
  }

  private openTrack(trackId: SoloTrackId, selection?: DriveSelection, progress?: LoadProgress) {
    this.trackRequest = { trackId, selection };
    const generation = ++this.generation;
    this.sceneQueue = this.sceneQueue.then(async () => {
      if (this.generation === generation) await this.loadTrack(trackId, generation, selection, progress);
    }).catch(error => {
      if (this.generation !== generation) return;
      this.requestedBackdrop = undefined;
      console.warn('[scene] Could not load track', trackId, error);
    });
    return this.sceneQueue;
  }

  private async loadTrack(trackId: SoloTrackId, generation: number, selection?: DriveSelection,
    progress?: LoadProgress) {
    // 规格未指定：进比赛时只保留已经暂停的主菜单山谷，结算返回时直接恢复它的画面和自动驾驶。
    this.disposeParked(progress ? 'valley' : undefined);
    if (!selection?.demo || !this.demo) this.unloadTrack();
    const quality = this.targetQuality();
    const display = this.getDisplay(quality, !this.forced && settings.get().quality === 'auto');
    if (display.quality !== quality && !this.drive && !this.viewer) display.setQuality(quality);
    const assets = new AssetManager(import.meta.env.BASE_URL + 'assets/');
    if (selection) {
      // 比赛加载时同时准备好友幽灵车（录像解码，好友开的车不同时加载那辆车的外形）。
      const online = trackId !== 'endless' && progress && this.online?.room.race === this.onlineRace && this.online.room.phase !== 'lobby' ? this.online : undefined;
      const opponent = trackId !== 'endless' && progress && !online ? this.loadOpponent(trackId, selection.cfg.id, assets) : undefined;
      const remotes = online && trackId !== 'endless' ? this.loadRemoteCars(online, trackId, selection.cfg.id, assets) : undefined;
      const scene = buildRaceScene(trackId, selection.cfg.id, {
        display, manager: assets, paint: selection.paintIndex, demo: selection.demo, beforeCompile: () => this.unloadTrack(),
      }, quality, progress);
      // 所有异步资源准备完再一次性安装，避免切场时留下半初始化的 drive。
      const [level, friend, views] = await Promise.all([scene, opponent, remotes]);
      if (this.generation !== generation) { display.setScene(); level.dispose(); return; }
      const latest = this.targetQuality();
      if (quality !== latest) level.setQuality(latest);
      if (display.quality !== latest) display.setQuality(latest);
      this.demo = Boolean(selection.demo);
      this.drive = new DriveScene(display, level, this.input, selection.demo);
      if (friend) this.drive.opponent = { frames: friend.frames, name: friend.name, view: friend.view ?? level.carView };
      if (online && views) {
        this.drive.online = new OnlineRace(online, online.me?.slot ?? 0, online.room.laps, views);
      }
      if (progress) {
        this.drive.onPause = () => this.pauseRace(true);
        this.drive.setPaused(true);
        this.drive.camera.mode = 'chase';
      }
      if (!this.demo && !this.forced && settings.get().quality === 'auto') this.sampler = new AutoQuality(this.coarse);
    } else {
      const track = new Track(trackData(trackId));
      const level = await buildTrackScene(track, display, assets);
      if (this.generation !== generation) { level.dispose(); return; }
      try { await display.prepareScene(level.scene); }
      catch (error) { level.dispose(); throw error; }
      if (this.generation !== generation) { display.setScene(); level.dispose(); return; }
      this.viewer = new TrackViewer(display, track, level);
    }
    this.previous = performance.now();
    this.previousRender = undefined;
    this.intervals.length = 0;
    this.fps = 0;
    this.syncPresentation();
  }

  private async loadOpponent(trackId: TrackId, carId: CarConfig['id'], assets: AssetManager) {
    if (!this.selection.opponent) return undefined;
    const ghost = friendsOn(trackId).find(item => item.code === this.selection.opponent);
    if (!ghost) return undefined;
    try {
      const [frames, view] = await Promise.all([
        friendFrames(ghost),
        ghost.car === carId ? undefined : CarView.load(CARS[ghost.car], trackId, assets),
      ]);
      return frames ? { frames, name: ghost.name, view } satisfies Partial<Opponent> : undefined;
    } catch (error) {
      console.warn('[ghost] Could not load friend ghost', error);
      return undefined;
    }
  }

  /** 不同车型各加载一份外形，远端玩家共享模型几何。 */
  private async loadRemoteCars(session: OnlineSession, trackId: TrackId, own: CarId, assets: AssetManager) {
    const views = new Map<CarId, CarView>();
    const cars = new Set(session.room.players.filter(item => item.id !== session.you && item.status !== 'lobby').map(item => item.car));
    cars.delete(own);
    await Promise.all([...cars].map(async car => {
      try { views.set(car, await CarView.load(CARS[car], trackId, assets)); }
      catch (error) { console.warn('[online] Could not load car', car, error); }
    }));
    return views;
  }

  private cycleTrack() {
    const drive = this.drive;
    if (!drive || this.menu || !this.cycleLimit || this.reported || !drive.display.renderer.domElement.dataset.ready) return;
    this.reported = true;
    console.info('[cycle]', this.switches, drive.track.data.id, { ...drive.display.renderer.info.memory });
    if (this.switches >= this.cycleLimit) return;
    this.cycleTimer = window.setTimeout(() => {
      if (this.menu) return;
      this.switches++;
      const next = drive.track.data.id === 'valley' ? TRACKS.coast : TRACKS.valley;
      void this.openTrack(next.id, { cfg: drive.vehicle.cfg, paintIndex: drive.car.selectedPaint });
    }, 3000);
  }

  private frame = (now: number) => {
    const dt = Math.max(0, now - this.previous);
    this.previous = now;
    const blocked = this.syncPresentation();
    this.syncOnlinePause();
    const display = this.display;
    const render = display?.renderer.info.render;
    const lastFrame = render?.frame;
    if (blocked || !this.drive || this.drive.frozen || this.demo) this.input.poll();
    if (!blocked) {
      this.stepsSinceRender += this.drive?.draw(Math.min(dt / 1000, 0.1)) ?? 0;
      this.viewer?.draw(dt / 1000);
      this.showroom?.draw(Math.min(dt/1000,.1));
      this.menu?.draw(dt / 1000);
      if (!this.touch.element.hidden) this.touch.draw();
    }
    this.syncAudioPause();
    if (this.drive) {
      const { world, vehicle, race, throttleInput } = this.drive;
      if (race) this.audio.update(Math.min(dt / 1000, .1), vehicle, throttleInput, world.lastImpact);
      world.lastImpact = 0;
    }
    if (this.drive?.race && (this.menu?.id==='racing' || this.menu?.id==='countdown')) {
      this.menu.countdown.update(this.drive.race.lights,this.drive.race.timer.raceTime);
    }

    // CPU physics also runs between GPU frames. Report all steps for the last frame actually drawn.
    if (render && (this.drive || this.viewer) && render.frame !== lastFrame) {
      this.recordFrame(now);
      this.stats?.update(this.fps, display.quality, render.calls, render.triangles, this.stepsSinceRender);
      this.stepsSinceRender = 0;
    } else if (!this.drive && !this.viewer) {
      this.stats?.update(0, display?.quality ?? 'medium', 0, 0, 0);
    }
    if (!blocked) this.cycleTrack();
    requestAnimationFrame(this.frame);
  };

  private recordFrame(now: number) {
    const dt = now - (this.previousRender ?? now);
    this.previousRender = now;
    if (this.drive) {
      const next = this.sampler?.sample(dt, this.drive.display.quality);
      if (next) this.drive.setQuality(next);
    }
    if (dt > 0) {
      this.intervals.push(dt);
      if (this.intervals.length > 60) this.intervals.shift();
      this.fps = 1000 * this.intervals.length / this.intervals.reduce((sum, interval) => sum + interval, 0);
    }
  }
}
