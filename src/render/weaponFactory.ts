import * as THREE from 'three';
import { getCharacterSkinConfig } from '../config/skins';
import { WeaponId } from '../core/types';
import { assets } from './assetLoader';
import { createWeaponSkinTexture } from './textures';

let woodTexCache: THREE.CanvasTexture | null = null;
let steelTexCache: THREE.CanvasTexture | null = null;
let zombieSkinTexCache: THREE.CanvasTexture | null = null;

function getWoodTexture(): THREE.CanvasTexture {
  if (woodTexCache) return woodTexCache;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#7c3f1d';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(50,20,5,0.22)' : 'rgba(180,105,50,0.14)';
    ctx.fillRect(0, y, 128, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  woodTexCache = tex;
  return tex;
}

function getSteelTexture(): THREE.CanvasTexture {
  if (steelTexCache) return steelTexCache;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#27303f';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 200; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect((i * 19) % 128, (i * 7) % 128, 12, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  steelTexCache = tex;
  return tex;
}

export function getZombieSkinTexture(): THREE.CanvasTexture {
  if (zombieSkinTexCache) return zombieSkinTexCache;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#6b8361';
  ctx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 65; i++) {
    ctx.fillStyle = i % 3 === 0 ? 'rgba(60, 80, 50, 0.45)' : 'rgba(120, 40, 40, 0.25)';
    ctx.fillRect((i * 23) % 116, (i * 37) % 116, 10 + (i % 8), 8 + (i % 6));
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  zombieSkinTexCache = tex;
  return tex;
}

export function disposeWeaponModel(root: THREE.Object3D, sharedSkinMat?: THREE.Material): void {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (mat && mat !== sharedSkinMat) {
          mat.dispose();
        }
      }
    }
  });
}

