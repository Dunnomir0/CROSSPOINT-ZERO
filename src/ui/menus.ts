import {
  BOT_DIFFICULTY_CONFIG,
  DEFAULT_MATCH_RULES,
  MODE_INFO,
} from '../config/game';
import { SkinId } from '../config/skins';
import {
  AimMode,
  BotDifficulty,
  ControlMode,
  CrouchMode,
  GameMode,
  GameSettings,
  GraphicsQuality,
  MatchRules,
  MatchState,
  PlayerState,
  Team,
  WeaponId,
} from '../core/types';
import { MAPS, getDefaultMapForMode, getMapById } from '../maps';
import { LobbyRoom, LobbyStateStore } from '../network/lobbyState';
import { InventoryCategory, renderInventoryTabHtml } from './lobbyInventory';

export interface MenuCallbacks {
  onStartMatch: (
    team: Team,
    mode: GameMode,
    mapId: string,
    difficulty: BotDifficulty,
    rules: MatchRules
  ) => void;
  onStartNetworkMatch?: (room: LobbyRoom, difficulty: BotDifficulty) => void;
  onMapPreviewChanged: (mapId: string, mode: GameMode) => void;
  onResume: () => void;
  onExitToMenu: () => void;
  onSettingsChanged: (settings: GameSettings) => void;
  onMatchRulesChanged: (rules: MatchRules) => void;
  onOpenHudCustomizer?: () => void;
  onReloadTextures?: () => void;
}

type MainLobbyTab = 'play' | 'inventory' | 'friends' | 'settings';
type PlaySubTab = 'bots' | 'lan' | 'private' | 'matchmaking';
type SettingsSubTab = 'crosshair' | 'controls' | 'graphics' | 'network';

export class GameMenus {
  public readonly lobbyState = new LobbyStateStore();

  private container: HTMLElement;
  private startScreen: HTMLElement;
  private pauseScreen: HTMLElement;
  private endScreen: HTMLElement;
  private settingsModal: HTMLElement;
  private matchRulesModal: HTMLElement;
  private toastEl: HTMLElement;
  private toastTimer: number | null = null;

  private mainTab: MainLobbyTab = 'play';
  private playSubTab: PlaySubTab = 'bots';
  private mmView: 'quick' | 'servers' = 'quick';
  private invCategory: InventoryCategory = 'rifle';
  private invWeaponId: WeaponId = 'assault_rifle';
  private settingsTab: SettingsSubTab = 'crosshair';

  private selectedTeam: Team | 'random' = 'blue';
  private selectedMode: GameMode = 'tdm';
  private selectedMapId: string = getDefaultMapForMode('tdm').id;
  private selectedDifficulty: BotDifficulty = 'normal';
  private settings: GameSettings;
  private matchRules: MatchRules;
  public matchRulesLocked = false;
  private callbacks: MenuCallbacks;

  private editingNickname = false;
  private joinCodeInput = '';
  private mmTimerId: number | null = null;

  constructor(
    uiRoot: HTMLElement,
    initialSettings: GameSettings,
    initialRules: MatchRules,
    callbacks: MenuCallbacks
  ) {
    this.settings = JSON.parse(JSON.stringify(initialSettings));
    this.matchRules = { ...initialRules };
    this.callbacks = callbacks;

    this.container = document.createElement('div');
    this.container.className = 'menus-root';

    this.startScreen = document.createElement('div');
    this.pauseScreen = document.createElement('div');
    this.endScreen = document.createElement('div');
    this.settingsModal = document.createElement('div');
    this.matchRulesModal = document.createElement('div');
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'lobby-toast hidden';

    this.container.append(
      this.startScreen,
      this.pauseScreen,
      this.endScreen,
      this.settingsModal,
      this.matchRulesModal,
      this.toastEl
    );
    uiRoot.appendChild(this.container);

    this.lobbyState.onNetworkError = (msg) => this.showToast(msg);
    this.lobbyState.onStoreUpdated = () => {
      if (this.startScreen.classList.contains('hidden')) return;
      const topPill = this.startScreen.querySelector('#so2-net-pill');
      if (topPill) {
        topPill.className = `so2-net-pill ${this.lobbyState.connectionStatus}`;
        const span = topPill.querySelector('#so2-net-msg');
        if (span) span.textContent = this.lobbyState.connectionMessage;
      }
      const activeEl = document.activeElement as HTMLElement | null;
      const isTyping =
        activeEl &&
        (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') &&
        this.startScreen.contains(activeEl);
      if (!isTyping && this.mainTab === 'play') {
        if (
          this.lobbyState.currentRoom &&
          (this.playSubTab === 'matchmaking' || this.playSubTab === 'bots')
        ) {
          this.playSubTab =
            this.lobbyState.currentRoom.kind === 'lan' ? 'lan' : 'private';
        }
        const body = this.startScreen.querySelector('#so2-content') as HTMLElement | null;
        if (body) this.renderPlayTab(body);
      }
    };

    // Handle ?room=CODE&server=URL invite URL if present
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const roomCode = params.get('room');
      const serverUrl = params.get('server');
      if (serverUrl) {
        this.lobbyState.updateNetworkSettings({ serverUrl });
      }
      if (roomCode) {
        this.playSubTab = 'private';
        void this.lobbyState.joinRoomByCodeAsync(
          roomCode,
          'online',
          serverUrl || undefined
        );
      }
    }

    this.buildStartScreen();
    this.buildPauseScreen();
    this.settingsModal.className = 'menu-overlay hidden';
    this.matchRulesModal.className = 'menu-overlay hidden';
    this.endScreen.className = 'menu-overlay hidden';
  }

