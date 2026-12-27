import type {
  AbortSignalLike,
  GameEngineHandle,
  InteractionPort,
  InteractionRequest,
  InteractionResponse,
  ResponseForRequest,
  S2CMessage,
} from '@sgs/shared';

export interface BridgeTimingConfig {
  /** Readable thinking delay for AI seats so humans can clearly see every action (ms). */
  aiDelayMs: number;
  /** Delay before trustee auto-plays a prompt (ms). */
  trusteeDelayMs: number;
  /** Grace window before taking over for a disconnected human (ms), allowing quick refreshes. */
  offlineGraceMs: number;
  /** Minimum timeout returned when replaying a pending prompt on reconnect (ms). */
  minReplayTimeoutMs: number;
  /** Scale multiplier for live engine visual beat pauses (1 = normal readable pace, 0 = instant tests). */
  paceScale: number;
}

export const DEFAULT_BRIDGE_TIMING: BridgeTimingConfig = {
  aiDelayMs: 1450,
  trusteeDelayMs: 800,
  offlineGraceMs: 2500,
  minReplayTimeoutMs: 500,
  paceScale: 1,
};

export interface BridgeCallbacks {
  sendToPlayer(playerId: string, msg: S2CMessage): void;
  isAiSeat(playerId: string): boolean;
  isPlayerConnected(playerId: string): boolean;
  isPlayerTrustee(playerId: string): boolean;
  getDefaultTimeoutMs(): number;
  onPromptRequested?(playerId: string, request: InteractionRequest): void;
  onPendingChanged?(): void;
}

type AutoPlayReason = 'ai' | 'trustee' | 'offline';

interface PendingPrompt<R extends InteractionRequest = InteractionRequest> {
  readonly request: R;
  readonly playerId: string;
  readonly createdAt: number;
  readonly deadlineAt: number;
  settled: boolean;
  timeoutTimer: ReturnType<typeof setTimeout> | null;
  autoTimer: ReturnType<typeof setTimeout> | null;
  autoReason: AutoPlayReason | null;
  settleResolve(response: ResponseForRequest<R>, notifyClear: boolean): boolean;
  settleReject(err: unknown): boolean;
  resolveWithAi(): void;
}

/**
 * Bridges `@sgs/engine`'s coroutine `InteractionPort.ask()` to WebSocket clients,
 * countdown timers, AI seats, trustee mode, and offline fallback.
 *
 * Guarantees at-most-once settlement per prompt via an atomic `settled` guard and
 * supports simultaneous per-player prompts (e.g., parallel general draft or mulligan).
 */
export class RoomInteractionBridge implements InteractionPort {
  private readonly callbacks: BridgeCallbacks;
  private readonly timing: BridgeTimingConfig;
  private engine: GameEngineHandle | null = null;
  private requestSeq = 0;
  private disposed = false;
  private readonly pendingByPlayer = new Map<string, PendingPrompt>();

  constructor(
    callbacks: BridgeCallbacks,
    timing: Partial<BridgeTimingConfig> = {}
  ) {
    this.callbacks = callbacks;
    this.timing = { ...DEFAULT_BRIDGE_TIMING, ...timing };
  }

  attachEngine(engine: GameEngineHandle): void {
    this.engine = engine;
  }

