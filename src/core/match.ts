import * as THREE from 'three';
import {
  BOT_NAMES_BLUE,
  BOT_NAMES_RED,
  DEFAULT_MATCH_RULES,
  MATCH_CONFIG,
  PLAYER_CONFIG,
} from '../config/game';
import {
  ARMOR_AMOUNT,
  ARMOR_PRICE,
  DEFUSE_KIT_PRICE,
  GRENADE_DAMAGE,
  GRENADE_PRICE,
  GRENADE_RADIUS,
  GUN_GAME_CHAIN,
  WEAPONS,
} from '../config/weapons';
import { resolveCharacterSkin } from '../config/skins';
import { MapConfig, SpawnPoint } from '../maps/types';
import { LoadedGLBMap } from '../render/glbMapLoader';
import {
  canStandUp,
  getLookDirection,
  getPlayerEyePosition,
  hasLineOfSight,
  movePlayerWithCollisions,
  raycastShot,
} from './physics';
import {
  AABB,
  GameEvent,
  GameMode,
  GrenadeEntity,
  MatchRules,
  MatchState,
  PlayerInput,
  PlayerState,
  Team,
  WeaponId,
} from './types';
import {
  applySpreadToDirection,
  computeShotSpread,
  createInitialWeapons,
  finishReload,
  getPlayerAvailableWeapons,
  resetWeaponsAmmo,
  startReload,
  startWeaponSwitch,
} from './weapons';

export interface NetworkStepCallbacks {
  onShot: (shot: {
    playerId: string;
    weapon: WeaponId;
    origin: { x: number; y: number; z: number };
    endPoint: { x: number; y: number; z: number };
    dir: { x: number; y: number; z: number };
    hitWorld: boolean;
    hitNormal?: { x: number; y: number; z: number };
    hitPlayerId?: string;
    hitZone?: 'body' | 'head';
    heavyMelee?: boolean;
  }) => void;
  onReload?: (playerId: string, weapon: WeaponId) => void;
  onGrenade?: (
    playerId: string,
    origin: { x: number; y: number; z: number },
    velocity: { x: number; y: number; z: number }
  ) => void;
}

export class GameSimulation {
  public map: MapConfig;
  public colliders: AABB[] = [];
  public colMeshes: THREE.Mesh[] = [];
  public rampMeshes: THREE.Mesh[] = [];
  public players: PlayerState[] = [];
  public grenades: GrenadeEntity[] = [];
  public localPlayerId = 'player-local';
  public match: MatchState;
  public rules: MatchRules = { ...DEFAULT_MATCH_RULES };
  public events: GameEvent[] = [];
  public localCtSkin = 'ct_swat';
  public localTSkin = 't_rebel';

  private killFeedCounter = 1;
  private grenadeCounter = 1;
  private bombBeepTimer = 0;
  private plantBeepTimer = 0;
  private prevFireState: Map<string, boolean> = new Map();
  private footstepAccum: Map<string, number> = new Map();
  private elapsedTime = 0;

  constructor(map: MapConfig) {
    this.map = map;
    this.match = this.createInitialMatchState('tdm', DEFAULT_MATCH_RULES);
  }

  public setMap(map: MapConfig): void {
    this.map = map;
    this.colliders = [];
    this.colMeshes = [];
    this.rampMeshes = [];
  }

  public setLoadedMap(map: MapConfig, loaded: LoadedGLBMap): void {
    this.map = {
      ...map,
      bounds: loaded.bounds,
      spawns: loaded.spawns,
      dynamicSpawns: loaded.dynamicSpawns,
      bombSites: loaded.bombSites,
    };
    this.colliders = loaded.colliders;
    this.colMeshes = loaded.colMeshes;
    this.rampMeshes = loaded.rampMeshes;
  }

  private createInitialMatchState(mode: GameMode, rules: MatchRules): MatchState {
    const duration =
      mode === 'zombie'
        ? MATCH_CONFIG.zombieDurationSeconds
        : rules.roundDurationSeconds;
    const target =
      mode === 'gungame'
        ? GUN_GAME_CHAIN.length
        : mode === 'tdm'
          ? rules.fragLimit
          : rules.roundLimit;

    return {
      mode,
      phase: 'menu',
      scoreBlue: 0,
      scoreRed: 0,
      targetScore: target,
      roundNumber: 1,
      roundOverTimer: 0,
      roundWinner: null,
      freezeTimer:
        mode === 'bomb'
          ? MATCH_CONFIG.bombFreezeSeconds
          : MATCH_CONFIG.otherFreezeSeconds,
      timeRemaining: duration,
      zombieCountdown: mode === 'zombie' ? MATCH_CONFIG.zombieCountdownSeconds : 0,
      bomb: {
        status: 'none',
        carrierId: null,
        siteId: null,
        position: null,
        fuseRemaining: 0,
        maxFuse: MATCH_CONFIG.bombFuseSeconds,
        actionProgress: 0,
        actionType: 'none',
      },
      killFeed: [],
      winner: null,
      announcement: null,
    };
  }

