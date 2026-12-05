import * as THREE from 'three';
import { SkinId } from '../config/skins';
import { PlayerState, WeaponId } from '../core/types';
import { assets } from './assetLoader';
import { createWeaponSkinTexture } from './textures';
import { createWeaponModel, disposeWeaponModel } from './weaponFactory';

interface WeaponCalibration {
  hip: [number, number, number];
  ads: [number, number, number];
}

const CALIBRATION: Record<WeaponId, WeaponCalibration> = {
  pistol: { hip: [0.24, -0.21, -0.4], ads: [0.0, -0.095, -0.32] },
  revolver: { hip: [0.24, -0.21, -0.42], ads: [0.0, -0.105, -0.34] },
  smg: { hip: [0.25, -0.22, -0.42], ads: [0.0, -0.115, -0.33] },
  shotgun: { hip: [0.26, -0.23, -0.45], ads: [0.0, -0.105, -0.36] },
  assault_rifle: { hip: [0.25, -0.22, -0.44], ads: [0.0, -0.118, -0.34] },
  heavy_rifle: { hip: [0.25, -0.22, -0.44], ads: [0.0, -0.132, -0.34] },
  sniper_rifle: { hip: [0.26, -0.23, -0.46], ads: [0.0, -0.12, -0.36] },
  knife: { hip: [0.24, -0.22, -0.4], ads: [0.24, -0.22, -0.4] },
  zombie_claw: { hip: [0.0, -0.22, -0.38], ads: [0.0, -0.22, -0.38] },
  c4: { hip: [0.22, -0.22, -0.38], ads: [0.22, -0.22, -0.38] },
};

export class WeaponViewModel {
  public readonly container = new THREE.Group();
  private activeModel: THREE.Group | null = null;
  private skinMat: THREE.MeshStandardMaterial;
  private muzzleFlash: THREE.Mesh;
  private muzzleTimer = 0;
  private recoilOffset = 0;
  private meleeSwing = 0;
  private heavyClawSwing = 0;
  private adsBlend = 0;
  private currentWeapon: WeaponId = 'assault_rifle';
  private currentCharSkin = 'ct_swat';
  private baseSkinId: SkinId = 'standard';
  private activeAppliedSkin: SkinId = 'standard';
  private weaponSkins: Record<string, string> = {};

  constructor() {
    const metalNormal = assets.loadTexture('./assets/textures/metal/normal.jpg', false, 4);
    const metalRough = assets.loadTexture('./assets/textures/metal/roughness.jpg', false, 4);
    this.skinMat = new THREE.MeshStandardMaterial({
      map: createWeaponSkinTexture('standard'),
      normalMap: metalNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughnessMap: metalRough,
      metalness: 0.62,
      roughness: 0.38,
    });

    const flashGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    this.muzzleFlash = new THREE.Mesh(flashGeo, flashMat);
    this.muzzleFlash.visible = false;
    this.container.add(this.muzzleFlash);

    this.rebuildModel('assault_rifle', 'ct_swat');
  }

  private rebuildModel(weaponId: WeaponId, charSkinId: string): void {
    if (this.activeModel) {
      this.container.remove(this.activeModel);
      disposeWeaponModel(this.activeModel, this.skinMat);
      this.activeModel = null;
    }
    this.currentWeapon = weaponId;
    this.currentCharSkin = charSkinId;
    this.activeModel = createWeaponModel(weaponId, true, this.skinMat, charSkinId);
    this.container.add(this.activeModel);
  }

  public setSkin(skinId: SkinId, weaponSkins?: Record<string, string>): void {
    this.baseSkinId = skinId;
    if (weaponSkins) this.weaponSkins = { ...weaponSkins };
    const targetSkin = ((this.currentWeapon && this.weaponSkins[this.currentWeapon]) ||
      this.baseSkinId) as SkinId;
    this.applySkinTexture(targetSkin);
  }

  private applySkinTexture(skinId: SkinId): void {
    if (skinId === this.activeAppliedSkin && this.skinMat.map) return;
    this.activeAppliedSkin = skinId;
    const oldMap = this.skinMat.map;
    this.skinMat.map = createWeaponSkinTexture(skinId);
    this.skinMat.needsUpdate = true;
    oldMap?.dispose();
  }

  public triggerFire(weapon: WeaponId, isHeavyMelee = false): void {
    if (weapon === 'knife' || weapon === 'zombie_claw') {
      if (weapon === 'zombie_claw' && isHeavyMelee) {
        this.heavyClawSwing = 1.0;
      } else {
        this.meleeSwing = 1.0;
      }
      return;
    }
    if (weapon === 'c4') return;
    this.muzzleTimer = 0.05;
    this.recoilOffset = weapon === 'sniper_rifle' ? 0.1 : 0.055;
  }

