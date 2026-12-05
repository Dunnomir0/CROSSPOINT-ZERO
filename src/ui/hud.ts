import { WEAPONS } from '../config/weapons';
import {
  CrosshairSettings,
  KillFeedEntry,
  MatchState,
  PlayerState,
  WeaponId,
} from '../core/types';
import { computeShotSpread, getPlayerAvailableWeapons } from '../core/weapons';

export class GameHUD {
  private root: HTMLElement;
  private scoreBlueEl!: HTMLElement;
  private scoreRedEl!: HTMLElement;
  private labelBlueEl!: HTMLElement;
  private labelRedEl!: HTMLElement;
  private timerEl!: HTMLElement;
  private killFeedEl!: HTMLElement;
  private hpBarEl!: HTMLElement;
  private hpTextEl!: HTMLElement;
  private armorTextEl!: HTMLElement;
  private moneyTextEl!: HTMLElement;
  private kitBadgeEl!: HTMLElement;
  private ammoEl!: HTMLElement;
  private grenadeBadgeEl!: HTMLElement;
  private weaponNameEl!: HTMLElement;
  private reloadBannerEl!: HTMLElement;
  private pointerHintEl!: HTMLElement;
  private announcementEl!: HTMLElement;
  private bombBannerEl!: HTMLElement;
  private bombActionEl!: HTMLElement;
  private bombProgressFillEl!: HTMLElement;
  private weaponSlotsEl!: HTMLElement;
  private crosshairEl!: HTMLElement;
  private crosshairLines: HTMLElement[] = [];
  private crosshairDotEl!: HTMLElement;
  private hitmarkerEl!: HTMLElement;
  private scopeEl!: HTMLElement;
  private damageVignetteEl!: HTMLElement;
  private respawnOverlayEl!: HTMLElement;
  private spectatorBannerEl!: HTMLElement;
  private spectatorNameEl!: HTMLElement;
  private spectatorStatsEl!: HTMLElement;
  private scoreboardEl!: HTMLElement;
  private fpsEl!: HTMLElement;
  private pingEl!: HTMLElement;
  private calloutEl!: HTMLElement;
  private currentPingMs: number | null = null;

  private hitmarkerTimer = 0;
  private lastKillFeedIds = '';
  private lastSlotsKey = '';
  private domCache = new Map<HTMLElement, string>();
  private lastCrosshairGap = -1;
  private lastActiveWeapon = '';
  private crosshairCfg: CrosshairSettings = {
    color: '#ffffff',
    length: 8,
    thickness: 2,
    gap: 6,
    centerDot: true,
    dynamic: true,
  };

