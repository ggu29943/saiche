import { qRot } from '@/math/quat';
import { AUTO_RESET_UPSIDE_DOWN_S, PHYSICS_DT, RESET_COOLDOWN_S } from '@/config/constants';
import type { InputManager } from '@/input/inputManager';
import { DriftAssist } from '@/input/driftAssist';
import { InputSmoothing } from '@/input/smoothing';
import { steeringAssist } from '@/input/steeringAssist';
import { resetToTrack } from '@/physics/reset';
import type { DriveInput } from '@/physics/types';
import { Vehicle } from '@/physics/vehicle';
import { PhysicsWorld } from '@/physics/world';
import { CameraRig } from '@/render/cameraRig';
import { OrbitPointer } from '@/input/orbitPointer';
import type { CarView } from '@/render/carView';
import { RaceRenderer } from '@/render/renderer';
import type { RaceScene } from './raceScene';
import type { Track } from '@/track/track';
import { get, update } from './settings';
import { EndlessRailMotion } from './endlessRailMotion';
import { RaceController, startGridInput } from './raceController';
import { GhostView } from '@/render/ghostView';
import { menuDriveInput, type DemoDrive } from './menuDriver';
import { gridPose, type OnlineRace } from './onlineRace';

/** 联机暂停时，车速高于这个值（km/h）才踩刹车，低于就改拉手刹。规格未指定。 */
const HOLD_BRAKE_KMH = 4;

// 好友幽灵车：录像、昵称，以及按好友所开的车加载的外形（可能和玩家的车不同）。
export interface Opponent { frames: Float32Array; name: string; view: CarView }
const FRIEND_GHOST_COLOR = '#C9A2FF';

export type DriveOverride = Pick<DriveInput, 'steer' | 'throttle' | 'brake' | 'handbrake'>;

export class DriveScene {
  readonly vehicle: Vehicle;
  readonly world: PhysicsWorld;
  private readonly input?: InputManager;
  private readonly orbitPointer?: OrbitPointer;
  readonly drift = new DriftAssist();
  private smoothing = new InputSmoothing();
  private readonly shifts: (-1 | 1)[] = [];
  override: DriveOverride | null = null;
  inspectionView?: import('../debug/debugApi').InspectionView | null;
  progressS: number;
  lapInvalid = false;
  frozen = false;
  private suspended = false;
  private personalPaused = false;
  onPause?: () => void;
  onDriftSample?: (angleDeg: number, raceTime: number) => void;
  race?: RaceController;
  ghostView?: GhostView;
  opponent?: Opponent;
  /** 联机比赛（1.3.0）：有它时按发车格起步、按服务器时间发车、显示其他玩家。 */
  online?: OnlineRace;
  /** 仅打开本地菜单时比赛照常计时，松油门、踩刹车、忽略按键。 */
  private holding = false;
  get hold() { return this.holding; }
  set hold(hold: boolean) {
    if (this.holding === hold) return;
    this.holding = hold;
    // 仅释放/恢复驾驶输入，不停止比赛或重置物理时钟。
    this.clearControls();
  }
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private brake = 0;
  throttleInput = 0;
  private elapsedSteps = 0;
  private physicsTime = performance.now();
  private physicsTimer?: number;
  private pendingSteps = 0;
  private previousRemainder = 0;
  private readonly railMotion = new EndlessRailMotion();
  private upsideDownSteps = 0;
  private nextResetStep = 0;

  readonly track: Track;
  get car(): CarView { return this.level.carView; }
  get camera(): CameraRig { return this.level.cameraRig; }
  get endlessRailState() {
    if(!this.track.data.endless || this.track.accretion)return null;
    const train=this.level.scene.getObjectByName('endless-train');
    return train ? { rail: train.userData.rail as import('./settings').EndlessRail, speedKmh: Number(train.userData.speedKmh), z: train.position.z } : null;
  }

