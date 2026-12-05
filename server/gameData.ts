import { BombSite, MatchRules, SpawnPoint, WeaponId, WeaponSlotState } from './types';

export interface ServerWeaponConfig {
  id: WeaponId;
  price: number;
  buyable: boolean;
  isMelee: boolean;
  isPrimary: boolean;
  damage: number;
  headshotMultiplier: number;
  fireRate: number;
  magSize: number;
  reserveMax: number;
  reloadTime: number;
  range: number;
}

export const WEAPONS: Record<WeaponId, ServerWeaponConfig> = {
  pistol: {
    id: 'pistol',
    price: 300,
    buyable: true,
    isMelee: false,
    isPrimary: false,
    damage: 22,
    headshotMultiplier: 2,
    fireRate: 5,
    magSize: 12,
    reserveMax: 60,
    reloadTime: 1.25,
    range: 90,
  },
  revolver: {
    id: 'revolver',
    price: 700,
    buyable: true,
    isMelee: false,
    isPrimary: false,
    damage: 44,
    headshotMultiplier: 2.1,
    fireRate: 2.2,
    magSize: 7,
    reserveMax: 35,
    reloadTime: 1.65,
    range: 110,
  },
  smg: {
    id: 'smg',
    price: 1250,
    buyable: true,
    isMelee: false,
    isPrimary: true,
    damage: 14,
    headshotMultiplier: 1.85,
    fireRate: 13,
    magSize: 32,
    reserveMax: 128,
    reloadTime: 1.6,
    range: 75,
  },
  shotgun: {
    id: 'shotgun',
    price: 1500,
    buyable: true,
    isMelee: false,
    isPrimary: true,
    damage: 13,
    headshotMultiplier: 1.5,
    fireRate: 1.25,
    magSize: 6,
    reserveMax: 30,
    reloadTime: 2.1,
    range: 34,
  },
  assault_rifle: {
    id: 'assault_rifle',
    price: 2400,
    buyable: true,
    isMelee: false,
    isPrimary: true,
    damage: 19,
    headshotMultiplier: 2,
    fireRate: 9.5,
    magSize: 30,
    reserveMax: 120,
    reloadTime: 1.85,
    range: 130,
  },
  heavy_rifle: {
    id: 'heavy_rifle',
    price: 2900,
    buyable: true,
    isMelee: false,
    isPrimary: true,
    damage: 24,
    headshotMultiplier: 2,
    fireRate: 7.2,
    magSize: 25,
    reserveMax: 100,
    reloadTime: 2.05,
    range: 145,
  },
  sniper_rifle: {
    id: 'sniper_rifle',
    price: 4200,
    buyable: true,
    isMelee: false,
    isPrimary: true,
    damage: 92,
    headshotMultiplier: 2,
    fireRate: 0.8,
    magSize: 5,
    reserveMax: 25,
    reloadTime: 2.35,
    range: 220,
  },
  knife: {
    id: 'knife',
    price: 0,
    buyable: false,
    isMelee: true,
    isPrimary: false,
    damage: 55,
    headshotMultiplier: 2,
    fireRate: 2.2,
    magSize: 0,
    reserveMax: 0,
    reloadTime: 0,
    range: 2.7,
  },
  zombie_claw: {
    id: 'zombie_claw',
    price: 0,
    buyable: false,
    isMelee: true,
    isPrimary: false,
    damage: 65,
    headshotMultiplier: 1.5,
    fireRate: 2,
    magSize: 0,
    reserveMax: 0,
    reloadTime: 0,
    range: 2.8,
  },
  c4: {
    id: 'c4',
    price: 0,
    buyable: false,
    isMelee: true,
    isPrimary: false,
    damage: 0,
    headshotMultiplier: 1,
    fireRate: 1,
    magSize: 0,
    reserveMax: 0,
    reloadTime: 0,
    range: 0,
  },
};

export const GUN_GAME_CHAIN: Array<{ weapon: WeaponId; killsRequired: number }> = [
  { weapon: 'pistol', killsRequired: 1 },
  { weapon: 'revolver', killsRequired: 1 },
  { weapon: 'smg', killsRequired: 1 },
  { weapon: 'shotgun', killsRequired: 1 },
  { weapon: 'assault_rifle', killsRequired: 1 },
  { weapon: 'heavy_rifle', killsRequired: 1 },
  { weapon: 'sniper_rifle', killsRequired: 1 },
  { weapon: 'knife', killsRequired: 1 },
];

export const ARMOR_AMOUNT = 50;
export const ARMOR_PRICE = 650;
export const GRENADE_PRICE = 300;
export const GRENADE_DAMAGE = 95;
export const GRENADE_RADIUS = 7;
export const DEFUSE_KIT_PRICE = 400;

