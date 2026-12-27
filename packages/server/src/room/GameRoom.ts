import { randomInt } from 'node:crypto';
import {
  DEFAULT_ROOM_CONFIG,
  MAX_CHAT_TEXT_LENGTH,
  QUICK_CHAT_PRESETS,
  type ClientGameState,
  type CreateGameEngineFn,
  type EngineMatchConfig,
  type EnginePlayerSeat,
  type FxEvent,
  type GameEngineHandle,
  type GameModeId,
  type InteractionRequest,
  type InteractionResponse,
  type RoomConfig,
  type RoomPhase,
  type RoomState,
  type S2CMessage,
  type SeatInfo,
  type VictoryResult,
} from '@sgs/shared';
import {
  RoomInteractionBridge,
  type BridgeTimingConfig,
} from '../bridge/RoomInteractionBridge.js';
import type { SessionRecord, SessionStore } from './SessionStore.js';

export interface ModeCapacity {
  minPlayers: number;
  maxPlayers: number;
  defaultPlayers: number;
}

export const MODE_CAPACITIES: Record<GameModeId, ModeCapacity> = {
  'duel-1v1': { minPlayers: 2, maxPlayers: 2, defaultPlayers: 2 },
  'doudizhu-3p': { minPlayers: 3, maxPlayers: 3, defaultPlayers: 3 },
  'rank-2v2': { minPlayers: 4, maxPlayers: 4, defaultPlayers: 4 },
  identity: { minPlayers: 5, maxPlayers: 8, defaultPlayers: 5 },
};

const AI_NAMES = [
  'AI 诸葛',
  'AI 司马',
  'AI 周瑜',
  'AI 郭嘉',
  'AI 贾诩',
  'AI 陆逊',
  'AI 庞统',
];

export interface GameRoomOptions {
  roomId: string;
  hostSession: SessionRecord;
  config?: Partial<RoomConfig>;
  vsAi?: boolean;
  sessionStore: SessionStore;
  createEngine: CreateGameEngineFn;
  bridgeTiming?: Partial<BridgeTimingConfig>;
  onRoomEmpty: (roomId: string) => void;
}

export interface RoomActionResult {
  ok: boolean;
  code?: string;
  message?: string;
}

/**
 * Manages a single multiplayer room from lobby configuration through general draft,
 * live match execution, reconnection replay, surrender, and rematch reset.
 */
export class GameRoom {
  readonly roomId: string;
  readonly createdAt: number;

  private phase: RoomPhase = 'waiting';
  private hostPlayerId: string;
  private config: RoomConfig;
  private seats: SeatInfo[] = [];
  private lastActivityAt: number;

  private readonly sessionStore: SessionStore;
  private readonly createEngineFn: CreateGameEngineFn;
  private readonly bridgeTiming?: Partial<BridgeTimingConfig>;
  private readonly onRoomEmpty: (roomId: string) => void;

  private engine: GameEngineHandle | null = null;
  private bridge: RoomInteractionBridge | null = null;
  private readonly activePaceTimers = new Set<{
    timer: ReturnType<typeof setTimeout>;
    resolve: () => void;
  }>();
  private lastVictory: VictoryResult | null = null;
  private matchSeq = 0;
  private aiSeq = 0;
  private currentRunId = 0;
  private matchStartedAt = 0;
  private intentionalAbort = false;
  private closed = false;
  /** Humans who explicitly sent LEAVE_ROOM while a match was still running. */
  private readonly departedHumanIds = new Set<string>();
  private readonly lastChatAt = new Map<string, number>();
  private chatSeq = 0;

  constructor(options: GameRoomOptions) {
    this.roomId = options.roomId;
    this.createdAt = Date.now();
    this.lastActivityAt = this.createdAt;
    this.sessionStore = options.sessionStore;
    this.createEngineFn = options.createEngine;
    this.bridgeTiming = options.bridgeTiming;
    this.onRoomEmpty = options.onRoomEmpty;

    this.config = sanitizeRoomConfig(DEFAULT_ROOM_CONFIG, options.config);
    this.hostPlayerId = options.hostSession.playerId;

    this.seats = Array.from({ length: this.config.maxPlayers }, (_, idx) =>
      createEmptySeat(idx)
    );

    // Seat host in seat 0.
    this.seats[0] = {
      seatIndex: 0,
      status: 'human',
      playerId: options.hostSession.playerId,
      nickname: options.hostSession.nickname,
      connected: true,
      ready: true,
      isHost: true,
      isAi: false,
      trustee: false,
    };
    this.sessionStore.setRoom(options.hostSession.playerId, this.roomId);

    // Solo practice (`vsAi: true`): automatically fill remaining seats with AI and ready up.
    if (options.vsAi) {
      for (let i = 1; i < this.seats.length; i += 1) {
        this.fillSeatWithAi(i);
      }
    }
  }

  get currentPhase(): RoomPhase {
    return this.phase;
  }

  get lastActiveTimestamp(): number {
    return this.lastActivityAt;
  }

  getStateSnapshot(): RoomState {
    return {
      roomId: this.roomId,
      phase: this.phase,
      hostPlayerId: this.hostPlayerId,
      config: { ...this.config },
      seats: this.seats.map((seat) => ({ ...seat })),
      createdAt: this.createdAt,
    };
  }

