import { Box3, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, Raycaster, Vector3, type Scene, type Material } from 'three';
import { lerp } from '@/math/scalar';
import type { V3 } from '@/math/vec3';
import type { Q } from '@/math/quat';
import type { CarConfig, WheelState } from '@/physics/types';
import type { AssetManager } from '@/assets/assetManager';
import type { TrackData } from '@/track/types';
import { buildPlaceholderCar } from './placeholderCar';
import { CarVisibility, type DriverView } from './carVisibility';
import { shadowDetail } from './carShadow';

const up = new Vector3(0, 1, 0);
const axle = new Vector3(1, 0, 0);

// Only the authored shells need to render into the sun's depth texture.
// Calipers, brake vanes, seats, LED dies and seals sit inside this silhouette.
const silhouette = new Set(['paint', 'glass', 'satin_graphite', 'tyre_rubber',
  'wheelhouse_liner', 'headlamp_cover', 'ruby_lens']);

// Measure in the authored ground frame before the CG offset or suspension pose is applied.
function measureHoodMount(model: Group) {
  model.updateMatrixWorld(true);
  const windscreens = new Box3();
  const panels: Mesh[] = [];
  const frontGlass = model.getObjectByName('body_windscreen');
  model.traverse(node => {
    if (!(node instanceof Mesh)) return;
    const materials: Material[] = Array.isArray(node.material) ? node.material : [node.material];
    if (materials.some(m => m.name === 'paint')) panels.push(node);
    if (!frontGlass && materials.some(m => m.name === 'glass')) windscreens.expandByObject(node, true);
  });
  if (frontGlass) windscreens.setFromObject(frontGlass, true);
  // Unlabelled third-party or empty models still get a finite mount.
  const bounds = windscreens.isEmpty() ? new Box3().setFromObject(model) : windscreens;
  if (bounds.isEmpty()) return new Vector3(0, 1.18, .95);
  const z = (windscreens.isEmpty() ? bounds.getCenter(new Vector3()).z : windscreens.max.z) + .2;
  const ray = new Raycaster(new Vector3(0, bounds.max.y + 1, z), new Vector3(0, -1, 0));
  const hit = ray.intersectObjects(panels, false)[0];
  return new Vector3(0, (hit?.point.y ?? bounds.max.y) + .25, z);
}

export class CarView {
  readonly carRoot = new Group();
  readonly modelOffset = new Group();
  readonly paint: MeshPhysicalMaterial;
  readonly glass: MeshPhysicalMaterial;
  readonly hoodMount: Vector3;
  readonly source: 'glb' | 'placeholder';
  private readonly model: Group;
  private readonly visibility = new CarVisibility();
  private readonly opponentMaterials = new Set<Material>();
  private readonly opponentSurfaces: { mesh: Mesh; depth: Mesh; casts: boolean }[] = [];
  private opacity = 1;
  private paintIndex = 0;
  private readonly brakeLights = new Set<MeshStandardMaterial>();
  private readonly nodes;
  private readonly steer = new Quaternion();
  private readonly spin = new Quaternion();

  static async load(cfg: CarConfig, trackId: TrackData['id'], assets: Pick<AssetManager, 'loadManifest' | 'loadGLB'>) {
    const manifest = await assets.loadManifest();
    const path = manifest.cars[cfg.id]?.model;
    const model = await assets.loadGLB(path);
    if (model && model.getObjectByName('body') && cfg.wheels.every(w => model.getObjectByName('wheel_' + w.id))) {
      return new CarView(cfg, model, trackId);
    }
    if (model) console.info('[assets] invalid car nodes', path);
    return new CarView(cfg, undefined, trackId);
  }