  constructor(readonly display: RaceRenderer, private level: RaceScene, input: InputManager, private readonly demo?: DemoDrive) {
    this.track = level.track;
    this.vehicle = level.vehicle;
    this.world = level.world;
    this.progressS = demo?.spawnS ?? this.track.data.startS - this.track.data.spawnBehindStart;
    if (demo) {
      // 规格未指定：先让演示车在取景路段起步，加载完成时已在行驶。
      for (let elapsed = 0; elapsed < 2; elapsed += PHYSICS_DT) this.advance(PHYSICS_DT);
      this.physicsTime = performance.now();
    } else {
      this.input = input;
      this.input.setEnabled(true);
      this.camera.mode = get().camera;
      // Headless simulation drivers have no interactive render surface.
      const canvas = display.renderer?.domElement;
      if (canvas) this.orbitPointer = new OrbitPointer(canvas,
        () => this.camera.mode === 'free' && !this.frozen && !this.suspended && !this.personalPaused && !this.hold &&
          (!this.race || this.race.phase === 'racing'),
        (dx,dy) => this.camera.orbit(dx,dy));
    }
    if (display.software) {
      // 规格未指定：软件 WebGL 等待整帧光栅化时，浏览器可以暂停 RAF；输入与固定物理步继续计时。
      this.physicsTimer = window.setInterval(() => { this.pendingSteps += this.advanceToNow(); }, 1000 / 60);
    }
  }

  startGrid(light: (count: number) => void) {
    this.railMotion.reset();
    this.setAccretion(false);
    this.ghostView?.dispose();
    this.progressS = this.track.data.startS - this.track.data.spawnBehindStart;
    if (this.online) {
      const grid = gridPose(this.track, this.online.slot);
      this.progressS = grid.s;
      this.vehicle.reset(grid.pos, grid.yaw);
    } else resetToTrack(this.vehicle, this.track, this.progressS);
    this.world.prev = { pos: [...this.vehicle.pos], q: [...this.vehicle.q] };
    this.world.accumulator = this.world.lastImpact = 0;
    this.elapsedSteps = this.nextResetStep = this.upsideDownSteps = 0;
    this.lapInvalid = false;
    this.drift.reset();
    this.level.tyreEffects?.reset();
    this.brake = this.throttleInput = 0;
    this.override = null;
    this.setPaused(false);
    this.camera.mode = 'chase';
    this.camera.reset();
    this.car.update(this.vehicle, this.vehicle.wheels, 1);
    this.race = new RaceController(this.track, this.vehicle, light, this.opponent?.frames, this.online?.rules(() => this.race));
    this.addGhost();
    light(1);
  }

  private addGhost() {
    if (this.online) {
      this.ghostView = undefined;
      this.online.attach(this.level.scene, this.car);
    } else if (!this.track.data.endless) {
      this.ghostView = new GhostView(this.opponent?.view ?? this.car, this.opponent ? FRIEND_GHOST_COLOR : undefined);
      this.level.scene.add(this.ghostView.root);
    }
  }

  setAccretion(active:boolean) {
    if (!this.track.data.endless || !this.level.updateEndless || this.online || this.demo || this.track.accretion===active) return false;
    this.track.accretion=active;
    this.level.updateEndless(this.vehicle.pos[2],0,this.vehicle.speedKmh(),this.reduced.matches,this.car,this.railMotion);
    this.car.setPaintEnvironment(this.level.scene);
    this.level.tyreEffects?.reset();
    return true;
  }

  setPaused(paused: boolean) {
    this.frozen = paused;
    this.clearInput();
  }

  pauseForMenu(explicit: boolean) {
    this.orbitPointer?.cancel();
    const session = this.online?.session;
    if (!session) { this.setPaused(true); return; }
    if (explicit && session.isHost && session.status === 'open' && this.race?.phase === 'racing') {
      // 房主发出请求的这个物理步就保留原速度。等待广播期间不能走 hold 的全力刹车。
      this.setPaused(true);
      session.pause();
    } else {
      // 客人开菜单、切后台或竖屏都只刹停本车。
      this.hold = true;
    }
  }

  setSuspended(suspended: boolean) {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    this.clearInput();
  }

  /** 和房主暂停、切后台独立。原地停车，不复位、不更改赛道进度。 */
  setPersonalPaused(paused: boolean) {
    if (this.demo || paused === this.personalPaused) return;
    this.personalPaused = paused;
    this.override = null;
    this.brake = this.throttleInput = 0;
    if (paused) {
      this.drift.reset();
      const car = this.vehicle;
      car.vel = [0, 0, 0];
      car.angvel = [0, 0, 0];
      car.rpm = car.cfg.engine.idleRpm;
      car.revTimer = 0;
      for (const wheel of car.wheels) {
        wheel.omega = wheel.vx = wheel.vy = wheel.kappa = wheel.beta = 0;
      }
      this.world.prev = { pos: [...car.pos], q: [...car.q] };
      this.world.accumulator = this.world.lastImpact = 0;
    }
    this.clearInput();
    if (this.online && this.race) {
      if (paused) this.online.sendStopped(this.vehicle, this.race, true);
      else this.online.recover();
    }
  }