  public update(player: PlayerState, dt: number, hideForScope: boolean): void {
    this.container.visible = !hideForScope && player.alive;
    if (!this.container.visible) return;

    const charSkin = player.characterSkin ?? 'ct_swat';
    if (
      player.activeWeapon !== this.currentWeapon ||
      charSkin !== this.currentCharSkin
    ) {
      this.recoilOffset = 0;
      this.meleeSwing = 0;
      this.heavyClawSwing = 0;
      this.muzzleTimer = 0;
      const wSkin = (this.weaponSkins[player.activeWeapon] || this.baseSkinId) as SkinId;
      this.applySkinTexture(wSkin);
      this.rebuildModel(player.activeWeapon, charSkin);
    }

    this.recoilOffset = Math.max(0, this.recoilOffset - dt * 0.45);
    this.meleeSwing = Math.max(0, this.meleeSwing - dt * 4.5);
    this.heavyClawSwing = Math.max(0, this.heavyClawSwing - dt * 3.0);

    const targetAds = player.aiming && player.activeWeapon !== 'zombie_claw' ? 1 : 0;
    this.adsBlend += (targetAds - this.adsBlend) * Math.min(1, dt * 16);

    const cal = CALIBRATION[player.activeWeapon];
    const hx = cal.hip[0] + (cal.ads[0] - cal.hip[0]) * this.adsBlend;
    const hy = cal.hip[1] + (cal.ads[1] - cal.hip[1]) * this.adsBlend;
    const hz = cal.hip[2] + (cal.ads[2] - cal.hip[2]) * this.adsBlend;

    const speed = Math.hypot(player.velocity.x, player.velocity.z);
    const bobAmp =
      (player.grounded && speed > 0.6 ? 0.01 : 0) * (1 - this.adsBlend * 0.78);
    const bobX = Math.cos(player.walkPhase * 0.5) * bobAmp;
    const bobY = Math.abs(Math.sin(player.walkPhase)) * bobAmp;

    const reloadDrop = player.reloading ? -0.18 : 0;
    const reloadTilt = player.reloading ? -0.45 : 0;
    const switchDrop = player.switchTimer > 0 ? -player.switchTimer * 0.55 : 0;

    let swingZ = 0;
    let swingRotX = 0;
    let swingRotY = 0;

    if (player.activeWeapon === 'zombie_claw' && this.activeModel) {
      const left = this.activeModel.getObjectByName('zombie_left_hand');
      const right = this.activeModel.getObjectByName('zombie_right_hand');
      if (this.heavyClawSwing > 0) {
        const s = Math.sin(this.heavyClawSwing * Math.PI);
        if (left) {
          left.rotation.set(-s * 0.9, -s * 0.4, -s * 0.35);
          left.position.z = -s * 0.22;
        }
        if (right) {
          right.rotation.set(-s * 0.9, s * 0.4, s * 0.35);
          right.position.z = -s * 0.22;
        }
      } else if (this.meleeSwing > 0) {
        const s = Math.sin(this.meleeSwing * Math.PI);
        if (right) {
          right.rotation.set(-s * 0.85, s * 0.55, s * 0.45);
          right.position.z = -s * 0.24;
        }
        if (left) {
          left.rotation.set(0, 0, 0);
          left.position.z = 0;
        }
      } else {
        if (left) {
          left.rotation.set(0, 0, 0);
          left.position.z = 0;
        }
        if (right) {
          right.rotation.set(0, 0, 0);
          right.position.z = 0;
        }
      }
    } else {
      swingZ = -Math.sin(this.meleeSwing * Math.PI) * 0.22;
      swingRotX = -Math.sin(this.meleeSwing * Math.PI) * 0.65;
      swingRotY = Math.sin(this.meleeSwing * Math.PI) * 0.45;
    }

    this.container.position.set(
      hx + bobX,
      hy - bobY + reloadDrop + switchDrop,
      hz + this.recoilOffset + swingZ
    );
    this.container.rotation.set(
      this.recoilOffset * 1.1 + reloadTilt + swingRotX,
      swingRotY,
      0
    );

    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      this.muzzleFlash.visible = true;
      const muzzleObj = this.activeModel?.getObjectByName('muzzlePoint');
      if (muzzleObj) {
        this.muzzleFlash.position.copy(muzzleObj.position);
      } else {
        this.muzzleFlash.position.set(0, 0.02, -0.35);
      }
      this.muzzleFlash.rotation.z += 0.7;
    } else {
      this.muzzleFlash.visible = false;
    }
  }
}
