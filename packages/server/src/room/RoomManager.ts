import { randomInt } from 'node:crypto';
import type { WebSocket } from 'ws';
import type {
  CreateGameEngineFn,
  RoomConfig,
  S2CMessage,
} from '@sgs/shared';
import type { BridgeTimingConfig } from '../bridge/RoomInteractionBridge.js';
import { GameRoom, type RoomActionResult } from './GameRoom.js';
import { SessionStore, type SessionRecord } from './SessionStore.js';

/** Visually unambiguous uppercase alphanumeric alphabet (excludes O, 0, I, 1). */
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 5;

const DEFAULT_IDLE_TTL_MS = 15 * 60 * 1000;
const DEFAULT_GC_INTERVAL_MS = 60 * 1000;

export interface RoomManagerOptions {
  createEngine: CreateGameEngineFn;
  sessionStore: SessionStore;
  idleTtlMs?: number;
  gcIntervalMs?: number;
  bridgeTiming?: Partial<BridgeTimingConfig>;
}

/**
 * In-memory registry of active `GameRoom` instances keyed by 5-character
 * uppercase room codes, with periodic idle room garbage collection.
 */
export class RoomManager {
  private readonly rooms = new Map<string, GameRoom>();
  private readonly createEngine: CreateGameEngineFn;
  private readonly sessionStore: SessionStore;
  private readonly idleTtlMs: number;
  private readonly bridgeTiming?: Partial<BridgeTimingConfig>;
  private gcTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: RoomManagerOptions) {
    this.createEngine = options.createEngine;
    this.sessionStore = options.sessionStore;
    this.idleTtlMs =
      options.idleTtlMs !== undefined && options.idleTtlMs > 0
        ? options.idleTtlMs
        : DEFAULT_IDLE_TTL_MS;
    this.bridgeTiming = options.bridgeTiming;

    const gcInterval =
      options.gcIntervalMs !== undefined && options.gcIntervalMs > 0
        ? options.gcIntervalMs
        : DEFAULT_GC_INTERVAL_MS;

    this.gcTimer = setInterval(() => {
      this.collectIdleRooms();
    }, gcInterval);
    this.gcTimer.unref();
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  getRoom(roomId: string): GameRoom | undefined {
    return this.rooms.get(normalizeRoomCode(roomId));
  }

  getRoomForPlayer(playerId: string): GameRoom | undefined {
    const session = this.sessionStore.getByPlayerId(playerId);
    if (!session?.roomId) return undefined;
    return this.rooms.get(session.roomId);
  }

  /**
   * Handles `HELLO`: resumes an existing session token if valid, or issues a
   * fresh session, then sends `SESSION_ASSIGNED`.
   */
  handleHello(
    ws: WebSocket,
    nickname: string,
    sessionToken?: string
  ): SessionRecord {
    let session: SessionRecord;

    if (typeof sessionToken === 'string' && sessionToken.trim().length > 0) {
      const bound = this.sessionStore.bindSocket(
        sessionToken.trim(),
        ws,
        nickname
      );
      if (bound) {
        session = bound.session;
      } else {
        session = this.sessionStore.createSession(nickname, ws);
      }
    } else {
      const existing = this.sessionStore.getBySocket(ws);
      if (existing) {
        session = this.sessionStore.updateNickname(existing.playerId, nickname) ?? existing;
      } else {
        session = this.sessionStore.createSession(nickname, ws);
      }
    }

    sendWsMessage(ws, {
      type: 'SESSION_ASSIGNED',
      playerId: session.playerId,
      sessionToken: session.sessionToken,
      nickname: session.nickname,
    });

    return session;
  }

  /**
   * Handles `CREATE_ROOM`, creating a session automatically if the socket has
   * not sent `HELLO` yet. Supports `vsAi: true` for instant solo practice setup.
   */
  createRoom(
    ws: WebSocket,
    nickname: string,
    config?: Partial<RoomConfig>,
    vsAi?: boolean
  ): GameRoom {
    const session = this.ensureSessionForSocket(ws, nickname);

    // If the player was previously in another room, cleanly leave it first.
    if (session.roomId) {
      this.leaveCurrentRoom(session.playerId);
    }

    const roomId = this.generateUniqueRoomCode();
    const room = new GameRoom({
      roomId,
      hostSession: session,
      config,
      vsAi,
      sessionStore: this.sessionStore,
      createEngine: this.createEngine,
      bridgeTiming: this.bridgeTiming,
      onRoomEmpty: (emptyId) => {
        this.rooms.delete(emptyId);
      },
    });

    this.rooms.set(roomId, room);

    sendWsMessage(ws, {
      type: 'ROOM_STATE',
      room: room.getStateSnapshot(),
    });

    return room;
  }

  /**
   * Handles `JOIN_ROOM`.
   */
  joinRoom(
    ws: WebSocket,
    rawRoomId: string,
    nickname: string
  ): RoomActionResult {
    const roomId = normalizeRoomCode(rawRoomId);
    if (!roomId) {
      return { ok: false, code: 'INVALID_ROOM_ID', message: '请输入有效的房间号' };
    }

    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: '房间不存在或已关闭' };
    }

    const session = this.ensureSessionForSocket(ws, nickname);

    if (session.roomId && session.roomId !== roomId) {
      this.leaveCurrentRoom(session.playerId);
    }

    return room.joinHuman(session);
  }

  /**
   * Handles `REJOIN_ROOM`: validates `sessionToken`, rebinds WebSocket cleanly,
   * and replays `SESSION_ASSIGNED`, `ROOM_STATE`, `GAME_STATE`, and active prompt.
   */
  rejoinRoom(
    ws: WebSocket,
    rawRoomId: string,
    sessionToken: string
  ): RoomActionResult {
    const roomId = normalizeRoomCode(rawRoomId);
    if (!roomId) {
      return { ok: false, code: 'INVALID_ROOM_ID', message: '无效的房间号' };
    }

    const token = typeof sessionToken === 'string' ? sessionToken.trim() : '';
    if (!token) {
      return { ok: false, code: 'REJOIN_INVALID_SESSION', message: '缺少会话令牌' };
    }

    const existingSession = this.sessionStore.getByToken(token);
    if (!existingSession) {
      return {
        ok: false,
        code: 'REJOIN_INVALID_SESSION',
        message: '会话已失效，请重新加入房间',
      };
    }

    const room = this.rooms.get(roomId);
    if (!room) {
      this.sessionStore.setRoom(existingSession.playerId, null);
      return { ok: false, code: 'ROOM_NOT_FOUND', message: '房间不存在或已关闭' };
    }

    if (!room.hasPlayer(existingSession.playerId)) {
      return {
        ok: false,
        code: 'NOT_IN_ROOM',
        message: '您已不在该房间中',
      };
    }

    const bound = this.sessionStore.bindSocket(token, ws);
    if (!bound) {
      return { ok: false, code: 'INVALID_SESSION', message: '会话重连失败' };
    }

    return room.handleReconnect(bound.session);
  }

  leaveCurrentRoom(playerId: string): void {
    const room = this.getRoomForPlayer(playerId);
    if (!room) {
      this.sessionStore.setRoom(playerId, null);
      return;
    }
    room.leaveHuman(playerId);
  }

  handleSocketClosed(ws: WebSocket): void {
    const detached = this.sessionStore.detachSocket(ws);
    if (!detached || !detached.roomId) return;

    const room = this.rooms.get(detached.roomId);
    if (room) {
      room.handleDisconnect(detached.playerId);
    }
  }

  /**
   * Garbage collects rooms that have no humans, have no connected humans past
   * TTL, or have been finished and idle past TTL.
   */
  collectIdleRooms(now = Date.now()): number {
    let removed = 0;

    for (const room of [...this.rooms.values()]) {
      const idleMs = now - room.lastActiveTimestamp;
      const noHumans = room.getActiveHumanCount() === 0;
      const noConnectedHumans = room.getConnectedHumanCount() === 0;
      const finishedAndIdle = room.currentPhase === 'finished' && idleMs > this.idleTtlMs;
      const abandonedAndIdle = noConnectedHumans && idleMs > this.idleTtlMs;

      if (noHumans || finishedAndIdle || abandonedAndIdle) {
        room.close('房间空闲超时已自动回收');
        removed += 1;
      }
    }

    this.sessionStore.pruneStaleSessions(this.idleTtlMs * 2, now);
    return removed;
  }

  shutdown(reason = '服务器正在关闭'): void {
    if (this.gcTimer !== null) {
      clearInterval(this.gcTimer);
      this.gcTimer = null;
    }

    for (const room of [...this.rooms.values()]) {
      room.close(reason);
    }
    this.rooms.clear();
  }

  private ensureSessionForSocket(ws: WebSocket, nickname: string): SessionRecord {
    const existing = this.sessionStore.getBySocket(ws);
    if (existing) {
      const updated =
        this.sessionStore.updateNickname(existing.playerId, nickname) ?? existing;
      return updated;
    }

    const created = this.sessionStore.createSession(nickname, ws);
    sendWsMessage(ws, {
      type: 'SESSION_ASSIGNED',
      playerId: created.playerId,
      sessionToken: created.sessionToken,
      nickname: created.nickname,
    });
    return created;
  }

  private generateUniqueRoomCode(): string {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
        code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }

    // Fallback to 6 characters if 5-char space ever experiences extreme load.
    let code = '';
    do {
      code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH + 1; i += 1) {
        code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
      }
    } while (this.rooms.has(code));
    return code;
  }
}

export function normalizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function sendWsMessage(ws: WebSocket, msg: S2CMessage): void {
  if (ws.readyState !== ws.OPEN) return;
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    // Ignore write failures on closing sockets.
  }
}
