/** Fixed render viewpoint for CI-only scenery inspection, not a player camera. */
export type InspectionView = { position: [number,number,number]; target: [number,number,number] };
export interface DebugApi {
  state(): {
    screen: string;                 // 当前界面 id，见 07 §7.1
    trackId: string | null; carId: string | null;
    endlessWorld: 'road' | 'accretion' | null;
    endlessRail: { rail: import('@/game/settings').EndlessRail; speedKmh: number; z: number } | null;
    cameraMode: import('@/render/cameraRig').CameraMode | null;
    cameraPosition: [number,number,number];
    carModel: 'glb' | 'placeholder' | null; paint: number | null;
    speedKmh: number; rpm: number; gear: number;
    peakCarImpact: number;
    pos: [number, number, number]; q: [number, number, number, number];
    lap: number; lapTimeMs: number; lastLapMs: number | null; bestLapMs: number | null;
    lapInvalid: boolean; progressS: number;
    renderFrame: number; fps: number; drawCalls: number; triangles: number; quality: 'low' | 'medium' | 'high';
    onlinePaths: Record<string, 'relay' | 'direct'>; // 联机：其他玩家的位置走中转还是直连
  };
  onlineCars(): { id: string; meshes: number; transparent: number; paint?: number }[];
  startRace(trackId: 'valley' | 'coast' | 'endless', carId: 'hatch' | 'coupe' | 'rally'): Promise<void>; // 跳过菜单直接进入倒计时
  setPaint(index: number): void;
  setInputOverride(inp: { steer: number; throttle: number; brake: number; handbrake: number } | null): void; // 非 null 时替代真实输入
  skipCountdown(): void;
  inspectCamera?(view: InspectionView | null): void;
}
declare global { interface Window { __apex: DebugApi; } }
