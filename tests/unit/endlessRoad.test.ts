import { describe, expect, it } from 'vitest';
import { ENDLESS_TRACK, SOLO_TRACK_IDS, TRACK_IDS } from '@/data';
import { Track } from '@/track/track';
import { LapTimer } from '@/game/lapTimer';
import { endlessChunkIndices, endlessTerrain, endlessTrees, endlessGround, ROAD_CHUNK } from '@/render/endlessRoad';
import { endlessRiverGeometry } from '@/render/endlessRiver';
describe('endless highway',()=>{
  it('is a local-only map; old racing track ids stay unchanged',()=>{
    expect(TRACK_IDS).toEqual(['valley','coast']);
    expect(SOLO_TRACK_IDS).toContain('endless');
  });
  it('projects onto the same straight road far beyond the starting area',()=>{
    const track=new Track(ENDLESS_TRACK);
    for(const z of [-1000000,-1,0,1000,1000000]){
      expect(track.project(2,z)).toMatchObject({s:z,d:2,hw:7});
      expect(track.query(2,z)).toMatchObject({height:0,surface:'asphalt'});
      expect(track.query(8,z)).toMatchObject({height:0,surface:'grass'});
    }
  });
  it('never completes a lap or wraps distance',()=>{
    const timer=new LapTimer(new Track(ENDLESS_TRACK));timer.start();
    for(let i=1;i<1000;i++) expect(timer.step(1,i*1000)).toEqual([]);
    expect(timer.lapDist).toBe(999000);
    expect(timer.laps).toHaveLength(0);
  });
  it('grows a bounded deterministic forest and dense road bands clear of the driving corridors',()=>{
    for(const index of [-1000,-1,0,1,1000]){
      const trees=endlessTrees(index),road=trees.filter(t=>t.cell.startsWith('road')),forest=trees.filter(t=>t.cell.startsWith('forest'));
      expect(trees).toEqual(endlessTrees(index));
      expect(trees.length).toBeLessThan(2000);
      expect(forest.length).toBeGreaterThan(1000);
      expect(road.filter(t=>t.x<0)).toHaveLength(103);
      expect(road.filter(t=>t.x>0).length).toBeGreaterThanOrEqual(67);
      expect(new Set(trees.map(t=>t.variant)).size).toBe(3);
      for(const t of trees){
        expect(t.z).toBeGreaterThanOrEqual(0);expect(t.z).toBeLessThan(ROAD_CHUNK);
        const surface=endlessGround(t.x,index*ROAD_CHUNK+t.z);
        expect(surface).toBeGreaterThan(-1.45);
        expect(surface-t.y).toBeCloseTo(t.cell.startsWith('road') ? .12 : .30);
        expect(t.x<=-39||(t.x>=-21&&t.x<=-15)||(t.x>=14.3&&t.x<=20)||t.x>=108).toBe(true);
      }
    }
  });
  it('streams river depth attributes continuously on the same terrain triangles',()=>{
    const create=(index:number)=>endlessRiverGeometry(index,ROAD_CHUNK,-2.2,-920,920,144,32,endlessTerrain);
    const a=create(0),b=create(1);
    const edge=(g:typeof a,z:number)=>{
      const p=g.getAttribute('position'),d=g.getAttribute('bedDepth'),samples:number[]=[];
      for(let i=0;i<p.count;i++){
        expect(d.getX(i)).toBeCloseTo(-2.2-endlessGround(p.getX(i),(g===a?0:ROAD_CHUNK)+p.getZ(i)),4);
        if(Math.abs(p.getZ(i)-z)<.001)samples.push(d.getX(i));
      }
      return samples;
    };
    const end=edge(a,ROAD_CHUNK),start=edge(b,0);
    expect(end.length).toBeGreaterThan(10);
    for(let i=0;i<end.length;i++)expect(end[i]).toBeCloseTo(start[i],4);
    expect(Math.max(...end)).toBeGreaterThan(1);
    expect(Math.min(...end)).toBeLessThan(0);
    a.dispose();b.dispose();
  });
  it('keeps a fixed streaming window and flat roadway',()=>{
    for (const z of [-1e6,-1,0,1e6]){
      expect(endlessChunkIndices(z,5)).toHaveLength(11);
      expect(endlessTerrain(0,z)).toBe(0);
      expect(endlessTerrain(-26,z)).toBe(0);
      expect(endlessTerrain(60,z)).toBeLessThan(0);
    }
  });
});