  public startMatch(
    playerTeam: Team,
    mode: GameMode,
    rules: MatchRules = DEFAULT_MATCH_RULES
  ): void {
    this.rules = { ...rules };
    this.players = [];
    this.grenades = [];
    this.events = [];
    this.prevFireState.clear();
    this.footstepAccum.clear();
    this.elapsedTime = 0;

    this.match = this.createInitialMatchState(mode, this.rules);
    this.match.phase = 'playing';

    const effectiveLocalTeam: Team =
      mode === 'zombie' ? 'blue' : playerTeam === 'zombie' ? 'blue' : playerTeam;

    const localSpawn = this.pickSpawn(effectiveLocalTeam, 0);
    this.players.push(
      this.createPlayer(
        this.localPlayerId,
        'Вы',
        effectiveLocalTeam,
        false,
        localSpawn,
        mode
      )
    );

    if (mode === 'gungame') {
      // Total participants = rules.maxPlayers (up to 12)
      const allNames = [...BOT_NAMES_BLUE, ...BOT_NAMES_RED];
      const botTotal = Math.max(1, this.rules.maxPlayers - 1);
      for (let i = 0; i < botTotal; i++) {
        const sp = this.pickSpawn(i % 2 === 0 ? 'red' : 'blue');
        const team: Team = i % 2 === 0 ? 'red' : 'blue';
        this.players.push(
          this.createPlayer(
            `bot-ffa-${i}`,
            allNames[i % allNames.length],
            team,
            true,
            sp,
            mode
          )
        );
      }
    } else if (mode === 'zombie') {
      const allNames = [...BOT_NAMES_BLUE, ...BOT_NAMES_RED];
      const botTotal = Math.max(1, this.rules.maxPlayers - 1);
      for (let i = 0; i < botTotal; i++) {
        const sp = this.map.spawns[(i + 1) % this.map.spawns.length];
        this.players.push(
          this.createPlayer(
            `bot-surv-${i}`,
            allNames[i % allNames.length],
            'blue',
            true,
            sp,
            mode
          )
        );
      }
      this.match.announcement = `Заражение через ${MATCH_CONFIG.zombieCountdownSeconds} с!`;
    } else {
      const half = Math.max(1, Math.floor(this.rules.maxPlayers / 2));
      const blueCount = effectiveLocalTeam === 'blue' ? 1 : 0;
      const redCount = effectiveLocalTeam === 'red' ? 1 : 0;

      for (let i = blueCount; i < half; i++) {
        const name = BOT_NAMES_BLUE[i % BOT_NAMES_BLUE.length];
        const spawn = this.pickSpawn('blue', i);
        this.players.push(
          this.createPlayer(`bot-blue-${i}`, name, 'blue', true, spawn, mode)
        );
      }
      for (let i = redCount; i < half; i++) {
        const name = BOT_NAMES_RED[i % BOT_NAMES_RED.length];
        const spawn = this.pickSpawn('red', i);
        this.players.push(
          this.createPlayer(`bot-red-${i}`, name, 'red', true, spawn, mode)
        );
      }
      if (mode === 'bomb') {
        this.assignBombCarrier();
      }
    }
  }

  private assignBombCarrier(): void {
    for (const p of this.players) p.hasBomb = false;
    const reds = this.players.filter((p) => p.team === 'red' && p.alive);
    if (reds.length === 0) return;
    // Always give C4 to local player if playing on Terrorist side
    const localRed = reds.find((p) => !p.isBot);
    const carrier =
      localRed ?? reds[Math.floor(Math.random() * reds.length)];
    carrier.hasBomb = true;
    this.match.bomb.status = 'carried';
    this.match.bomb.carrierId = carrier.id;
    this.match.bomb.position = null;
  }

  private createPlayer(
    id: string,
    name: string,
    team: Team,
    isBot: boolean,
    spawn: SpawnPoint,
    mode: GameMode
  ): PlayerState {
    const startPrimary: WeaponId | null =
      mode === 'bomb'
        ? null
        : mode === 'gungame'
          ? null
          : 'assault_rifle';
    const startSecondary: WeaponId = 'pistol';
    const activeWeapon: WeaponId =
      mode === 'gungame'
        ? GUN_GAME_CHAIN[0].weapon
        : startPrimary ?? startSecondary;

    return {
      id,
      name,
      team,
      isBot,
      alive: true,
      hp: this.rules.maxHp,
      maxHp: this.rules.maxHp,
      armor: mode === 'bomb' ? 0 : 100,
      maxArmor: 100,
      grenades: mode === 'tdm' || mode === 'zombie' ? 1 : 0,
      hasBomb: false,
      hasDefuseKit: false,
      money: mode === 'bomb' ? this.rules.startMoney : 0,
      position: { ...spawn.position },
      velocity: { x: 0, y: 0, z: 0 },
      yaw: spawn.yaw,
      pitch: 0,
      grounded: false,
      crouching: false,
      sprinting: false,
      aiming: false,
      activeWeapon,
      primaryWeapon: startPrimary,
      secondaryWeapon: startSecondary,
      weapons: createInitialWeapons(),
      fireCooldown: 0,
      reloading: false,
      reloadTimer: 0,
      switchTimer: 0,
      respawnTimer: 0,
      spawnProtectionTimer: 0,
      kills: 0,
      assists: 0,
      deaths: 0,
      headshots: 0,
      score: 0,
      damageDealtTo: {},
      gunGameLevel: 0,
      gunGameProgress: 0,
      recoilPitch: 0,
      spreadBloom: 0,
      walkPhase: 0,
      landingSlowTimer: 0,
      jumpCooldown: 0,
      lastFireTime: -10,
      deathTime: -10,
      lastDamageTime: -10,
      lastAttackerPos: null,
      characterSkin: isBot
        ? resolveCharacterSkin(
            team,
            team === 'blue'
              ? this.localCtSkin === 'random'
                ? 'random'
                : 'ct_swat'
              : this.localTSkin === 'random'
                ? 'random'
                : 't_rebel'
          )
        : resolveCharacterSkin(
            team,
            team === 'blue' ? this.localCtSkin : this.localTSkin
          ),
    };
  }

  public canPlayerUseBuyMenu(player: PlayerState): boolean {
    if (this.match.mode === 'gungame' || this.match.mode === 'zombie') return false;
    if (this.match.mode === 'tdm') {
      if (!player.alive) return true;
      // Near own spawn
      const spawns = this.map.spawns.filter((s) => s.team === player.team);
      return spawns.some(
        (s) =>
          Math.hypot(
            player.position.x - s.position.x,
            player.position.z - s.position.z
          ) < 9.5
      );
    }
    // Bomb mode: near spawn during first 25s of round
    const elapsedInRound =
      MATCH_CONFIG.bombRoundDurationSeconds - this.match.timeRemaining;
    if (elapsedInRound > 30) return false;
    const spawns = this.map.spawns.filter((s) => s.team === player.team);
    return spawns.some(
      (s) =>
        Math.hypot(
          player.position.x - s.position.x,
          player.position.z - s.position.z
        ) < 10.5
    );
  }

  public buyWeapon(playerId: string, weaponId: WeaponId): boolean {
    const player = this.players.find((p) => p.id === playerId);
    if (!player || !this.canPlayerUseBuyMenu(player)) return false;

    const cfg = WEAPONS[weaponId];
    if (!cfg.buyable) return false;

    if (this.match.mode === 'bomb') {
      if (player.money < cfg.price) return false;
      player.money -= cfg.price;
    }

    if (cfg.category === 'pistol') {
      player.secondaryWeapon = weaponId;
    } else {
      player.primaryWeapon = weaponId;
    }

    player.weapons[weaponId] = {
      id: weaponId,
      ammoInMag: cfg.magSize,
      reserveAmmo: cfg.reserveMax,
    };
    player.activeWeapon = weaponId;
    player.reloading = false;
    player.reloadTimer = 0;
    return true;
  }

