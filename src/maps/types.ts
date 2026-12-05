import { GameMode, Team, Vec3 } from '../core/types';

export interface SpawnPoint {
  team: Team;
  position: Vec3;
  yaw: number;
}

export interface BombSite {
  id: 'A' | 'B';
  position: Vec3;
  radius: number;
}

export interface Waypoint {
  id: number;
  position: Vec3;
  neighbors: number[];
  tag?:
    | 'base_blue'
    | 'base_red'
    | 'mid'
    | 'flank_left'
    | 'flank_right'
    | 'bridge'
    | 'site_a'
    | 'site_b'
    | 'tunnel';
}

export interface MapLightingPreset {
  skyColor: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  sunColor: number;
  sunIntensity: number;
  sunPosition: Vec3;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
}

export interface MapConfig {
  id: string;
  name: string;
  glbPath: string;
  description: string;
  sizeLabel: string;
  recommendedModes: GameMode[];
  lighting: MapLightingPreset;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    maxY: number;
  };
  previewCamera: {
    center: Vec3;
    radius: number;
    height: number;
  };
  spawns: SpawnPoint[];
  dynamicSpawns: Vec3[];
  bombSites: BombSite[];
  waypoints: Waypoint[];
}
