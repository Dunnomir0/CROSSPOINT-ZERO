export type HudLayoutElementId =
  | 'joystick'
  | 'fireRight'
  | 'fireLeft'
  | 'aim'
  | 'jump'
  | 'crouch'
  | 'reload'
  | 'weaponBar'
  | 'grenade'
  | 'interact'
  | 'shop'
  | 'score'
  | 'minimap';

export interface HudElementLayout {
  xPct: number;
  yPct: number;
  scale: number;
  opacity: number;
  visible: boolean;
}

export type HudLayoutConfig = Record<HudLayoutElementId, HudElementLayout>;
export type HudPresetId = '2fingers' | '3fingers' | '4fingers';

const STORAGE_KEY = 'voxel_strike_hud_layout_v1';

const ELEMENT_META: Array<{
  id: HudLayoutElementId;
  label: string;
  short: string;
  shape: 'circle' | 'rect' | 'radar';
  baseW: number;
  baseH: number;
}> = [
  { id: 'joystick', label: 'Джойстик', short: 'ДЖОЙСТИК', shape: 'circle', baseW: 96, baseH: 96 },
  { id: 'fireRight', label: 'Огонь (правый)', short: 'ОГОНЬ', shape: 'circle', baseW: 76, baseH: 76 },
  { id: 'fireLeft', label: 'Огонь (левый)', short: 'ОГОНЬ L', shape: 'circle', baseW: 70, baseH: 70 },
  { id: 'aim', label: 'Прицел (зум)', short: 'ПРИЦЕЛ', shape: 'circle', baseW: 56, baseH: 56 },
  { id: 'jump', label: 'Прыжок', short: 'ПРЫЖОК', shape: 'circle', baseW: 56, baseH: 56 },
  { id: 'crouch', label: 'Присед', short: 'ПРИСЕД', shape: 'rect', baseW: 56, baseH: 42 },
  { id: 'reload', label: 'Перезарядка (R)', short: 'R', shape: 'circle', baseW: 48, baseH: 48 },
  { id: 'grenade', label: 'Граната', short: 'ГР', shape: 'rect', baseW: 54, baseH: 34 },
  { id: 'interact', label: 'Бомба / Дифьюз', short: 'БОМБА (E)', shape: 'rect', baseW: 76, baseH: 38 },
  { id: 'weaponBar', label: 'Смена оружия', short: '1 | 2 | 3', shape: 'rect', baseW: 168, baseH: 34 },
  { id: 'shop', label: 'Магазин (B)', short: 'МАГАЗИН', shape: 'rect', baseW: 76, baseH: 32 },
  { id: 'score', label: 'Таблица счёта', short: 'СЧЁТ', shape: 'rect', baseW: 58, baseH: 32 },
  { id: 'minimap', label: 'Мини-карта', short: 'РАДАР', shape: 'radar', baseW: 88, baseH: 88 },
];

export function getPresetHudLayout(preset: HudPresetId): HudLayoutConfig {
  const base: HudLayoutConfig = {
    joystick: { xPct: 16, yPct: 71, scale: 1.0, opacity: 0.85, visible: true },
    fireRight: { xPct: 88, yPct: 74, scale: 1.05, opacity: 0.85, visible: true },
    fireLeft: { xPct: 14, yPct: 28, scale: 1.0, opacity: 0.85, visible: false },
    aim: { xPct: 88, yPct: 52, scale: 1.0, opacity: 0.85, visible: true },
    jump: { xPct: 76, yPct: 76, scale: 1.0, opacity: 0.85, visible: true },
    crouch: { xPct: 66, yPct: 67, scale: 1.0, opacity: 0.85, visible: true },
    reload: { xPct: 76, yPct: 58, scale: 1.0, opacity: 0.85, visible: true },
    grenade: { xPct: 88, yPct: 36, scale: 0.95, opacity: 0.85, visible: true },
    interact: { xPct: 66, yPct: 49, scale: 1.0, opacity: 0.9, visible: true },
    weaponBar: { xPct: 47, yPct: 82, scale: 1.0, opacity: 0.88, visible: true },
    shop: { xPct: 20, yPct: 7, scale: 1.0, opacity: 0.85, visible: true },
    score: { xPct: 32, yPct: 7, scale: 1.0, opacity: 0.85, visible: true },
    minimap: { xPct: 91, yPct: 16, scale: 1.0, opacity: 0.9, visible: true },
  };

  if (preset === '3fingers') {
    base.fireLeft = { xPct: 13, yPct: 27, scale: 1.08, opacity: 0.88, visible: true };
    base.fireRight = { xPct: 88, yPct: 74, scale: 0.9, opacity: 0.72, visible: true };
    base.aim = { xPct: 87, yPct: 53, scale: 1.05, opacity: 0.88, visible: true };
    base.jump = { xPct: 76, yPct: 76, scale: 1.05, opacity: 0.88, visible: true };
    base.crouch = { xPct: 76, yPct: 57, scale: 1.0, opacity: 0.88, visible: true };
    base.reload = { xPct: 66, yPct: 75, scale: 0.95, opacity: 0.85, visible: true };
  } else if (preset === '4fingers') {
    base.fireLeft = { xPct: 13, yPct: 26, scale: 1.1, opacity: 0.9, visible: true };
    base.aim = { xPct: 87, yPct: 25, scale: 1.05, opacity: 0.9, visible: true };
    base.crouch = { xPct: 75, yPct: 25, scale: 1.0, opacity: 0.88, visible: true };
    base.fireRight = { xPct: 88, yPct: 54, scale: 0.95, opacity: 0.78, visible: true };
    base.jump = { xPct: 87, yPct: 75, scale: 1.05, opacity: 0.88, visible: true };
    base.reload = { xPct: 75, yPct: 75, scale: 1.0, opacity: 0.88, visible: true };
    base.minimap = { xPct: 91, yPct: 40, scale: 0.88, opacity: 0.85, visible: true };
    base.grenade = { xPct: 65, yPct: 62, scale: 0.95, opacity: 0.85, visible: true };
  }

  return base;
}

