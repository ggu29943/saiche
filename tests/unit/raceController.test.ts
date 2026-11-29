import { expect, test, vi } from 'vitest';
import { PHYSICS_DT } from '@/config/constants';
import { CARS, TRACKS } from '@/data';
import { menuDriveInput } from '@/game/menuDriver';
import { RaceController, startGridInput } from '@/game/raceController';
import { decodeGhost } from '@/game/ghost';
import { resolveBarriers, resolveBodyGround } from '@/physics/collision';
import { resetToTrack } from '@/physics/reset';
import { Vehicle } from '@/physics/vehicle';
import { Track } from '@/track/track';

test('a driven valley lap saves the matching best and replay; a reset lap cannot replace them', () => {
  const store = new Map<string,string>();
  vi.stubGlobal('localStorage',{ getItem:(k:string)=>store.get(k)??null, setItem:(k:string,v:string)=>store.set(k,v) });
  try {
    const track=new Track(TRACKS.valley), vehicle=new Vehicle(CARS.hatch,track.query);
    resetToTrack(vehicle,track,track.data.startS-track.data.spawnBehindStart);
    const signals:number[]=[];
    const race=new RaceController(track,vehicle,n=>signals.push(n));
    const assists={abs:true,tcs:true,esc:true,autoGear:true};
    const step = () => {
      vehicle.step(race.phase==='countdown'?{...startGridInput,assists}:menuDriveInput(track,vehicle),PHYSICS_DT);
      resolveBarriers(vehicle,track); resolveBodyGround(vehicle,track.query);
      race.step(track.project(vehicle.pos[0],vehicle.pos[2]));
    };
    const driveLap = (number: number) => {
      let steps=0;
      while(race.timer.lap === number && steps++<50000) step();
      expect(race.timer.lap).toBe(number+1);
    };
    driveLap(1);
    expect(signals).toEqual([2,3,4]);
    expect(race.timer.laps[0]?.valid).toBe(true);
    const record=JSON.parse(store.get('apex.best.v1.valley.hatch')!);
    expect(record.lapMs).toBe(race.timer.laps[0].timeMs);
    expect(decodeGhost(store.get('apex.ghost.v1.valley.hatch')!)!.length).toBeGreaterThan(900);
    const reload=new RaceController(track,vehicle,()=>{});
    expect(reload.ghost?.sample(1)).not.toBeNull();
    race.timer.invalidate('reset');
    driveLap(2);
    expect(race.timer.laps.at(-1)?.valid).toBe(false);
    expect(race.best?.lapMs).toBe(record.lapMs);
  } finally { vi.unstubAllGlobals(); }
});
