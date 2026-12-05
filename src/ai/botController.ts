import * as THREE from 'three';
import { BOT_DIFFICULTY_CONFIG } from '../config/game';
import { WEAPONS } from '../config/weapons';
import { getPlayerEyePosition, hasLineOfSight } from '../core/physics';
import {
  AABB,
  BotDifficulty,
  MatchState,
  PlayerInput,
  PlayerState,
  Vec3,
} from '../core/types';
import { createEmptyInput } from '../input/types';
import { BombSite, Waypoint } from '../maps/types';
import { GridBounds, NavGrid } from './navGrid';

export type BotAIState = 'PATROL' | 'ENGAGE' | 'COVER';

export interface BotDebugInfo {
  botId: string;
  position: Vec3;
  state: BotAIState;
  path: Vec3[];
  lastKnownPos: Vec3 | null;
}

interface BotMemory {
  state: BotAIState;
  path: Vec3[];
  goalPos: Vec3 | null;
  repathTimer: number;
  strafeDir: number;
  strafeTimer: number;
  counterStrafeTimer: number;
  reactionTimer: number;
  targetEnemyId: string | null;
  lastEnemyEye: Vec3 | null;
  lastKnownPos: Vec3 | null;
  lastKnownTimer: number;
  coverPos: Vec3 | null;
  coverTimer: number;
  checkPos: Vec3;
  stuckTimer: number;
  unstuckTarget: Vec3 | null;
  unstuckTimer: number;
  aimJitterYaw: number;
  aimJitterPitch: number;
  jitterTimer: number;
  preferredSite: 'A' | 'B';
  assignedLane: 'flank_left' | 'mid' | 'flank_right';
  burstShotsLeft: number;
  burstPauseTimer: number;
  alertPos: Vec3 | null;
  alertTimer: number;
  yawVel: number;
  pitchVel: number;
  lastRound: number;
  crouchTimer: number;
  crouchCooldown: number;
  shotsInFight: number;
  visionTimer: number;
  cachedEnemyId: string | null;
  cachedAimPoint: Vec3 | null;
  botSlot: number;
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function getWeaponRangeBand(weaponId: string): {
  minDist: number;
  maxDist: number;
} {
  if (weaponId === 'knife' || weaponId === 'zombie_claw') {
    return { minDist: 0, maxDist: 1.5 };
  }
  if (
    weaponId === 'shotgun' ||
    weaponId === 'smg' ||
    weaponId === 'pistol' ||
    weaponId === 'revolver'
  ) {
    return { minDist: 4, maxDist: 11 };
  }
  if (weaponId === 'sniper_rifle') {
    return { minDist: 18, maxDist: 38 };
  }
  return { minDist: 9, maxDist: 20 };
}

export class BotController {
  private memories = new Map<string, BotMemory>();
  private waypoints: Waypoint[] = [];
  private bombSites: BombSite[] = [];
  private navGrid: NavGrid;
  private colMeshes: THREE.Mesh[] = [];
  private difficulty: BotDifficulty = 'normal';
  private botCounter = 0;

  constructor(
    waypoints: Waypoint[],
    bombSites: BombSite[] = [],
    colliders: AABB[] = [],
    bounds?: GridBounds,
    colMeshes: THREE.Mesh[] = []
  ) {
    this.navGrid = new NavGrid(colliders, bounds, colMeshes);
    this.setMapData(waypoints, bombSites, colliders, bounds, colMeshes);
  }

  public setMapData(
    waypoints: Waypoint[],
    bombSites: BombSite[],
    colliders: AABB[] = [],
    bounds?: GridBounds,
    colMeshes: THREE.Mesh[] = []
  ): void {
    this.waypoints = waypoints;
    this.bombSites = bombSites;
    this.colMeshes = colMeshes;
    this.navGrid = new NavGrid(colliders, bounds, colMeshes);
    this.memories.clear();
    this.botCounter = 0;
  }

  public setDifficulty(diff: BotDifficulty): void {
    this.difficulty = diff;
  }

