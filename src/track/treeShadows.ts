import { DynamicDrawUsage, InstancedMesh, Matrix4, Sphere, Vector3, type BufferGeometry,
  type InstancedBufferAttribute, type Material } from 'three';
import { QUALITY } from '@/render/quality';

// 规格未指定：阴影中心沿投影平面移动 3 m 后再筛一遍。选树时预留同样宽的边，避免漏投。
const margin = 3;

/** 中低画质每个树种共用一个投影批次。只裁剪光源看不到的树，保留镜头外投到路上的树影。 */
export class TreeShadows extends InstancedMesh {
  private readonly right: Vector3;
  private readonly lightUp: Vector3;
  private readonly bounds: Float32Array;
  private lastX = Infinity;
  private lastY = Infinity;
  private selected = 0;
  private range = 0;

  constructor(card: BufferGeometry, leaves: Material, private readonly trees: InstancedBufferAttribute, sun: Vector3) {
    super(card, leaves, trees.count);
    this.name = 'tree-shadows';
    this.castShadow = true;
    this.frustumCulled = false;
    this.matrixAutoUpdate = false;
    this.instanceMatrix.setUsage(DynamicDrawUsage);
    // 阴影阶段以外实例数为零，颜色仍由原来的树木 LOD 绘制。
    this.count = 0;

    this.right = new Vector3().crossVectors(sun, new Vector3(0, 1, 0)).normalize();
    this.lightUp = new Vector3().crossVectors(this.right, sun).normalize();
    this.bounds = new Float32Array(trees.count * 3);
    card.computeBoundingSphere();
    const sphere = new Sphere(), matrix = new Matrix4();
    for (let i = 0; i < trees.count; i++) {
      matrix.fromArray(trees.array, i * 16);
      sphere.copy(card.boundingSphere!).applyMatrix4(matrix);
      this.bounds[i*3] = sphere.center.dot(this.right);
      this.bounds[i*3+1] = sphere.center.dot(this.lightUp);
      this.bounds[i*3+2] = sphere.radius + margin;
    }
  }

  override onBeforeShadow() { this.count = this.selected; }
  override onAfterShadow() { this.count = 0; }

  select(target: Vector3, range: number = QUALITY.medium.shadowRange) {
    const x = target.dot(this.right), y = target.dot(this.lightUp);
    if (this.range === range && Math.abs(x - this.lastX) < margin && Math.abs(y - this.lastY) < margin) return;
    this.range = range;
    this.lastX = x;
    this.lastY = y;
    const { bounds, instanceMatrix, trees } = this;
    this.selected = 0;
    for (let i = 0; i < trees.count; i++) {
      const limit = bounds[i*3+2] + range;
      if (Math.abs(bounds[i*3] - x) > limit || Math.abs(bounds[i*3+1] - y) > limit) continue;
      instanceMatrix.copyAt(this.selected++, trees, i);
    }
    instanceMatrix.clearUpdateRanges();
    if (this.selected) {
      instanceMatrix.addUpdateRange(0, this.selected * 16);
      instanceMatrix.needsUpdate = true;
    }
  }
}
