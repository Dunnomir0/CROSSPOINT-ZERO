import { ControlMode, GameSettings, PlayerInput, WeaponId } from '../core/types';

export interface InputAdapter {
  readonly kind: 'desktop' | 'touch';
  setEnabled(enabled: boolean): void;
  applySettings(settings: GameSettings, isAiming?: boolean): void;
  setAvailableWeapons(weapons: WeaponId[]): void;
  pollInput(isAiming?: boolean): PlayerInput;
  dispose(): void;
}

export function createEmptyInput(): PlayerInput {
  return {
    moveForward: 0,
    moveRight: 0,
    lookDeltaX: 0,
    lookDeltaY: 0,
    jump: false,
    sprint: false,
    crouch: false,
    fire: false,
    aim: false,
    reload: false,
    interact: false,
    throwGrenade: false,
    switchWeapon: null,
  };
}

export function detectIsTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    ua
  );
  const isIPadOS =
    navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;

  if (isMobileUA || isIPadOS) return true;

  const hasFinePointer = window.matchMedia?.('(any-pointer: fine)').matches ?? false;
  if (hasFinePointer) return false;

  const hasCoarseOnly = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return hasCoarseOnly && navigator.maxTouchPoints > 0;
}

export function resolveControlMode(mode: ControlMode): 'desktop' | 'touch' {
  if (mode === 'desktop' || mode === 'touch') return mode;
  return detectIsTouchDevice() ? 'touch' : 'desktop';
}
