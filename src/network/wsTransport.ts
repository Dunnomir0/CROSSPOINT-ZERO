import { GameMode, MatchRules, PlayerInput, Team, Vec3, WeaponId } from '../core/types';
import { BombSite, SpawnPoint } from '../maps/types';
import { ConnectionStatus, LobbyRoom, ServerListItem } from './lobbyState';
import {
  ClientMessage,
  NetGameEvent,
  NetSnapshot,
  ServerMessage,
} from './protocol';
import { GameTransport, NetworkSnapshot } from './transport';

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function r2Vec(v: Vec3): Vec3 {
  return { x: r2(v.x), y: r2(v.y), z: r2(v.z) };
}

export function normalizeWsUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.startsWith('ws://') || trimmed.startsWith('wss://')) {
    return trimmed;
  }
  if (trimmed.startsWith('https://')) {
    return `wss://${trimmed.slice(8)}`;
  }
  if (trimmed.startsWith('http://')) {
    return `ws://${trimmed.slice(7)}`;
  }
  const isSecurePage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  return `${isSecurePage ? 'wss' : 'ws'}://${trimmed}`;
}

export class WebSocketTransport implements GameTransport {
  public readonly mode = 'websocket' as const;
  private ws: WebSocket | null = null;
  private url = '';
  private playerId = '';
  private nickname = '';
  private pingTimer: number | null = null;
  private lastPingMs: number | null = null;
  private snapshotCb: ((snapshot: NetworkSnapshot) => void) | null = null;

  public onStatusChange: ((status: ConnectionStatus, message: string) => void) | null = null;
  public onPingUpdate: ((pingMs: number | null) => void) | null = null;
  public onRoomsList: ((lan: ServerListItem[], pub: ServerListItem[]) => void) | null = null;
  public onRoomState: ((room: LobbyRoom | null) => void) | null = null;
  public onMatchStarted: ((room: LobbyRoom, snapshot: NetSnapshot) => void) | null = null;
  public onNetSnapshot: ((snapshot: NetSnapshot) => void) | null = null;
  public onNetEvents: ((events: NetGameEvent[]) => void) | null = null;
  public onMatchEnded: ((snapshot: NetSnapshot) => void) | null = null;
  public onError: ((message: string) => void) | null = null;

  public setIdentity(playerId: string, nickname: string): void {
    this.playerId = playerId;
    this.nickname = nickname;
    if (this.isConnected()) {
      this.send({ type: 'update_nickname', nickname });
    }
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public getCurrentUrl(): string {
    return this.url;
  }

  public getPingMs(): number | null {
    return this.lastPingMs;
  }

  private connectOnce(normalized: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      try {
        const ws = new WebSocket(normalized);
        this.ws = ws;

        const timeout = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error('Таймаут подключения к серверу'));
        }, timeoutMs);

        ws.onopen = () => {
          window.clearTimeout(timeout);
          this.onStatusChange?.('connected', 'Подключено');
          this.send({
            type: 'hello',
            playerId: this.playerId,
            nickname: this.nickname,
          });
          this.startPingLoop();
          if (!settled) {
            settled = true;
            resolve();
          }
        };

        ws.onmessage = (ev) => {
          this.handleMessage(String(ev.data));
        };

        ws.onerror = () => {
          window.clearTimeout(timeout);
          if (!settled) {
            settled = true;
            reject(new Error('Ошибка подключения к серверу'));
          }
        };

        ws.onclose = () => {
          window.clearTimeout(timeout);
          this.stopPingLoop();
          if (this.ws === ws) {
            this.ws = null;
            this.lastPingMs = null;
            this.onPingUpdate?.(null);
            this.onStatusChange?.('offline', 'Отключено от сервера');
          }
          if (!settled) {
            settled = true;
            reject(new Error('Соединение закрыто'));
          }
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  public async connect(serverUrl?: string): Promise<void> {
    const normalized = normalizeWsUrl(serverUrl ?? this.url);
    if (!normalized) {
      this.onStatusChange?.('error', 'URL сервера не указан');
      throw new Error('URL сервера не указан');
    }

    if (this.ws && this.url === normalized && this.ws.readyState === WebSocket.OPEN) {
      return;
    }

    this.disconnect();
    this.url = normalized;

    const isLocal =
      normalized.includes('localhost') ||
      normalized.includes('127.0.0.1') ||
      normalized.startsWith('ws://192.168.');

    if (!isLocal) {
      // Trigger HTTP /health wake-up in parallel for sleeping free-tier servers
      const httpUrl = normalized
        .replace(/^wss:\/\//, 'https://')
        .replace(/^ws:\/\//, 'http://');
      fetch(`${httpUrl}/health`, { mode: 'cors' }).catch(() => {});
      this.onStatusChange?.(
        'connecting',
        'Подключение / пробуждение сервера (до 30 сек)...'
      );
    } else {
      this.onStatusChange?.('connecting', `Подключение к ${normalized}...`);
    }

    const maxAttempts = isLocal ? 1 : 3;
    const timeoutPerAttempt = isLocal ? 4000 : 10000;

    let lastErr: unknown = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await this.connectOnce(normalized, timeoutPerAttempt);
        return;
      } catch (err) {
        lastErr = err;
        if (attempt < maxAttempts) {
          this.onStatusChange?.(
            'connecting',
            `Пробуждение сервера (попытка ${attempt + 1}/${maxAttempts})...`
          );
          await new Promise((r) => window.setTimeout(r, 2000));
        }
      }
    }

    this.onStatusChange?.('error', 'Сервер недоступен — проверьте адрес');
    throw lastErr instanceof Error
      ? lastErr
      : new Error('Сервер недоступен');
  }

  public disconnect(): void {
    this.stopPingLoop();
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        // ignore
      }
    }
    this.lastPingMs = null;
    this.onPingUpdate?.(null);
    this.onStatusChange?.('offline', 'Офлайн / Локально');
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.sendPing();
    this.pingTimer = window.setInterval(() => this.sendPing(), 2000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private sendPing(): void {
    if (!this.isConnected()) return;
    this.send({
      type: 'ping',
      t: performance.now(),
      lastPingMs: this.lastPingMs ?? undefined,
    });
  }

  public send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private handleMessage(raw: string): void {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(raw) as ServerMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'pong': {
        const rtt = Math.max(1, Math.round(performance.now() - msg.t));
        this.lastPingMs = rtt;
        this.onPingUpdate?.(rtt);
        break;
      }
      case 'error': {
        this.onError?.(msg.message);
        break;
      }
      case 'rooms_list': {
        this.onRoomsList?.(msg.lanRooms, msg.publicServers);
        break;
      }
      case 'room_state': {
        this.onRoomState?.(msg.room);
        break;
      }
      case 'match_started': {
        this.onMatchStarted?.(msg.room, msg.snapshot);
        break;
      }
      case 'snapshot': {
        this.onNetSnapshot?.(msg.snapshot);
        void this.snapshotCb;
        break;
      }
      case 'events': {
        this.onNetEvents?.(msg.events);
        break;
      }
      case 'match_ended': {
        this.onMatchEnded?.(msg.snapshot);
        break;
      }
    }
  }