  hasPlayer(playerId: string): boolean {
    return (
      !this.departedHumanIds.has(playerId) &&
      this.findSeatByPlayerId(playerId) !== undefined
    );
  }

  getActiveHumanCount(): number {
    return this.seats.filter(
      (s) =>
        s.status === 'human' &&
        s.playerId !== null &&
        !this.departedHumanIds.has(s.playerId)
    ).length;
  }

  getConnectedHumanCount(): number {
    return this.seats.filter(
      (s) =>
        s.status === 'human' &&
        s.playerId !== null &&
        s.connected &&
        !this.departedHumanIds.has(s.playerId)
    ).length;
  }

  // ==========================================================================
  // Lobby & Membership Actions
  // ==========================================================================

  joinHuman(session: SessionRecord): RoomActionResult {
    if (this.closed) {
      return { ok: false, code: 'ROOM_CLOSED', message: '房间已关闭' };
    }

    // If this player is already seated here, treat as a reconnect/refresh.
    const existing = this.findSeatByPlayerId(session.playerId);
    if (existing && !this.departedHumanIds.has(session.playerId)) {
      existing.nickname = session.nickname;
      this.handleReconnect(session);
      return { ok: true };
    }

    if (this.phase !== 'waiting') {
      return {
        ok: false,
        code: 'GAME_ALREADY_STARTED',
        message: '对局已开始，无法加入该房间',
      };
    }

    const emptySeat = this.seats.find((s) => s.status === 'empty');
    if (!emptySeat) {
      // Allow a disconnected non-host human to reclaim their own waiting seat
      // when their session token was lost (e.g. reopened link in another browser/tab)
      // and they rejoin with the exact same nickname.
      const reclaimSeat = this.seats.find(
        (s) =>
          s.status === 'human' &&
          !s.connected &&
          !s.isHost &&
          s.nickname === session.nickname
      );
      if (reclaimSeat) {
        const oldPlayerId = reclaimSeat.playerId;
        if (oldPlayerId && oldPlayerId !== session.playerId) {
          this.sessionStore.setRoom(oldPlayerId, null);
          this.departedHumanIds.delete(oldPlayerId);
        }
        reclaimSeat.playerId = session.playerId;
        reclaimSeat.nickname = session.nickname;
        reclaimSeat.connected = true;
        reclaimSeat.ready = true;
        reclaimSeat.trustee = false;
        this.sessionStore.setRoom(session.playerId, this.roomId);
        this.touchActivity();
        this.broadcastRoomState();
        return { ok: true };
      }

      return { ok: false, code: 'ROOM_FULL', message: '房间人数已满' };
    }

    emptySeat.status = 'human';
    emptySeat.playerId = session.playerId;
    emptySeat.nickname = session.nickname;
    emptySeat.connected = true;
    emptySeat.ready = true;
    emptySeat.isHost = false;
    emptySeat.isAi = false;
    emptySeat.trustee = false;

    this.sessionStore.setRoom(session.playerId, this.roomId);
    this.touchActivity();
    this.broadcastRoomState();
    return { ok: true };
  }

  leaveHuman(playerId: string): void {
    const seat = this.findSeatByPlayerId(playerId);
    if (!seat || seat.status !== 'human') return;

    this.sessionStore.setRoom(playerId, null);
    this.touchActivity();

    if (this.phase === 'waiting' || this.phase === 'finished') {
      const idx = seat.seatIndex;
      this.seats[idx] = createEmptySeat(idx);
      this.departedHumanIds.delete(playerId);

      if (this.hostPlayerId === playerId) {
        this.reassignHost();
      }

      if (this.getActiveHumanCount() === 0) {
        this.close('所有玩家已离开房间');
        return;
      }

      this.broadcastRoomState();
      return;
    }

    // Mid-game leave: detach session from room and hand seat to trustee AI so
    // remaining humans can finish cleanly, or abort immediately if no humans remain.
    this.departedHumanIds.add(playerId);
    seat.connected = false;
    seat.trustee = true;

    if (this.hostPlayerId === playerId) {
      this.reassignHost();
    }

    if (this.getActiveHumanCount() === 0) {
      this.close('所有玩家已离开房间');
      return;
    }

    this.bridge?.onTrusteeChanged(playerId, true);
    this.broadcastRoomState();
    this.broadcastProjectedGameState();
  }

  handleDisconnect(playerId: string): void {
    const seat = this.findSeatByPlayerId(playerId);
    if (!seat || seat.status !== 'human') return;

    seat.connected = false;
    this.touchActivity();
    this.bridge?.onPlayerDisconnected(playerId);
    this.broadcastRoomState();
    if (this.engine && (this.phase === 'drafting' || this.phase === 'playing')) {
      this.broadcastProjectedGameState();
    }
  }

