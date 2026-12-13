import { describe, expect, test } from 'vitest';
import { Color, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial, Texture, Vector3 } from 'three';
import { TreeShadows } from '@/track/treeShadows';
import { crossedCard, makeTreeModel, TreeCluster } from '@/track/trees';

describe('tree shadows', () => {
  test('clips in light space, includes crown overlap, and draws only during the shadow pass', () => {
    const positions = [[0, 0, 0], [100, 0, 0], [66, 0, 0], [0, 0, 180], [0, 100, 0]];
    const trees = new InstancedBufferAttribute(new Float32Array(positions.length * 16), 16);
    positions.forEach(([x,y,z], i) => new Matrix4().makeTranslation(x,y,z).toArray(trees.array, i * 16));
    const batch = new TreeShadows(crossedCard(4, 10), new MeshLambertMaterial(), trees, new Vector3(0, 0, 1));
    batch.select(new Vector3());
    expect(batch.count).toBe(0);
    batch.onBeforeShadow();
    expect(batch.count).toBe(3);
    const matrix = new Matrix4();
    batch.getMatrixAt(1, matrix);
    expect(matrix.elements[12]).toBe(66);
    batch.getMatrixAt(2, matrix);
    expect(matrix.elements[14]).toBe(180);
    batch.onAfterShadow();
    expect(batch.count).toBe(0);
    const version = batch.instanceMatrix.version;
    batch.select(new Vector3(2, 0, 20));
    expect(batch.instanceMatrix.version).toBe(version);
    batch.select(new Vector3(100, 0, 0));
    expect(batch.instanceMatrix.version).toBeGreaterThan(version);
    batch.onBeforeShadow();
    expect(batch.count).toBe(2);
    batch.onAfterShadow();
    expect(batch.count).toBe(0);
  });

  test.each([true, false])('quality switches preserve the fallback with billboard=%s', ready => {
    const model = makeTreeModel('tree_a', null, ready ? new Texture() : null, { sky: new Color(), sun: new Vector3(0, 1, 1) });
    const cluster = new TreeCluster(model, new InstancedMesh(model.proxy, model.plain, 1));
    cluster.addLevel(new InstancedMesh(model.canopy, model.solid, 1), 0);
    cluster.addLevel(new InstancedMesh(model.distant, model.leaves, 1), 93);
    for (const tier of ['low', 'medium', 'high', 'medium', 'low'] as const) {
      cluster.setShadowDetail(tier);
      const casts = tier === 'high' || (tier === 'medium' && !ready);
      expect(cluster.children.map(mesh => mesh.castShadow)).toEqual([casts, casts, casts]);
    }
  });
});