  constructor(uiRoot: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'hud-root hidden';
    this.root.innerHTML = `
      <div class="damage-vignette"></div>
      <div class="sniper-scope hidden">
        <div class="scope-ring"></div>
        <div class="scope-line-h"></div>
        <div class="scope-line-v"></div>
      </div>

      <div class="hud-top-bar">
        <div class="team-score blue"><span class="label" id="hud-label-blue">СИНИЕ</span><span class="val" id="hud-score-blue">0</span></div>
        <div class="match-timer" id="hud-timer">05:00</div>
        <div class="team-score red"><span class="val" id="hud-score-red">0</span><span class="label" id="hud-label-red">КРАСНЫЕ</span></div>
      </div>

      <div class="hud-announcement hidden" id="hud-announcement"></div>
      <div class="hud-bomb-banner hidden" id="hud-bomb-banner"></div>

      <div class="hud-fps" id="hud-fps">60 FPS</div>
      <div class="hud-fps hidden" id="hud-ping" style="transform:translateX(76px);">PING --</div>
      <div class="hud-callout" id="hud-callout">Мид</div>
      <div class="kill-feed" id="hud-kill-feed"></div>

      <div class="crosshair" id="hud-crosshair">
        <span class="ch-line ch-top"></span>
        <span class="ch-line ch-bottom"></span>
        <span class="ch-line ch-left"></span>
        <span class="ch-line ch-right"></span>
        <span class="ch-dot"></span>
      </div>

      <div class="hitmarker hidden" id="hud-hitmarker"></div>

      <div class="reload-banner hidden" id="hud-reload">ПЕРЕЗАРЯДКА...</div>
      <div class="bomb-action-bar hidden" id="hud-bomb-action">
        <div class="bomb-action-label">УСТАНОВКА БОМБЫ...</div>
        <div class="bomb-progress-track"><div class="bomb-progress-fill" id="hud-bomb-fill"></div></div>
      </div>
      <div class="pointer-hint hidden" id="hud-pointer-hint">Кликните по экрану для захвата прицела • B — магазин • ESC — пауза</div>
      <div class="respawn-overlay hidden" id="hud-respawn"></div>
      <div class="spectator-banner hidden" id="hud-spectator">
        <div class="spec-tag">НАБЛЮДЕНИЕ • ЛКМ/ПКМ (A/D) — переключение</div>
        <div class="spec-name" id="hud-spec-name">Союзник</div>
        <div class="spec-stats" id="hud-spec-stats">HP 100 | AP 0 | $800</div>
      </div>

      <div class="hud-bottom-left">
        <div class="hp-row">
          <div class="hp-label">HP <span id="hud-hp-text">100</span></div>
          <div class="armor-label">AP <span id="hud-armor-text">0</span></div>
        </div>
        <div class="hp-track"><div class="hp-fill" id="hud-hp-bar"></div></div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div class="money-label hidden" id="hud-money">$800</div>
          <div class="kit-badge hidden" id="hud-kit">✂ КИТ</div>
        </div>
      </div>

      <div class="hud-bottom-right" id="hud-ammo-panel">
        <div class="weapon-name" id="hud-weapon-name">АК-Вокс</div>
        <div class="ammo-count" id="hud-ammo">30 / 120</div>
        <div class="grenade-badge hidden" id="hud-grenades">Граната [G]: 1</div>
        <div class="weapon-slots" id="hud-weapon-slots"></div>
      </div>

      <div class="scoreboard-overlay hidden" id="hud-scoreboard"></div>
    `;

    uiRoot.appendChild(this.root);

    this.scoreBlueEl = this.root.querySelector('#hud-score-blue')!;
    this.scoreRedEl = this.root.querySelector('#hud-score-red')!;
    this.labelBlueEl = this.root.querySelector('#hud-label-blue')!;
    this.labelRedEl = this.root.querySelector('#hud-label-red')!;
    this.timerEl = this.root.querySelector('#hud-timer')!;
    this.killFeedEl = this.root.querySelector('#hud-kill-feed')!;
    this.hpBarEl = this.root.querySelector('#hud-hp-bar')!;
    this.hpTextEl = this.root.querySelector('#hud-hp-text')!;
    this.armorTextEl = this.root.querySelector('#hud-armor-text')!;
    this.moneyTextEl = this.root.querySelector('#hud-money')!;
    this.kitBadgeEl = this.root.querySelector('#hud-kit')!;
    this.ammoEl = this.root.querySelector('#hud-ammo')!;
    this.grenadeBadgeEl = this.root.querySelector('#hud-grenades')!;
    this.weaponNameEl = this.root.querySelector('#hud-weapon-name')!;
    this.reloadBannerEl = this.root.querySelector('#hud-reload')!;
    this.pointerHintEl = this.root.querySelector('#hud-pointer-hint')!;
    this.announcementEl = this.root.querySelector('#hud-announcement')!;
    this.bombBannerEl = this.root.querySelector('#hud-bomb-banner')!;
    this.bombActionEl = this.root.querySelector('#hud-bomb-action')!;
    this.bombProgressFillEl = this.root.querySelector('#hud-bomb-fill')!;
    this.weaponSlotsEl = this.root.querySelector('#hud-weapon-slots')!;
    this.crosshairEl = this.root.querySelector('#hud-crosshair')!;
    this.crosshairLines = Array.from(this.crosshairEl.querySelectorAll('.ch-line'));
    this.crosshairDotEl = this.crosshairEl.querySelector('.ch-dot')!;
    this.hitmarkerEl = this.root.querySelector('#hud-hitmarker')!;
    this.scopeEl = this.root.querySelector('.sniper-scope')!;
    this.damageVignetteEl = this.root.querySelector('.damage-vignette')!;
    this.respawnOverlayEl = this.root.querySelector('#hud-respawn')!;
    this.spectatorBannerEl = this.root.querySelector('#hud-spectator')!;
    this.spectatorNameEl = this.root.querySelector('#hud-spec-name')!;
    this.spectatorStatsEl = this.root.querySelector('#hud-spec-stats')!;
    this.scoreboardEl = this.root.querySelector('#hud-scoreboard')!;
    this.fpsEl = this.root.querySelector('#hud-fps')!;
    this.pingEl = this.root.querySelector('#hud-ping')!;
    this.calloutEl = this.root.querySelector('#hud-callout')!;
  }