  public notifyGunfire(
    origin: Vec3,
    shooterTeam: string,
    players: PlayerState[]
  ): void {
    for (const p of players) {
      if (!p.isBot || !p.alive || p.team === shooterTeam) continue;
      const d = Math.hypot(p.position.x - origin.x, p.position.z - origin.z);
      if (d < 24) {
        const mem = this.getMemory(p);
        if (!mem.targetEnemyId && !mem.lastKnownPos) {
          mem.alertPos = { ...origin };
          mem.alertTimer = 2.5;
        }
      }
    }
  }

  public getDebugStates(players: PlayerState[]): BotDebugInfo[] {
    const out: BotDebugInfo[] = [];
    for (const p of players) {
      if (!p.isBot || !p.alive) continue;
      const mem = this.memories.get(p.id);
      if (!mem) continue;
      out.push({
        botId: p.id,
        position: { ...p.position },
        state: mem.state,
        path: mem.path.map((pt) => ({ ...pt })),
        lastKnownPos: mem.lastKnownPos ? { ...mem.lastKnownPos } : null,
      });
    }
    return out;
  }

  private getMemory(bot: PlayerState): BotMemory {
    let mem = this.memories.get(bot.id);
    if (!mem) {
      const lanes: BotMemory['assignedLane'][] = [
        'flank_left',
        'mid',
        'flank_right',
      ];
      const idx = this.botCounter++;
      mem = {
        state: 'PATROL',
        path: [],
        goalPos: null,
        repathTimer: 0,
        strafeDir: idx % 2 === 0 ? 1 : -1,
        strafeTimer: 0.8,
        counterStrafeTimer: 0,
        reactionTimer: 0.45,
        targetEnemyId: null,
        lastEnemyEye: null,
        lastKnownPos: null,
        lastKnownTimer: 0,
        coverPos: null,
        coverTimer: 0,
        checkPos: { ...bot.position },
        stuckTimer: 0,
        unstuckTarget: null,
        unstuckTimer: 0,
        aimJitterYaw: 0,
        aimJitterPitch: 0,
        jitterTimer: 0,
        preferredSite: idx % 2 === 0 ? 'A' : 'B',
        assignedLane: lanes[idx % lanes.length],
        burstShotsLeft: 4,
        burstPauseTimer: 0,
        alertPos: null,
        alertTimer: 0,
        yawVel: 0,
        pitchVel: 0,
        lastRound: -1,
        crouchTimer: 0,
        crouchCooldown: 0,
        shotsInFight: 0,
        visionTimer: (idx % 6) * 0.022,
        cachedEnemyId: null,
        cachedAimPoint: null,
        botSlot: idx,
      };
      this.memories.set(bot.id, mem);
    }
    return mem;
  }