  ask<R extends InteractionRequest>(
    playerId: string,
    request: R,
    signal: AbortSignalLike
  ): Promise<ResponseForRequest<R>> {
    if (this.disposed) {
      return Promise.reject(createAbortError('Interaction bridge disposed'));
    }
    if (signal.aborted) {
      return Promise.reject(normalizeAbortReason(signal.reason));
    }

    const requestId = `req_${++this.requestSeq}`;
    const timeoutMs =
      Number.isFinite(request.timeoutMs) && request.timeoutMs > 0
        ? Math.floor(request.timeoutMs)
        : this.callbacks.getDefaultTimeoutMs();

    const assignedRequest = {
      ...request,
      requestId,
      playerId,
      timeoutMs,
    } as R;

    // Defensively reject any stale unresolved prompt for the same player.
    const previous = this.pendingByPlayer.get(playerId);
    if (previous && !previous.settled) {
      previous.settleReject(createAbortError('Superseded by newer prompt'));
    }

    return new Promise<ResponseForRequest<R>>((resolve, reject) => {
      const now = Date.now();
      const deadlineAt = now + timeoutMs;

      const onAbort = () => {
        pending.settleReject(normalizeAbortReason(signal.reason));
      };

      const cleanup = () => {
        if (pending.timeoutTimer !== null) {
          clearTimeout(pending.timeoutTimer);
          pending.timeoutTimer = null;
        }
        if (pending.autoTimer !== null) {
          clearTimeout(pending.autoTimer);
          pending.autoTimer = null;
        }
        pending.autoReason = null;
        signal.removeEventListener('abort', onAbort);
        if (this.pendingByPlayer.get(playerId) === pending) {
          this.pendingByPlayer.delete(playerId);
        }
      };

      const settleResolve = (
        response: ResponseForRequest<R>,
        notifyClear: boolean
      ): boolean => {
        if (pending.settled) return false;
        pending.settled = true;
        cleanup();

        const normalizedResponse = {
          ...response,
          requestId,
        } as ResponseForRequest<R>;

        if (notifyClear && !this.callbacks.isAiSeat(playerId)) {
          this.callbacks.sendToPlayer(playerId, {
            type: 'PROMPT_CLEAR',
            requestId,
          });
        }

        this.callbacks.onPendingChanged?.();
        resolve(normalizedResponse);
        return true;
      };

      const settleReject = (err: unknown): boolean => {
        if (pending.settled) return false;
        pending.settled = true;
        cleanup();

        if (!this.callbacks.isAiSeat(playerId)) {
          this.callbacks.sendToPlayer(playerId, {
            type: 'PROMPT_CLEAR',
            requestId,
          });
        }

        this.callbacks.onPendingChanged?.();
        reject(err);
        return true;
      };

      const resolveWithAi = () => {
        if (pending.settled) return;
        if (!this.engine) {
          settleReject(new Error('Engine not attached to RoomInteractionBridge'));
          return;
        }
        try {
          const aiResponse = this.engine.computeAiResponse(playerId, assignedRequest);
          settleResolve(aiResponse, true);
        } catch (err) {
          settleReject(err);
        }
      };

      const pending: PendingPrompt<R> = {
        request: assignedRequest,
        playerId,
        createdAt: now,
        deadlineAt,
        settled: false,
        timeoutTimer: null,
        autoTimer: null,
        autoReason: null,
        settleResolve,
        settleReject,
        resolveWithAi,
      };

      this.pendingByPlayer.set(playerId, pending as unknown as PendingPrompt);
      signal.addEventListener('abort', onAbort, { once: true });

      this.callbacks.onPromptRequested?.(playerId, assignedRequest);

      // AI seats: never send PROMPT_REQUEST over WS; compute legal response after readable delay.
      if (this.callbacks.isAiSeat(playerId)) {
        this.callbacks.onPendingChanged?.();
        const isQuickResponse =
          assignedRequest.kind === 'use_or_play_card' ||
          assignedRequest.kind === 'choose_option' ||
          assignedRequest.kind === 'choose_general' ||
          assignedRequest.kind === 'mulligan';
        const delay = isQuickResponse
          ? Math.round(this.timing.aiDelayMs * 0.6)
          : this.timing.aiDelayMs;
        this.scheduleAutoPlay(pending, 'ai', delay);
        return;
      }

      // Hard deadline timer guarantees the coroutine can never hang indefinitely.
      pending.timeoutTimer = setTimeout(() => {
        pending.timeoutTimer = null;
        pending.resolveWithAi();
      }, timeoutMs);

      // Send prompt to human player if connected.
      if (this.callbacks.isPlayerConnected(playerId)) {
        this.callbacks.sendToPlayer(playerId, {
          type: 'PROMPT_REQUEST',
          request: assignedRequest,
        });
      }

      // Broadcast live thinking status so opponent(s) see Shousha "◇ 出牌 思考中..." in PvP too!
      this.callbacks.onPendingChanged?.();

      // If human has trustee enabled, auto-play after a brief delay.
      if (this.callbacks.isPlayerTrustee(playerId)) {
        this.scheduleAutoPlay(
          pending,
          'trustee',
          Math.min(this.timing.trusteeDelayMs, timeoutMs)
        );
      } else if (!this.callbacks.isPlayerConnected(playerId)) {
        // Offline human: wait briefly in case they are refreshing/reconnecting, then auto-play.
        this.scheduleAutoPlay(
          pending,
          'offline',
          Math.min(this.timing.offlineGraceMs, timeoutMs)
        );
      }
    });
  }

