import type { FxEvent } from '../types/fx-event.js';
import type {
  ClientGameState,
  GameLogEntry,
  VictoryResult,
} from '../types/game-view.js';
import type {
  InteractionRequest,
  InteractionResponse,
  ResponseForRequest,
} from '../types/interaction.js';
import type { RoomConfig } from '../types/room.js';

export interface EnginePlayerSeat {
  playerId: string;
  seatIndex: number;
  nickname: string;
  isAi: boolean;
}

export interface EngineMatchConfig {
  gameId: string;
  roomConfig: RoomConfig;
  players: EnginePlayerSeat[];
  /** Optional deterministic RNG seed for reproducible unit/fuzz tests. */
  seed?: number;
}

/**
 * Platform-neutral structural subset of the standard Web/Node AbortSignal,
 * compatible with both Node.js AbortSignal and browser DOM AbortSignal
 * without coupling @sgs/shared to either runtime lib.
 */
export interface AbortSignalLike {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener(
    type: 'abort',
    listener: () => void,
    options?: { once?: boolean }
  ): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

/**
 * Abstract coroutine decision port consumed by @sgs/engine.
 * Real players resolve via WebSocket, AI/trustee via HeuristicAI, tests via scripted stubs.
 */
export interface InteractionPort {
  ask<R extends InteractionRequest>(
    playerId: string,
    request: R,
    signal: AbortSignalLike
  ): Promise<ResponseForRequest<R>>;
}

export interface EngineCallbacks {
  /** Fired on authoritative state updates; caller projects per connected viewerId. */
  onStateChange(projectForViewer: (viewerId: string) => ClientGameState): void;
  /** Fired whenever visual/audio FX events should be broadcast to clients. */
  onFxEvents(events: FxEvent[]): void;
  /** Optional hook when a log line is appended (logs are also included in ClientGameState). */
  onLog?(entry: GameLogEntry): void;
  /** Optional readable pacing hook for live matches (omitted in unit/fuzz tests for 0ms speed). */
  onPaceDelay?(ms: number, reason?: string): Promise<void>;
}

export interface ValidationResult {
  valid: boolean;
  code?: string;
  message?: string;
}

/**
 * Top-level handle returned by @sgs/engine's createGameEngine() facade and held by @sgs/server GameRoom.
 */
export interface GameEngineHandle {
  readonly gameId: string;
  /** Runs the full match coroutine (draft -> mulligan -> turn loop) until victory or abort. */
  start(): Promise<VictoryResult>;
  /** Cancels the running match coroutine via AbortController. */
  abort(reason?: string): void;
  /** Produces a cheat-proof, sanitized ClientGameState snapshot for the given viewerId. */
  projectState(viewerId: string): ClientGameState;
  /** Validates a candidate response against the active request & authoritative state. */
  validateResponse(
    playerId: string,
    request: InteractionRequest,
    response: InteractionResponse
  ): ValidationResult;
  /** Computes a legal HeuristicAI response for AI seats, trustee mode, or prompt timeouts. */
  computeAiResponse<R extends InteractionRequest>(
    playerId: string,
    request: R
  ): ResponseForRequest<R>;
  /** Triggers clean surrender resolution for a player. */
  surrender?(playerId: string): void;
}

export type CreateGameEngineFn = (
  config: EngineMatchConfig,
  port: InteractionPort,
  callbacks: EngineCallbacks
) => GameEngineHandle;