  private isNearLowCover(pos: Vec3, colliders: AABB[]): boolean {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.maxY < 0.65 || c.maxY > 1.55) continue;
      const cx = Math.max(c.minX, Math.min(pos.x, c.maxX));
      const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      if (Math.hypot(pos.x - cx, pos.z - cz) <= 2.4) {
        return true;
      }
    }
    return false;
  }

  /**
   * Honest LoS check from bot eye (y + 1.55m) to target chest & head against ALL map colliders.
   */
  private checkTargetVisibility(
    botEye: Vec3,
    target: PlayerState,
    colliders: AABB[]
  ): { visible: boolean; aimPoint: Vec3 } {
    const headY = target.position.y + (target.crouching ? 1.05 : 1.58);
    const chestY = target.position.y + (target.crouching ? 0.78 : 1.15);
    const headPos: Vec3 = { x: target.position.x, y: headY, z: target.position.z };
    const chestPos: Vec3 = {
      x: target.position.x,
      y: chestY,
      z: target.position.z,
    };

    const chestClear = hasLineOfSight(botEye, chestPos, colliders, this.colMeshes);
    if (chestClear) {
      const aimHead =
        this.difficulty === 'hard' &&
        hasLineOfSight(botEye, headPos, colliders, this.colMeshes);
      return {
        visible: true,
        aimPoint: aimHead
          ? { x: target.position.x, y: headY - 0.06, z: target.position.z }
          : chestPos,
      };
    }

    if (hasLineOfSight(botEye, headPos, colliders, this.colMeshes)) {
      return { visible: true, aimPoint: headPos };
    }

    return { visible: false, aimPoint: chestPos };
  }

  private pickZoneGoal(
    bot: PlayerState,
    mem: BotMemory,
    allPlayers: PlayerState[],
    match: MatchState
  ): Vec3 {
    if (match.mode === 'bomb') {
      if (
        bot.team === 'red' &&
        match.bomb.status === 'dropped' &&
        match.bomb.position
      ) {
        return { ...match.bomb.position };
      }
      if (match.bomb.status === 'planted' && match.bomb.position) {
        return { ...match.bomb.position };
      }
      const site = this.bombSites.find((s) => s.id === mem.preferredSite);
      if (site) {
        return { ...site.position };
      }
    }

    if (match.mode === 'zombie' && bot.team === 'zombie') {
      let bestHuman: PlayerState | null = null;
      let bestDist = Infinity;
      for (const p of allPlayers) {
        if (!p.alive || p.team === 'zombie') continue;
        const d = Math.hypot(
          p.position.x - bot.position.x,
          p.position.z - bot.position.z
        );
        if (d < bestDist) {
          bestDist = d;
          bestHuman = p;
        }
      }
      if (bestHuman) return { ...bestHuman.position };
    }

    const laneNodes = this.waypoints.filter((w) => w.tag === mem.assignedLane);
    const pool = laneNodes.length > 0 ? laneNodes : this.waypoints;
    if (pool.length > 0) {
      const pick = pool[Math.floor(Math.random() * pool.length)];
      return { ...pick.position };
    }

    return { ...bot.position };
  }

  private smoothLookAt(
    bot: PlayerState,
    mem: BotMemory,
    targetPos: Vec3,
    eye: Vec3,
    turnSpeed: number,
    jitterYaw: number,
    jitterPitch: number,
    dt: number
  ): { lookDeltaX: number; lookDeltaY: number; yawDiff: number; pitchDiff: number } {
    const dx = targetPos.x - eye.x;
    const dy = targetPos.y - eye.y;
    const dz = targetPos.z - eye.z;
    const horiz = Math.hypot(dx, dz) || 1;

    const targetYaw = Math.atan2(-dx, -dz) + jitterYaw;
    const targetPitch = Math.atan2(dy, horiz) + jitterPitch;

    const yawDiff = normalizeAngle(targetYaw - bot.yaw);
    const pitchDiff = targetPitch - bot.pitch;

    const smoothFactor = 1 - Math.exp(-9 * dt);
    const maxTurn = turnSpeed * dt;
    const desiredYawStep = Math.max(
      -maxTurn,
      Math.min(maxTurn, yawDiff * smoothFactor * 2.2)
    );
    const desiredPitchStep = Math.max(
      -maxTurn,
      Math.min(maxTurn, pitchDiff * smoothFactor * 2.2)
    );
    mem.yawVel += (desiredYawStep - mem.yawVel) * smoothFactor;
    mem.pitchVel += (desiredPitchStep - mem.pitchVel) * smoothFactor;

    return {
      lookDeltaX: mem.yawVel,
      lookDeltaY: mem.pitchVel,
      yawDiff,
      pitchDiff,
    };
  }

  private followPath(
    bot: PlayerState,
    mem: BotMemory,
    goal: Vec3,
    lookTarget: Vec3 | null,
    input: PlayerInput,
    dt: number,
    forceRepath = false
  ): void {
    mem.repathTimer = Math.max(0, mem.repathTimer - dt);
    if (forceRepath || mem.path.length === 0 || mem.repathTimer <= 0) {
      mem.path = this.navGrid.findPath(bot.position, goal);
      mem.goalPos = { ...goal };
      mem.repathTimer = 0.75 + (mem.botSlot % 4) * 0.12;
    }

    // Pop reached waypoints
    while (mem.path.length > 0) {
      const wp = mem.path[0];
      const d = Math.hypot(wp.x - bot.position.x, wp.z - bot.position.z);
      if (d < 0.85) {
        mem.path.shift();
      } else {
        break;
      }
    }

    const nextPt = mem.path[0] ?? goal;
    const tdx = nextPt.x - bot.position.x;
    const tdz = nextPt.z - bot.position.z;
    const distToNext = Math.hypot(tdx, tdz);

    if (distToNext > 0.15) {
      const moveYaw = Math.atan2(-tdx, -tdz);
      const rel = normalizeAngle(moveYaw - bot.yaw);
      input.moveForward = Math.cos(rel);
      input.moveRight = -Math.sin(rel);
      input.sprint = input.moveForward > 0.6;
    }

    const eye = {
      x: bot.position.x,
      y: bot.position.y + 1.55,
      z: bot.position.z,
    };
    const lookPt = lookTarget ?? { x: nextPt.x, y: eye.y, z: nextPt.z };
    const ldx = lookPt.x - eye.x;
    const ldz = lookPt.z - eye.z;
    const desiredYaw = Math.atan2(-ldx, -ldz);
    const yawDiff = normalizeAngle(desiredYaw - bot.yaw);
    const smoothPatrol = 1 - Math.exp(-6.5 * dt);
    const maxPatrolTurn = 3.6 * dt;
    const stepYaw = Math.max(
      -maxPatrolTurn,
      Math.min(maxPatrolTurn, yawDiff * smoothPatrol * 1.9)
    );
    mem.yawVel += (stepYaw - mem.yawVel) * smoothPatrol;
    input.lookDeltaX = mem.yawVel;
    input.lookDeltaY = -bot.pitch * Math.min(1, dt * 3);
  }

  private applyStuckRecovery(
    bot: PlayerState,
    mem: BotMemory,
    input: PlayerInput,
    dt: number
  ): void {
    const wantsMove =
      Math.abs(input.moveForward) > 0.15 || Math.abs(input.moveRight) > 0.15;
    if (!wantsMove) {
      mem.stuckTimer = 0;
      mem.checkPos = { ...bot.position };
      return;
    }

    if (mem.unstuckTimer > 0 && mem.unstuckTarget) {
      mem.unstuckTimer -= dt;
      const dx = mem.unstuckTarget.x - bot.position.x;
      const dz = mem.unstuckTarget.z - bot.position.z;
      if (Math.hypot(dx, dz) > 0.2) {
        const moveYaw = Math.atan2(-dx, -dz);
        const rel = normalizeAngle(moveYaw - bot.yaw);
        input.moveForward = Math.cos(rel);
        input.moveRight = -Math.sin(rel);
        input.sprint = false;
      }
      if (mem.unstuckTimer <= 0) {
        mem.unstuckTarget = null;
      }
      return;
    }

    mem.stuckTimer += dt;
    if (mem.stuckTimer >= 0.6) {
      const moved = Math.hypot(
        bot.position.x - mem.checkPos.x,
        bot.position.z - mem.checkPos.z
      );
      mem.checkPos = { ...bot.position };
      mem.stuckTimer = 0;

      if (moved < 0.25) {
        const freeCell = this.navGrid.findNearestWalkableCell(
          bot.position.x,
          bot.position.z,
          8
        );
        if (freeCell) {
          mem.unstuckTarget = this.navGrid.cellToWorld(
            freeCell.gx,
            freeCell.gz,
            bot.position.y
          );
          mem.unstuckTimer = 0.45;
        }
        mem.path = [];
        mem.repathTimer = 0;
      }
    }
  }

  public computeInput(
    bot: PlayerState,
    allPlayers: PlayerState[],
    colliders: AABB[],
    match: MatchState,
    elapsedTime: number,
    dt: number
  ): PlayerInput {
    const input = createEmptyInput();
    if (!bot.alive) return input;

    const diffCfg = BOT_DIFFICULTY_CONFIG[this.difficulty];
    const mem = this.getMemory(bot);
    const botEye: Vec3 = {
      x: bot.position.x,
      y: bot.position.y + 1.55,
      z: bot.position.z,
    };

    // Reset paths and split flanks cleanly at round start
    if (mem.lastRound !== match.roundNumber) {
      mem.lastRound = match.roundNumber;
      mem.path = [];
      mem.goalPos = null;
      mem.lastKnownPos = null;
      mem.lastKnownTimer = 0;
      mem.coverPos = null;
      mem.coverTimer = 0;
      mem.targetEnemyId = null;
      const lanes: BotMemory['assignedLane'][] = [
        'flank_left',
        'mid',
        'flank_right',
      ];
      const idx = (this.botCounter + match.roundNumber) % lanes.length;
      mem.assignedLane = lanes[idx];
    }

    if (mem.alertTimer > 0) {
      mem.alertTimer = Math.max(0, mem.alertTimer - dt);
      if (mem.alertTimer <= 0) mem.alertPos = null;
    }

    if (mem.crouchTimer > 0) {
      mem.crouchTimer = Math.max(0, mem.crouchTimer - dt);
    }
    if (mem.crouchCooldown > 0) {
      mem.crouchCooldown = Math.max(0, mem.crouchCooldown - dt);
    }

    if (mem.lastKnownTimer > 0) {
      mem.lastKnownTimer = Math.max(0, mem.lastKnownTimer - dt);
      if (mem.lastKnownTimer <= 0) {
        mem.lastKnownPos = null;
      }
    }

    if (elapsedTime - bot.lastDamageTime < 1.4 && bot.lastAttackerPos) {
      mem.alertPos = { ...bot.lastAttackerPos };
      mem.alertTimer = 2.5;
    }

    // 1. Bomb objective interaction
    if (match.mode === 'bomb') {
      if (
        bot.team === 'red' &&
        bot.hasBomb &&
        match.bomb.status === 'carried'
      ) {
        const site = this.bombSites.find(
          (s) =>
            Math.hypot(
              bot.position.x - s.position.x,
              bot.position.z - s.position.z
            ) <=
            s.radius * 0.8
        );
        if (site) {
          input.interact = true;
          return input;
        }
      } else if (
        bot.team === 'blue' &&
        match.bomb.status === 'planted' &&
        match.bomb.position
      ) {
        const d = Math.hypot(
          bot.position.x - match.bomb.position.x,
          bot.position.z - match.bomb.position.z
        );
        if (d <= 2.6) {
          input.interact = true;
          return input;
        }
      }
    }

    // 2. Honest visibility check against ALL colliders (time-sliced ~7-8 Hz per bot, staggered)
    let visibleEnemy: PlayerState | null = null;
    let visibleAimPoint: Vec3 | null = null;
    let bestEnemyDist = Infinity;
    mem.visionTimer -= dt;

    if (mem.visionTimer <= 0) {
      mem.visionTimer = 0.13 + (mem.botSlot % 3) * 0.015;

      for (const other of allPlayers) {
        if (!other.alive || other.id === bot.id) continue;
        if (match.mode !== 'gungame' && other.team === bot.team) continue;

        const dist = Math.hypot(
          other.position.x - bot.position.x,
          other.position.y - bot.position.y,
          other.position.z - bot.position.z
        );
        if (dist > 55) continue;

        const vis = this.checkTargetVisibility(botEye, other, colliders);
        if (vis.visible && dist < bestEnemyDist) {
          bestEnemyDist = dist;
          visibleEnemy = other;
          visibleAimPoint = vis.aimPoint;
        }
      }
      mem.cachedEnemyId = visibleEnemy ? visibleEnemy.id : null;
      mem.cachedAimPoint = visibleAimPoint ? { ...visibleAimPoint } : null;
    } else if (mem.cachedEnemyId) {
      for (const other of allPlayers) {
        if (other.id === mem.cachedEnemyId && other.alive) {
          visibleEnemy = other;
          bestEnemyDist = Math.hypot(
            other.position.x - bot.position.x,
            other.position.y - bot.position.y,
            other.position.z - bot.position.z
          );
          visibleAimPoint = {
            x: other.position.x,
            y: other.position.y + (other.crouching ? 0.92 : 1.28),
            z: other.position.z,
          };
          break;
        }
      }
      if (!visibleEnemy) {
        mem.cachedEnemyId = null;
        mem.cachedAimPoint = null;
      }
    }

    // If previously tracked enemy vanished behind cover, remember lastKnownPos for 4-5s
    if (!visibleEnemy && mem.targetEnemyId) {
      const prev = allPlayers.find((p) => p.id === mem.targetEnemyId);
      if (prev && prev.alive) {
        mem.lastKnownPos = { ...prev.position };
        mem.lastKnownTimer = 4.0 + Math.random();
        mem.path = [];
      }
      mem.targetEnemyId = null;
    }

    const moveSpeed = Math.hypot(bot.velocity.x, bot.velocity.z);
    const moveJitterScale = moveSpeed > 1.0 ? 1.45 : 1.0;

    mem.jitterTimer -= dt;
    if (mem.jitterTimer <= 0) {
      mem.jitterTimer = 0.24 + Math.random() * 0.22;
      mem.aimJitterYaw =
        (Math.random() - 0.5) * diffCfg.jitterYaw * moveJitterScale;
      mem.aimJitterPitch =
        (Math.random() - 0.5) * diffCfg.jitterPitch * moveJitterScale;
    }

    const wCfg = WEAPONS[bot.activeWeapon];
    const slot = bot.weapons[bot.activeWeapon];
    const needsCover =
      !wCfg.isMelee &&
      (bot.reloading || bot.hp < bot.maxHp * 0.4);

    // 3. COVER state: retreat to a NavGrid cell without LoS to reload / heal
    if (needsCover && (visibleEnemy || mem.coverPos)) {
      mem.state = 'COVER';
      if (!mem.coverPos || mem.coverTimer <= 0) {
        const threatEye = visibleEnemy
          ? getPlayerEyePosition(visibleEnemy)
          : mem.lastEnemyEye ?? botEye;
        const found = this.navGrid.findCoverPosition(
          bot.position,
          threatEye,
          colliders,
          6,
          10
        );
        if (found) {
          mem.coverPos = found;
          mem.coverTimer = 2.5;
          mem.path = [];
        }
      }
      mem.coverTimer = Math.max(0, mem.coverTimer - dt);

      if (!wCfg.isMelee && slot.ammoInMag < wCfg.magSize && slot.reserveAmmo > 0 && !bot.reloading) {
        input.reload = true;
      }

      if (mem.coverPos) {
        const dCov = Math.hypot(
          mem.coverPos.x - bot.position.x,
          mem.coverPos.z - bot.position.z
        );
        if (dCov > 0.9) {
          this.followPath(
            bot,
            mem,
            mem.coverPos,
            visibleAimPoint ?? mem.lastKnownPos,
            input,
            dt
          );
          input.sprint = true;
          this.applyStuckRecovery(bot, mem, input, dt);
          return input;
        } else if (!visibleEnemy && (bot.reloading || bot.hp < bot.maxHp * 0.4)) {
          // Safely crouch behind low cover while reloading or low HP
          if (bot.reloading || this.isNearLowCover(bot.position, colliders)) {
            input.crouch = true;
          }
          return input;
        } else {
          mem.coverPos = null;
        }
      }
    }

    // 4. ENGAGE state: only when direct LoS is confirmed
    if (visibleEnemy && visibleAimPoint) {
      mem.state = 'ENGAGE';
      mem.lastKnownPos = { ...visibleEnemy.position };
      mem.lastKnownTimer = 4.5;
      mem.lastEnemyEye = getPlayerEyePosition(visibleEnemy);
      mem.coverPos = null;

      if (mem.targetEnemyId !== visibleEnemy.id) {
        mem.targetEnemyId = visibleEnemy.id;
        mem.shotsInFight = 0;
        mem.reactionTimer =
          diffCfg.reactionMin +
          Math.random() * (diffCfg.reactionMax - diffCfg.reactionMin);
        mem.burstShotsLeft = 3 + Math.floor(Math.random() * 2);
        mem.burstPauseTimer = 0;
        mem.strafeTimer = 0.6 + Math.random() * 0.6;
      } else {
        mem.reactionTimer = Math.max(0, mem.reactionTimer - dt);
      }

      const look = this.smoothLookAt(
        bot,
        mem,
        visibleAimPoint,
        botEye,
        diffCfg.turnSpeed,
        mem.aimJitterYaw,
        mem.aimJitterPitch,
        dt
      );
      input.lookDeltaX = look.lookDeltaX;
      input.lookDeltaY = look.lookDeltaY;

      const band = getWeaponRangeBand(bot.activeWeapon);

      if (wCfg.isMelee) {
        this.followPath(
          bot,
          mem,
          visibleEnemy.position,
          visibleAimPoint,
          input,
          dt,
          true
        );
        input.lookDeltaX = look.lookDeltaX;
        input.lookDeltaY = look.lookDeltaY;
        input.sprint = true;
      } else if (match.mode === 'zombie' && visibleEnemy.team === 'zombie') {
        const backVec = {
          x: bot.position.x + Math.sin(bot.yaw) * 2.0,
          y: bot.position.y,
          z: bot.position.z + Math.cos(bot.yaw) * 2.0,
        };
        if (
          bestEnemyDist < 12 &&
          this.navGrid.isSegmentWalkable(bot.position, backVec)
        ) {
          input.moveForward = -0.85;
        }
      } else {
        // Check NavGrid space left/right before strafing (1.5 - 2.0m)
        const rightX = Math.cos(bot.yaw);
        const rightZ = -Math.sin(bot.yaw);
        const leftFree = this.navGrid.isSegmentWalkable(bot.position, {
          x: bot.position.x - rightX * 1.8,
          y: bot.position.y,
          z: bot.position.z - rightZ * 1.8,
        });
        const rightFree = this.navGrid.isSegmentWalkable(bot.position, {
          x: bot.position.x + rightX * 1.8,
          y: bot.position.y,
          z: bot.position.z + rightZ * 1.8,
        });

        mem.strafeTimer -= dt;
        const curBlocked =
          (mem.strafeDir > 0 && !rightFree) || (mem.strafeDir < 0 && !leftFree);
        if (mem.strafeTimer <= 0 || curBlocked) {
          if (leftFree && rightFree) {
            mem.strafeDir = mem.strafeTimer <= 0 ? -mem.strafeDir : Math.random() > 0.5 ? 1 : -1;
          } else if (rightFree) {
            mem.strafeDir = 1;
          } else if (leftFree) {
            mem.strafeDir = -1;
          } else {
            mem.strafeDir = 0;
          }
          mem.strafeTimer = 0.6 + Math.random() * 0.6;
          mem.counterStrafeTimer = 0.18;
        }

        if (mem.counterStrafeTimer > 0) {
          mem.counterStrafeTimer -= dt;
          input.moveRight = mem.strafeDir * 0.2;
        } else {
          input.moveRight = mem.strafeDir * 0.8;
        }

        // Weapon-appropriate distance control on NavGrid
        if (bestEnemyDist > band.maxDist) {
          const fwdTarget = {
            x: bot.position.x - Math.sin(bot.yaw) * 1.8,
            y: bot.position.y,
            z: bot.position.z - Math.cos(bot.yaw) * 1.8,
          };
          if (this.navGrid.isSegmentWalkable(bot.position, fwdTarget)) {
            input.moveForward = 0.75;
          }
        } else if (bestEnemyDist < band.minDist) {
          const backTarget = {
            x: bot.position.x + Math.sin(bot.yaw) * 1.8,
            y: bot.position.y,
            z: bot.position.z + Math.cos(bot.yaw) * 1.8,
          };
          if (this.navGrid.isSegmentWalkable(bot.position, backTarget)) {
            input.moveForward = -0.65;
          }
        }
      }

      if (mem.burstPauseTimer > 0) {
        mem.burstPauseTimer -= dt;
      } else {
        const aligned =
          Math.abs(look.yawDiff) < 0.22 && Math.abs(look.pitchDiff) < 0.22;
        if (aligned && mem.reactionTimer <= 0 && !bot.reloading) {
          if (!wCfg.isMelee || bestEnemyDist <= wCfg.range + 0.3) {
            input.fire = true;
            mem.shotsInFight += 1;
            if (!wCfg.isMelee) {
              // Counter-strafe slow down for accurate burst
              input.moveForward *= 0.25;
              input.moveRight *= 0.25;

              // Tactical crouch in mid/long gunfights after 2-3 shots
              if (
                bestEnemyDist > 6 &&
                mem.shotsInFight >= 2 &&
                mem.crouchTimer <= 0 &&
                mem.crouchCooldown <= 0
              ) {
                const prob =
                  this.difficulty === 'hard'
                    ? 0.7
                    : this.difficulty === 'normal'
                      ? 0.45
                      : 0.2;
                if (Math.random() < prob) {
                  mem.crouchTimer = 0.8 + Math.random() * 1.0;
                  mem.crouchCooldown = 2.6;
                } else {
                  mem.crouchCooldown = 1.2;
                }
              }
            }
            if (bestEnemyDist > 14 && wCfg.automatic) {
              mem.burstShotsLeft -= 1;
              if (mem.burstShotsLeft <= 0) {
                mem.burstPauseTimer = 0.26;
                mem.burstShotsLeft = 3 + Math.floor(Math.random() * 2);
              }
            }
          }
        }
      }

      if (!wCfg.isMelee && slot.ammoInMag === 0 && slot.reserveAmmo > 0) {
        input.reload = true;
      }

      if (mem.crouchTimer > 0 && !wCfg.isMelee) {
        input.crouch = true;
      }

      this.applyStuckRecovery(bot, mem, input, dt);
      return input;
    }

    // 5. PATROL / Investigate lastKnownPos via NavGrid A*
    mem.state = 'PATROL';
    mem.coverPos = null;

    if (mem.lastKnownPos) {
      const dLast = Math.hypot(
        mem.lastKnownPos.x - bot.position.x,
        mem.lastKnownPos.z - bot.position.z
      );
      if (dLast < 1.2) {
        mem.lastKnownPos = null;
        mem.lastKnownTimer = 0;
        mem.path = [];
      } else {
        const lookCorner = {
          x: mem.lastKnownPos.x,
          y: botEye.y,
          z: mem.lastKnownPos.z,
        };
        this.followPath(bot, mem, mem.lastKnownPos, lookCorner, input, dt);
        this.applyStuckRecovery(bot, mem, input, dt);
        return input;
      }
    }

    if (!mem.goalPos || mem.path.length === 0) {
      const nextGoal = this.pickZoneGoal(bot, mem, allPlayers, match);
      this.followPath(bot, mem, nextGoal, mem.alertPos, input, dt, true);
    } else {
      const dGoal = Math.hypot(
        mem.goalPos.x - bot.position.x,
        mem.goalPos.z - bot.position.z
      );
      if (dGoal < 1.3) {
        const nextGoal = this.pickZoneGoal(bot, mem, allPlayers, match);
        this.followPath(bot, mem, nextGoal, mem.alertPos, input, dt, true);
      } else {
        this.followPath(bot, mem, mem.goalPos, mem.alertPos, input, dt);
      }
    }

    this.applyStuckRecovery(bot, mem, input, dt);

    if (
      !wCfg.isMelee &&
      slot.ammoInMag < Math.ceil(wCfg.magSize * 0.4) &&
      slot.reserveAmmo > 0 &&
      !bot.reloading
    ) {
      input.reload = true;
    }

    return input;
  }
}
