import { WEAPONS } from '../config/weapons';
import {
  AimMode,
  CrouchMode,
  GameSettings,
  PlayerInput,
  WeaponId,
} from '../core/types';
import {
  HudElementLayout,
  HudLayoutConfig,
  loadHudLayout,
} from '../ui/hudCustomizer';
import { createEmptyInput, InputAdapter } from './types';

export class TouchInput implements InputAdapter {
  public readonly kind = 'touch' as const;

  private container: HTMLElement;
  private lookZone: HTMLElement;
  private moveZone: HTMLElement;
  private joystickBase: HTMLElement;
  private joystickKnob: HTMLElement;

  private enabled = false;
  private sensitivity = 1.1;
  private adsMultiplier = 0.65;
  private invertY = false;
  private aimMode: AimMode = 'toggle';
  private crouchMode: CrouchMode = 'toggle';

  private movePointerId: number | null = null;
  private moveOriginX = 0;
  private moveOriginY = 0;
  private moveForward = 0;
  private moveRight = 0;
  private readonly joystickRadius = 52;

  private lookPointerId: number | null = null;
  private lastLookX = 0;
  private lastLookY = 0;
  private lookDeltaX = 0;
  private lookDeltaY = 0;

  private firing = false;
  private jumping = false;
  private aiming = false;
  private crouching = false;
  private interacting = false;
  private reloadQueued = false;
  private grenadeQueued = false;
  private pendingWeapon: WeaponId | null = null;

  private availableWeapons: WeaponId[] = ['assault_rifle', 'pistol', 'knife'];
  private weaponBar!: HTMLElement;
  private weaponButtons: Map<WeaponId, HTMLButtonElement> = new Map();
  private fireRightBtn!: HTMLButtonElement;
  private fireLeftBtn!: HTMLButtonElement;
  private jumpBtn!: HTMLButtonElement;
  private reloadBtn!: HTMLButtonElement;
  private aimBtn!: HTMLButtonElement;
  private crouchBtn!: HTMLButtonElement;
  private interactBtn!: HTMLButtonElement;
  private grenadeBtn!: HTMLButtonElement;
  private buyBtn!: HTMLButtonElement;
  private scoreBtn!: HTMLButtonElement;
  private firePointers = new Set<number>();
  private hudLayout: HudLayoutConfig = loadHudLayout();

  private onPauseRequested?: () => void;
  private onScoreboardToggle?: (show: boolean) => void;
  private onBuyMenuToggle?: () => void;
  private onSpectateStep?: (dir: -1 | 1) => void;
  private spectateBar!: HTMLElement;
  private combatCluster!: HTMLElement;
  private scoreboardOpen = false;

  constructor(
    uiRoot: HTMLElement,
    callbacks?: {
      onPauseRequested?: () => void;
      onScoreboardToggle?: (show: boolean) => void;
      onBuyMenuToggle?: () => void;
      onSpectateStep?: (dir: -1 | 1) => void;
    }
  ) {
    this.onPauseRequested = callbacks?.onPauseRequested;
    this.onScoreboardToggle = callbacks?.onScoreboardToggle;
    this.onBuyMenuToggle = callbacks?.onBuyMenuToggle;
    this.onSpectateStep = callbacks?.onSpectateStep;

    this.container = document.createElement('div');
    this.container.className = 'touch-controls hidden';

    this.moveZone = document.createElement('div');
    this.moveZone.className = 'touch-move-zone';

    this.joystickBase = document.createElement('div');
    this.joystickBase.className = 'joystick-base hidden';
    this.joystickKnob = document.createElement('div');
    this.joystickKnob.className = 'joystick-knob';
    this.joystickBase.appendChild(this.joystickKnob);
    this.moveZone.appendChild(this.joystickBase);

    this.lookZone = document.createElement('div');
    this.lookZone.className = 'touch-look-zone';

    this.container.appendChild(this.moveZone);
    this.container.appendChild(this.lookZone);

    this.buildActionButtons();
    uiRoot.appendChild(this.container);
    this.bindEvents();
  }

  private makeBtn(label: string, cls: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `touch-btn ${cls}`;
    btn.textContent = label;
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    return btn;
  }