  /**
   * Reconnect replay: sends `SESSION_ASSIGNED`, `ROOM_STATE`, viewer-projected
   * `GAME_STATE`, and any active pending `PROMPT_REQUEST` with remaining timeout.
   */
  handleReconnect(session: SessionRecord): RoomActionResult {
    if (this.closed) {
      return { ok: false, code: 'ROOM_CLOSED', message: '房间已关闭' };
    }

    const seat = this.findSeatByPlayerId(session.playerId);
    if (!seat || seat.status !== 'human' || this.departedHumanIds.has(session.playerId)) {
      return { ok: false, code: 'NOT_IN_ROOM', message: '您不在该房间中' };
    }

    seat.connected = true;
    seat.nickname = session.nickname;
    this.sessionStore.setRoom(session.playerId, this.roomId);
    this.touchActivity();

    this.sendToPlayer(session.playerId, {
      type: 'SESSION_ASSIGNED',
      playerId: session.playerId,
      sessionToken: session.sessionToken,
      nickname: session.nickname,
    });

    this.broadcastRoomState();
    this.bridge?.onPlayerReconnected(session.playerId);

    if (this.engine) {
      if (this.phase === 'drafting' || this.phase === 'playing') {
        const projected = this.projectStateForViewer(session.playerId);
        if (projected) {
          this.sendToPlayer(session.playerId, {
            type: 'GAME_STATE',
            state: projected,
          });
        }

        const replayPrompt = this.bridge?.getReplayRequest(session.playerId);
        if (replayPrompt) {
          this.sendToPlayer(session.playerId, {
            type: 'PROMPT_REQUEST',
            request: replayPrompt,
          });
        }

        // Refresh opponent views so they see this player back online.
        this.broadcastProjectedGameState(session.playerId);
      } else if (this.phase === 'finished' && this.lastVictory) {
        const finalState = this.projectStateForViewer(session.playerId);
        if (finalState) {
          finalState.victory = finalState.victory ?? this.lastVictory;
          this.sendToPlayer(session.playerId, {
            type: 'GAME_STATE',
            state: finalState,
          });
          this.sendToPlayer(session.playerId, {
            type: 'GAME_OVER',
            result: this.lastVictory,
            finalState,
          });
        }
      }
    }

    return { ok: true };
  }

  updateConfig(playerId: string, patch: Partial<RoomConfig>): RoomActionResult {
    if (playerId !== this.hostPlayerId) {
      return { ok: false, code: 'NOT_HOST', message: '只有房主可以修改房间配置' };
    }
    if (this.phase !== 'waiting') {
      return {
        ok: false,
        code: 'INVALID_PHASE',
        message: '对局进行中无法修改房间配置',
      };
    }

    const nextConfig = sanitizeRoomConfig(this.config, patch);

    // Ensure reducing maxPlayers does not drop occupied seats.
    if (nextConfig.maxPlayers < this.seats.length) {
      const occupiedBeyond = this.seats
        .slice(nextConfig.maxPlayers)
        .some((s) => s.status !== 'empty');
      if (occupiedBeyond) {
        return {
          ok: false,
          code: 'INVALID_CONFIG',
          message: '请先移出多余座位上的玩家或 AI 再调小人数上限',
        };
      }
      this.seats = this.seats.slice(0, nextConfig.maxPlayers);
    } else if (nextConfig.maxPlayers > this.seats.length) {
      for (let i = this.seats.length; i < nextConfig.maxPlayers; i += 1) {
        this.seats.push(createEmptySeat(i));
      }
    }

    this.config = nextConfig;
    this.touchActivity();
    this.broadcastRoomState();
    return { ok: true };
  }

  addAi(playerId: string, seatIndex?: number): RoomActionResult {
    if (playerId !== this.hostPlayerId) {
      return { ok: false, code: 'NOT_HOST', message: '只有房主可以添加 AI' };
    }
    if (this.phase !== 'waiting') {
      return {
        ok: false,
        code: 'INVALID_PHASE',
        message: '只能在准备阶段添加 AI',
      };
    }

    let targetSeat: SeatInfo | undefined;
    if (seatIndex !== undefined) {
      if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= this.seats.length) {
        return { ok: false, code: 'INVALID_SEAT', message: '无效的座位号' };
      }
      if (this.seats[seatIndex].status !== 'empty') {
        return { ok: false, code: 'SEAT_OCCUPIED', message: '该座位已被占用' };
      }
      targetSeat = this.seats[seatIndex];
    } else {
      targetSeat = this.seats.find((s) => s.status === 'empty');
      if (!targetSeat) {
        return { ok: false, code: 'ROOM_FULL', message: '房间座位已满' };
      }
    }

