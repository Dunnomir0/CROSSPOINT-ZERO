import { GameMode } from '../core/types';
import { MapConfig } from './types';

export const DUST_MAP: MapConfig = {
  id: 'dust',
  name: 'Dust',
  glbPath: './maps/block_strike_dust_map.glb',
  description: 'Классическая пустынная карта с точками A и B, тоннелем и мидом',
  sizeLabel: 'Средняя • Закладка бомбы',
  recommendedModes: ['bomb'],
  lighting: {
    skyColor: 0xe6d2b5,
    fogColor: 0xe6d2b5,
    fogNear: 50,
    fogFar: 145,
    sunColor: 0xfff3d1,
    sunIntensity: 1.3,
    sunPosition: { x: 32, y: 48, z: 22 },
    hemiSkyColor: 0xfffbeb,
    hemiGroundColor: 0x9c7a54,
    hemiIntensity: 0.92,
  },
  bounds: { minX: -36, maxX: 36, minZ: -36, maxZ: 36, maxY: 16 },
  previewCamera: { center: { x: 0, y: 2, z: 0 }, radius: 34, height: 18 },
  spawns: [
    { team: 'blue', position: { x: -2, y: 0.05, z: -28 }, yaw: Math.PI },
    { team: 'red', position: { x: -6, y: 2.05, z: 25 }, yaw: 0 },
  ],
  dynamicSpawns: [],
  bombSites: [
    { id: 'A', position: { x: 17.5, y: 2.05, z: -24 }, radius: 3.0 },
    { id: 'B', position: { x: -17.5, y: 0.08, z: -14.5 }, radius: 3.0 },
  ],
  waypoints: [
    { id: 0, position: { x: -16, y: 0.5, z: 0 }, neighbors: [1], tag: 'flank_left' },
    { id: 1, position: { x: 0, y: 0.5, z: 0 }, neighbors: [0, 2], tag: 'mid' },
    { id: 2, position: { x: 16, y: 0.5, z: 0 }, neighbors: [1], tag: 'flank_right' },
  ],
};

export const POLYGON_MAP: MapConfig = {
  id: 'polygon',
  name: 'Полигон',
  glbPath: './maps/crosspoint_tdm_arena.glb',
  description: 'Симметричная тактическая арена с флангами, контейнерами и мостиками',
  sizeLabel: 'Средняя • Командный бой / Зомби',
  recommendedModes: ['tdm', 'zombie'],
  lighting: {
    skyColor: 0x93c5fd,
    fogColor: 0xbfdbfe,
    fogNear: 48,
    fogFar: 135,
    sunColor: 0xffffff,
    sunIntensity: 1.15,
    sunPosition: { x: 28, y: 46, z: 24 },
    hemiSkyColor: 0xe0f2fe,
    hemiGroundColor: 0x475569,
    hemiIntensity: 0.85,
  },
  bounds: { minX: -32, maxX: 32, minZ: -32, maxZ: 32, maxY: 16 },
  previewCamera: { center: { x: 0, y: 2, z: 0 }, radius: 30, height: 16 },
  spawns: [
    { team: 'blue', position: { x: -5.5, y: 0.08, z: -21.2 }, yaw: Math.PI },
    { team: 'red', position: { x: -5.5, y: 0.08, z: 21.2 }, yaw: 0 },
  ],
  dynamicSpawns: [],
  bombSites: [],
  waypoints: [
    { id: 0, position: { x: -18, y: 0.5, z: 0 }, neighbors: [1], tag: 'flank_left' },
    { id: 1, position: { x: 0, y: 0.5, z: 0 }, neighbors: [0, 2], tag: 'mid' },
    { id: 2, position: { x: 18, y: 0.5, z: 0 }, neighbors: [1], tag: 'flank_right' },
  ],
};

