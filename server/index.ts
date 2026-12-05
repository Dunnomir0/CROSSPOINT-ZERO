import http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { DEFAULT_MATCH_RULES, WEAPONS } from './gameData';
import { ServerMatchEngine } from './matchEngine';
import {
  ClientMessage,
  GameMode,
  LobbyPlayer,
  LobbyRoom,
  MatchRules,
  NetGameEvent,
  ServerListItem,
  ServerMessage,
  Vec3,
  WeaponId,
} from './types';

interface ClientSession {
  ws: WebSocket;
  playerId: string;
  nickname: string;
  roomCode: string | null;
  pingMs: number;
  isAlive: boolean;
  rateWindowStart: number;
  rateCount: number;
}

interface RoomInstance {
  room: LobbyRoom;
  engine: ServerMatchEngine | null;
}

const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';
const TICK_MS = 40; // 25 Hz
const MAX_PAYLOAD_BYTES = 16 * 1024; // 16 KB
const MAX_ROOMS = 50;
const MAX_PLAYERS_PER_ROOM = 12;
const RATE_LIMIT_WINDOW_MS = 1000;
const RATE_LIMIT_MAX_MSGS = 90;
const HEARTBEAT_INTERVAL_MS = 18000;

const VALID_MODES = new Set<GameMode>(['tdm', 'bomb', 'gungame', 'zombie']);
const VALID_WEAPONS = new Set<string>(Object.keys(WEAPONS));

function isFiniteVec3(v: unknown): v is Vec3 {
  if (!v || typeof v !== 'object') return false;
  const obj = v as Record<string, unknown>;
  return (
    typeof obj.x === 'number' &&
    typeof obj.y === 'number' &&
    typeof obj.z === 'number' &&
    Number.isFinite(obj.x) &&
    Number.isFinite(obj.y) &&
    Number.isFinite(obj.z) &&
    Math.abs(obj.x) < 2000 &&
    Math.abs(obj.y) < 2000 &&
    Math.abs(obj.z) < 2000
  );
}

function isFiniteNum(n: unknown, min = -1e5, max = 1e5): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
}

function sanitizeRules(raw?: Partial<MatchRules>): MatchRules {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    maxHp: isFiniteNum(r.maxHp, 50, 250) ? Math.round(r.maxHp) : DEFAULT_MATCH_RULES.maxHp,
    startMoney: isFiniteNum(r.startMoney, 0, 16000) ? Math.round(r.startMoney) : DEFAULT_MATCH_RULES.startMoney,
    roundDurationSeconds: isFiniteNum(r.roundDurationSeconds, 30, 600)
      ? Math.round(r.roundDurationSeconds)
      : DEFAULT_MATCH_RULES.roundDurationSeconds,
    bhopEnabled: Boolean(r.bhopEnabled),
    roundLimit: isFiniteNum(r.roundLimit, 1, 20) ? Math.round(r.roundLimit) : DEFAULT_MATCH_RULES.roundLimit,
    fragLimit: isFiniteNum(r.fragLimit, 5, 100) ? Math.round(r.fragLimit) : DEFAULT_MATCH_RULES.fragLimit,
    maxPlayers: isFiniteNum(r.maxPlayers, 2, MAX_PLAYERS_PER_ROOM)
      ? Math.round(r.maxPlayers)
      : DEFAULT_MATCH_RULES.maxPlayers,
  };
}

const clients = new Map<WebSocket, ClientSession>();
const rooms = new Map<string, RoomInstance>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let out = '';
    for (let i = 0; i < 5; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    if (!rooms.has(out)) return out;
  }
  return String(Date.now()).slice(-5);
}

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function getRoomClients(roomCode: string): ClientSession[] {
  const list: ClientSession[] = [];
  for (const c of clients.values()) {
    if (c.roomCode === roomCode) list.push(c);
  }
  return list;
}

function broadcastRoom(roomCode: string, msg: ServerMessage): void {
  const payload = JSON.stringify(msg);
  for (const c of clients.values()) {
    if (c.roomCode === roomCode && c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(payload);
    }
  }
}

function broadcastEvents(roomCode: string, events: NetGameEvent[]): void {
  if (events.length === 0) return;
  broadcastRoom(roomCode, { type: 'events', events });
}

