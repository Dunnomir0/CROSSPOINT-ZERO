import { DEFAULT_MATCH_RULES } from '../config/game';
import { GameMode, MatchRules, Team } from '../core/types';
import { getDefaultMapForMode } from '../maps';
import { WebSocketTransport } from './wsTransport';

export interface PlayerProfile {
  nickname: string;
  playerId: string;
  kills: number;
  wins: number;
}

export interface NetworkSettings {
  serverUrl: string;
  lanUrl: string;
  region: 'auto' | 'ru' | 'eu';
}

export interface FriendEntry {
  id: string;
  nickname: string;
  status: 'offline' | 'online' | 'in_room';
  roomCode?: string;
  addedAt: number;
}

export interface LobbyPlayer {
  id: string;
  nickname: string;
  team: 'blue' | 'red';
  isHost: boolean;
  isReady: boolean;
  isBot?: boolean;
  pingMs?: number;
}

export interface LobbyRoom {
  code: string;
  kind: 'lan' | 'online';
  isPublic?: boolean;
  status?: 'lobby' | 'playing';
  name: string;
  mode: GameMode;
  mapId: string;
  rules: MatchRules;
  fillWithBots: boolean;
  hostId: string;
  players: LobbyPlayer[];
  region?: 'ru' | 'eu';
}

export interface ServerListItem {
  id: string;
  name: string;
  mode: GameMode;
  mapId: string;
  players: number;
  maxPlayers: number;
  pingMs: number;
  region: 'ru' | 'eu';
  status?: 'lobby' | 'playing';
  address?: string;
}

export type ConnectionStatus = 'offline' | 'connecting' | 'connected' | 'error';

const PROFILE_KEY = 'cpz_profile_v1';
const NETWORK_KEY = 'cpz_network_v1';
const FRIENDS_KEY = 'cpz_friends_v1';

