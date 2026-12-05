import * as THREE from 'three';

export interface SpatialRayHit {
  distance: number;
  px: number;
  py: number;
  pz: number;
  nx: number;
  ny: number;
  nz: number;
}

const CELL_SIZE = 2.0;
const INV_CELL = 1.0 / CELL_SIZE;
const KEY_OFFSET = 512;

function cellKey(cx: number, cz: number): number {
  return ((cx + KEY_OFFSET) << 12) | (cz + KEY_OFFSET);
}

/**
 * Fast 2D spatial-hash triangle collider built from `-col` Three.js meshes.
 * Uses flat Float32Arrays, integer cell keys, and 2D DDA traversal so raycasts
 * allocate zero objects and test only a handful of local triangles.
 */
export class SpatialMeshCollider {
  private triVerts: Float32Array;
  private triNormals: Float32Array;
  private cells = new Map<number, Uint32Array>();
  private triStamp: Uint32Array;
  private stampCounter = 1;
  public readonly triCount: number;

  constructor(meshes: THREE.Mesh[]) {
    // Pass 1: count world-space triangles
    let totalTris = 0;
    for (const mesh of meshes) {
      const geo = mesh.geometry;
      const pos = geo.attributes.position;
      if (!pos) continue;
      const idx = geo.index;
      totalTris += idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    }

    this.triCount = totalTris;
    this.triVerts = new Float32Array(totalTris * 9);
    this.triNormals = new Float32Array(totalTris * 3);
    this.triStamp = new Uint32Array(totalTris);

    const buckets = new Map<number, number[]>();
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const vC = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const n = new THREE.Vector3();

    let tIdx = 0;
    for (const mesh of meshes) {
      mesh.updateMatrixWorld(true);
      const geo = mesh.geometry;
      const pos = geo.attributes.position as THREE.BufferAttribute | undefined;
      if (!pos) continue;
      const idx = geo.index;
      const mat = mesh.matrixWorld;
      const count = idx ? idx.count : pos.count;

      for (let i = 0; i + 2 < count; i += 3) {
        const i0 = idx ? idx.getX(i) : i;
        const i1 = idx ? idx.getX(i + 1) : i + 1;
        const i2 = idx ? idx.getX(i + 2) : i + 2;

        vA.fromBufferAttribute(pos, i0).applyMatrix4(mat);
        vB.fromBufferAttribute(pos, i1).applyMatrix4(mat);
        vC.fromBufferAttribute(pos, i2).applyMatrix4(mat);

        const base9 = tIdx * 9;
        this.triVerts[base9] = vA.x;
        this.triVerts[base9 + 1] = vA.y;
        this.triVerts[base9 + 2] = vA.z;
        this.triVerts[base9 + 3] = vB.x;
        this.triVerts[base9 + 4] = vB.y;
        this.triVerts[base9 + 5] = vB.z;
        this.triVerts[base9 + 6] = vC.x;
        this.triVerts[base9 + 7] = vC.y;
        this.triVerts[base9 + 8] = vC.z;

        e1.subVectors(vB, vA);
        e2.subVectors(vC, vA);
        n.crossVectors(e1, e2);
        const len = n.length();
        if (len > 1e-8) {
          n.multiplyScalar(1 / len);
        } else {
          n.set(0, 1, 0);
        }
        const base3 = tIdx * 3;
        this.triNormals[base3] = n.x;
        this.triNormals[base3 + 1] = n.y;
        this.triNormals[base3 + 2] = n.z;

        const minCx = Math.floor(Math.min(vA.x, vB.x, vC.x) * INV_CELL);
        const maxCx = Math.floor(Math.max(vA.x, vB.x, vC.x) * INV_CELL);
        const minCz = Math.floor(Math.min(vA.z, vB.z, vC.z) * INV_CELL);
        const maxCz = Math.floor(Math.max(vA.z, vB.z, vC.z) * INV_CELL);

        for (let cx = minCx; cx <= maxCx; cx++) {
          for (let cz = minCz; cz <= maxCz; cz++) {
            const k = cellKey(cx, cz);
            let arr = buckets.get(k);
            if (!arr) {
              arr = [];
              buckets.set(k, arr);
            }
            arr.push(tIdx);
          }
        }
        tIdx++;
      }
    }

    for (const [k, arr] of buckets.entries()) {
      this.cells.set(k, new Uint32Array(arr));
    }
  }

