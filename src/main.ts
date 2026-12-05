import './styles.css';
import { BotController } from './ai/botController';
import { DEFAULT_MATCH_RULES, DEFAULT_SETTINGS } from './config/game';
import { WEAPONS } from './config/weapons';
import { GameSimulation, NetworkStepCallbacks } from './core/match';
import { getLookDirection, getPlayerEyePosition, raycastShot } from './core/physics';
import { getPlayerAvailableWeapons } from './core/weapons';
import {
  BotDifficulty,
  GameMode,
  GameSettings,
  MatchRules,
  PlayerInput,
  PlayerState,
  Team,
} from './core/types';
import { DesktopInput } from './input/desktopInput';
import { TouchInput } from './input/touchInput';
import { InputAdapter, resolveControlMode } from './input/types';
import { getMapById, POLYGON_MAP } from './maps';
import { getZoneCallout } from './maps/callouts';
import { LobbyRoom } from './network/lobbyState';
import { NetGameEvent, NetPlayerState, NetSnapshot } from './network/protocol';
import { LocalTransport } from './network/transport';
import { SoundEngine } from './render/audio';
import { assets } from './render/assetLoader';
import { SceneRenderer } from './render/sceneRenderer';
import { BuyMenu } from './ui/buyMenu';
import { GameHUD } from './ui/hud';
import {
  HudCustomizer,
  HudLayoutConfig,
  loadHudLayout,
} from './ui/hudCustomizer';
import { LoadingScreen } from './ui/loadingScreen';
import { GameMenus } from './ui/menus';
import { Minimap } from './ui/minimap';

const SETTINGS_STORAGE_KEY = 'voxel_strike_settings_v3';
const MATCH_RULES_STORAGE_KEY = 'voxel_strike_rules_v1';

function loadMatchRules(): MatchRules {
  try {
    const raw = localStorage.getItem(MATCH_RULES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MATCH_RULES };
    return { ...DEFAULT_MATCH_RULES, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_MATCH_RULES };
  }
}

function saveMatchRules(rules: MatchRules): void {
  try {
    localStorage.setItem(MATCH_RULES_STORAGE_KEY, JSON.stringify(rules));
  } catch {
    // ignore
  }
}

function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      crosshair: {
        ...DEFAULT_SETTINGS.crosshair,
        ...(parsed.crosshair ?? {}),
      },
    };
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  }
}

function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage quota errors
  }
}

class CrosspointZeroApp {
  private settings: GameSettings;
  private matchRules: MatchRules;
  private spectatingTargetId: string | null = null;
  private sim: GameSimulation;
  private botAI: BotController;
  private transport: LocalTransport;
  private renderer: SceneRenderer;
  private sound: SoundEngine;
  private hud: GameHUD;
  private minimap: Minimap;
  private buyMenu: BuyMenu;
  private menus: GameMenus;
  private loadingScreen: LoadingScreen;
  private hudCustomizer: HudCustomizer;
  private hudLayout: HudLayoutConfig;
  private currentMapId = POLYGON_MAP.id;
  private desktopInput: DesktopInput;
  private touchInput: TouchInput;
  private activeInput: InputAdapter;

  private lastTime = performance.now();
  private fpsFrames = 0;
  private fpsTimer = 0;
  private aiDebug = false;
  private lastLocalAimPressed = false;
  private isNetworkMatch = false;
  private netSendAccum = 0;
  private netLastInteract = false;
  private netElapsedTime = 0;
  private remoteInterp = new Map<
    string,
    {
      pos: { x: number; y: number; z: number };
      yaw: number;
      pitch: number;
      walkPhase: number;
    }
  >();

