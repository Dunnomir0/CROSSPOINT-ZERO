import {
  ARMOR_AMOUNT,
  ARMOR_PRICE,
  BUYABLE_WEAPONS,
  DEFUSE_KIT_PRICE,
  GRENADE_PRICE,
  WEAPONS,
} from '../config/weapons';
import { GameMode, PlayerState, WeaponCategory, WeaponId } from '../core/types';
import { getGearSilhouetteSvg } from './weaponIcons';

type BuyCategory = WeaponCategory | 'all' | 'gear';

export class BuyMenu {
  private overlay: HTMLElement;
  private activeCategory: BuyCategory = 'all';
  private onBuyWeapon: (id: WeaponId) => void;
  private onBuyArmor: () => void;
  private onBuyGrenade: () => void;
  private onBuyDefuseKit: () => void;
  private onClose: () => void;

  constructor(
    uiRoot: HTMLElement,
    callbacks: {
      onBuyWeapon: (id: WeaponId) => void;
      onBuyArmor: () => void;
      onBuyGrenade: () => void;
      onBuyDefuseKit: () => void;
      onClose: () => void;
    }
  ) {
    this.onBuyWeapon = callbacks.onBuyWeapon;
    this.onBuyArmor = callbacks.onBuyArmor;
    this.onBuyGrenade = callbacks.onBuyGrenade;
    this.onBuyDefuseKit = callbacks.onBuyDefuseKit;
    this.onClose = callbacks.onClose;

    this.overlay = document.createElement('div');
    this.overlay.className = 'menu-overlay hidden';
    uiRoot.appendChild(this.overlay);
  }

  public isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  public open(player: PlayerState, mode: GameMode, canBuy: boolean): void {
    this.overlay.classList.remove('hidden');
    this.render(player, mode, canBuy);
  }

  public close(): void {
    this.overlay.classList.add('hidden');
  }

