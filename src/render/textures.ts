import * as THREE from 'three';
import { SkinId } from '../config/skins';
import { assets } from './assetLoader';

let corrugatedBumpCache: THREE.CanvasTexture | null = null;
let hazardTexCache: THREE.CanvasTexture | null = null;

function getCorrugatedBumpTexture(): THREE.CanvasTexture {
  if (corrugatedBumpCache) return corrugatedBumpCache;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  for (let x = 0; x < 512; x++) {
    const v = Math.round(128 + Math.sin((x / 512) * Math.PI * 24) * 110);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, 0, 1, 512);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0, 0, 512, 16);
  ctx.fillRect(0, 496, 512, 16);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  corrugatedBumpCache = tex;
  return tex;
}

function getHazardTexture(): THREE.CanvasTexture {
  if (hazardTexCache) return hazardTexCache;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = '#18181b';
  for (let i = -512; i < 1024; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 32, 0);
    ctx.lineTo(i - 480, 512);
    ctx.lineTo(i - 512, 512);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  hazardTexCache = tex;
  return tex;
}

/**
 * Enhances GLB map materials with detailed tiling PBR textures (color, normal/bump, roughness)
 * based on material name so walls, floors, crates, and containers look crisp and tactile.
 */
export function enhanceMapMaterial(
  orig: THREE.Material,
  anisotropy = 4
): THREE.MeshStandardMaterial {
  const std = orig as THREE.MeshStandardMaterial;
  const name = (orig.name || '').toLowerCase();
  const baseColor = std.color ? std.color.clone() : new THREE.Color(0xffffff);

  const applyPBR = (
    folder: 'asphalt' | 'brick' | 'concrete' | 'wood' | 'metal' | 'paving',
    tintHex: number | null,
    metalness: number,
    roughness: number,
    useTintBlend = true
  ): THREE.MeshStandardMaterial => {
    const base = `./assets/textures/${folder}`;
    const map = assets.loadTexture(`${base}/color.jpg`, true, anisotropy);
    const normalMap = assets.loadTexture(`${base}/normal.jpg`, false, anisotropy);
    const roughnessMap = assets.loadTexture(
      `${base}/roughness.jpg`,
      false,
      anisotropy
    );
    const color =
      tintHex !== null
        ? useTintBlend
          ? baseColor.clone().lerp(new THREE.Color(tintHex), 0.55)
          : new THREE.Color(tintHex)
        : baseColor;
    return new THREE.MeshStandardMaterial({
      name: orig.name,
      color,
      map,
      normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap,
      metalness,
      roughness,
    });
  };

  if (name.includes('hazard')) {
    return new THREE.MeshStandardMaterial({
      name: orig.name,
      map: getHazardTexture(),
      roughness: 0.6,
      metalness: 0.2,
    });
  }

  if (name.includes('site_marker') || name.includes('team_')) {
    return new THREE.MeshStandardMaterial({
      name: orig.name,
      color: baseColor,
      emissive: baseColor.clone().multiplyScalar(0.25),
      roughness: 0.5,
      metalness: 0.1,
    });
  }

  if (name.includes('container')) {
    const m = applyPBR('metal', null, 0.45, 0.46);
    m.bumpMap = getCorrugatedBumpTexture();
    m.bumpScale = 0.08;
    return m;
  }

  if (name.includes('wood') || name.includes('crate')) {
    return applyPBR('wood', 0xf3d5a5, 0.04, 0.84);
  }

  if (name.includes('brick')) {
    return applyPBR('brick', 0xffffff, 0.02, 0.92, false);
  }

  if (name.includes('asphalt')) {
    return applyPBR('asphalt', 0xcbd5e1, 0.05, 0.92);
  }

  if (
    name.includes('sand_floor') ||
    name.includes('sandstone') ||
    name.includes('stone_floor') ||
    name.includes('tunnel_stone') ||
    name.includes('terracotta')
  ) {
    const tint = name.includes('terracotta')
      ? 0xe08d6c
      : name.includes('tunnel')
        ? 0x94a3b8
        : 0xf3deb3;
    return applyPBR('paving', tint, 0.02, 0.9);
  }

  if (
    name.includes('concrete') ||
    name.includes('dock') ||
    name.includes('warehouse') ||
    name.includes('ramp')
  ) {
    return applyPBR('concrete', null, 0.05, 0.88);
  }

  if (name.includes('metal') || name.includes('steel')) {
    return applyPBR('metal', null, 0.58, 0.4);
  }

  return applyPBR('concrete', null, 0.05, 0.88);
}

export function createWeaponSkinTexture(skinId: SkinId): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const s = 64;

  const colors: Record<SkinId, [string, string]> = {
    standard: ['#334155', '#475569'],
    tactical_camo: ['#4d6b3c', '#2e3d24'],
    carbon: ['#18181b', '#27272a'],
    neon: ['#0f172a', '#06b6d4'],
    arctic: ['#e2e8f0', '#38bdf8'],
    red_gradient: ['#991b1b', '#f97316'],
    gold: ['#a16207', '#fef08a'],
    cyber_graffiti: ['#581c87', '#ec4899'],
  };

  const [c1, c2] = colors[skinId] ?? colors.standard;
  const grad = ctx.createLinearGradient(0, 0, s, s);
  grad.addColorStop(0, c1);
  grad.addColorStop(1, c2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
