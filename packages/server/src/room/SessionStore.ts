import { randomBytes } from 'node:crypto';
import type { WebSocket } from 'ws';

export interface SessionRecord {
  readonly playerId: string;
  readonly sessionToken: string;
  nickname: string;
  roomId: string | null;
  ws: WebSocket | null;
  connected: boolean;
  readonly createdAt: number;
  lastSeen: number;
}

export interface BindSocketResult {
  session: SessionRecord;
  replacedWs: WebSocket | null;
}

const DEFAULT_NICKNAME = '无名侠客';
const MAX_NICKNAME_LENGTH = 20;

export function sanitizeNickname(raw: string | undefined | null): string {
  if (typeof raw !== 'string') return DEFAULT_NICKNAME;
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NICKNAME_LENGTH);
  return cleaned.length > 0 ? cleaned : DEFAULT_NICKNAME;
}

/**
 * In-memory session store mapping cryptographically random `sessionToken` and
 * `playerId` to live WebSocket connections, supporting seamless `REJOIN_ROOM`.
 */
export class SessionStore {
  private readonly byToken = new Map<string, SessionRecord>();
  private readonly byPlayerId = new Map<string, SessionRecord>();
  private readonly bySocket = new Map<WebSocket, SessionRecord>();

  createSession(nickname: string | undefined, ws: WebSocket): SessionRecord {
    // If this socket was previously bound to another session, detach it first.
    this.detachSocket(ws);

    const playerId = this.generateUniquePlayerId();
    const sessionToken = this.generateUniqueToken();
    const now = Date.now();

    const record: SessionRecord = {
      playerId,
      sessionToken,
      nickname: sanitizeNickname(nickname),
      roomId: null,
      ws,
      connected: true,
      createdAt: now,
      lastSeen: now,
    };

    this.byToken.set(sessionToken, record);
    this.byPlayerId.set(playerId, record);
    this.bySocket.set(ws, record);
    return record;
  }

  getByToken(sessionToken: string): SessionRecord | undefined {
    return this.byToken.get(sessionToken);
  }

  getByPlayerId(playerId: string): SessionRecord | undefined {
    return this.byPlayerId.get(playerId);
  }

  getBySocket(ws: WebSocket): SessionRecord | undefined {
    return this.bySocket.get(ws);
  }

  /**
   * Binds a new WebSocket to an existing session token (used on `HELLO` resume
   * and `REJOIN_ROOM`). Cleanly detaches any previous socket BEFORE closing it
   * so its async `close` event cannot clobber the newly bound socket.
   */
  bindSocket(
    sessionToken: string,
    newWs: WebSocket,
    nickname?: string
  ): BindSocketResult | null {
    const session = this.byToken.get(sessionToken);
    if (!session) return null;

    // If `newWs` was bound to a different session, unbind it cleanly.
    const existingForNewWs = this.bySocket.get(newWs);
    if (existingForNewWs && existingForNewWs !== session) {
      this.detachSocket(newWs);
    }

    let replacedWs: WebSocket | null = null;
    if (session.ws && session.ws !== newWs) {
      replacedWs = session.ws;
      this.bySocket.delete(replacedWs);
    }

    session.ws = newWs;
    session.connected = true;
    session.lastSeen = Date.now();
    if (typeof nickname === 'string' && nickname.trim().length > 0) {
      session.nickname = sanitizeNickname(nickname);
    }

    this.bySocket.set(newWs, session);

    if (replacedWs) {
      try {
        if (
          replacedWs.readyState === replacedWs.OPEN ||
          replacedWs.readyState === replacedWs.CONNECTING
        ) {
          replacedWs.close(4001, 'Session resumed on another connection');
        }
      } catch {
        // Ignore close errors on already-closing sockets.
      }
    }

    return { session, replacedWs };
  }

  /**
   * Detaches a closing WebSocket. Returns the affected session if `ws` was
   * still the active socket for that session, or `null` if it was already replaced.
   */
  detachSocket(ws: WebSocket): SessionRecord | null {
    const session = this.bySocket.get(ws);
    if (!session) return null;

    this.bySocket.delete(ws);
    if (session.ws === ws) {
      session.ws = null;
      session.connected = false;
      session.lastSeen = Date.now();
      return session;
    }

    return null;
  }

  touchSocket(ws: WebSocket): void {
    const session = this.bySocket.get(ws);
    if (session) {
      session.lastSeen = Date.now();
    }
  }

  updateNickname(playerId: string, nickname: string): SessionRecord | undefined {
    const session = this.byPlayerId.get(playerId);
    if (!session) return undefined;
    session.nickname = sanitizeNickname(nickname);
    session.lastSeen = Date.now();
    return session;
  }

  setRoom(playerId: string, roomId: string | null): void {
    const session = this.byPlayerId.get(playerId);
    if (session) {
      session.roomId = roomId;
      session.lastSeen = Date.now();
    }
  }

  pruneStaleSessions(ttlMs: number, now = Date.now()): number {
    let pruned = 0;
    for (const [token, session] of this.byToken) {
      if (!session.connected && session.roomId === null && now - session.lastSeen > ttlMs) {
        this.byToken.delete(token);
        this.byPlayerId.delete(session.playerId);
        pruned += 1;
      }
    }
    return pruned;
  }

  get size(): number {
    return this.byToken.size;
  }

  private generateUniquePlayerId(): string {
    let id: string;
    do {
      id = `p_${randomBytes(8).toString('hex')}`;
    } while (this.byPlayerId.has(id));
    return id;
  }

  private generateUniqueToken(): string {
    let token: string;
    do {
      token = randomBytes(24).toString('base64url');
    } while (this.byToken.has(token));
    return token;
  }
}