export const TERMINAL_MAP: MapConfig = {
  id: 'terminal',
  name: 'Терминал',
  glbPath: './maps/crosspoint_arms_race_cargo.glb',
  description: 'Индустриальный грузовой ангар с контейнерами, эстакадой и рампами',
  sizeLabel: 'Компактная • Гонка вооружений',
  recommendedModes: ['gungame', 'zombie'],
  lighting: {
    skyColor: 0x64748b,
    fogColor: 0x475569,
    fogNear: 40,
    fogFar: 120,
    sunColor: 0xe2e8f0,
    sunIntensity: 1.35,
    sunPosition: { x: 24, y: 42, z: -20 },
    hemiSkyColor: 0xcbd5e1,
    hemiGroundColor: 0x1e293b,
    hemiIntensity: 0.72,
  },
  bounds: { minX: -28, maxX: 28, minZ: -28, maxZ: 28, maxY: 16 },
  previewCamera: { center: { x: 0, y: 2, z: 0 }, radius: 26, height: 14 },
  spawns: [
    { team: 'blue', position: { x: -17.2, y: 0.08, z: -17.2 }, yaw: Math.PI },
    { team: 'red', position: { x: 17.2, y: 0.08, z: 17.2 }, yaw: 0 },
  ],
  dynamicSpawns: [],
  bombSites: [],
  waypoints: [
    { id: 0, position: { x: -14, y: 0.5, z: 0 }, neighbors: [1], tag: 'flank_left' },
    { id: 1, position: { x: 0, y: 0.5, z: 0 }, neighbors: [0, 2], tag: 'mid' },
    { id: 2, position: { x: 14, y: 0.5, z: 0 }, neighbors: [1], tag: 'flank_right' },
  ],
};

export const OUTPOST_MAP: MapConfig = {
  id: 'outpost',
  name: 'Аванпост',
  glbPath: 'procedural:outpost',
  description: 'Карантинная база с бункером, вышкой, складом и вертолётной зоной',
  sizeLabel: 'Большая (75×75 м) • Зомби-выживание',
  recommendedModes: ['zombie'],
  lighting: {
    skyColor: 0x0f172a,
    fogColor: 0x1e293b,
    fogNear: 34,
    fogFar: 115,
    sunColor: 0x93c5fd,
    sunIntensity: 0.85,
    sunPosition: { x: -28, y: 42, z: -22 },
    hemiSkyColor: 0x3b82f6,
    hemiGroundColor: 0x1e293b,
    hemiIntensity: 0.65,
  },
  bounds: { minX: -38, maxX: 38, minZ: -38, maxZ: 38, maxY: 16 },
  previewCamera: { center: { x: 0, y: 2, z: 0 }, radius: 38, height: 20 },
  spawns: [
    { team: 'blue', position: { x: 0, y: 0.05, z: 0 }, yaw: 0 },
    { team: 'red', position: { x: -32, y: 0.05, z: -32 }, yaw: 0 },
  ],
  dynamicSpawns: [],
  bombSites: [],
  waypoints: [
    { id: 0, position: { x: -20, y: 0.5, z: 0 }, neighbors: [1], tag: 'flank_left' },
    { id: 1, position: { x: 0, y: 0.5, z: 14 }, neighbors: [0, 2], tag: 'mid' },
    { id: 2, position: { x: 20, y: 0.5, z: 0 }, neighbors: [1], tag: 'flank_right' },
  ],
};

export const MAPS: MapConfig[] = [DUST_MAP, POLYGON_MAP, TERMINAL_MAP, OUTPOST_MAP];

export function getMapById(id: string): MapConfig {
  return MAPS.find((m) => m.id === id) ?? POLYGON_MAP;
}

export function getDefaultMapForMode(mode: GameMode): MapConfig {
  if (mode === 'bomb') return DUST_MAP;
  if (mode === 'gungame') return TERMINAL_MAP;
  if (mode === 'zombie') return OUTPOST_MAP;
  return POLYGON_MAP;
}
