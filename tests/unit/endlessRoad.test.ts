import { describe, expect, it } from 'vitest';
import { ENDLESS_TRACK, SOLO_TRACK_IDS, TRACK_IDS } from '@/data';
import { Track } from '@/track/track';
import { LapTimer } from '@/game/lapTimer';
import { endlessChunkIndices, endlessTerrain, endlessTrees, ROAD_CHUNK } from '@/render/endlessRoad';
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
  it('keeps dense deterministic trees along both shoulders and off the driving corridors',()=>{
    for(const index of [-1000,-1,0,1,1000]){
      const trees=endlessTrees(index);
      expect(trees).toEqual(endlessTrees(index));
      expect(trees.length).toBeLessThanOrEqual(261);
      expect(trees.filter(t=>t.cell.startsWith('road')&&t.x<0)).toHaveLength(75);
      expect(trees.filter(t=>t.cell.startsWith('road')&&t.x>0)).toHaveLength(50);
      expect(new Set(trees.map(t=>t.variant)).size).toBe(3);
      for(const t of trees){
        expect(t.z).toBeGreaterThanOrEqual(0);expect(t.z).toBeLessThan(ROAD_CHUNK);
        expect(endlessTerrain(t.x,index*ROAD_CHUNK+t.z)).toBeGreaterThan(-1.6);
        expect(t.x<=-39||(t.x>=-21&&t.x<=-15)||(t.x>=14.3&&t.x<=14.6)||t.x>=245).toBe(true);
      }
    }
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
