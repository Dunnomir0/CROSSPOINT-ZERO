import {
  ARMOR_AMOUNT,
  ARMOR_PRICE,
  BOT_NAMES_BLUE,
  BOT_NAMES_RED,
  DEFUSE_KIT_PRICE,
  GRENADE_DAMAGE,
  GRENADE_PRICE,
  GRENADE_RADIUS,
  GUN_GAME_CHAIN,
  MAPS_DATA,
  MATCH_CONFIG,
  WEAPONS,
  createDefaultWeapons,
} from './gameData';
import {
  BombSite,
  GameMode,
  LobbyRoom,
  MatchRules,
  NetGameEvent,
  NetGrenadeEntity,
  NetMatchState,
  NetPlayerState,
  NetSnapshot,
  SpawnPoint,
  Team,
  Vec3,
  WeaponId,
} from './types';

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function r2Vec(v: Vec3): Vec3 {
  return { x: r2(v.x), y: r2(v.y), z: r2(v.z) };
}

interface ServerPlayerInternal extends NetPlayerState {
  damageDealtTo: Record<string, number>;
  interact: boolean;
  lastFireServerTime: number;
  reloadTimer: number;
}

export class ServerMatchEngine {
  public match: NetMatchState;
  public players: ServerPlayerInternal[] = [];
  public grenades: NetGrenadeEntity[] = [];
  private spawns: SpawnPoint[] = [];
  private bombSites: BombSite[] = [];
  private rules: MatchRules;
  private tick = 0;
  private elapsedTime = 0;
  private killFeedCounter = 1;
  private grenadeIdCounter = 1;
  private bombBeepTimer = 0;
  private plantBeepTimer = 0;
  private pendingEvents: NetGameEvent[] = [];

  constructor(
    room: LobbyRoom,
    customSpawns?: SpawnPoint[],
    customBombSites?: BombSite[]
  ) {
    this.rules = { ...room.rules };
    const mapData = MAPS_DATA[room.mapId] ?? MAPS_DATA.polygon;
    this.spawns =
      customSpawns && customSpawns.length > 0 ? customSpawns : mapData.spawns;
    this.bombSites =
      customBombSites && customBombSites.length > 0
        ? customBombSites
        : mapData.bombSites;

    this.match = this.createInitialMatchState(room.mode, this.rules);
    this.initPlayers(room);
  }

  private createInitialMatchState(
    mode: GameMode,
    rules: MatchRules
  ): NetMatchState {
    const targetScore =
      mode === 'tdm'
        ? rules.fragLimit
        : mode === 'bomb'
          ? rules.roundLimit
          : mode === 'gungame'
            ? GUN_GAME_CHAIN.length
            : 1;

    const timeRemaining =
      mode === 'tdm'
        ? MATCH_CONFIG.tdmDurationSeconds
        : mode === 'bomb'
          ? rules.roundDurationSeconds
          : mode === 'zombie'
            ? MATCH_CONFIG.zombieRoundDurationSeconds
            : 0;

    return {
      mode,
      phase: 'playing',
      scoreBlue: 0,
      scoreRed: 0,
      targetScore,
      roundNumber: 1,
      roundOverTimer: 0,
      roundWinner: null,
      freezeTimer:
        mode === 'bomb'
          ? MATCH_CONFIG.bombFreezeSeconds
          : MATCH_CONFIG.otherFreezeSeconds,
      timeRemaining,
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
      announcement:
        mode === 'bomb'
          ? 'Раунд 1 — Закупка'
          : mode === 'zombie'
            ? 'Разбегайтесь! Скоро появятся зомби'
            : 'БОЙ НАЧАЛСЯ!',
    };
  }

  private pickSpawn(team: Team, indexHint = 0): SpawnPoint {
    const teamKey: 'blue' | 'red' = team === 'red' ? 'red' : 'blue';
    const matching = this.spawns.filter((s) => s.team === teamKey);
    const base =
      matching.length > 0
        ? matching[indexHint % matching.length]
        : this.spawns[indexHint % Math.max(1, this.spawns.length)] ?? {
            team: teamKey,
            position: { x: 0, y: 0.1, z: 0 },
            yaw: 0,
          };
    const angle = ((indexHint * 137.5) % 360) * (Math.PI / 180);
    const radius = indexHint === 0 ? 0 : 1.4 + (indexHint % 3) * 0.7;
    return {
      team: base.team,
      position: {
        x: base.position.x + Math.cos(angle) * radius,
        y: base.position.y,
        z: base.position.z + Math.sin(angle) * radius,
      },
      yaw: base.yaw,
    };
  }