  public setPing(pingMs: number | null): void {
    this.currentPingMs = pingMs;
    if (pingMs === null) {
      this.pingEl.classList.add('hidden');
    } else {
      this.pingEl.classList.remove('hidden');
      this.setText(this.pingEl, `${pingMs} мс`);
    }
  }

  public applyCrosshairSettings(cfg: CrosshairSettings): void {
    this.crosshairCfg = { ...cfg };
    const [top, bottom, left, right] = this.crosshairLines;

    for (const line of this.crosshairLines) {
      line.style.background = cfg.color;
    }
    top.style.width = `${cfg.thickness}px`;
    top.style.height = `${cfg.length}px`;
    bottom.style.width = `${cfg.thickness}px`;
    bottom.style.height = `${cfg.length}px`;
    left.style.width = `${cfg.length}px`;
    left.style.height = `${cfg.thickness}px`;
    right.style.width = `${cfg.length}px`;
    right.style.height = `${cfg.thickness}px`;

    this.crosshairDotEl.style.background = cfg.color;
    this.crosshairDotEl.classList.toggle('hidden', !cfg.centerDot);
  }

  public setFpsVisible(visible: boolean): void {
    this.fpsEl.classList.toggle('hidden', !visible);
  }

  public setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  public setTouchLayout(isTouch: boolean): void {
    this.root.classList.toggle('touch-layout', isTouch);
  }

  public setPointerHintVisible(visible: boolean, allowBuy = true): void {
    this.pointerHintEl.classList.toggle('hidden', !visible);
    if (visible) {
      this.pointerHintEl.textContent = allowBuy
        ? 'Кликните по экрану для захвата прицела • B — магазин • ESC — пауза'
        : 'Кликните по экрану для захвата прицела • ESC — пауза';
    }
  }

  public setScoreboardVisible(visible: boolean): void {
    this.scoreboardEl.classList.toggle('hidden', !visible);
  }

  public triggerHitmarker(headshot: boolean): void {
    this.hitmarkerTimer = headshot ? 0.22 : 0.14;
    this.hitmarkerEl.classList.remove('hidden', 'headshot');
    if (headshot) this.hitmarkerEl.classList.add('headshot');
  }

  public updateFps(fps: number): void {
    this.fpsEl.textContent = `${Math.round(fps)} FPS`;
  }

  public setCallout(zone: string): void {
    this.calloutEl.textContent = zone;
    this.calloutEl.classList.toggle('hidden', !zone);
  }

  private setText(el: HTMLElement, text: string): void {
    if (this.domCache.get(el) === text) return;
    this.domCache.set(el, text);
    el.textContent = text;
  }