  public sendInput(_input: PlayerInput): void {
    // Movement is client-predicted and sent via sendPlayerState at 25Hz
  }

  public onSnapshot(callback: (snapshot: NetworkSnapshot) => void): void {
    this.snapshotCb = callback;
  }

  public startMatch(_team: Team): void {
    this.send({ type: 'start_match' });
  }

  // Lobby & Matchmaking helpers
  public requestRoomsList(kind?: 'lan' | 'online'): void {
    this.send({ type: 'list_rooms', kind });
  }

  public createRoom(params: {
    kind: 'lan' | 'online';
    isPublic: boolean;
    name?: string;
    mode: GameMode;
    mapId: string;
    rules: MatchRules;
    fillWithBots: boolean;
    region?: 'ru' | 'eu';
  }): void {
    this.send({ type: 'create_room', ...params });
  }

  public joinRoom(code: string): void {
    this.send({ type: 'join_room', code });
  }

  public quickMatch(modes: GameMode[], region: 'auto' | 'ru' | 'eu'): void {
    this.send({ type: 'quick_match', modes, region });
  }

  public leaveRoom(): void {
    this.send({ type: 'leave_room' });
  }

  public switchTeam(team: 'blue' | 'red'): void {
    this.send({ type: 'switch_team', team });
  }

  public toggleReady(): void {
    this.send({ type: 'toggle_ready' });
  }

  public updateRoomConfig(patch: {
    mode?: GameMode;
    mapId?: string;
    fillWithBots?: boolean;
    rules?: MatchRules;
  }): void {
    this.send({ type: 'update_room_config', ...patch });
  }

  public startRoomMatch(mapSpawns?: SpawnPoint[], bombSites?: BombSite[]): void {
    this.send({ type: 'start_match', mapSpawns, bombSites });
  }

  public sendPlayerState(state: {
    position: Vec3;
    velocity: Vec3;
    yaw: number;
    pitch: number;
    grounded: boolean;
    crouching: boolean;
    sprinting: boolean;
    aiming: boolean;
    activeWeapon: WeaponId;
    walkPhase: number;
    interact: boolean;
  }): void {
    this.send({
      type: 'player_state',
      ...state,
      position: r2Vec(state.position),
      velocity: r2Vec(state.velocity),
      yaw: r2(state.yaw),
      pitch: r2(state.pitch),
      walkPhase: r2(state.walkPhase),
    });
  }

  public sendFire(params: {
    weapon: WeaponId;
    origin: Vec3;
    endPoint: Vec3;
    dir: Vec3;
    hitWorld: boolean;
    hitNormal?: Vec3;
    hitPlayerId?: string;
    hitZone?: 'body' | 'head';
    heavyMelee?: boolean;
  }): void {
    this.send({ type: 'fire', ...params });
  }

  public sendReload(weapon: WeaponId): void {
    this.send({ type: 'reload', weapon });
  }

  public sendBuy(
    item: 'weapon' | 'armor' | 'grenade' | 'defuse_kit',
    weaponId?: WeaponId
  ): void {
    this.send({ type: 'buy', item, weaponId });
  }

  public sendThrowGrenade(origin: Vec3, velocity: Vec3): void {
    this.send({ type: 'throw_grenade', origin, velocity });
  }

  public sendBotSync(
    bots: Array<{
      id: string;
      position: Vec3;
      velocity: Vec3;
      yaw: number;
      pitch: number;
      grounded: boolean;
      crouching: boolean;
      sprinting: boolean;
      aiming: boolean;
      activeWeapon: WeaponId;
      walkPhase: number;
      interact: boolean;
    }>
  ): void {
    this.send({
      type: 'bot_sync',
      bots: bots.map((b) => ({
        ...b,
        position: r2Vec(b.position),
        velocity: r2Vec(b.velocity),
        yaw: r2(b.yaw),
        pitch: r2(b.pitch),
        walkPhase: r2(b.walkPhase),
      })),
    });
  }

  public sendBotFire(params: {
    botId: string;
    weapon: WeaponId;
    origin: Vec3;
    endPoint: Vec3;
    dir: Vec3;
    hitWorld: boolean;
    hitNormal?: Vec3;
    hitPlayerId?: string;
    hitZone?: 'body' | 'head';
    heavyMelee?: boolean;
  }): void {
    this.send({ type: 'bot_fire', ...params });
  }
}