  private createPlayer(
    id: string,
    name: string,
    team: Team,
    isBot: boolean,
    indexHint: number,
    mode: GameMode,
    pingMs?: number
  ): ServerPlayerInternal {
    const spawn = this.pickSpawn(team, indexHint);
    const startWeapon: WeaponId =
      mode === 'gungame'
        ? GUN_GAME_CHAIN[0].weapon
        : mode === 'bomb'
          ? 'pistol'
          : mode === 'zombie'
            ? 'heavy_rifle'
            : 'assault_rifle';

    const primaryWeapon: WeaponId | null =
      mode === 'bomb' || mode === 'gungame' ? null : startWeapon;

    return {
      id,
      name,
      team,
      isBot,
      alive: true,
      hp: this.rules.maxHp,
      maxHp: this.rules.maxHp,
      armor: mode === 'bomb' ? 0 : 50,
      maxArmor: 100,
      grenades: mode === 'tdm' ? 1 : 0,
      hasBomb: false,
      hasDefuseKit: false,
      money: mode === 'bomb' ? this.rules.startMoney : 0,
      position: { ...spawn.position },
      velocity: { x: 0, y: 0, z: 0 },
      yaw: spawn.yaw,
      pitch: 0,
      grounded: true,
      crouching: false,
      sprinting: false,
      aiming: false,
      activeWeapon: startWeapon,
      primaryWeapon,
      secondaryWeapon: 'pistol',
      weapons: createDefaultWeapons(),
      reloading: false,
      respawnTimer: 0,
      spawnProtectionTimer: MATCH_CONFIG.spawnProtectionSeconds,
      kills: 0,
      assists: 0,
      deaths: 0,
      headshots: 0,
      score: 0,
      gunGameLevel: 0,
      gunGameProgress: 0,
      walkPhase: 0,
      characterSkin: team === 'blue' ? 'ct_default' : 't_default',
      pingMs,
      damageDealtTo: {},
      interact: false,
      lastFireServerTime: 0,
      reloadTimer: 0,
    };
  }

  private initPlayers(room: LobbyRoom): void {
    let blueIdx = 0;
    let redIdx = 0;

    for (const lp of room.players) {
      const team: Team = room.mode === 'zombie' ? 'blue' : lp.team;
      const idx = team === 'blue' ? blueIdx++ : redIdx++;
      this.players.push(
        this.createPlayer(
          lp.id,
          lp.nickname,
          team,
          false,
          idx,
          room.mode,
          lp.pingMs
        )
      );
    }

    if (room.fillWithBots) {
      const targetTotal = Math.max(
        room.players.length,
        Math.min(12, this.rules.maxPlayers)
      );
      if (room.mode === 'tdm' || room.mode === 'bomb') {
        const perTeam = Math.max(1, Math.floor(targetTotal / 2));
        let bNameIdx = 0;
        let rNameIdx = 0;
        while (blueIdx < perTeam) {
          const name = `[BOT] ${BOT_NAMES_BLUE[bNameIdx % BOT_NAMES_BLUE.length]}`;
          bNameIdx++;
          this.players.push(
            this.createPlayer(
              `bot_blue_${blueIdx}`,
              name,
              'blue',
              true,
              blueIdx,
              room.mode
            )
          );
          blueIdx++;
        }
        while (redIdx < perTeam) {
          const name = `[BOT] ${BOT_NAMES_RED[rNameIdx % BOT_NAMES_RED.length]}`;
          rNameIdx++;
          this.players.push(
            this.createPlayer(
              `bot_red_${redIdx}`,
              name,
              'red',
              true,
              redIdx,
              room.mode
            )
          );
          redIdx++;
        }
      } else {
        let botIdx = 0;
        while (this.players.length < targetTotal) {
          const team: Team =
            room.mode === 'zombie'
              ? 'blue'
              : botIdx % 2 === 0
                ? 'red'
                : 'blue';
          const namePool = team === 'blue' ? BOT_NAMES_BLUE : BOT_NAMES_RED;
          const name = `[BOT] ${namePool[botIdx % namePool.length]}`;
          const idx = team === 'blue' ? blueIdx++ : redIdx++;
          this.players.push(
            this.createPlayer(
              `bot_ffa_${botIdx}`,
              name,
              team,
              true,
              idx,
              room.mode
            )
          );
          botIdx++;
        }
      }
    }

    if (room.mode === 'bomb') {
      this.assignBombCarrier();
    }
  }

