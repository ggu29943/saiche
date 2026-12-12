import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AssetManager } from '@/assets/assetManager';
import { streamMenuAssets } from '@/game/menuPreload';
import { CAR_IDS, CARS } from '@/data';
import { mulberry32 } from '@/math/rng';
import type { CarConfig } from '@/physics/types';
import { Vehicle } from '@/physics/vehicle';
import { CarView } from './carView';
import { loadMenuProbe } from './menuProbe';
import { disposeScene } from './disposeScene';
import type { PreparedMenuScene, RaceRenderer } from './renderer';

function backdrop(name: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 1440; canvas.height = 810;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(535, 375, 0, 535, 375, 840);
  gradient.addColorStop(0, '#2A1A16'); gradient.addColorStop(1, '#060709');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1440, 810);
  for (const x of [120, 610, 1090]) {
    const beam = ctx.createLinearGradient(x, 0, x+150, 95);
    beam.addColorStop(0, 'transparent'); beam.addColorStop(.85, 'rgba(255,145,94,.065)'); beam.addColorStop(1, 'transparent');
    ctx.fillStyle = beam; ctx.fillRect(0, 0, 1440, 810);
  }
  const random = mulberry32(42);
  for (let i = 0; i < 30; i++) {
    const angle = i * Math.PI / 15 + random() * .12, dx = Math.cos(angle), dy = Math.sin(angle);
    const inner = 160 + 230 * random(), outer = inner + 130 + 420 * random();
    const x = 505 + dx * inner, y = 435 + dy * inner;
    const endX = 505 + dx * outer, endY = 435 + dy * outer;
    const streak = ctx.createLinearGradient(x,y,endX,endY);
    streak.addColorStop(0,'transparent'); streak.addColorStop(1,'rgba(255,176,130,.19)');
    ctx.strokeStyle = streak; ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(endX,endY); ctx.stroke();
  }
  ctx.translate(520, 347); ctx.transform(1,0,Math.tan(-Math.PI/18),1,0,0);
  ctx.textAlign = 'center'; ctx.font = '900 250px "Noto Sans CJK SC", sans-serif';
  ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.strokeText(name,0,0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Showroom {
  readonly scene = new THREE.Scene();
  private readonly pivot = new THREE.Group();
  private readonly cars = new Map<CarConfig['id'], CarView>();
  private selected?: CarView;
  private slide = 0;
  private shake = 0;
  private direction = 1;
  private holdRotation = 0;
  private dragging = false;
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private reflection?: { texture: THREE.Texture; dispose(): void };
  private readonly backgrounds = new Map<CarConfig['id'], THREE.Texture>();
  private prepared?: PreparedMenuScene;
  private active = false;
  private readonly key = new THREE.DirectionalLight('#FFFFFF', 2.2);

  constructor(private readonly display: RaceRenderer) {
    const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 100), new THREE.MeshLambertMaterial({ color: '#16110F' }));
    floor.rotation.x = -Math.PI/2; floor.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.09,3.11,160), new THREE.MeshBasicMaterial({ color: '#FF4D2E' }));
    ring.rotation.x = -Math.PI/2; ring.position.y = .003;
    for (const mesh of [floor, ring]) {
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
    }
    this.key.position.set(4,8,3); this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048,2048);
    Object.assign(this.key.shadow.camera,{left:-5,right:5,top:5,bottom:-5,near:.1,far:22});
    this.key.shadow.normalBias = .016;
    const rim = new THREE.DirectionalLight('#FF5A2E', 1.6);
    rim.position.set(-4,3,-4);
    this.scene.add(floor,ring,this.key,rim,new THREE.AmbientLight(0xffffff,.28),this.pivot);
  }

  async load(assets: AssetManager, signal: AbortSignal, initial: CarConfig['id'], paint: number) {
    const manifest = await assets.loadManifest();
    // 网页清单已知没有 HDR 时，展厅反射贴图可与三辆车同时下载。
    const hdri = manifest.env.valley?.hdri;
    const [hdr, cars, probe] = await Promise.all([
      assets.loadHDR(hdri),
      Promise.all(CAR_IDS.map(id => CarView.load(CARS[id],'valley',assets))),
      streamMenuAssets() && !hdri ? loadMenuProbe('showroom', signal) : undefined,
    ]);
    for (const car of cars) {
      this.cars.set(car.cfg.id, car);
      this.pivot.add(car.carRoot);
    }
    if (signal.aborted) {
      hdr?.dispose();
      probe?.dispose();
    }
    signal.throwIfAborted();
    if (!hdr) {
      // null 指探针已尝试但不可用，直接走原来的场景烘焙。
      this.reflection = (probe === undefined ? await loadMenuProbe('showroom', signal) : probe) ?? undefined;
    }
    if (!this.reflection) {
      const pmrem = new THREE.PMREMGenerator(this.display.renderer);
      if (hdr) {
        this.reflection = pmrem.fromEquirectangular(hdr); hdr.dispose();
      } else {
        const room = new RoomEnvironment();
        this.reflection = pmrem.fromScene(room, .04); room.dispose();
      }
      pmrem.dispose();
    }
    this.scene.environment = this.reflection.texture;
    for (const car of cars) {
      const parked = new Vehicle(car.cfg);
      const input = { steer:0, throttle:0, brake:0, handbrake:1, shift:0 as const,
        assists: { abs:true, tcs:true, esc:false, autoGear:true } };
      for (let i = 0; i < 480; i++) parked.step(input);
      car.update(parked,parked.wheels,1); car.setPaintEnvironment(this.scene);
      const texture = backdrop(car.cfg.name);
      this.backgrounds.set(car.cfg.id, texture);
      this.display.renderer.initTexture(texture);
    }
    const camera = this.display.camera.clone();
    this.positionCamera(camera, 0);
    this.scene.background = this.backgrounds.get(initial)!;
    this.prepared = await this.display.warmMenuScene(this.scene, camera, 'showroom', signal, () => {
      for (const car of cars) car.carRoot.visible = false;
      this.select(initial, paint);
      this.updatePose(0, camera);
    });
  }

  activate() {
    if (!this.prepared) throw new Error('Showroom not prepared');
    this.display.activateMenuScene(this.prepared);
    this.prepared = undefined;
    this.active = true;
  }

  /** 离开选车页时取下场景但保留已预热的管线，下次 activate() 直接复用。 */
  suspend() {
    if (!this.active) return false;
    const view = this.display.detachMenuScene();
    if (!view) return false;
    this.prepared = view;
    this.active = false;
    this.dragging = false;
    this.display.camera.zoom = 1;
    this.display.camera.clearViewOffset();
    return true;
  }

  select(id: CarConfig['id'], paint: number, direction = 1) {
    const car = this.cars.get(id);
    if (!car) return;
    if (this.selected !== car) {
      if (this.selected) this.selected.carRoot.visible = false;
      this.selected = car; car.carRoot.visible = true;
      this.scene.background = this.backgrounds.get(id)!;
      this.pivot.rotation.y = -.35;
      this.slide = .35; this.direction = direction;
    }
    car.setPaint(paint);
  }

  get car() { return this.selected; }
  drag(pixels: number, active: boolean) {
    this.dragging = active; this.holdRotation = 2;
    this.pivot.rotation.y += pixels * .008;
  }
  confirm() { this.shake = .25; }

  private updatePose(dt: number, cam: THREE.PerspectiveCamera) {
    this.slide = Math.max(0,this.slide-dt); this.shake = Math.max(0,this.shake-dt);
    this.holdRotation = Math.max(0,this.holdRotation-dt);
    if (!this.dragging && !this.holdRotation && !this.reduced.matches) this.pivot.rotation.y += dt * .25;
    const shift = this.reduced.matches ? 0 : this.direction * 3 * (this.slide/.35)**3;
    this.pivot.position.set(shift*.707,0,-shift*.707);
    const shake = this.reduced.matches ? 0 : Math.sin(120*this.shake)*this.shake*.12;
    this.positionCamera(cam, shake);
  }

  private positionCamera(cam: THREE.PerspectiveCamera, shake: number) {
    cam.position.set(4.6+shake,1.5+shake*.5,4.6-shake); cam.lookAt(0,.55,0);
    cam.fov = 35; cam.zoom = .82;
    cam.setViewOffset(innerWidth,innerHeight,innerWidth*.155,-innerHeight*.055,innerWidth,innerHeight);
  }

  draw(dt: number) {
    this.updatePose(dt, this.display.camera);
    this.display.draw(dt);
  }

  dispose() {
    if (this.active) {
      this.display.camera.zoom = 1;
      this.display.camera.clearViewOffset();
    }
    this.prepared?.pipeline.dispose();
    for (const texture of this.backgrounds.values()) texture.dispose();
    this.reflection?.dispose(); this.key.shadow.dispose(); disposeScene(this.scene);
  }
}
