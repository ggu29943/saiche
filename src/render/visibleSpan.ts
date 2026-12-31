import { Box3, BufferAttribute, Frustum, Matrix4, Vector3, type Camera, type Mesh } from 'three';

export interface Span { start: number; bounds: Box3 }

// One draw, even when the visible part crosses the start/finish line. Reuse
// every vertex, double just the element list, and omit the longest run of
// completely invisible spans. Disjoint visible pieces are never clipped.
export function limitSpan(mesh: Mesh, spans: Span[], range?: 'fixed' | 'followZ') {
  const geometry = mesh.geometry;
  const elements = geometry.getIndex()!;
  const size = elements.count;
  const pairs = elements.array instanceof Uint16Array ? new Uint16Array(2*size) : new Uint32Array(2*size);
  pairs.set(elements.array);
  pairs.set(elements.array, size);
  geometry.setIndex(new BufferAttribute(pairs, 1));
  geometry.setDrawRange(0, size);

  const clip = new Matrix4(), volume = new Frustum();
  function fit(camera: Camera) {
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!range) clip.multiply(mesh.matrixWorld);
    else if (range === 'followZ') {
      const z = camera.matrixWorld.elements[14];
      for (let i=0; i<4; i++) clip.elements[12+i] += z*clip.elements[8+i];
    }
    volume.setFromProjectionMatrix(clip);
    // range.ts compresses the depth of distant ridges just inside the far plane.
    if (range) volume.planes[4].constant = Infinity;
    let first = -1, end = 0, gap = 0, start = 0;
    for (let i=0; i<spans.length; i++) {
      const span = spans[i];
      if (!volume.intersectsBox(span.bounds)) continue;
      if (first < 0) first = span.start;
      else if (span.start-end > gap) {
        start = span.start;
        gap = start-end;
      }
      end = spans[i+1]?.start ?? size;
    }
    if (first < 0) geometry.setDrawRange(0, 0);
    else if (first+size-end >= gap) geometry.setDrawRange(first, end-first);
    else geometry.setDrawRange(start, size-gap);
  }
  // Three draws the shadow, mirror and driver's cameras separately.
  mesh.onBeforeRender = (_renderer, _scene, camera) => fit(camera);
  mesh.onBeforeShadow = (_renderer, _object, _camera, lightCamera) => fit(lightCamera);
  mesh.onAfterRender = mesh.onAfterShadow = () => geometry.setDrawRange(0, size);
}

// Every group of triangles belongs to one consecutive strip of road.
export function clipCircuit(mesh: Mesh, step: number) {
  const pos = mesh.geometry.getAttribute('position'), index = mesh.geometry.getIndex()!;
  const v = new Vector3();
  const spans: Span[] = [];
  for (let start=0; start<index.count; start+=step) {
    const bounds = new Box3();
    const end = Math.min(index.count,start+step);
    for (let j=start; j<end; j++) bounds.expandByPoint(v.fromBufferAttribute(pos,index.getX(j)));
    spans.push({ start, bounds });
  }
  limitSpan(mesh,spans);
}
