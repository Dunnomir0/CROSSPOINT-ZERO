import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  CharacterSkinId,
  getCharacterSkinConfig,
} from '../config/skins';
import { PlayerState, WeaponId } from '../core/types';
import {
  createWeaponModel,
  disposeWeaponModel,
  getZombieSkinTexture,
} from './weaponFactory';

export interface ArticulatedRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  weaponMount: THREE.Group;
  blobShadow: THREE.Mesh;
  currentWeapon: WeaponId | null;
  skinId: CharacterSkinId;
}

const BLOB_SHADOW_GEO = new THREE.CircleGeometry(0.42, 10);
BLOB_SHADOW_GEO.rotateX(-Math.PI / 2);
const BLOB_SHADOW_MAT = new THREE.MeshBasicMaterial({
  color: 0x000000,
  transparent: true,
  opacity: 0.34,
  depthWrite: false,
});
const VERTEX_COLOR_MAT = new THREE.MeshLambertMaterial({
  vertexColors: true,
});

interface ColoredBoxSpec {
  w: number;
  h: number;
  d: number;
  x: number;
  y: number;
  z: number;
  color: number;
}

function mergeColoredBoxes(
  parts: ColoredBoxSpec[],
  castShadow = true
): THREE.Mesh {
  const geos: THREE.BufferGeometry[] = [];
  const tmpColor = new THREE.Color();
  for (const p of parts) {
    const g = new THREE.BoxGeometry(p.w, p.h, p.d);
    g.translate(p.x, p.y, p.z);
    tmpColor.setHex(p.color);
    const count = g.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  const mesh = new THREE.Mesh(merged!, VERTEX_COLOR_MAT);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = false;
  return mesh;
}

const texCache = new Map<string, THREE.CanvasTexture>();

function getPixelCamoTex(
  key: string,
  base: string,
  c1: string,
  c2: string
): THREE.CanvasTexture {
  const existing = texCache.get(key);
  if (existing) return existing;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 48; i++) {
    ctx.fillStyle = i % 2 === 0 ? c1 : c2;
    ctx.fillRect((i * 17) % 56, (i * 29) % 56, 8 + (i % 6), 6 + (i % 5));
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  texCache.set(key, tex);
  return tex;
}

function getSkullMaskTex(): THREE.CanvasTexture {
  const existing = texCache.get('skull_mask');
  if (existing) return existing;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, 0, 64, 64);
  // White skull jaw/teeth print
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(16, 32, 32, 18);
  ctx.fillStyle = '#18181b';
  for (let x = 20; x <= 40; x += 6) {
    ctx.fillRect(x, 36, 3, 12);
  }
  ctx.fillRect(22, 24, 8, 6);
  ctx.fillRect(34, 24, 8, 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  texCache.set('skull_mask', tex);
  return tex;
}

function makePart(
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildCharacterRig(skinId: CharacterSkinId): ArticulatedRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const isZombie = skinId === 'zombie';
  const cfg = getCharacterSkinConfig(skinId);

  let uniformMat: THREE.MeshStandardMaterial;
  let pantsMat: THREE.MeshStandardMaterial;
  if (skinId === 't_rebel') {
    uniformMat = new THREE.MeshStandardMaterial({
      map: getPixelCamoTex('t_rebel_2', '#4b3621', '#3b2b1a', '#5c4033'),
      roughness: 0.85,
    });
    pantsMat = uniformMat;
  } else if (skinId === 'ct_swat') {
    uniformMat = new THREE.MeshStandardMaterial({
      map: getPixelCamoTex('ct_swat_2', '#1e3a8a', '#172554', '#1e40af'),
      roughness: 0.8,
    });
    pantsMat = uniformMat;
  } else if (skinId === 't_flame') {
    uniformMat = new THREE.MeshStandardMaterial({
      color: cfg.uniformHex,
      roughness: 0.82,
    });
    pantsMat = new THREE.MeshStandardMaterial({
      color: 0x18181b,
      roughness: 0.85,
    });
  } else if (isZombie) {
    uniformMat = new THREE.MeshStandardMaterial({
      map: getPixelCamoTex('zombie_clothes', '#334155', '#1e293b', '#7f1d1d'),
      roughness: 0.92,
    });
    pantsMat = uniformMat;
  } else {
    uniformMat = new THREE.MeshStandardMaterial({
      color: cfg.uniformHex,
      roughness: 0.82,
    });
    pantsMat = uniformMat;
  }

  const skinMat = new THREE.MeshStandardMaterial(
    isZombie
      ? { map: getZombieSkinTexture(), roughness: 0.9 }
      : { color: 0xe2b18d, roughness: 0.85 }
  );
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.85,
  });

  // Torso + tactical rig + team shoulder/chest/belt contrast stripes
  bodyGroup.add(makePart(0.48, 0.62, 0.28, uniformMat, 0, 1.07, 0));
  if (!isZombie) {
    const vestColor = cfg.vestHex;
    const accentColor = cfg.accentHex;
    bodyGroup.add(
      mergeColoredBoxes([
        { w: 0.51, h: 0.44, d: 0.32, x: 0, y: 1.1, z: 0, color: vestColor },
        { w: 0.52, h: 0.08, d: 0.33, x: 0, y: 0.82, z: 0, color: accentColor },
        { w: 0.32, h: 0.07, d: 0.04, x: 0, y: 1.18, z: -0.17, color: accentColor },
      ])
    );
  }

  // Head
  const head = new THREE.Group();
  head.position.set(0, 1.38, 0);
  bodyGroup.add(head);

  if (isZombie) {
    head.add(makePart(0.36, 0.36, 0.36, skinMat, 0, 0.18, 0));
    head.add(
      mergeColoredBoxes(
        [
          { w: 0.08, h: 0.045, d: 0.03, x: -0.09, y: 0.21, z: -0.185, color: 0xa3e635 },
          { w: 0.08, h: 0.045, d: 0.03, x: 0.09, y: 0.21, z: -0.185, color: 0xa3e635 },
        ],
        false
      )
    );
  } else if (skinId.startsWith('ct_')) {
    const helmColor =
      skinId === 'ct_arctic' ? 0x2563eb : skinId === 'ct_cyber' ? 0x1d4ed8 : 0x1e40af;
    const visorColor = skinId === 'ct_cyber' ? 0x22d3ee : 0x38bdf8;
    head.add(
      mergeColoredBoxes([
        { w: 0.34, h: 0.34, d: 0.34, x: 0, y: 0.17, z: 0, color: 0x18181b },
        { w: 0.24, h: 0.08, d: 0.03, x: 0, y: 0.19, z: -0.17, color: 0xe2b18d },
        { w: 0.4, h: 0.21, d: 0.41, x: 0, y: 0.29, z: 0, color: helmColor },
        { w: 0.3, h: 0.075, d: 0.05, x: 0, y: 0.21, z: -0.185, color: visorColor },
      ])
    );
  } else {
    // T skins: all warm red/orange/burgundy contrast
    if (skinId === 't_flame') {
      const maskMat = new THREE.MeshStandardMaterial({
        map: getSkullMaskTex(),
        roughness: 0.85,
      });
      head.add(makePart(0.35, 0.34, 0.35, maskMat, 0, 0.17, 0));
      head.add(
        mergeColoredBoxes([
          { w: 0.39, h: 0.16, d: 0.39, x: 0, y: 0.3, z: 0, color: 0xdc2626 },
        ])
      );
    } else if (skinId === 't_raider') {
      head.add(
        mergeColoredBoxes([
          { w: 0.34, h: 0.34, d: 0.34, x: 0, y: 0.17, z: 0, color: 0xe2b18d },
          { w: 0.39, h: 0.16, d: 0.39, x: 0, y: 0.08, z: 0, color: 0xdc2626 },
          { w: 0.39, h: 0.15, d: 0.39, x: 0, y: 0.31, z: 0, color: 0xdc2626 },
        ])
      );
    } else {
      // t_rebel: black balaclava + wide bright red headband
      head.add(
        mergeColoredBoxes([
          { w: 0.34, h: 0.34, d: 0.34, x: 0, y: 0.17, z: 0, color: 0x18181b },
          { w: 0.24, h: 0.075, d: 0.03, x: 0, y: 0.19, z: -0.17, color: 0xe2b18d },
          { w: 0.38, h: 0.1, d: 0.38, x: 0, y: 0.28, z: 0, color: 0xdc2626 },
          { w: 0.07, h: 0.16, d: 0.05, x: 0.16, y: 0.24, z: 0.2, color: 0xdc2626 },
        ])
      );
    }
  }

  // Arms + shoulder team patches
  const buildArm = (xOff: number): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(xOff, 1.32, 0);
    if (uniformMat.map || isZombie) {
      arm.add(makePart(0.16, 0.42, 0.16, uniformMat, 0, -0.18, 0));
      if (isZombie) {
        arm.add(makePart(0.15, 0.18, 0.15, skinMat, 0, -0.46, 0));
      } else {
        arm.add(
          mergeColoredBoxes(
            [
              { w: 0.18, h: 0.12, d: 0.18, x: 0, y: -0.05, z: 0, color: cfg.accentHex },
              { w: 0.15, h: 0.18, d: 0.15, x: 0, y: -0.46, z: 0, color: 0x18181b },
            ],
            false
          )
        );
      }
    } else {
      arm.add(
        mergeColoredBoxes(
          [
            { w: 0.16, h: 0.42, d: 0.16, x: 0, y: -0.18, z: 0, color: cfg.uniformHex },
            { w: 0.18, h: 0.12, d: 0.18, x: 0, y: -0.05, z: 0, color: cfg.accentHex },
            { w: 0.15, h: 0.18, d: 0.15, x: 0, y: -0.46, z: 0, color: 0x18181b },
          ],
          false
        )
      );
    }
    bodyGroup.add(arm);
    return arm;
  };

  const leftArm = buildArm(-0.33);
  const rightArm = buildArm(0.33);

  const weaponMount = new THREE.Group();
  weaponMount.position.set(0, -0.5, -0.14);
  weaponMount.rotation.set(-Math.PI / 2, 0, 0);
  rightArm.add(weaponMount);

  // Legs with knee joints
  const buildLeg = (xOff: number) => {
    const hip = new THREE.Group();
    hip.position.set(xOff, 0.76, 0);
    hip.add(makePart(0.2, 0.38, 0.22, pantsMat, 0, -0.19, 0));
    const knee = new THREE.Group();
    knee.position.set(0, -0.38, 0);
    if (pantsMat.map) {
      knee.add(makePart(0.18, 0.32, 0.2, pantsMat, 0, -0.16, 0));
      knee.add(makePart(0.19, 0.1, 0.24, darkMat, 0, -0.33, -0.02));
    } else {
      const pantsColor = skinId === 't_flame' ? 0x18181b : cfg.uniformHex;
      knee.add(
        mergeColoredBoxes(
          [
            { w: 0.18, h: 0.32, d: 0.2, x: 0, y: -0.16, z: 0, color: pantsColor },
            { w: 0.19, h: 0.1, d: 0.24, x: 0, y: -0.33, z: -0.02, color: 0x18181b },
          ],
          false
        )
      );
    }
    hip.add(knee);
    bodyGroup.add(hip);
    return { hip, knee };
  };

  const leftLeg = buildLeg(-0.13);
  const rightLeg = buildLeg(0.13);

  const blobShadow = new THREE.Mesh(BLOB_SHADOW_GEO, BLOB_SHADOW_MAT);
  blobShadow.position.y = 0.03;
  blobShadow.visible = false;
  root.add(blobShadow);

  return {
    root,
    bodyGroup,
    head,
    leftArm,
    rightArm,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    weaponMount,
    blobShadow,
    currentWeapon: null,
    skinId,
  };
}