function addPart(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

/**
 * Unified weapon model factory used for BOTH 1st-person viewmodel and 3rd-person world characters.
 */
export function createWeaponModel(
  weaponId: WeaponId,
  isViewmodel: boolean,
  skinMat?: THREE.Material,
  characterSkinId = 'ct_swat'
): THREE.Group {
  const g = new THREE.Group();
  const metalNormal = assets.loadTexture('./assets/textures/metal/normal.jpg', false, 4);
  const metalRough = assets.loadTexture('./assets/textures/metal/roughness.jpg', false, 4);

  const primaryMat =
    skinMat ??
    new THREE.MeshStandardMaterial({
      map: createWeaponSkinTexture('standard'),
      normalMap: metalNormal,
      roughnessMap: metalRough,
      metalness: 0.6,
      roughness: 0.38,
    });

  const steelMat = new THREE.MeshStandardMaterial({
    map: getSteelTexture(),
    normalMap: metalNormal,
    metalness: 0.72,
    roughness: 0.34,
  });
  const polymerMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    metalness: 0.15,
    roughness: 0.85,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: getWoodTexture(),
    metalness: 0.05,
    roughness: 0.78,
  });
  const accentGold = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    metalness: 0.6,
    roughness: 0.3,
  });

  let muzzleZ = -0.35;
  let muzzleY = 0.02;

  if (weaponId === 'pistol') {
    addPart(g, 0.04, 0.042, 0.22, primaryMat, 0, 0.025, -0.02); // Slide
    addPart(g, 0.036, 0.024, 0.19, polymerMat, 0, -0.005, -0.01); // Frame
    addPart(g, 0.034, 0.11, 0.05, polymerMat, 0, -0.065, 0.055, 0.22); // Grip
    addPart(g, 0.018, 0.018, 0.09, steelMat, 0, 0.025, -0.15); // Barrel/suppressor tip
    addPart(g, 0.008, 0.012, 0.01, accentGold, 0, 0.05, -0.11); // Front sight
    addPart(g, 0.018, 0.012, 0.01, steelMat, 0, 0.05, 0.08); // Rear sight
    muzzleZ = -0.21;
  } else if (weaponId === 'revolver') {
    addPart(g, 0.038, 0.045, 0.14, primaryMat, 0, 0.015, 0.01); // Frame
    addPart(g, 0.048, 0.048, 0.06, steelMat, 0, 0.02, 0.0); // Cylinder
    addPart(g, 0.03, 0.042, 0.18, steelMat, 0, 0.025, -0.13); // Heavy barrel
    addPart(g, 0.034, 0.115, 0.048, woodMat, 0, -0.065, 0.06, 0.28); // Wood grip
    addPart(g, 0.008, 0.014, 0.012, accentGold, 0, 0.052, -0.2); // Sight
    muzzleZ = -0.24;
  } else if (weaponId === 'smg') {
    addPart(g, 0.052, 0.065, 0.28, primaryMat, 0, 0.015, 0); // Receiver
    addPart(g, 0.036, 0.036, 0.16, steelMat, 0, 0.02, -0.2); // Suppressor
    addPart(g, 0.034, 0.13, 0.042, polymerMat, 0, -0.07, -0.06, -0.12); // Fore mag
    addPart(g, 0.036, 0.105, 0.046, polymerMat, 0, -0.065, 0.07, 0.18); // Grip
    addPart(g, 0.028, 0.028, 0.06, steelMat, 0, 0.06, -0.02); // Red dot optic
    addPart(g, 0.03, 0.04, 0.14, polymerMat, 0, 0.01, 0.18); // Stock
    muzzleZ = -0.3;
  } else if (weaponId === 'shotgun') {
    addPart(g, 0.056, 0.065, 0.24, primaryMat, 0, 0.01, 0.04); // Receiver
    addPart(g, 0.026, 0.026, 0.44, steelMat, 0, 0.032, -0.26); // Barrel
    addPart(g, 0.024, 0.024, 0.36, steelMat, 0, 0.004, -0.22); // Tube mag
    addPart(g, 0.044, 0.044, 0.15, woodMat, 0, -0.002, -0.18); // Pump
    addPart(g, 0.042, 0.09, 0.22, woodMat, 0, -0.025, 0.22, 0.16); // Stock
    muzzleZ = -0.5;
  } else if (weaponId === 'assault_rifle') {
    addPart(g, 0.056, 0.072, 0.34, primaryMat, 0, 0.01, 0.02); // Receiver
    addPart(g, 0.046, 0.052, 0.18, woodMat, 0, 0.005, -0.22); // Wood handguard
    addPart(g, 0.024, 0.024, 0.24, steelMat, 0, 0.026, -0.34); // Barrel
    addPart(g, 0.032, 0.032, 0.05, steelMat, 0, 0.026, -0.45); // Muzzle brake
    addPart(g, 0.036, 0.15, 0.056, polymerMat, 0, -0.09, -0.07, -0.24); // Curved mag
    addPart(g, 0.036, 0.105, 0.048, woodMat, 0, -0.07, 0.08, 0.22); // Grip
    addPart(g, 0.042, 0.082, 0.22, woodMat, 0, -0.01, 0.26); // Stock
    addPart(g, 0.01, 0.022, 0.014, steelMat, 0, 0.048, -0.4); // Front sight
    addPart(g, 0.024, 0.018, 0.02, steelMat, 0, 0.052, 0.06); // Rear sight
    muzzleZ = -0.48;
  } else if (weaponId === 'heavy_rifle') {
    addPart(g, 0.058, 0.076, 0.36, primaryMat, 0, 0.01, 0.02); // Upper/Lower
    addPart(g, 0.05, 0.056, 0.24, steelMat, 0, 0.015, -0.24); // Quad rail
    addPart(g, 0.034, 0.034, 0.16, polymerMat, 0, 0.02, -0.42); // Suppressor
    addPart(g, 0.036, 0.145, 0.056, steelMat, 0, -0.085, -0.06, -0.08); // Mag
    addPart(g, 0.036, 0.105, 0.048, polymerMat, 0, -0.07, 0.09, 0.22); // Grip
    addPart(g, 0.038, 0.042, 0.09, steelMat, 0, 0.068, 0.0); // Holo sight
    addPart(g, 0.044, 0.082, 0.22, polymerMat, 0, 0.0, 0.27); // Tactical stock
    muzzleZ = -0.52;
  } else if (weaponId === 'sniper_rifle') {
    addPart(g, 0.058, 0.078, 0.36, primaryMat, 0, 0.005, 0.04); // Chassis
    addPart(g, 0.026, 0.026, 0.48, steelMat, 0, 0.028, -0.34); // Long barrel
    addPart(g, 0.04, 0.036, 0.07, steelMat, 0, 0.028, -0.58); // Muzzle brake
    addPart(g, 0.044, 0.044, 0.24, polymerMat, 0, 0.078, -0.02); // Scope body
    addPart(g, 0.052, 0.052, 0.05, steelMat, 0, 0.078, -0.14); // Scope bell
    addPart(g, 0.038, 0.09, 0.06, steelMat, 0, -0.065, -0.04); // Box mag
    addPart(g, 0.042, 0.088, 0.24, primaryMat, 0, -0.01, 0.28); // Thumbhole stock
    muzzleZ = -0.64;
  } else if (weaponId === 'knife') {
    addPart(g, 0.024, 0.034, 0.12, polymerMat, 0, -0.01, 0.05); // Handle
    addPart(g, 0.045, 0.045, 0.015, steelMat, 0, 0.0, -0.02); // Guard
    addPart(g, 0.01, 0.036, 0.18, steelMat, 0, 0.01, -0.12); // Tanto blade
    muzzleZ = -0.22;
  } else if (weaponId === 'c4') {
    addPart(g, 0.18, 0.09, 0.13, new THREE.MeshStandardMaterial({ color: 0x65a30d, roughness: 0.8 }), 0, 0, 0);
    addPart(g, 0.08, 0.015, 0.06, polymerMat, -0.03, 0.05, 0.01); // Keypad
    addPart(g, 0.025, 0.015, 0.025, new THREE.MeshBasicMaterial({ color: 0xef4444 }), 0.05, 0.05, -0.02); // LED
    muzzleZ = -0.15;
  } else if (weaponId === 'zombie_claw') {
    const zSkinMat = new THREE.MeshStandardMaterial({
      map: getZombieSkinTexture(),
      roughness: 0.88,
    });
    const clawMat = new THREE.MeshStandardMaterial({
      color: 0xd6d3d1,
      roughness: 0.45,
      metalness: 0.25,
    });
    const buildHand = (side: -1 | 1) => {
      const hand = new THREE.Group();
      hand.name = side < 0 ? 'zombie_left_hand' : 'zombie_right_hand';
      hand.position.set(side * 0.2, -0.02, 0);
      addPart(hand, 0.085, 0.085, 0.26, zSkinMat, 0, 0, 0.04); // Forearm
      addPart(hand, 0.095, 0.06, 0.1, zSkinMat, 0, 0.005, -0.12); // Palm
      for (let c = -1; c <= 1; c++) {
        addPart(hand, 0.016, 0.018, 0.11, clawMat, c * 0.028, -0.01, -0.21, 0.28);
      }
      return hand;
    };
    g.add(buildHand(-1), buildHand(1));
    muzzleZ = -0.25;
  }

  // Compact glove tucked directly under the grip (no protruding side blocks)
  if (isViewmodel && weaponId !== 'zombie_claw' && weaponId !== 'c4') {
    const cCfg = getCharacterSkinConfig(characterSkinId);
    const gloveMat = new THREE.MeshStandardMaterial({
      color: cCfg.gloveHex,
      roughness: 0.82,
    });
    addPart(g, 0.048, 0.055, 0.068, gloveMat, 0, -0.072, 0.065);
  }

  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzlePoint';
  muzzle.position.set(0, muzzleY, muzzleZ);
  g.add(muzzle);

  return g;
}
