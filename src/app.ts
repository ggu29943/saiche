import { RaceRenderer } from './render/renderer';
import { buildTrackScene } from './render/trackScene';
import { TrackViewer } from './render/trackViewer';
import { Track } from './track/track';
import { AssetManager } from './assets/assetManager';
import { buildRaceScene, type LoadProgress } from './game/raceScene';
import type { CarConfig } from './physics/types';
import { AutoQuality, initialQuality, type Quality } from './render/quality';
import * as settings from './game/settings';
import { DriveScene } from './game/driveScene';
import type { DemoDrive } from './game/menuDriver';
import { CARS, TRACKS } from './data';
import type { DebugApi } from './debug/debugApi';
import { Menu, type MenuId } from './ui/menu';
import { Showroom } from './render/showroom';
import type { Selection } from './ui/selection';
import { StatsPanel } from './ui/statsPanel';

type TrackId = Track['data']['id'];
const menuDrives: Record<TrackId, { cfg: CarConfig; paintIndex: number; demo: DemoDrive }> = {
  // 规格未指定：在能看到海湾和山坡的路段开始演示行驶。
  coast: { cfg: CARS.coupe, paintIndex: 0,
    demo: { spawnS: 1570, framing: { distance: 5.3, height: 1.72, lookAhead: 1.1, lookHeight: .45,
      fov: 58, speedFov: 5, left: 2.2, lookLeft: 1.15 } } },
  valley: { cfg: CARS.rally, paintIndex: 1,
    demo: { spawnS: 1470, framing: { distance: 7.15, height: 2.06, lookAhead: .95, lookHeight: -.68,
      fov: 57, speedFov: 5, left: 3.2, lookLeft: 2.75 } } },
};

