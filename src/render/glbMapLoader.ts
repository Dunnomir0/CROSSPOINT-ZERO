import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getSpatialCollider } from '../core/spatialMeshCollider';
import { AABB, Vec3 } from '../core/types';
import { BombSite, MapConfig, SpawnPoint } from '../maps/types';
import { assets } from './assetLoader';
import { buildOutpostMap } from './outpostBuilder';
import { enhanceMapMaterial } from './textures';

export const MAP_HORIZONTAL_SCALE = 1.4;

export interface LoadedGLBMap {
  group: THREE.Group;
  colliders: AABB[];
  colMeshes: THREE.Mesh[];
  rampMeshes: THREE.Mesh[];
  spawns: SpawnPoint[];
  dynamicSpawns: Vec3[];
  bombSites: BombSite[];
  bounds: MapConfig['bounds'];
  skyDome: THREE.Mesh;
  cloudGroup: THREE.Group;
}

function createShaderSkyDome(map: MapConfig): THREE.Mesh {
  let top = 0x1d4ed8;
  let horizon = 0xbae6fd;
  let bottom = 0x93c5fd;

  if (map.id === 'dust') {
    top = 0x3b82f6;
    horizon = 0xfde68a;
    bottom = 0xe6d2b5;
  } else if (map.id === 'terminal') {
    top = 0x1e293b;
    horizon = 0x64748b;
    bottom = 0x475569;
  } else if (map.id === 'outpost') {
    top = 0x090d1a;
    horizon = 0x1e293b;
    bottom = 0x0f172a;
  }

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(top) },
      horizonColor: { value: new THREE.Color(horizon) },
      bottomColor: { value: new THREE.Color(bottom) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.55))
          : mix(horizonColor, bottomColor, pow(clamp(-h, 0.0, 1.0), 0.7));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const dome = new THREE.Mesh(new THREE.SphereGeometry(165, 32, 20), mat);
  dome.name = 'SkyDome';
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  return dome;
}