  private clearControls() {
    this.orbitPointer?.cancel();
    this.input?.setEnabled(!this.frozen && !this.suspended && !this.personalPaused && !this.hold);
    this.smoothing = new InputSmoothing();
    this.shifts.length = 0;
  }

  private clearInput() {
    this.clearControls();
    this.pendingSteps = 0;
    this.previousRemainder = this.world.accumulator;
    this.physicsTime = performance.now();
  }

  setQuality(quality: RaceRenderer['quality']) {
    this.level.setQuality(quality);
    this.display.setQuality(quality);
  }

  replaceLevel(level: RaceScene) {
    const camera = this.camera.mode;
    this.ghostView?.dispose();
    this.level.dispose();
    this.level = level;
    this.camera.mode = camera;
    this.car.update(this.world.interpolated(), this.vehicle.wheels, this.world.accumulator / PHYSICS_DT, this.brake);
    this.camera.update(0, this.car, this.vehicle, 0, this.reduced.matches);
    this.level.environment.update(this.car.carRoot.position, this.display.camera.position);
    if (this.race) this.addGhost();
  }

  dispose() {
    this.orbitPointer?.dispose();
    window.clearInterval(this.physicsTimer);
    this.input?.setEnabled(false);
    this.ghostView?.dispose();
    // 场景统一释放实体车与本车共享的几何和贴图。
    this.level.dispose();
    this.online?.dispose();
  }

  private physicsInput = (): DriveInput => {
    if (this.demo) {
      const controls = menuDriveInput(this.track, this.vehicle);
      this.brake = controls.brake;
      return controls;
    }
    const settings = get();
    const touch = this.input!.activeDevice === 'touch';
    const assists = touch && !settings.assists.autoGear ? { ...settings.assists, autoGear: true } : settings.assists;
    if (this.race?.phase === 'countdown') {
      this.brake = this.throttleInput = 0;
      return { ...startGridInput, assists };
    }
    if (this.hold) {
      this.drift.reset();
      // 往前开时踩刹车；快停下（或已挂倒挡）就只拉手刹。
      // 自动挡下停车后一直踩刹车会挂上倒挡，倒挡里刹车又变成倒车油门，车会自己往后开。
      const braking = this.vehicle.gear > 0 && this.vehicle.speedKmh() > HOLD_BRAKE_KMH;
      this.throttleInput = 0;
      this.brake = braking ? 1 : 0;
      return { steer: 0, throttle: 0, brake: this.brake, handbrake: braking ? 0 : 1, shift: 0, assists };
    }
    const intent = this.input!.intent();
    const controls = this.override ?? this.smoothing.step(intent, PHYSICS_DT);
    this.brake = controls.brake;
    this.throttleInput = controls.throttle;
    const command: DriveInput = {
      ...controls,
      steer: this.override ? controls.steer : steeringAssist(controls.steer, this.vehicle, settings.steeringAssist[intent.device]),
      shift: touch ? 0 : this.shifts.shift() ?? 0,
      assists,
    };
    if (!settings.assists.driftAssist || this.race?.finished) {
      this.drift.reset();
      return command;
    }
    return this.drift.step(this.vehicle, command, this.override?.steer ?? intent.steer);
  };

  private recover() {
    if (this.elapsedSteps < this.nextResetStep) return;
    resetToTrack(this.vehicle, this.track, this.progressS);
    this.drift.reset();
    this.level.tyreEffects?.reset();
    this.online?.recover();
    this.world.prev = { pos: [...this.vehicle.pos], q: [...this.vehicle.q] };
    this.camera.reset();
    this.shifts.length = 0;
    this.lapInvalid = true;
    this.race?.timer.invalidate('reset', this.vehicle.pos);
    this.upsideDownSteps = 0;
    this.nextResetStep = this.elapsedSteps + Math.round(RESET_COOLDOWN_S / PHYSICS_DT);
  }

  private afterStep = () => {
    this.elapsedSteps++;
    // Count only real simulation steps, not render time or countdown/portal time.
    if (this.track.data.endless && !this.track.accretion && (!this.race || this.race.phase === 'racing')) {
      this.railMotion.advance(PHYSICS_DT,get().endlessRail);
    }
    this.level.tyreEffects?.step(this.vehicle);
    const [x, , z] = this.vehicle.pos;
    const projection = this.track.project(x,z);
    this.progressS = projection?.s ?? this.progressS;
    this.race?.step(projection);
    const up = qRot(this.vehicle.q, [0, 1, 0]);
    this.upsideDownSteps = up[1] < 0.3 ? this.upsideDownSteps + 1 : 0;
    if (this.upsideDownSteps * PHYSICS_DT >= AUTO_RESET_UPSIDE_DOWN_S) this.recover();
  };

