import * as THREE from 'three';
import { PLAYER_CONFIG } from '../config/game';
import { hasLineOfSight } from '../core/physics';
import { getSpatialCollider } from '../core/spatialMeshCollider';
import { AABB, Vec3 } from '../core/types';

const CARDINAL_DIRS: ReadonlyArray<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export interface GridBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const SQRT2 = Math.SQRT2;
const DIRS_8: ReadonlyArray<[number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

/**
 * Automatic 2D walkability grid (1.0m cell size) built directly from map AABB colliders,
 * with A* pathfinding, string-pulling path smoothing, and cover cell lookup.
 */
export class NavGrid {
  public readonly cellSize = 1.0;
  public readonly minX: number;
  public readonly minZ: number;
  public readonly cols: number;
  public readonly rows: number;
  private readonly walkable: Uint8Array;
  private readonly colMeshes: THREE.Mesh[];

  // Reusable A* scratch buffers to avoid per-call allocations
  private readonly gScore: Float32Array;
  private readonly fScore: Float32Array;
  private readonly cameFrom: Int32Array;
  private readonly state: Uint8Array; // 0=unvisited, 1=open, 2=closed

  constructor(
    colliders: AABB[],
    bounds?: GridBounds,
    colMeshes: THREE.Mesh[] = []
  ) {
    this.colMeshes = colMeshes;
    let minX = bounds?.minX ?? Infinity;
    let maxX = bounds?.maxX ?? -Infinity;
    let minZ = bounds?.minZ ?? Infinity;
    let maxZ = bounds?.maxZ ?? -Infinity;

    if (!bounds) {
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (c.minX < minX) minX = c.minX;
        if (c.maxX > maxX) maxX = c.maxX;
        if (c.minZ < minZ) minZ = c.minZ;
        if (c.maxZ > maxZ) maxZ = c.maxZ;
      }
      if (!Number.isFinite(minX)) {
        minX = -30;
        maxX = 30;
        minZ = -30;
        maxZ = 30;
      }
    }

    this.minX = Math.floor(minX);
    this.minZ = Math.floor(minZ);
    this.cols = Math.max(1, Math.ceil(maxX - this.minX));
    this.rows = Math.max(1, Math.ceil(maxZ - this.minZ));

    const total = this.cols * this.rows;
    this.walkable = new Uint8Array(total);
    this.gScore = new Float32Array(total);
    this.fScore = new Float32Array(total);
    this.cameFrom = new Int32Array(total);
    this.state = new Uint8Array(total);

    const padding = PLAYER_CONFIG.radius + 0.35;

    const spatial = getSpatialCollider(colMeshes);
    if (spatial) {
      // Exact triangle raycast NavGrid from -col meshes via spatial hash
      for (let gz = 0; gz < this.rows; gz++) {
        const wz = this.minZ + (gz + 0.5) * this.cellSize;
        for (let gx = 0; gx < this.cols; gx++) {
          const wx = this.minX + (gx + 0.5) * this.cellSize;

          const floorY = spatial.raycastHighestFloorY(wx, 10, wz, 14, 3.6);
          if (floorY > 3.6 || floorY < -1.0) {
            this.walkable[gz * this.cols + gx] = 0;
            continue;
          }

          let blocked = false;
          for (let d = 0; d < CARDINAL_DIRS.length; d++) {
            const dx = CARDINAL_DIRS[d][0];
            const dz = CARDINAL_DIRS[d][1];
            if (
              spatial.raycastAny(wx, floorY + 0.75, wz, dx, 0, dz, padding) ||
              spatial.raycastAny(wx, floorY + 1.4, wz, dx, 0, dz, padding)
            ) {
              blocked = true;
              break;
            }
          }
          this.walkable[gz * this.cols + gx] = blocked ? 0 : 1;
        }
      }
      return;
    }

    const minBodyY = 0.3;
    const maxBodyY = 1.8;

    // Pre-filter colliders that intersect bot body height [0.3, 1.8]
    const bodyColliders: AABB[] = [];
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.maxY > minBodyY && c.minY < maxBodyY) {
        bodyColliders.push(c);
      }
    }

    for (let gz = 0; gz < this.rows; gz++) {
      const wz = this.minZ + (gz + 0.5) * this.cellSize;
      const bMinZ = wz - padding;
      const bMaxZ = wz + padding;
      for (let gx = 0; gx < this.cols; gx++) {
        const wx = this.minX + (gx + 0.5) * this.cellSize;
        const bMinX = wx - padding;
        const bMaxX = wx + padding;

        let blocked = false;
        for (let i = 0; i < bodyColliders.length; i++) {
          const c = bodyColliders[i];
          if (
            c.maxX > bMinX &&
            c.minX < bMaxX &&
            c.maxZ > bMinZ &&
            c.minZ < bMaxZ
          ) {
            blocked = true;
            break;
          }
        }
        this.walkable[gz * this.cols + gx] = blocked ? 0 : 1;
      }
    }
  }

  public worldToCell(x: number, z: number): { gx: number; gz: number } {
    const gx = Math.max(
      0,
      Math.min(this.cols - 1, Math.floor((x - this.minX) / this.cellSize))
    );
    const gz = Math.max(
      0,
      Math.min(this.rows - 1, Math.floor((z - this.minZ) / this.cellSize))
    );
    return { gx, gz };
  }

  public cellToWorld(gx: number, gz: number, y = 0): Vec3 {
    return {
      x: this.minX + (gx + 0.5) * this.cellSize,
      y,
      z: this.minZ + (gz + 0.5) * this.cellSize,
    };
  }

  public isWalkableCell(gx: number, gz: number): boolean {
    if (gx < 0 || gx >= this.cols || gz < 0 || gz >= this.rows) return false;
    return this.walkable[gz * this.cols + gx] === 1;
  }

  public isWorldWalkable(x: number, z: number): boolean {
    const gx = Math.floor((x - this.minX) / this.cellSize);
    const gz = Math.floor((z - this.minZ) / this.cellSize);
    return this.isWalkableCell(gx, gz);
  }

  public findNearestWalkableCell(
    x: number,
    z: number,
    maxRadius = 10
  ): { gx: number; gz: number } | null {
    const start = this.worldToCell(x, z);
    if (this.isWalkableCell(start.gx, start.gz)) return start;

    let bestGx = -1;
    let bestGz = -1;
    let bestDistSq = Infinity;

    for (let r = 1; r <= maxRadius; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const nx = start.gx + dx;
          const nz = start.gz + dz;
          if (!this.isWalkableCell(nx, nz)) continue;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestGx = nx;
            bestGz = nz;
          }
        }
      }
      if (bestGx !== -1) return { gx: bestGx, gz: bestGz };
    }
    return null;
  }

  /**
   * Checks whether the straight 2D segment from `a` to `b` passes solely through walkable cells.
   */
  public isSegmentWalkable(a: Vec3, b: Vec3): boolean {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return this.isWorldWalkable(b.x, b.z);

    const steps = Math.ceil(dist / 0.35);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      if (!this.isWorldWalkable(px, pz)) return false;
    }
    return true;
  }

  /**
   * Computes an A* path from `start` to `goal` on the NavGrid, smoothed via line-of-walkability string pulling.
   */
  public findPath(start: Vec3, goal: Vec3): Vec3[] {
    const sCell = this.findNearestWalkableCell(start.x, start.z, 10);
    const gCell = this.findNearestWalkableCell(goal.x, goal.z, 10);
    if (!sCell || !gCell) return [];

    const startIdx = sCell.gz * this.cols + sCell.gx;
    const goalIdx = gCell.gz * this.cols + gCell.gx;
    if (startIdx === goalIdx) {
      return [this.cellToWorld(gCell.gx, gCell.gz, start.y)];
    }

    this.state.fill(0);
    this.gScore.fill(Infinity);
    this.fScore.fill(Infinity);
    this.cameFrom.fill(-1);

    const heap: number[] = [startIdx];
    this.state[startIdx] = 1;
    this.gScore[startIdx] = 0;
    this.fScore[startIdx] = Math.hypot(gCell.gx - sCell.gx, gCell.gz - sCell.gz);

    const popMin = (): number => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        const n = heap.length;
        while (true) {
          let smallest = i;
          const l = 2 * i + 1;
          const r = 2 * i + 2;
          if (l < n && this.fScore[heap[l]] < this.fScore[heap[smallest]]) {
            smallest = l;
          }
          if (r < n && this.fScore[heap[r]] < this.fScore[heap[smallest]]) {
            smallest = r;
          }
          if (smallest === i) break;
          const tmp = heap[i];
          heap[i] = heap[smallest];
          heap[smallest] = tmp;
          i = smallest;
        }
      }
      return top;
    };

    const pushHeap = (idx: number): void => {
      heap.push(idx);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (this.fScore[heap[i]] >= this.fScore[heap[p]]) break;
        const tmp = heap[i];
        heap[i] = heap[p];
        heap[p] = tmp;
        i = p;
      }
    };

    let found = false;
    while (heap.length > 0) {
      const cur = popMin();
      if (cur === goalIdx) {
        found = true;
        break;
      }
      if (this.state[cur] === 2) continue;
      this.state[cur] = 2;

      const cx = cur % this.cols;
      const cz = (cur - cx) / this.cols;
      const curG = this.gScore[cur];

      for (let d = 0; d < DIRS_8.length; d++) {
        const dx = DIRS_8[d][0];
        const dz = DIRS_8[d][1];
        const stepCost = DIRS_8[d][2];
        const nx = cx + dx;
        const nz = cz + dz;

        if (!this.isWalkableCell(nx, nz)) continue;
        // Prevent diagonal corner cutting
        if (
          dx !== 0 &&
          dz !== 0 &&
          (!this.isWalkableCell(cx + dx, cz) || !this.isWalkableCell(cx, cz + dz))
        ) {
          continue;
        }

        const nIdx = nz * this.cols + nx;
        if (this.state[nIdx] === 2) continue;

        const tentG = curG + stepCost;
        if (tentG < this.gScore[nIdx]) {
          this.cameFrom[nIdx] = cur;
          this.gScore[nIdx] = tentG;
          this.fScore[nIdx] = tentG + Math.hypot(gCell.gx - nx, gCell.gz - nz);
          this.state[nIdx] = 1;
          pushHeap(nIdx);
        }
      }
    }

    if (!found) return [];

    // Reconstruct raw path
    const raw: Vec3[] = [];
    let cur = goalIdx;
    while (cur !== -1) {
      const cx = cur % this.cols;
      const cz = (cur - cx) / this.cols;
      raw.push(this.cellToWorld(cx, cz, start.y));
      if (cur === startIdx) break;
      cur = this.cameFrom[cur];
    }
    raw.reverse();

    if (raw.length <= 2) {
      return raw.slice(1);
    }

    // String-pulling path smoothing: remove redundant intermediate points when segment is fully walkable
    const smoothed: Vec3[] = [];
    let anchor = 0;
    while (anchor < raw.length - 1) {
      let furthest = anchor + 1;
      for (let j = raw.length - 1; j > anchor + 1; j--) {
        if (this.isSegmentWalkable(raw[anchor], raw[j])) {
          furthest = j;
          break;
        }
      }
      smoothed.push(raw[furthest]);
      anchor = furthest;
    }

    return smoothed;
  }

  /**
   * Finds the nearest walkable cell within [minRadius, maxRadius] that has no direct LoS from enemyEye.
   */
  public findCoverPosition(
    botPos: Vec3,
    enemyEye: Vec3,
    colliders: AABB[],
    minRadius = 6,
    maxRadius = 10
  ): Vec3 | null {
    const center = this.worldToCell(botPos.x, botPos.z);
    const rCells = Math.ceil(maxRadius / this.cellSize);
    const minRSq = minRadius * minRadius;
    const maxRSq = maxRadius * maxRadius;

    const candidates: Array<{ pos: Vec3; distSq: number }> = [];
    for (let dz = -rCells; dz <= rCells; dz++) {
      for (let dx = -rCells; dx <= rCells; dx++) {
        const gx = center.gx + dx;
        const gz = center.gz + dz;
        if (!this.isWalkableCell(gx, gz)) continue;
        const pos = this.cellToWorld(gx, gz, botPos.y);
        const dSq =
          (pos.x - botPos.x) * (pos.x - botPos.x) +
          (pos.z - botPos.z) * (pos.z - botPos.z);
        if (dSq >= minRSq && dSq <= maxRSq) {
          candidates.push({ pos, distSq: dSq });
        }
      }
    }

    candidates.sort((a, b) => a.distSq - b.distSq);

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i].pos;
      const headCheck = { x: c.x, y: c.y + 1.55, z: c.z };
      const chestCheck = { x: c.x, y: c.y + 1.05, z: c.z };
      if (
        !hasLineOfSight(enemyEye, headCheck, colliders, this.colMeshes) &&
        !hasLineOfSight(enemyEye, chestCheck, colliders, this.colMeshes)
      ) {
        return c;
      }
    }
    return null;
  }
}