function createVoxelClouds(map: MapConfig): THREE.Group {
  const clouds = new THREE.Group();
  clouds.name = 'VoxelClouds';
  const color =
    map.id === 'outpost'
      ? 0x475569
      : map.id === 'terminal'
        ? 0x94a3b8
        : 0xf8fafc;
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: map.id === 'outpost' ? 0.55 : 0.85,
    fog: false,
  });

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const inst = new THREE.InstancedMesh(unitBox, mat, 32);
  inst.castShadow = false;
  inst.receiveShadow = false;
  inst.frustumCulled = false;

  const cloudData: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < 16; i++) {
    const cx = -105 + ((i * 37) % 210);
    const cz = -105 + ((i * 53) % 210);
    const cy = 76 + (i % 5) * 7;

    const w1 = 10 + (i % 4) * 4;
    const d1 = 6 + (i % 3) * 3;
    const d1Item = { x: cx, y: cy, z: cz, sx: w1, sy: 2.6, sz: d1 };
    cloudData.push(d1Item);
    dummy.position.set(d1Item.x, d1Item.y, d1Item.z);
    dummy.scale.set(d1Item.sx, d1Item.sy, d1Item.sz);
    dummy.updateMatrix();
    inst.setMatrixAt(i * 2, dummy.matrix);

    const d2Item = {
      x: cx + w1 * 0.22,
      y: cy + 1.6,
      z: cz + d1 * 0.12,
      sx: w1 * 0.65,
      sy: 2.2,
      sz: d1 * 0.7,
    };
    cloudData.push(d2Item);
    dummy.position.set(d2Item.x, d2Item.y, d2Item.z);
    dummy.scale.set(d2Item.sx, d2Item.sy, d2Item.sz);
    dummy.updateMatrix();
    inst.setMatrixAt(i * 2 + 1, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.userData.cloudData = cloudData;
  clouds.add(inst);
  return clouds;
}

/**
 * Splits a merged BufferGeometry into connected-component world-space AABBs
 * so individual walls, crates, containers, and floors have tight colliders.
 */
function extractComponentAABBs(mesh: THREE.Mesh): AABB[] {
  const geo = mesh.geometry;
  const posAttr = geo.attributes.position as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count === 0) return [];

  mesh.updateMatrixWorld(true);
  const mat = mesh.matrixWorld;
  const vCount = posAttr.count;

  const wx = new Float32Array(vCount);
  const wy = new Float32Array(vCount);
  const wz = new Float32Array(vCount);
  const tmp = new THREE.Vector3();

  for (let i = 0; i < vCount; i++) {
    tmp.fromBufferAttribute(posAttr, i).applyMatrix4(mat);
    wx[i] = tmp.x;
    wy[i] = tmp.y;
    wz[i] = tmp.z;
  }

  // Union-Find over vertices
  const parent = new Int32Array(vCount);
  for (let i = 0; i < vCount; i++) parent[i] = i;

  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const unite = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  // Unite vertices sharing identical quantized 3D coordinates (box corners)
  const posMap = new Map<string, number>();
  for (let i = 0; i < vCount; i++) {
    const key = `${Math.round(wx[i] * 500)},${Math.round(wy[i] * 500)},${Math.round(wz[i] * 500)}`;
    const prev = posMap.get(key);
    if (prev !== undefined) {
      unite(prev, i);
    } else {
      posMap.set(key, i);
    }
  }

  // Unite vertices within each triangle
  const index = geo.index;
  if (index) {
    const arr = index.array;
    for (let i = 0; i < arr.length; i += 3) {
      unite(arr[i], arr[i + 1]);
      unite(arr[i], arr[i + 2]);
    }
  } else {
    for (let i = 0; i + 2 < vCount; i += 3) {
      unite(i, i + 1);
      unite(i, i + 2);
    }
  }

  // Compute AABB per connected component
  const boxes = new Map<number, AABB>();
  for (let i = 0; i < vCount; i++) {
    const root = find(i);
    let b = boxes.get(root);
    if (!b) {
      b = {
        minX: wx[i],
        minY: wy[i],
        minZ: wz[i],
        maxX: wx[i],
        maxY: wy[i],
        maxZ: wz[i],
      };
      boxes.set(root, b);
    } else {
      if (wx[i] < b.minX) b.minX = wx[i];
      if (wy[i] < b.minY) b.minY = wy[i];
      if (wz[i] < b.minZ) b.minZ = wz[i];
      if (wx[i] > b.maxX) b.maxX = wx[i];
      if (wy[i] > b.maxY) b.maxY = wy[i];
      if (wz[i] > b.maxZ) b.maxZ = wz[i];
    }
  }

  return Array.from(boxes.values());
}

