import { Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { clamp, lerp } from '@/math/scalar';
import type { CarView } from './carView';
import type { GhostPose } from '@/game/ghost';

const hideDistance = 1.5;
const fullOpacityDistance = 4;

export class GhostView {
  readonly root = new Group();
  private readonly material = new MeshStandardMaterial({
    color: '#7FD1FF', transparent: true, opacity: .35, depthWrite: false, roughness: .4, metalness: .1,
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

  update(pose: GhostPose | null, player: Vector3) {
    if (!pose) {
      this.root.visible = false;
      this.last = undefined;
      return;
    }
    this.root.position.fromArray(pose.pos);
    const distance = player.distanceTo(this.root.position);
    this.root.visible = distance >= hideDistance;
    const [w, x, y, z] = pose.q;
    this.root.quaternion.set(x, y, z, w);
    if (this.last) {
      const roll = this.last.distanceTo(this.root.position) / this.radius;
      for (const wheel of this.wheels) wheel.rotateX(roll);
    }
    (this.last ??= new Vector3()).copy(this.root.position);
    this.material.opacity = lerp(.12, .35, clamp((distance - hideDistance) / (fullOpacityDistance - hideDistance), 0, 1));
  }

  dispose() { this.root.removeFromParent(); this.material.dispose(); }
}
