import { Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { CarVisibility, type DriverView } from './carVisibility';
import type { CarView } from './carView';
import type { GhostPose } from '@/game/ghost';

const baseOpacity = .35;

export class GhostView {
  readonly root = new Group();
  private readonly visibility = new CarVisibility();
  private readonly material = new MeshStandardMaterial({
    color: '#7FD1FF', transparent: true, opacity: baseOpacity, depthWrite: false, roughness: .4, metalness: .1,
  });
  private readonly wheels;
  private last?: Vector3;
  private readonly radius: number;

  constructor(car: CarView, color = '#7FD1FF') {
    this.material.color.set(color);
    const model = car.modelOffset.clone(true);
    model.traverse(node => {
      if (node instanceof Mesh) {
        node.material = this.material;
        node.castShadow = node.receiveShadow = false;
        node.renderOrder = 10;
      }
    });
    this.wheels = car.cfg.wheels.map(w => model.getObjectByName('wheel_' + w.id)!);
    this.radius = car.cfg.wheel.radius;
    this.root.add(model);
    this.root.visible = false;
  }

  update(pose: GhostPose | null, driver: DriverView) {
    if (!pose) {
      this.root.visible = false;
      this.last = undefined;
      return;
    }
    this.root.position.fromArray(pose.pos);
    const [w, x, y, z] = pose.q;
    this.root.quaternion.set(x, y, z, w);
    if (this.last) {
      const forward = new Vector3(0, 0, 1).applyQuaternion(this.root.quaternion);
      const roll = new Vector3().subVectors(this.root.position, this.last).dot(forward) / this.radius;
      for (const wheel of this.wheels) wheel.rotateX(roll);
    }
    (this.last ??= new Vector3()).copy(this.root.position);
    this.material.opacity = baseOpacity * this.visibility.update(driver, this.root);
    this.root.visible = this.material.opacity > 0;
  }

  dispose() { this.root.removeFromParent(); this.material.dispose(); }
}