  public buyArmor(playerId: string): boolean {
    const player = this.players.find((p) => p.id === playerId);
    if (!player || !this.canPlayerUseBuyMenu(player)) return false;
    if (player.armor >= player.maxArmor) return false;

    if (this.match.mode === 'bomb') {
      if (player.money < ARMOR_PRICE) return false;
      player.money -= ARMOR_PRICE;
    }
    player.armor = Math.min(player.maxArmor, player.armor + ARMOR_AMOUNT);
    return true;
  }

  public buyGrenade(playerId: string): boolean {
    const player = this.players.find((p) => p.id === playerId);
    if (!player || !this.canPlayerUseBuyMenu(player)) return false;
    if (player.grenades >= 2) return false;

    if (this.match.mode === 'bomb') {
      if (player.money < GRENADE_PRICE) return false;
      player.money -= GRENADE_PRICE;
    }
    player.grenades += 1;
    return true;
  }

  public buyDefuseKit(playerId: string): boolean {
    const player = this.players.find((p) => p.id === playerId);
    if (!player || !this.canPlayerUseBuyMenu(player)) return false;
    if (this.match.mode !== 'bomb' || player.team !== 'blue' || player.hasDefuseKit) {
      return false;
    }
    if (player.money < DEFUSE_KIT_PRICE) return false;
    player.money -= DEFUSE_KIT_PRICE;
    player.hasDefuseKit = true;
    return true;
  }

  private pickSpawn(team: Team, indexHint?: number): SpawnPoint {
    const pool =
      team === 'zombie'
        ? this.map.spawns.filter((s) => s.team === 'red')
        : this.map.spawns.filter((s) => s.team === team);
    const baseSpawns = pool.length > 0 ? pool : this.map.spawns;

    // Include Spawn_Flank_* and Spawn_AR_* in dynamic modes
    const extra: SpawnPoint[] =
      this.match.mode === 'gungame' ||
      (this.match.mode !== 'bomb' && indexHint === undefined)
        ? this.map.dynamicSpawns.map((pos) => ({
            team,
            position: pos,
            yaw: Math.atan2(pos.x, pos.z),
          }))
        : [];
    const teamSpawns =
      this.match.mode === 'gungame' && extra.length > 0
        ? [...this.map.spawns, ...extra]
        : [...baseSpawns, ...extra];

    if (indexHint !== undefined) {
      return teamSpawns[indexHint % teamSpawns.length];
    }

    const enemies = this.players.filter((p) =>
      this.match.mode === 'gungame'
        ? p.alive
        : p.alive && p.team !== team
    );
    if (enemies.length === 0) {
      return teamSpawns[Math.floor(Math.random() * teamSpawns.length)];
    }

    let bestSpawn = teamSpawns[0];
    let bestMinDist = -1;
    for (const sp of teamSpawns) {
      let minDist = Infinity;
      for (const e of enemies) {
        const d = Math.hypot(
          sp.position.x - e.position.x,
          sp.position.z - e.position.z
        );
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestSpawn = sp;
      }
    }
    return bestSpawn;
  }

  public getLocalPlayer(): PlayerState | undefined {
    return this.players.find((p) => p.id === this.localPlayerId);
  }

  public getElapsedTime(): number {
    return this.elapsedTime;
  }

  public step(dt: number, inputs: Map<string, PlayerInput>): void {
    if (this.match.phase !== 'playing') return;

    this.elapsedTime += dt;
    this.match.killFeed = this.match.killFeed.filter(
      (k) => this.elapsedTime - k.timestamp < MATCH_CONFIG.killFeedDurationSeconds
    );

    // Handle Bomb round-over countdown
    if (this.match.mode === 'bomb' && this.match.roundOverTimer > 0) {
      this.match.roundOverTimer -= dt;
      if (this.match.roundOverTimer <= 0) {
        this.startNextBombRound();
      }
      return;
    }

    // Handle Freeze-time at start of round/match
    if (this.match.freezeTimer > 0) {
      this.match.freezeTimer = Math.max(0, this.match.freezeTimer - dt);
      const secs = Math.ceil(this.match.freezeTimer);
      this.match.announcement =
        this.match.mode === 'bomb'
          ? `ПОДГОТОВКА: ${secs} с`
          : `БОЙ ЧЕРЕЗ ${secs}...`;

      for (const player of this.players) {
        if (!player.alive) continue;
        const raw = inputs.get(player.id);
        if (raw) {
          this.updatePlayer(
            player,
            {
              ...raw,
              moveForward: 0,
              moveRight: 0,
              jump: false,
              fire: false,
              throwGrenade: false,
              interact: false,
            },
            dt
          );
        }
      }
      if (this.match.freezeTimer <= 0) {
        this.match.announcement = null;
      }
      return;
    }

    // Mode-specific timers
    if (this.match.mode === 'zombie') {
      this.stepZombieMode(dt);
    } else if (this.match.mode === 'bomb') {
      this.stepBombTimer(dt);
    } else {
      this.match.timeRemaining = Math.max(0, this.match.timeRemaining - dt);
    }

    // Update players
    for (const player of this.players) {
      if (!player.alive) {
        if (this.match.mode !== 'bomb') {
          player.respawnTimer -= dt;
          if (player.respawnTimer <= 0) {
            this.respawnPlayer(player);
          }
        }
        continue;
      }

      const input = inputs.get(player.id);
      if (input) {
        this.updatePlayer(player, input, dt);
      }
    }

    // Bomb plant/defuse interaction
    this.stepGrenades(dt);
    if (this.match.mode === 'bomb') {
      this.stepBombInteraction(inputs, dt);
      this.checkBombRoundWinConditions();
    } else if (this.match.mode === 'tdm') {
      if (this.match.scoreBlue >= this.match.targetScore) {
        this.endMatch('blue');
      } else if (this.match.scoreRed >= this.match.targetScore) {
        this.endMatch('red');
      } else if (this.match.timeRemaining <= 0) {
        this.endMatch(
          this.match.scoreBlue > this.match.scoreRed
            ? 'blue'
            : this.match.scoreRed > this.match.scoreBlue
              ? 'red'
              : 'draw'
        );
      }
    } else if (this.match.mode === 'gungame') {
      if (this.match.timeRemaining <= 0) {
        const leader = [...this.players].sort(
          (a, b) => b.gunGameLevel - a.gunGameLevel || b.kills - a.kills
        )[0];
        this.endMatch(leader ? leader.name : 'draw');
      }
    }
  }