  private nextStamp(): number {
    this.stampCounter++;
    if (this.stampCounter === 0xffffffff) {
      this.triStamp.fill(0);
      this.stampCounter = 1;
    }
    return this.stampCounter;
  }

  /** Möller–Trumbore ray-triangle intersection (two-sided, matching Three.js DoubleSide/FrontSide fallback) */
  private intersectTri(
    tIdx: number,
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number
  ): number {
    const b = tIdx * 9;
    const ax = this.triVerts[b];
    const ay = this.triVerts[b + 1];
    const az = this.triVerts[b + 2];

    const e1x = this.triVerts[b + 3] - ax;
    const e1y = this.triVerts[b + 4] - ay;
    const e1z = this.triVerts[b + 5] - az;

    const e2x = this.triVerts[b + 6] - ax;
    const e2y = this.triVerts[b + 7] - ay;
    const e2z = this.triVerts[b + 8] - az;

    const px = dy * e2z - dz * e2y;
    const py = dz * e2x - dx * e2z;
    const pz = dx * e2y - dy * e2x;

    const det = e1x * px + e1y * py + e1z * pz;
    if (det > -1e-7 && det < 1e-7) return -1;

    const invDet = 1.0 / det;
    const tx = ox - ax;
    const ty = oy - ay;
    const tz = oz - az;

    const u = (tx * px + ty * py + tz * pz) * invDet;
    if (u < -1e-5 || u > 1.00001) return -1;

    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;

    const v = (dx * qx + dy * qy + dz * qz) * invDet;
    if (v < -1e-5 || u + v > 1.00001) return -1;

    const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
    if (t < 0 || t > maxDist) return -1;
    return t;
  }

  public raycastClosest(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    outHit: SpatialRayHit
  ): boolean {
    if (this.triCount === 0) return false;
    const stamp = this.nextStamp();
    let bestT = maxDist;
    let bestTri = -1;

    const testCell = (cx: number, cz: number) => {
      const tris = this.cells.get(cellKey(cx, cz));
      if (!tris) return;
      for (let i = 0; i < tris.length; i++) {
        const ti = tris[i];
        if (this.triStamp[ti] === stamp) continue;
        this.triStamp[ti] = stamp;
        const t = this.intersectTri(ti, ox, oy, oz, dx, dy, dz, bestT);
        if (t >= 0 && t < bestT) {
          bestT = t;
          bestTri = ti;
        }
      }
    };

    // Fast path for vertical or very short rays
    if (Math.abs(dx) < 1e-5 && Math.abs(dz) < 1e-5) {
      testCell(Math.floor(ox * INV_CELL), Math.floor(oz * INV_CELL));
    } else {
      // 2D DDA across cells along the segment
      let cx = Math.floor(ox * INV_CELL);
      let cz = Math.floor(oz * INV_CELL);
      const endX = Math.floor((ox + dx * maxDist) * INV_CELL);
      const endZ = Math.floor((oz + dz * maxDist) * INV_CELL);

      const stepX = dx > 0 ? 1 : -1;
      const stepZ = dz > 0 ? 1 : -1;

      const tDeltaX = Math.abs(dx) > 1e-6 ? CELL_SIZE / Math.abs(dx) : 1e9;
      const tDeltaZ = Math.abs(dz) > 1e-6 ? CELL_SIZE / Math.abs(dz) : 1e9;

      const nextBoundX = (cx + (dx > 0 ? 1 : 0)) * CELL_SIZE;
      const nextBoundZ = (cz + (dz > 0 ? 1 : 0)) * CELL_SIZE;
      let tMaxX = Math.abs(dx) > 1e-6 ? (nextBoundX - ox) / dx : 1e9;
      let tMaxZ = Math.abs(dz) > 1e-6 ? (nextBoundZ - oz) / dz : 1e9;

      const maxSteps = Math.abs(endX - cx) + Math.abs(endZ - cz) + 2;
      for (let s = 0; s < maxSteps; s++) {
        testCell(cx, cz);
        if (cx === endX && cz === endZ) break;
        const minTMax = Math.min(tMaxX, tMaxZ);
        if (minTMax > bestT) break;
        if (tMaxX < tMaxZ) {
          cx += stepX;
          tMaxX += tDeltaX;
        } else {
          cz += stepZ;
          tMaxZ += tDeltaZ;
        }
      }
    }

    if (bestTri < 0) return false;
    outHit.distance = bestT;
    outHit.px = ox + dx * bestT;
    outHit.py = oy + dy * bestT;
    outHit.pz = oz + dz * bestT;
    const n3 = bestTri * 3;
    outHit.nx = this.triNormals[n3];
    outHit.ny = this.triNormals[n3 + 1];
    outHit.nz = this.triNormals[n3 + 2];
    return true;
  }

