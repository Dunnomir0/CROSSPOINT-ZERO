import {
  CT_SKINS,
  SKINS,
  SkinId,
  T_SKINS,
} from '../config/skins';
import { WEAPONS, WeaponConfig } from '../config/weapons';
import { GameSettings, WeaponCategory, WeaponId } from '../core/types';

export type InventoryCategory = WeaponCategory | 'fighters';

const CATEGORY_TABS: Array<{ id: InventoryCategory; label: string }> = [
  { id: 'pistol', label: 'Пистолеты' },
  { id: 'smg', label: 'ПП' },
  { id: 'shotgun', label: 'Дробовики' },
  { id: 'rifle', label: 'Винтовки' },
  { id: 'sniper', label: 'Снайперки' },
  { id: 'melee', label: 'Ножи' },
  { id: 'fighters', label: 'Персонажи' },
];

const INVENTORY_WEAPONS: WeaponId[] = [
  'pistol',
  'revolver',
  'smg',
  'shotgun',
  'assault_rifle',
  'heavy_rifle',
  'sniper_rifle',
  'knife',
];

function computeStatPct(w: WeaponConfig): {
  damage: number;
  fireRate: number;
  accuracy: number;
  mag: number;
} {
  const dmgTotal = w.damage * (w.pellets ?? 1);
  return {
    damage: Math.min(100, Math.round((dmgTotal / 120) * 100)),
    fireRate: w.isMelee ? 65 : Math.min(100, Math.round((w.fireRate / 13) * 100)),
    accuracy: w.isMelee
      ? 100
      : Math.min(100, Math.max(15, Math.round((1 - w.baseSpread / 0.06) * 100))),
    mag: w.isMelee ? 100 : Math.min(100, Math.round((w.magSize / 35) * 100)),
  };
}

export interface InventoryViewCallbacks {
  onWeaponSkinChanged: (weaponId: WeaponId, skinId: SkinId) => void;
  onFighterSkinChanged: (team: 'ct' | 't', skinId: string) => void;
}

export function renderInventoryTabHtml(
  activeCategory: InventoryCategory,
  selectedWeaponId: WeaponId,
  settings: GameSettings
): string {
  const catTabsHtml = CATEGORY_TABS.map(
    (c) =>
      `<button type="button" class="inv-cat-btn ${activeCategory === c.id ? 'active' : ''}" data-inv-cat="${c.id}">${c.label}</button>`
  ).join('');

  if (activeCategory === 'fighters') {
    const ctCards = CT_SKINS.map(
      (s) => `
      <button type="button" class="inv-fighter-card blue ${settings.ctSkin === s.id ? 'active' : ''}" data-ct-skin="${s.id}">
        <div class="inv-fighter-swatches">
          <span style="background:#${s.uniformHex.toString(16).padStart(6, '0')}"></span>
          <span style="background:#${s.accentHex.toString(16).padStart(6, '0')}"></span>
        </div>
        <div class="inv-fighter-info">
          <div class="inv-fighter-name">${s.name}</div>
          <div class="inv-fighter-desc">${s.desc}</div>
        </div>
      </button>`
    ).join('');

    const tCards = T_SKINS.map(
      (s) => `
      <button type="button" class="inv-fighter-card red ${settings.tSkin === s.id ? 'active' : ''}" data-t-skin="${s.id}">
        <div class="inv-fighter-swatches">
          <span style="background:#${s.uniformHex.toString(16).padStart(6, '0')}"></span>
          <span style="background:#${s.accentHex.toString(16).padStart(6, '0')}"></span>
        </div>
        <div class="inv-fighter-info">
          <div class="inv-fighter-name">${s.name}</div>
          <div class="inv-fighter-desc">${s.desc}</div>
        </div>
      </button>`
    ).join('');

    return `
      <div class="inv-shell">
        <div class="inv-cats">${catTabsHtml}</div>
        <div class="inv-fighters-grid">
          <div class="inv-fighter-col">
            <div class="lobby-label" style="color:#60a5fa">СПЕЦНАЗ (СИНИЕ)</div>
            <div class="inv-fighter-list">${ctCards}</div>
          </div>
          <div class="inv-fighter-col">
            <div class="lobby-label" style="color:#f87171">ТЕРРОРИСТЫ (КРАСНЫЕ)</div>
            <div class="inv-fighter-list">${tCards}</div>
          </div>
        </div>
      </div>
    `;
  }

  const weaponsInCat = INVENTORY_WEAPONS.filter(
    (id) => WEAPONS[id].category === activeCategory
  );
  const currentWeapon =
    weaponsInCat.includes(selectedWeaponId) && WEAPONS[selectedWeaponId]
      ? WEAPONS[selectedWeaponId]
      : WEAPONS[weaponsInCat[0] ?? 'assault_rifle'];

  const activeSkinId =
    (settings.weaponSkins?.[currentWeapon.id] as SkinId | undefined) ??
    (settings.selectedSkin as SkinId) ??
    'standard';

  const weaponCardsHtml = weaponsInCat
    .map((id) => {
      const w = WEAPONS[id];
      const st = computeStatPct(w);
      const wSkin =
        (settings.weaponSkins?.[id] as SkinId | undefined) ??
        (settings.selectedSkin as SkinId) ??
        'standard';
      const skinCfg = SKINS.find((sk) => sk.id === wSkin) ?? SKINS[0];

      return `
        <button type="button" class="inv-weapon-card ${currentWeapon.id === id ? 'active' : ''}" data-inv-weapon="${id}">
          <div class="inv-weapon-head">
            <span class="inv-weapon-name">${w.name}</span>
            <span class="inv-weapon-skin-pill" style="border-color:${skinCfg.accentColor};background:${skinCfg.previewColor}">${skinCfg.name}</span>
          </div>
          <div class="inv-stats">
            <div class="inv-stat-row"><span>Урон</span><div class="inv-bar"><i style="width:${st.damage}%"></i></div></div>
            <div class="inv-stat-row"><span>Скоростр.</span><div class="inv-bar"><i style="width:${st.fireRate}%"></i></div></div>
            <div class="inv-stat-row"><span>Точность</span><div class="inv-bar"><i style="width:${st.accuracy}%"></i></div></div>
            <div class="inv-stat-row"><span>Магазин</span><div class="inv-bar"><i style="width:${st.mag}%"></i></div></div>
          </div>
        </button>
      `;
    })
    .join('');

  const skinCardsHtml = SKINS.map(
    (sk) => `
      <button type="button" class="inv-skin-card ${activeSkinId === sk.id ? 'active' : ''}" data-inv-skin="${sk.id}" data-inv-target-weapon="${currentWeapon.id}">
        <span class="inv-skin-swatch" style="background:linear-gradient(135deg, ${sk.previewColor}, ${sk.accentColor})"></span>
        <span class="inv-skin-name">${sk.name}</span>
      </button>
    `
  ).join('');

  return `
    <div class="inv-shell">
      <div class="inv-cats">${catTabsHtml}</div>
      <div class="inv-content-grid">
        <div class="inv-weapons-list">${weaponCardsHtml}</div>
        <div class="inv-skins-panel">
          <div class="lobby-label">СКИН ДЛЯ: ${currentWeapon.name.toUpperCase()}</div>
          <div class="inv-skins-grid">${skinCardsHtml}</div>
        </div>
      </div>
    </div>
  `;
}