export const MATCH_CONFIG = {
  teamSize: 5,
  ffaMaxPlayers: 10,
  tdmTargetScore: 35,
  tdmDurationSeconds: 300,
  bombTargetRounds: 5,
  bombRoundDurationSeconds: 105,
  bombFreezeSeconds: 6,
  otherFreezeSeconds: 3,
  bombRoundEndPauseSeconds: 4.0,
  spawnProtectionSeconds: 2.0,
  bombFuseSeconds: 35,
  bombPlantTimeSeconds: 3.5,
  bombDefuseTimeSeconds: 10.0,
  bombDefuseKitTimeSeconds: 5.0,
  assistMinDamage: 25,
  bombStartMoney: 800,
  bombKillReward: 300,
  bombHeadshotBonus: 150,
  bombPlantReward: 300,
  bombDefuseReward: 300,
  bombWinReward: 2500,
  bombLossReward: 1400,
  respawnDelaySeconds: 3.0,
  gunGameRespawnSeconds: 1.5,
  zombieCountdownSeconds: 7.0,
  zombieRoundDurationSeconds: 120,
  zombieMaxHp: 450,
  killFeedMaxItems: 6,
};

export const DEFAULT_MATCH_RULES: MatchRules = {
  maxHp: 100,
  startMoney: 800,
  roundDurationSeconds: 105,
  bhopEnabled: false,
  roundLimit: 5,
  fragLimit: 35,
  maxPlayers: 10,
};

export const BOT_NAMES_BLUE = [
  'Сокол',
  'Барс',
  'Гром',
  'Кобра',
  'Ветер',
  'Атлас',
  'Щит',
  'Зенит',
];

export const BOT_NAMES_RED = [
  'Шакал',
  'Ворон',
  'Скат',
  'Фантом',
  'Клык',
  'Вулкан',
  'Сумрак',
  'Титан',
];

export interface ServerMapData {
  id: string;
  spawns: SpawnPoint[];
  bombSites: BombSite[];
}

export const MAPS_DATA: Record<string, ServerMapData> = {
  dust: {
    id: 'dust',
    spawns: [
      { team: 'blue', position: { x: -2, y: 0.05, z: -28 }, yaw: Math.PI },
      { team: 'red', position: { x: -6, y: 2.05, z: 25 }, yaw: 0 },
    ],
    bombSites: [
      { id: 'A', position: { x: 17.5, y: 2.05, z: -24 }, radius: 3 },
      { id: 'B', position: { x: -17.5, y: 0.08, z: -14.5 }, radius: 3 },
    ],
  },
  polygon: {
    id: 'polygon',
    spawns: [
      { team: 'blue', position: { x: -5.5, y: 0.08, z: -21.2 }, yaw: Math.PI },
      { team: 'red', position: { x: -5.5, y: 0.08, z: 21.2 }, yaw: 0 },
    ],
    bombSites: [],
  },
  terminal: {
    id: 'terminal',
    spawns: [
      { team: 'blue', position: { x: -17.2, y: 0.08, z: -17.2 }, yaw: Math.PI },
      { team: 'red', position: { x: 17.2, y: 0.08, z: 17.2 }, yaw: 0 },
    ],
    bombSites: [],
  },
  outpost: {
    id: 'outpost',
    spawns: [
      { team: 'blue', position: { x: 0, y: 0.05, z: 0 }, yaw: 0 },
      { team: 'red', position: { x: -32, y: 0.05, z: -32 }, yaw: 0 },
    ],
    bombSites: [],
  },
};

export function createDefaultWeapons(): Record<WeaponId, WeaponSlotState> {
  return {
    pistol: { id: 'pistol', ammoInMag: WEAPONS.pistol.magSize, reserveAmmo: WEAPONS.pistol.reserveMax },
    revolver: { id: 'revolver', ammoInMag: WEAPONS.revolver.magSize, reserveAmmo: WEAPONS.revolver.reserveMax },
    smg: { id: 'smg', ammoInMag: WEAPONS.smg.magSize, reserveAmmo: WEAPONS.smg.reserveMax },
    shotgun: { id: 'shotgun', ammoInMag: WEAPONS.shotgun.magSize, reserveAmmo: WEAPONS.shotgun.reserveMax },
    assault_rifle: { id: 'assault_rifle', ammoInMag: WEAPONS.assault_rifle.magSize, reserveAmmo: WEAPONS.assault_rifle.reserveMax },
    heavy_rifle: { id: 'heavy_rifle', ammoInMag: WEAPONS.heavy_rifle.magSize, reserveAmmo: WEAPONS.heavy_rifle.reserveMax },
    sniper_rifle: { id: 'sniper_rifle', ammoInMag: WEAPONS.sniper_rifle.magSize, reserveAmmo: WEAPONS.sniper_rifle.reserveMax },
    knife: { id: 'knife', ammoInMag: 0, reserveAmmo: 0 },
    zombie_claw: { id: 'zombie_claw', ammoInMag: 0, reserveAmmo: 0 },
    c4: { id: 'c4', ammoInMag: 0, reserveAmmo: 0 },
  };
}