  public update(
    match: MatchState,
    players: PlayerState[],
    localPlayer: PlayerState | undefined,
    elapsedTime: number,
    dt: number,
    spectateTarget?: PlayerState
  ): void {
    // Score bar labels by mode
    if (match.mode === 'zombie') {
      this.setText(this.labelBlueEl, 'ЛЮДИ');
      this.setText(this.labelRedEl, 'ЗОМБИ');
      this.setText(
        this.scoreBlueEl,
        String(players.filter((p) => p.team !== 'zombie' && p.alive).length)
      );
      this.setText(
        this.scoreRedEl,
        String(players.filter((p) => p.team === 'zombie').length)
      );
    } else if (match.mode === 'gungame') {
      this.setText(this.labelBlueEl, 'ЛИДЕР');
      this.setText(this.labelRedEl, 'ВЫ');
      const top = Math.max(...players.map((p) => p.gunGameLevel + 1), 1);
      this.setText(this.scoreBlueEl, `${top}`);
      this.setText(this.scoreRedEl, `${(localPlayer?.gunGameLevel ?? 0) + 1}`);
    } else if (match.mode === 'bomb') {
      this.setText(this.labelBlueEl, 'СПЕЦНАЗ');
      this.setText(this.labelRedEl, 'ТЕРРОРИСТЫ');
      this.setText(this.scoreBlueEl, String(match.scoreBlue));
      this.setText(this.scoreRedEl, String(match.scoreRed));
    } else {
      this.setText(this.labelBlueEl, 'СИНИЕ');
      this.setText(this.labelRedEl, 'КРАСНЫЕ');
      this.setText(this.scoreBlueEl, String(match.scoreBlue));
      this.setText(this.scoreRedEl, String(match.scoreRed));
    }

    const mins = Math.floor(match.timeRemaining / 60);
    const secs = Math.floor(match.timeRemaining % 60);
    if (match.mode === 'bomb' && match.bomb.status === 'planted') {
      this.setText(this.timerEl, '💣');
      this.timerEl.classList.add('bomb-active');
    } else {
      this.setText(
        this.timerEl,
        `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      );
      this.timerEl.classList.remove('bomb-active');
    }

    // Announcement (Freeze-time, Zombie countdown, Round winner, Planted)
    if (
      match.announcement &&
      (match.freezeTimer > 0 ||
        match.roundOverTimer > 0 ||
        match.mode === 'zombie' ||
        (match.mode === 'bomb' &&
          match.bomb.status === 'planted' &&
          match.bomb.fuseRemaining > match.bomb.maxFuse - 2.6))
    ) {
      this.announcementEl.classList.remove('hidden');
      this.announcementEl.textContent = match.announcement;
    } else if (localPlayer && localPlayer.spawnProtectionTimer > 0) {
      this.announcementEl.classList.remove('hidden');
      this.announcementEl.textContent = `ЗАЩИТА СПАВНА (${localPlayer.spawnProtectionTimer.toFixed(1)} с)`;
    } else {
      this.announcementEl.classList.add('hidden');
    }

    // Blinking bomb icon ONLY (no timer, no site A/B)
    if (match.mode === 'bomb' && match.bomb.status === 'planted') {
      this.bombBannerEl.classList.remove('hidden');
      this.bombBannerEl.textContent = '💣';
    } else {
      this.bombBannerEl.classList.add('hidden');
    }

    if (match.mode === 'bomb' && match.bomb.actionType !== 'none') {
      this.bombActionEl.classList.remove('hidden');
      const label = this.bombActionEl.querySelector('.bomb-action-label')!;
      label.textContent =
        match.bomb.actionType === 'planting'
          ? 'УСТАНОВКА БОМБЫ...'
          : 'ОБЕЗВРЕЖИВАНИЕ...';
      this.bombProgressFillEl.style.width = `${Math.min(100, match.bomb.actionProgress * 100)}%`;
    } else {
      this.bombActionEl.classList.add('hidden');
    }

    this.updateKillFeed(match.killFeed);

    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer -= dt;
      if (this.hitmarkerTimer <= 0) {
        this.hitmarkerEl.classList.add('hidden');
      }
    }

    if (!localPlayer) return;

    const hpPct = Math.max(0, Math.min(100, (localPlayer.hp / localPlayer.maxHp) * 100));
    this.hpBarEl.style.width = `${hpPct}%`;
    this.hpBarEl.style.background =
      localPlayer.team === 'zombie'
        ? '#4ade80'
        : hpPct > 50
          ? '#22c55e'
          : hpPct > 25
            ? '#f59e0b'
            : '#ef4444';
    this.hpTextEl.textContent = String(localPlayer.hp);
    this.armorTextEl.textContent = String(localPlayer.armor);

    this.moneyTextEl.classList.toggle('hidden', match.mode !== 'bomb');
    this.moneyTextEl.textContent = `$${localPlayer.money}`;
    this.kitBadgeEl.classList.toggle(
      'hidden',
      !(
        match.mode === 'bomb' &&
        (localPlayer.hasDefuseKit || localPlayer.hasBomb)
      )
    );
    if (localPlayer.hasBomb) {
      this.kitBadgeEl.textContent = '💣 C4 [5]';
    } else if (localPlayer.hasDefuseKit) {
      this.kitBadgeEl.textContent = '✂ ДИФЬЮЗЫ';
    }

    const dmgAge = elapsedTime - localPlayer.lastDamageTime;
    const dmgAlpha = dmgAge >= 0 && dmgAge < 0.45 ? (1 - dmgAge / 0.45) * 0.55 : 0;
    this.damageVignetteEl.style.opacity = String(dmgAlpha);

    if (!localPlayer.alive) {
      if (spectateTarget && spectateTarget.alive) {
        this.respawnOverlayEl.classList.add('hidden');
        this.spectatorBannerEl.classList.remove('hidden');
        this.spectatorNameEl.textContent = spectateTarget.name;
        const wName = WEAPONS[spectateTarget.activeWeapon].shortName;
        const moneyStr =
          match.mode === 'bomb' ? ` | $${spectateTarget.money}` : '';
        this.spectatorStatsEl.textContent = `HP ${spectateTarget.hp} | AP ${spectateTarget.armor} | ${wName}${moneyStr}`;
      } else {
        this.spectatorBannerEl.classList.add('hidden');
        this.respawnOverlayEl.classList.remove('hidden');
        this.respawnOverlayEl.textContent =
          match.mode === 'bomb'
            ? 'Наблюдение за раундом...'
            : `Возрождение через ${Math.max(0.1, localPlayer.respawnTimer).toFixed(1)} с...`;
      }
    } else {
      this.respawnOverlayEl.classList.add('hidden');
      this.spectatorBannerEl.classList.add('hidden');
    }

    const wCfg = WEAPONS[localPlayer.activeWeapon];
    const slot = localPlayer.weapons[localPlayer.activeWeapon];
    this.setText(this.weaponNameEl, wCfg.name);
    this.setText(
      this.ammoEl,
      wCfg.isMelee ? '∞' : `${slot.ammoInMag} / ${slot.reserveAmmo}`
    );
    this.grenadeBadgeEl.classList.toggle(
      'hidden',
      localPlayer.grenades <= 0 || localPlayer.team === 'zombie'
    );
    this.setText(this.grenadeBadgeEl, `Граната [G]: ${localPlayer.grenades}`);

    this.reloadBannerEl.classList.toggle('hidden', !localPlayer.reloading);

    // Dynamic available weapon slots
    const available = getPlayerAvailableWeapons(localPlayer, match.mode);
    const slotsKey = available.join(',');
    const slotsChanged = slotsKey !== this.lastSlotsKey;
    if (slotsChanged) {
      this.lastSlotsKey = slotsKey;
      this.weaponSlotsEl.innerHTML = available
        .map(
          (id, idx) =>
            `<div class="w-slot" data-weapon="${id}"><span>${id === 'c4' ? 5 : idx + 1}</span> ${WEAPONS[id].shortName}</div>`
        )
        .join('');
    }
    if (slotsChanged || this.lastActiveWeapon !== localPlayer.activeWeapon) {
      this.lastActiveWeapon = localPlayer.activeWeapon;
      this.weaponSlotsEl.querySelectorAll('.w-slot').forEach((el) => {
        const id = (el as HTMLElement).dataset.weapon as WeaponId;
        el.classList.toggle('active', id === localPlayer.activeWeapon);
      });
    }

    const scoped = localPlayer.alive && localPlayer.aiming && wCfg.hasScopeOverlay;
    this.scopeEl.classList.toggle('hidden', !scoped);
    this.crosshairEl.classList.toggle('hidden', !localPlayer.alive || scoped);

    if (localPlayer.alive && !scoped) {
      const spread = this.crosshairCfg.dynamic ? computeShotSpread(localPlayer) : 0;
      const gap = Math.round(
        this.crosshairCfg.gap + (this.crosshairCfg.dynamic ? spread * 380 : 0)
      );
      if (gap !== this.lastCrosshairGap) {
        this.lastCrosshairGap = gap;
        const halfThick = Math.floor(this.crosshairCfg.thickness / 2);
        const len = this.crosshairCfg.length;

        this.crosshairLines[0].style.transform = `translate(${-halfThick}px, ${-(gap + len)}px)`;
        this.crosshairLines[1].style.transform = `translate(${-halfThick}px, ${gap}px)`;
        this.crosshairLines[2].style.transform = `translate(${-(gap + len)}px, ${-halfThick}px)`;
        this.crosshairLines[3].style.transform = `translate(${gap}px, ${-halfThick}px)`;
      }
    }

    if (!this.scoreboardEl.classList.contains('hidden')) {
      this.renderScoreboard(players, localPlayer.id, match);
    }
  }

  private updateKillFeed(entries: KillFeedEntry[]): void {
    const key = entries.map((e) => e.id).join(',');
    if (key === this.lastKillFeedIds) return;
    this.lastKillFeedIds = key;

    this.killFeedEl.innerHTML = entries
      .map((e) => {
        const wShort = WEAPONS[e.weapon].shortName;
        const hs = e.headshot ? '<span class="kf-hs">HS</span>' : '';
        return `<div class="kf-item">
          <span class="kf-name ${e.killerTeam}">${e.killerName}</span>
          <span class="kf-weapon">[${wShort}]${hs}</span>
          <span class="kf-name ${e.victimTeam}">${e.victimName}</span>
        </div>`;
      })
      .join('');
  }

  public renderScoreboard(
    players: PlayerState[],
    localId: string,
    match: MatchState
  ): void {
    const renderTeam = (team: 'blue' | 'red' | 'zombie', title: string) => {
      const list = players
        .filter((p) => p.team === team)
        .sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths);
      if (list.length === 0) return '';
      const rows = list
        .map((p) => {
          const icon =
            match.mode === 'bomb'
              ? p.hasBomb
                ? ' 💣'
                : p.hasDefuseKit
                  ? ' ✂'
                  : ''
              : '';
          const status = p.alive ? '' : ' <span class="sb-dead">☠</span>';
          const moneyCol = match.mode === 'bomb' ? `<td>$${p.money}</td>` : '<td>—</td>';
          const pingVal =
            p.pingMs !== undefined
              ? `${p.pingMs}`
              : p.id === localId && this.currentPingMs !== null
                ? `${this.currentPingMs}`
                : p.isBot
                  ? 'BOT'
                  : '—';
          return `<tr class="${p.id === localId ? 'is-local' : ''} ${!p.alive ? 'is-dead' : ''}">
            <td>${p.name}${icon}${status}</td>
            <td>${p.kills}</td>
            <td>${p.assists}</td>
            <td>${p.deaths}</td>
            ${moneyCol}
            <td>${pingVal}</td>
            <td><b>${p.score}</b></td>
          </tr>`;
        })
        .join('');
      return `<div class="sb-team ${team}">
        <h3>${title}</h3>
        <table>
          <thead><tr><th>Игрок</th><th>K</th><th>A</th><th>D</th><th>$</th><th>Пинг</th><th>Очки</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
    };

    const gridHtml =
      match.mode === 'zombie'
        ? renderTeam('blue', 'ЛЮДИ') + renderTeam('zombie', 'ЗОМБИ')
        : match.mode === 'bomb'
          ? renderTeam('blue', 'СПЕЦНАЗ (CT)') + renderTeam('red', 'ТЕРРОРИСТЫ (T)')
          : renderTeam('blue', 'СИНИЕ') + renderTeam('red', 'КРАСНЫЕ');

    this.scoreboardEl.innerHTML = `
      <div class="sb-card">
        <div class="sb-title">ТАБЛИЦА СЧЁТА</div>
        <div class="sb-grid">${gridHtml}</div>
      </div>
    `;
  }
}