function buildRoomsList(): {
  lanRooms: ServerListItem[];
  publicServers: ServerListItem[];
} {
  const lanRooms: ServerListItem[] = [];
  const publicServers: ServerListItem[] = [];

  for (const { room } of rooms.values()) {
    const item: ServerListItem = {
      id: room.code,
      name: room.name,
      mode: room.mode,
      mapId: room.mapId,
      players: room.players.length,
      maxPlayers: room.rules.maxPlayers,
      pingMs: 0,
      region: room.region ?? 'ru',
      status: room.status,
    };
    if (room.kind === 'lan') {
      lanRooms.push(item);
    } else if (room.isPublic) {
      publicServers.push(item);
    }
  }
  return { lanRooms, publicServers };
}

function broadcastRoomsList(): void {
  const list = buildRoomsList();
  const payload = JSON.stringify({ type: 'rooms_list', ...list } satisfies ServerMessage);
  for (const c of clients.values()) {
    if (!c.roomCode && c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(payload);
    }
  }
}

function leaveCurrentRoom(session: ClientSession): void {
  const code = session.roomCode;
  if (!code) return;
  session.roomCode = null;

  const inst = rooms.get(code);
  if (!inst) return;

  inst.room.players = inst.room.players.filter((p) => p.id !== session.playerId);
  if (inst.engine) {
    inst.engine.removePlayer(session.playerId);
  }

  if (inst.room.players.length === 0) {
    rooms.delete(code);
    stopIdleTimersIfEmpty();
    broadcastRoomsList();
    return;
  }

  if (inst.room.hostId === session.playerId) {
    const nextHost = inst.room.players[0];
    inst.room.hostId = nextHost.id;
    nextHost.isHost = true;
    nextHost.isReady = true;
  }

  broadcastRoom(code, { type: 'room_state', room: inst.room });
  broadcastRoomsList();
}

function joinRoomInstance(session: ClientSession, inst: RoomInstance): void {
  leaveCurrentRoom(session);

  if (inst.room.players.length >= inst.room.rules.maxPlayers) {
    send(session.ws, { type: 'error', message: 'Комната заполнена' });
    return;
  }

  const existing = inst.room.players.find((p) => p.id === session.playerId);
  if (!existing) {
    const blueCount = inst.room.players.filter((p) => p.team === 'blue').length;
    const redCount = inst.room.players.filter((p) => p.team === 'red').length;
    const team: 'blue' | 'red' = blueCount <= redCount ? 'blue' : 'red';
    const lp: LobbyPlayer = {
      id: session.playerId,
      nickname: session.nickname,
      team,
      isHost: false,
      isReady: false,
      pingMs: session.pingMs,
    };
    inst.room.players.push(lp);
    if (inst.engine && inst.room.status === 'playing') {
      inst.engine.addLatePlayer(session.playerId, session.nickname, team, session.pingMs);
    }
  }

  session.roomCode = inst.room.code;
  broadcastRoom(inst.room.code, { type: 'room_state', room: inst.room });

  if (inst.room.status === 'playing' && inst.engine) {
    const { snapshot } = inst.engine.step(0);
    send(session.ws, {
      type: 'match_started',
      room: inst.room,
      snapshot,
    });
  }

  broadcastRoomsList();
}