  /**
   * Validates and applies a human player's `PROMPT_RESPONSE`.
   * Invalid responses send `PROMPT_ERROR` and keep waiting.
   */
  handlePromptResponse(playerId: string, response: InteractionResponse): boolean {
    const pending = this.pendingByPlayer.get(playerId);
    if (!pending || pending.settled) {
      this.callbacks.sendToPlayer(playerId, {
        type: 'PROMPT_ERROR',
        requestId: response.requestId,
        code: 'NO_ACTIVE_PROMPT',
        message: '当前没有等待您响应的操作',
      });
      return false;
    }

    if (response.requestId !== pending.request.requestId) {
      this.callbacks.sendToPlayer(playerId, {
        type: 'PROMPT_ERROR',
        requestId: response.requestId,
        code: 'REQUEST_ID_MISMATCH',
        message: '该操作已过期，请根据当前提示重新操作',
      });
      return false;
    }

    if (response.kind !== pending.request.kind) {
      this.callbacks.sendToPlayer(playerId, {
        type: 'PROMPT_ERROR',
        requestId: response.requestId,
        code: 'KIND_MISMATCH',
        message: '操作类型与当前询问不匹配',
      });
      return false;
    }

    if (response.cancelled && !pending.request.cancellable) {
      this.callbacks.sendToPlayer(playerId, {
        type: 'PROMPT_ERROR',
        requestId: response.requestId,
        code: 'NOT_CANCELLABLE',
        message: '当前操作不可取消',
      });
      return false;
    }

    if (!this.engine) {
      this.callbacks.sendToPlayer(playerId, {
        type: 'PROMPT_ERROR',
        requestId: response.requestId,
        code: 'ENGINE_UNAVAILABLE',
        message: '对局引擎尚未就绪',
      });
      return false;
    }

    let validation: { valid: boolean; code?: string; message?: string };
    try {
      validation = this.engine.validateResponse(
        playerId,
        pending.request,
        response
      );
    } catch (err) {
      this.callbacks.sendToPlayer(playerId, {
        type: 'PROMPT_ERROR',
        requestId: response.requestId,
        code: 'VALIDATION_ERROR',
        message: err instanceof Error ? err.message : '响应校验失败',
      });
      return false;
    }

    if (!validation.valid) {
      this.callbacks.sendToPlayer(playerId, {
        type: 'PROMPT_ERROR',
        requestId: response.requestId,
        code: validation.code ?? 'INVALID_RESPONSE',
        message: validation.message ?? '非法操作，请重新选择',
      });
      return false;
    }

    return pending.settleResolve(response, true);
  }

  /**
   * Handles a human player's `PROMPT_CANCEL` message by translating it to a
   * typed cancelled response and validating it through the engine.
   */
  handlePromptCancel(playerId: string, requestId: string): boolean {
    const pending = this.pendingByPlayer.get(playerId);
    if (!pending || pending.settled) {
      this.callbacks.sendToPlayer(playerId, {
        type: 'PROMPT_ERROR',
        requestId,
        code: 'NO_ACTIVE_PROMPT',
        message: '当前没有可取消的操作',
      });
      return false;
    }

    if (requestId !== pending.request.requestId) {
      this.callbacks.sendToPlayer(playerId, {
        type: 'PROMPT_ERROR',
        requestId,
        code: 'REQUEST_ID_MISMATCH',
        message: '该操作已过期',
      });
      return false;
    }

    if (!pending.request.cancellable) {
      this.callbacks.sendToPlayer(playerId, {
        type: 'PROMPT_ERROR',
        requestId,
        code: 'NOT_CANCELLABLE',
        message: '当前操作不可取消',
      });
      return false;
    }

    const cancelResponse = buildCancelResponse(pending.request);
    return this.handlePromptResponse(playerId, cancelResponse);
  }

