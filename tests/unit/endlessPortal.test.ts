import { describe, expect, it } from 'vitest';
import { EndlessPortalGesture } from '@/game/endlessPortal';
import { spaceStarChunkIndices, SPACE_STAR_RADIUS } from '@/render/accretionRoad';

describe('hidden accretion road gesture',()=>{
  it('requires five alternating endpoint changes and counts neither the initial visit nor duplicates/intermediate values',()=>{
    const gesture=new EndlessPortalGesture(12);
    expect(gesture.sample(0,0)).toBe(false);
    expect(gesture.sample(0,20)).toBe(false);
    expect(gesture.sample(12,50)).toBe(false);
    expect(gesture.sample(24,100)).toBe(false);
    expect(gesture.sample(0,800)).toBe(false);
    expect(gesture.sample(24,1600)).toBe(false);
    expect(gesture.sample(0,2200)).toBe(false);
    expect(gesture.sample(24,3100)).toBe(true); // exactly 3 s after first completed switch
    expect(gesture.sample(0,3101)).toBe(false);
  });
  it('discards stale switches and can still recognize a later fast sequence',()=>{
    const gesture=new EndlessPortalGesture(0);
    for(let i=1;i<=7;i++)expect(gesture.sample(i%2?24:0,i*1100)).toBe(false);
    expect(gesture.sample(0,11000)).toBe(false);
    for(let i=1;i<4;i++)expect(gesture.sample(i%2?24:0,11000+i*200)).toBe(false);
    expect(gesture.sample(0,11800)).toBe(true);
  });
  it('can start at either endpoint',()=>{
    const gesture=new EndlessPortalGesture(24);
    for(let i=0;i<4;i++)expect(gesture.sample(i%2?24:0,i*100)).toBe(false);
    expect(gesture.sample(0,400)).toBe(true);
  });
});
describe('accretion star streaming',()=>{
  it('keeps a bounded symmetric window at arbitrary positive and negative distances',()=>{
    for(const z of [0,10000000,-10000000,-.1]){
      const indices=spaceStarChunkIndices(z);
      expect(indices.length).toBe(2*SPACE_STAR_RADIUS+1);
      expect(indices[0]).toBe(Math.floor(z/320)-SPACE_STAR_RADIUS);
      expect(indices.at(-1)).toBe(Math.floor(z/320)+SPACE_STAR_RADIUS);
      expect(new Set(indices).size).toBe(indices.length);
    }
  });
});
