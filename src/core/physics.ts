import * as THREE from 'three';
import { PLAYER_CONFIG } from '../config/game';
import { getSpatialCollider, SpatialRayHit } from './spatialMeshCollider';
import { AABB, HitZone, PlayerState, RaycastHit, Vec3 } from './types';

const _spatialHit: SpatialRayHit = {
  distance: 0,
  px: 0,
  py: 0,
  pz: 0,
  nx: 0,
  ny: 1,
  nz: 0,
};

const HORIZ_DIRS_8: ReadonlyArray<[number, number]> = (() => {
  const dirs: Array<[number, number]> = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    dirs.push([Math.cos(a), Math.sin(a)]);
  }
  return dirs;
})();

export function getPlayerHeight(crouching: boolean): number {
  return crouching ? PLAYER_CONFIG.crouchHeight : PLAYER_CONFIG.standHeight;
}

export function getPlayerEyeHeight(crouching: boolean): number {
  return crouching ? PLAYER_CONFIG.crouchEyeHeight : PLAYER_CONFIG.standEyeHeight;
}

export function getPlayerEyePosition(player: PlayerState): Vec3 {
  return {
    x: player.position.x,
    y: player.position.y + getPlayerEyeHeight(player.crouching),
    z: player.position.z,
  };
}

export function getLookDirection(yaw: number, pitch: number): Vec3 {
  const cosPitch = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cosPitch,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cosPitch,
  };
}

export function getPlayerAABB(pos: Vec3, crouching: boolean): AABB {
  const r = PLAYER_CONFIG.radius;
  const h = getPlayerHeight(crouching);
  return {
    minX: pos.x - r,
    minY: pos.y,
    minZ: pos.z - r,
    maxX: pos.x + r,
    maxY: pos.y + h,
    maxZ: pos.z + r,
  };
}

export function getPlayerHitboxes(player: PlayerState): { head: AABB; body: AABB } {
  const h = getPlayerHeight(player.crouching);
  const headH = PLAYER_CONFIG.headBoxHeight;
  const headW = PLAYER_CONFIG.headBoxHalfWidth;
  const bodyW = PLAYER_CONFIG.bodyBoxHalfWidth;

  const headMinY = player.position.y + h - headH;
  return {
    head: {
      minX: player.position.x - headW,
      minY: headMinY,
      minZ: player.position.z - headW,
      maxX: player.position.x + headW,
      maxY: player.position.y + h,
      maxZ: player.position.z + headW,
    },
    body: {
      minX: player.position.x - bodyW,
      minY: player.position.y,
      minZ: player.position.z - bodyW,
      maxX: player.position.x + bodyW,
      maxY: headMinY,
      maxZ: player.position.z + bodyW,
    },
  };
}

function aabbOverlaps(a: AABB, b: AABB, eps = 1e-5): boolean {
  return (
    a.minX < b.maxX - eps &&
    a.maxX > b.minX + eps &&
    a.minY < b.maxY - eps &&
    a.maxY > b.minY + eps &&
    a.minZ < b.maxZ - eps &&
    a.maxZ > b.minZ + eps
  );
}