  /**
   * Called when a human toggles trustee mode on or off mid-match.
   */
  onTrusteeChanged(playerId: string, enabled: boolean): void {
    const pending = this.pendingByPlayer.get(playerId);
    if (!pending || pending.settled || this.callbacks.isAiSeat(playerId)) return;

    if (enabled) {
      const remaining = Math.max(0, pending.deadlineAt - Date.now());
      this.scheduleAutoPlay(
        pending,
        'trustee',
        Math.min(this.timing.trusteeDelayMs, remaining)
      );
    } else if (pending.autoReason === 'trustee') {
      this.clearAutoPlay(pending);
      // If the player is actually offline when trustee is disabled, restore offline grace.
      if (!this.callbacks.isPlayerConnected(playerId)) {
        const remaining = Math.max(0, pending.deadlineAt - Date.now());
        this.scheduleAutoPlay(
          pending,
          'offline',
          Math.min(this.timing.offlineGraceMs, remaining)
        );
      }
    }
  }

  /**
   * Called when a human socket closes mid-match. Starts a short grace period
   * before AI takes over so quick browser refreshes don't forfeit the prompt.
   */
  onPlayerDisconnected(playerId: string): void {
    const pending = this.pendingByPlayer.get(playerId);
    if (!pending || pending.settled || this.callbacks.isAiSeat(playerId)) return;
    if (pending.autoTimer !== null) return;

    const remaining = Math.max(0, pending.deadlineAt - Date.now());
    this.scheduleAutoPlay(
      pending,
      'offline',
      Math.min(this.timing.offlineGraceMs, remaining)
    );
  }

  /**
   * Called when a human reconnects via `REJOIN_ROOM`. Cancels any pending
   * offline auto-play grace timer so the player resumes manual control.
   */
  onPlayerReconnected(playerId: string): void {
    const pending = this.pendingByPlayer.get(playerId);
    if (!pending || pending.settled) return;

    if (pending.autoReason === 'offline') {
      this.clearAutoPlay(pending);
    }
  }

  /**
   * Returns a copy of the player's currently pending `InteractionRequest` with
   * accurate remaining `timeoutMs`, or `null` if no prompt is pending.
   */
  getReplayRequest(playerId: string): InteractionRequest | null {
    const pending = this.pendingByPlayer.get(playerId);
    if (!pending || pending.settled) return null;

    const remainingMs = Math.max(
      this.timing.minReplayTimeoutMs,
      pending.deadlineAt - Date.now()
    );

    return {
      ...pending.request,
      timeoutMs: remainingMs,
    };
  }

  hasPendingPrompt(playerId?: string): boolean {
    if (playerId !== undefined) {
      const p = this.pendingByPlayer.get(playerId);
      return Boolean(p && !p.settled);
    }
    return this.pendingByPlayer.size > 0;
  }

  /**
   * Returns the currently thinking player & Shousha-style Chinese status text
   * (e.g. `出牌 思考中...`, `弃牌 思考中...`, `响应 思考中...`) for seat indicators.
   */
  getThinkingStatus(
    preferOtherThanPlayerId?: string
  ): { playerId: string; labelZh: string } | null {
    let fallback: { playerId: string; labelZh: string } | null = null;
    for (const pending of this.pendingByPlayer.values()) {
      if (pending.settled) continue;
      const entry = {
        playerId: pending.playerId,
        labelZh: describePendingPromptZh(pending.request),
      };
      if (
        preferOtherThanPlayerId &&
        pending.playerId === preferOtherThanPlayerId
      ) {
        fallback = fallback ?? entry;
        continue;
      }
      return entry;
    }
    return fallback;
  }