function handleMessage(session: ClientSession, raw: string): void {
  let msg: ClientMessage;
  try {
    msg = JSON.parse(raw) as ClientMessage;
  } catch {
    return;
  }

  switch (msg.type) {
    case 'hello': {
      session.playerId = msg.playerId || session.playerId;
      session.nickname = (msg.nickname || 'Оперативник').trim().slice(0, 18);
      send(session.ws, {
        type: 'welcome',
        playerId: session.playerId,
        serverTime: Date.now(),
      });
      send(session.ws, { type: 'rooms_list', ...buildRoomsList() });
      break;
    }

    case 'update_nickname': {
      session.nickname = (msg.nickname || 'Оперативник').trim().slice(0, 18);
      if (session.roomCode) {
        const inst = rooms.get(session.roomCode);
        if (inst) {
          const lp = inst.room.players.find((p) => p.id === session.playerId);
          if (lp) lp.nickname = session.nickname;
          broadcastRoom(session.roomCode, { type: 'room_state', room: inst.room });
        }
      }
      break;
    }

    case 'ping': {
      if (typeof msg.lastPingMs === 'number' && msg.lastPingMs >= 0) {
        session.pingMs = Math.round(msg.lastPingMs);
        if (session.roomCode) {
          const inst = rooms.get(session.roomCode);
          inst?.engine?.updatePing(session.playerId, session.pingMs);
        }
      }
      send(session.ws, { type: 'pong', t: msg.t, serverTime: Date.now() });
      break;
    }

    case 'list_rooms': {
      send(session.ws, { type: 'rooms_list', ...buildRoomsList() });
      break;
    }

    case 'create_room': {
      if (rooms.size >= MAX_ROOMS) {
        send(session.ws, {
          type: 'error',
          message: 'Достигнут лимит активных комнат на сервере',
        });
        return;
      }
      leaveCurrentRoom(session);
      const code = generateRoomCode();
      const mode: GameMode = VALID_MODES.has(msg.mode) ? msg.mode : 'tdm';
      const kind = msg.kind === 'lan' ? 'lan' : 'online';
      const room: LobbyRoom = {
        code,
        kind,
        isPublic: Boolean(msg.isPublic),
        status: 'lobby',
        name:
          (typeof msg.name === 'string' ? msg.name.trim().slice(0, 32) : '') ||
          (kind === 'lan'
            ? `LAN: ${session.nickname}`
            : msg.isPublic
              ? `Сервер ${session.nickname}`
              : `Комната ${session.nickname}`),
        mode,
        mapId: typeof msg.mapId === 'string' ? msg.mapId.slice(0, 32) : 'dust',
        rules: sanitizeRules(msg.rules),
        fillWithBots: Boolean(msg.fillWithBots),
        hostId: session.playerId,
        region: msg.region === 'eu' ? 'eu' : 'ru',
        players: [
          {
            id: session.playerId,
            nickname: session.nickname,
            team: 'blue',
            isHost: true,
            isReady: true,
            pingMs: session.pingMs,
          },
        ],
      };
      rooms.set(code, { room, engine: null });
      session.roomCode = code;
      send(session.ws, { type: 'room_state', room });
      broadcastRoomsList();
      break;
    }

    case 'join_room': {
      const code = msg.code.trim().toUpperCase();
      const inst = rooms.get(code);
      if (!inst) {
        send(session.ws, { type: 'error', message: `Комната ${code} не найдена` });
        return;
      }
      joinRoomInstance(session, inst);
      break;
    }

    case 'quick_match': {
      const allowedModes = new Set(msg.modes.length > 0 ? msg.modes : ['tdm', 'bomb']);
      let best: RoomInstance | null = null;
      for (const inst of rooms.values()) {
        if (inst.room.kind !== 'online' || !inst.room.isPublic) continue;
        if (!allowedModes.has(inst.room.mode)) continue;
        if (inst.room.players.length >= inst.room.rules.maxPlayers) continue;
        if (msg.region !== 'auto' && inst.room.region && inst.room.region !== msg.region) {
          continue;
        }
        if (!best || (inst.room.status === 'lobby' && best.room.status === 'playing')) {
          best = inst;
        }
      }

      if (best) {
        joinRoomInstance(session, best);
      } else {
        leaveCurrentRoom(session);
        const mode = msg.modes[0] ?? 'tdm';
        const code = generateRoomCode();
        const mapId = mode === 'bomb' ? 'dust' : 'polygon';
        const room: LobbyRoom = {
          code,
          kind: 'online',
          isPublic: true,
          status: 'lobby',
          name: `Публичный матч #${code}`,
          mode,
          mapId,
          rules: { ...DEFAULT_MATCH_RULES },
          fillWithBots: true,
          hostId: session.playerId,
          region: msg.region === 'auto' ? 'ru' : msg.region,
          players: [
            {
              id: session.playerId,
              nickname: session.nickname,
              team: 'blue',
              isHost: true,
              isReady: true,
              pingMs: session.pingMs,
            },
          ],
        };
        rooms.set(code, { room, engine: null });
        session.roomCode = code;
        send(session.ws, { type: 'room_state', room });
        broadcastRoomsList();
      }
      break;
    }

    case 'leave_room': {
      leaveCurrentRoom(session);
      send(session.ws, { type: 'room_state', room: null });
      break;
    }

    case 'switch_team': {
      if (!session.roomCode) return;
      const inst = rooms.get(session.roomCode);
      if (!inst) return;
      const lp = inst.room.players.find((p) => p.id === session.playerId);
      if (lp) {
        lp.team = msg.team;
        broadcastRoom(inst.room.code, { type: 'room_state', room: inst.room });
      }
      break;
    }

    case 'toggle_ready': {
      if (!session.roomCode) return;
      const inst = rooms.get(session.roomCode);
      if (!inst) return;
      const lp = inst.room.players.find((p) => p.id === session.playerId);
      if (lp) {
        lp.isReady = !lp.isReady;
        broadcastRoom(inst.room.code, { type: 'room_state', room: inst.room });
      }
      break;
    }

    case 'update_room_config': {
      if (!session.roomCode) return;
      const inst = rooms.get(session.roomCode);
      if (!inst || inst.room.hostId !== session.playerId) return;
      if (msg.mode !== undefined) inst.room.mode = msg.mode;
      if (msg.mapId !== undefined) inst.room.mapId = msg.mapId;
      if (msg.fillWithBots !== undefined) inst.room.fillWithBots = msg.fillWithBots;
      if (msg.rules !== undefined) {
        inst.room.rules = { ...inst.room.rules, ...msg.rules };
      }
      broadcastRoom(inst.room.code, { type: 'room_state', room: inst.room });
      broadcastRoomsList();
      break;
    }

    case 'start_match': {
      if (!session.roomCode) return;
      const inst = rooms.get(session.roomCode);
      if (!inst || inst.room.hostId !== session.playerId) return;
      inst.room.status = 'playing';
      inst.engine = new ServerMatchEngine(
        inst.room,
        msg.mapSpawns,
        msg.bombSites
      );
      ensureTickLoop();
      const { snapshot } = inst.engine.step(0);
      broadcastRoom(inst.room.code, {
        type: 'match_started',
        room: inst.room,
        snapshot,
      });
      broadcastRoomsList();
      break;
    }

    case 'player_state': {
      if (!session.roomCode) return;
      if (
        !isFiniteVec3(msg.position) ||
        !isFiniteVec3(msg.velocity) ||
        !isFiniteNum(msg.yaw, -100, 100) ||
        !isFiniteNum(msg.pitch, -10, 10) ||
        !VALID_WEAPONS.has(msg.activeWeapon)
      ) {
        return;
      }
      const inst = rooms.get(session.roomCode);
      if (!inst?.engine) return;
      inst.engine.applyPlayerState(session.playerId, {
        position: msg.position,
        velocity: msg.velocity,
        yaw: msg.yaw,
        pitch: msg.pitch,
        grounded: Boolean(msg.grounded),
        crouching: Boolean(msg.crouching),
        sprinting: Boolean(msg.sprinting),
        aiming: Boolean(msg.aiming),
        activeWeapon: msg.activeWeapon as WeaponId,
        walkPhase: isFiniteNum(msg.walkPhase, 0, 1e6) ? msg.walkPhase : 0,
        interact: Boolean(msg.interact),
      });
      break;
    }

    case 'fire': {
      if (!session.roomCode) return;
      if (
        !VALID_WEAPONS.has(msg.weapon) ||
        !isFiniteVec3(msg.origin) ||
        !isFiniteVec3(msg.endPoint) ||
        !isFiniteVec3(msg.dir)
      ) {
        return;
      }
      const inst = rooms.get(session.roomCode);
      if (!inst?.engine) return;
      const evs = inst.engine.handleFire(session.playerId, msg);
      broadcastEvents(inst.room.code, evs);
      break;
    }

    case 'reload': {
      if (!session.roomCode) return;
      const inst = rooms.get(session.roomCode);
      if (!inst?.engine) return;
      const evs = inst.engine.handleReload(session.playerId, msg.weapon);
      broadcastEvents(inst.room.code, evs);
      break;
    }

    case 'buy': {
      if (!session.roomCode) return;
      const inst = rooms.get(session.roomCode);
      if (!inst?.engine) return;
      inst.engine.handleBuy(session.playerId, msg.item, msg.weaponId);
      break;
    }

    case 'throw_grenade': {
      if (!session.roomCode) return;
      const inst = rooms.get(session.roomCode);
      if (!inst?.engine) return;
      inst.engine.handleThrowGrenade(session.playerId, msg.origin, msg.velocity);
      break;
    }

    case 'bot_sync': {
      if (!session.roomCode) return;
      const inst = rooms.get(session.roomCode);
      if (!inst?.engine || inst.room.hostId !== session.playerId) return;
      for (const b of msg.bots) {
        inst.engine.applyPlayerState(b.id, b);
      }
      break;
    }

    case 'bot_fire': {
      if (!session.roomCode) return;
      const inst = rooms.get(session.roomCode);
      if (!inst?.engine || inst.room.hostId !== session.playerId) return;
      const evs = inst.engine.handleFire(msg.botId, msg);
      broadcastEvents(inst.room.code, evs);
      break;
    }
  }
}