  private showToast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
      this.toastTimer = null;
    }, 2400);
  }

  private copyText(text: string, okMsg: string): void {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(
        () => this.showToast(okMsg),
        () => this.showToast(okMsg)
      );
    } else {
      this.showToast(okMsg);
    }
  }

  private emitSettings(): void {
    this.callbacks.onSettingsChanged(JSON.parse(JSON.stringify(this.settings)));
  }

  private buildStartScreen(): void {
    this.startScreen.className = 'menu-overlay so2-lobby-overlay';
    const prof = this.lobbyState.profile;
    const netStatus = this.lobbyState.connectionStatus;
    const statusDotClass =
      netStatus === 'connected'
        ? 'online'
        : netStatus === 'connecting'
          ? 'connecting'
          : 'offline';

    const navItems: Array<{ id: MainLobbyTab; icon: string; label: string }> = [
      { id: 'play', icon: '▶', label: 'ИГРАТЬ' },
      { id: 'inventory', icon: '🔫', label: 'ИНВЕНТАРЬ' },
      { id: 'friends', icon: '👥', label: 'ДРУЗЬЯ' },
      { id: 'settings', icon: '⚙', label: 'НАСТРОЙКИ' },
    ];

    const navHtml = navItems
      .map(
        (n) => `
      <button type="button" class="so2-nav-btn ${this.mainTab === n.id ? 'active' : ''}" data-main-tab="${n.id}">
        <span class="so2-nav-ico">${n.icon}</span>
        <span class="so2-nav-lbl">${n.label}</span>
      </button>`
      )
      .join('');

    const nickHtml = this.editingNickname
      ? `<div class="so2-nick-edit">
           <input type="text" id="so2-nick-input" maxlength="18" value="${prof.nickname.replace(/"/g, '&quot;')}" />
           <button type="button" class="pill-btn active" id="so2-nick-save">OK</button>
         </div>`
      : `<button type="button" class="so2-nick-btn" id="so2-nick-trigger" title="Нажмите, чтобы изменить никнейм">
           <span class="so2-nick-name">${prof.nickname}</span>
           <span class="so2-nick-edit-ico">✎</span>
         </button>`;

    const initials = prof.nickname.slice(0, 2).toUpperCase();

    this.startScreen.innerHTML = `
      <img class="lobby-splash-img" src="./assets/crosspoint-zero-splash.jpg" alt="CROSSPOINT:ZERO" />
      <div class="so2-shell">
        <aside class="so2-sidebar">
          <div class="so2-brand">
            <div class="so2-brand-mark">CP:<span>0</span></div>
          </div>
          <nav class="so2-nav">${navHtml}</nav>
        </aside>

        <div class="so2-main">
          <header class="so2-topbar">
            <div class="so2-profile">
              <div class="so2-avatar">${initials}</div>
              <div class="so2-profile-meta">
                <div class="so2-profile-row">
                  ${nickHtml}
                  <span class="so2-player-id">${prof.playerId}</span>
                </div>
                <div class="so2-session-stats">
                  Убийства: <b>${prof.kills}</b> • Победы: <b>${prof.wins}</b>
                </div>
              </div>
            </div>
            <div class="so2-topbar-right">
              <div class="so2-net-pill ${statusDotClass}" id="so2-net-pill">
                <span class="so2-net-dot"></span>
                <span id="so2-net-msg">${this.lobbyState.connectionMessage}</span>
              </div>
              <div class="so2-title-chip">CROSSPOINT:<span>ZERO</span></div>
            </div>
          </header>

          <section class="so2-content" id="so2-content"></section>
        </div>
      </div>
    `;

    // Bind main nav
    this.startScreen.querySelectorAll('[data-main-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = (btn as HTMLElement).dataset.mainTab as MainLobbyTab;
        if (next !== this.mainTab) {
          this.mainTab = next;
          this.buildStartScreen();
        }
      });
    });

    // Bind nickname edit
    const nickTrigger = this.startScreen.querySelector('#so2-nick-trigger');
    nickTrigger?.addEventListener('click', () => {
      this.editingNickname = true;
      this.buildStartScreen();
      const inp = this.startScreen.querySelector('#so2-nick-input') as HTMLInputElement | null;
      inp?.focus();
      inp?.select();
    });

    const saveNick = () => {
      const inp = this.startScreen.querySelector('#so2-nick-input') as HTMLInputElement | null;
      if (inp) {
        this.lobbyState.updateNickname(inp.value);
      }
      this.editingNickname = false;
      this.buildStartScreen();
    };
    this.startScreen.querySelector('#so2-nick-save')?.addEventListener('click', saveNick);
    this.startScreen.querySelector('#so2-nick-input')?.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') saveNick();
      if ((e as KeyboardEvent).key === 'Escape') {
        this.editingNickname = false;
        this.buildStartScreen();
      }
    });

    const contentEl = this.startScreen.querySelector('#so2-content') as HTMLElement;
    if (this.mainTab === 'play') {
      this.renderPlayTab(contentEl);
    } else if (this.mainTab === 'inventory') {
      this.renderInventoryTab(contentEl);
    } else if (this.mainTab === 'friends') {
      this.renderFriendsTab(contentEl);
    } else {
      this.renderLobbySettingsTab(contentEl);
    }
  }

  private renderPlayTab(root: HTMLElement): void {
    const subTabs: Array<{ id: PlaySubTab; label: string }> = [
      { id: 'bots', label: 'С БОТАМИ' },
      { id: 'lan', label: 'ЛОКАЛЬНАЯ СЕТЬ (LAN)' },
      { id: 'private', label: 'ОНЛАЙН С ДРУЗЬЯМИ' },
      { id: 'matchmaking', label: 'ПОИСК МАТЧА / СЕРВЕРЫ' },
    ];

    const subTabBar = subTabs
      .map(
        (t) =>
          `<button type="button" class="so2-subtab ${this.playSubTab === t.id ? 'active' : ''}" data-play-sub="${t.id}">${t.label}</button>`
      )
      .join('');

    let bodyHtml = '';
    if (
      this.lobbyState.currentRoom &&
      (this.playSubTab === 'lan' || this.playSubTab === 'private')
    ) {
      bodyHtml = this.renderWaitingRoomHtml(this.lobbyState.currentRoom);
    } else if (this.playSubTab === 'bots') {
      bodyHtml = this.renderBotsPlayHtml();
    } else if (this.playSubTab === 'lan') {
      bodyHtml = this.renderLanPlayHtml();
    } else if (this.playSubTab === 'private') {
      bodyHtml = this.renderPrivatePlayHtml();
    } else {
      bodyHtml = this.renderMatchmakingHtml();
    }

    root.innerHTML = `
      <div class="so2-play-wrap">
        <div class="so2-subtabs">${subTabBar}</div>
        <div class="so2-play-body">${bodyHtml}</div>
      </div>
    `;

    root.querySelectorAll('[data-play-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.playSubTab = (btn as HTMLElement).dataset.playSub as PlaySubTab;
        if (this.playSubTab === 'matchmaking' || this.playSubTab === 'lan') {
          void this.lobbyState.ensureConnected(
            this.playSubTab === 'lan' ? 'lan' : 'online'
          );
        }
        this.renderPlayTab(root);
      });
    });

    if (
      this.lobbyState.currentRoom &&
      (this.playSubTab === 'lan' || this.playSubTab === 'private')
    ) {
      this.bindWaitingRoomEvents(root);
    } else if (this.playSubTab === 'bots') {
      this.bindBotsPlayEvents(root);
    } else if (this.playSubTab === 'lan') {
      this.bindLanPlayEvents(root);
    } else if (this.playSubTab === 'private') {
      this.bindPrivatePlayEvents(root);
    } else {
      this.bindMatchmakingEvents(root);
    }
  }

  private renderBotsPlayHtml(): string {
    const modeCards = (Object.keys(MODE_INFO) as GameMode[])
      .map((m) => {
        const info = MODE_INFO[m];
        return `<button type="button" class="lobby-card ${this.selectedMode === m ? 'active' : ''}" data-mode="${m}">
          <div class="lobby-card-title">${info.name}</div>
          <div class="lobby-card-desc">${info.shortDesc}</div>
        </button>`;
      })
      .join('');

    const mapCards = MAPS.map(
      (mp) => `<button type="button" class="lobby-card ${this.selectedMapId === mp.id ? 'active' : ''}" data-map="${mp.id}">
        <div class="lobby-card-title">${mp.name} <span class="map-size">${mp.sizeLabel}</span></div>
        <div class="lobby-card-desc">${mp.description}</div>
      </button>`
    ).join('');

    const diffBtns = (Object.keys(BOT_DIFFICULTY_CONFIG) as BotDifficulty[])
      .map(
        (d) =>
          `<button type="button" class="pill-btn ${this.selectedDifficulty === d ? 'active' : ''}" data-diff="${d}">${BOT_DIFFICULTY_CONFIG[d].label}</button>`
      )
      .join('');

    const hideTeam =
      this.selectedMode === 'gungame' || this.selectedMode === 'zombie';

    return `
      <div class="so2-bots-panel">
        <div class="lobby-grid">
          <div class="lobby-section">
            <div class="lobby-label">РЕЖИМ ИГРЫ</div>
            <div class="lobby-cards-grid">${modeCards}</div>
          </div>
          <div class="lobby-section">
            <div class="lobby-label">КАРТА</div>
            <div class="lobby-cards-grid">${mapCards}</div>
          </div>
        </div>

        <div class="lobby-footer">
          <div class="lobby-options">
            <div class="opt-group ${hideTeam ? 'hidden' : ''}" id="lobby-team-group">
              <span class="opt-label">Команда:</span>
              <button type="button" class="team-btn blue ${this.selectedTeam === 'blue' ? 'active' : ''}" data-team="blue">СИНИЕ</button>
              <button type="button" class="team-btn red ${this.selectedTeam === 'red' ? 'active' : ''}" data-team="red">КРАСНЫЕ</button>
              <button type="button" class="team-btn random ${this.selectedTeam === 'random' ? 'active' : ''}" data-team="random">🎲 СЛУЧАЙНО</button>
            </div>
            <div class="opt-group">
              <span class="opt-label">Боты:</span>
              ${diffBtns}
            </div>
            <button type="button" class="btn-secondary so2-rules-btn" id="btn-open-match-rules">🛠 НАСТРОЙКИ МАТЧА</button>
          </div>
          <button type="button" class="btn-primary lobby-play-btn" id="btn-play">В БОЙ</button>
        </div>
      </div>
    `;
  }

  private bindBotsPlayEvents(root: HTMLElement): void {
    root.querySelectorAll('[data-mode]').forEach((el) => {
      el.addEventListener('click', () => {
        this.selectedMode = (el as HTMLElement).dataset.mode as GameMode;
        root.querySelectorAll('[data-mode]').forEach((b) =>
          b.classList.toggle('active', b === el)
        );
        this.selectedMapId = getDefaultMapForMode(this.selectedMode).id;
        root.querySelectorAll('[data-map]').forEach((b) =>
          b.classList.toggle(
            'active',
            (b as HTMLElement).dataset.map === this.selectedMapId
          )
        );
        this.callbacks.onMapPreviewChanged(this.selectedMapId, this.selectedMode);
        const teamGroup = root.querySelector('#lobby-team-group');
        teamGroup?.classList.toggle(
          'hidden',
          this.selectedMode === 'gungame' || this.selectedMode === 'zombie'
        );
      });
    });

    root.querySelectorAll('[data-map]').forEach((el) => {
      el.addEventListener('click', () => {
        this.selectedMapId = (el as HTMLElement).dataset.map!;
        root.querySelectorAll('[data-map]').forEach((b) =>
          b.classList.toggle('active', b === el)
        );
        this.callbacks.onMapPreviewChanged(this.selectedMapId, this.selectedMode);
      });
    });

    root.querySelectorAll('[data-team]').forEach((el) => {
      el.addEventListener('click', () => {
        this.selectedTeam = (el as HTMLElement).dataset.team as Team | 'random';
        root.querySelectorAll('[data-team]').forEach((b) =>
          b.classList.toggle('active', b === el)
        );
      });
    });

    root.querySelectorAll('[data-diff]').forEach((el) => {
      el.addEventListener('click', () => {
        this.selectedDifficulty = (el as HTMLElement).dataset
          .diff as BotDifficulty;
        root.querySelectorAll('[data-diff]').forEach((b) =>
          b.classList.toggle('active', b === el)
        );
      });
    });

    root.querySelector('#btn-open-match-rules')?.addEventListener('click', () => {
      this.openMatchRules();
    });

    root.querySelector('#btn-play')?.addEventListener('click', () => {
      const team: Team =
        this.selectedTeam === 'random'
          ? Math.random() < 0.5
            ? 'blue'
            : 'red'
          : this.selectedTeam;
      this.callbacks.onStartMatch(
        team,
        this.selectedMode,
        this.selectedMapId,
        this.selectedDifficulty,
        this.matchRulesLocked ? { ...DEFAULT_MATCH_RULES } : { ...this.matchRules }
      );
    });
  }

  private renderLanPlayHtml(): string {
    const lanUrl = this.lobbyState.network.lanUrl;
    const roomsHtml =
      this.lobbyState.lanRooms.length > 0
        ? this.lobbyState.lanRooms
            .map(
              (r) => `
            <div class="so2-room-row">
              <div>
                <div class="so2-room-name">${r.name}</div>
                <div class="so2-room-meta">${MODE_INFO[r.mode].name} • ${getMapById(r.mapId).name} • ${r.players}/${r.maxPlayers}</div>
              </div>
              <button type="button" class="btn-primary so2-sm-btn" data-join-lan="${r.id}">Войти</button>
            </div>`
            )
            .join('')
        : `<div class="so2-empty-box">
             Локальные комнаты не найдены. Запустите локальный сервер WebSocket на порту 8080 или создайте LAN-комнату прямо сейчас для настройки состава и запуска.
           </div>`;

    return `
      <div class="so2-net-panel">
        <div class="so2-card-block">
          <div class="lobby-label">АДРЕС ЛОКАЛЬНОГО СЕРВЕРА (WI-FI / LAN)</div>
          <div class="so2-inline-form">
            <input type="text" class="so2-input" id="lan-url-input" value="${lanUrl}" placeholder="ws://192.168.1.10:8080" />
            <button type="button" class="btn-secondary" id="btn-lan-connect">Подключиться</button>
            <button type="button" class="btn-primary" id="btn-lan-create">Создать LAN-комнату</button>
          </div>
          <div class="so2-hint">Поддерживается игра по общему Wi-Fi. Укажите IP хоста и порт (по умолчанию 8080).</div>
        </div>

        <div class="so2-card-block">
          <div class="lobby-label">НАЙДЕННЫЕ ЛОКАЛЬНЫЕ КОМНАТЫ</div>
          <div class="so2-rooms-list">${roomsHtml}</div>
        </div>
      </div>
    `;
  }

  private bindLanPlayEvents(root: HTMLElement): void {
    const inp = root.querySelector('#lan-url-input') as HTMLInputElement | null;
    inp?.addEventListener('change', () => {
      this.lobbyState.updateNetworkSettings({ lanUrl: inp.value.trim() });
    });

    root.querySelector('#btn-lan-connect')?.addEventListener('click', async () => {
      if (inp) this.lobbyState.updateNetworkSettings({ lanUrl: inp.value.trim() });
      const res = await this.lobbyState.testConnection(this.lobbyState.network.lanUrl);
      this.showToast(res.message);
      this.renderPlayTab(root);
    });

    root.querySelector('#btn-lan-create')?.addEventListener('click', async () => {
      if (inp) this.lobbyState.updateNetworkSettings({ lanUrl: inp.value.trim() });
      const ok = await this.lobbyState.createRoomAsync(
        'lan',
        this.selectedMode,
        this.selectedMapId,
        this.matchRules,
        true
      );
      if (ok) this.renderPlayTab(root);
    });

    root.querySelectorAll('[data-join-lan]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const code = (btn as HTMLElement).dataset.joinLan!;
        await this.lobbyState.joinRoomByCodeAsync(code, 'lan');
      });
    });
  }

  private renderPrivatePlayHtml(): string {
    return `
      <div class="so2-net-panel">
        <div class="so2-two-cols">
          <div class="so2-card-block">
            <div class="lobby-label">СОЗДАТЬ КОМНАТУ</div>
            <p class="so2-hint">Откройте комнату ожидания, получите короткий код приглашения и выберите команды, карту и правила матча.</p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
              <button type="button" class="btn-primary" id="btn-create-private-room">+ ПРИВАТНАЯ КОМНАТА</button>
              <button type="button" class="btn-secondary" id="btn-create-public-room">+ ПУБЛИЧНАЯ КОМНАТА</button>
            </div>
          </div>

          <div class="so2-card-block">
            <div class="lobby-label">ВОЙТИ ПО КОДУ КОМНАТЫ</div>
            <p class="so2-hint">Введите 4–6 значный код, полученный от друга.</p>
            <div class="so2-inline-form" style="margin-top:8px;">
              <input type="text" class="so2-input so2-code-input" id="private-code-input" maxlength="8" placeholder="НАПР. X7K29" value="${this.joinCodeInput}" />
              <button type="button" class="btn-primary" id="btn-join-private-room">ВОЙТИ</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private bindPrivatePlayEvents(root: HTMLElement): void {
    root.querySelector('#btn-create-private-room')?.addEventListener('click', async () => {
      const ok = await this.lobbyState.createRoomAsync(
        'online',
        this.selectedMode,
        this.selectedMapId,
        this.matchRules,
        false
      );
      if (ok) this.renderPlayTab(root);
    });

    root.querySelector('#btn-create-public-room')?.addEventListener('click', async () => {
      const ok = await this.lobbyState.createRoomAsync(
        'online',
        this.selectedMode,
        this.selectedMapId,
        this.matchRules,
        true
      );
      if (ok) this.renderPlayTab(root);
    });

    const codeInp = root.querySelector('#private-code-input') as HTMLInputElement | null;
    codeInp?.addEventListener('input', () => {
      this.joinCodeInput = codeInp.value.toUpperCase();
    });

    const doJoin = async () => {
      const code = (codeInp?.value ?? this.joinCodeInput).trim();
      if (code.length < 4 || code.length > 8) {
        this.showToast('Введите корректный код (от 4 символов)');
        return;
      }
      this.joinCodeInput = '';
      await this.lobbyState.joinRoomByCodeAsync(code, 'online');
    };

    root.querySelector('#btn-join-private-room')?.addEventListener('click', () => void doJoin());
    codeInp?.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') void doJoin();
    });
  }

  private renderWaitingRoomHtml(room: LobbyRoom): string {
    const bluePlayers = room.players.filter((p) => p.team === 'blue');
    const redPlayers = room.players.filter((p) => p.team === 'red');
    const me = room.players.find((p) => p.id === this.lobbyState.profile.playerId);
    const isHost = room.hostId === this.lobbyState.profile.playerId;

    const renderTeamList = (list: typeof bluePlayers) =>
      list.length > 0
        ? list
            .map(
              (p) => `
          <div class="so2-room-player">
            <span>${p.isHost ? '👑 ' : ''}${p.nickname}${p.pingMs ? ` <small style="opacity:.6">(${p.pingMs}мс)</small>` : ''}</span>
            <span class="so2-ready-badge ${p.isReady ? 'ready' : ''}">${p.isReady ? 'ГОТОВ' : 'ОЖИДАНИЕ'}</span>
          </div>`
            )
            .join('')
        : '<div class="so2-empty-slot">Свободные слоты</div>';

    const modeOpts = (Object.keys(MODE_INFO) as GameMode[])
      .map(
        (m) =>
          `<option value="${m}" ${room.mode === m ? 'selected' : ''}>${MODE_INFO[m].name}</option>`
      )
      .join('');

    const mapOpts = MAPS.map(
      (mp) =>
        `<option value="${mp.id}" ${room.mapId === mp.id ? 'selected' : ''}>${mp.name} (${mp.sizeLabel})</option>`
    ).join('');

    return `
      <div class="so2-room-screen">
        <div class="so2-room-header">
          <div class="so2-room-title-group">
            <span class="so2-room-kind">${room.kind === 'lan' ? 'LAN КОМНАТА' : room.isPublic ? 'ПУБЛИЧНАЯ КОМНАТА' : 'ПРИВАТНАЯ КОМНАТА'}</span>
            <span class="so2-room-code">КОД: <b id="room-code-text">${room.code}</b></span>
          </div>
          <div class="so2-room-header-actions">
            <button type="button" class="btn-secondary so2-sm-btn" id="btn-copy-invite">🔗 Скопировать ссылку-приглашение</button>
            <button type="button" class="btn-secondary so2-sm-btn" id="btn-leave-room">✕ Выйти</button>
          </div>
        </div>

        <div class="so2-room-grid">
          <div class="so2-team-panel blue">
            <div class="so2-team-head">
              <span>СПЕЦНАЗ (СИНИЕ)</span>
              <button type="button" class="pill-btn ${me?.team === 'blue' ? 'active' : ''}" id="btn-join-blue">Перейти</button>
            </div>
            <div class="so2-team-list">${renderTeamList(bluePlayers)}</div>
          </div>

          <div class="so2-team-panel red">
            <div class="so2-team-head">
              <span>ТЕРРОРИСТЫ (КРАСНЫЕ)</span>
              <button type="button" class="pill-btn ${me?.team === 'red' ? 'active' : ''}" id="btn-join-red">Перейти</button>
            </div>
            <div class="so2-team-list">${renderTeamList(redPlayers)}</div>
          </div>
        </div>

        <div class="so2-room-controls">
          <div class="so2-room-config">
            <label class="so2-cfg-field">
              <span>Режим</span>
              <select id="room-mode-select" ${!isHost ? 'disabled' : ''}>${modeOpts}</select>
            </label>
            <label class="so2-cfg-field">
              <span>Карта</span>
              <select id="room-map-select" ${!isHost ? 'disabled' : ''}>${mapOpts}</select>
            </label>
            <label class="so2-cfg-check">
              <input type="checkbox" id="room-fill-bots" ${room.fillWithBots ? 'checked' : ''} ${!isHost ? 'disabled' : ''} />
              <span>Дополнить свободные слоты ботами</span>
            </label>
            <button type="button" class="btn-secondary so2-sm-btn" id="btn-room-rules" ${!isHost ? 'disabled' : ''}>🛠 Настройки матча</button>
          </div>

          <div class="so2-room-actions">
            <button type="button" class="btn-secondary" id="btn-room-ready">${me?.isReady ? '✓ ГОТОВ' : 'ГОТОВ'}</button>
            <button type="button" class="btn-primary lobby-play-btn" id="btn-room-start" ${!isHost ? 'disabled' : ''}>НАЧАТЬ МАТЧ</button>
          </div>
        </div>
      </div>
    `;
  }

  private bindWaitingRoomEvents(root: HTMLElement): void {
    const room = this.lobbyState.currentRoom;
    if (!room) return;

    root.querySelector('#btn-copy-invite')?.addEventListener('click', () => {
      const link = this.lobbyState.getInviteLink(room);
      this.copyText(link, `Приглашение скопировано (код ${room.code})`);
    });

    root.querySelector('#btn-leave-room')?.addEventListener('click', () => {
      this.lobbyState.leaveRoom();
      this.renderPlayTab(root);
    });

    root.querySelector('#btn-join-blue')?.addEventListener('click', () => {
      this.lobbyState.switchRoomTeam('blue');
      this.renderPlayTab(root);
    });

    root.querySelector('#btn-join-red')?.addEventListener('click', () => {
      this.lobbyState.switchRoomTeam('red');
      this.renderPlayTab(root);
    });

    root.querySelector('#room-mode-select')?.addEventListener('change', (e) => {
      const mode = (e.target as HTMLSelectElement).value as GameMode;
      const mapId = getDefaultMapForMode(mode).id;
      this.lobbyState.updateRoomConfig({ mode, mapId });
      this.selectedMode = mode;
      this.selectedMapId = mapId;
      this.callbacks.onMapPreviewChanged(mapId, mode);
      this.renderPlayTab(root);
    });

    root.querySelector('#room-map-select')?.addEventListener('change', (e) => {
      const mapId = (e.target as HTMLSelectElement).value;
      this.lobbyState.updateRoomConfig({ mapId });
      this.selectedMapId = mapId;
      this.callbacks.onMapPreviewChanged(mapId, room.mode);
    });

    root.querySelector('#room-fill-bots')?.addEventListener('change', (e) => {
      this.lobbyState.updateRoomConfig({
        fillWithBots: (e.target as HTMLInputElement).checked,
      });
    });

    root.querySelector('#btn-room-rules')?.addEventListener('click', () => {
      this.openMatchRules();
    });

    root.querySelector('#btn-room-ready')?.addEventListener('click', () => {
      this.lobbyState.toggleRoomReady();
      this.renderPlayTab(root);
    });

    root.querySelector('#btn-room-start')?.addEventListener('click', () => {
      const latest = this.lobbyState.currentRoom ?? room;
      const rules = { ...this.matchRules };
      if (!latest.fillWithBots) {
        rules.maxPlayers = Math.max(2, latest.players.length);
      }
      latest.rules = rules;
      if (this.lobbyState.ws.isConnected() && this.callbacks.onStartNetworkMatch) {
        this.callbacks.onStartNetworkMatch(latest, this.selectedDifficulty);
      } else {
        this.callbacks.onStartMatch(
          this.lobbyState.getLocalRoomTeam(),
          latest.mode,
          latest.mapId,
          this.selectedDifficulty,
          rules
        );
      }
    });
  }

  private renderMatchmakingHtml(): string {
    const mm = this.lobbyState.matchmaking;
    const isConnected = this.lobbyState.connectionStatus === 'connected';
    const regionBtns = (
      [
        { id: 'auto', label: 'Авто' },
        { id: 'ru', label: 'Россия' },
        { id: 'eu', label: 'Европа' },
      ] as const
    )
      .map(
        (r) =>
          `<button type="button" class="pill-btn ${mm.region === r.id ? 'active' : ''}" data-mm-region="${r.id}">${r.label}</button>`
      )
      .join('');

    const modeChecks = (Object.keys(MODE_INFO) as GameMode[])
      .map(
        (m) => `
      <label class="so2-mm-check">
        <input type="checkbox" data-mm-mode="${m}" ${mm.modes.includes(m) ? 'checked' : ''} />
        <span>${MODE_INFO[m].name}</span>
      </label>`
      )
      .join('');

    const statusBanner = !isConnected
      ? `<div class="so2-status-banner">
           <span>⚠ Сервер матчмейкинга не подключён — укажите URL сервера в <b>Настройках → Сеть</b> (или запустите локальный сервер на следующем этапе)</span>
         </div>`
      : '';

    const mins = String(Math.floor(mm.elapsedSec / 60)).padStart(2, '0');
    const secs = String(mm.elapsedSec % 60).padStart(2, '0');

    const innerHtml =
      this.mmView === 'quick'
        ? `
          <div class="so2-card-block">
            <div class="lobby-label">РЕГИОН И ЖЕЛАЕМЫЕ РЕЖИМЫ</div>
            <div class="so2-mm-row">
              <div class="opt-group"><span class="opt-label">Регион:</span>${regionBtns}</div>
            </div>
            <div class="so2-mm-modes">${modeChecks}</div>
            <div class="so2-mm-search-bar">
              ${
                mm.active
                  ? `<div class="so2-mm-searching">Поиск матча... <b>${mins}:${secs}</b></div>
                     <button type="button" class="btn-secondary" id="btn-mm-cancel">Отменить</button>`
                  : `<button type="button" class="btn-primary lobby-play-btn" id="btn-mm-start">НАЙТИ МАТЧ</button>`
              }
            </div>
          </div>
        `
        : `
          <div class="so2-card-block">
            <div class="lobby-label">СПИСОК ПУБЛИЧНЫХ СЕРВЕРОВ</div>
            <div class="so2-server-table-wrap">
              <table class="so2-server-table">
                <thead>
                  <tr><th>Название</th><th>Режим</th><th>Карта</th><th>Игроки</th><th>Статус</th><th>Пинг</th><th></th></tr>
                </thead>
                <tbody>
                  ${
                    this.lobbyState.publicServers.length > 0
                      ? this.lobbyState.publicServers
                          .map(
                            (s) => `<tr>
                        <td>${s.name}</td>
                        <td>${MODE_INFO[s.mode].name}</td>
                        <td>${getMapById(s.mapId).name}</td>
                        <td>${s.players}/${s.maxPlayers}</td>
                        <td>${s.status === 'playing' ? 'Идёт матч' : 'В лобби'}</td>
                        <td>${s.pingMs} мс</td>
                        <td><button type="button" class="btn-primary so2-sm-btn" data-join-server="${s.id}">Войти</button></td>
                      </tr>`
                          )
                          .join('')
                      : `<tr><td colspan="7" class="so2-table-empty">${isConnected ? 'Нет активных публичных комнат — нажмите «Найти матч» или создайте публичную комнату' : 'Подключитесь к серверу для просмотра списка комнат'}</td></tr>`
                  }
                </tbody>
              </table>
            </div>
          </div>
        `;

    return `
      <div class="so2-net-panel">
        ${statusBanner}
        <div class="so2-mm-tabs">
          <button type="button" class="pill-btn ${this.mmView === 'quick' ? 'active' : ''}" data-mm-view="quick">Быстрый поиск</button>
          <button type="button" class="pill-btn ${this.mmView === 'servers' ? 'active' : ''}" data-mm-view="servers">Список серверов</button>
        </div>
        ${innerHtml}
      </div>
    `;
  }

  private bindMatchmakingEvents(root: HTMLElement): void {
    root.querySelectorAll('[data-mm-view]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        this.mmView = (btn as HTMLElement).dataset.mmView as 'quick' | 'servers';
        if (this.mmView === 'servers') {
          await this.lobbyState.ensureConnected('online');
          this.lobbyState.ws.requestRoomsList('online');
        }
        this.renderPlayTab(root);
      });
    });

    root.querySelectorAll('[data-join-server]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const code = (btn as HTMLElement).dataset.joinServer!;
        await this.lobbyState.joinRoomByCodeAsync(code, 'online');
      });
    });

    root.querySelectorAll('[data-mm-region]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const reg = (btn as HTMLElement).dataset.mmRegion as 'auto' | 'ru' | 'eu';
        this.lobbyState.matchmaking.region = reg;
        this.lobbyState.updateNetworkSettings({ region: reg });
        this.renderPlayTab(root);
      });
    });

    root.querySelectorAll('[data-mm-mode]').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        const mode = (e.target as HTMLElement).dataset.mmMode as GameMode;
        const checked = (e.target as HTMLInputElement).checked;
        const modes = new Set(this.lobbyState.matchmaking.modes);
        if (checked) modes.add(mode);
        else if (modes.size > 1) modes.delete(mode);
        this.lobbyState.matchmaking.modes = Array.from(modes);
        this.renderPlayTab(root);
      });
    });

    root.querySelector('#btn-mm-start')?.addEventListener('click', async () => {
      this.lobbyState.matchmaking.active = true;
      this.lobbyState.matchmaking.elapsedSec = 0;
      if (this.mmTimerId !== null) window.clearInterval(this.mmTimerId);
      this.mmTimerId = window.setInterval(() => {
        if (!this.lobbyState.matchmaking.active) return;
        this.lobbyState.matchmaking.elapsedSec += 1;
        const el = this.startScreen.querySelector('.so2-mm-searching b');
        if (el) {
          const s = this.lobbyState.matchmaking.elapsedSec;
          el.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
        }
      }, 1000);
      this.renderPlayTab(root);

      const ok = await this.lobbyState.ensureConnected('online');
      if (!ok) {
        this.lobbyState.matchmaking.active = false;
        if (this.mmTimerId !== null) {
          window.clearInterval(this.mmTimerId);
          this.mmTimerId = null;
        }
        this.showToast('Сервер матчмейкинга не подключён — проверьте URL в Настройках → Сеть');
        this.renderPlayTab(root);
        return;
      }
      this.lobbyState.ws.quickMatch(
        this.lobbyState.matchmaking.modes,
        this.lobbyState.matchmaking.region
      );
    });

    root.querySelector('#btn-mm-cancel')?.addEventListener('click', () => {
      this.lobbyState.matchmaking.active = false;
      if (this.mmTimerId !== null) {
        window.clearInterval(this.mmTimerId);
        this.mmTimerId = null;
      }
      this.renderPlayTab(root);
    });
  }

  private renderInventoryTab(root: HTMLElement): void {
    root.innerHTML = renderInventoryTabHtml(
      this.invCategory,
      this.invWeaponId,
      this.settings
    );

    root.querySelectorAll('[data-inv-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.invCategory = (btn as HTMLElement).dataset.invCat as InventoryCategory;
        this.renderInventoryTab(root);
      });
    });

    root.querySelectorAll('[data-inv-weapon]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.invWeaponId = (btn as HTMLElement).dataset.invWeapon as WeaponId;
        this.renderInventoryTab(root);
      });
    });

    root.querySelectorAll('[data-inv-skin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const skinId = (btn as HTMLElement).dataset.invSkin as SkinId;
        const targetWeapon = (btn as HTMLElement).dataset.invTargetWeapon as WeaponId;
        if (!this.settings.weaponSkins) this.settings.weaponSkins = {};
        this.settings.weaponSkins[targetWeapon] = skinId;
        this.settings.selectedSkin = skinId;
        this.emitSettings();
        this.renderInventoryTab(root);
      });
    });

    root.querySelectorAll('[data-ct-skin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.ctSkin = (btn as HTMLElement).dataset.ctSkin!;
        this.emitSettings();
        this.renderInventoryTab(root);
      });
    });

    root.querySelectorAll('[data-t-skin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settings.tSkin = (btn as HTMLElement).dataset.tSkin!;
        this.emitSettings();
        this.renderInventoryTab(root);
      });
    });
  }

  private renderFriendsTab(root: HTMLElement): void {
    const friendsHtml =
      this.lobbyState.friends.length > 0
        ? this.lobbyState.friends
            .map(
              (f) => `
          <div class="so2-friend-row">
            <div class="so2-friend-info">
              <span class="so2-friend-name">${f.nickname}</span>
              <span class="so2-friend-id">${f.id}</span>
            </div>
            <div class="so2-friend-actions">
              <button type="button" class="btn-secondary so2-sm-btn" data-invite-friend="${f.id}">Пригласить в комнату</button>
              <button type="button" class="btn-secondary so2-sm-btn" data-join-friend="${f.id}">Войти по коду</button>
              <button type="button" class="btn-secondary so2-sm-btn" data-remove-friend="${f.id}">✕</button>
            </div>
          </div>`
            )
            .join('')
        : `<div class="so2-empty-box">Список друзей пуст. Добавьте друга по никнейму или ID (например, #CPZ-4821).</div>`;

    root.innerHTML = `
      <div class="so2-net-panel">
        <div class="so2-card-block">
          <div class="lobby-label">ДОБАВИТЬ ДРУГА</div>
          <div class="so2-inline-form">
            <input type="text" class="so2-input" id="friend-add-input" placeholder="Никнейм или ID (#CPZ-4821)" maxlength="24" />
            <button type="button" class="btn-primary" id="btn-add-friend">+ ДОБАВИТЬ</button>
          </div>
        </div>
        <div class="so2-card-block">
          <div class="lobby-label">СПИСОК ДРУЗЕЙ (${this.lobbyState.friends.length})</div>
          <div class="so2-rooms-list">${friendsHtml}</div>
        </div>
      </div>
    `;

    const addInp = root.querySelector('#friend-add-input') as HTMLInputElement | null;
    const doAdd = () => {
      if (!addInp) return;
      const added = this.lobbyState.addFriend(addInp.value);
      if (!added) {
        this.showToast('Введите корректный никнейм или новый ID');
        return;
      }
      this.showToast(`Друг ${added.nickname} добавлен`);
      this.renderFriendsTab(root);
    };
    root.querySelector('#btn-add-friend')?.addEventListener('click', doAdd);
    addInp?.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Enter') doAdd();
    });

    root.querySelectorAll('[data-invite-friend]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const room =
          this.lobbyState.currentRoom ??
          this.lobbyState.createRoom(
            'online',
            this.selectedMode,
            this.selectedMapId,
            this.matchRules
          );
        const link = this.lobbyState.getInviteLink(room);
        this.copyText(link, `Ссылка-приглашение скопирована (код ${room.code})`);
      });
    });

    root.querySelectorAll('[data-join-friend]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.mainTab = 'play';
        this.playSubTab = 'private';
        this.buildStartScreen();
      });
    });

    root.querySelectorAll('[data-remove-friend]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.lobbyState.removeFriend((btn as HTMLElement).dataset.removeFriend!);
        this.renderFriendsTab(root);
      });
    });
  }

  private renderLobbySettingsTab(root: HTMLElement): void {
    root.innerHTML = `<div class="so2-settings-wrap"></div>`;
    const wrap = root.querySelector('.so2-settings-wrap') as HTMLElement;
    this.renderSettingsPanel(wrap, false);
  }

  private openMatchRules(): void {
    this.matchRulesModal.classList.remove('hidden');
    this.renderMatchRulesModal();
  }

  private renderMatchRulesModal(): void {
    const r = this.matchRules;
    const locked = this.matchRulesLocked;
    this.matchRulesModal.innerHTML = `
      <div class="menu-card settings-card">
        <h2>НАСТРОЙКИ МАТЧА</h2>
        <div class="rules-note">
          Действует для игры с ботами и приватных матчей с друзьями (в онлайн-матчмейкинге используются фиксированные правила).
        </div>
        <div class="settings-body">
          <div class="settings-list">
            <label class="setting-row">
              <span>Здоровье (HP): <b>${r.maxHp}</b></span>
              <input type="range" id="mr-hp" min="50" max="250" step="10" value="${r.maxHp}" ${locked ? 'disabled' : ''} />
            </label>
            <label class="setting-row">
              <span>Стартовые деньги: <b>$${r.startMoney}</b></span>
              <input type="range" id="mr-money" min="800" max="16000" step="200" value="${r.startMoney}" ${locked ? 'disabled' : ''} />
            </label>
            <label class="setting-row">
              <span>Время раунда / матча: <b>${r.roundDurationSeconds} сек</b></span>
              <input type="range" id="mr-time" min="60" max="300" step="15" value="${r.roundDurationSeconds}" ${locked ? 'disabled' : ''} />
            </label>
            <label class="setting-row">
              <span>Лимит раундов до победы (Бомба / Зомби): <b>${r.roundLimit}</b></span>
              <input type="range" id="mr-rounds" min="3" max="13" step="1" value="${r.roundLimit}" ${locked ? 'disabled' : ''} />
            </label>
            <label class="setting-row">
              <span>Лимит фрагов (Командный бой): <b>${r.fragLimit}</b></span>
              <input type="range" id="mr-frags" min="15" max="100" step="5" value="${r.fragLimit}" ${locked ? 'disabled' : ''} />
            </label>
            <label class="setting-row">
              <span>Количество участников (до 6×6): <b>${r.maxPlayers}</b></span>
              <input type="range" id="mr-players" min="2" max="12" step="2" value="${r.maxPlayers}" ${locked ? 'disabled' : ''} />
            </label>
            <label class="setting-row checkbox-row">
              <span>Баннихоп (BHop)</span>
              <input type="checkbox" id="mr-bhop" ${r.bhopEnabled ? 'checked' : ''} ${locked ? 'disabled' : ''} />
            </label>
          </div>
        </div>
        <div class="menu-actions" style="flex-direction:row;justify-content:space-between;gap:8px;margin-top:10px;">
          <button type="button" class="btn-secondary" id="btn-reset-rules" style="flex:1;">СБРОСИТЬ</button>
          <button type="button" class="btn-primary" id="btn-close-rules" style="flex:1;">ГОТОВО</button>
        </div>
      </div>
    `;

    const emit = () => {
      this.callbacks.onMatchRulesChanged({ ...this.matchRules });
    };

    const bindRange = (id: string, fmt: (v: number) => string, cb: (v: number) => void) => {
      this.matchRulesModal.querySelector(id)?.addEventListener('input', (e) => {
        const val = parseFloat((e.target as HTMLInputElement).value);
        cb(val);
        emit();
        const b = (e.target as HTMLElement).parentElement?.querySelector('b');
        if (b) b.textContent = fmt(val);
      });
    };

    bindRange('#mr-hp', (v) => String(v), (v) => (this.matchRules.maxHp = v));
    bindRange('#mr-money', (v) => `$${v}`, (v) => (this.matchRules.startMoney = v));
    bindRange('#mr-time', (v) => `${v} сек`, (v) => (this.matchRules.roundDurationSeconds = v));
    bindRange('#mr-rounds', (v) => String(v), (v) => (this.matchRules.roundLimit = v));
    bindRange('#mr-frags', (v) => String(v), (v) => (this.matchRules.fragLimit = v));
    bindRange('#mr-players', (v) => String(v), (v) => (this.matchRules.maxPlayers = v));

    this.matchRulesModal
      .querySelector('#mr-bhop')
      ?.addEventListener('change', (e) => {
        this.matchRules.bhopEnabled = (e.target as HTMLInputElement).checked;
        emit();
      });

    this.matchRulesModal
      .querySelector('#btn-reset-rules')!
      .addEventListener('click', () => {
        this.matchRules = { ...DEFAULT_MATCH_RULES };
        emit();
        this.renderMatchRulesModal();
      });

    this.matchRulesModal
      .querySelector('#btn-close-rules')!
      .addEventListener('click', () => {
        this.matchRulesModal.classList.add('hidden');
      });
  }

  private buildPauseScreen(): void {
    this.pauseScreen.className = 'menu-overlay hidden';
    this.pauseScreen.innerHTML = `
      <div class="menu-card pause-card">
        <h2>ПАУЗА</h2>
        <div class="menu-actions">
          <button type="button" class="btn-primary" id="btn-resume">ПРОДОЛЖИТЬ</button>
          <button type="button" class="btn-secondary" id="btn-pause-settings">НАСТРОЙКИ</button>
          <button type="button" class="btn-secondary" id="btn-exit-menu">ВЫЙТИ В ЛОББИ</button>
        </div>
      </div>
    `;

    this.pauseScreen
      .querySelector('#btn-resume')!
      .addEventListener('click', () => this.callbacks.onResume());
    this.pauseScreen
      .querySelector('#btn-pause-settings')!
      .addEventListener('click', () => this.openSettings());
    this.pauseScreen
      .querySelector('#btn-exit-menu')!
      .addEventListener('click', () => this.callbacks.onExitToMenu());
  }

  private renderSettingsPanel(targetEl: HTMLElement, isModal: boolean): void {
    const ch = this.settings.crosshair;
    const s = this.settings;

    const tabs = [
      { id: 'crosshair', label: 'Прицел' },
      { id: 'controls', label: 'Управление' },
      { id: 'graphics', label: 'Графика и звук' },
      { id: 'network', label: 'Сеть' },
    ]
      .map(
        (t) =>
          `<button type="button" class="tab-btn ${this.settingsTab === t.id ? 'active' : ''}" data-stab="${t.id}">${t.label}</button>`
      )
      .join('');

    let bodyHtml = '';
    if (this.settingsTab === 'crosshair') {
      bodyHtml = `
        <div class="crosshair-preview-box">
          <div class="ch-preview">
            <span style="background:${ch.color};width:${ch.thickness}px;height:${ch.length}px;transform:translate(${-Math.floor(ch.thickness / 2)}px, ${-(ch.gap + ch.length)}px)"></span>
            <span style="background:${ch.color};width:${ch.thickness}px;height:${ch.length}px;transform:translate(${-Math.floor(ch.thickness / 2)}px, ${ch.gap}px)"></span>
            <span style="background:${ch.color};width:${ch.length}px;height:${ch.thickness}px;transform:translate(${-(ch.gap + ch.length)}px, ${-Math.floor(ch.thickness / 2)}px)"></span>
            <span style="background:${ch.color};width:${ch.length}px;height:${ch.thickness}px;transform:translate(${ch.gap}px, ${-Math.floor(ch.thickness / 2)}px)"></span>
            ${ch.centerDot ? `<span class="ch-preview-dot" style="background:${ch.color}"></span>` : ''}
          </div>
        </div>
        <div class="settings-list">
          <label class="setting-row checkbox-row">
            <span>Цвет прицела</span>
            <input type="color" id="set-ch-color" value="${ch.color}" />
          </label>
          <label class="setting-row">
            <span>Длина линий: <b>${ch.length} px</b></span>
            <input type="range" id="set-ch-len" min="4" max="18" step="1" value="${ch.length}" />
          </label>
          <label class="setting-row">
            <span>Толщина линий: <b>${ch.thickness} px</b></span>
            <input type="range" id="set-ch-thick" min="1" max="4" step="1" value="${ch.thickness}" />
          </label>
          <label class="setting-row">
            <span>Зазор в центре: <b>${ch.gap} px</b></span>
            <input type="range" id="set-ch-gap" min="2" max="14" step="1" value="${ch.gap}" />
          </label>
          <label class="setting-row checkbox-row">
            <span>Точка в центре</span>
            <input type="checkbox" id="set-ch-dot" ${ch.centerDot ? 'checked' : ''} />
          </label>
          <label class="setting-row checkbox-row">
            <span>Динамическое расширение</span>
            <input type="checkbox" id="set-ch-dyn" ${ch.dynamic ? 'checked' : ''} />
          </label>
        </div>
      `;
    } else if (this.settingsTab === 'controls') {
      bodyHtml = `
        <div class="settings-list">
          <label class="setting-row">
            <span>Режим управления</span>
            <select id="set-control">
              <option value="auto" ${s.controlMode === 'auto' ? 'selected' : ''}>Автоопределение</option>
              <option value="desktop" ${s.controlMode === 'desktop' ? 'selected' : ''}>ПК (Мышь + Клавиатура)</option>
              <option value="touch" ${s.controlMode === 'touch' ? 'selected' : ''}>Сенсор (Джойстик)</option>
            </select>
          </label>
          <label class="setting-row">
            <span>Чувствительность мыши: <b>${s.mouseSensitivity.toFixed(1)}</b></span>
            <input type="range" id="set-mouse" min="0.2" max="3.0" step="0.1" value="${s.mouseSensitivity}" />
          </label>
          <label class="setting-row">
            <span>Чувствительность сенсора: <b>${s.touchSensitivity.toFixed(1)}</b></span>
            <input type="range" id="set-touch" min="0.3" max="3.0" step="0.1" value="${s.touchSensitivity}" />
          </label>
          <label class="setting-row">
            <span>Множитель в прицеле (ADS): <b>${s.adsSensitivityMultiplier.toFixed(2)}</b></span>
            <input type="range" id="set-ads-sens" min="0.2" max="1.2" step="0.05" value="${s.adsSensitivityMultiplier}" />
          </label>
          <label class="setting-row">
            <span>Режим прицеливания / оптики</span>
            <select id="set-aim-mode">
              <option value="hold" ${s.aimMode === 'hold' ? 'selected' : ''}>Удержание (Hold)</option>
              <option value="toggle" ${s.aimMode === 'toggle' ? 'selected' : ''}>Переключение (Toggle)</option>
            </select>
          </label>
          <label class="setting-row">
            <span>Режим приседания</span>
            <select id="set-crouch-mode">
              <option value="hold" ${s.crouchMode === 'hold' ? 'selected' : ''}>Удержание (Hold)</option>
              <option value="toggle" ${s.crouchMode === 'toggle' ? 'selected' : ''}>Переключение (Toggle)</option>
            </select>
          </label>
          <label class="setting-row checkbox-row">
            <span>Инверсия оси Y</span>
            <input type="checkbox" id="set-invert-y" ${s.invertY ? 'checked' : ''} />
          </label>
          <label class="setting-row checkbox-row">
            <span>Автоогонь при наведении (моб.)</span>
            <input type="checkbox" id="set-autofire" ${s.autoFire ? 'checked' : ''} />
          </label>
          <label class="setting-row">
            <span>Размер сенсорных кнопок: <b>${Math.round(s.touchButtonScale * 100)}%</b></span>
            <input type="range" id="set-touch-scale" min="0.75" max="1.35" step="0.05" value="${s.touchButtonScale}" />
          </label>
          <label class="setting-row">
            <span>Прозрачность сенсорных кнопок: <b>${Math.round(s.touchButtonOpacity * 100)}%</b></span>
            <input type="range" id="set-touch-op" min="0.35" max="1.0" step="0.05" value="${s.touchButtonOpacity}" />
          </label>
          <div class="setting-row" style="padding-top:4px;">
            <button type="button" class="btn-secondary" id="btn-hud-customizer" style="width:100%;">📱 Настроить раскладку (HUD)</button>
          </div>
        </div>
      `;
    } else if (this.settingsTab === 'graphics') {
      bodyHtml = `
        <div class="settings-list">
          <label class="setting-row">
            <span>Угол обзора (FOV): <b>${s.fov}°</b></span>
            <input type="range" id="set-fov" min="65" max="110" step="1" value="${s.fov}" />
          </label>
          <label class="setting-row">
            <span>Качество графики</span>
            <select id="set-quality">
              <option value="low" ${s.graphicsQuality === 'low' ? 'selected' : ''}>Низкое (макс. скорость)</option>
              <option value="medium" ${s.graphicsQuality === 'medium' ? 'selected' : ''}>Среднее</option>
              <option value="high" ${s.graphicsQuality === 'high' ? 'selected' : ''}>Высокое</option>
            </select>
          </label>
          <label class="setting-row">
            <span>Масштаб разрешения (Pixel Ratio): <b>${s.pixelRatioCap.toFixed(2)}x</b></span>
            <input type="range" id="set-dpr" min="0.75" max="2.0" step="0.05" value="${s.pixelRatioCap}" />
          </label>
          <label class="setting-row checkbox-row">
            <span>Динамические тени</span>
            <input type="checkbox" id="set-shadows" ${s.shadows ? 'checked' : ''} />
          </label>
          <label class="setting-row checkbox-row">
            <span>Счётчик кадров</span>
            <input type="checkbox" id="set-fps" ${s.showFps ? 'checked' : ''} />
          </label>
          <label class="setting-row">
            <span>Громкость звука: <b>${Math.round(s.volume * 100)}%</b></span>
            <input type="range" id="set-vol" min="0" max="1" step="0.05" value="${s.volume}" />
          </label>
          <div class="setting-row" style="padding-top:4px;">
            <button type="button" class="btn-secondary" id="btn-reload-textures" style="width:100%;">🔄 Перезагрузить текстуры и карту</button>
          </div>
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="settings-list">
          <div class="so2-card-block" style="margin-bottom:8px;">
            <div class="lobby-label">URL ОНЛАЙН-СЕРВЕРА МУЛЬТИПЛЕЕРА</div>
            <div class="so2-inline-form">
              <input type="text" class="so2-input" id="set-net-url" value="${this.lobbyState.network.serverUrl}" placeholder="wss://your-server.example.com" />
              <button type="button" class="btn-primary" id="btn-test-net">Проверить соединение</button>
            </div>
            <div class="so2-net-result" id="net-test-result">
              Статус: <b>${this.lobbyState.connectionMessage}</b>
              ${this.lobbyState.connectionPingMs !== null ? ` • Пинг: <b>${this.lobbyState.connectionPingMs} мс</b>` : ''}
            </div>
          </div>
          <div class="so2-hint">
            URL сохраняется автоматически. После запуска WebSocket-сервера на Шаге 2 здесь можно будет подключиться к публичному матчмейкингу и приватным комнатам.
          </div>
        </div>
      `;
    }

    targetEl.innerHTML = isModal
      ? `
        <div class="menu-card settings-card">
          <h2>НАСТРОЙКИ</h2>
          <div class="tab-bar">${tabs}</div>
          <div class="settings-body">${bodyHtml}</div>
          <div class="menu-actions">
            <button type="button" class="btn-primary" id="btn-close-settings">ГОТОВО</button>
          </div>
        </div>
      `
      : `
        <div class="so2-settings-panel">
          <div class="tab-bar">${tabs}</div>
          <div class="settings-body so2-settings-body">${bodyHtml}</div>
        </div>
      `;

    targetEl.querySelectorAll('[data-stab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.settingsTab = (btn as HTMLElement).dataset.stab as SettingsSubTab;
        this.renderSettingsPanel(targetEl, isModal);
      });
    });

    if (this.settingsTab === 'crosshair') {
      const updatePreview = () => {
        const c = this.settings.crosshair;
        const preview = targetEl.querySelector('.ch-preview');
        if (!preview) return;
        const spans = preview.querySelectorAll('span:not(.ch-preview-dot)');
        if (spans.length === 4) {
          const half = Math.floor(c.thickness / 2);
          (spans[0] as HTMLElement).style.cssText = `background:${c.color};width:${c.thickness}px;height:${c.length}px;transform:translate(${-half}px, ${-(c.gap + c.length)}px)`;
          (spans[1] as HTMLElement).style.cssText = `background:${c.color};width:${c.thickness}px;height:${c.length}px;transform:translate(${-half}px, ${c.gap}px)`;
          (spans[2] as HTMLElement).style.cssText = `background:${c.color};width:${c.length}px;height:${c.thickness}px;transform:translate(${-(c.gap + c.length)}px, ${-half}px)`;
          (spans[3] as HTMLElement).style.cssText = `background:${c.color};width:${c.length}px;height:${c.thickness}px;transform:translate(${c.gap}px, ${-half}px)`;
        }
        const dot = preview.querySelector('.ch-preview-dot') as HTMLElement | null;
        if (dot) {
          dot.style.background = c.color;
          dot.style.display = c.centerDot ? 'block' : 'none';
        }
      };

      const bindRange = (id: string, cb: (v: number) => void) => {
        targetEl.querySelector(id)?.addEventListener('input', (e) => {
          const val = parseFloat((e.target as HTMLInputElement).value);
          cb(val);
          this.emitSettings();
          const b = (e.target as HTMLElement).parentElement?.querySelector('b');
          if (b) b.textContent = `${val} px`;
          updatePreview();
        });
      };
      targetEl.querySelector('#set-ch-color')?.addEventListener('input', (e) => {
        this.settings.crosshair.color = (e.target as HTMLInputElement).value;
        this.emitSettings();
        updatePreview();
      });
      bindRange('#set-ch-len', (v) => (this.settings.crosshair.length = v));
      bindRange('#set-ch-thick', (v) => (this.settings.crosshair.thickness = v));
      bindRange('#set-ch-gap', (v) => (this.settings.crosshair.gap = v));
      targetEl.querySelector('#set-ch-dot')?.addEventListener('change', (e) => {
        this.settings.crosshair.centerDot = (e.target as HTMLInputElement).checked;
        this.emitSettings();
        updatePreview();
      });
      targetEl.querySelector('#set-ch-dyn')?.addEventListener('change', (e) => {
        this.settings.crosshair.dynamic = (e.target as HTMLInputElement).checked;
        this.emitSettings();
      });
    } else if (this.settingsTab === 'controls') {
      targetEl.querySelector('#set-control')?.addEventListener('change', (e) => {
        this.settings.controlMode = (e.target as HTMLSelectElement).value as ControlMode;
        this.emitSettings();
      });
      targetEl.querySelector('#set-aim-mode')?.addEventListener('change', (e) => {
        this.settings.aimMode = (e.target as HTMLSelectElement).value as AimMode;
        this.emitSettings();
      });
      targetEl.querySelector('#set-crouch-mode')?.addEventListener('change', (e) => {
        this.settings.crouchMode = (e.target as HTMLSelectElement).value as CrouchMode;
        this.emitSettings();
      });
      const bindRange = (id: string, cb: (v: number) => void) => {
        targetEl.querySelector(id)?.addEventListener('input', (e) => {
          cb(parseFloat((e.target as HTMLInputElement).value));
          this.emitSettings();
          const b = (e.target as HTMLElement).parentElement?.querySelector('b');
          if (b) {
            if (id === '#set-touch-scale' || id === '#set-touch-op') {
              b.textContent = `${Math.round(parseFloat((e.target as HTMLInputElement).value) * 100)}%`;
            } else if (id === '#set-ads-sens') {
              b.textContent = parseFloat((e.target as HTMLInputElement).value).toFixed(2);
            } else {
              b.textContent = parseFloat((e.target as HTMLInputElement).value).toFixed(1);
            }
          }
        });
      };
      bindRange('#set-mouse', (v) => (this.settings.mouseSensitivity = v));
      bindRange('#set-touch', (v) => (this.settings.touchSensitivity = v));
      bindRange('#set-ads-sens', (v) => (this.settings.adsSensitivityMultiplier = v));
      bindRange('#set-touch-scale', (v) => (this.settings.touchButtonScale = v));
      bindRange('#set-touch-op', (v) => (this.settings.touchButtonOpacity = v));

      targetEl.querySelector('#set-invert-y')?.addEventListener('change', (e) => {
        this.settings.invertY = (e.target as HTMLInputElement).checked;
        this.emitSettings();
      });
      targetEl.querySelector('#set-autofire')?.addEventListener('change', (e) => {
        this.settings.autoFire = (e.target as HTMLInputElement).checked;
        this.emitSettings();
      });
      targetEl.querySelector('#btn-hud-customizer')?.addEventListener('click', () => {
        this.settingsModal.classList.add('hidden');
        this.callbacks.onOpenHudCustomizer?.();
      });
    } else if (this.settingsTab === 'graphics') {
      const bindRange = (id: string, cb: (v: number) => void, fmt: (v: number) => string) => {
        targetEl.querySelector(id)?.addEventListener('input', (e) => {
          const val = parseFloat((e.target as HTMLInputElement).value);
          cb(val);
          this.emitSettings();
          const b = (e.target as HTMLElement).parentElement?.querySelector('b');
          if (b) b.textContent = fmt(val);
        });
      };
      bindRange('#set-fov', (v) => (this.settings.fov = v), (v) => `${v}°`);
      bindRange('#set-dpr', (v) => (this.settings.pixelRatioCap = v), (v) => `${v.toFixed(2)}x`);
      bindRange('#set-vol', (v) => (this.settings.volume = v), (v) => `${Math.round(v * 100)}%`);

      targetEl.querySelector('#set-quality')?.addEventListener('change', (e) => {
        this.settings.graphicsQuality = (e.target as HTMLSelectElement).value as GraphicsQuality;
        this.emitSettings();
      });
      targetEl.querySelector('#set-shadows')?.addEventListener('change', (e) => {
        this.settings.shadows = (e.target as HTMLInputElement).checked;
        this.emitSettings();
      });
      targetEl.querySelector('#btn-reload-textures')?.addEventListener('click', () => {
        this.settingsModal.classList.add('hidden');
        this.callbacks.onReloadTextures?.();
      });
      targetEl.querySelector('#set-fps')?.addEventListener('change', (e) => {
        this.settings.showFps = (e.target as HTMLInputElement).checked;
        this.emitSettings();
      });
    } else {
      const urlInp = targetEl.querySelector('#set-net-url') as HTMLInputElement | null;
      urlInp?.addEventListener('input', () => {
        this.lobbyState.updateNetworkSettings({ serverUrl: urlInp.value.trim() });
      });
      targetEl.querySelector('#btn-test-net')?.addEventListener('click', async () => {
        if (urlInp) {
          this.lobbyState.updateNetworkSettings({ serverUrl: urlInp.value.trim() });
        }
        const resEl = targetEl.querySelector('#net-test-result');
        if (resEl) resEl.innerHTML = 'Статус: <b>Проверка соединения...</b>';
        const res = await this.lobbyState.testConnection();
        if (resEl) {
          resEl.innerHTML = `Статус: <b>${res.message}</b>${res.pingMs !== null ? ` • Пинг: <b>${res.pingMs} мс</b>` : ''}`;
        }
        const topPill = this.startScreen.querySelector('#so2-net-pill');
        if (topPill) {
          topPill.className = `so2-net-pill ${this.lobbyState.connectionStatus}`;
          const span = topPill.querySelector('span:last-child');
          if (span) span.textContent = this.lobbyState.connectionMessage;
        }
      });
    }

    if (isModal) {
      targetEl.querySelector('#btn-close-settings')?.addEventListener('click', () => {
        this.settingsModal.classList.add('hidden');
      });
    }
  }

  public openSettings(): void {
    this.settingsModal.classList.remove('hidden');
    this.renderSettingsPanel(this.settingsModal, true);
  }

  public showStart(): void {
    this.buildStartScreen();
    this.startScreen.classList.remove('hidden');
    this.pauseScreen.classList.add('hidden');
    this.endScreen.classList.add('hidden');
  }

  public showPlaying(): void {
    this.startScreen.classList.add('hidden');
    this.pauseScreen.classList.add('hidden');
    this.endScreen.classList.add('hidden');
    this.settingsModal.classList.add('hidden');
    this.matchRulesModal.classList.add('hidden');
  }

  public showPause(): void {
    this.pauseScreen.classList.remove('hidden');
  }

  public showMatchEnd(match: MatchState, players: PlayerState[]): void {
    this.pauseScreen.classList.add('hidden');
    this.endScreen.classList.remove('hidden');

    const localPlayer = players.find((p) => !p.isBot);
    if (localPlayer) {
      const won =
        match.mode === 'gungame'
          ? match.winner === localPlayer.name
          : match.winner === localPlayer.team;
      this.lobbyState.recordMatchResult(localPlayer.kills, won);
    }

    let title = 'МАТЧ ЗАВЕРШЁН';
    if (match.mode === 'gungame') {
      title = `ПОБЕДИТЕЛЬ: ${match.winner}`;
    } else if (match.mode === 'zombie') {
      title =
        match.winner === 'zombie'
          ? 'ЗОМБИ ЗАРАЗИЛИ ВСЕХ!'
          : 'ВЫЖИВШИЕ ПОБЕДИЛИ!';
    } else {
      title =
        match.winner === 'blue'
          ? 'ПОБЕДА СИНИХ!'
          : match.winner === 'red'
            ? 'ПОБЕДА КРАСНЫХ!'
            : 'НИЧЬЯ!';
    }

    const topPlayers = [...players]
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
      .slice(0, 8);

    const rows = topPlayers
      .map(
        (p) => `<tr class="${p.team}">
          <td>${p.name}</td>
          <td>${p.kills}</td>
          <td>${p.deaths}</td>
          <td>${p.headshots}</td>
        </tr>`
      )
      .join('');

    this.endScreen.innerHTML = `
      <div class="menu-card end-card">
        <h2 class="end-title ${match.winner ?? 'draw'}">${title}</h2>
        <div class="end-score">
          <span class="blue">${match.scoreBlue}</span> : <span class="red">${match.scoreRed}</span>
        </div>
        <table class="end-table">
          <thead><tr><th>Игрок</th><th>Убийства</th><th>Смерти</th><th>Хедшоты</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="menu-actions">
          <button type="button" class="btn-primary" id="btn-play-again">СЫГРАТЬ ЕЩЁ</button>
          <button type="button" class="btn-secondary" id="btn-end-menu">В ЛОББИ</button>
        </div>
      </div>
    `;

    this.endScreen.querySelector('#btn-play-again')!.addEventListener('click', () => {
      const team: Team =
        this.selectedTeam === 'random'
          ? Math.random() < 0.5
            ? 'blue'
            : 'red'
          : this.selectedTeam;
      this.callbacks.onStartMatch(
        team,
        this.selectedMode,
        this.selectedMapId,
        this.selectedDifficulty,
        this.matchRulesLocked ? { ...DEFAULT_MATCH_RULES } : { ...this.matchRules }
      );
    });
    this.endScreen.querySelector('#btn-end-menu')!.addEventListener('click', () => {
      this.callbacks.onExitToMenu();
    });
  }
}