export class App {
  private drive?: DriveScene;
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
  private requestedBackdrop?: TrackId;
  private demo = false;
  private showroom?: Showroom;
  private readonly selection: Selection = { carId: 'hatch', trackId: 'valley' };
  private readonly stats?: StatsPanel;
  private readonly intervals: number[] = [];
  private previous = performance.now();
  private previousRender?: number;
  private stepsSinceRender = 0;
  private fps = 0;
  constructor(readonly game: HTMLElement, ui: HTMLElement) {
    const saved = settings.load();
    const params = new URLSearchParams(location.search);
    const track = params.get('track') === 'coast' ? TRACKS.coast : TRACKS.valley;
    const q = params.get('q');
    this.forced = q === 'low' || q === 'medium' || q === 'high' ? q : undefined;
    const cycles = Number(params.get('cycle'));
    this.cycleLimit = Number.isSafeInteger(cycles) && cycles > 0 ? cycles : 0;
    if (params.get('view') === 'drive') {
      const id = params.get('car');
      const cfg = id === 'coupe' || id === 'rally' ? CARS[id] : CARS.hatch;
      const paintIndex = Number(params.get('paint') ?? saved.paint[cfg.id]);
      void this.openTrack(track.id, { cfg, paintIndex });
    } else if (params.get('view') === 'track') {
      void this.openTrack(track.id);
    } else {
      this.menu = new Menu(ui, this.changeMenu, this.selection, () => this.showroom);
      void this.menu.show('title');
    }
    settings.onChange(this.applyQuality);
    if (params.get('stats') === '1') this.stats = new StatsPanel(ui);
    const pending = () => { throw new Error('not implemented'); };
    const debug: DebugApi = {
      state: () => ({
        screen: this.menu?.id ?? (this.drive && !this.demo ? 'drive' : this.viewer ? 'track' : 'loading'),
        trackId: this.menu?.id === 'trackSelect' || this.menu?.id === 'loading' ? this.selection.trackId : this.drive?.track.data.id ?? this.viewer?.track.data.id ?? null,
        carId: this.menu?.id === 'carSelect' || this.menu?.id === 'trackSelect' ? this.selection.carId : this.drive?.vehicle.cfg.id ?? null,
        carModel: this.showroom?.car?.source ?? this.drive?.car.source ?? null,
        paint: this.showroom?.car?.selectedPaint ?? this.drive?.car.selectedPaint ?? null,
        speedKmh: this.drive?.vehicle.speedKmh() ?? 0,
        rpm: this.drive?.vehicle.rpm ?? 0, gear: this.drive?.vehicle.gear ?? 0,
        pos: this.drive ? [...this.drive.vehicle.pos] : [0,0,0], lap: 0, lapTimeMs: 0, lastLapMs: null, bestLapMs: null,
        lapInvalid: this.drive?.lapInvalid ?? false, progressS: this.drive?.progressS ?? 0, fps: this.fps, quality: this.display?.quality ?? 'medium',
      }),
      setPaint: index => { if (!this.demo) this.drive?.car.setPaint(index); },
      startRace: pending, setInputOverride: input => { if (this.drive && !this.demo) this.drive.override = input; }, skipCountdown: pending,
    };
    window.__apex = debug;
    this.previous = performance.now();
    requestAnimationFrame(this.frame);
  }
  private unloadTrack() {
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

  private applyQuality = (next: settings.Settings) => {
    if (this.forced || !this.drive) return;
    const tier = this.targetQuality(next.quality);
    if (next.quality !== 'auto' || this.demo) this.sampler = undefined;
    else this.sampler ??= new AutoQuality(this.coarse);
    if (this.display?.quality !== tier) this.drive.setQuality(tier);
  };

  private changeMenu = (id: MenuId) => {
    if (id === 'countdown') return;
    if (id === 'loading') {
      const { trackId, carId } = this.selection;
      const progress: LoadProgress = (value, step) => this.menu?.loading.update(value, step);
      void this.openTrack(trackId, { cfg: CARS[carId], paintIndex: settings.get().paint[carId] },progress).then(() => {
        if (this.menu?.id === 'loading' && this.drive) void this.menu.show('countdown');
      });
      return;
    }
    if (id === 'carSelect' || id === 'trackSelect') {
      this.requestedBackdrop = undefined;
      const generation = ++this.generation;
      this.sceneQueue = this.sceneQueue.then(async () => {
        if (generation !== this.generation) return;
        this.unloadTrack();
        if (id !== 'carSelect') return;
        const display = this.display ??= new RaceRenderer(this.game, this.targetQuality(), false);
        const room = new Showroom(display);
        try {
          await room.load(new AssetManager(import.meta.env.BASE_URL + 'assets/'));
          if (generation !== this.generation) { room.dispose(); return; }
          const car = this.selection.carId;
          room.select(car, settings.get().paint[car]);
          await display.prepareScene(room.scene);
          if (generation !== this.generation) { room.dispose(); return; }
          this.showroom = room;
        } catch (error) { room.dispose(); throw error; }
      }).catch(error => console.warn('[showroom]', error));
      return;
    }
    const trackId = id === 'title' ? 'coast' : 'valley';
    if (this.requestedBackdrop === trackId) return;
    this.requestedBackdrop = trackId;
    void this.openTrack(trackId, menuDrives[trackId]);
  };

  private openTrack(trackId: TrackId, selection?: { cfg: CarConfig; paintIndex: number; demo?: DemoDrive }, progress?: LoadProgress) {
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

  private async loadTrack(trackId: TrackId, generation: number, selection?: { cfg: CarConfig; paintIndex: number; demo?: DemoDrive },
    progress?: LoadProgress) {
    if (!selection?.demo || !this.demo) this.unloadTrack();
    const quality = this.targetQuality();
    const display = this.display ??= new RaceRenderer(this.game, quality, !this.forced && settings.get().quality === 'auto');
    if (display.quality !== quality && !this.drive && !this.viewer) display.setQuality(quality);
    const assets = new AssetManager(import.meta.env.BASE_URL + 'assets/');
    if (selection) {
      const level = await buildRaceScene(trackId, selection.cfg.id, {
        display, manager: assets, paint: selection.paintIndex, demo: selection.demo, beforeCompile: () => this.unloadTrack(),
      }, quality, progress);
      if (this.generation !== generation) { display.setScene(); level.dispose(); return; }
      const latest = this.targetQuality();
      if (quality !== latest) level.setQuality(latest);
      if (display.quality !== latest) display.setQuality(latest);
      this.demo = Boolean(selection.demo);
      this.drive = new DriveScene(display, level, selection.demo);
      this.drive.frozen = Boolean(progress);
      if (!this.demo && !this.forced && settings.get().quality === 'auto') this.sampler = new AutoQuality(this.coarse);
    } else {
      const track = new Track(TRACKS[trackId]);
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
  }

  private cycleTrack() {
    const drive = this.drive;
    if (!drive || this.demo || !this.cycleLimit || this.reported || !drive.display.renderer.domElement.dataset.ready) return;
    this.reported = true;
    console.info('[cycle]', this.switches, drive.track.data.id, { ...drive.display.renderer.info.memory });
    if (this.switches >= this.cycleLimit) return;
    this.cycleTimer = window.setTimeout(() => {
      this.switches++;
      const next = drive.track.data.id === 'valley' ? TRACKS.coast : TRACKS.valley;
      void this.openTrack(next.id, { cfg: drive.vehicle.cfg, paintIndex: drive.car.selectedPaint });
    }, 3000);
  }

  private frame = (now: number) => {
    const dt = Math.max(0, now - this.previous);
    this.previous = now;
    const display = this.display;
    const render = display?.renderer.info.render;
    const lastFrame = render?.frame;
    this.stepsSinceRender += this.drive?.draw(Math.min(dt / 1000, 0.1)) ?? 0;
    this.viewer?.draw(dt / 1000);
    this.showroom?.draw(Math.min(dt/1000,.1));
    this.menu?.draw(dt / 1000);

    // CPU physics also runs between GPU frames. Report all steps for the last frame actually drawn.
    if (render && (this.drive || this.viewer) && render.frame !== lastFrame) {
      this.recordFrame(now);
      this.stats?.update(this.fps, display.quality, render.calls, render.triangles, this.stepsSinceRender);
      this.stepsSinceRender = 0;
    } else if (!this.drive && !this.viewer) {
      this.stats?.update(0, display?.quality ?? 'medium', 0, 0, 0);
    }
    this.cycleTrack();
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