const httpServer = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'ok',
        rooms: rooms.size,
        clients: clients.size,
      })
    );
    return;
  }

  if (req.url === '/rooms') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(buildRoomsList()));
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('CROSSPOINT:ZERO WebSocket Server');
});

const wss = new WebSocketServer({
  server: httpServer,
  maxPayload: MAX_PAYLOAD_BYTES,
});

wss.on('connection', (ws) => {
  const session: ClientSession = {
    ws,
    playerId: `anon_${Math.random().toString(36).slice(2, 8)}`,
    nickname: 'Оперативник',
    roomCode: null,
    pingMs: 0,
    isAlive: true,
    rateWindowStart: Date.now(),
    rateCount: 0,
  };
  clients.set(ws, session);
  ensureHeartbeatLoop();

  ws.on('pong', () => {
    session.isAlive = true;
  });

  ws.on('message', (data) => {
    const now = Date.now();
    if (now - session.rateWindowStart >= RATE_LIMIT_WINDOW_MS) {
      session.rateWindowStart = now;
      session.rateCount = 0;
    }
    session.rateCount += 1;
    if (session.rateCount > RATE_LIMIT_MAX_MSGS) {
      if (session.rateCount === RATE_LIMIT_MAX_MSGS + 1) {
        send(ws, { type: 'error', message: 'Превышен лимит частоты сообщений' });
      }
      if (session.rateCount > RATE_LIMIT_MAX_MSGS * 2) {
        ws.close(1008, 'Rate limit exceeded');
      }
      return;
    }
    try {
      handleMessage(session, data.toString());
    } catch (err) {
      console.error('[CPZ-Server] Unhandled message error:', err);
    }
  });

  ws.on('close', () => {
    leaveCurrentRoom(session);
    clients.delete(ws);
    stopIdleTimersIfEmpty();
  });

  ws.on('error', () => {
    leaveCurrentRoom(session);
    clients.delete(ws);
    stopIdleTimersIfEmpty();
  });
});