function generatePlayerId(): string {
  const num = 1000 + Math.floor(Math.random() * 9000);
  return `#CPZ-${num}`;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function getDefaultLanUrl(): string {
  const host =
    typeof window !== 'undefined' && window.location.hostname
      ? window.location.hostname
      : 'localhost';
  return `ws://${host}:8080`;
}

const DEFAULT_ONLINE_SERVER_URL = 'wss://crosspoint-zero-server.onrender.com';

export function getDefaultOnlineUrl(): string {
  try {
    const envUrl = (import.meta as unknown as { env?: Record<string, string> }).env
      ?.VITE_DEFAULT_SERVER_URL;
    return envUrl ? envUrl.trim() : DEFAULT_ONLINE_SERVER_URL;
  } catch {
    return DEFAULT_ONLINE_SERVER_URL;
  }
}

export class LobbyStateStore {
  public profile: PlayerProfile;
  public network: NetworkSettings;
  public friends: FriendEntry[];
  public currentRoom: LobbyRoom | null = null;
  public lanRooms: ServerListItem[] = [];
  public publicServers: ServerListItem[] = [];
  public connectionStatus: ConnectionStatus = 'offline';
  public connectionPingMs: number | null = null;
  public connectionMessage = 'Офлайн / Локально';
  public readonly ws = new WebSocketTransport();
  public onStoreUpdated: (() => void) | null = null;
  public onNetworkError: ((msg: string) => void) | null = null;

  public matchmaking: {
    active: boolean;
    elapsedSec: number;
    region: 'auto' | 'ru' | 'eu';
    modes: GameMode[];
  };

  constructor() {
    this.profile = this.loadProfile();
    this.network = this.loadNetwork();
    this.friends = this.loadFriends();
    this.matchmaking = {
      active: false,
      elapsedSec: 0,
      region: this.network.region,
      modes: ['tdm', 'bomb'],
    };

    this.ws.setIdentity(this.profile.playerId, this.profile.nickname);
    this.ws.onStatusChange = (status, message) => {
      this.connectionStatus = status;
      this.connectionMessage = message;
      this.onStoreUpdated?.();
    };
    this.ws.onPingUpdate = (pingMs) => {
      this.connectionPingMs = pingMs;
      if (pingMs !== null && this.connectionStatus === 'connected') {
        this.connectionMessage = `Подключено (${pingMs} мс)`;
      }
      for (const s of this.lanRooms) s.pingMs = pingMs ?? 0;
      for (const s of this.publicServers) s.pingMs = pingMs ?? 0;
      this.onStoreUpdated?.();
    };
    this.ws.onRoomsList = (lanRooms, publicServers) => {
      const p = this.connectionPingMs ?? 0;
      this.lanRooms = lanRooms.map((r) => ({ ...r, pingMs: p }));
      this.publicServers = publicServers.map((r) => ({ ...r, pingMs: p }));
      this.onStoreUpdated?.();
    };
    this.ws.onRoomState = (room) => {
      this.currentRoom = room;
      if (room && this.matchmaking.active) {
        this.matchmaking.active = false;
      }
      this.onStoreUpdated?.();
    };
    this.ws.onError = (msg) => {
      this.onNetworkError?.(msg);
    };

    const defaultOnline = getDefaultOnlineUrl();
    if (
      defaultOnline &&
      typeof window !== 'undefined' &&
      !new URLSearchParams(window.location.search).get('room')
    ) {
      void this.ensureConnected('online', this.network.serverUrl || defaultOnline);
    }
  }

  private loadProfile(): PlayerProfile {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
        return {
          nickname: parsed.nickname?.trim() || 'Оперативник',
          playerId: parsed.playerId || generatePlayerId(),
          kills: Number(parsed.kills) || 0,
          wins: Number(parsed.wins) || 0,
        };
      }
    } catch {
      // ignore storage errors
    }
    const fresh: PlayerProfile = {
      nickname: 'Оперативник',
      playerId: generatePlayerId(),
      kills: 0,
      wins: 0,
    };
    this.saveProfile(fresh);
    return fresh;
  }

  private saveProfile(profile: PlayerProfile): void {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    } catch {
      // ignore
    }
  }

  private loadNetwork(): NetworkSettings {
    const defaultOnline = getDefaultOnlineUrl();
    try {
      const raw = localStorage.getItem(NETWORK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<NetworkSettings>;
        const savedUrl =
          parsed.serverUrl &&
          !parsed.serverUrl.includes('cpz-ws-server-production.up.railway.app')
            ? parsed.serverUrl
            : defaultOnline;
        return {
          serverUrl: savedUrl,
          lanUrl: parsed.lanUrl || getDefaultLanUrl(),
          region: parsed.region || 'auto',
        };
      }
    } catch {
      // ignore
    }
    return {
      serverUrl: defaultOnline,
      lanUrl: getDefaultLanUrl(),
      region: 'auto',
    };
  }

  private saveNetwork(): void {
    try {
      localStorage.setItem(NETWORK_KEY, JSON.stringify(this.network));
    } catch {
      // ignore
    }
  }

  private loadFriends(): FriendEntry[] {
    try {
      const raw = localStorage.getItem(FRIENDS_KEY);
      if (raw) {
        return JSON.parse(raw) as FriendEntry[];
      }
    } catch {
      // ignore
    }
    return [];
  }

  private saveFriends(): void {
    try {
      localStorage.setItem(FRIENDS_KEY, JSON.stringify(this.friends));
    } catch {
      // ignore
    }
  }

  public updateNickname(nickname: string): void {
    const clean = nickname.trim().slice(0, 18) || 'Оперативник';
    this.profile.nickname = clean;
    this.saveProfile(this.profile);
    this.ws.setIdentity(this.profile.playerId, clean);
    if (this.currentRoom) {
      const me = this.currentRoom.players.find(
        (p) => p.id === this.profile.playerId
      );
      if (me) me.nickname = clean;
    }
  }

  public recordMatchResult(kills: number, won: boolean): void {
    this.profile.kills += Math.max(0, kills);
    if (won) this.profile.wins += 1;
    this.saveProfile(this.profile);
  }

  public updateNetworkSettings(patch: Partial<NetworkSettings>): void {
    this.network = { ...this.network, ...patch };
    this.saveNetwork();
  }

  public getTargetUrl(kind: 'lan' | 'online'): string {
    if (kind === 'lan') {
      return this.network.lanUrl.trim() || getDefaultLanUrl();
    }
    return (
      this.network.serverUrl.trim() ||
      getDefaultOnlineUrl() ||
      this.network.lanUrl.trim() ||
      getDefaultLanUrl()
    );
  }

  public async ensureConnected(
    kind: 'lan' | 'online',
    overrideUrl?: string
  ): Promise<boolean> {
    const target = (overrideUrl ?? this.getTargetUrl(kind)).trim();
    if (!target) return false;
    try {
      await this.ws.connect(target);
      this.ws.requestRoomsList(kind);
      return true;
    } catch {
      return false;
    }
  }

  public async testConnection(
    targetUrl?: string
  ): Promise<{ ok: boolean; pingMs: number | null; message: string }> {
    const url = (targetUrl ?? this.getTargetUrl('online')).trim();
    if (!url) {
      this.connectionStatus = 'offline';
      this.connectionPingMs = null;
      this.connectionMessage = 'Офлайн / Локально (URL сервера не указан)';
      return { ok: false, pingMs: null, message: this.connectionMessage };
    }

    const t0 = performance.now();
    try {
      await this.ws.connect(url);
      const ping = Math.max(1, Math.round(performance.now() - t0));
      this.connectionPingMs = ping;
      this.connectionMessage = `Подключено (${ping} мс)`;
      this.ws.requestRoomsList();
      return { ok: true, pingMs: ping, message: this.connectionMessage };
    } catch {
      return {
        ok: false,
        pingMs: null,
        message: 'Сервер недоступен — проверьте адрес или запустите сервер',
      };
    }
  }

  public async createRoomAsync(
    kind: 'lan' | 'online',
    mode: GameMode,
    mapId: string,
    rules: MatchRules,
    isPublic = false
  ): Promise<boolean> {
    const ok = await this.ensureConnected(kind);
    if (!ok) {
      this.onNetworkError?.('Не удалось подключиться к серверу');
      return false;
    }
    this.ws.createRoom({
      kind,
      isPublic,
      mode,
      mapId: mapId || getDefaultMapForMode(mode).id,
      rules: { ...DEFAULT_MATCH_RULES, ...rules },
      fillWithBots: true,
      region: this.network.region === 'auto' ? 'ru' : this.network.region,
    });
    return true;
  }

  public async joinRoomByCodeAsync(
    rawCode: string,
    kind: 'lan' | 'online' = 'online',
    serverOverride?: string
  ): Promise<boolean> {
    const code = rawCode.trim().toUpperCase();
    if (code.length < 4 || code.length > 8) return false;
    const ok = await this.ensureConnected(kind, serverOverride);
    if (!ok) {
      this.onNetworkError?.('Не удалось подключиться к серверу');
      return false;
    }
    this.ws.joinRoom(code);
    return true;
  }

  public createRoom(
    kind: 'lan' | 'online',
    mode: GameMode,
    mapId: string,
    rules: MatchRules
  ): LobbyRoom {
    const code = generateRoomCode();
    const room: LobbyRoom = {
      code,
      kind,
      isPublic: false,
      status: 'lobby',
      name:
        kind === 'lan'
          ? `LAN: ${this.profile.nickname}`
          : `Комната ${this.profile.nickname}`,
      mode,
      mapId: mapId || getDefaultMapForMode(mode).id,
      rules: { ...DEFAULT_MATCH_RULES, ...rules },
      fillWithBots: true,
      hostId: this.profile.playerId,
      players: [
        {
          id: this.profile.playerId,
          nickname: this.profile.nickname,
          team: 'blue',
          isHost: true,
          isReady: true,
        },
      ],
    };
    this.currentRoom = room;
    return room;
  }

  public joinRoomByCode(
    rawCode: string,
    kind: 'lan' | 'online' = 'online'
  ): LobbyRoom | null {
    const code = rawCode.trim().toUpperCase();
    if (code.length < 4 || code.length > 8) return null;

    const room: LobbyRoom = {
      code,
      kind,
      isPublic: false,
      status: 'lobby',
      name: kind === 'lan' ? `LAN-комната ${code}` : `Комната ${code}`,
      mode: 'tdm',
      mapId: getDefaultMapForMode('tdm').id,
      rules: { ...DEFAULT_MATCH_RULES },
      fillWithBots: true,
      hostId: this.profile.playerId,
      players: [
        {
          id: this.profile.playerId,
          nickname: this.profile.nickname,
          team: 'blue',
          isHost: true,
          isReady: true,
        },
      ],
    };
    this.currentRoom = room;
    return room;
  }

  public leaveRoom(): void {
    this.currentRoom = null;
    if (this.ws.isConnected()) {
      this.ws.leaveRoom();
    }
  }

  public switchRoomTeam(team: 'blue' | 'red'): void {
    if (!this.currentRoom) return;
    if (this.ws.isConnected()) {
      this.ws.switchTeam(team);
      return;
    }
    const me = this.currentRoom.players.find(
      (p) => p.id === this.profile.playerId
    );
    if (me) me.team = team;
  }

  public toggleRoomReady(): void {
    if (!this.currentRoom) return;
    if (this.ws.isConnected()) {
      this.ws.toggleReady();
      return;
    }
    const me = this.currentRoom.players.find(
      (p) => p.id === this.profile.playerId
    );
    if (me) me.isReady = !me.isReady;
  }

  public updateRoomConfig(
    patch: Partial<Pick<LobbyRoom, 'mode' | 'mapId' | 'fillWithBots' | 'rules'>>
  ): void {
    if (!this.currentRoom) return;
    this.currentRoom = { ...this.currentRoom, ...patch };
    if (this.ws.isConnected()) {
      this.ws.updateRoomConfig(patch);
    }
  }

  public getLocalRoomTeam(): Team {
    if (!this.currentRoom) return 'blue';
    const me = this.currentRoom.players.find(
      (p) => p.id === this.profile.playerId
    );
    return me?.team ?? 'blue';
  }

  public getInviteLink(room: LobbyRoom): string {
    if (typeof window === 'undefined') return room.code;
    const defaultOnline = getDefaultOnlineUrl();
    const srv =
      this.ws.getCurrentUrl() ||
      (room.kind === 'lan' ? this.network.lanUrl : this.getTargetUrl('online'));
    const isDefaultOnline =
      room.kind === 'online' &&
      defaultOnline &&
      srv.replace(/\/+$/, '') === defaultOnline.replace(/\/+$/, '');
    const srvParam =
      srv && !isDefaultOnline ? `&server=${encodeURIComponent(srv)}` : '';
    return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(room.code)}${srvParam}`;
  }

  public addFriend(rawInput: string): FriendEntry | null {
    const clean = rawInput.trim();
    if (!clean) return null;
    const isId = clean.toUpperCase().startsWith('#CPZ-');
    const id = isId ? clean.toUpperCase() : generatePlayerId();
    const nickname = isId ? `Боец ${id.slice(-4)}` : clean.slice(0, 18);

    if (this.friends.some((f) => f.id === id || f.nickname.toLowerCase() === nickname.toLowerCase())) {
      return null;
    }

    const entry: FriendEntry = {
      id,
      nickname,
      status: 'offline',
      addedAt: Date.now(),
    };
    this.friends.unshift(entry);
    this.saveFriends();
    return entry;
  }

  public removeFriend(id: string): void {
    this.friends = this.friends.filter((f) => f.id !== id);
    this.saveFriends();
  }
}
