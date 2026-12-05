import {
  BombState,
  GameMode,
  KillFeedEntry,
  MatchRules,
  Team,
  Vec3,
  WeaponId,
  WeaponSlotState,
} from '../core/types';
import { BombSite, SpawnPoint } from '../maps/types';
import { LobbyRoom, ServerListItem } from './lobbyState';

export interface NetPlayerState {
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
  reloading: boolean;
  respawnTimer: number;
  spawnProtectionTimer: number;
  kills: number;
  assists: number;
  deaths: number;
  headshots: number;
  score: number;
  gunGameLevel: number;
  gunGameProgress: number;
  walkPhase: number;
  characterSkin?: string;
  pingMs?: number;
}

export interface NetMatchState {
  mode: GameMode;
  phase: 'menu' | 'playing' | 'paused' | 'ended';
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

export interface NetGrenadeEntity {
  id: number;
  ownerId: string;
  team: Team;
  position: Vec3;
  velocity: Vec3;
  fuseTimer: number;
}

export interface NetSnapshot {
  tick: number;
  serverTime: number;
  players: NetPlayerState[];
  match: NetMatchState;
  grenades: NetGrenadeEntity[];
}

export type NetGameEvent =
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
    }
  | {
      type: 'reload_start';
      playerId: string;
      weapon: WeaponId;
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
      playerId: string;
    }
  | {
      type: 'zombie_infected';
      playerId: string;
    }
  | {
      type: 'grenade_explode';
      position: Vec3;
    };

export type ClientMessage =
  | { type: 'hello'; playerId: string; nickname: string }
  | { type: 'update_nickname'; nickname: string }
  | { type: 'ping'; t: number; lastPingMs?: number }
  | { type: 'list_rooms'; kind?: 'lan' | 'online' }
  | {
      type: 'create_room';
      kind: 'lan' | 'online';
      isPublic: boolean;
      name?: string;
      mode: GameMode;
      mapId: string;
      rules: MatchRules;
      fillWithBots: boolean;
      region?: 'ru' | 'eu';
    }
  | { type: 'join_room'; code: string }
  | {
      type: 'quick_match';
      modes: GameMode[];
      region: 'auto' | 'ru' | 'eu';
    }
  | { type: 'leave_room' }
  | { type: 'switch_team'; team: 'blue' | 'red' }
  | { type: 'toggle_ready' }
  | {
      type: 'update_room_config';
      mode?: GameMode;
      mapId?: string;
      fillWithBots?: boolean;
      rules?: MatchRules;
    }
  | {
      type: 'start_match';
      mapSpawns?: SpawnPoint[];
      bombSites?: BombSite[];
    }
  | {
      type: 'player_state';
      position: Vec3;
      velocity: Vec3;
      yaw: number;
      pitch: number;
      grounded: boolean;
      crouching: boolean;
      sprinting: boolean;
      aiming: boolean;
      activeWeapon: WeaponId;
      walkPhase: number;
      interact: boolean;
    }
  | {
      type: 'fire';
      weapon: WeaponId;
      origin: Vec3;
      endPoint: Vec3;
      dir: Vec3;
      hitWorld: boolean;
      hitNormal?: Vec3;
      hitPlayerId?: string;
      hitZone?: 'body' | 'head';
      heavyMelee?: boolean;
    }
  | { type: 'reload'; weapon: WeaponId }
  | {
      type: 'buy';
      item: 'weapon' | 'armor' | 'grenade' | 'defuse_kit';
      weaponId?: WeaponId;
    }
  | { type: 'throw_grenade'; origin: Vec3; velocity: Vec3 }
  | {
      type: 'bot_sync';
      bots: Array<{
        id: string;
        position: Vec3;
        velocity: Vec3;
        yaw: number;
        pitch: number;
        grounded: boolean;
        crouching: boolean;
        sprinting: boolean;
        aiming: boolean;
        activeWeapon: WeaponId;
        walkPhase: number;
        interact: boolean;
      }>;
    }
  | {
      type: 'bot_fire';
      botId: string;
      weapon: WeaponId;
      origin: Vec3;
      endPoint: Vec3;
      dir: Vec3;
      hitWorld: boolean;
      hitNormal?: Vec3;
      hitPlayerId?: string;
      hitZone?: 'body' | 'head';
      heavyMelee?: boolean;
    };

export type ServerMessage =
  | { type: 'welcome'; playerId: string; serverTime: number }
  | { type: 'pong'; t: number; serverTime: number }
  | { type: 'error'; message: string }
  | {
      type: 'rooms_list';
      lanRooms: ServerListItem[];
      publicServers: ServerListItem[];
    }
  | { type: 'room_state'; room: LobbyRoom | null }
  | { type: 'match_started'; room: LobbyRoom; snapshot: NetSnapshot }
  | { type: 'snapshot'; snapshot: NetSnapshot }
  | { type: 'events'; events: NetGameEvent[] }
  | { type: 'match_ended'; snapshot: NetSnapshot };