let heartbeatTimer: NodeJS.Timeout | null = null;
let tickTimer: NodeJS.Timeout | null = null;
let lastTickAt = Date.now();

function stopIdleTimersIfEmpty(): void {
  if (clients.size === 0 && heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  let anyPlaying = false;
  for (const inst of rooms.values()) {
    if (inst.engine && inst.room.status === 'playing') {
      anyPlaying = true;
      break;
    }
  }
  if (!anyPlaying && tickTimer) {
    clearInterval(tickTimer);
    tickTimer = null;
  }
}

function ensureHeartbeatLoop(): void {
  if (heartbeatTimer) return;
  heartbeatTimer = setInterval(() => {
    for (const [ws, session] of clients.entries()) {
      if (!session.isAlive) {
        leaveCurrentRoom(session);
        clients.delete(ws);
        ws.terminate();
        continue;
      }
      session.isAlive = false;
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    }
    for (const [code, inst] of rooms.entries()) {
      if (inst.room.players.length === 0) {
        rooms.delete(code);
      }
    }
    stopIdleTimersIfEmpty();
  }, HEARTBEAT_INTERVAL_MS);
}

function ensureTickLoop(): void {
  if (tickTimer) return;
  lastTickAt = Date.now();
  tickTimer = setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.1, Math.max(0.005, (now - lastTickAt) / 1000));
    lastTickAt = now;

    let anyPlaying = false;
    for (const [code, inst] of rooms.entries()) {
      if (!inst.engine || inst.room.status !== 'playing') continue;
      anyPlaying = true;
      const { snapshot, events, ended } = inst.engine.step(dt);
      if (events.length > 0) {
        broadcastEvents(code, events);
      }
      broadcastRoom(code, { type: 'snapshot', snapshot });
      if (ended) {
        broadcastRoom(code, { type: 'match_ended', snapshot });
        inst.room.status = 'lobby';
        inst.engine = null;
        broadcastRoom(code, { type: 'room_state', room: inst.room });
        broadcastRoomsList();
      }
    }
    if (!anyPlaying) {
      stopIdleTimersIfEmpty();
    }
  }, TICK_MS);
}

process.on('uncaughtException', (err) => {
  console.error('[CPZ-Server] uncaughtException:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[CPZ-Server] unhandledRejection:', reason);
});

httpServer.listen(PORT, HOST, () => {
  console.log(`[CPZ-Server] Listening on http://${HOST}:${PORT} (ws/wss ready)`);
});