export function cloneHudLayout(cfg: HudLayoutConfig): HudLayoutConfig {
  const out = {} as HudLayoutConfig;
  for (const m of ELEMENT_META) {
    out[m.id] = { ...cfg[m.id] };
  }
  return out;
}

export function loadHudLayout(): HudLayoutConfig {
  const def = getPresetHudLayout('2fingers');
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<HudLayoutConfig>;
    for (const m of ELEMENT_META) {
      if (parsed[m.id]) {
        def[m.id] = {
          xPct: Math.max(4, Math.min(96, Number(parsed[m.id]!.xPct ?? def[m.id].xPct))),
          yPct: Math.max(4, Math.min(94, Number(parsed[m.id]!.yPct ?? def[m.id].yPct))),
          scale: Math.max(0.6, Math.min(1.6, Number(parsed[m.id]!.scale ?? def[m.id].scale))),
          opacity: Math.max(0.2, Math.min(1.0, Number(parsed[m.id]!.opacity ?? def[m.id].opacity))),
          visible: parsed[m.id]!.visible !== undefined ? Boolean(parsed[m.id]!.visible) : def[m.id].visible,
        };
      }
    }
    return def;
  } catch {
    return def;
  }
}

export function saveHudLayout(cfg: HudLayoutConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

export class HudCustomizer {
  private root: HTMLElement;
  private stage: HTMLElement;
  private inspectorNameEl: HTMLElement;
  private scaleInput: HTMLInputElement;
  private scaleValEl: HTMLElement;
  private opacityInput: HTMLInputElement;
  private opacityValEl: HTMLElement;
  private toggleVisBtn: HTMLButtonElement;

  private draft: HudLayoutConfig;
  private selectedId: HudLayoutElementId = 'fireRight';
  private items = new Map<HudLayoutElementId, HTMLElement>();
  private dragId: HudLayoutElementId | null = null;
  private dragPointerId: number | null = null;
  private onSave: (layout: HudLayoutConfig) => void;
  private onClose: () => void;

  constructor(
    uiRoot: HTMLElement,
    onSave: (layout: HudLayoutConfig) => void,
    onClose: () => void
  ) {
    this.onSave = onSave;
    this.onClose = onClose;
    this.draft = loadHudLayout();

    this.root = document.createElement('div');
    this.root.className = 'hud-customizer-overlay hidden';
    this.root.innerHTML = `
      <div class="hud-cust-topbar">
        <div class="hud-cust-presets">
          <button type="button" class="hc-btn" data-preset="2fingers">2 пальца</button>
          <button type="button" class="hc-btn" data-preset="3fingers">3 пальца</button>
          <button type="button" class="hc-btn" data-preset="4fingers">4 пальца (Claw)</button>
        </div>
        <div class="hud-cust-actions">
          <button type="button" class="hc-btn" id="hc-reset">Сбросить</button>
          <button type="button" class="hc-btn" id="hc-cancel">Отмена</button>
          <button type="button" class="hc-btn hc-btn-primary" id="hc-save">Сохранить</button>
        </div>
      </div>

      <div class="hud-cust-stage" id="hc-stage"></div>

      <div class="hud-cust-inspector" id="hc-inspector">
        <span class="hc-insp-title" id="hc-insp-name">Огонь (правый)</span>
        <label class="hc-insp-ctrl">
          <span>Размер: <b id="hc-scale-val">100%</b></span>
          <input type="range" id="hc-scale" min="0.6" max="1.6" step="0.05" value="1" />
        </label>
        <label class="hc-insp-ctrl">
          <span>Прозрачность: <b id="hc-op-val">85%</b></span>
          <input type="range" id="hc-opacity" min="0.2" max="1.0" step="0.05" value="0.85" />
        </label>
        <button type="button" class="hc-btn" id="hc-vis-toggle">Скрыть</button>
      </div>
    `;

    uiRoot.appendChild(this.root);

    this.stage = this.root.querySelector('#hc-stage')!;
    this.inspectorNameEl = this.root.querySelector('#hc-insp-name')!;
    this.scaleInput = this.root.querySelector('#hc-scale')!;
    this.scaleValEl = this.root.querySelector('#hc-scale-val')!;
    this.opacityInput = this.root.querySelector('#hc-opacity')!;
    this.opacityValEl = this.root.querySelector('#hc-op-val')!;
    this.toggleVisBtn = this.root.querySelector('#hc-vis-toggle')!;

    this.buildStageItems();
    this.bindEvents();
  }

  private buildStageItems(): void {
    this.stage.innerHTML = '';
    this.items.clear();

    for (const meta of ELEMENT_META) {
      const el = document.createElement('div');
      el.className = `hc-item hc-shape-${meta.shape}`;
      el.dataset.id = meta.id;
      el.style.width = `${meta.baseW}px`;
      el.style.height = `${meta.baseH}px`;
      el.textContent = meta.short;

      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.selectElement(meta.id);
        this.dragId = meta.id;
        this.dragPointerId = e.pointerId;
        el.setPointerCapture?.(e.pointerId);
      });

      this.stage.appendChild(el);
      this.items.set(meta.id, el);
    }
  }

  private bindEvents(): void {
    window.addEventListener('pointermove', (e) => {
      if (!this.dragId || e.pointerId !== this.dragPointerId) return;
      const rect = this.stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const xPct = Math.max(4, Math.min(96, ((e.clientX - rect.left) / rect.width) * 100));
      const yPct = Math.max(5, Math.min(93, ((e.clientY - rect.top) / rect.height) * 100));
      this.draft[this.dragId].xPct = Math.round(xPct * 10) / 10;
      this.draft[this.dragId].yPct = Math.round(yPct * 10) / 10;
      this.renderItem(this.dragId);
    });

    const stopDrag = (e: PointerEvent) => {
      if (e.pointerId === this.dragPointerId) {
        this.dragId = null;
        this.dragPointerId = null;
      }
    };
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);

    this.scaleInput.addEventListener('input', () => {
      const v = parseFloat(this.scaleInput.value);
      this.draft[this.selectedId].scale = v;
      this.scaleValEl.textContent = `${Math.round(v * 100)}%`;
      this.renderItem(this.selectedId);
    });

    this.opacityInput.addEventListener('input', () => {
      const v = parseFloat(this.opacityInput.value);
      this.draft[this.selectedId].opacity = v;
      this.opacityValEl.textContent = `${Math.round(v * 100)}%`;
      this.renderItem(this.selectedId);
    });

    this.toggleVisBtn.addEventListener('click', () => {
      const cur = this.draft[this.selectedId];
      cur.visible = !cur.visible;
      this.toggleVisBtn.textContent = cur.visible ? 'Скрыть' : 'Показать';
      this.renderItem(this.selectedId);
    });

    this.root.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = (btn as HTMLElement).dataset.preset as HudPresetId;
        this.draft = getPresetHudLayout(p);
        this.renderAll();
        this.selectElement(this.selectedId);
      });
    });

    this.root.querySelector('#hc-reset')!.addEventListener('click', () => {
      this.draft = getPresetHudLayout('2fingers');
      this.renderAll();
      this.selectElement(this.selectedId);
    });

    this.root.querySelector('#hc-cancel')!.addEventListener('click', () => {
      this.hide();
      this.onClose();
    });

    this.root.querySelector('#hc-save')!.addEventListener('click', () => {
      const saved = cloneHudLayout(this.draft);
      saveHudLayout(saved);
      this.onSave(saved);
      this.hide();
      this.onClose();
    });
  }

  private selectElement(id: HudLayoutElementId): void {
    this.selectedId = id;
    for (const [elId, el] of this.items.entries()) {
      el.classList.toggle('selected', elId === id);
    }
    const meta = ELEMENT_META.find((m) => m.id === id)!;
    const cfg = this.draft[id];
    this.inspectorNameEl.textContent = meta.label;
    this.scaleInput.value = String(cfg.scale);
    this.scaleValEl.textContent = `${Math.round(cfg.scale * 100)}%`;
    this.opacityInput.value = String(cfg.opacity);
    this.opacityValEl.textContent = `${Math.round(cfg.opacity * 100)}%`;
    this.toggleVisBtn.textContent = cfg.visible ? 'Скрыть' : 'Показать';
  }

  private renderItem(id: HudLayoutElementId): void {
    const el = this.items.get(id);
    if (!el) return;
    const cfg = this.draft[id];
    el.style.left = `${cfg.xPct}%`;
    el.style.top = `${cfg.yPct}%`;
    el.style.transform = `translate(-50%, -50%) scale(${cfg.scale})`;
    el.style.opacity = cfg.visible ? String(cfg.opacity) : '0.22';
    el.classList.toggle('is-hidden', !cfg.visible);
  }

  private renderAll(): void {
    for (const m of ELEMENT_META) {
      this.renderItem(m.id);
    }
  }

  public open(currentLayout?: HudLayoutConfig): void {
    this.draft = cloneHudLayout(currentLayout ?? loadHudLayout());
    this.root.classList.remove('hidden');
    this.renderAll();
    this.selectElement('fireRight');
  }

  public hide(): void {
    this.root.classList.add('hidden');
  }

  public isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }
}
