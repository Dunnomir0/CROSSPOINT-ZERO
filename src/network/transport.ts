import { GameEvent, MatchState, PlayerInput, PlayerState, Team } from '../core/types';

export interface NetworkSnapshot {
  tick: number;
  players: PlayerState[];
  match: MatchState;
  events: GameEvent[];
}

/**
 * Abstract transport layer for cross-play multiplayer (Local, LAN WebSocket, Online WebSocket).
 * Both single-player bots and future remote players communicate through this interface.
 */
export interface GameTransport {
  readonly mode: 'local' | 'websocket';
  connect(serverUrl?: string): Promise<void>;
  disconnect(): void;
  sendInput(input: PlayerInput): void;
  onSnapshot(callback: (snapshot: NetworkSnapshot) => void): void;
  startMatch(team: Team): void;
}

/**
 * Local in-memory transport used for offline/bot matches.
 */
export class LocalTransport implements GameTransport {
  public readonly mode = 'local' as const;
  private snapshotCb: ((snapshot: NetworkSnapshot) => void) | null = null;
  private latestInput: PlayerInput | null = null;
  private onStartCb: ((team: Team) => void) | null = null;

  public async connect(): Promise<void> {
    // Immediate connection in local mode
  }

  public disconnect(): void {
    this.snapshotCb = null;
  }

  public sendInput(input: PlayerInput): void {
    this.latestInput = input;
  }

  public consumeLatestInput(): PlayerInput | null {
    const inp = this.latestInput;
    this.latestInput = null;
    return inp;
  }

  public onSnapshot(callback: (snapshot: NetworkSnapshot) => void): void {
    this.snapshotCb = callback;
  }

  public emitSnapshot(snapshot: NetworkSnapshot): void {
    this.snapshotCb?.(snapshot);
  }

  public onStartMatch(cb: (team: Team) => void): void {
    this.onStartCb = cb;
  }

  public startMatch(team: Team): void {
    this.onStartCb?.(team);
  }
}