  private stepZombieMode(dt: number): void {
    if (this.match.zombieCountdown > 0) {
      this.match.zombieCountdown = Math.max(0, this.match.zombieCountdown - dt);
      this.match.announcement = `Заражение через ${Math.ceil(this.match.zombieCountdown)} с!`;
      if (this.match.zombieCountdown <= 0) {
        this.match.announcement = 'ЗОМБИ ВЫРВАЛИСЬ!';
        // Infect 2 random bots (or players if needed)
        const candidates = [...this.players].sort(() => Math.random() - 0.5);
        const botFirst = candidates.sort((a, b) => Number(b.isBot) - Number(a.isBot));
        for (let i = 0; i < Math.min(2, botFirst.length); i++) {
          this.turnIntoZombie(botFirst[i]);
        }
      }
      return;
    }

    this.match.timeRemaining = Math.max(0, this.match.timeRemaining - dt);
    const humansAlive = this.players.filter((p) => p.team !== 'zombie' && p.alive);
    if (humansAlive.length === 0) {
      this.endMatch('zombie');
    } else if (this.match.timeRemaining <= 0) {
      this.endMatch('blue');
    }
  }

  private turnIntoZombie(player: PlayerState): void {
    player.team = 'zombie';
    player.characterSkin = 'zombie';
    player.alive = true;
    player.maxHp = MATCH_CONFIG.zombieMaxHp;
    player.hp = MATCH_CONFIG.zombieMaxHp;
    player.armor = 0;
    player.activeWeapon = 'zombie_claw';
    player.reloading = false;
    player.aiming = false;
    this.events.push({ type: 'zombie_infected', playerId: player.id });
  }

  private stepBombTimer(dt: number): void {
    if (this.match.bomb.status === 'planted' && this.match.bomb.position) {
      this.match.bomb.fuseRemaining = Math.max(
        0,
        this.match.bomb.fuseRemaining - dt
      );

      // Accelerating beep
      const rem = this.match.bomb.fuseRemaining;
      const interval =
        rem <= 2 ? 0.1 : rem <= 5 ? 0.2 : rem <= 10 ? 0.42 : 0.95;
      this.bombBeepTimer += dt;
      if (this.bombBeepTimer >= interval) {
        this.bombBeepTimer = 0;
        const pitchMult = rem <= 5 ? 1.25 : 1.0;
        this.events.push({
          type: 'bomb_beep',
          position: { ...this.match.bomb.position },
          pitchMultiplier: pitchMult,
        });
      }

      if (this.match.bomb.fuseRemaining <= 0) {
        this.explodeBomb(this.match.bomb.position);
      }
    } else {
      this.match.timeRemaining = Math.max(0, this.match.timeRemaining - dt);
      if (this.match.timeRemaining <= 0) {
        this.awardBombRound('blue', 'Время истекло! Победа Спецназа');
      }
    }
  }

  private explodeBomb(pos: { x: number; y: number; z: number }): void {
    this.match.bomb.status = 'exploded';
    this.events.push({ type: 'bomb_exploded', position: { ...pos } });

    // CS2-style radial bomb damage
    for (const p of this.players) {
      if (!p.alive) continue;
      const dist = Math.hypot(
        p.position.x - pos.x,
        p.position.y - pos.y,
        p.position.z - pos.z
      );
      if (dist > 28) continue;
      let dmg = 0;
      if (dist <= 8) {
        dmg = 220; // guaranteed lethal in epicenter
      } else {
        const t = 1 - (dist - 8) / 20;
        dmg = Math.round(140 * t * t);
      }
      if (dmg > 0) {
        p.hp = Math.max(0, p.hp - dmg);
        p.lastDamageTime = this.elapsedTime;
        if (p.hp <= 0) {
          p.alive = false;
          p.deaths += 1;
        }
      }
    }

    this.awardBombRound('red', 'Бомба взорвалась! Победа Террористов');
  }

  private stepBombInteraction(
    inputs: Map<string, PlayerInput>,
    dt: number
  ): void {
    // 1. Dropped C4 pickup by alive Terrorist
    if (this.match.bomb.status === 'dropped' && this.match.bomb.position) {
      const bp = this.match.bomb.position;
      for (const p of this.players) {
        if (!p.alive || p.team !== 'red') continue;
        if (Math.hypot(p.position.x - bp.x, p.position.z - bp.z) <= 1.9) {
          p.hasBomb = true;
          this.match.bomb.status = 'carried';
          this.match.bomb.carrierId = p.id;
          this.match.bomb.position = null;
          break;
        }
      }
    }

    let someoneActing = false;

    if (this.match.bomb.status === 'carried') {
      // Carrier planting at A or B (via E or holding C4 + LMB)
      for (const p of this.players) {
        if (!p.alive || p.team !== 'red' || !p.hasBomb) continue;
        const inp = inputs.get(p.id);
        const wantsPlant =
          Boolean(inp?.interact) ||
          (p.activeWeapon === 'c4' && Boolean(inp?.fire));
        if (!wantsPlant) continue;

        const site = this.map.bombSites.find(
          (s) =>
            Math.hypot(p.position.x - s.position.x, p.position.z - s.position.z) <=
            s.radius
        );
        if (site) {
          someoneActing = true;
          this.match.bomb.actionType = 'planting';
          this.match.bomb.actionProgress += dt / MATCH_CONFIG.bombPlantTimeSeconds;
          this.plantBeepTimer += dt;
          if (this.plantBeepTimer >= 0.42) {
            this.plantBeepTimer = 0;
            this.events.push({
              type: 'bomb_plant_tick',
              isLocalPlayer: p.id === this.localPlayerId,
            });
          }
          if (this.match.bomb.actionProgress >= 1) {
            p.hasBomb = false;
            if (p.activeWeapon === 'c4') {
              p.activeWeapon = p.primaryWeapon ?? p.secondaryWeapon;
            }
            this.match.bomb.status = 'planted';
            this.match.bomb.carrierId = null;
            this.match.bomb.siteId = site.id;
            this.match.bomb.position = { ...p.position };
            this.match.bomb.fuseRemaining = MATCH_CONFIG.bombFuseSeconds;
            this.match.bomb.actionProgress = 0;
            this.match.bomb.actionType = 'none';
            this.bombBeepTimer = 0;
            p.money += MATCH_CONFIG.bombPlantReward;
            p.score += 2;
            this.match.announcement = 'БОМБА УСТАНОВЛЕНА!';
            this.events.push({ type: 'bomb_planted', siteId: site.id });
          }
          break;
        }
      }
    } else if (
      this.match.bomb.status === 'planted' &&
      this.match.bomb.position
    ) {
      const bp = this.match.bomb.position;
      for (const p of this.players) {
        if (!p.alive || p.team !== 'blue') continue;
        const inp = inputs.get(p.id);
        if (!inp?.interact) continue;

        if (Math.hypot(p.position.x - bp.x, p.position.z - bp.z) <= 3.5) {
          someoneActing = true;
          this.match.bomb.actionType = 'defusing';
          const defuseDuration = p.hasDefuseKit
            ? MATCH_CONFIG.bombDefuseKitTimeSeconds
            : MATCH_CONFIG.bombDefuseTimeSeconds;
          this.match.bomb.actionProgress += dt / defuseDuration;
          if (this.match.bomb.actionProgress >= 1) {
            this.match.bomb.status = 'defused';
            this.match.bomb.actionProgress = 0;
            this.match.bomb.actionType = 'none';
            p.money += MATCH_CONFIG.bombDefuseReward;
            p.score += 2;
            this.events.push({ type: 'bomb_defused' });
            this.awardBombRound('blue', 'Бомба обезврежена! Победа Спецназа');
          }
          break;
        }
      }
    }

    if (!someoneActing) {
      this.match.bomb.actionProgress = 0;
      this.match.bomb.actionType = 'none';
      this.plantBeepTimer = 0;
    }
  }