export function canStandUp(
  player: PlayerState,
  colliders: AABB[],
  colMeshes: THREE.Mesh[] = []
): boolean {
  if (!player.crouching) return true;
  const spatial = getSpatialCollider(colMeshes);
  if (spatial) {
    return !spatial.raycastAny(
      player.position.x,
      player.position.y + 0.5,
      player.position.z,
      0,
      1,
      0,
      PLAYER_CONFIG.standHeight - 0.45
    );
  }
  const standBox = getPlayerAABB(player.position, false);
  for (let i = 0; i < colliders.length; i++) {
    if (aabbOverlaps(standBox, colliders[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Resolves player movement using exact triangle raycasts against `-col` meshes
 * (8 horizontal rays at waist & chest + vertical floor/ramp/ceiling rays).
 */
export function movePlayerWithCollisions(
  player: PlayerState,
  dt: number,
  colliders: AABB[],
  colMeshes: THREE.Mesh[] = []
): void {
  const r = PLAYER_CONFIG.radius;
  const h = getPlayerHeight(player.crouching);

  const spatial = getSpatialCollider(colMeshes);
  if (spatial) {
    const prevY = player.position.y;
    player.position.x += player.velocity.x * dt;
    player.position.z += player.velocity.z * dt;

    const waistOffset = 0.62;
    const chestOffset = player.crouching ? 1.0 : 1.38;
    const rayFar = r + 0.04;

    // 2 passes of 8-ray radial horizontal collision for smooth wall sliding
    for (let pass = 0; pass < 2; pass++) {
      for (let d = 0; d < HORIZ_DIRS_8.length; d++) {
        const dx = HORIZ_DIRS_8[d][0];
        const dz = HORIZ_DIRS_8[d][1];

        let minHitDist = Infinity;
        if (
          spatial.raycastClosest(
            player.position.x,
            prevY + waistOffset,
            player.position.z,
            dx,
            0,
            dz,
            rayFar,
            _spatialHit
          )
        ) {
          minHitDist = _spatialHit.distance;
        }
        if (
          spatial.raycastClosest(
            player.position.x,
            prevY + chestOffset,
            player.position.z,
            dx,
            0,
            dz,
            rayFar,
            _spatialHit
          ) &&
          _spatialHit.distance < minHitDist
        ) {
          minHitDist = _spatialHit.distance;
        }

        if (minHitDist < r) {
          const pen = r - minHitDist;
          player.position.x -= dx * pen;
          player.position.z -= dz * pen;
          const velInto = player.velocity.x * dx + player.velocity.z * dz;
          if (velInto > 0) {
            player.velocity.x -= dx * velInto;
            player.velocity.z -= dz * velInto;
          }
        }
      }
    }

    // Vertical movement (floor, ramps, 2nd floor, ceiling)
    const dy = player.velocity.y * dt;
    player.position.y += dy;
    player.grounded = false;

    const castStartY = Math.max(prevY, player.position.y) + PLAYER_CONFIG.stepHeight;
    const floorMaxDist = PLAYER_CONFIG.stepHeight + Math.max(0.35, -dy + 0.25);
    const bestFloorY = spatial.raycastHighestFloorY(
      player.position.x,
      castStartY,
      player.position.z,
      floorMaxDist,
      prevY + PLAYER_CONFIG.stepHeight + 0.08
    );

    if (
      bestFloorY > -Infinity &&
      player.position.y <= bestFloorY + 0.08 &&
      player.velocity.y <= 0.5
    ) {
      player.position.y = bestFloorY;
      player.velocity.y = 0;
      player.grounded = true;
    }

    // Ceiling check
    if (player.velocity.y > 0) {
      if (
        spatial.raycastClosest(
          player.position.x,
          player.position.y + 0.45,
          player.position.z,
          0,
          1,
          0,
          h - 0.4,
          _spatialHit
        )
      ) {
        player.position.y = _spatialHit.py - h;
        player.velocity.y = 0;
      }
    }
    return;
  }

  // Fallback AABB collision if no colMeshes are provided
  const dx = player.velocity.x * dt;
  const dz = player.velocity.z * dt;

  player.position.x += dx;
  let box = getPlayerAABB(player.position, player.crouching);
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (aabbOverlaps(box, c)) {
      const stepDiff = c.maxY - player.position.y;
      if (player.grounded && stepDiff > 0 && stepDiff <= PLAYER_CONFIG.stepHeight) {
        const steppedPos = { x: player.position.x, y: c.maxY, z: player.position.z };
        const steppedBox = getPlayerAABB(steppedPos, player.crouching);
        if (!overlapsAny(steppedBox, colliders)) {
          player.position.y = c.maxY;
          box = steppedBox;
          continue;
        }
      }
      if (dx > 0) player.position.x = c.minX - r;
      else if (dx < 0) player.position.x = c.maxX + r;
      player.velocity.x = 0;
      box = getPlayerAABB(player.position, player.crouching);
    }
  }

  player.position.z += dz;
  box = getPlayerAABB(player.position, player.crouching);
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (aabbOverlaps(box, c)) {
      const stepDiff = c.maxY - player.position.y;
      if (player.grounded && stepDiff > 0 && stepDiff <= PLAYER_CONFIG.stepHeight) {
        const steppedPos = { x: player.position.x, y: c.maxY, z: player.position.z };
        const steppedBox = getPlayerAABB(steppedPos, player.crouching);
        if (!overlapsAny(steppedBox, colliders)) {
          player.position.y = c.maxY;
          box = steppedBox;
          continue;
        }
      }
      if (dz > 0) player.position.z = c.minZ - r;
      else if (dz < 0) player.position.z = c.maxZ + r;
      player.velocity.z = 0;
      box = getPlayerAABB(player.position, player.crouching);
    }
  }

  const dy = player.velocity.y * dt;
  player.position.y += dy;
  player.grounded = false;
  box = getPlayerAABB(player.position, player.crouching);

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (aabbOverlaps(box, c)) {
      if (dy <= 0) {
        player.position.y = c.maxY;
        player.velocity.y = 0;
        player.grounded = true;
      } else {
        player.position.y = c.minY - h;
        player.velocity.y = 0;
      }
      box = getPlayerAABB(player.position, player.crouching);
    }
  }

  if (player.position.y < -10) {
    player.position.y = 2;
    player.velocity.y = 0;
  }
}

function overlapsAny(box: AABB, colliders: AABB[]): boolean {
  for (let i = 0; i < colliders.length; i++) {
    if (aabbOverlaps(box, colliders[i])) return true;
  }
  return false;
}

/**
 * Ray-AABB intersection using slab method. Returns distance t >= 0 and hit normal, or null.
 */
export function intersectRayAABB(
  origin: Vec3,
  dir: Vec3,
  box: AABB,
  maxDist: number
): { distance: number; normal: Vec3 } | null {
  let tmin = 0;
  let tmax = maxDist;
  let normalX = 0;
  let normalY = 0;
  let normalZ = 0;

  // X slab
  if (Math.abs(dir.x) < 1e-8) {
    if (origin.x < box.minX || origin.x > box.maxX) return null;
  } else {
    const invD = 1 / dir.x;
    let t1 = (box.minX - origin.x) * invD;
    let t2 = (box.maxX - origin.x) * invD;
    let n = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      normalX = n;
      normalY = 0;
      normalZ = 0;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }

  // Y slab
  if (Math.abs(dir.y) < 1e-8) {
    if (origin.y < box.minY || origin.y > box.maxY) return null;
  } else {
    const invD = 1 / dir.y;
    let t1 = (box.minY - origin.y) * invD;
    let t2 = (box.maxY - origin.y) * invD;
    let n = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      normalX = 0;
      normalY = n;
      normalZ = 0;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }

  // Z slab
  if (Math.abs(dir.z) < 1e-8) {
    if (origin.z < box.minZ || origin.z > box.maxZ) return null;
  } else {
    const invD = 1 / dir.z;
    let t1 = (box.minZ - origin.z) * invD;
    let t2 = (box.maxZ - origin.z) * invD;
    let n = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      normalX = 0;
      normalY = 0;
      normalZ = n;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }

  return {
    distance: tmin,
    normal: { x: normalX, y: normalY, z: normalZ },
  };
}

/**
 * Casts a ray against world colliders and enemy players (checking head & body hitboxes).
 */
export function raycastShot(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  colliders: AABB[],
  players: PlayerState[],
  shooterId: string,
  shooterTeam?: string,
  colMeshes: THREE.Mesh[] = []
): RaycastHit | null {
  let closestDist = maxDist;
  let bestHit: RaycastHit | null = null;

  // World colliders (exact -col meshes when available, otherwise AABB fallback)
  const spatial = getSpatialCollider(colMeshes);
  if (spatial) {
    if (
      spatial.raycastClosest(
        origin.x,
        origin.y,
        origin.z,
        dir.x,
        dir.y,
        dir.z,
        closestDist,
        _spatialHit
      )
    ) {
      closestDist = _spatialHit.distance;
      bestHit = {
        distance: _spatialHit.distance,
        point: { x: _spatialHit.px, y: _spatialHit.py, z: _spatialHit.pz },
        normal: { x: _spatialHit.nx, y: _spatialHit.ny, z: _spatialHit.nz },
        hitType: 'world',
      };
    }
  } else {
    for (let i = 0; i < colliders.length; i++) {
      const hit = intersectRayAABB(origin, dir, colliders[i], closestDist);
      if (hit && hit.distance < closestDist) {
        closestDist = hit.distance;
        bestHit = {
          distance: hit.distance,
          point: {
            x: origin.x + dir.x * hit.distance,
            y: origin.y + dir.y * hit.distance,
            z: origin.z + dir.z * hit.distance,
          },
          normal: hit.normal,
          hitType: 'world',
        };
      }
    }
  }

  // Players
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (!p.alive || p.id === shooterId) continue;
    if (shooterTeam && p.team === shooterTeam) continue;

    const boxes = getPlayerHitboxes(p);
    const checkZone = (box: AABB, zone: HitZone) => {
      const hit = intersectRayAABB(origin, dir, box, closestDist);
      if (hit && hit.distance < closestDist) {
        closestDist = hit.distance;
        bestHit = {
          distance: hit.distance,
          point: {
            x: origin.x + dir.x * hit.distance,
            y: origin.y + dir.y * hit.distance,
            z: origin.z + dir.z * hit.distance,
          },
          normal: hit.normal,
          hitType: 'player',
          playerId: p.id,
          hitZone: zone,
        };
      }
    };

    checkZone(boxes.head, 'head');
    checkZone(boxes.body, 'body');
  }

  return bestHit;
}

export function hasLineOfSight(
  from: Vec3,
  to: Vec3,
  colliders: AABB[],
  colMeshes: THREE.Mesh[] = []
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-4) return true;
  const dir = { x: dx / dist, y: dy / dist, z: dz / dist };

  const spatial = getSpatialCollider(colMeshes);
  if (spatial) {
    return !spatial.raycastAny(
      from.x,
      from.y,
      from.z,
      dir.x,
      dir.y,
      dir.z,
      dist - 0.05
    );
  }

  for (let i = 0; i < colliders.length; i++) {
    const hit = intersectRayAABB(from, dir, colliders[i], dist - 0.05);
    if (hit) return false;
  }
  return true;
}