  private advanceToNow() {
    const now = performance.now();
    const dt = (now - this.physicsTime) / 1000;
    this.physicsTime = now;
    return document.visibilityState === 'hidden' ? 0 : this.advance(dt);
  }

  private advance(dt: number) {
    if (this.frozen || this.suspended || this.personalPaused) return 0;
    if (this.input) {
      this.input.poll();
      for (const event of this.input.consumeEvents()) {
        if (this.race?.phase === 'countdown' || this.hold) continue;
        if (event === 'pause' && this.onPause) {
          this.onPause();
          if (this.frozen) return 0;
        }
        if (event === 'handbrake' && !this.override && get().assists.driftAssist) this.drift.tap();
        if (event === 'ghost' && this.race) update({showGhost:!get().showGhost});
        if (event === 'reset') this.recover();
        if (event === 'camera') { this.orbitPointer?.cancel(); this.camera.cycle(); }
        if (event === 'shiftUp') this.shifts.push(1);
        if (event === 'shiftDown') this.shifts.push(-1);
      }
    }
    const online = this.online?.collisions ? this.online : undefined;
    const steps = this.world.advance(dt, this.physicsInput, this.afterStep,
      this.race?.phase === 'racing' && !this.race.finished ? online?.resolveContacts : undefined);
    // 软件渲染时 RAF 可能很慢，碰撞数据随物理更新，仍受 STATE_HZ 限制。
    if (online && this.race) online.sendState(this.vehicle, this.race);
    // 短漂移可能完全落在两次画面回调之间。每批物理步只通知一次，复用现有时钟。
    if (steps && this.race) this.onDriftSample?.(this.drift.angleDeg, this.race.timer.raceTime);
    return steps;
  }

  draw(dt: number) {
    if (this.personalPaused && this.race) {
      this.online?.sendStopped(this.vehicle, this.race);
      return 0;
    }
    const steps = this.physicsTimer === undefined ? this.advance(dt) : this.pendingSteps + this.advanceToNow();
    this.pendingSteps = 0;
    // 插值位姿在整步之间也会前进。达到补步上限时，物理丢弃的时间不能再让镜头追赶。
    const poseDt = steps * PHYSICS_DT + this.world.accumulator - this.previousRemainder;
    this.previousRemainder = this.world.accumulator;
    const pose = this.world.interpolated();
    this.car.update(pose, this.vehicle.wheels, this.world.accumulator / PHYSICS_DT, this.brake);
    if (this.race) {
      const racing=this.race.phase==='racing';
      this.display.setLaunchRush(racing && !this.reduced.matches ? .35*Math.max(0,1-this.race.timer.raceTime/.4) : 0);
    }
    if (!this.frozen || !this.race) {
      this.camera.update(this.demo ? dt : poseDt, this.car, this.vehicle, this.world.lastImpact, this.reduced.matches);
      if (import.meta.env.VITE_SCENERY_INSPECTION === '1' && this.inspectionView) {
        this.display.camera.position.set(...this.inspectionView.position);
        this.display.camera.lookAt(...this.inspectionView.target);
      }
      this.level.environment.update(this.car.carRoot.position, this.display.camera.position);
      this.level.water?.update(dt);
    }
    if (this.race) {
      // 用本帧的跟车镜头和插值车身判断遮挡，避免落后一帧。
      const driver = { car: this.car.carRoot, camera: this.display.camera, mode: this.camera.mode, dt };
      if (this.online) this.online.update(this.vehicle, this.race, driver);
      else {
        const ghost = this.race.phase === 'racing' && get().showGhost ? this.race.ghost?.sample(this.race.timer.lapTime) : null;
        this.ghostView?.update(ghost ?? null, driver);
      }
    }
    const driving = !this.frozen && !this.suspended && (!this.race || this.race.phase === 'racing');
    if (this.level.updateEndless) {
      this.level.updateEndless(pose.pos[2], this.frozen || this.suspended ? 0 : dt, this.vehicle.speedKmh(),this.reduced.matches,this.car,this.railMotion);
      this.level.environment.setTime(this.track.timeOfDay);
    }
    this.level.tyreEffects?.draw(this.display.camera);
    this.display.draw(dt, driving && this.input?.touchAvailable);
    return steps;
  }
}
