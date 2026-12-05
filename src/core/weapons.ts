import { GUN_GAME_CHAIN, WEAPONS } from '../config/weapons';
import { GameMode, PlayerState, Vec3, WeaponId, WeaponSlotState } from './types';

export const ALL_WEAPON_IDS: WeaponId[] = Object.keys(WEAPONS) as WeaponId[];

export function createInitialWeapons(): Record<WeaponId, WeaponSlotState> {
  const result = {} as Record<WeaponId, WeaponSlotState>;
  for (const id of ALL_WEAPON_IDS) {
    const cfg = WEAPONS[id];
    result[id] = {
      id,
      ammoInMag: cfg.magSize,
      reserveAmmo: cfg.reserveMax,
    };
  }
  return result;
}

export function getPlayerAvailableWeapons(
  player: PlayerState,
  mode: GameMode
): WeaponId[] {
  if (mode === 'zombie' && player.team === 'zombie') {
    return ['zombie_claw'];
  }
  if (mode === 'gungame') {
    const entry = GUN_GAME_CHAIN[Math.min(player.gunGameLevel, GUN_GAME_CHAIN.length - 1)];
    return [entry.weapon];
  }
  const list: WeaponId[] = [];
  if (player.primaryWeapon) list.push(player.primaryWeapon);
  list.push(player.secondaryWeapon);
  list.push('knife');
  if (player.hasBomb) list.push('c4');
  return list;
}

export function resetWeaponsAmmo(player: PlayerState): void {
  player.weapons = createInitialWeapons();
  player.fireCooldown = 0;
  player.reloading = false;
  player.reloadTimer = 0;
  player.switchTimer = 0;
  player.recoilPitch = 0;
  player.spreadBloom = 0;
}

export function startWeaponSwitch(player: PlayerState, nextWeapon: WeaponId): boolean {
  if (player.activeWeapon === nextWeapon) return false;
  player.activeWeapon = nextWeapon;
  player.reloading = false;
  player.reloadTimer = 0;
  player.switchTimer = WEAPONS[nextWeapon].switchTime;
  player.aiming = false;
  return true;
}

export function startReload(player: PlayerState): boolean {
  const cfg = WEAPONS[player.activeWeapon];
  if (cfg.isMelee || player.reloading || player.switchTimer > 0) return false;
  const slot = player.weapons[player.activeWeapon];
  if (slot.ammoInMag >= cfg.magSize || slot.reserveAmmo <= 0) return false;

  player.reloading = true;
  player.reloadTimer = cfg.reloadTime;
  player.aiming = false;
  return true;
}

export function finishReload(player: PlayerState): void {
  const cfg = WEAPONS[player.activeWeapon];
  const slot = player.weapons[player.activeWeapon];
  const needed = cfg.magSize - slot.ammoInMag;
  const toLoad = Math.min(needed, slot.reserveAmmo);
  slot.ammoInMag += toLoad;
  slot.reserveAmmo -= toLoad;
  player.reloading = false;
  player.reloadTimer = 0;
}

export function computeShotSpread(player: PlayerState): number {
  const cfg = WEAPONS[player.activeWeapon];
  const base = player.aiming ? cfg.aimSpread : cfg.baseSpread;
  const speed = Math.hypot(player.velocity.x, player.velocity.z);
  const moveFactor = Math.min(1, speed / 6.5);
  const crouchScale = player.crouching ? 0.65 : 1.0;
  const movePenalty =
    moveFactor * cfg.moveSpreadPenalty * (player.crouching ? 0.35 : 1);
  return (base + player.spreadBloom) * crouchScale + movePenalty;
}

export function applySpreadToDirection(dir: Vec3, spreadRad: number): Vec3 {
  if (spreadRad <= 1e-6) return dir;
  const angle = Math.random() * Math.PI * 2;
  const radius = Math.sqrt(Math.random()) * spreadRad;

  const up = Math.abs(dir.y) < 0.99 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  let rx = dir.y * up.z - dir.z * up.y;
  let ry = dir.z * up.x - dir.x * up.z;
  let rz = dir.x * up.y - dir.y * up.x;
  const rLen = Math.hypot(rx, ry, rz) || 1;
  rx /= rLen;
  ry /= rLen;
  rz /= rLen;

  const ux = ry * dir.z - rz * dir.y;
  const uy = rz * dir.x - rx * dir.z;
  const uz = rx * dir.y - ry * dir.x;

  const ox = Math.cos(angle) * radius;
  const oy = Math.sin(angle) * radius;

  const sx = dir.x + rx * ox + ux * oy;
  const sy = dir.y + ry * ox + uy * oy;
  const sz = dir.z + rz * ox + uz * oy;
  const len = Math.hypot(sx, sy, sz) || 1;

  return { x: sx / len, y: sy / len, z: sz / len };
}