export class CharacterRenderer {
  private rigs = new Map<string, ArticulatedRig>();
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  public sync(
    players: PlayerState[],
    localPlayerId: string,
    elapsedTime = 0,
    spectatedPlayerId?: string | null,
    showBlobShadows = false
  ): void {
    const activeIds = new Set<string>();

    for (const p of players) {
      if (p.id === localPlayerId || p.id === spectatedPlayerId) continue;
      activeIds.add(p.id);

      const desiredSkin = (
        p.team === 'zombie' ? 'zombie' : p.characterSkin ?? (p.team === 'red' ? 't_rebel' : 'ct_swat')
      ) as CharacterSkinId;

      let rig = this.rigs.get(p.id);
      if (!rig || rig.skinId !== desiredSkin) {
        if (rig) {
          this.scene.remove(rig.root);
          disposeWeaponModel(rig.root);
        }
        rig = buildCharacterRig(desiredSkin);
        this.rigs.set(p.id, rig);
        this.scene.add(rig.root);
      }

      const deathAge = elapsedTime - p.deathTime;
      const showCorpse = !p.alive && deathAge >= 0 && deathAge < 3.0;
      rig.root.visible = p.alive || showCorpse;
      if (!rig.root.visible) continue;

      rig.root.position.set(p.position.x, p.position.y, p.position.z);
      rig.root.rotation.y = p.yaw;
      rig.blobShadow.visible = showBlobShadows && p.alive;

      if (!p.alive) {
        const t = Math.min(1, deathAge / 0.35);
        rig.bodyGroup.rotation.x = -t * (Math.PI * 0.48);
        rig.bodyGroup.position.y = t * 0.15;
        continue;
      }

      rig.bodyGroup.rotation.x = p.crouching ? 0.14 : p.team === 'zombie' ? 0.12 : 0;
      rig.bodyGroup.position.y = p.crouching ? -0.34 : 0;
      rig.bodyGroup.scale.y = p.crouching ? 0.88 : 1.0;
      rig.head.rotation.x = p.pitch * 0.7 - (p.crouching ? 0.1 : 0);

      // Sync held 3D weapon via unified weaponFactory
      if (rig.currentWeapon !== p.activeWeapon) {
        while (rig.weaponMount.children.length > 0) {
          const old = rig.weaponMount.children[0];
          rig.weaponMount.remove(old);
          disposeWeaponModel(old);
        }
        if (p.activeWeapon !== 'zombie_claw') {
          const model = createWeaponModel(p.activeWeapon, false);
          rig.weaponMount.add(model);
        }
        rig.currentWeapon = p.activeWeapon;
      }

      const speed = Math.hypot(p.velocity.x, p.velocity.z);
      const isMoving = speed > 0.35 && p.grounded;
      const swing = isMoving ? Math.sin(p.walkPhase) * (p.crouching ? 0.45 : 0.7) : 0;

      const crouchHip = p.crouching ? -0.52 : 0;
      const crouchKnee = p.crouching ? 0.95 : 0;
      rig.leftHip.rotation.x = crouchHip + swing;
      rig.rightHip.rotation.x = crouchHip - swing;
      rig.leftKnee.rotation.x =
        crouchKnee + (isMoving ? Math.max(0, -Math.sin(p.walkPhase) * 0.55) : 0);
      rig.rightKnee.rotation.x =
        crouchKnee + (isMoving ? Math.max(0, Math.sin(p.walkPhase) * 0.55) : 0);

      const recoilAge = elapsedTime - p.lastFireTime;
      const recoilKick =
        recoilAge >= 0 && recoilAge < 0.15
          ? (1 - recoilAge / 0.15) * 0.25
          : 0;

      if (p.team === 'zombie') {
        rig.leftArm.rotation.x = Math.PI * 0.48 + swing * 0.2;
        rig.rightArm.rotation.x = Math.PI * 0.48 - swing * 0.2 + recoilKick;
        rig.bodyGroup.rotation.z = isMoving ? Math.sin(p.walkPhase) * 0.08 : 0;
      } else {
        rig.bodyGroup.rotation.z = 0;
        rig.leftArm.rotation.x = Math.PI * 0.36 + p.pitch * 0.5 + recoilKick;
        rig.rightArm.rotation.x = Math.PI * 0.42 + p.pitch * 0.5 + recoilKick;
        rig.leftArm.rotation.z = -0.28;
        rig.rightArm.rotation.z = 0.08;
      }
    }

    for (const [id, rig] of this.rigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(rig.root);
        disposeWeaponModel(rig.root);
        this.rigs.delete(id);
      }
    }
  }

  public dispose(): void {
    for (const rig of this.rigs.values()) {
      this.scene.remove(rig.root);
      disposeWeaponModel(rig.root);
    }
    this.rigs.clear();
  }
}
