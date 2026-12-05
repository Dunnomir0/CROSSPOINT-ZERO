import * as THREE from 'three';
import { AABB, Vec3 } from '../core/types';
import { MapConfig, SpawnPoint } from '../maps/types';
import { assets } from './assetLoader';

function makeTiledBox(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  name: string,
  castShadow = true
): THREE.Mesh {
  const geom = new THREE.BoxGeometry(w, h, d);
  const uvScale = 0.35;
  const uvAttr = geom.attributes.uv as THREE.BufferAttribute;
  const normAttr = geom.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < uvAttr.count; i++) {
    const nx = Math.abs(normAttr.getX(i));
    const ny = Math.abs(normAttr.getY(i));
    const u = uvAttr.getX(i);
    const v = uvAttr.getY(i);
    if (nx > 0.5) uvAttr.setXY(i, u * d * uvScale, v * h * uvScale);
    else if (ny > 0.5) uvAttr.setXY(i, u * w * uvScale, v * d * uvScale);
    else uvAttr.setXY(i, u * w * uvScale, v * h * uvScale);
  }
  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  return mesh;
}

function makeRamp(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rotY: number,
  mat: THREE.Material,
  name: string
): THREE.Mesh {
  // Wedge ramp ascending along +Z from y=0 at -d/2 to y=h at +d/2
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0);
  shape.lineTo(d / 2, 0);
  shape.lineTo(d / 2, h);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: w,
    bevelEnabled: false,
  });
  // Extrude is along +Z in shape space; rotate so width is X, height is Y, length is Z
  geom.rotateY(Math.PI / 2);
  geom.translate(-w / 2, 0, 0);

  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createHelipadTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#eab308';
  ctx.font = 'bold 120px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', 128, 134);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface OutpostBuildResult {
  group: THREE.Group;
  colliders: AABB[];
  colMeshes: THREE.Mesh[];
  rampMeshes: THREE.Mesh[];
  spawns: SpawnPoint[];
  dynamicSpawns: Vec3[];
  bounds: MapConfig['bounds'];
}