  constructor(readonly cfg: CarConfig, loadedModel?: Group, trackId: TrackData['id'] = 'valley', opponent = false) {
    const model = loadedModel ?? buildPlaceholderCar(cfg);
    this.model = model;
    this.hoodMount = measureHoodMount(model);
    this.source = loadedModel ? 'glb' : 'placeholder';
    this.carRoot.name = 'carRoot';
    this.modelOffset.name = 'modelOffset';
    this.modelOffset.position.set(0, -cfg.cgHeight, (cfg.wheels[0].mount[2] + cfg.wheels[2].mount[2]) / 2);
    this.carRoot.add(this.modelOffset);
    this.modelOffset.add(model);
    // Keep the authored metal/coat lobes and baked occlusion. Recolour only
    // the base pigment, independently for every player and parked car.
    const panel = model.getObjectByName('body_bonnet');
    const coat = panel instanceof Mesh && panel.material instanceof MeshPhysicalMaterial
      ? panel.material : undefined;
    this.paint = coat ? coat.clone() : new MeshPhysicalMaterial({
      name: 'paint', color: cfg.visual.paints[0], metalness: 0.05, roughness: 0.35,
      clearcoat: 1, clearcoatRoughness: 0.06,
    });
    this.paint.color.set(cfg.visual.paints[0]);
    const screen = model.getObjectByName('body_windscreen');
    const tint = screen instanceof Mesh && screen.material instanceof MeshStandardMaterial
      ? screen.material : undefined;
    this.glass = new MeshPhysicalMaterial({
      name: 'glass', color: tint?.color ?? '#0A0C10', metalness: tint?.metalness ?? 0,
      roughness: tint?.roughness ?? .05,
      transparent: !opponent, opacity: opponent ? 1 : 0.45, envMapIntensity: 1.5,
    });
    const copies = new Map<Material, Material>();
    const prepareMaterial = (material: Material): Material => {
      if (material.name === 'paint') return this.paint;
      if (material.name === 'glass') return this.glass;
      const cached = copies.get(material);
      if (cached) return cached;
      // 联机车只共享几何和贴图，车轮、内饰、灯罩也都需要独立的不透明度。
      if (!opponent && !['light_brake', 'light_head', 'light_tail'].includes(material.name)) return material;
      const copy = material.clone();
      copies.set(material, copy);
      if (opponent) {
        copy.transparent = false;
        copy.opacity = 1;
        copy.depthWrite = true;
      }
      if (!(copy instanceof MeshStandardMaterial)) return copy;
      switch (copy.name) {
        case 'light_brake':
          copy.emissive.set('#FF1A1A');
          copy.emissiveIntensity = 0.4;
          this.brakeLights.add(copy);
          break;
        case 'light_head':
          copy.emissive.set('#FFF4E0');
          copy.emissiveIntensity = trackId === 'coast' ? 2 : 0.3;
          break;
        case 'light_tail':
          copy.emissive.set('#B00000');
          copy.emissiveIntensity = 0.8;
          break;
      }
      return copy;
    };
    const surfaces: Mesh[] = [];
    model.traverse(node => {
      if (!(node instanceof Mesh)) return;
      node.material = Array.isArray(node.material) ? node.material.map(prepareMaterial) : prepareMaterial(node.material);
      node.receiveShadow = true;
      node.castShadow = !this.paint.vertexColors || Array.isArray(node.material) || silhouette.has(node.material.name);
      if (node.castShadow && this.paint.vertexColors) shadowDetail(node);
      if (opponent) {
        surfaces.push(node);
        const materials: Material[] = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of materials) this.opponentMaterials.add(material);
      }
    });
    if (opponent) {
      // 规格未指定：渐隐时先写最外层深度，避免轮胎和座舱透过车身重复混色。
      // 共享原网格的几何与变换，放在本车玻璃之后、对手涂装之前，实色时不画。
      const mask = new MeshBasicMaterial({ colorWrite: false, transparent: true, depthWrite: true });
      for (const mesh of surfaces) {
        const depth = new Mesh(mesh.geometry, mask);
        depth.renderOrder = 1;
        depth.visible = false;
        mesh.add(depth);
        this.opponentSurfaces.push({ mesh, depth, casts: mesh.castShadow });
      }
    }
    this.nodes = cfg.wheels.map(({ id }) => {
      const wheel = model.getObjectByName('wheel_' + id);
      if (!wheel) throw new Error('Missing wheel_' + id);
      const caliper = model.getObjectByName('caliper_' + id);
      return { wheel, rest: wheel.quaternion.clone(), caliper, caliperRest: caliper?.quaternion.clone() };
    });
  }

  /** 复用模型几何，每位车手独立设置涂装。 */
  opponent(scene: Scene, track: TrackData['id'], paint: number) {
    const car = new CarView(this.cfg, this.model.clone(true), track, true);
    car.setPaint(paint);
    car.setPaintEnvironment(scene);
    car.carRoot.visible = false;
    scene.add(car.carRoot);
    return car;
  }

  /** 远端没有悬挂快照，按沿车头方向的实际位移滚动轮胎。 */
  updateOpponent(pose: { pos: V3; q: Q } | null, driver: DriverView) {
    const root = this.carRoot;
    if (pose) {
      const [w, x, y, z] = pose.q;
      root.quaternion.set(x, y, z, w);
      if (root.visible) {
        const forward = new Vector3(0, 0, 1).applyQuaternion(root.quaternion);
        const roll = new Vector3(...pose.pos).sub(root.position).dot(forward) / this.cfg.wheel.radius;
        for (const { wheel } of this.nodes) wheel.rotateX(roll);
      }
      root.position.fromArray(pose.pos);
    }
    const opacity = pose ? this.visibility.update(driver, root) : 0;
    root.visible = opacity > 0;
    if (!root.visible || opacity === this.opacity) return;
    const fading = opacity < 1;
    for (const material of this.opponentMaterials) {
      material.opacity = opacity;
      if (material.transparent === fading) continue;
      material.transparent = fading;
      material.depthWrite = !fading;
      material.needsUpdate = true;
    }
    if (fading !== (this.opacity < 1)) {
      for (const { mesh, depth, casts } of this.opponentSurfaces) {
        mesh.castShadow = casts && !fading;
        mesh.renderOrder = fading ? 2 : 0;
        depth.visible = fading;
      }
    }
    this.opacity = opacity;
  }

  setPaintEnvironment(scene: Scene) {
    // A sky-only reflection probe otherwise illuminates the lower body like open sky.
    this.paint.envMap = scene.environment;
    this.paint.envMapRotation.copy(scene.environmentRotation);
    this.paint.envMapIntensity = (this.paint.vertexColors ? .70 : .30) * scene.environmentIntensity;
  }

  /** Interpolated wheel centre, relative to the CG in world axes. */
  wheelOffset(index: number, out: Vector3) {
    return out.copy(this.nodes[index].wheel.position).add(this.modelOffset.position).applyQuaternion(this.carRoot.quaternion);
  }

  get selectedPaint() { return this.paintIndex; }

  // 整车隐藏时材质保留上次的不透明度，昵称应跟随实际显示结果。
  get opponentOpacity() { return this.carRoot.visible ? this.opacity : 0; }

  setPaint(index: number) {
    if (!Number.isInteger(index) || !this.cfg.visual.paints[index]) return;
    this.paint.color.set(this.cfg.visual.paints[index]);
    this.paintIndex = index;
  }

  update(pose: { pos: V3; q: Q }, wheels: WheelState[], alpha: number, brake = 0) {
    for (const lamp of this.brakeLights) lamp.emissiveIntensity = brake > 0.05 ? 4 : 0.4;
    this.carRoot.position.fromArray(pose.pos);
    const [w, x, y, z] = pose.q;
    this.carRoot.quaternion.set(x, y, z, w);
    for (let i = 0; i < wheels.length; i++) {
      const state = wheels[i];
      const { mount } = this.cfg.wheels[i];
      const { wheel, rest, caliper, caliperRest } = this.nodes[i];
      const length = lerp(state.lenPrev, state.len, alpha);
      wheel.position.set(mount[0], mount[1] - length + this.cfg.cgHeight, mount[2] - this.modelOffset.position.z);
      this.steer.setFromAxisAngle(up, state.steer);
      this.spin.setFromAxisAngle(axle, state.rot);
      wheel.quaternion.copy(this.steer).multiply(this.spin).multiply(rest);
      if (caliper && caliperRest) {
        caliper.position.copy(wheel.position);
        caliper.quaternion.copy(this.steer).multiply(caliperRest);
      }
    }
  }
}