  private checkBombRoundWinConditions(): void {
    if (this.match.roundOverTimer > 0) return;
    const blueAlive = this.players.some((p) => p.team === 'blue' && p.alive);
    const redAlive = this.players.some((p) => p.team === 'red' && p.alive);

    if (!redAlive && this.match.bomb.status !== 'planted') {
      this.awardBombRound('blue', 'Все атакующие уничтожены!');
    } else if (!blueAlive) {
      this.awardBombRound('red', 'Все защитники уничтожены!');
    }
  }

  private awardBombRound(winner: 'blue' | 'red', reason: string): void {
    if (this.match.roundOverTimer > 0) return;
    this.match.roundWinner = winner;
    this.match.announcement = reason;
    this.match.roundOverTimer = MATCH_CONFIG.bombRoundEndPauseSeconds;

    if (winner === 'blue') this.match.scoreBlue += 1;
    else this.match.scoreRed += 1;

    for (const p of this.players) {
      p.money +=
        p.team === winner
          ? MATCH_CONFIG.bombWinReward
          : MATCH_CONFIG.bombLossReward;
    }

    if (
      this.match.scoreBlue >= this.match.targetScore ||
      this.match.scoreRed >= this.match.targetScore
    ) {
      this.endMatch(winner);
    }
  }

  private startNextBombRound(): void {
    this.match.roundNumber += 1;
    this.match.roundWinner = null;
    this.match.roundOverTimer = 0;
    this.match.freezeTimer = MATCH_CONFIG.bombFreezeSeconds;
    this.match.announcement = `Раунд ${this.match.roundNumber}`;
    this.match.timeRemaining = this.rules.roundDurationSeconds;
    this.match.bomb = {
      status: 'none',
      carrierId: null,
      siteId: null,
      position: null,
      fuseRemaining: 0,
      maxFuse: MATCH_CONFIG.bombFuseSeconds,
      actionProgress: 0,
      actionType: 'none',
    };

    let blueIdx = 0;
    let redIdx = 0;
    for (const p of this.players) {
      const idx = p.team === 'blue' ? blueIdx++ : redIdx++;
      const spawn = this.pickSpawn(p.team, idx);
      p.alive = true;
      p.hp = this.rules.maxHp;
      p.maxHp = this.rules.maxHp;
      p.hasBomb = false;
      p.damageDealtTo = {};
      p.position = { ...spawn.position };
      p.velocity = { x: 0, y: 0, z: 0 };
      p.yaw = spawn.yaw;
      p.pitch = 0;
      p.crouching = false;
      p.aiming = false;
      resetWeaponsAmmo(p);
      p.activeWeapon = p.primaryWeapon ?? p.secondaryWeapon;
    }
    this.assignBombCarrier();
  }

  private endMatch(winner: Team | 'draw' | string): void {
    this.match.phase = 'ended';
    this.match.winner = winner;
  }

  private respawnPlayer(player: PlayerState): void {
    const spawn = this.pickSpawn(player.team);
    player.alive = true;
    player.hp = player.team === 'zombie' ? MATCH_CONFIG.zombieMaxHp : this.rules.maxHp;
    player.maxHp = player.hp;
    if (this.match.mode !== 'bomb') {
      player.armor = player.team === 'zombie' ? 0 : 100;
    }
    player.position = { ...spawn.position };
    player.velocity = { x: 0, y: 0, z: 0 };
    player.yaw = spawn.yaw;
    player.pitch = 0;
    player.crouching = false;
    player.sprinting = false;
    player.aiming = false;
    player.spawnProtectionTimer =
      this.match.mode === 'tdm' || this.match.mode === 'gungame'
        ? MATCH_CONFIG.spawnProtectionSeconds
        : 0;
    resetWeaponsAmmo(player);

    const available = getPlayerAvailableWeapons(player, this.match.mode);
    player.activeWeapon = available[0];
    this.events.push({ type: 'player_respawn', playerId: player.id });
  }

  public stepNetworkPlayer(
    player: PlayerState,
    input: PlayerInput,
    dt: number,
    netCb: NetworkStepCallbacks
  ): void {
    if (!player.alive) return;
    if (this.match.freezeTimer > 0) {
      player.yaw += input.lookDeltaX;
      player.pitch = Math.max(
        -Math.PI * 0.48,
        Math.min(Math.PI * 0.48, player.pitch + input.lookDeltaY)
      );
      const available = getPlayerAvailableWeapons(player, this.match.mode);
      if (
        input.switchWeapon &&
        input.switchWeapon !== player.activeWeapon &&
        available.includes(input.switchWeapon)
      ) {
        startWeaponSwitch(player, input.switchWeapon);
      }
      if (player.switchTimer > 0) {
        player.switchTimer = Math.max(0, player.switchTimer - dt);
      }
      player.aiming =
        input.aim && !WEAPONS[player.activeWeapon].isMelee && !player.reloading;
      player.crouching = input.crouch;
      return;
    }
    this.updatePlayer(player, input, dt, netCb);
  }