export function buildOutpostMap(): OutpostBuildResult {
  const group = new THREE.Group();
  const colliders: AABB[] = [];
  const colMeshes: THREE.Mesh[] = [];
  const rampMeshes: THREE.Mesh[] = [];

  const pbr = (
    folder: 'asphalt' | 'brick' | 'concrete' | 'wood' | 'metal',
    tint: number,
    metalness = 0.08,
    roughness = 0.88
  ) =>
    new THREE.MeshStandardMaterial({
      color: tint,
      map: assets.loadTexture(`./assets/textures/${folder}/color.jpg`, true, 4),
      normalMap: assets.loadTexture(`./assets/textures/${folder}/normal.jpg`, false, 4),
      roughnessMap: assets.loadTexture(`./assets/textures/${folder}/roughness.jpg`, false, 4),
      metalness,
      roughness,
    });

  const asphaltMat = pbr('asphalt', 0x64748b, 0.06, 0.92);
  const concreteMat = pbr('concrete', 0x94a3b8, 0.05, 0.88);
  const brickMat = pbr('brick', 0xb45309, 0.04, 0.9);
  const rustMat = pbr('metal', 0x7c2d12, 0.52, 0.62);
  const steelMat = pbr('metal', 0x64748b, 0.65, 0.42);
  const woodMat = pbr('wood', 0xd6b08a, 0.04, 0.84);
  const containerBlue = pbr('metal', 0x1d4ed8, 0.45, 0.48);
  const bioMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x16a34a,
    emissiveIntensity: 0.75,
    roughness: 0.35,
    metalness: 0.25,
  });

  const addColBox = (
    w: number,
    h: number,
    d: number,
    cx: number,
    cy: number,
    cz: number,
    mat: THREE.Material,
    name: string,
    castShadow = true
  ) => {
    const m = makeTiledBox(w, h, d, cx, cy, cz, mat, `${name}-col`, castShadow);
    group.add(m);
    colMeshes.push(m);
    colliders.push({
      minX: cx - w / 2,
      minY: cy - h / 2,
      minZ: cz - d / 2,
      maxX: cx + w / 2,
      maxY: cy + h / 2,
      maxZ: cz + d / 2,
    });
  };

  // 1. 75x75m Ground + Perimeter Walls
  addColBox(75, 1.0, 75, 0, -0.5, 0, asphaltMat, 'Ground_Asphalt', false);
  addColBox(75, 4.5, 1.4, 0, 2.25, -37.5, brickMat, 'Wall_North');
  addColBox(75, 4.5, 1.4, 0, 2.25, 37.5, brickMat, 'Wall_South');
  addColBox(1.4, 4.5, 75, -37.5, 2.25, 0, brickMat, 'Wall_West');
  addColBox(1.4, 4.5, 75, 37.5, 2.25, 0, brickMat, 'Wall_East');

  // 2. Central Bunker (x: -7..7, z: -7..7) with 2 narrow doors + windows + roof parapet + narrow steel ramp
  // North & South walls with 2.6m doorway in center
  addColBox(5.7, 3.2, 0.8, -4.15, 1.6, -7, concreteMat, 'Bunker_N_L');
  addColBox(5.7, 3.2, 0.8, 4.15, 1.6, -7, concreteMat, 'Bunker_N_R');
  addColBox(2.6, 0.9, 0.8, 0, 2.75, -7, concreteMat, 'Bunker_N_Lint');

  addColBox(5.7, 3.2, 0.8, -4.15, 1.6, 7, concreteMat, 'Bunker_S_L');
  addColBox(5.7, 3.2, 0.8, 4.15, 1.6, 7, concreteMat, 'Bunker_S_R');
  addColBox(2.6, 0.9, 0.8, 0, 2.75, 7, concreteMat, 'Bunker_S_Lint');

  // East & West walls with windows (low sill 1.1m, top lintel 2.3..3.2m)
  addColBox(0.8, 1.1, 14, -7, 0.55, 0, concreteMat, 'Bunker_W_Sill');
  addColBox(0.8, 0.9, 14, -7, 2.75, 0, concreteMat, 'Bunker_W_Top');
  addColBox(0.8, 1.2, 4, -7, 1.7, -5, concreteMat, 'Bunker_W_Pillar1');
  addColBox(0.8, 1.2, 4, -7, 1.7, 5, concreteMat, 'Bunker_W_Pillar2');

  addColBox(0.8, 1.1, 14, 7, 0.55, 0, concreteMat, 'Bunker_E_Sill');
  addColBox(0.8, 0.9, 14, 7, 2.75, 0, concreteMat, 'Bunker_E_Top');
  addColBox(0.8, 1.2, 4, 7, 1.7, -5, concreteMat, 'Bunker_E_Pillar1');
  addColBox(0.8, 1.2, 4, 7, 1.7, 5, concreteMat, 'Bunker_E_Pillar2');

  // Bunker Roof + Parapets (gap on West z: -2..0.5 for steel ramp)
  addColBox(14.8, 0.4, 14.8, 0, 3.2, 0, concreteMat, 'Bunker_Roof');
  addColBox(14.8, 0.9, 0.5, 0, 3.85, -7.15, concreteMat, 'Bunker_Parapet_N');
  addColBox(14.8, 0.9, 0.5, 0, 3.85, 7.15, concreteMat, 'Bunker_Parapet_S');
  addColBox(0.5, 0.9, 14.8, 7.15, 3.85, 0, concreteMat, 'Bunker_Parapet_E');
  addColBox(0.5, 0.9, 5.2, -7.15, 3.85, -4.8, concreteMat, 'Bunker_Parapet_WL');
  addColBox(0.5, 0.9, 6.2, -7.15, 3.85, 4.2, concreteMat, 'Bunker_Parapet_WR');

  // Narrow steel ramp to Bunker Roof
  const bunkerRamp = makeRamp(2.2, 3.4, 7.2, -10.9, 0, -0.8, Math.PI / 2, steelMat, 'Bunker_Ramp-col');
  group.add(bunkerRamp);
  colMeshes.push(bunkerRamp);
  rampMeshes.push(bunkerRamp);

  // 3. Watchtower (NW: x -24..-18, z -24..-18) + ramp + parkour container
  addColBox(6, 0.4, 6, -21, 3.4, -21, steelMat, 'Watchtower_Deck');
  addColBox(0.5, 3.4, 0.5, -23.7, 1.7, -23.7, steelMat, 'Watchtower_Leg1');
  addColBox(0.5, 3.4, 0.5, -18.3, 1.7, -23.7, steelMat, 'Watchtower_Leg2');
  addColBox(0.5, 3.4, 0.5, -23.7, 1.7, -18.3, steelMat, 'Watchtower_Leg3');
  addColBox(0.5, 3.4, 0.5, -18.3, 1.7, -18.3, steelMat, 'Watchtower_Leg4');
  addColBox(6, 0.85, 0.3, -21, 4.0, -23.85, steelMat, 'Watchtower_Rail_N');
  addColBox(0.3, 0.85, 6, -23.85, 4.0, -21, steelMat, 'Watchtower_Rail_W');

  const towerRamp = makeRamp(2.4, 3.4, 7.0, -21, 0, -14.5, Math.PI, steelMat, 'Watchtower_Ramp-col');
  group.add(towerRamp);
  colMeshes.push(towerRamp);
  rampMeshes.push(towerRamp);

  // Adjacent parkour container & crates
  addColBox(6.2, 2.7, 2.6, -22, 1.35, -7.5, containerBlue, 'Parkour_Container');
  addColBox(1.6, 1.3, 1.6, -18, 0.65, -7.5, woodMat, 'Parkour_Crate');

  // 4. Quarantine Warehouse (NE: x 15..29, z -20..-6) with 2 entrances + crates + rusty roof
  addColBox(14, 3.6, 0.7, 22, 1.8, -20, brickMat, 'Warehouse_N');
  addColBox(5.2, 3.6, 0.7, 17.6, 1.8, -6, brickMat, 'Warehouse_S_L');
  addColBox(5.2, 3.6, 0.7, 26.4, 1.8, -6, brickMat, 'Warehouse_S_R');
  addColBox(3.6, 0.9, 0.7, 22, 3.15, -6, brickMat, 'Warehouse_S_Lint');
  addColBox(0.7, 3.6, 5.2, 15, 1.8, -17.4, brickMat, 'Warehouse_W_L');
  addColBox(0.7, 3.6, 5.2, 15, 1.8, -8.6, brickMat, 'Warehouse_W_R');
  addColBox(0.7, 0.9, 3.6, 15, 3.15, -13, brickMat, 'Warehouse_W_Lint');
  addColBox(0.7, 3.6, 14, 29, 1.8, -13, brickMat, 'Warehouse_E');
  addColBox(14.8, 0.35, 14.8, 22, 3.75, -13, rustMat, 'Warehouse_Roof');
  addColBox(2.0, 1.6, 2.0, 21, 0.8, -14, woodMat, 'Warehouse_Crate1');
  addColBox(1.8, 1.4, 1.8, 24.5, 0.7, -11, woodMat, 'Warehouse_Crate2');

  // 5. Southern Checkpoint & Helipad Zone
  addColBox(4.5, 1.25, 0.8, -12, 0.625, 19, concreteMat, 'Checkpoint_Barrier1');
  addColBox(4.5, 1.25, 0.8, -4, 0.625, 23, concreteMat, 'Checkpoint_Barrier2');
  addColBox(3.6, 1.2, 0.7, -16, 0.6, 25, woodMat, 'Checkpoint_Barricade');
  addColBox(6.2, 2.7, 2.6, 4, 1.35, 22, rustMat, 'Checkpoint_Container');

  // Visual Helipad (no -col)
  const helipad = new THREE.Mesh(
    new THREE.PlaneGeometry(11, 11),
    new THREE.MeshStandardMaterial({
      map: createHelipadTex(),
      roughness: 0.85,
    })
  );
  helipad.name = 'Helipad_Marking';
  helipad.rotation.x = -Math.PI / 2;
  helipad.position.set(19, 0.03, 21);
  helipad.receiveShadow = true;
  group.add(helipad);

  // Glowing green bio-barrels around quarantine zone
  const barrelPositions: Array<[number, number]> = [
    [-9.5, -9.5],
    [10, 9.5],
    [13, -10],
    [-19, 17],
    [13, 25],
    [25, 14],
  ];
  for (let i = 0; i < barrelPositions.length; i++) {
    const [bx, bz] = barrelPositions[i];
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.25, 12), bioMat);
    barrel.name = `BioBarrel_${i}-col`;
    barrel.position.set(bx, 0.625, bz);
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    group.add(barrel);
    colMeshes.push(barrel);
    colliders.push({
      minX: bx - 0.45,
      minY: 0,
      minZ: bz - 0.45,
      maxX: bx + 0.45,
      maxY: 1.25,
      maxZ: bz + 0.45,
    });
  }

  // Spawns: Survivors in center/bunker, Zombies on outer perimeter
  const spawns: SpawnPoint[] = [
    { team: 'blue', position: { x: 0, y: 0.05, z: 0 }, yaw: 0 },
    { team: 'blue', position: { x: -2.5, y: 0.05, z: 2.5 }, yaw: 0.4 },
    { team: 'blue', position: { x: 2.5, y: 0.05, z: -2.5 }, yaw: -2.5 },
    { team: 'blue', position: { x: 0, y: 3.45, z: 0 }, yaw: 0 },
    { team: 'blue', position: { x: -2, y: 3.45, z: -2 }, yaw: 0.8 },
    { team: 'red', position: { x: -32, y: 0.05, z: -32 }, yaw: -2.3 },
    { team: 'red', position: { x: 32, y: 0.05, z: -32 }, yaw: 2.3 },
    { team: 'red', position: { x: -32, y: 0.05, z: 32 }, yaw: -0.8 },
    { team: 'red', position: { x: 32, y: 0.05, z: 32 }, yaw: 0.8 },
    { team: 'red', position: { x: 0, y: 0.05, z: 32 }, yaw: 0 },
    { team: 'red', position: { x: 0, y: 0.05, z: -32 }, yaw: Math.PI },
  ];

  const dynamicSpawns: Vec3[] = [
    { x: -16, y: 0.05, z: 12 },
    { x: 16, y: 0.05, z: 12 },
    { x: 22, y: 0.05, z: -13 },
    { x: -21, y: 3.65, z: -21 },
  ];

  return {
    group,
    colliders,
    colMeshes,
    rampMeshes,
    spawns,
    dynamicSpawns,
    bounds: { minX: -38, maxX: 38, minZ: -38, maxZ: 38, maxY: 16 },
  };
}