  constructor() {
    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    const uiRoot = document.getElementById('ui-root') as HTMLElement;

    this.settings = loadSettings();
    this.matchRules = loadMatchRules();
    this.sim = new GameSimulation(POLYGON_MAP);
    this.botAI = new BotController(
      POLYGON_MAP.waypoints,
      POLYGON_MAP.bombSites,
      this.sim.colliders,
      POLYGON_MAP.bounds
    );
    this.transport = new LocalTransport();
    this.sound = new SoundEngine();
    this.sound.setVolume(this.settings.volume);

    this.renderer = new SceneRenderer(canvas, this.settings);
    this.renderer.applySettings(this.settings);

    this.hud = new GameHUD(uiRoot);
    this.hud.applyCrosshairSettings(this.settings.crosshair);
    this.hud.setFpsVisible(this.settings.showFps);

    this.minimap = new Minimap(uiRoot);
    this.minimap.setMap(POLYGON_MAP);
    this.loadingScreen = new LoadingScreen(uiRoot);
    this.hudLayout = loadHudLayout();
    this.hudCustomizer = new HudCustomizer(
      uiRoot,
      (layout) => {
        this.hudLayout = layout;
        this.touchInput.applyHudLayout(layout);
        if (resolveControlMode(this.settings.controlMode) === 'touch') {
          this.minimap.applyHudLayout(layout.minimap);
        }
      },
      () => {}
    );

    this.buyMenu = new BuyMenu(uiRoot, {
      onBuyWeapon: (weaponId) => {
        if (this.isNetworkMatch) {
          this.menus.lobbyState.ws.sendBuy('weapon', weaponId);
          return;
        }
        if (this.sim.buyWeapon(this.sim.localPlayerId, weaponId)) {
          const local = this.sim.getLocalPlayer();
          if (local) {
            this.buyMenu.render(
              local,
              this.sim.match.mode,
              this.sim.canPlayerUseBuyMenu(local)
            );
          }
        }
      },
      onBuyArmor: () => {
        if (this.isNetworkMatch) {
          this.menus.lobbyState.ws.sendBuy('armor');
          return;
        }
        if (this.sim.buyArmor(this.sim.localPlayerId)) {
          const local = this.sim.getLocalPlayer();
          if (local) {
            this.buyMenu.render(
              local,
              this.sim.match.mode,
              this.sim.canPlayerUseBuyMenu(local)
            );
          }
        }
      },
      onBuyGrenade: () => {
        if (this.isNetworkMatch) {
          this.menus.lobbyState.ws.sendBuy('grenade');
          return;
        }
        if (this.sim.buyGrenade(this.sim.localPlayerId)) {
          const local = this.sim.getLocalPlayer();
          if (local) {
            this.buyMenu.render(
              local,
              this.sim.match.mode,
              this.sim.canPlayerUseBuyMenu(local)
            );
          }
        }
      },
      onBuyDefuseKit: () => {
        if (this.isNetworkMatch) {
          this.menus.lobbyState.ws.sendBuy('defuse_kit');
          return;
        }
        if (this.sim.buyDefuseKit(this.sim.localPlayerId)) {
          const local = this.sim.getLocalPlayer();
          if (local) {
            this.buyMenu.render(
              local,
              this.sim.match.mode,
              this.sim.canPlayerUseBuyMenu(local)
            );
          }
        }
      },
      onClose: () => this.closeBuyMenu(),
    });

    this.desktopInput = new DesktopInput(canvas, {
      onPauseRequested: () => this.handlePauseOrEscape(),
      onScoreboardToggle: (show) => this.hud.setScoreboardVisible(show),
      onBuyMenuToggle: () => this.toggleBuyMenu(),
      onMapToggle: () => this.minimap.toggleFull(),
      onSpectateStep: (dir) => this.stepSpectate(dir),
    });

    this.touchInput = new TouchInput(uiRoot, {
      onPauseRequested: () => this.handlePauseOrEscape(),
      onScoreboardToggle: (show) => this.hud.setScoreboardVisible(show),
      onBuyMenuToggle: () => this.toggleBuyMenu(),
      onSpectateStep: (dir) => this.stepSpectate(dir),
    });

    this.activeInput = this.selectInputAdapter();
    this.activeInput.applySettings(this.settings);

    this.menus = new GameMenus(uiRoot, this.settings, this.matchRules, {
      onStartMatch: (team, mode, mapId, diff, rules) =>
        this.startMatch(team, mode, mapId, diff, rules),
      onStartNetworkMatch: (room, diff) =>
        void this.startNetworkMatchAsHost(room, diff),
      onMapPreviewChanged: (mapId, mode) => this.switchMap(mapId, mode),
      onResume: () => this.resumeMatch(),
      onExitToMenu: () => this.exitToMenu(),
      onSettingsChanged: (next) => this.applySettings(next),
      onMatchRulesChanged: (nextRules) => {
        this.matchRules = nextRules;
        saveMatchRules(nextRules);
      },
      onOpenHudCustomizer: () => this.hudCustomizer.open(this.hudLayout),
      onReloadTextures: () => void this.reloadTexturesAndMap(),
    });

    this.menus.lobbyState.ws.onMatchStarted = (room, snapshot) =>
      void this.handleNetworkMatchStarted(room, snapshot);
    this.menus.lobbyState.ws.onNetSnapshot = (snapshot) =>
      this.applyNetworkSnapshot(snapshot);
    this.menus.lobbyState.ws.onNetEvents = (events) =>
      this.handleNetworkEvents(events);
    this.menus.lobbyState.ws.onMatchEnded = (snapshot) =>
      this.handleNetworkMatchEnded(snapshot);

    this.menus.showStart();
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F9') {
        e.preventDefault();
        this.aiDebug = !this.aiDebug;
        return;
      }
      if (e.defaultPrevented) return;
      if (this.buyMenu.isOpen() && (e.code === 'KeyB' || e.code === 'Escape')) {
        e.preventDefault();
        this.closeBuyMenu();
      }
    });
    requestAnimationFrame(this.loop);
  }

  private switchMap(mapId: string, _mode?: GameMode): void {
    this.currentMapId = mapId;
    const map = getMapById(mapId);
    this.sim.setMap(map);
    this.minimap.setMap(map);
  }

  private async reloadTexturesAndMap(): Promise<void> {
    const map = getMapById(this.currentMapId);
    assets.clearCache();
    this.loadingScreen.show(map.name);
    const loaded = await this.renderer.loadMapAsync(map, (pct, stage) =>
      this.loadingScreen.setProgress(pct, stage)
    );
    this.sim.setLoadedMap(map, loaded);
    this.botAI.setMapData(
      map.waypoints,
      loaded.bombSites,
      loaded.colliders,
      loaded.bounds,
      loaded.colMeshes
    );
    this.minimap.setMap(this.sim.map, loaded.colliders);
    this.loadingScreen.hide();
  }

  private selectInputAdapter(): InputAdapter {
    const mode = resolveControlMode(this.settings.controlMode);
    if (mode === 'touch') {
      this.desktopInput.setEnabled(false);
      this.hud.setTouchLayout(true);
      this.touchInput.applyHudLayout(this.hudLayout);
      this.minimap.applyHudLayout(this.hudLayout.minimap);
      return this.touchInput;
    }
    this.touchInput.setEnabled(false);
    this.hud.setTouchLayout(false);
    this.minimap.applyHudLayout(null);
    return this.desktopInput;
  }

  private applySettings(next: GameSettings): void {
    this.settings = next;
    saveSettings(next);
    this.sound.setVolume(next.volume);
    this.renderer.applySettings(next);
    this.hud.applyCrosshairSettings(next.crosshair);
    this.hud.setFpsVisible(next.showFps);

    const wasPlaying =
      this.sim.match.phase === 'playing' && !this.buyMenu.isOpen();
    this.activeInput = this.selectInputAdapter();
    this.activeInput.applySettings(next);
    this.activeInput.setEnabled(wasPlaying);
  }

  private async startMatch(
    team: Team,
    mode: GameMode,
    mapId: string,
    difficulty: BotDifficulty,
    rules: MatchRules
  ): Promise<void> {
    this.isNetworkMatch = false;
    this.hud.setPing(null);
    this.remoteInterp.clear();
    this.sound.unlock();
    this.tryFullscreenOnMobile();

    this.spectatingTargetId = null;
    this.currentMapId = mapId;
    const map = getMapById(mapId);

    this.loadingScreen.show(map.name);
    const loaded = await this.renderer.loadMapAsync(map, (pct, stage) =>
      this.loadingScreen.setProgress(pct, stage)
    );
    this.sim.setLoadedMap(map, loaded);
    this.botAI.setMapData(
      map.waypoints,
      loaded.bombSites,
      loaded.colliders,
      loaded.bounds,
      loaded.colMeshes
    );
    this.minimap.setMap(this.sim.map, loaded.colliders);
    this.loadingScreen.hide();

    this.sim.localCtSkin = this.settings.ctSkin;
    this.sim.localTSkin = this.settings.tSkin;
    this.botAI.setDifficulty(difficulty);
    this.sim.startMatch(team, mode, rules);
    const localPlayer = this.sim.getLocalPlayer();
    if (localPlayer) {
      localPlayer.name = this.menus.lobbyState.profile.nickname;
    }

    this.buyMenu.close();
    this.menus.showPlaying();
    this.hud.setVisible(true);
    this.minimap.setVisible(true);
    this.hud.setScoreboardVisible(false);

    this.activeInput = this.selectInputAdapter();
    this.activeInput.applySettings(this.settings);
    this.activeInput.setEnabled(true);
    if (this.activeInput.kind === 'desktop') {
      this.desktopInput.requestPointerLock();
    }
  }

  private async startNetworkMatchAsHost(
    room: LobbyRoom,
    difficulty: BotDifficulty
  ): Promise<void> {
    this.sound.unlock();
    this.botAI.setDifficulty(difficulty);
    this.currentMapId = room.mapId;
    const map = getMapById(room.mapId);
    this.loadingScreen.show(map.name);
    const loaded = await this.renderer.loadMapAsync(map, (pct, stage) =>
      this.loadingScreen.setProgress(pct, stage)
    );
    this.sim.setLoadedMap(map, loaded);
    this.botAI.setMapData(
      map.waypoints,
      loaded.bombSites,
      loaded.colliders,
      loaded.bounds,
      loaded.colMeshes
    );
    this.minimap.setMap(this.sim.map, loaded.colliders);
    this.loadingScreen.hide();
    this.menus.lobbyState.ws.startRoomMatch(loaded.spawns, loaded.bombSites);
  }

  private async handleNetworkMatchStarted(
    room: LobbyRoom,
    snapshot: NetSnapshot
  ): Promise<void> {
    this.sound.unlock();
    this.tryFullscreenOnMobile();
    this.isNetworkMatch = true;
    this.netSendAccum = 0;
    this.netElapsedTime = 0;
    this.spectatingTargetId = null;
    this.remoteInterp.clear();

    const map = getMapById(room.mapId);
    if (this.currentMapId !== room.mapId || this.sim.colliders.length === 0) {
      this.currentMapId = room.mapId;
      this.loadingScreen.show(map.name);
      const loaded = await this.renderer.loadMapAsync(map, (pct, stage) =>
        this.loadingScreen.setProgress(pct, stage)
      );
      this.sim.setLoadedMap(map, loaded);
      this.botAI.setMapData(
        map.waypoints,
        loaded.bombSites,
        loaded.colliders,
        loaded.bounds,
        loaded.colMeshes
      );
      this.minimap.setMap(this.sim.map, loaded.colliders);
      this.loadingScreen.hide();
    }

    this.sim.localPlayerId = this.menus.lobbyState.profile.playerId;
    this.sim.localCtSkin = this.settings.ctSkin;
    this.sim.localTSkin = this.settings.tSkin;
    this.sim.players = [];
    this.applyNetworkSnapshot(snapshot);
    this.sim.match.phase = 'playing';

    this.buyMenu.close();
    this.menus.showPlaying();
    this.hud.setVisible(true);
    this.hud.setPing(this.menus.lobbyState.connectionPingMs);
    this.minimap.setVisible(true);
    this.hud.setScoreboardVisible(false);

    this.activeInput = this.selectInputAdapter();
    this.activeInput.applySettings(this.settings);
    this.activeInput.setEnabled(true);
    if (this.activeInput.kind === 'desktop') {
      this.desktopInput.requestPointerLock();
    }
  }

  private toPlayerState(np: NetPlayerState): PlayerState {
    return {
      ...np,
      position: { ...np.position },
      velocity: { ...np.velocity },
      weapons: JSON.parse(JSON.stringify(np.weapons)),
      fireCooldown: 0,
      reloadTimer: 0,
      switchTimer: 0,
      damageDealtTo: {},
      recoilPitch: 0,
      spreadBloom: 0,
      landingSlowTimer: 0,
      jumpCooldown: 0,
      lastFireTime: 0,
      deathTime: 0,
      lastDamageTime: 0,
      lastAttackerPos: null,
    };
  }

  private applyNetworkSnapshot(snapshot: NetSnapshot): void {
    if (!this.isNetworkMatch) return;
    const prevPhase = this.sim.match.phase;
    this.sim.match = {
      ...snapshot.match,
      phase: prevPhase === 'paused' ? 'paused' : snapshot.match.phase,
      bomb: { ...snapshot.match.bomb },
      killFeed: [...snapshot.match.killFeed],
    };
    this.sim.grenades = snapshot.grenades.map((g) => ({ ...g }));

    const isHost =
      this.menus.lobbyState.currentRoom?.hostId ===
      this.menus.lobbyState.profile.playerId;

    const incomingIds = new Set(snapshot.players.map((p) => p.id));
    this.sim.players = this.sim.players.filter((p) => incomingIds.has(p.id));
    for (const id of Array.from(this.remoteInterp.keys())) {
      if (!incomingIds.has(id)) this.remoteInterp.delete(id);
    }

    for (const np of snapshot.players) {
      let existing = this.sim.players.find((p) => p.id === np.id);
      if (!existing) {
        existing = this.toPlayerState(np);
        if (existing.id === this.sim.localPlayerId) {
          existing.characterSkin =
            existing.team === 'blue' ? this.settings.ctSkin : this.settings.tSkin;
        }
        this.sim.players.push(existing);
        this.remoteInterp.set(np.id, {
          pos: { ...np.position },
          yaw: np.yaw,
          pitch: np.pitch,
          walkPhase: np.walkPhase,
        });
        continue;
      }

      const wasAlive = existing.alive;
      const wasTeam = existing.team;
      existing.name = np.name;
      existing.team = np.team;
      existing.alive = np.alive;
      existing.hp = np.hp;
      existing.maxHp = np.maxHp;
      existing.armor = np.armor;
      existing.maxArmor = np.maxArmor;
      existing.grenades = np.grenades;
      existing.hasBomb = np.hasBomb;
      existing.hasDefuseKit = np.hasDefuseKit;
      existing.money = np.money;
      existing.kills = np.kills;
      existing.assists = np.assists;
      existing.deaths = np.deaths;
      existing.headshots = np.headshots;
      existing.score = np.score;
      existing.gunGameLevel = np.gunGameLevel;
      existing.gunGameProgress = np.gunGameProgress;
      existing.pingMs = np.pingMs;
      existing.spawnProtectionTimer = np.spawnProtectionTimer;
      existing.respawnTimer = np.respawnTimer;
      if (np.team === 'zombie') {
        existing.characterSkin = 'zombie';
      } else if (wasTeam !== np.team) {
        existing.characterSkin = np.characterSkin;
      }

      const isLocal = np.id === this.sim.localPlayerId;
      const isHostBot = isHost && np.isBot;

      if (isLocal) {
        existing.reloading = np.reloading;
        existing.weapons = JSON.parse(JSON.stringify(np.weapons));
        if (np.team === 'zombie' || this.sim.match.mode === 'gungame') {
          existing.activeWeapon = np.activeWeapon;
        }
        existing.primaryWeapon = np.primaryWeapon;
        existing.secondaryWeapon = np.secondaryWeapon;
        const dist = Math.hypot(
          existing.position.x - np.position.x,
          existing.position.y - np.position.y,
          existing.position.z - np.position.z
        );
        if ((!wasAlive && np.alive) || snapshot.match.freezeTimer > 0.1 || dist > 8) {
          existing.position = { ...np.position };
          existing.velocity = { ...np.velocity };
          if (!wasAlive && np.alive) {
            existing.yaw = np.yaw;
            existing.pitch = np.pitch;
          }
        }
        if (this.buyMenu.isOpen()) {
          this.buyMenu.render(
            existing,
            this.sim.match.mode,
            this.sim.canPlayerUseBuyMenu(existing)
          );
        }
      } else if (isHostBot) {
        if (!wasAlive && np.alive) {
          existing.position = { ...np.position };
          existing.velocity = { ...np.velocity };
          existing.yaw = np.yaw;
        }
        existing.activeWeapon = np.activeWeapon;
        existing.weapons = JSON.parse(JSON.stringify(np.weapons));
      } else {
        existing.crouching = np.crouching;
        existing.sprinting = np.sprinting;
        existing.aiming = np.aiming;
        existing.grounded = np.grounded;
        existing.activeWeapon = np.activeWeapon;
        existing.reloading = np.reloading;
        if (!wasAlive && np.alive) {
          existing.position = { ...np.position };
          existing.yaw = np.yaw;
          existing.pitch = np.pitch;
        }
        this.remoteInterp.set(np.id, {
          pos: { ...np.position },
          yaw: np.yaw,
          pitch: np.pitch,
          walkPhase: np.walkPhase,
        });
      }
    }
  }

  private handleNetworkEvents(events: NetGameEvent[]): void {
    if (!this.isNetworkMatch) return;
    for (const ev of events) {
      if (ev.type === 'fire') {
        if (ev.shooterId === this.sim.localPlayerId) continue;
        this.sim.events.push({
          ...ev,
          isLocalPlayer: false,
        });
      } else if (ev.type === 'reload_start') {
        this.sim.events.push({
          ...ev,
          isLocalPlayer: ev.playerId === this.sim.localPlayerId,
        });
      } else if (ev.type === 'bomb_plant_tick') {
        this.sim.events.push({
          type: 'bomb_plant_tick',
          isLocalPlayer: ev.playerId === this.sim.localPlayerId,
        });
      } else {
        this.sim.events.push(ev);
      }
    }
    this.processSimEvents();
  }

  private handleNetworkMatchEnded(snapshot: NetSnapshot): void {
    if (!this.isNetworkMatch) return;
    this.applyNetworkSnapshot(snapshot);
    this.buyMenu.close();
    this.activeInput.setEnabled(false);
    this.minimap.setVisible(false);
    this.hud.setScoreboardVisible(false);
    this.menus.showMatchEnd(this.sim.match, this.sim.players);
  }

  private interpolateRemotePlayers(dt: number): void {
    const isHost =
      this.menus.lobbyState.currentRoom?.hostId ===
      this.menus.lobbyState.profile.playerId;
    const alpha = Math.min(1, dt * 16);

    for (const p of this.sim.players) {
      if (p.id === this.sim.localPlayerId || (isHost && p.isBot)) continue;
      const target = this.remoteInterp.get(p.id);
      if (!target) continue;

      const dist = Math.hypot(
        target.pos.x - p.position.x,
        target.pos.y - p.position.y,
        target.pos.z - p.position.z
      );
      if (dist > 6.0) {
        p.position.x = target.pos.x;
        p.position.y = target.pos.y;
        p.position.z = target.pos.z;
        p.yaw = target.yaw;
        p.pitch = target.pitch;
        p.walkPhase = target.walkPhase;
      } else {
        p.position.x += (target.pos.x - p.position.x) * alpha;
        p.position.y += (target.pos.y - p.position.y) * alpha;
        p.position.z += (target.pos.z - p.position.z) * alpha;
        const yawDiff =
          ((target.yaw - p.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
        p.yaw += yawDiff * alpha;
        p.pitch += (target.pitch - p.pitch) * alpha;
        p.walkPhase += (target.walkPhase - p.walkPhase) * alpha;
      }
    }
  }

  private toggleBuyMenu(): void {
    if (this.sim.match.phase !== 'playing') return;
    if (this.buyMenu.isOpen()) {
      this.closeBuyMenu();
      return;
    }
    const local = this.sim.getLocalPlayer();
    if (!local) return;
    if (this.sim.match.mode === 'gungame' || this.sim.match.mode === 'zombie') {
      return;
    }

    this.activeInput.setEnabled(false);
    this.buyMenu.open(
      local,
      this.sim.match.mode,
      this.sim.canPlayerUseBuyMenu(local)
    );
  }

  private closeBuyMenu(): void {
    if (!this.buyMenu.isOpen()) return;
    this.buyMenu.close();
    if (this.sim.match.phase === 'playing') {
      this.activeInput.setEnabled(true);
      if (this.activeInput.kind === 'desktop') {
        this.desktopInput.requestPointerLock();
      }
    }
  }

  private handlePauseOrEscape(): void {
    if (this.buyMenu.isOpen()) {
      this.closeBuyMenu();
      return;
    }
    this.pauseMatch();
  }

  private pauseMatch(): void {
    if (this.sim.match.phase !== 'playing') return;
    this.sim.match.phase = 'paused';
    this.activeInput.setEnabled(false);
    this.hud.setScoreboardVisible(false);
    this.menus.showPause();
  }

  private resumeMatch(): void {
    if (this.sim.match.phase !== 'paused') return;
    this.sound.unlock();
    this.sim.match.phase = 'playing';
    this.menus.showPlaying();
    this.activeInput.setEnabled(true);
    if (this.activeInput.kind === 'desktop') {
      this.desktopInput.requestPointerLock();
    }
  }

  private exitToMenu(): void {
    if (this.isNetworkMatch) {
      this.isNetworkMatch = false;
      this.hud.setPing(null);
      this.menus.lobbyState.leaveRoom();
    }
    this.sim.match.phase = 'menu';
    this.buyMenu.close();
    this.activeInput.setEnabled(false);
    this.hud.setVisible(false);
    this.minimap.setVisible(false);
    this.hud.setScoreboardVisible(false);
    this.menus.showStart();
  }

  private tryFullscreenOnMobile(): void {
    if (resolveControlMode(this.settings.controlMode) !== 'touch') return;
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
  }

  private checkAutoFire(input: PlayerInput): void {
    if (!this.settings.autoFire || input.fire) return;
    const local = this.sim.getLocalPlayer();
    if (!local || !local.alive) return;

    const cfg = WEAPONS[local.activeWeapon];
    const eye = getPlayerEyePosition(local);
    const dir = getLookDirection(local.yaw, local.pitch);
    const teamFilter =
      this.sim.match.mode === 'gungame' ? undefined : local.team;
    const hit = raycastShot(
      eye,
      dir,
      cfg.range,
      this.sim.colliders,
      this.sim.players,
      local.id,
      teamFilter
    );
    if (hit && hit.hitType === 'player') {
      input.fire = true;
    }
  }

  private processSimEvents(): void {
    const local = this.sim.getLocalPlayer();

    for (const ev of this.sim.events) {
      if (ev.type === 'fire') {
        const shooter = this.sim.players.find((p) => p.id === ev.shooterId);
        if (shooter && !WEAPONS[ev.weapon].isMelee) {
          this.botAI.notifyGunfire(ev.origin, shooter.team, this.sim.players);
          this.minimap.notifyShot(
            ev.shooterId,
            this.isNetworkMatch ? this.netElapsedTime : this.sim.getElapsedTime()
          );
        }

        if (ev.isLocalPlayer) {
          const heavy =
            ev.weapon === 'zombie_claw' &&
            this.lastLocalAimPressed;
          this.renderer.weaponView.triggerFire(ev.weapon, heavy);
          this.sound.playWeaponFire(ev.weapon, 1.0);
          if (!WEAPONS[ev.weapon].isMelee && local) {
            const rightDir = {
              x: Math.cos(local.yaw),
              y: 0,
              z: -Math.sin(local.yaw),
            };
            this.renderer.effects.spawnShell(ev.origin, rightDir);
          }
        } else if (local) {
          const dist = Math.hypot(
            ev.origin.x - local.position.x,
            ev.origin.z - local.position.z
          );
          const factor = Math.max(0, 1 - dist / 45);
          this.sound.playWeaponFire(ev.weapon, factor * 0.65);
        }

        if (!WEAPONS[ev.weapon].isMelee) {
          this.renderer.effects.spawnTracer(ev.origin, ev.endPoint);
        }

        if (ev.hitWorld && ev.hitNormal) {
          this.renderer.effects.spawnImpact(ev.endPoint, ev.hitNormal, false);
        } else if (ev.hitPlayerId) {
          this.renderer.effects.spawnImpact(
            ev.endPoint,
            { x: 0, y: 1, z: 0 },
            true
          );
        }
      } else if (ev.type === 'reload_start') {
        if (ev.isLocalPlayer) {
          this.sound.playReload();
        }
      } else if (ev.type === 'hit_confirm') {
        if (ev.attackerId === this.sim.localPlayerId) {
          this.hud.triggerHitmarker(ev.headshot);
          this.sound.playHitConfirm(ev.headshot);
        }
      } else if (ev.type === 'footstep') {
        if (ev.isLocalPlayer) {
          this.sound.playFootstep(local?.crouching ?? false);
        }
      } else if (ev.type === 'grenade_explode') {
        this.renderer.effects.spawnExplosion(ev.position);
        if (local) {
          const dist = Math.hypot(
            ev.position.x - local.position.x,
            ev.position.z - local.position.z
          );
          const factor = Math.max(0.15, 1 - dist / 45);
          this.sound.playExplosion(factor);
          if (dist < 14) {
            this.renderer.triggerShake((1 - dist / 14) * 0.8);
          }
        }
      } else if (ev.type === 'grenade_bounce') {
        if (local) {
          const dist = Math.hypot(
            ev.position.x - local.position.x,
            ev.position.z - local.position.z
          );
          this.sound.playGrenadeBounce(Math.max(0, 1 - dist / 25));
        }
      } else if (ev.type === 'bomb_beep') {
        if (local) {
          const dist = Math.hypot(
            ev.position.x - local.position.x,
            ev.position.z - local.position.z
          );
          this.sound.playC4Beep(Math.max(0.08, 1 - dist / 45), ev.pitchMultiplier);
        }
      } else if (ev.type === 'bomb_plant_tick') {
        if (ev.isLocalPlayer) {
          this.sound.playC4KeyBeep();
        }
      } else if (ev.type === 'bomb_planted') {
        this.sound.playVoiceAnnouncement('The bomb was planted');
      } else if (ev.type === 'bomb_defused') {
        this.sound.playVoiceAnnouncement('The bomb has been defused');
      } else if (ev.type === 'bomb_exploded') {
        this.renderer.effects.spawnC4Explosion(ev.position);
        this.sound.playC4Explosion();
        if (local) {
          const dist = Math.hypot(
            ev.position.x - local.position.x,
            ev.position.z - local.position.z
          );
          if (dist < 35) {
            this.renderer.triggerShake((1 - dist / 35) * 1.8);
          }
        }
      }
    }
    this.sim.events.length = 0;
  }

  private getSpectateCandidates(local: PlayerState): PlayerState[] {
    return this.sim.players.filter(
      (p) => p.alive && p.id !== local.id && p.team === local.team
    );
  }

  private resolveSpectateTarget(local: PlayerState | undefined): PlayerState | undefined {
    if (!local || local.alive) {
      this.spectatingTargetId = null;
      return undefined;
    }
    if (this.sim.match.mode !== 'bomb' && this.sim.match.mode !== 'zombie') {
      return undefined;
    }
    const candidates = this.getSpectateCandidates(local);
    if (candidates.length === 0) {
      this.spectatingTargetId = null;
      return undefined;
    }
    const current = candidates.find((c) => c.id === this.spectatingTargetId);
    if (current) return current;
    this.spectatingTargetId = candidates[0].id;
    return candidates[0];
  }

  private stepSpectate(dir: -1 | 1): void {
    const local = this.sim.getLocalPlayer();
    if (!local || local.alive) return;
    const candidates = this.getSpectateCandidates(local);
    if (candidates.length === 0) return;
    const idx = candidates.findIndex((c) => c.id === this.spectatingTargetId);
    const nextIdx =
      idx < 0 ? 0 : (idx + dir + candidates.length) % candidates.length;
    this.spectatingTargetId = candidates[nextIdx].id;
  }

  private loop = (now: number): void => {
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    this.fpsFrames++;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.5) {
      this.hud.updateFps(this.fpsFrames / this.fpsTimer);
      this.fpsFrames = 0;
      this.fpsTimer = 0;
    }

    if (this.sim.match.phase === 'playing' || (this.isNetworkMatch && this.sim.match.phase === 'paused')) {
      const localBefore = this.sim.getLocalPlayer();
      if (localBefore) {
        const available = getPlayerAvailableWeapons(
          localBefore,
          this.sim.match.mode
        );
        this.activeInput.setAvailableWeapons(available);
        if (this.activeInput.kind === 'touch') {
          this.touchInput.setBombButtonVisible(this.sim.match.mode === 'bomb');
          this.touchInput.setBuyButtonVisible(
            this.sim.match.mode === 'tdm' || this.sim.match.mode === 'bomb'
          );
          this.touchInput.setGrenadeCount(localBefore.grenades);
        }
      }

      const wasAimingBefore = localBefore?.aiming ?? false;
      const isPausedNet = this.isNetworkMatch && this.sim.match.phase === 'paused';
      const localInput = isPausedNet
        ? {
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
          }
        : this.activeInput.pollInput(wasAimingBefore);

      if (!isPausedNet) {
        this.lastLocalAimPressed = localInput.aim;
        this.checkAutoFire(localInput);
      }

      let botAiMs = 0;
      let simMs = 0;

      if (this.isNetworkMatch) {
        this.netElapsedTime += dt;
        const ws = this.menus.lobbyState.ws;
        this.hud.setPing(this.menus.lobbyState.connectionPingMs);

        const netStepCb: NetworkStepCallbacks = {
          onShot: (shot) => {
            if (shot.playerId === this.sim.localPlayerId) {
              ws.sendFire(shot);
            } else {
              ws.sendBotFire({ botId: shot.playerId, ...shot });
            }
          },
          onReload: (playerId, weapon) => {
            if (playerId === this.sim.localPlayerId) {
              ws.sendReload(weapon);
            }
          },
          onGrenade: (playerId, origin, velocity) => {
            if (playerId === this.sim.localPlayerId) {
              ws.sendThrowGrenade(origin, velocity);
            }
          },
        };

        const tSimStart = performance.now();
        if (localBefore && localBefore.alive) {
          this.sim.stepNetworkPlayer(localBefore, localInput, dt, netStepCb);
          this.netLastInteract =
            localInput.interact ||
            (localBefore.activeWeapon === 'c4' && localInput.fire);
        } else {
          this.netLastInteract = false;
        }

        const isHost =
          this.menus.lobbyState.currentRoom?.hostId ===
          this.menus.lobbyState.profile.playerId;
        const botStatesForSync: Array<{
          id: string;
          position: { x: number; y: number; z: number };
          velocity: { x: number; y: number; z: number };
          yaw: number;
          pitch: number;
          grounded: boolean;
          crouching: boolean;
          sprinting: boolean;
          aiming: boolean;
          activeWeapon: PlayerState['activeWeapon'];
          walkPhase: number;
          interact: boolean;
        }> = [];

        if (isHost) {
          const tAiStart = performance.now();
          for (const p of this.sim.players) {
            if (p.isBot && p.alive) {
              const botInp = this.botAI.computeInput(
                p,
                this.sim.players,
                this.sim.colliders,
                this.sim.match,
                this.netElapsedTime,
                dt
              );
              this.sim.stepNetworkPlayer(p, botInp, dt, netStepCb);
              botStatesForSync.push({
                id: p.id,
                position: { ...p.position },
                velocity: { ...p.velocity },
                yaw: p.yaw,
                pitch: p.pitch,
                grounded: p.grounded,
                crouching: p.crouching,
                sprinting: p.sprinting,
                aiming: p.aiming,
                activeWeapon: p.activeWeapon,
                walkPhase: p.walkPhase,
                interact: botInp.interact || (p.activeWeapon === 'c4' && botInp.fire),
              });
            }
          }
          botAiMs = performance.now() - tAiStart;
        }

        this.interpolateRemotePlayers(dt);
        simMs = performance.now() - tSimStart;
        this.processSimEvents();

        this.netSendAccum += dt;
        if (this.netSendAccum >= 0.04) {
          this.netSendAccum = 0;
          if (localBefore && localBefore.alive) {
            ws.sendPlayerState({
              position: { ...localBefore.position },
              velocity: { ...localBefore.velocity },
              yaw: localBefore.yaw,
              pitch: localBefore.pitch,
              grounded: localBefore.grounded,
              crouching: localBefore.crouching,
              sprinting: localBefore.sprinting,
              aiming: localBefore.aiming,
              activeWeapon: localBefore.activeWeapon,
              walkPhase: localBefore.walkPhase,
              interact: this.netLastInteract,
            });
          }
          if (isHost && botStatesForSync.length > 0) {
            ws.sendBotSync(botStatesForSync);
          }
        }
      } else {
        const inputs = new Map<string, PlayerInput>();
        this.transport.sendInput(localInput);

        const consumed = this.transport.consumeLatestInput();
        if (consumed) {
          inputs.set(this.sim.localPlayerId, consumed);
        }

        const tAiStart = performance.now();
        for (const p of this.sim.players) {
          if (p.isBot) {
            inputs.set(
              p.id,
              this.botAI.computeInput(
                p,
                this.sim.players,
                this.sim.colliders,
                this.sim.match,
                this.sim.getElapsedTime(),
                dt
              )
            );
          }
        }
        botAiMs = performance.now() - tAiStart;

        const tSimStart = performance.now();
        this.sim.step(dt, inputs);
        simMs = performance.now() - tSimStart;
        this.processSimEvents();
      }

      (this as unknown as { _lastBotAiMs: number; _lastSimMs: number })._lastBotAiMs = botAiMs;
      (this as unknown as { _lastBotAiMs: number; _lastSimMs: number })._lastSimMs = simMs;

      const local = this.sim.getLocalPlayer();
      if (wasAimingBefore && local && !local.aiming) {
        this.desktopInput.clearAimToggle();
        this.touchInput.clearAimToggle();
      }
      const spectateTarget = this.resolveSpectateTarget(local);
      const isSpectating = Boolean(local && !local.alive && spectateTarget);
      this.desktopInput.setSpectating(isSpectating);
      this.touchInput.setSpectating(isSpectating);

      if (local && this.activeInput.kind === 'touch') {
        this.touchInput.highlightWeapon(local.activeWeapon);
        this.hud.setPointerHintVisible(false);
      } else {
        const allowBuy =
          this.sim.match.mode === 'tdm' || this.sim.match.mode === 'bomb';
        this.hud.setPointerHintVisible(
          !isPausedNet &&
            !isSpectating &&
            !this.desktopInput.isPointerLocked() &&
            !this.buyMenu.isOpen(),
          allowBuy
        );
      }

      const elapsedForHud = this.isNetworkMatch
        ? this.netElapsedTime
        : this.sim.getElapsedTime();

      this.hud.update(
        this.sim.match,
        this.sim.players,
        local,
        elapsedForHud,
        dt,
        spectateTarget
      );
      const calloutPlayer = local?.alive ? local : spectateTarget;
      this.hud.setCallout(
        calloutPlayer
          ? getZoneCallout(this.sim.map.id, calloutPlayer.position)
          : ''
      );
      this.minimap.update(
        this.sim.match,
        this.sim.players,
        local,
        this.sim.colliders,
        elapsedForHud
      );

      if (!this.isNetworkMatch && this.sim.match.winner !== null) {
        this.buyMenu.close();
        this.activeInput.setEnabled(false);
        this.minimap.setVisible(false);
        this.hud.setScoreboardVisible(false);
        this.menus.showMatchEnd(this.sim.match, this.sim.players);
      }
    }

    const localForRender = this.sim.getLocalPlayer();
    const specForRender = this.resolveSpectateTarget(localForRender);
    this.renderer.updateAIDebug(
      this.aiDebug && this.sim.match.phase === 'playing',
      this.aiDebug ? this.botAI.getDebugStates(this.sim.players) : []
    );
    const tRenderStart = performance.now();
    this.renderer.render(
      this.sim.match.phase,
      this.sim.players,
      localForRender,
      this.sim.match.bomb,
      this.sim.grenades,
      dt,
      specForRender,
      this.isNetworkMatch ? this.netElapsedTime : this.sim.getElapsedTime()
    );
    const renderMs = performance.now() - tRenderStart;
    const info = this.renderer.renderer.info.render;
    const statsObj = {
      calls: info.calls,
      triangles: info.triangles,
      fps: this.fpsTimer > 0 ? Math.round(this.fpsFrames / this.fpsTimer) : 60,
      botAiMs: Number(((this as unknown as { _lastBotAiMs?: number })._lastBotAiMs ?? 0).toFixed(2)),
      simMs: Number(((this as unknown as { _lastSimMs?: number })._lastSimMs ?? 0).toFixed(2)),
      renderMs: Number(renderMs.toFixed(2)),
    };
    (window as unknown as Record<string, unknown>).__perfStats = statsObj;
    let perfEl = document.getElementById('perf-stats');
    if (this.aiDebug) {
      if (!perfEl) {
        perfEl = document.createElement('div');
        perfEl.id = 'perf-stats';
        perfEl.style.cssText = 'position:fixed;left:8px;top:4px;z-index:99;font:10px monospace;color:#94a3b8;background:rgba(0,0,0,0.45);padding:2px 5px;pointer-events:none;';
        document.body.appendChild(perfEl);
      }
      perfEl.style.display = 'block';
      if (!perfEl.textContent || this.fpsFrames <= 1) {
        perfEl.textContent = JSON.stringify(statsObj);
      }
    } else if (perfEl) {
      perfEl.style.display = 'none';
    }
    requestAnimationFrame(this.loop);
  };
}

window.addEventListener('DOMContentLoaded', () => {
  new CrosspointZeroApp();
});