  /**
   * Cancels all pending prompts and clears every timer cleanly.
   */
  dispose(reason = 'Match closed'): void {
    if (this.disposed) return;
    this.disposed = true;
    const err = createAbortError(reason);
    const snapshot = [...this.pendingByPlayer.values()];
    for (const pending of snapshot) {
      pending.settleReject(err);
    }
    this.pendingByPlayer.clear();
  }

  private scheduleAutoPlay<R extends InteractionRequest>(
    pending: PendingPrompt<R>,
    reason: AutoPlayReason,
    delayMs: number
  ): void {
    this.clearAutoPlay(pending);
    pending.autoReason = reason;
    const safeDelay = Math.max(0, Math.floor(delayMs));
    pending.autoTimer = setTimeout(() => {
      pending.autoTimer = null;
      const activeReason = pending.autoReason;
      pending.autoReason = null;
      if (pending.settled) return;

      // Re-verify condition before settling so last-millisecond state changes are respected.
      if (activeReason === 'offline' && this.callbacks.isPlayerConnected(pending.playerId)) {
        return;
      }
      if (activeReason === 'trustee' && !this.callbacks.isPlayerTrustee(pending.playerId)) {
        return;
      }

      pending.resolveWithAi();
    }, safeDelay);
  }

  private clearAutoPlay<R extends InteractionRequest>(
    pending: PendingPrompt<R>
  ): void {
    if (pending.autoTimer !== null) {
      clearTimeout(pending.autoTimer);
      pending.autoTimer = null;
    }
    pending.autoReason = null;
  }
}

function describePendingPromptZh(request: InteractionRequest): string {
  switch (request.kind) {
    case 'play_phase':
      return '出牌 思考中...';
    case 'use_or_play_card':
      if (request.reason === 'shan') return '等待出闪...';
      if (request.reason === 'sha') return '等待出杀...';
      if (request.reason === 'peach_save') return '濒死求桃中...';
      if (request.reason === 'nullification') return '无懈 思考中...';
      if (request.reason === 'guicai') return '鬼才 改判中...';
      return '响应 思考中...';
    case 'choose_cards':
      if (request.reason === 'discard_phase') return '弃牌 思考中...';
      return '选牌 思考中...';
    case 'choose_option':
      return '技能 抉择中...';
    case 'card_picker':
      return '选牌 思考中...';
    case 'choose_target':
      return '选择目标中...';
    case 'choose_general':
      return '选将中...';
    case 'mulligan':
      return '手气卡 思考中...';
  }
}

function buildCancelResponse(request: InteractionRequest): InteractionResponse {
  const { requestId } = request;
  switch (request.kind) {
    case 'play_phase':
      return {
        kind: 'play_phase',
        requestId,
        action: 'end_phase',
        cancelled: true,
      };
    case 'use_or_play_card':
      return {
        kind: 'use_or_play_card',
        requestId,
        cancelled: true,
      };
    case 'choose_cards':
      return {
        kind: 'choose_cards',
        requestId,
        selectedCardIds: [],
        cancelled: true,
      };
    case 'choose_target':
      return {
        kind: 'choose_target',
        requestId,
        targetIds: [],
        cancelled: true,
      };
    case 'choose_option':
      return {
        kind: 'choose_option',
        requestId,
        optionId: '',
        cancelled: true,
      };
    case 'card_picker':
      return {
        kind: 'card_picker',
        requestId,
        selectedPickIds: [],
        cancelled: true,
      };
    case 'mulligan':
      return {
        kind: 'mulligan',
        requestId,
        redraw: false,
        cancelled: true,
      };
    case 'choose_general':
      return {
        kind: 'choose_general',
        requestId,
        generalId: request.candidateGeneralIds[0] ?? 'blank',
        cancelled: true,
      };
  }
}

function createAbortError(message: string): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function normalizeAbortReason(reason: unknown): Error {
  if (reason instanceof Error) return reason;
  if (typeof reason === 'string' && reason.length > 0) {
    return createAbortError(reason);
  }
  return createAbortError('Match aborted');
}