    this.fillSeatWithAi(targetSeat.seatIndex);
    this.touchActivity();
    this.broadcastRoomState();
    return { ok: true };
  }

  removeAi(playerId: string, seatIndex: number): RoomActionResult {
    if (playerId !== this.hostPlayerId) {
      return { ok: false, code: 'NOT_HOST', message: '只有房主可以移除 AI' };
    }
    if (this.phase !== 'waiting') {
      return {
        ok: false,
        code: 'INVALID_PHASE',
        message: '只能在准备阶段移除 AI',
      };
    }
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= this.seats.length) {
      return { ok: false, code: 'INVALID_SEAT', message: '无效的座位号' };
    }
    if (this.seats[seatIndex].status !== 'ai') {
      return { ok: false, code: 'NOT_AI_SEAT', message: '该座位不是 AI' };
    }

    this.seats[seatIndex] = createEmptySeat(seatIndex);
    this.touchActivity();
    this.broadcastRoomState();
    return { ok: true };
  }

  kickSeat(playerId: string, seatIndex: number): RoomActionResult {
    if (playerId !== this.hostPlayerId) {
      return { ok: false, code: 'NOT_HOST', message: '只有房主可以移除离线玩家' };
    }
    if (this.phase !== 'waiting') {
      return {
        ok: false,
        code: 'INVALID_PHASE',
        message: '只能在准备阶段移除离线玩家',
      };
    }
    if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= this.seats.length) {
      return { ok: false, code: 'INVALID_SEAT', message: '无效的座位号' };
    }
    const target = this.seats[seatIndex];
    if (target.status !== 'human' || target.isHost) {
      return { ok: false, code: 'INVALID_SEAT', message: '无法移除该座位' };
    }
    if (target.connected) {
      return { ok: false, code: 'PLAYER_ONLINE', message: '该玩家当前在线，无法移除' };
    }

    if (target.playerId) {
      this.sessionStore.setRoom(target.playerId, null);
      this.departedHumanIds.delete(target.playerId);
    }
    this.seats[seatIndex] = createEmptySeat(seatIndex);
    this.touchActivity();
    this.broadcastRoomState();
    return { ok: true };
  }

  setReady(playerId: string, ready: boolean): RoomActionResult {
    if (this.phase !== 'waiting') {
      return {
        ok: false,
        code: 'INVALID_PHASE',
        message: '当前不在准备阶段',
      };
    }

    const seat = this.findSeatByPlayerId(playerId);
    if (!seat || seat.status !== 'human') {
      return { ok: false, code: 'NOT_IN_ROOM', message: '您不在该房间中' };
    }

    seat.ready = Boolean(ready);
    this.touchActivity();
    this.broadcastRoomState();
    return { ok: true };
  }

  setTrustee(playerId: string, enabled: boolean): RoomActionResult {
    const seat = this.findSeatByPlayerId(playerId);
    if (!seat || seat.status !== 'human' || this.departedHumanIds.has(playerId)) {
      return { ok: false, code: 'NOT_IN_ROOM', message: '您不在该房间中' };
    }

    const nextValue = Boolean(enabled);
    if (seat.trustee === nextValue) {
      return { ok: true };
    }

    seat.trustee = nextValue;
    this.touchActivity();
    this.bridge?.onTrusteeChanged(playerId, nextValue);
    this.broadcastRoomState();
    if (this.engine && (this.phase === 'drafting' || this.phase === 'playing')) {
      this.broadcastProjectedGameState();
    }
    return { ok: true };
  }

  // ==========================================================================
  // Match Lifecycle: Start / Prompt / Surrender / Play Again
  // ==========================================================================

  startGame(playerId: string): RoomActionResult {
    if (playerId !== this.hostPlayerId) {
      return { ok: false, code: 'NOT_HOST', message: '只有房主可以开始对局' };
    }
    if (this.phase !== 'waiting') {
      return {
        ok: false,
        code: 'GAME_ALREADY_STARTED',
        message: '对局已经开始',
      };
    }

    const filledSeats = this.seats.filter(
      (s) => s.status !== 'empty' && s.playerId !== null
    );
    const capacity = MODE_CAPACITIES[this.config.mode];

    if (filledSeats.length < capacity.minPlayers) {
      return {
        ok: false,
        code: 'NOT_ENOUGH_PLAYERS',
        message: `当前模式至少需要 ${capacity.minPlayers} 名玩家（可添加 AI 补位）`,
      };
    }

    const unreadyHuman = filledSeats.find(
      (s) => s.status === 'human' && !s.isHost && !s.ready
    );
    if (unreadyHuman) {
      return {
        ok: false,
        code: 'PLAYERS_NOT_READY',
        message: `玩家 ${unreadyHuman.nickname ?? ''} 尚未准备`,
      };
    }

    const disconnectedHuman = filledSeats.find(
      (s) => s.status === 'human' && !s.connected
    );
    if (disconnectedHuman) {
      return {
        ok: false,
        code: 'PLAYER_DISCONNECTED',
        message: `玩家 ${disconnectedHuman.nickname ?? ''} 当前离线`,
      };
    }

    return this.launchMatch(filledSeats);
  }

  playAgain(playerId: string): RoomActionResult {
    const seat = this.findSeatByPlayerId(playerId);
    if (!seat || seat.status !== 'human' || this.departedHumanIds.has(playerId)) {
      return { ok: false, code: 'NOT_IN_ROOM', message: '您不在该房间中' };
    }

    if (this.phase !== 'finished') {
      // Idempotently ignore duplicate PLAY_AGAIN clicks once rematch has already begun.
      if (this.phase === 'drafting' || this.phase === 'playing') {
        return { ok: true };
      }
      return { ok: false, code: 'INVALID_PHASE', message: '当前对局尚未结束' };
    }

    // Clear any humans who left mid-match from their seats before rematch.
    for (const s of this.seats) {
      if (s.playerId && this.departedHumanIds.has(s.playerId)) {
        this.seats[s.seatIndex] = createEmptySeat(s.seatIndex);
      } else if (s.status !== 'empty') {
        s.trustee = false;
        s.ready = true;
      }
    }
    this.departedHumanIds.clear();

    // Ensure valid host exists.
    if (!this.findSeatByPlayerId(this.hostPlayerId)) {
      this.reassignHost();
    }

    this.cleanupActiveMatch('Rematch reset');
    this.lastVictory = null;
    this.touchActivity();

    const capacity = MODE_CAPACITIES[this.config.mode];
    const filledSeats = this.seats.filter(
      (s) => s.status !== 'empty' && s.playerId !== null
    );
    const allHumansOnline = filledSeats.every(
      (s) => s.status === 'ai' || s.connected
    );

    if (filledSeats.length >= capacity.minPlayers && allHumansOnline) {
      return this.launchMatch(filledSeats);
    }

    // Fall back to waiting lobby if opponent left or disconnected.
    this.phase = 'waiting';
    this.broadcastRoomState();
    return { ok: true };
  }

  returnToWaitingRoom(playerId: string): RoomActionResult {
    const seat = this.findSeatByPlayerId(playerId);
    if (!seat || seat.status !== 'human' || this.departedHumanIds.has(playerId)) {
      return { ok: false, code: 'NOT_IN_ROOM', message: '您不在该房间中' };
    }
    if (playerId !== this.hostPlayerId) {
      return { ok: false, code: 'NOT_HOST', message: '只有房主可以返回备战室调整规则' };
    }
    if (this.phase === 'waiting') {
      return { ok: true };
    }
    if (this.phase !== 'finished') {
      return { ok: false, code: 'INVALID_PHASE', message: '对局尚未结束' };
    }

    for (const s of this.seats) {
      if (s.playerId && this.departedHumanIds.has(s.playerId)) {
        this.seats[s.seatIndex] = createEmptySeat(s.seatIndex);
      } else if (s.status !== 'empty') {
        s.trustee = false;
        s.ready = true;
      }
    }
    this.departedHumanIds.clear();
    if (!this.findSeatByPlayerId(this.hostPlayerId)) {
      this.reassignHost();
    }

    this.cleanupActiveMatch('Returned to waiting room');
    this.lastVictory = null;
    this.phase = 'waiting';
    this.touchActivity();
    this.broadcastRoomState();
    return { ok: true };
  }

  surrender(playerId: string): RoomActionResult {
    if (this.phase !== 'drafting' && this.phase !== 'playing') {
      return { ok: false, code: 'INVALID_PHASE', message: '当前不在对局中' };
    }

    const seat = this.findSeatByPlayerId(playerId);
    if (!seat || seat.status !== 'human' || this.departedHumanIds.has(playerId)) {
      return { ok: false, code: 'NOT_IN_ROOM', message: '您不在该房间中' };
    }

    if (!this.engine) {
      return { ok: false, code: 'ENGINE_UNAVAILABLE', message: '对局引擎未就绪' };
    }

    this.touchActivity();

    if (typeof this.engine.surrender === 'function') {
      this.engine.surrender(playerId);
      return { ok: true };
    }

    // Fallback surrender resolution if the engine implementation omits optional `surrender()`.
    const opponents = this.seats.filter(
      (s) => s.status !== 'empty' && s.playerId !== null && s.playerId !== playerId
    );
    const winnerPlayerIds = opponents.map((s) => s.playerId!);
    const winnerLabelZh =
      opponents.length === 1
        ? `${opponents[0].nickname ?? '对手'} 获胜`
        : '对手阵营获胜';

    const snapshot = this.projectStateForViewer(playerId);
    const result: VictoryResult = {
      winnerPlayerIds,
      winnerLabelZh,
      reasonZh: `${seat.nickname ?? '玩家'} 投降认输`,
      rounds: snapshot?.roundNumber ?? 1,
      durationMs: Math.max(0, Date.now() - this.matchStartedAt),
    };

    const currentEngine = this.engine;
    this.currentRunId += 1;
    this.intentionalAbort = true;
    this.bridge?.dispose('Player surrendered');
    this.bridge = null;
    try {
      currentEngine.abort('surrender');
    } catch {
      // Ignore abort errors on fallback surrender.
    }

    this.finishMatch(result);
    return { ok: true };
  }

  handlePromptResponse(playerId: string, response: InteractionResponse): void {
    if (!this.bridge) {
      this.sendToPlayer(playerId, {
        type: 'PROMPT_ERROR',
        requestId: response.requestId,
        code: 'NO_ACTIVE_PROMPT',
        message: '当前没有进行中的对局操作',
      });
      return;
    }
    this.touchActivity();
    this.bridge.handlePromptResponse(playerId, response);
  }

  handlePromptCancel(playerId: string, requestId: string): void {
    if (!this.bridge) {
      this.sendToPlayer(playerId, {
        type: 'PROMPT_ERROR',
        requestId,
        code: 'NO_ACTIVE_PROMPT',
        message: '当前没有可取消的对局操作',
      });
      return;
    }
    this.touchActivity();
    this.bridge.handlePromptCancel(playerId, requestId);
  }

  sendChat(
    playerId: string,
    rawText: string,
    presetId?: string
  ): RoomActionResult {
    const seat = this.findSeatByPlayerId(playerId);
    if (!seat || seat.status !== 'human' || this.departedHumanIds.has(playerId)) {
      return { ok: false, code: 'NOT_IN_ROOM', message: '您不在该房间中' };
    }

    const now = Date.now();
    const prevAt = this.lastChatAt.get(playerId) ?? 0;
    if (now - prevAt < 800) {
      return { ok: false, code: 'CHAT_RATE_LIMITED', message: '发言过快，请稍后再试' };
    }

    const preset =
      typeof presetId === 'string' && presetId.length > 0
        ? QUICK_CHAT_PRESETS.find((p) => p.id === presetId)
        : undefined;
    const candidate =
      preset?.text ?? (typeof rawText === 'string' ? rawText : '');
    const cleanText = candidate
      .replace(/[\r\n\t\u0000-\u001F\u007F]+/g, ' ')
      .trim()
      .slice(0, MAX_CHAT_TEXT_LENGTH);

    if (!cleanText) {
      return { ok: false, code: 'EMPTY_CHAT', message: '消息内容不能为空' };
    }

    this.lastChatAt.set(playerId, now);
    this.touchActivity();

    this.broadcastToHumans({
      type: 'CHAT_MESSAGE',
      id: `chat_${this.roomId}_${++this.chatSeq}_${now.toString(36)}`,
      playerId,
      nickname: seat.nickname ?? '玩家',
      text: cleanText,
      presetId: preset?.id,
      timestamp: now,
    });
    return { ok: true };
  }

  // ==========================================================================
  // Shutdown / Room Closure
  // ==========================================================================

  close(reason: string): void {
    if (this.closed) return;
    this.closed = true;

    this.cleanupActiveMatch(reason);

    for (const seat of this.seats) {
      if (seat.status === 'human' && seat.playerId) {
        if (!this.departedHumanIds.has(seat.playerId)) {
          this.sendToPlayer(seat.playerId, {
            type: 'ROOM_CLOSED',
            reason,
          });
          this.sessionStore.setRoom(seat.playerId, null);
        }
      }
    }

    this.onRoomEmpty(this.roomId);
  }

  // ==========================================================================
  // Internal Helpers
  // ==========================================================================

  private launchMatch(filledSeats: SeatInfo[]): RoomActionResult {
    this.cleanupActiveMatch('Starting new match');
    this.departedHumanIds.clear();
    this.lastVictory = null;
    this.intentionalAbort = false;

    for (const seat of filledSeats) {
      seat.trustee = false;
    }

    const runId = ++this.currentRunId;
    const gameId = `game_${this.roomId}_${++this.matchSeq}_${Date.now().toString(36)}`;
    this.matchStartedAt = Date.now();
    this.touchActivity();

    const orderedSeats = [...filledSeats];
    if ((this.config.turnOrderMode ?? 'random') === 'host_first') {
      const hostIdx = orderedSeats.findIndex(
        (s) => s.playerId === this.hostPlayerId
      );
      if (hostIdx > 0) {
        const [hostSeat] = orderedSeats.splice(hostIdx, 1);
        orderedSeats.unshift(hostSeat);
      }
    } else if (orderedSeats.length > 1) {
      for (let i = orderedSeats.length - 1; i > 0; i -= 1) {
        const j = randomInt(i + 1);
        const tmp = orderedSeats[i];
        orderedSeats[i] = orderedSeats[j];
        orderedSeats[j] = tmp;
      }
    }

    const enginePlayers: EnginePlayerSeat[] = orderedSeats.map((seat, idx) => ({
      playerId: seat.playerId!,
      seatIndex: idx,
      nickname: seat.nickname ?? `玩家 ${idx + 1}`,
      isAi: seat.isAi,
    }));

    const matchConfig: EngineMatchConfig = {
      gameId,
      roomConfig: { ...this.config },
      players: enginePlayers,
    };

    const bridge = new RoomInteractionBridge(
      {
        sendToPlayer: (targetId, msg) => this.sendToPlayer(targetId, msg),
        isAiSeat: (targetId) => this.findSeatByPlayerId(targetId)?.isAi ?? false,
        isPlayerConnected: (targetId) =>
          Boolean(
            !this.departedHumanIds.has(targetId) &&
              this.findSeatByPlayerId(targetId)?.connected
          ),
        isPlayerTrustee: (targetId) =>
          this.findSeatByPlayerId(targetId)?.trustee ?? false,
        getDefaultTimeoutMs: () => this.config.turnTimeoutSec * 1000,
        onPromptRequested: (_targetId, request: InteractionRequest) => {
          if (runId !== this.currentRunId) return;
          if (this.phase === 'drafting' && request.kind !== 'choose_general') {
            this.phase = 'playing';
            this.broadcastRoomState();
          }
        },
        onPendingChanged: () => {
          if (runId !== this.currentRunId || this.closed) return;
          if (this.engine && (this.phase === 'drafting' || this.phase === 'playing')) {
            this.broadcastProjectedGameState();
          }
        },
      },
      this.bridgeTiming
    );

    const paceScale = this.bridgeTiming?.paceScale ?? 1;

    let engine: GameEngineHandle;
    try {
      engine = this.createEngineFn(matchConfig, bridge, {
        onStateChange: (projectForViewer) => {
          if (runId !== this.currentRunId || this.closed) return;
          this.handleEngineStateChange(projectForViewer);
        },
        onFxEvents: (events: FxEvent[]) => {
          if (runId !== this.currentRunId || this.closed || events.length === 0) return;
          this.broadcastToHumans({ type: 'FX_EVENTS', events });
        },
        onPaceDelay:
          paceScale > 0
            ? (ms: number) => this.waitPaceDelay(runId, Math.round(ms * paceScale))
            : undefined,
      });
    } catch (err: unknown) {
      bridge.dispose('Engine creation failed');
      const message =
        err instanceof Error ? err.message : '无法初始化对局引擎';
      return { ok: false, code: 'ENGINE_INIT_FAILED', message };
    }

    bridge.attachEngine(engine);
    this.bridge = bridge;
    this.engine = engine;
    this.phase = 'drafting';

    this.broadcastRoomState();
    this.broadcastToHumans({ type: 'GAME_STARTED', gameId });

    // Kick off the match coroutine asynchronously.
    let startPromise: Promise<VictoryResult>;
    try {
      startPromise = engine.start();
    } catch (err: unknown) {
      this.bridge?.dispose('Match start failed');
      this.bridge = null;
      this.engine = null;
      this.phase = 'waiting';
      this.broadcastRoomState();
      const message =
        err instanceof Error ? err.message : '对局启动失败';
      return { ok: false, code: 'ENGINE_START_FAILED', message };
    }

    startPromise
      .then((victory) => {
        if (runId !== this.currentRunId || this.closed) return;
        this.bridge?.dispose('Match finished');
        this.bridge = null;
        this.finishMatch(victory);
      })
      .catch((err: unknown) => {
        if (runId !== this.currentRunId || this.closed) return;
        this.bridge?.dispose('Match aborted');
        this.bridge = null;

        if (this.intentionalAbort || isAbortError(err)) {
          return;
        }

        console.error(`[GameRoom ${this.roomId}] Match error:`, err);
        this.engine = null;
        this.phase = 'waiting';
        this.broadcastRoomState();
        this.broadcastToHumans({
          type: 'ERROR',
          code: 'ENGINE_ERROR',
          message: '对局运行异常，已返回房间等待界面',
        });
      });

    return { ok: true };
  }

  private handleEngineStateChange(
    projectForViewer: (viewerId: string) => ClientGameState
  ): void {
    this.touchActivity();

    let checkedPhaseTransition = false;

    for (const seat of this.seats) {
      if (
        seat.status !== 'human' ||
        !seat.playerId ||
        !seat.connected ||
        this.departedHumanIds.has(seat.playerId)
      ) {
        continue;
      }

      const rawState = projectForViewer(seat.playerId);

      if (!checkedPhaseTransition && this.phase === 'drafting') {
        checkedPhaseTransition = true;
        const draftDone =
          rawState.roundNumber >= 1 ||
          (rawState.players.length > 0 &&
            rawState.players.every((p) => p.generalId !== null));
        if (draftDone) {
          this.phase = 'playing';
          this.broadcastRoomState();
        }
      }

      const state = this.overlayLiveSeatFlags(rawState, seat.playerId);
      this.sendToPlayer(seat.playerId, {
        type: 'GAME_STATE',
        state,
      });
    }
  }

  private finishMatch(result: VictoryResult): void {
    this.phase = 'finished';
    this.lastVictory = result;
    this.touchActivity();
    this.broadcastRoomState();

    for (const seat of this.seats) {
      if (
        seat.status !== 'human' ||
        !seat.playerId ||
        !seat.connected ||
        this.departedHumanIds.has(seat.playerId)
      ) {
        continue;
      }

      const finalState = this.projectStateForViewer(seat.playerId);
      if (finalState) {
        finalState.victory = finalState.victory ?? result;
        this.sendToPlayer(seat.playerId, {
          type: 'GAME_OVER',
          result,
          finalState,
        });
      }
    }
  }

  private projectStateForViewer(viewerId: string): ClientGameState | null {
    if (!this.engine) return null;
    try {
      const projected = this.engine.projectState(viewerId);
      return this.overlayLiveSeatFlags(projected, viewerId);
    } catch (err) {
      console.error(
        `[GameRoom ${this.roomId}] projectState failed for ${viewerId}:`,
        err
      );
      return null;
    }
  }

  private broadcastProjectedGameState(excludePlayerId?: string): void {
    if (!this.engine) return;
    for (const seat of this.seats) {
      if (
        seat.status !== 'human' ||
        !seat.playerId ||
        !seat.connected ||
        seat.playerId === excludePlayerId ||
        this.departedHumanIds.has(seat.playerId)
      ) {
        continue;
      }
      const state = this.projectStateForViewer(seat.playerId);
      if (state) {
        this.sendToPlayer(seat.playerId, { type: 'GAME_STATE', state });
      }
    }
  }

  /**
   * Overlays real-time room connection & trustee status onto the already
   * cheat-proof `ClientGameState` produced by `@sgs/engine`'s StateProjector.
   */
  private overlayLiveSeatFlags(
    state: ClientGameState,
    viewerId?: string
  ): ClientGameState {
    const thinking = this.bridge?.getThinkingStatus(viewerId) ?? null;
    return {
      ...state,
      thinkingPlayerId: thinking?.playerId ?? null,
      thinkingLabelZh: thinking?.labelZh ?? null,
      players: state.players.map((p) => {
        const seat = this.findSeatByPlayerId(p.playerId);
        if (!seat) return p;
        return {
          ...p,
          connected: seat.isAi ? true : seat.connected,
          trustee: seat.trustee,
        };
      }),
    };
  }

  private waitPaceDelay(runId: number, delayMs: number): Promise<void> {
    if (delayMs <= 0 || runId !== this.currentRunId || this.closed) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const entry = {
        timer: setTimeout(() => {
          this.activePaceTimers.delete(entry);
          resolve();
        }, delayMs),
        resolve,
      };
      this.activePaceTimers.add(entry);
    });
  }

  private cleanupActiveMatch(reason: string): void {
    this.currentRunId += 1;
    this.intentionalAbort = true;

    for (const entry of this.activePaceTimers) {
      clearTimeout(entry.timer);
      entry.resolve();
    }
    this.activePaceTimers.clear();

    if (this.bridge) {
      this.bridge.dispose(reason);
      this.bridge = null;
    }

    if (this.engine) {
      const prevEngine = this.engine;
      this.engine = null;
      try {
        prevEngine.abort(reason);
      } catch {
        // Ignore abort errors during teardown.
      }
    }
  }

  private fillSeatWithAi(seatIndex: number): void {
    const seq = ++this.aiSeq;
    const label = AI_NAMES[(seq - 1) % AI_NAMES.length];
    this.seats[seatIndex] = {
      seatIndex,
      status: 'ai',
      playerId: `ai_${this.roomId.toLowerCase()}_${seq}`,
      nickname: label,
      connected: true,
      ready: true,
      isHost: false,
      isAi: true,
      trustee: false,
    };
  }

  private reassignHost(): void {
    for (const s of this.seats) {
      s.isHost = false;
    }
    const nextHost = this.seats.find(
      (s) =>
        s.status === 'human' &&
        s.playerId !== null &&
        !this.departedHumanIds.has(s.playerId)
    );
    if (nextHost && nextHost.playerId) {
      nextHost.isHost = true;
      this.hostPlayerId = nextHost.playerId;
    } else {
      this.hostPlayerId = '';
    }
  }

  private findSeatByPlayerId(playerId: string): SeatInfo | undefined {
    return this.seats.find((s) => s.playerId === playerId);
  }

  private broadcastRoomState(): void {
    this.broadcastToHumans({
      type: 'ROOM_STATE',
      room: this.getStateSnapshot(),
    });
  }

  private broadcastToHumans(msg: S2CMessage): void {
    for (const seat of this.seats) {
      if (
        seat.status === 'human' &&
        seat.playerId &&
        !this.departedHumanIds.has(seat.playerId)
      ) {
        this.sendToPlayer(seat.playerId, msg);
      }
    }
  }

  private sendToPlayer(playerId: string, msg: S2CMessage): void {
    const session = this.sessionStore.getByPlayerId(playerId);
    const ws = session?.ws;
    if (!ws || ws.readyState !== ws.OPEN) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket closed mid-send; close handler will reconcile state.
    }
  }

  private touchActivity(): void {
    this.lastActivityAt = Date.now();
  }
}