  public raycastAny(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number
  ): boolean {
    if (this.triCount === 0) return false;
    const stamp = this.nextStamp();

    const testCellAny = (cx: number, cz: number): boolean => {
      const tris = this.cells.get(cellKey(cx, cz));
      if (!tris) return false;
      for (let i = 0; i < tris.length; i++) {
        const ti = tris[i];
        if (this.triStamp[ti] === stamp) continue;
        this.triStamp[ti] = stamp;
        if (this.intersectTri(ti, ox, oy, oz, dx, dy, dz, maxDist) >= 0) {
          return true;
        }
      }
      return false;
    };

    if (Math.abs(dx) < 1e-5 && Math.abs(dz) < 1e-5) {
      return testCellAny(Math.floor(ox * INV_CELL), Math.floor(oz * INV_CELL));
    }

    let cx = Math.floor(ox * INV_CELL);
    let cz = Math.floor(oz * INV_CELL);
    const endX = Math.floor((ox + dx * maxDist) * INV_CELL);
    const endZ = Math.floor((oz + dz * maxDist) * INV_CELL);

    const stepX = dx > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tDeltaX = Math.abs(dx) > 1e-6 ? CELL_SIZE / Math.abs(dx) : 1e9;
    const tDeltaZ = Math.abs(dz) > 1e-6 ? CELL_SIZE / Math.abs(dz) : 1e9;
    const nextBoundX = (cx + (dx > 0 ? 1 : 0)) * CELL_SIZE;
    const nextBoundZ = (cz + (dz > 0 ? 1 : 0)) * CELL_SIZE;
    let tMaxX = Math.abs(dx) > 1e-6 ? (nextBoundX - ox) / dx : 1e9;
    let tMaxZ = Math.abs(dz) > 1e-6 ? (nextBoundZ - oz) / dz : 1e9;

    const maxSteps = Math.abs(endX - cx) + Math.abs(endZ - cz) + 2;
    for (let s = 0; s < maxSteps; s++) {
      if (testCellAny(cx, cz)) return true;
      if (cx === endX && cz === endZ) break;
      if (Math.min(tMaxX, tMaxZ) > maxDist) break;
      if (tMaxX < tMaxZ) {
        cx += stepX;
        tMaxX += tDeltaX;
      } else {
        cz += stepZ;
        tMaxZ += tDeltaZ;
      }
    }
    return false;
  }

  /** Fast downward vertical ray returning highest hit Y <= maxAllowedY */
  public raycastHighestFloorY(
    ox: number,
    oy: number,
    oz: number,
    maxDist: number,
    maxAllowedY: number
  ): number {
    if (this.triCount === 0) return -Infinity;
    const tris = this.cells.get(
      cellKey(Math.floor(ox * INV_CELL), Math.floor(oz * INV_CELL))
    );
    if (!tris) return -Infinity;

    let bestY = -Infinity;
    for (let i = 0; i < tris.length; i++) {
      const t = this.intersectTri(tris[i], ox, oy, oz, 0, -1, 0, maxDist);
      if (t >= 0) {
        const hy = oy - t;
        if (hy <= maxAllowedY && hy > bestY) {
          bestY = hy;
        }
      }
    }
    return bestY;
  }
}

const spatialCache = new WeakMap<THREE.Mesh[], SpatialMeshCollider>();

export function getSpatialCollider(
  colMeshes: THREE.Mesh[]
): SpatialMeshCollider | null {
  if (colMeshes.length === 0) return null;
  let cached = spatialCache.get(colMeshes);
  if (!cached) {
    cached = new SpatialMeshCollider(colMeshes);
    spatialCache.set(colMeshes, cached);
  }
  return cached;
}