  public addLatePlayer(id: string, nickname: string, team: 'blue' | 'red', pingMs?: number): void {
    if (this.players.some((p) => p.id === id)) return;
    const assignedTeam: Team = this.match.mode === 'zombie' ? 'blue' : team;
    const idx = this.players.filter((p) => p.team === assignedTeam).length;
    const player = this.createPlayer(
      id,
      nickname,
      assignedTeam,
      false,
      idx,
      this.match.mode,
      pingMs
    );
    if (this.match.mode === 'bomb' && this.match.freezeTimer <= 0) {
      player.alive = false;
      player.respawnTimer = 0;
    }
    this.players.push(player);
  }

  public removePlayer(id: string): void {
    const p = this.players.find((pl) => pl.id === id);
    if (p && this.match.mode === 'bomb' && p.hasBomb) {
      p.hasBomb = false;
      this.match.bomb.status = 'dropped';
      this.match.bomb.carrierId = null;
      this.match.bomb.position = { ...p.position };
    }
    this.players = this.players.filter((pl) => pl.id !== id);
  }

  public updatePing(id: string, pingMs: number): void {
    const p = this.players.find((pl) => pl.id === id);
    if (p) p.pingMs = pingMs;
  }

  public applyPlayerState(
    id: string,
    state: {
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
  ): void {
    const p = this.players.find((pl) => pl.id === id);
    if (!p || !p.alive) return;
    p.position = { ...state.position };
    p.velocity = { ...state.velocity };
    p.yaw = state.yaw;
    p.pitch = state.pitch;
    p.grounded = state.grounded;
    p.crouching = state.crouching;
    p.sprinting = state.sprinting;
    p.aiming = state.aiming;
    if (p.team === 'zombie') {
      p.activeWeapon = 'zombie_claw';
    } else if (WEAPONS[state.activeWeapon]) {
      p.activeWeapon = state.activeWeapon;
    }
    p.walkPhase = state.walkPhase;
    p.interact = state.interact;
  }

  public handleReload(id: string, weapon: WeaponId): NetGameEvent[] {
    const p = this.players.find((pl) => pl.id === id);
    if (!p || !p.alive || p.reloading) return [];
    const cfg = WEAPONS[weapon];
    const slot = p.weapons[weapon];
    if (!cfg || cfg.isMelee || !slot) return [];
    if (slot.ammoInMag >= cfg.magSize || slot.reserveAmmo <= 0) return [];
    p.reloading = true;
    p.reloadTimer = cfg.reloadTime;
    const ev: NetGameEvent = { type: 'reload_start', playerId: id, weapon };
    this.pendingEvents.push(ev);
    return [ev];
  }

  public handleBuy(
    id: string,
    item: 'weapon' | 'armor' | 'grenade' | 'defuse_kit',
    weaponId?: WeaponId
  ): void {
    const p = this.players.find((pl) => pl.id === id);
    if (!p || !p.alive) return;
    if (this.match.mode === 'gungame' || this.match.mode === 'zombie') return;
    if (this.match.mode === 'bomb' && this.match.freezeTimer <= 0) return;

    if (item === 'weapon' && weaponId) {
      const cfg = WEAPONS[weaponId];
      if (!cfg || !cfg.buyable) return;
      if (this.match.mode === 'bomb' && p.money < cfg.price) return;
      if (this.match.mode === 'bomb') p.money -= cfg.price;
      if (cfg.isPrimary) p.primaryWeapon = weaponId;
      else p.secondaryWeapon = weaponId;
      p.weapons[weaponId] = {
        id: weaponId,
        ammoInMag: cfg.magSize,
        reserveAmmo: cfg.reserveMax,
      };
      p.activeWeapon = weaponId;
      p.reloading = false;
    } else if (item === 'armor') {
      if (p.armor >= p.maxArmor) return;
      if (this.match.mode === 'bomb' && p.money < ARMOR_PRICE) return;
      if (this.match.mode === 'bomb') p.money -= ARMOR_PRICE;
      p.armor = Math.min(p.maxArmor, p.armor + ARMOR_AMOUNT);
    } else if (item === 'grenade') {
      if (p.grenades >= 2) return;
      if (this.match.mode === 'bomb' && p.money < GRENADE_PRICE) return;
      if (this.match.mode === 'bomb') p.money -= GRENADE_PRICE;
      p.grenades += 1;
    } else if (item === 'defuse_kit') {
      if (p.team !== 'blue' || p.hasDefuseKit || this.match.mode !== 'bomb') return;
      if (p.money < DEFUSE_KIT_PRICE) return;
      p.money -= DEFUSE_KIT_PRICE;
      p.hasDefuseKit = true;
    }
  }

  public handleThrowGrenade(id: string, origin: Vec3, velocity: Vec3): void {
    const p = this.players.find((pl) => pl.id === id);
    if (!p || !p.alive || p.grenades <= 0 || this.match.freezeTimer > 0) return;
    p.grenades -= 1;
    this.grenades.push({
      id: this.grenadeIdCounter++,
      ownerId: id,
      team: p.team,
      position: { ...origin },
      velocity: { ...velocity },
      fuseTimer: 1.6,
    });
  }

  public handleFire(
    shooterId: string,
    msg: {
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
  ): NetGameEvent[] {
    const shooter = this.players.find((p) => p.id === shooterId);
    if (!shooter || !shooter.alive || this.match.phase !== 'playing') return [];
    if (this.match.freezeTimer > 0) return [];

    const weapon = shooter.team === 'zombie' ? 'zombie_claw' : msg.weapon;
    const cfg = WEAPONS[weapon];
    if (!cfg || weapon === 'c4') return [];

    const nowSec = this.elapsedTime;
    const minInterval = (1 / cfg.fireRate) * 0.72;
    if (nowSec - shooter.lastFireServerTime < minInterval) {
      // Allow shotgun pellets in same burst or slight jitter
      if (weapon !== 'shotgun') return [];
    }
    shooter.lastFireServerTime = nowSec;

    if (!cfg.isMelee) {
      const slot = shooter.weapons[weapon];
      if (!slot || slot.ammoInMag <= 0) return [];
      slot.ammoInMag -= 1;
      if (slot.ammoInMag === 0 && slot.reserveAmmo > 0) {
        this.handleReload(shooterId, weapon);
      }
    }

    const events: NetGameEvent[] = [];
    const isHeadshot = msg.hitZone === 'head';

    events.push({
      type: 'fire',
      shooterId,
      weapon,
      origin: msg.origin,
      endPoint: msg.endPoint,
      hitWorld: msg.hitWorld,
      hitNormal: msg.hitNormal,
      hitPlayerId: msg.hitPlayerId,
      headshot: isHeadshot,
    });

    if (msg.hitPlayerId) {
      const victim = this.players.find((p) => p.id === msg.hitPlayerId);
      const validTeam =
        this.match.mode === 'gungame' ||
        (victim && victim.team !== shooter.team);
      if (
        victim &&
        victim.alive &&
        victim.spawnProtectionTimer <= 0 &&
        victim.id !== shooter.id &&
        validTeam
      ) {
        let dmg = Math.round(
          cfg.damage *
            (msg.heavyMelee ? 1.65 : 1.0) *
            (isHeadshot ? cfg.headshotMultiplier : 1.0)
        );

        if (this.match.mode === 'gungame' && weapon === 'knife') {
          dmg = 300;
        } else if (victim.armor > 0) {
          const absorbed = Math.min(victim.armor, Math.round(dmg * 0.45));
          victim.armor -= absorbed;
          dmg -= absorbed;
        }

        if (
          this.match.mode === 'zombie' &&
          shooter.team === 'zombie' &&
          victim.team !== 'zombie'
        ) {
          this.handleKill(shooter, victim, weapon, isHeadshot, events);
          this.turnIntoZombie(victim, events);
        } else {
          victim.hp = Math.max(0, victim.hp - dmg);
          shooter.damageDealtTo[victim.id] =
            (shooter.damageDealtTo[victim.id] ?? 0) + dmg;

          events.push({
            type: 'hit_confirm',
            attackerId: shooter.id,
            victimId: victim.id,
            headshot: isHeadshot,
            damage: dmg,
          });

          if (victim.hp <= 0) {
            this.handleKill(shooter, victim, weapon, isHeadshot, events);
          }
        }
      }
    }

    this.pendingEvents.push(...events);
    return events;
  }

  public step(dt: number): {
    snapshot: NetSnapshot;
    events: NetGameEvent[];
    ended: boolean;
  } {
    this.tick += 1;
    this.elapsedTime += dt;
    const events: NetGameEvent[] = [...this.pendingEvents];
    this.pendingEvents.length = 0;

    if (this.match.phase === 'playing') {
      if (this.match.roundOverTimer > 0) {
        this.match.roundOverTimer = Math.max(0, this.match.roundOverTimer - dt);
        if (this.match.roundOverTimer <= 0 && this.match.winner === null) {
          this.startNextBombRound();
        }
      } else {
        if (this.match.freezeTimer > 0) {
          this.match.freezeTimer = Math.max(0, this.match.freezeTimer - dt);
          if (this.match.freezeTimer <= 0) {
            this.match.announcement =
              this.match.mode === 'bomb'
                ? 'Установите или обезвредьте бомбу!'
                : null;
          }
        } else {
          if (this.match.mode === 'tdm') {
            this.match.timeRemaining = Math.max(0, this.match.timeRemaining - dt);
            if (this.match.timeRemaining <= 0) {
              const winner: Team | 'draw' =
                this.match.scoreBlue > this.match.scoreRed
                  ? 'blue'
                  : this.match.scoreRed > this.match.scoreBlue
                    ? 'red'
                    : 'draw';
              this.endMatch(winner);
            } else if (this.match.scoreBlue >= this.match.targetScore) {
              this.endMatch('blue');
            } else if (this.match.scoreRed >= this.match.targetScore) {
              this.endMatch('red');
            }
          } else if (this.match.mode === 'bomb') {
            this.stepBombTimer(dt, events);
          } else if (this.match.mode === 'zombie') {
            this.stepZombieMode(dt, events);
          }
        }

        // Player timers (respawn, reload, spawn protection)
        for (const p of this.players) {
          if (p.spawnProtectionTimer > 0) {
            p.spawnProtectionTimer = Math.max(0, p.spawnProtectionTimer - dt);
          }
          if (p.reloading) {
            p.reloadTimer -= dt;
            if (p.reloadTimer <= 0) {
              p.reloading = false;
              const cfg = WEAPONS[p.activeWeapon];
              const slot = p.weapons[p.activeWeapon];
              if (cfg && slot && !cfg.isMelee) {
                const need = cfg.magSize - slot.ammoInMag;
                const take = Math.min(need, slot.reserveAmmo);
                slot.ammoInMag += take;
                slot.reserveAmmo -= take;
              }
            }
          }
          if (!p.alive && this.match.mode !== 'bomb' && this.match.mode !== 'zombie') {
            p.respawnTimer -= dt;
            if (p.respawnTimer <= 0) {
              this.respawnPlayer(p, events);
            }
          }
        }

        if (this.match.mode === 'bomb' && this.match.freezeTimer <= 0) {
          this.stepBombInteraction(dt, events);
          this.checkBombRoundWinConditions(events);
        }

        this.stepGrenades(dt, events);
      }
    }

    const snapshot: NetSnapshot = {
      tick: this.tick,
      serverTime: Date.now(),
      players: this.players.map(({ damageDealtTo: _d, interact: _i, lastFireServerTime: _l, reloadTimer: _r, ...rest }) => ({
        ...rest,
        position: r2Vec(rest.position),
        velocity: r2Vec(rest.velocity),
        yaw: r2(rest.yaw),
        pitch: r2(rest.pitch),
        walkPhase: r2(rest.walkPhase),
      })),
      match: {
        ...this.match,
        timeRemaining: r2(this.match.timeRemaining),
        freezeTimer: r2(this.match.freezeTimer),
        bomb: {
          ...this.match.bomb,
          position: this.match.bomb.position ? r2Vec(this.match.bomb.position) : null,
          fuseRemaining: r2(this.match.bomb.fuseRemaining),
          actionProgress: r2(this.match.bomb.actionProgress),
        },
        killFeed: [...this.match.killFeed],
      },
      grenades: this.grenades.map((g) => ({
        ...g,
        position: r2Vec(g.position),
        velocity: r2Vec(g.velocity),
        fuseTimer: r2(g.fuseTimer),
      })),
    };

    return {
      snapshot,
      events,
      ended: this.match.phase === 'ended',
    };
  }

  private assignBombCarrier(): void {
    const redAlive = this.players.filter((p) => p.team === 'red' && p.alive);
    for (const p of this.players) p.hasBomb = false;
    if (redAlive.length === 0) {
      this.match.bomb.status = 'none';
      this.match.bomb.carrierId = null;
      return;
    }
    const humanRed = redAlive.filter((p) => !p.isBot);
    const pool = humanRed.length > 0 ? humanRed : redAlive;
    const carrier = pool[Math.floor(Math.random() * pool.length)];
    carrier.hasBomb = true;
    this.match.bomb.status = 'carried';
    this.match.bomb.carrierId = carrier.id;
    this.match.bomb.position = null;
  }

  private stepZombieMode(dt: number, events: NetGameEvent[]): void {
    if (this.match.zombieCountdown > 0) {
      this.match.zombieCountdown = Math.max(0, this.match.zombieCountdown - dt);
      this.match.announcement = `Заражение через ${Math.ceil(this.match.zombieCountdown)} с!`;
      if (this.match.zombieCountdown <= 0) {
        this.match.announcement = 'ЗОМБИ ВЫРВАЛИСЬ!';
        const candidates = [...this.players].sort(() => Math.random() - 0.5);
        candidates.sort((a, b) => Number(b.isBot) - Number(a.isBot));
        const count = Math.min(candidates.length >= 4 ? 2 : 1, candidates.length);
        for (let i = 0; i < count; i++) {
          this.turnIntoZombie(candidates[i], events);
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

  private turnIntoZombie(player: ServerPlayerInternal, events: NetGameEvent[]): void {
    player.team = 'zombie';
    player.characterSkin = 'zombie';
    player.alive = true;
    player.maxHp = MATCH_CONFIG.zombieMaxHp;
    player.hp = MATCH_CONFIG.zombieMaxHp;
    player.armor = 0;
    player.activeWeapon = 'zombie_claw';
    player.reloading = false;
    player.aiming = false;
    events.push({ type: 'zombie_infected', playerId: player.id });
  }

  private stepBombTimer(dt: number, events: NetGameEvent[]): void {
    if (this.match.bomb.status === 'planted' && this.match.bomb.position) {
      this.match.bomb.fuseRemaining = Math.max(0, this.match.bomb.fuseRemaining - dt);
      const rem = this.match.bomb.fuseRemaining;
      const interval = rem <= 2 ? 0.1 : rem <= 5 ? 0.2 : rem <= 10 ? 0.42 : 0.95;
      this.bombBeepTimer += dt;
      if (this.bombBeepTimer >= interval) {
        this.bombBeepTimer = 0;
        events.push({
          type: 'bomb_beep',
          position: { ...this.match.bomb.position },
          pitchMultiplier: rem <= 5 ? 1.25 : 1.0,
        });
      }
      if (this.match.bomb.fuseRemaining <= 0) {
        this.explodeBomb(this.match.bomb.position, events);
      }
    } else {
      this.match.timeRemaining = Math.max(0, this.match.timeRemaining - dt);
      if (this.match.timeRemaining <= 0) {
        this.awardBombRound('blue', 'Время истекло! Победа Спецназа');
      }
    }
  }

  private explodeBomb(pos: Vec3, events: NetGameEvent[]): void {
    this.match.bomb.status = 'exploded';
    events.push({ type: 'bomb_exploded', position: { ...pos } });
    for (const p of this.players) {
      if (!p.alive) continue;
      const dist = Math.hypot(
        p.position.x - pos.x,
        p.position.y - pos.y,
        p.position.z - pos.z
      );
      if (dist > 28) continue;
      const dmg =
        dist <= 8
          ? 220
          : Math.round(140 * Math.pow(1 - (dist - 8) / 20, 2));
      if (dmg > 0) {
        p.hp = Math.max(0, p.hp - dmg);
        if (p.hp <= 0) {
          p.alive = false;
          p.deaths += 1;
        }
      }
    }
    this.awardBombRound('red', 'Бомба взорвалась! Победа Террористов');
  }

  private stepBombInteraction(dt: number, events: NetGameEvent[]): void {
    if (this.match.bomb.status === 'dropped' && this.match.bomb.position) {
      const bp = this.match.bomb.position;
      for (const p of this.players) {
        if (!p.alive || p.team !== 'red') continue;
        if (Math.hypot(p.position.x - bp.x, p.position.z - bp.z) <= 2.1) {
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
      for (const p of this.players) {
        if (!p.alive || p.team !== 'red' || !p.hasBomb || !p.interact) continue;
        const site = this.bombSites.find(
          (s) => Math.hypot(p.position.x - s.position.x, p.position.z - s.position.z) <= s.radius
        );
        if (site) {
          someoneActing = true;
          this.match.bomb.actionType = 'planting';
          this.match.bomb.actionProgress += dt / MATCH_CONFIG.bombPlantTimeSeconds;
          this.plantBeepTimer += dt;
          if (this.plantBeepTimer >= 0.42) {
            this.plantBeepTimer = 0;
            events.push({ type: 'bomb_plant_tick', playerId: p.id });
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
            events.push({ type: 'bomb_planted', siteId: site.id });
          }
          break;
        }
      }
    } else if (this.match.bomb.status === 'planted' && this.match.bomb.position) {
      const bp = this.match.bomb.position;
      for (const p of this.players) {
        if (!p.alive || p.team !== 'blue' || !p.interact) continue;
        if (Math.hypot(p.position.x - bp.x, p.position.z - bp.z) <= 3.5) {
          someoneActing = true;
          this.match.bomb.actionType = 'defusing';
          const dur = p.hasDefuseKit
            ? MATCH_CONFIG.bombDefuseKitTimeSeconds
            : MATCH_CONFIG.bombDefuseTimeSeconds;
          this.match.bomb.actionProgress += dt / dur;
          if (this.match.bomb.actionProgress >= 1) {
            this.match.bomb.status = 'defused';
            this.match.bomb.actionProgress = 0;
            this.match.bomb.actionType = 'none';
            p.money += MATCH_CONFIG.bombDefuseReward;
            p.score += 2;
            events.push({ type: 'bomb_defused' });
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

  private checkBombRoundWinConditions(events: NetGameEvent[]): void {
    if (this.match.roundOverTimer > 0) return;
    const blueAlive = this.players.some((p) => p.team === 'blue' && p.alive);
    const redAlive = this.players.some((p) => p.team === 'red' && p.alive);
    if (!redAlive && this.match.bomb.status !== 'planted') {
      this.awardBombRound('blue', 'Все атакующие уничтожены!');
    } else if (!blueAlive) {
      this.awardBombRound('red', 'Все защитники уничтожены!');
    }
    void events;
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
      p.weapons = createDefaultWeapons();
      p.activeWeapon = p.primaryWeapon ?? p.secondaryWeapon;
      p.spawnProtectionTimer = MATCH_CONFIG.spawnProtectionSeconds;
    }
    this.assignBombCarrier();
  }

  private respawnPlayer(p: ServerPlayerInternal, events: NetGameEvent[]): void {
    const idx = Math.floor(Math.random() * 4);
    const spawn = this.pickSpawn(p.team, idx);
    p.alive = true;
    p.hp = this.rules.maxHp;
    p.maxHp = this.rules.maxHp;
    p.armor = this.match.mode === 'bomb' ? p.armor : 50;
    p.position = { ...spawn.position };
    p.velocity = { x: 0, y: 0, z: 0 };
    p.yaw = spawn.yaw;
    p.pitch = 0;
    p.crouching = false;
    p.reloading = false;
    p.spawnProtectionTimer = MATCH_CONFIG.spawnProtectionSeconds;
    p.weapons = createDefaultWeapons();
    if (this.match.mode === 'gungame') {
      const entry = GUN_GAME_CHAIN[p.gunGameLevel] ?? GUN_GAME_CHAIN[0];
      p.activeWeapon = entry.weapon;
    } else {
      p.activeWeapon = p.primaryWeapon ?? p.secondaryWeapon;
    }
    events.push({ type: 'player_respawn', playerId: p.id });
  }

  private stepGrenades(dt: number, events: NetGameEvent[]): void {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.velocity.y -= 18 * dt;
      g.position.x += g.velocity.x * dt;
      g.position.y += g.velocity.y * dt;
      g.position.z += g.velocity.z * dt;
      if (g.position.y < 0.15) {
        g.position.y = 0.15;
        g.velocity.y = Math.abs(g.velocity.y) * 0.45;
        g.velocity.x *= 0.72;
        g.velocity.z *= 0.72;
      }
      g.fuseTimer -= dt;
      if (g.fuseTimer <= 0) {
        this.explodeGrenade(g, events);
        this.grenades.splice(i, 1);
      }
    }
  }

  private explodeGrenade(g: NetGrenadeEntity, events: NetGameEvent[]): void {
    events.push({ type: 'grenade_explode', position: { ...g.position } });
    const owner = this.players.find((p) => p.id === g.ownerId);
    for (const p of this.players) {
      if (!p.alive || p.spawnProtectionTimer > 0) continue;
      if (this.match.mode !== 'gungame' && p.team === g.team && p.id !== g.ownerId) {
        continue;
      }
      const dist = Math.hypot(
        p.position.x - g.position.x,
        p.position.y + 0.8 - g.position.y,
        p.position.z - g.position.z
      );
      if (dist > GRENADE_RADIUS) continue;
      const dmg = Math.round(GRENADE_DAMAGE * (1 - dist / GRENADE_RADIUS));
      if (dmg <= 0) continue;
      p.hp = Math.max(0, p.hp - dmg);
      if (owner && owner.id !== p.id) {
        owner.damageDealtTo[p.id] = (owner.damageDealtTo[p.id] ?? 0) + dmg;
        events.push({
          type: 'hit_confirm',
          attackerId: owner.id,
          victimId: p.id,
          headshot: false,
          damage: dmg,
        });
      }
      if (p.hp <= 0 && owner) {
        this.handleKill(owner, p, 'knife', false, events);
      }
    }
  }

  private handleKill(
    killer: ServerPlayerInternal,
    victim: ServerPlayerInternal,
    weapon: WeaponId,
    headshot: boolean,
    events: NetGameEvent[]
  ): void {
    victim.alive = false;
    victim.deaths += 1;

    if (this.match.mode === 'bomb' && victim.hasBomb) {
      victim.hasBomb = false;
      this.match.bomb.status = 'dropped';
      this.match.bomb.carrierId = null;
      this.match.bomb.position = { ...victim.position };
    }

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
      const entry = GUN_GAME_CHAIN[killer.gunGameLevel];
      if (entry) {
        killer.gunGameProgress += 1;
        if (killer.gunGameProgress >= entry.killsRequired) {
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

    events.push({
      type: 'player_killed',
      killerId: killer.id,
      victimId: victim.id,
      weapon,
      headshot,
    });
  }

  private endMatch(winner: Team | 'draw' | string): void {
    this.match.phase = 'ended';
    this.match.winner = winner;
  }
}