  private updatePlayer(
    player: PlayerState,
    input: PlayerInput,
    dt: number,
    netCb?: NetworkStepCallbacks
  ): void {
    if (player.spawnProtectionTimer > 0) {
      player.spawnProtectionTimer = Math.max(0, player.spawnProtectionTimer - dt);
    }
    player.yaw += input.lookDeltaX;
    player.pitch = Math.max(
      -Math.PI * 0.48,
      Math.min(Math.PI * 0.48, player.pitch + input.lookDeltaY)
    );

    player.recoilPitch = Math.max(0, player.recoilPitch - dt * 0.14);
    player.spreadBloom = Math.max(0, player.spreadBloom - dt * 0.09);

    if (input.crouch) {
      player.crouching = true;
    } else if (player.crouching && canStandUp(player, this.colliders, this.colMeshes)) {
      player.crouching = false;
    }

    const available = getPlayerAvailableWeapons(player, this.match.mode);
    if (
      input.switchWeapon &&
      input.switchWeapon !== player.activeWeapon &&
      available.includes(input.switchWeapon)
    ) {
      startWeaponSwitch(player, input.switchWeapon);
    }

    if (player.switchTimer > 0) {
      player.switchTimer = Math.max(0, player.switchTimer - dt);
    }

    if (input.reload) {
      if (startReload(player)) {
        this.events.push({
          type: 'reload_start',
          playerId: player.id,
          weapon: player.activeWeapon,
          isLocalPlayer: player.id === this.localPlayerId,
        });
        netCb?.onReload?.(player.id, player.activeWeapon);
      }
    }

    if (player.reloading) {
      player.reloadTimer -= dt;
      if (player.reloadTimer <= 0) {
        finishReload(player);
      }
    }

    const weaponCfg = WEAPONS[player.activeWeapon];

    player.aiming =
      input.aim && !weaponCfg.isMelee && !player.reloading && player.switchTimer <= 0;

    player.sprinting =
      input.sprint &&
      !player.crouching &&
      !player.aiming &&
      input.moveForward > 0.2;

    const forwardX = -Math.sin(player.yaw);
    const forwardZ = -Math.cos(player.yaw);
    const rightX = Math.cos(player.yaw);
    const rightZ = -Math.sin(player.yaw);

    let wishX = forwardX * input.moveForward + rightX * input.moveRight;
    let wishZ = forwardZ * input.moveForward + rightZ * input.moveRight;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    if (player.landingSlowTimer > 0) {
      player.landingSlowTimer = Math.max(0, player.landingSlowTimer - dt);
    }
    if (player.jumpCooldown > 0) {
      player.jumpCooldown = Math.max(0, player.jumpCooldown - dt);
    }

    let speed = PLAYER_CONFIG.walkSpeed * weaponCfg.moveSpeedMultiplier;
    if (player.crouching) speed *= PLAYER_CONFIG.crouchMultiplier;
    else if (player.aiming) speed *= PLAYER_CONFIG.aimMultiplier;
    else if (player.sprinting) speed *= PLAYER_CONFIG.sprintMultiplier;

    if (!this.rules.bhopEnabled && player.landingSlowTimer > 0) {
      const recovery = 1 - player.landingSlowTimer / 0.45;
      speed *= 0.65 + 0.35 * recovery;
    }

    if (this.rules.bhopEnabled && !player.grounded && wishLen > 0.1) {
      // Classic air-strafe speed boost when BHop is enabled
      speed *= 1.18;
    }

    const targetVx = wishX * speed;
    const targetVz = wishZ * speed;
    const accel = player.grounded
      ? PLAYER_CONFIG.groundAccel
      : this.rules.bhopEnabled
        ? PLAYER_CONFIG.airAccel * 1.8
        : PLAYER_CONFIG.airAccel;
    const blend = Math.min(1, accel * dt);

    player.velocity.x += (targetVx - player.velocity.x) * blend;
    player.velocity.z += (targetVz - player.velocity.z) * blend;

    const canJump = this.rules.bhopEnabled || player.jumpCooldown <= 0;
    if (input.jump && player.grounded && !player.crouching && canJump) {
      player.velocity.y = PLAYER_CONFIG.jumpVelocity;
      player.grounded = false;
    }

    const wasGrounded = player.grounded;
    player.velocity.y -= PLAYER_CONFIG.gravity * dt;
    movePlayerWithCollisions(player, dt, this.colliders, this.colMeshes);

    // Fall safety: return player/bot to nearest spawn if below map
    if (player.position.y < -5) {
      const sp = this.pickSpawn(player.team);
      player.position = { ...sp.position };
      player.velocity = { x: 0, y: 0, z: 0 };
      player.grounded = true;
    }

    if (!this.rules.bhopEnabled && !wasGrounded && player.grounded) {
      player.landingSlowTimer = 0.45;
      player.jumpCooldown = 0.3;
    }

    const horizSpeed = Math.hypot(player.velocity.x, player.velocity.z);
    if (player.grounded && horizSpeed > 0.6) {
      player.walkPhase += horizSpeed * dt * 1.65;
      const accum = (this.footstepAccum.get(player.id) ?? 0) + horizSpeed * dt;
      if (accum >= 2.6) {
        this.footstepAccum.set(player.id, 0);
        this.events.push({
          type: 'footstep',
          playerId: player.id,
          isLocalPlayer: player.id === this.localPlayerId,
        });
      } else {
        this.footstepAccum.set(player.id, accum);
      }
    }

    if (player.fireCooldown > 0) {
      player.fireCooldown = Math.max(0, player.fireCooldown - dt);
    }

    const wasFiring = this.prevFireState.get(player.id) ?? false;
    this.prevFireState.set(player.id, input.fire);

    const wantsHeavyClaw =
      player.activeWeapon === 'zombie_claw' && input.aim;
    const wantsFire =
      wantsHeavyClaw ||
      (weaponCfg.automatic ? input.fire : input.fire && !wasFiring);
    if (
      wantsFire &&
      player.fireCooldown <= 0 &&
      !player.reloading &&
      player.switchTimer <= 0
    ) {
      this.tryFireWeapon(player, wantsHeavyClaw, netCb);
    }

    if (input.throwGrenade && player.grenades > 0 && player.team !== 'zombie') {
      player.grenades -= 1;
      const eye = getPlayerEyePosition(player);
      const dir = getLookDirection(player.yaw, player.pitch);
      const origin = {
        x: eye.x + dir.x * 0.6,
        y: eye.y + dir.y * 0.6,
        z: eye.z + dir.z * 0.6,
      };
      const velocity = {
        x: dir.x * 16 + player.velocity.x * 0.4,
        y: dir.y * 16 + 4.2,
        z: dir.z * 16 + player.velocity.z * 0.4,
      };
      if (netCb?.onGrenade) {
        netCb.onGrenade(player.id, origin, velocity);
      } else {
        this.grenades.push({
          id: this.grenadeCounter++,
          ownerId: player.id,
          team: player.team,
          position: origin,
          velocity,
          fuseTimer: 1.8,
        });
      }
    }
  }

