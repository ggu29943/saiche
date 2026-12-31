import { BufferAttribute, Vector3, type BufferGeometry, type Mesh } from 'three';

interface Ranges { surface: number; shadow: number }
const batches = new WeakMap<BufferGeometry, Ranges>();

/**
 * Reuse the authored vertex buffers. The finest shadow map covers 80 m /
 * 2048 texels from centre to edge. The diagonal of a 22 mm cell is shorter
 * than that texel. Weld vertices in the same cell for depth rendering only.
 */
function shadowIndices(node: Mesh, geometry: BufferGeometry) {
  const index = geometry.index!, surface = index.count;
  const pos = geometry.getAttribute('position');
  const scale = new Vector3().setFromMatrixScale(node.matrixWorld).multiplyScalar(1/.022);
  const cells = new Map<number,number>();
  const remap = new Uint32Array(pos.count);
  for (let i=0; i<pos.count; i++) {
    // The largest car dimension is under 5 m, or 228 cells.
    const x = Math.round(pos.getX(i)*scale.x), y = Math.round(pos.getY(i)*scale.y);
    const z = Math.round(pos.getZ(i)*scale.z);
    const key = x+256*(y+256*z);
    const vertex = cells.get(key);
    if (vertex === undefined) cells.set(key,i);
    remap[i] = vertex ?? i;
  }
  const depth = [];
  for (let i=0; i<surface; i+=3) {
    const a = remap[index.getX(i)], b = remap[index.getX(i+1)], c = remap[index.getX(i+2)];
    if (a!==b && a!==c && b!==c) depth.push(a,b,c);
  }
  const count=surface+depth.length;
  const buffer=index.array instanceof Uint16Array ? new Uint16Array(count) : new Uint32Array(count);
  buffer.set(index.array);
  buffer.set(depth,surface);
  geometry.setIndex(new BufferAttribute(buffer,1));
  geometry.setDrawRange(0,surface);
  return {surface, shadow:depth.length};
}

export function shadowDetail(node: Mesh) {
  const geometry: BufferGeometry = node.geometry;
  if (!geometry.index || geometry.index.count<768 || geometry.groups.length) return;
  let ranges=batches.get(geometry);
  if (!ranges) {
    ranges=shadowIndices(node,geometry);
    batches.set(geometry,ranges);
  }
  // Separate hooks on each instance, one index buffer shared by all cars.
  const {surface,shadow}=ranges;
  node.onBeforeShadow=()=>geometry.setDrawRange(surface,shadow);
  node.onAfterShadow=()=>geometry.setDrawRange(0,surface);
}