function createEmptySeat(seatIndex: number): SeatInfo {
  return {
    seatIndex,
    status: 'empty',
    playerId: null,
    nickname: null,
    connected: false,
    ready: false,
    isHost: false,
    isAi: false,
    trustee: false,
  };
}

function sanitizeRoomConfig(
  base: RoomConfig,
  patch?: Partial<RoomConfig>
): RoomConfig {
  if (!patch) return { ...base };

  const nextMode: GameModeId = isValidMode(patch.mode) ? patch.mode : base.mode;
  const capacity = MODE_CAPACITIES[nextMode];

  let nextMaxPlayers = base.maxPlayers;
  if (typeof patch.maxPlayers === 'number' && Number.isFinite(patch.maxPlayers)) {
    nextMaxPlayers = clampInt(
      patch.maxPlayers,
      capacity.minPlayers,
      capacity.maxPlayers
    );
  } else if (nextMode !== base.mode) {
    nextMaxPlayers = capacity.defaultPlayers;
  } else {
    nextMaxPlayers = clampInt(
      nextMaxPlayers,
      capacity.minPlayers,
      capacity.maxPlayers
    );
  }

  let nextDraftMode = base.draftMode;
  if (patch.draftMode === 'random5' || patch.draftMode === 'free_pick') {
    nextDraftMode = patch.draftMode;
  } else if ((patch.draftMode as string | undefined) === 'free') {
    // Backwards-compatible alias tolerance
    nextDraftMode = 'free_pick';
  }

  const nextMulliganCount =
    typeof patch.mulliganCount === 'number' && Number.isFinite(patch.mulliganCount)
      ? clampInt(patch.mulliganCount, 0, 5)
      : base.mulliganCount;

  const nextTurnTimeoutSec =
    typeof patch.turnTimeoutSec === 'number' &&
    Number.isFinite(patch.turnTimeoutSec)
      ? clampInt(patch.turnTimeoutSec, 10, 120)
      : base.turnTimeoutSec;

  const nextTurnOrderMode =
    patch.turnOrderMode === 'random' || patch.turnOrderMode === 'host_first'
      ? patch.turnOrderMode
      : (base.turnOrderMode ?? 'random');

  const nextEnableBlank =
    typeof patch.enableBlankGenerals === 'boolean'
      ? patch.enableBlankGenerals
      : base.enableBlankGenerals;

  const nextAllowDup =
    typeof patch.allowGeneralDuplicates === 'boolean'
      ? patch.allowGeneralDuplicates
      : base.allowGeneralDuplicates;

  return {
    mode: nextMode,
    maxPlayers: nextMaxPlayers,
    draftMode: nextDraftMode,
    mulliganCount: nextMulliganCount,
    turnTimeoutSec: nextTurnTimeoutSec,
    turnOrderMode: nextTurnOrderMode,
    enableBlankGenerals: nextEnableBlank,
    allowGeneralDuplicates: nextAllowDup,
  };
}

function isValidMode(mode: unknown): mode is GameModeId {
  return (
    mode === 'duel-1v1' ||
    mode === 'doudizhu-3p' ||
    mode === 'rank-2v2' ||
    mode === 'identity'
  );
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function isAbortError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.name === 'AbortError' || err.name === 'GameAbortedError';
}