export async function loadGLBMap(
  map: MapConfig,
  onProgress?: (pct: number, stage: string) => void
): Promise<LoadedGLBMap> {
  const skyDome = createShaderSkyDome(map);
  const cloudGroup = createVoxelClouds(map);

  if (map.glbPath === 'procedural:outpost') {
    onProgress?.(45, 'Построение базы Аванпост...');
    const res = buildOutpostMap();
    res.group.add(buildExteriorArchitecture(map, res.bounds));
    res.group.add(skyDome);
    res.group.add(cloudGroup);
    onProgress?.(90, 'Подготовка карты...');
    return {
      ...res,
      bombSites: [],
      skyDome,
      cloudGroup,
    };
  }

  onProgress?.(20, 'Загрузка 3D-карты...');
  const baseScene = await assets.loadGLTF(map.glbPath);
  onProgress?.(65, 'Обработка коллизий и точек спавна...');

  const group = baseScene.clone(true);
  // Expand map horizontally (1.4x) for spacious CS / Standoff 2 feel while keeping wall/jump height natural
  group.scale.set(MAP_HORIZONTAL_SCALE, 1.0, MAP_HORIZONTAL_SCALE);
  group.updateMatrixWorld(true);

  const colliders: AABB[] = [];
  const colMeshes: THREE.Mesh[] = [];
  const rampMeshes: THREE.Mesh[] = [];
  const spawns: SpawnPoint[] = [];
  const dynamicSpawns: Vec3[] = [];
  const bombSites: BombSite[] = [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let maxY = 16;

  const tmpPos = new THREE.Vector3();

  group.traverse((obj) => {
    const name = obj.name || '';

    if (name.startsWith('Spawn_CT_')) {
      obj.getWorldPosition(tmpPos);
      spawns.push({
        team: 'blue',
        position: { x: tmpPos.x, y: tmpPos.y, z: tmpPos.z },
        yaw: Math.atan2(tmpPos.x, tmpPos.z),
      });
    } else if (name.startsWith('Spawn_T_')) {
      obj.getWorldPosition(tmpPos);
      spawns.push({
        team: 'red',
        position: { x: tmpPos.x, y: tmpPos.y, z: tmpPos.z },
        yaw: Math.atan2(tmpPos.x, tmpPos.z),
      });
    } else if (name.startsWith('Spawn_Flank_') || name.startsWith('Spawn_AR_')) {
      obj.getWorldPosition(tmpPos);
      dynamicSpawns.push({ x: tmpPos.x, y: tmpPos.y, z: tmpPos.z });
    } else if (name === 'Site_A_Center') {
      obj.getWorldPosition(tmpPos);
      bombSites.push({
        id: 'A',
        position: { x: tmpPos.x, y: tmpPos.y, z: tmpPos.z },
        radius: 3.0,
      });
    } else if (name === 'Site_B_Center') {
      obj.getWorldPosition(tmpPos);
      bombSites.push({
        id: 'B',
        position: { x: tmpPos.x, y: tmpPos.y, z: tmpPos.z },
        radius: 3.0,
      });
    }

    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      const isGround = name.toLowerCase().includes('ground');
      mesh.castShadow = !isGround;
      mesh.receiveShadow = true;

      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((m) =>
          m ? enhanceMapMaterial(m) : m
        );
      } else if (mesh.material) {
        mesh.material = enhanceMapMaterial(mesh.material);
      }

      if (name.endsWith('-col')) {
        colMeshes.push(mesh);
        if (name.toLowerCase().includes('ramp')) {
          rampMeshes.push(mesh);
        } else {
          const parts = extractComponentAABBs(mesh);
          for (const b of parts) {
            colliders.push(b);
            if (b.minX < minX) minX = b.minX;
            if (b.maxX > maxX) maxX = b.maxX;
            if (b.minZ < minZ) minZ = b.minZ;
            if (b.maxZ > maxZ) maxZ = b.maxZ;
            if (b.maxY > maxY) maxY = b.maxY;
          }
        }
      }
    }
  });

  // Pre-build spatial hash collider & snap every Spawn_* position onto the floor
  const spatial = getSpatialCollider(colMeshes);
  if (spatial) {
    for (const sp of spawns) {
      const hy = spatial.raycastHighestFloorY(
        sp.position.x,
        sp.position.y + 3.0,
        sp.position.z,
        8.0,
        sp.position.y + 3.0
      );
      if (hy > -Infinity) sp.position.y = hy + 0.02;
    }
    for (const pos of dynamicSpawns) {
      const hy = spatial.raycastHighestFloorY(
        pos.x,
        pos.y + 3.0,
        pos.z,
        8.0,
        pos.y + 3.0
      );
      if (hy > -Infinity) pos.y = hy + 0.02;
    }
  }

function createWindowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 10; y < 120; y += 28) {
    for (let x = 10; x < 120; x += 28) {
      ctx.fillStyle = (x + y) % 56 === 0 ? '#fef08a' : '#0f172a';
      ctx.fillRect(x, y, 16, 18);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function buildExteriorArchitecture(
  map: MapConfig,
  bounds: MapConfig['bounds']
): THREE.Group {
  const ext = new THREE.Group();

  const winTex = createWindowTexture();
  const isDust = map.id === 'dust';
  const isTerminal = map.id === 'terminal';

  const bldgMat = new THREE.MeshLambertMaterial({
    color: isDust ? 0xd6b88d : isTerminal ? 0x475569 : 0x94a3b8,
    map: winTex,
  });
  const trimMat = new THREE.MeshLambertMaterial({
    color: isDust ? 0xa16207 : isTerminal ? 0x1e293b : 0x475569,
  });
  const hillMat = new THREE.MeshLambertMaterial({
    color: isDust ? 0xc29b68 : isTerminal ? 0x334155 : 0x64748b,
  });

  const bldgGeos: THREE.BufferGeometry[] = [];
  const roofGeos: THREE.BufferGeometry[] = [];
  const hillGeos: THREE.BufferGeometry[] = [];
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3(1, 1, 1);
  const euler = new THREE.Euler();

  // Distant ground skirt so horizon never shows void
  const skirtGeo = new THREE.RingGeometry(
    Math.max(Math.abs(bounds.maxX), Math.abs(bounds.maxZ)) + 2,
    165,
    32
  );
  euler.set(-Math.PI / 2, 0, 0);
  q.setFromEuler(euler);
  pos.set(0, -0.2, 0);
  m4.compose(pos, q, scl);
  skirtGeo.applyMatrix4(m4);
  hillGeos.push(skirtGeo);

  // Perimeter multi-story buildings & watchtowers outside playable area
  const rx = Math.max(Math.abs(bounds.minX), Math.abs(bounds.maxX)) + 14;
  const rz = Math.max(Math.abs(bounds.minZ), Math.abs(bounds.maxZ)) + 14;
  const count = 16;

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const distScale = 1 + (i % 3) * 0.22;
    const x = Math.cos(a) * rx * distScale;
    const z = Math.sin(a) * rz * distScale;
    const w = 10 + (i % 4) * 4;
    const d = 10 + ((i + 2) % 3) * 4;
    const h = 12 + (i % 5) * 5;

    euler.set(0, -a, 0);
    q.setFromEuler(euler);

    const bGeo = new THREE.BoxGeometry(w, h, d);
    pos.set(x, h * 0.5 - 0.5, z);
    m4.compose(pos, q, scl);
    bGeo.applyMatrix4(m4);
    bldgGeos.push(bGeo);

    const rGeo = new THREE.BoxGeometry(w + 0.8, 0.9, d + 0.8);
    pos.set(x, h - 0.2, z);
    m4.compose(pos, q, scl);
    rGeo.applyMatrix4(m4);
    roofGeos.push(rGeo);

    if (i % 3 === 0) {
      const hGeo = new THREE.ConeGeometry(18 + (i % 3) * 6, 14 + (i % 4) * 4, 6);
      euler.set(0, 0, 0);
      q.setFromEuler(euler);
      pos.set(x * 1.35, 6, z * 1.35);
      m4.compose(pos, q, scl);
      hGeo.applyMatrix4(m4);
      hillGeos.push(hGeo);
    }
  }

  const mergedBldg = mergeGeometries(bldgGeos, false);
  bldgGeos.forEach((g) => g.dispose());
  if (mergedBldg) {
    const m = new THREE.Mesh(mergedBldg, bldgMat);
    m.castShadow = false;
    m.receiveShadow = false;
    ext.add(m);
  }

  const mergedRoof = mergeGeometries(roofGeos, false);
  roofGeos.forEach((g) => g.dispose());
  if (mergedRoof) {
    const m = new THREE.Mesh(mergedRoof, trimMat);
    m.castShadow = false;
    m.receiveShadow = false;
    ext.add(m);
  }

  const mergedHill = mergeGeometries(hillGeos, false);
  hillGeos.forEach((g) => g.dispose());
  if (mergedHill) {
    const m = new THREE.Mesh(mergedHill, hillMat);
    m.castShadow = false;
    m.receiveShadow = false;
    ext.add(m);
  }

  return ext;
}

  const bounds = Number.isFinite(minX)
    ? {
        minX: Math.floor(minX),
        maxX: Math.ceil(maxX),
        minZ: Math.floor(minZ),
        maxZ: Math.ceil(maxZ),
        maxY: Math.ceil(maxY),
      }
    : { ...map.bounds };

  group.add(buildExteriorArchitecture(map, bounds));
  group.add(skyDome);
  group.add(cloudGroup);
  onProgress?.(85, 'Подготовка карты...');
  return {
    group,
    colliders,
    colMeshes,
    rampMeshes,
    spawns: spawns.length > 0 ? spawns : map.spawns,
    dynamicSpawns,
    bombSites: bombSites.length > 0 ? bombSites : map.bombSites,
    bounds,
    skyDome,
    cloudGroup,
  };
}
