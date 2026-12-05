import {
  AimMode,
  CrouchMode,
  GameSettings,
  PlayerInput,
  WeaponId,
} from '../core/types';
import { createEmptyInput, InputAdapter } from './types';

export class DesktopInput implements InputAdapter {
  public readonly kind = 'desktop' as const;
  private keys = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private mouseLeft = false;
  private mouseRight = false;
  private aimToggled = false;
  private crouchToggled = false;
  private availableWeapons: WeaponId[] = ['assault_rifle', 'pistol', 'knife'];
  private pendingWeapon: WeaponId | null = null;
  private currentWeaponIdx = 0;
  private reloadPressed = false;
  private grenadePressed = false;

  private sensitivity = 1.0;
  private adsMultiplier = 0.65;
  private invertY = false;
  private aimMode: AimMode = 'hold';
  private crouchMode: CrouchMode = 'hold';

  private enabled = false;
  private canvas: HTMLCanvasElement;
  private pointerLockFailed = false;
  private hasEverLocked = false;
  private isDraggingLook = false;
  private lastClientX = -1;
  private lastClientY = -1;

  private onPauseRequested?: () => void;
  private onScoreboardToggle?: (show: boolean) => void;
  private onBuyMenuToggle?: () => void;
  private onMapToggle?: () => void;
  private onSpectateStep?: (dir: -1 | 1) => void;
  private spectating = false;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks?: {
      onPauseRequested?: () => void;
      onScoreboardToggle?: (show: boolean) => void;
      onBuyMenuToggle?: () => void;
      onMapToggle?: () => void;
      onSpectateStep?: (dir: -1 | 1) => void;
    }
  ) {
    this.canvas = canvas;
    this.onPauseRequested = callbacks?.onPauseRequested;
    this.onScoreboardToggle = callbacks?.onScoreboardToggle;
    this.onBuyMenuToggle = callbacks?.onBuyMenuToggle;
    this.onMapToggle = callbacks?.onMapToggle;
    this.onSpectateStep = callbacks?.onSpectateStep;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('wheel', this.handleWheel, { passive: true });
    window.addEventListener('contextmenu', this.handleContextMenu);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('pointerlockerror', this.handlePointerLockError);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.canvas.style.cursor = enabled ? 'crosshair' : '';
    document.body.classList.toggle('desktop-playing', enabled);
    if (!enabled) {
      this.keys.clear();
      this.mouseLeft = false;
      this.mouseRight = false;
      this.aimToggled = false;
      this.crouchToggled = false;
      this.isDraggingLook = false;
      this.lastClientX = -1;
      this.lastClientY = -1;
      this.lookX = 0;
      this.lookY = 0;
      if (document.pointerLockElement === this.canvas) {
        document.exitPointerLock();
      }
    }
  }

  public setSpectating(spectating: boolean): void {
    this.spectating = spectating;
  }

  public isPointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  public requestPointerLock(): void {
    if (!this.enabled || document.pointerLockElement === this.canvas) return;
    try {
      const res = this.canvas.requestPointerLock?.() as unknown as
        | Promise<void>
        | undefined;
      if (res && typeof res.catch === 'function') {
        res.catch(() => {
          this.pointerLockFailed = true;
        });
      }
      window.setTimeout(() => {
        if (this.enabled && document.pointerLockElement !== this.canvas) {
          this.pointerLockFailed = true;
        }
      }, 150);
    } catch {
      this.pointerLockFailed = true;
    }
  }

  public applySettings(settings: GameSettings): void {
    this.sensitivity = settings.mouseSensitivity;
    this.adsMultiplier = settings.adsSensitivityMultiplier;
    this.invertY = settings.invertY;
    this.aimMode = settings.aimMode;
    this.crouchMode = settings.crouchMode;
  }

  public clearAimToggle(): void {
    this.aimToggled = false;
  }

  public setAvailableWeapons(weapons: WeaponId[]): void {
    this.availableWeapons = weapons;
    if (this.currentWeaponIdx >= weapons.length) {
      this.currentWeaponIdx = 0;
    }
  }

  private handlePointerLockError = (): void => {
    this.pointerLockFailed = true;
  };

  private handlePointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.canvas;
    if (locked) {
      this.hasEverLocked = true;
      this.pointerLockFailed = false;
    } else if (this.enabled && this.hasEverLocked) {
      this.keys.clear();
      this.mouseLeft = false;
      this.mouseRight = false;
      this.aimToggled = false;
      this.crouchToggled = false;
      this.onPauseRequested?.();
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.enabled) e.preventDefault();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return;

    if (e.code === 'Tab') {
      e.preventDefault();
      this.onScoreboardToggle?.(true);
      return;
    }

    if (e.code === 'Escape') {
      this.onPauseRequested?.();
      return;
    }

    if (e.code === 'KeyB') {
      e.preventDefault();
      this.onBuyMenuToggle?.();
      return;
    }

    if (e.code === 'KeyM') {
      e.preventDefault();
      this.onMapToggle?.();
      return;
    }

    if (e.code === 'KeyA' && this.spectating) {
      this.onSpectateStep?.(-1);
      return;
    }
    if (e.code === 'KeyD' && this.spectating) {
      this.onSpectateStep?.(1);
      return;
    }

    if (
      !e.repeat &&
      (e.code === 'ControlLeft' ||
        e.code === 'ControlRight' ||
        e.code === 'KeyC') &&
      this.crouchMode === 'toggle'
    ) {
      this.crouchToggled = !this.crouchToggled;
    }

    this.keys.add(e.code);

    if (e.code === 'KeyR') {
      this.reloadPressed = true;
      this.aimToggled = false;
    } else if (e.code === 'KeyG') {
      this.grenadePressed = true;
    } else if (e.code === 'Digit1') {
      this.selectWeaponIndex(0);
    } else if (e.code === 'Digit2') {
      this.selectWeaponIndex(1);
    } else if (e.code === 'Digit3') {
      this.selectWeaponIndex(2);
    } else if (e.code === 'Digit4') {
      this.selectWeaponIndex(3);
    } else if (e.code === 'Digit5') {
      const c4Idx = this.availableWeapons.indexOf('c4');
      if (c4Idx >= 0) {
        this.selectWeaponIndex(c4Idx);
      } else {
        this.selectWeaponIndex(4);
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'Tab') {
      this.onScoreboardToggle?.(false);
    }
    this.keys.delete(e.code);
  };

  private selectWeaponIndex(idx: number): void {
    if (idx < 0 || idx >= this.availableWeapons.length) return;
    this.currentWeaponIdx = idx;
    this.pendingWeapon = this.availableWeapons[idx];
    this.aimToggled = false;
  }

  private handleWheel = (e: WheelEvent): void => {
    if (!this.enabled || this.availableWeapons.length <= 1) return;
    if (Math.abs(e.deltaY) < 4) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    const next =
      (this.currentWeaponIdx + dir + this.availableWeapons.length) %
      this.availableWeapons.length;
    this.selectWeaponIndex(next);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.enabled) return;
    const sens = 0.0022 * this.sensitivity;

    if (document.pointerLockElement === this.canvas) {
      this.lookX -= e.movementX * sens;
      this.lookY -= e.movementY * sens * (this.invertY ? -1 : 1);
    } else if (this.pointerLockFailed || this.isDraggingLook) {
      if (this.lastClientX < 0) {
        this.lastClientX = e.clientX;
        this.lastClientY = e.clientY;
        return;
      }
      const dx = e.movementX || e.clientX - this.lastClientX;
      const dy = e.movementY || e.clientY - this.lastClientY;
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
      this.lookX -= dx * sens;
      this.lookY -= dy * sens * (this.invertY ? -1 : 1);
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (!this.enabled) return;
    if (this.spectating) {
      if (e.button === 0) this.onSpectateStep?.(-1);
      if (e.button === 2) this.onSpectateStep?.(1);
      return;
    }
    if (document.pointerLockElement !== this.canvas && !this.pointerLockFailed) {
      if (e.target === this.canvas) {
        this.requestPointerLock();
      }
      this.lastClientX = e.clientX;
      this.lastClientY = e.clientY;
      if (e.button === 0) this.mouseLeft = true;
      if (e.button === 2) {
        if (this.aimMode === 'toggle') this.aimToggled = !this.aimToggled;
        else this.mouseRight = true;
      }
      return;
    }

    this.lastClientX = e.clientX;
    this.lastClientY = e.clientY;
    if (e.button === 0) {
      this.mouseLeft = true;
      this.isDraggingLook = true;
    }
    if (e.button === 2) {
      if (this.aimMode === 'toggle') this.aimToggled = !this.aimToggled;
      else this.mouseRight = true;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseLeft = false;
      this.isDraggingLook = false;
    }
    if (e.button === 2 && this.aimMode === 'hold') {
      this.mouseRight = false;
    }
  };

  public pollInput(isAiming = false): PlayerInput {
    if (!this.enabled) return createEmptyInput();

    const forward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const right =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    const adsScale = isAiming ? this.adsMultiplier : 1.0;

    const input: PlayerInput = {
      moveForward: forward,
      moveRight: right,
      lookDeltaX: this.lookX * adsScale,
      lookDeltaY: this.lookY * adsScale,
      jump: this.keys.has('Space'),
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      crouch:
        this.crouchMode === 'toggle'
          ? this.crouchToggled
          : this.keys.has('ControlLeft') ||
            this.keys.has('ControlRight') ||
            this.keys.has('KeyC'),
      fire: this.mouseLeft,
      aim: this.aimMode === 'toggle' ? this.aimToggled : this.mouseRight,
      reload: this.reloadPressed,
      interact: this.keys.has('KeyE'),
      throwGrenade: this.grenadePressed,
      switchWeapon: this.pendingWeapon,
    };

    this.lookX = 0;
    this.lookY = 0;
    this.reloadPressed = false;
    this.grenadePressed = false;
    this.pendingWeapon = null;
    return input;
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('pointerlockerror', this.handlePointerLockError);
  }
}
