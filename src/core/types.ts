export type Team = 'blue' | 'red' | 'zombie';

export type GameMode = 'tdm' | 'bomb' | 'gungame' | 'zombie';

export type BotDifficulty = 'easy' | 'normal' | 'hard';

export type WeaponId =
  | 'pistol'
  | 'revolver'
  | 'smg'
  | 'shotgun'
  | 'assault_rifle'
  | 'heavy_rifle'
  | 'sniper_rifle'
  | 'knife'
  | 'zombie_claw'
  | 'c4';

export type WeaponCategory =
  | 'pistol'
  | 'smg'
  | 'shotgun'
  | 'rifle'
  | 'sniper'
  | 'melee';

export type ControlMode = 'auto' | 'desktop' | 'touch';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type AimMode = 'hold' | 'toggle';
export type CrouchMode = 'hold' | 'toggle';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface PlayerInput {
  moveForward: number;
  moveRight: number;
  lookDeltaX: number;
  lookDeltaY: number;
  jump: boolean;
  sprint: boolean;
  crouch: boolean;
  fire: boolean;
  aim: boolean;
  reload: boolean;
  interact: boolean;
  throwGrenade: boolean;
  switchWeapon: WeaponId | null;
}

export interface GrenadeEntity {
  id: number;
  ownerId: string;
  team: Team;
  position: Vec3;
  velocity: Vec3;
  fuseTimer: number;
}

export interface WeaponSlotState {
  id: WeaponId;
  ammoInMag: number;
  reserveAmmo: number;
}

export interface PlayerState {
  id: string;
  name: string;
  team: Team;
  isBot: boolean;
  alive: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  grenades: number;
  hasBomb: boolean;
  hasDefuseKit: boolean;
  money: number;
  position: Vec3;
  velocity: Vec3;
  yaw: number;
  pitch: number;
  grounded: boolean;
  crouching: boolean;
  sprinting: boolean;
  aiming: boolean;
  activeWeapon: WeaponId;
  primaryWeapon: WeaponId | null;
  secondaryWeapon: WeaponId;
  weapons: Record<WeaponId, WeaponSlotState>;
  fireCooldown: number;
  reloading: boolean;
  reloadTimer: number;
  switchTimer: number;
  respawnTimer: number;
  spawnProtectionTimer: number;
  kills: number;
  assists: number;
  deaths: number;
  headshots: number;
  score: number;
  damageDealtTo: Record<string, number>;
  gunGameLevel: number;
  gunGameProgress: number;
  recoilPitch: number;
  spreadBloom: number;
  walkPhase: number;
  landingSlowTimer: number;
  jumpCooldown: number;
  lastFireTime: number;
  deathTime: number;
  lastDamageTime: number;
  lastAttackerPos: Vec3 | null;
  characterSkin?: string;
  pingMs?: number;
}

export type HitZone = 'body' | 'head';

export interface RaycastHit {
  distance: number;
  point: Vec3;
  normal: Vec3;
  hitType: 'world' | 'player';
  playerId?: string;
  hitZone?: HitZone;
}

export interface KillFeedEntry {
  id: number;
  killerName: string;
  killerTeam: Team;
  victimName: string;
  victimTeam: Team;
  weapon: WeaponId;
  headshot: boolean;
  timestamp: number;
}

export type MatchPhase = 'menu' | 'playing' | 'paused' | 'ended';

export type BombStatus = 'none' | 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded';

export interface BombState {
  status: BombStatus;
  carrierId: string | null;
  siteId: 'A' | 'B' | null;
  position: Vec3 | null;
  fuseRemaining: number;
  maxFuse: number;
  actionProgress: number;
  actionType: 'none' | 'planting' | 'defusing';
}

export interface MatchState {
  mode: GameMode;
  phase: MatchPhase;
  scoreBlue: number;
  scoreRed: number;
  targetScore: number;
  roundNumber: number;
  roundOverTimer: number;
  roundWinner: Team | 'draw' | null;
  freezeTimer: number;
  timeRemaining: number;
  zombieCountdown: number;
  bomb: BombState;
  killFeed: KillFeedEntry[];
  winner: Team | 'draw' | string | null;
  announcement: string | null;
}

export type GameEvent =
  | {
      type: 'fire';
      shooterId: string;
      weapon: WeaponId;
      origin: Vec3;
      endPoint: Vec3;
      hitWorld: boolean;
      hitNormal?: Vec3;
      hitPlayerId?: string;
      headshot?: boolean;
      isLocalPlayer: boolean;
    }
  | {
      type: 'reload_start';
      playerId: string;
      weapon: WeaponId;
      isLocalPlayer: boolean;
    }
  | {
      type: 'hit_confirm';
      attackerId: string;
      victimId: string;
      headshot: boolean;
      damage: number;
    }
  | {
      type: 'player_killed';
      killerId: string;
      victimId: string;
      weapon: WeaponId;
      headshot: boolean;
    }
  | {
      type: 'player_respawn';
      playerId: string;
    }
  | {
      type: 'footstep';
      playerId: string;
      isLocalPlayer: boolean;
    }
  | {
      type: 'bomb_planted';
      siteId: 'A' | 'B';
    }
  | {
      type: 'bomb_defused';
    }
  | {
      type: 'bomb_exploded';
      position: Vec3;
    }
  | {
      type: 'bomb_beep';
      position: Vec3;
      pitchMultiplier: number;
    }
  | {
      type: 'bomb_plant_tick';
      isLocalPlayer: boolean;
    }
  | {
      type: 'grenade_bounce';
      position: Vec3;
    }
  | {
      type: 'zombie_infected';
      playerId: string;
    }
  | {
      type: 'grenade_explode';
      position: Vec3;
    };

export interface CrosshairSettings {
  color: string;
  length: number;
  thickness: number;
  gap: number;
  centerDot: boolean;
  dynamic: boolean;
}

export interface MatchRules {
  maxHp: number; // 50..250
  startMoney: number; // 800..16000
  roundDurationSeconds: number; // 60..300
  bhopEnabled: boolean;
  roundLimit: number; // 3..13 (Bomb & Zombie)
  fragLimit: number; // 15..100 (TDM)
  maxPlayers: number; // 2..12 (safe max 6v6 / 12 FFA)
}

export interface GameSettings {
  controlMode: ControlMode;
  mouseSensitivity: number;
  touchSensitivity: number;
  adsSensitivityMultiplier: number;
  invertY: boolean;
  aimMode: AimMode;
  crouchMode: CrouchMode;
  autoFire: boolean;
  touchButtonScale: number;
  touchButtonOpacity: number;
  graphicsQuality: GraphicsQuality;
  pixelRatioCap: number;
  shadows: boolean;
  showFps: boolean;
  volume: number;
  fov: number;
  selectedSkin: string;
  weaponSkins?: Record<string, string>;
  ctSkin: string;
  tSkin: string;
  crosshair: CrosshairSettings;
}