  private stepGrenades(dt: number): void {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuseTimer -= dt;
      g.velocity.y -= 20 * dt;

      const nextX = g.position.x + g.velocity.x * dt;
      const nextY = g.position.y + g.velocity.y * dt;
      const nextZ = g.position.z + g.velocity.z * dt;

      const hitsBox = (x: number, y: number, z: number) => {
        const r = 0.14;
        for (const c of this.colliders) {
          if (
            x + r > c.minX &&
            x - r < c.maxX &&
            y + r > c.minY &&
            y - r < c.maxY &&
            z + r > c.minZ &&
            z - r < c.maxZ
          ) {
            return true;
          }
        }
        return false;
      };

      let bounced = false;
      if (hitsBox(nextX, g.position.y, g.position.z)) {
        g.velocity.x *= -0.45;
        bounced = true;
      } else {
        g.position.x = nextX;
      }

      if (hitsBox(g.position.x, nextY, g.position.z)) {
        if (Math.abs(g.velocity.y) > 2.2) bounced = true;
        g.velocity.y *= -0.4;
        g.velocity.x *= 0.72;
        g.velocity.z *= 0.72;
      } else {
        g.position.y = nextY;
      }

      if (hitsBox(g.position.x, g.position.y, nextZ)) {
        g.velocity.z *= -0.45;
        bounced = true;
      } else {
        g.position.z = nextZ;
      }

      if (bounced) {
        this.events.push({ type: 'grenade_bounce', position: { ...g.position } });
      }

      if (g.fuseTimer <= 0) {
        this.explodeGrenade(g);
        this.grenades.splice(i, 1);
      }
    }
  }

  private explodeGrenade(g: GrenadeEntity): void {
    this.events.push({ type: 'grenade_explode', position: { ...g.position } });
    const owner = this.players.find((p) => p.id === g.ownerId);

    for (const victim of this.players) {
      if (!victim.alive) continue;
      if (
        this.match.mode !== 'gungame' &&
        victim.team === g.team &&
        victim.id !== g.ownerId
      ) {
        continue;
      }

      const dx = victim.position.x - g.position.x;
      const dy = victim.position.y + 0.9 - g.position.y;
      const dz = victim.position.z - g.position.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > GRENADE_RADIUS) continue;

      const falloff = 1 - dist / GRENADE_RADIUS;
      let dmg = Math.round(GRENADE_DAMAGE * falloff);
      // Reduced damage behind cover
      const targetEye = getPlayerEyePosition(victim);
      if (!hasLineOfSight(g.position, targetEye, this.colliders, this.colMeshes)) {
        dmg = Math.round(dmg * 0.45);
      }
      if (victim.id === g.ownerId) dmg = Math.round(dmg * 0.5);
      if (dmg <= 0) continue;

      if (victim.armor > 0) {
        const absorbed = Math.min(victim.armor, Math.round(dmg * 0.4));
        victim.armor -= absorbed;
        dmg -= absorbed;
      }

      victim.hp = Math.max(0, victim.hp - dmg);
      victim.lastDamageTime = this.elapsedTime;
      const inv = 1 / (dist || 1);
      victim.velocity.x += dx * inv * 6 * falloff;
      victim.velocity.y += 3.5 * falloff;
      victim.velocity.z += dz * inv * 6 * falloff;

      if (owner && victim.id !== owner.id) {
        this.events.push({
          type: 'hit_confirm',
          attackerId: owner.id,
          victimId: victim.id,
          headshot: false,
          damage: dmg,
        });
      }

      if (victim.hp <= 0 && owner) {
        this.handleKill(owner, victim, 'knife', false);
      }
    }
  }

  private tryFireWeapon(
    player: PlayerState,
    heavyMelee = false,
    netCb?: NetworkStepCallbacks
  ): void {
    if (player.activeWeapon === 'c4') return;
    const cfg = WEAPONS[player.activeWeapon];
    const slot = player.weapons[player.activeWeapon];

    if (!cfg.isMelee) {
      if (slot.ammoInMag <= 0) {
        if (slot.reserveAmmo > 0 && startReload(player)) {
          this.events.push({
            type: 'reload_start',
            playerId: player.id,
            weapon: player.activeWeapon,
            isLocalPlayer: player.id === this.localPlayerId,
          });
        }
        return;
      }
      slot.ammoInMag -= 1;
    }

    player.fireCooldown = 1 / cfg.fireRate;
    player.lastFireTime = this.elapsedTime;
    const eye = getPlayerEyePosition(player);
    const effectivePitch = Math.max(
      -Math.PI * 0.48,
      Math.min(Math.PI * 0.48, player.pitch + player.recoilPitch)
    );
    const baseDir = getLookDirection(player.yaw, effectivePitch);
    const spread = computeShotSpread(player);
    const pellets = cfg.pellets ?? 1;

    const crouchRecoilScale = player.crouching ? 0.65 : 1.0;
    player.recoilPitch = Math.min(
      0.18,
      player.recoilPitch + cfg.recoilKick * crouchRecoilScale
    );
    player.spreadBloom = Math.min(
      cfg.maxBloom,
      player.spreadBloom + cfg.bloomPerShot * crouchRecoilScale
    );
    if (cfg.hasScopeOverlay) {
      player.aiming = false;
    }

    const teamFilter = this.match.mode === 'gungame' ? undefined : player.team;

    for (let i = 0; i < pellets; i++) {
      const shotDir = applySpreadToDirection(baseDir, spread);
      const hit = raycastShot(
        eye,
        shotDir,
        cfg.range,
        this.colliders,
        this.players,
        player.id,
        teamFilter,
        this.colMeshes
      );

      const endPoint = hit
        ? hit.point
        : {
            x: eye.x + shotDir.x * cfg.range,
            y: eye.y + shotDir.y * cfg.range,
            z: eye.z + shotDir.z * cfg.range,
          };

      const isHeadshot = hit?.hitType === 'player' && hit.hitZone === 'head';

      this.events.push({
        type: 'fire',
        shooterId: player.id,
        weapon: player.activeWeapon,
        origin: eye,
        endPoint,
        hitWorld: hit?.hitType === 'world',
        hitNormal: hit?.normal,
        hitPlayerId: hit?.playerId,
        headshot: isHeadshot,
        isLocalPlayer: player.id === this.localPlayerId,
      });

      if (netCb) {
        netCb.onShot({
          playerId: player.id,
          weapon: player.activeWeapon,
          origin: eye,
          endPoint,
          dir: shotDir,
          hitWorld: hit?.hitType === 'world',
          hitNormal: hit?.normal,
          hitPlayerId: hit?.playerId,
          hitZone: hit?.hitZone,
          heavyMelee,
        });
        continue;
      }

      if (hit && hit.hitType === 'player' && hit.playerId) {
        const victim = this.players.find((p) => p.id === hit.playerId);
        if (victim && victim.alive && victim.spawnProtectionTimer <= 0) {
          let dmg = Math.round(
            cfg.damage *
              (heavyMelee ? 1.65 : 1.0) *
              (isHeadshot ? cfg.headshotMultiplier : 1.0)
          );

          // Gun Game Knife is a guaranteed 1-hit kill even vs 100 HP + 100 AP
          if (this.match.mode === 'gungame' && player.activeWeapon === 'knife') {
            dmg = 300;
          } else if (victim.armor > 0) {
            const absorbed = Math.min(victim.armor, Math.round(dmg * 0.45));
            victim.armor -= absorbed;
            dmg -= absorbed;
          }

          // Knockback (especially noticeable against Zombies!)
          const kb = (cfg.knockback ?? 1.5) * (victim.team === 'zombie' ? 1.4 : 0.4);
          victim.velocity.x += shotDir.x * kb;
          victim.velocity.z += shotDir.z * kb;

          // Zombie infection check
          if (this.match.mode === 'zombie' && player.team === 'zombie' && victim.team !== 'zombie') {
            this.handleKill(player, victim, player.activeWeapon, isHeadshot);
            this.turnIntoZombie(victim);
            continue;
          }

          victim.hp = Math.max(0, victim.hp - dmg);
          victim.lastDamageTime = this.elapsedTime;
          victim.lastAttackerPos = { ...player.position };
          victim.damageDealtTo = victim.damageDealtTo ?? {};
          player.damageDealtTo[victim.id] =
            (player.damageDealtTo[victim.id] ?? 0) + dmg;

          this.events.push({
            type: 'hit_confirm',
            attackerId: player.id,
            victimId: victim.id,
            headshot: isHeadshot,
            damage: dmg,
          });

          if (victim.hp <= 0) {
            this.handleKill(player, victim, player.activeWeapon, isHeadshot);
          }
        }
      }
    }

    if (!cfg.isMelee && slot.ammoInMag === 0 && slot.reserveAmmo > 0) {
      if (startReload(player)) {
        this.events.push({
          type: 'reload_start',
          playerId: player.id,
          weapon: player.activeWeapon,
          isLocalPlayer: player.id === this.localPlayerId,
        });
      }
    }
  }

  private handleKill(
    killer: PlayerState,
    victim: PlayerState,
    weapon: WeaponId,
    headshot: boolean
  ): void {
    victim.alive = false;
    victim.deathTime = this.elapsedTime;
    victim.deaths += 1;

    // Drop C4 if victim was carrying it
    if (this.match.mode === 'bomb' && victim.hasBomb) {
      victim.hasBomb = false;
      this.match.bomb.status = 'dropped';
      this.match.bomb.carrierId = null;
      this.match.bomb.position = { ...victim.position };
    }

    // Award Assists to teammates who dealt >= 25 damage to this victim
    for (const other of this.players) {
      if (
        other.id !== killer.id &&
        other.team === killer.team &&
        (other.damageDealtTo[victim.id] ?? 0) >= MATCH_CONFIG.assistMinDamage
      ) {
        other.assists += 1;
        other.score += 1;
      }
      if (other.damageDealtTo[victim.id]) {
        delete other.damageDealtTo[victim.id];
      }
    }

    victim.respawnTimer =
      this.match.mode === 'gungame'
        ? MATCH_CONFIG.gunGameRespawnSeconds
        : MATCH_CONFIG.respawnDelaySeconds;

    killer.kills += 1;
    killer.score += 2 + (headshot ? 1 : 0);
    if (headshot) killer.headshots += 1;

    if (this.match.mode === 'tdm') {
      if (killer.team === 'blue') this.match.scoreBlue += 1;
      else if (killer.team === 'red') this.match.scoreRed += 1;
    } else if (this.match.mode === 'bomb') {
      killer.money +=
        MATCH_CONFIG.bombKillReward +
        (headshot ? MATCH_CONFIG.bombHeadshotBonus : 0);
    } else if (this.match.mode === 'gungame') {
      const currentEntry = GUN_GAME_CHAIN[killer.gunGameLevel];
      if (currentEntry) {
        killer.gunGameProgress += 1;
        if (killer.gunGameProgress >= currentEntry.killsRequired) {
          killer.gunGameLevel += 1;
          killer.gunGameProgress = 0;
          if (killer.gunGameLevel >= GUN_GAME_CHAIN.length) {
            this.endMatch(killer.name);
          } else {
            const nextW = GUN_GAME_CHAIN[killer.gunGameLevel].weapon;
            killer.activeWeapon = nextW;
            killer.reloading = false;
            killer.weapons[nextW] = {
              id: nextW,
              ammoInMag: WEAPONS[nextW].magSize,
              reserveAmmo: WEAPONS[nextW].reserveMax,
            };
          }
        }
      }
    }

    this.match.killFeed.unshift({
      id: this.killFeedCounter++,
      killerName: killer.name,
      killerTeam: killer.team,
      victimName: victim.name,
      victimTeam: victim.team,
      weapon,
      headshot,
      timestamp: this.elapsedTime,
    });

    if (this.match.killFeed.length > MATCH_CONFIG.killFeedMaxItems) {
      this.match.killFeed.length = MATCH_CONFIG.killFeedMaxItems;
    }

    this.events.push({
      type: 'player_killed',
      killerId: killer.id,
      victimId: victim.id,
      weapon,
      headshot,
    });
  }
}