  public render(player: PlayerState, mode: GameMode, canBuy: boolean): void {
    const categories: { id: BuyCategory; label: string }[] = [
      { id: 'all', label: 'Все' },
      { id: 'pistol', label: 'Пистолеты' },
      { id: 'smg', label: 'ПП' },
      { id: 'shotgun', label: 'Дробовики' },
      { id: 'rifle', label: 'Винтовки' },
      { id: 'sniper', label: 'Снайперские' },
      { id: 'gear', label: 'Снаряжение' },
    ];

    const tabsHtml = categories
      .map(
        (c) =>
          `<button type="button" class="tab-btn ${this.activeCategory === c.id ? 'active' : ''}" data-cat="${c.id}">${c.label}</button>`
      )
      .join('');

    const isBomb = mode === 'bomb';
    const moneyText = isBomb ? `$${player.money}` : 'БЕСПЛАТНО (TDM)';

    let cardsHtml = '';

    if (this.activeCategory === 'all' || this.activeCategory === 'gear') {
      const armorFull = player.armor >= player.maxArmor;
      const canAffordArmor = !isBomb || player.money >= ARMOR_PRICE;
      cardsHtml += `
        <div class="buy-card ${!canBuy || armorFull || !canAffordArmor ? 'disabled' : ''}" data-buy-armor="1">
          <div class="buy-card-top">
            <span class="buy-name">Бронежилет (+${ARMOR_AMOUNT} AP)</span>
            <span class="buy-price">${isBomb ? `$${ARMOR_PRICE}` : 'FREE'}</span>
          </div>
          <div class="buy-silhouette">${getGearSilhouetteSvg('armor')}</div>
          <div class="buy-stats">
            <div class="stat-row"><span>Защита</span><div class="stat-bar"><div style="width:45%"></div></div></div>
            <div class="stat-row"><span>Текущая</span><b>${player.armor} / ${player.maxArmor}</b></div>
          </div>
          <div class="buy-action">${armorFull ? 'МАКСИМУМ' : 'КУПИТЬ'}</div>
        </div>
      `;

      const grenFull = player.grenades >= 2;
      const canAffordGren = !isBomb || player.money >= GRENADE_PRICE;
      cardsHtml += `
        <div class="buy-card ${!canBuy || grenFull || !canAffordGren ? 'disabled' : ''}" data-buy-grenade="1">
          <div class="buy-card-top">
            <span class="buy-name">Осколочная граната (G)</span>
            <span class="buy-price">${isBomb ? `$${GRENADE_PRICE}` : 'FREE'}</span>
          </div>
          <div class="buy-silhouette">${getGearSilhouetteSvg('grenade')}</div>
          <div class="buy-stats">
            <div class="stat-row"><span>Радиус</span><div class="stat-bar"><div style="width:75%"></div></div></div>
            <div class="stat-row"><span>С собой</span><b>${player.grenades} / 2</b></div>
          </div>
          <div class="buy-action">${grenFull ? 'МАКСИМУМ' : 'КУПИТЬ'}</div>
        </div>
      `;

      if (isBomb && player.team === 'blue') {
        const hasKit = player.hasDefuseKit;
        const canAffordKit = player.money >= DEFUSE_KIT_PRICE;
        cardsHtml += `
          <div class="buy-card ${hasKit ? 'equipped' : ''} ${!canBuy || hasKit || !canAffordKit ? 'disabled' : ''}" data-buy-kit="1">
            <div class="buy-card-top">
              <span class="buy-name">Набор сапёра (Дифьюзы)</span>
              <span class="buy-price">$${DEFUSE_KIT_PRICE}</span>
            </div>
            <div class="buy-silhouette">${getGearSilhouetteSvg('defuse_kit')}</div>
            <div class="buy-stats">
              <div class="stat-row"><span>Обезвреживание</span><b>5 с (вместо 10 с)</b></div>
            </div>
            <div class="buy-action">${hasKit ? 'ЕСТЬ' : 'КУПИТЬ'}</div>
          </div>
        `;
      }
    }

    if (this.activeCategory !== 'gear') {
      for (const id of BUYABLE_WEAPONS) {
        const cfg = WEAPONS[id];
        if (this.activeCategory !== 'all' && cfg.category !== this.activeCategory) {
          continue;
        }
        const equipped =
          player.primaryWeapon === id || player.secondaryWeapon === id;
        const canAfford = !isBomb || player.money >= cfg.price;
        const dmgPct = Math.min(100, Math.round(((cfg.damage * (cfg.pellets ?? 1)) / 110) * 100));
        const rofPct = Math.min(100, Math.round((cfg.fireRate / 13) * 100));
        const accPct = Math.min(100, Math.round((1 - cfg.baseSpread / 0.07) * 100));

        cardsHtml += `
          <div class="buy-card ${equipped ? 'equipped' : ''} ${!canBuy || !canAfford ? 'disabled' : ''}" data-weapon="${id}">
            <div class="buy-card-top">
              <span class="buy-name">${cfg.name}</span>
              <span class="buy-price">${isBomb ? `$${cfg.price}` : 'FREE'}</span>
            </div>
            <div class="buy-silhouette">${getGearSilhouetteSvg(id)}</div>
            <div class="buy-stats">
              <div class="stat-row"><span>Урон</span><div class="stat-bar"><div style="width:${dmgPct}%"></div></div></div>
              <div class="stat-row"><span>Скорость</span><div class="stat-bar"><div style="width:${rofPct}%"></div></div></div>
              <div class="stat-row"><span>Точность</span><div class="stat-bar"><div style="width:${accPct}%"></div></div></div>
              <div class="stat-row"><span>Магазин</span><b>${cfg.magSize} / ${cfg.reserveMax}</b></div>
            </div>
            <div class="buy-action">${equipped ? 'ВЫБРАНО' : 'КУПИТЬ'}</div>
          </div>
        `;
      }
    }

    this.overlay.innerHTML = `
      <div class="menu-card buy-card-modal">
        <div class="buy-header">
          <div>
            <h2>МАГАЗИН ОРУЖИЯ</h2>
            <div class="buy-sub">${canBuy ? 'Выберите снаряжение' : 'Покупка доступна только в зоне спавна!'}</div>
          </div>
          <div class="buy-wallet">
            <span class="wallet-money">${moneyText}</span>
            <span class="wallet-armor">AP: ${player.armor}</span>
          </div>
        </div>
        <div class="tab-bar">${tabsHtml}</div>
        <div class="buy-grid">${cardsHtml}</div>
        <div class="menu-actions" style="margin-top:12px;">
          <button type="button" class="btn-secondary" id="btn-close-buy">ЗАКРЫТЬ (B)</button>
        </div>
      </div>
    `;

    this.overlay.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeCategory = (btn as HTMLElement).dataset
          .cat as typeof this.activeCategory;
        this.render(player, mode, canBuy);
      });
    });

    this.overlay.querySelectorAll('.buy-card[data-weapon]').forEach((card) => {
      card.addEventListener('click', () => {
        if (card.classList.contains('disabled')) return;
        const id = (card as HTMLElement).dataset.weapon as WeaponId;
        this.onBuyWeapon(id);
      });
    });

    const armorCard = this.overlay.querySelector('.buy-card[data-buy-armor]');
    armorCard?.addEventListener('click', () => {
      if (armorCard.classList.contains('disabled')) return;
      this.onBuyArmor();
    });

    const grenCard = this.overlay.querySelector('.buy-card[data-buy-grenade]');
    grenCard?.addEventListener('click', () => {
      if (grenCard.classList.contains('disabled')) return;
      this.onBuyGrenade();
    });

    const kitCard = this.overlay.querySelector('.buy-card[data-buy-kit]');
    kitCard?.addEventListener('click', () => {
      if (kitCard.classList.contains('disabled')) return;
      this.onBuyDefuseKit();
    });

    this.overlay.querySelector('#btn-close-buy')!.addEventListener('click', () => {
      this.onClose();
    });
  }
}
