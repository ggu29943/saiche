import { expect, test } from 'vitest';
import {
  BufferGeometry, DirectionalLight, Float32BufferAttribute, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  OrthographicCamera, PerspectiveCamera, Texture, Vector3,
} from 'three';
import { TRACKS } from '@/data';
import { Track } from '@/track/track';
import { buildTerrain } from '@/track/terrain';
import { liftFoothills, surfaceHeight } from '@/track/relief';
import { clipCircuit } from '@/render/visibleSpan';
import { buildRange } from '@/render/range';
import { QUALITY } from '@/render/quality';

test.each(['valley','coast'] as const)('%s foothills leave every driving and verge triangle untouched', id => {
  const track = new Track(TRACKS[id]);
  const material = new MeshStandardMaterial();
  for (const quality of ['low','medium','high'] as const) {
    // A known flat datum exposes even a small change to the rendered triangles.
    const n = QUALITY[quality].terrainSegments;
    const terrain = buildTerrain(track,quality,{terrain:material},new Float32Array((n+1)**2));
    liftFoothills(track,terrain);
    const rendered = surfaceHeight(terrain.mesh);
    let delta=0;
    for (let i=0; i<track.count; i++) {
      const edge=track.barrierOffset(i)+track.data.terrain.vergeWidth;
      for (const d of [-edge,-track.hw[i],0,track.hw[i],edge]) {
        const x = track.pos[i][0]+d*track.left[i][0], z = track.pos[i][2]+d*track.left[i][2];
        delta = Math.max(delta, Math.abs(rendered(x,z)), Math.abs(terrain.heightAt(x,z)));
      }
    }
    expect(delta).toEqual(0);
    const positions=terrain.mesh.geometry.getAttribute('position');
    let peak=0;
    for (let i=0; i<positions.count; i++) peak=Math.max(peak,positions.getY(i));
    expect(peak).toBeGreaterThan(20);
    terrain.mesh.geometry.dispose();
  }
  material.dispose();
});

test('a continuous rail can span the finish seam and has a separate sun frustum', () => {
  const geom=new BufferGeometry();
  const points=[-1,15,20,25,30,1].flatMap(x=>[x,0,0,x+.1,0,0,x,.1,0]);
  geom.setAttribute('position',new Float32BufferAttribute(points,3));
  geom.setIndex(Array.from({length:points.length/3},(_,i)=>i));
  const rail = new Mesh(geom,new MeshBasicMaterial());
  clipCircuit(rail,3);
  const eye = new OrthographicCamera(-2,2,2,-2,.1,100);
  eye.position.z=2;
  eye.updateMatrixWorld();
  const sun=eye.clone();
  sun.position.x=20;
  sun.updateMatrixWorld();
  rail.onBeforeShadow(null!,null!,eye,sun,geom,rail.material,null!);
  expect(geom.drawRange).toEqual({start:6,count:3});
  rail.onBeforeRender(null!,null!,eye,geom,rail.material,null!);
  expect(geom.drawRange).toEqual({start:15,count:6});
  expect(Array.from(geom.index!.array.slice(15,21))).toEqual([15,16,17,0,1,2]);
  eye.position.x=-40;
  eye.updateMatrixWorld();
  rail.onBeforeRender(null!,null!,eye,geom,rail.material,null!);
  expect(geom.drawRange.count).toBe(0);
});

test('the distant skyline follows the endless camera, including past its normal far plane', () => {
  const range=buildRange(new Texture(),'low',new DirectionalLight(),new Vector3(0,1,0),'endless');
  const camera = new PerspectiveCamera(56,2,.1,640);
  const all=range.geometry.drawRange.count;
  function draw(z:number) {
    camera.position.set(0,5,z);
    camera.updateMatrixWorld();
    range.onBeforeRender(null!,null!,camera,range.geometry,range.material,null!);
    return { ...range.geometry.drawRange };
  }
  const visible=draw(0);
  expect(visible.count).toBeGreaterThan(0);
  expect(visible.count).toBeLessThan(all/2);
  expect(draw(50000)).toEqual(visible);
});