  private buildActionButtons(): void {
    const topRight = document.createElement('div');
    topRight.className = 'touch-top-right';

    const pauseBtn = this.makeBtn('❚❚', 'touch-btn-small');
    pauseBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onPauseRequested?.();
    });

    const fsBtn = this.makeBtn('⛶', 'touch-btn-small');
    fsBtn.title = 'Полный экран';
    fsBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    topRight.append(pauseBtn, fsBtn);
    this.container.appendChild(topRight);

    this.buyBtn = this.makeBtn('МАГАЗИН', 'touch-btn-small touch-hud-free');
    this.buyBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onBuyMenuToggle?.();
    });

    this.scoreBtn = this.makeBtn('СЧЁТ', 'touch-btn-small touch-hud-free');
    this.scoreBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.scoreboardOpen = !this.scoreboardOpen;
      this.onScoreboardToggle?.(this.scoreboardOpen);
    });

    const cluster = document.createElement('div');
    cluster.className = 'touch-combat-cluster';
    this.combatCluster = cluster;

    const bindFireButton = (btn: HTMLButtonElement) => {
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.firePointers.add(e.pointerId);
        this.firing = true;
        btn.classList.add('active');
      });
      const stopFire = (e: PointerEvent) => {
        this.firePointers.delete(e.pointerId);
        this.firing = this.firePointers.size > 0;
        btn.classList.remove('active');
      };
      btn.addEventListener('pointerup', stopFire);
      btn.addEventListener('pointercancel', stopFire);
      btn.addEventListener('pointerleave', stopFire);
    };

    this.fireRightBtn = this.makeBtn('ОГОНЬ', 'touch-btn-fire touch-hud-free');
    bindFireButton(this.fireRightBtn);

    this.fireLeftBtn = this.makeBtn('ОГОНЬ', 'touch-btn-fire touch-btn-fire-left touch-hud-free');
    bindFireButton(this.fireLeftBtn);

    this.jumpBtn = this.makeBtn('ПРЫЖОК', 'touch-btn-jump touch-hud-free');
    this.jumpBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.jumping = true;
      this.jumpBtn.classList.add('active');
    });
    const stopJump = () => {
      this.jumping = false;
      this.jumpBtn.classList.remove('active');
    };
    this.jumpBtn.addEventListener('pointerup', stopJump);
    this.jumpBtn.addEventListener('pointercancel', stopJump);

    this.aimBtn = this.makeBtn('ПРИЦЕЛ', 'touch-btn-aim touch-hud-free');
    this.aimBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.aimMode === 'toggle') {
        this.aiming = !this.aiming;
      } else {
        this.aiming = true;
      }
      this.aimBtn.classList.toggle('active', this.aiming);
    });
    const stopAim = () => {
      if (this.aimMode === 'hold') {
        this.aiming = false;
        this.aimBtn.classList.remove('active');
      }
    };
    this.aimBtn.addEventListener('pointerup', stopAim);
    this.aimBtn.addEventListener('pointercancel', stopAim);

    this.reloadBtn = this.makeBtn('R', 'touch-btn-reload touch-hud-free');
    this.reloadBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.reloadQueued = true;
      this.aiming = false;
      this.aimBtn.classList.remove('active');
    });

    this.crouchBtn = this.makeBtn('ПРИСЕД', 'touch-btn-crouch touch-hud-free');
    this.crouchBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.crouchMode === 'toggle') {
        this.crouching = !this.crouching;
      } else {
        this.crouching = true;
      }
      this.crouchBtn.classList.toggle('active', this.crouching);
    });
    const stopCrouch = () => {
      if (this.crouchMode === 'hold') {
        this.crouching = false;
        this.crouchBtn.classList.remove('active');
      }
    };
    this.crouchBtn.addEventListener('pointerup', stopCrouch);
    this.crouchBtn.addEventListener('pointercancel', stopCrouch);

    this.interactBtn = this.makeBtn('БОМБА (E)', 'touch-btn-interact touch-hud-free hidden');
    this.interactBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.interacting = true;
      this.interactBtn.classList.add('active');
    });
    const stopInteract = () => {
      this.interacting = false;
      this.interactBtn.classList.remove('active');
    };
    this.interactBtn.addEventListener('pointerup', stopInteract);
    this.interactBtn.addEventListener('pointercancel', stopInteract);

    this.grenadeBtn = this.makeBtn('ГР (0)', 'touch-btn-grenade touch-hud-free hidden');
    this.grenadeBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.grenadeQueued = true;
    });

    cluster.append(
      this.buyBtn,
      this.scoreBtn,
      this.fireRightBtn,
      this.fireLeftBtn,
      this.jumpBtn,
      this.aimBtn,
      this.reloadBtn,
      this.crouchBtn,
      this.interactBtn,
      this.grenadeBtn
    );
    this.container.appendChild(cluster);

    this.weaponBar = document.createElement('div');
    this.weaponBar.className = 'touch-weapon-bar touch-hud-free';
    this.container.appendChild(this.weaponBar);
    this.rebuildWeaponBar();
    this.applyHudLayout(this.hudLayout);

    this.spectateBar = document.createElement('div');
    this.spectateBar.className = 'touch-spectate-bar hidden';
    const prevBtn = this.makeBtn('◀ Пред.', 'touch-btn-spec');
    prevBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onSpectateStep?.(-1);
    });
    const nextBtn = this.makeBtn('След. ▶', 'touch-btn-spec');
    nextBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onSpectateStep?.(1);
    });
    this.spectateBar.append(prevBtn, nextBtn);
    this.container.appendChild(this.spectateBar);
  }

  public setSpectating(spectating: boolean): void {
    this.moveZone.classList.toggle('hidden', spectating);
    this.lookZone.classList.toggle('hidden', spectating);
    this.combatCluster.classList.toggle('hidden', spectating);
    this.weaponBar.classList.toggle('hidden', spectating);
    this.spectateBar.classList.toggle('hidden', !spectating);
  }

  private rebuildWeaponBar(): void {
    this.weaponBar.innerHTML = '';
    this.weaponButtons.clear();
    this.availableWeapons.forEach((id, idx) => {
      const cfg = WEAPONS[id];
      const wb = this.makeBtn(`${idx + 1} ${cfg.shortName}`, 'touch-btn-weapon');
      wb.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.pendingWeapon = id;
        this.aiming = false;
        this.aimBtn.classList.remove('active');
        this.highlightWeapon(id);
      });
      this.weaponButtons.set(id, wb);
      this.weaponBar.appendChild(wb);
    });
  }

  public setAvailableWeapons(weapons: WeaponId[]): void {
    if (
      weapons.length === this.availableWeapons.length &&
      weapons.every((w, i) => w === this.availableWeapons[i])
    ) {
      return;
    }
    this.availableWeapons = [...weapons];
    this.rebuildWeaponBar();
  }

  public setBombButtonVisible(visible: boolean): void {
    this.interactBtn.classList.toggle('hidden', !visible);
  }

  public setBuyButtonVisible(visible: boolean): void {
    this.buyBtn.classList.toggle('hidden', !visible);
  }

  public setGrenadeCount(count: number): void {
    this.grenadeBtn.classList.toggle('hidden', count <= 0);
    this.grenadeBtn.textContent = `ГР (${count})`;
  }

  public highlightWeapon(active: WeaponId): void {
    for (const [id, btn] of this.weaponButtons.entries()) {
      btn.classList.toggle('active', id === active);
    }
  }

  public applySettings(settings: GameSettings): void {
    this.sensitivity = settings.touchSensitivity;
    this.adsMultiplier = settings.adsSensitivityMultiplier;
    this.invertY = settings.invertY;
    this.aimMode = settings.aimMode;
    this.crouchMode = settings.crouchMode;
    this.container.style.setProperty(
      '--touch-scale',
      String(settings.touchButtonScale)
    );
    this.container.style.setProperty(
      '--touch-opacity',
      String(settings.touchButtonOpacity)
    );
  }

  public applyHudLayout(layout: HudLayoutConfig): void {
    this.hudLayout = layout;
    const applyEl = (el: HTMLElement | undefined, cfg: HudElementLayout) => {
      if (!el) return;
      el.style.left = `${cfg.xPct}%`;
      el.style.top = `${cfg.yPct}%`;
      el.style.right = 'auto';
      el.style.bottom = 'auto';
      el.style.transform = `translate(-50%, -50%) scale(${cfg.scale})`;
      el.style.opacity = String(cfg.opacity);
      el.classList.toggle('hud-hidden-by-user', !cfg.visible);
    };

    applyEl(this.fireRightBtn, layout.fireRight);
    applyEl(this.fireLeftBtn, layout.fireLeft);
    applyEl(this.aimBtn, layout.aim);
    applyEl(this.jumpBtn, layout.jump);
    applyEl(this.crouchBtn, layout.crouch);
    applyEl(this.reloadBtn, layout.reload);
    applyEl(this.grenadeBtn, layout.grenade);
    applyEl(this.interactBtn, layout.interact);
    applyEl(this.weaponBar, layout.weaponBar);
    applyEl(this.buyBtn, layout.shop);
    applyEl(this.scoreBtn, layout.score);
  }

  public clearAimToggle(): void {
    this.aiming = false;
    this.aimBtn.classList.remove('active');
  }

  private bindEvents(): void {
    this.moveZone.addEventListener('pointerdown', this.onMoveDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.lookZone.addEventListener('pointerdown', this.onLookDown);
  }

  private onMoveDown = (e: PointerEvent): void => {
    if (!this.enabled || this.movePointerId !== null) return;
    e.preventDefault();
    this.movePointerId = e.pointerId;
    this.moveOriginX = e.clientX;
    this.moveOriginY = e.clientY;
    this.joystickBase.classList.remove('hidden');
    this.joystickBase.style.left = `${e.clientX}px`;
    this.joystickBase.style.top = `${e.clientY}px`;
    this.joystickKnob.style.transform = 'translate(-50%, -50%)';
  };

  private onLookDown = (e: PointerEvent): void => {
    if (!this.enabled || this.lookPointerId !== null) return;
    e.preventDefault();
    this.lookPointerId = e.pointerId;
    this.lastLookX = e.clientX;
    this.lastLookY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.enabled) return;

    if (e.pointerId === this.movePointerId) {
      const dx = e.clientX - this.moveOriginX;
      const dy = e.clientY - this.moveOriginY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, this.joystickRadius);
      const angle = Math.atan2(dy, dx);
      const kx = Math.cos(angle) * clamped;
      const ky = Math.sin(angle) * clamped;

      this.joystickKnob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;

      const normX = kx / this.joystickRadius;
      const normY = ky / this.joystickRadius;
      this.moveRight = Math.abs(normX) < 0.12 ? 0 : normX;
      this.moveForward = Math.abs(normY) < 0.12 ? 0 : -normY;
    } else if (e.pointerId === this.lookPointerId) {
      const dx = e.clientX - this.lastLookX;
      const dy = e.clientY - this.lastLookY;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;

      const sens = 0.0042 * this.sensitivity;
      this.lookDeltaX -= dx * sens;
      this.lookDeltaY -= dy * sens * (this.invertY ? -1 : 1);
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId === this.movePointerId) {
      this.movePointerId = null;
      this.moveForward = 0;
      this.moveRight = 0;
      this.joystickBase.classList.add('hidden');
    }
    if (e.pointerId === this.lookPointerId) {
      this.lookPointerId = null;
    }
  };

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.container.classList.toggle('hidden', !enabled);
    if (!enabled) {
      this.movePointerId = null;
      this.lookPointerId = null;
      this.firePointers.clear();
      this.moveForward = 0;
      this.moveRight = 0;
      this.firing = false;
      this.jumping = false;
      this.aiming = false;
      this.crouching = false;
      this.interacting = false;
      this.scoreboardOpen = false;
      this.fireRightBtn.classList.remove('active');
      this.fireLeftBtn.classList.remove('active');
      this.jumpBtn.classList.remove('active');
      this.aimBtn.classList.remove('active');
      this.crouchBtn.classList.remove('active');
      this.interactBtn.classList.remove('active');
      this.joystickBase.classList.add('hidden');
    }
  }

  public pollInput(isAiming = false): PlayerInput {
    if (!this.enabled) return createEmptyInput();

    const adsScale = isAiming ? this.adsMultiplier : 1.0;

    const input: PlayerInput = {
      moveForward: this.moveForward,
      moveRight: this.moveRight,
      lookDeltaX: this.lookDeltaX * adsScale,
      lookDeltaY: this.lookDeltaY * adsScale,
      jump: this.jumping,
      sprint: this.moveForward > 0.85,
      crouch: this.crouching,
      fire: this.firing,
      aim: this.aiming,
      reload: this.reloadQueued,
      interact: this.interacting,
      throwGrenade: this.grenadeQueued,
      switchWeapon: this.pendingWeapon,
    };

    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.reloadQueued = false;
    this.grenadeQueued = false;
    this.pendingWeapon = null;
    return input;
  }

  public dispose(): void {
    this.moveZone.removeEventListener('pointerdown', this.onMoveDown);
    this.lookZone.removeEventListener('pointerdown', this.onLookDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.container.remove();
  }
}
