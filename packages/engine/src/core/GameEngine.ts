import {
  getGeneralMeta,
  type CardInstance,
  type ChooseGeneralRequest,
  type ChooseOptionRequest,
  type ClientGameState,
  type DraftMode,
  type EngineCallbacks,
  type EngineMatchConfig,
  type FxEvent,
  type GameEngineHandle,
  type GameLogCategory,
  type GeneralId,
  type InteractionRequest,
  type InteractionResponse,
  type MulliganRequest,
  type ResponseForRequest,
  type ValidationResult,
  type VictoryResult,
} from '@sgs/shared';
import {
  appendLog,
  createInitialGameState,
  type GameState,
  type PlayerState,
} from './GameState.js';
import { GameAbortedError, GameVictoryError } from './GameError.js';
import { SeatRing } from './SeatRing.js';
import { CardPile } from './CardPile.js';
import { EventBus } from './EventBus.js';
import { ModifierEngine } from './ModifierEngine.js';
import { StateProjector } from './StateProjector.js';
import {
  askPlayer,
  nextRequestId,
  validateInteractionResponse,
  type InteractionPort,
} from './InteractionPort.js';
import { getGameMode } from '../modes/registry.js';
import type { GameModePlugin } from '../modes/types.js';
import { createJunzhengDeck } from '../cards/deck-junzheng.js';
import { registerWeaponSkills } from '../cards/equips-weapon.js';
import {
  attachArmorSystemListeners,
  registerArmorSkills,
} from '../cards/equips-armor.js';
import { registerAllGenerals } from '../generals/index.js';
import { executeTurn } from '../actions/turn.js';
import { HeuristicAI } from '../ai/HeuristicAI.js';

export type FxEventInput = FxEvent extends infer E
  ? E extends FxEvent
    ? Omit<E, 'id' | 'timestamp'>
    : never
  : never;

/**
 * Core headless Sanguosha rules engine.
 * Implements `GameEngineHandle` and drives the async match coroutine loop.
 */
export class GameEngine implements GameEngineHandle {
  public readonly gameId: string;
  public readonly state: GameState;
  public readonly seats = new SeatRing();
  public readonly pile = new CardPile();
  public readonly events = new EventBus();
  public readonly modifiers = new ModifierEngine();
  public readonly projector = new StateProjector();
  public readonly mode: GameModePlugin;
  public readonly ai = new HeuristicAI();

  private readonly port: InteractionPort;
  private readonly callbacks: EngineCallbacks;
  private readonly abortController = new AbortController();
  private started = false;
  private surrenderWinnerResult: VictoryResult | null = null;

  constructor(
    config: EngineMatchConfig,
    port: InteractionPort,
    callbacks: EngineCallbacks
  ) {
    // Ensure equipment skills & all registered generals are loaded
    registerWeaponSkills();
    registerArmorSkills();
    registerAllGenerals();

    this.gameId = config.gameId;
    this.port = port;
    this.callbacks = callbacks;
    this.mode = getGameMode(config.roomConfig.mode);
    this.state = createInitialGameState(config);

    // Assign mode roles
    const roleMap = this.mode.assignRoles(
      this.state.players.map((p) => p.playerId)
    );
    for (const p of this.state.players) {
      p.role = roleMap[p.playerId];
    }

    // Attach permanent equipment system listeners (e.g. 白银狮子 equip-lost heal)
    attachArmorSystemListeners(this.events);
  }

  /**
   * Runs the full match lifecycle:
   * init deck -> draft -> initial hands/mulligan -> game_start -> turn loop -> VictoryResult.
   */
  async start(): Promise<VictoryResult> {
    if (this.started) {
      throw new Error('GameEngine.start() can only be called once');
    }
    this.started = true;

    try {
      // 1. Initialize & shuffle 160-card Junzheng deck (unless pre-populated by tests)
      if (this.state.drawPile.length === 0) {
        this.pile.initDeck(this.state, createJunzhengDeck());
      }

      this.log(`对局开始（模式：${this.mode.name}）。`, 'system');
      this.notifyStateChange();

      // 2. General draft
      await this.mode.runDraft(this);
      this.checkAborted();

      // 3. Deal initial hands + mode balance + mulligan
      await this.mode.setupInitialState(this);
      this.checkAborted();

      // 4. Emit `game_start` (e.g. 神甘宁 劫营 acquires 'ying' mark)
      await this.events.emit(this, 'game_start', {});
      this.checkAndHandleVictory();

      // 5. Main round / turn loop
      while (!this.state.victory && !this.state.aborted) {
        this.state.roundNumber += 1;
        await this.events.emit(this, 'round_start', {
          roundNumber: this.state.roundNumber,
        });

        // Iterate seats in canonical seat order each round
        for (const player of this.state.players) {
          this.checkAborted();
          if (this.state.victory) break;
          if (!player.alive) continue;

          await executeTurn(this, player);
          this.checkAndHandleVictory();
        }
      }

      return this.state.victory!;
    } catch (err) {
      if (err instanceof GameVictoryError && this.state.victory) {
        return this.state.victory;
      }
      if (this.surrenderWinnerResult) {
        this.state.victory = this.surrenderWinnerResult;
        this.notifyStateChange();
        return this.surrenderWinnerResult;
      }
      if (err instanceof GameAbortedError) {
        throw err;
      }
      if (this.abortController.signal.aborted) {
        throw new GameAbortedError(
          typeof this.abortController.signal.reason === 'string'
            ? this.abortController.signal.reason
            : 'Game aborted'
        );
      }
      throw err;
    }
  }

  /** Cancels the running match coroutine cleanly via AbortController. */
  abort(reason = 'Match aborted'): void {
    this.state.aborted = true;
    if (!this.abortController.signal.aborted) {
      this.abortController.abort(reason);
    }
  }

  /** Resolves a player surrender cleanly into a VictoryResult for remaining opponents. */
  surrender(playerId: string): void {
    if (this.state.victory || this.state.aborted) return;
    const loser = this.state.playerMap.get(playerId);
    if (!loser) return;

    const winners = this.state.players.filter(
      (p) => p.alive && p.playerId !== playerId
    );
    const winnerLabelZh =
      winners.length > 0
        ? winners.map((w) => this.getPlayerDisplayName(w)).join('、')
        : '平局';

    const result: VictoryResult = {
      winnerPlayerIds: winners.map((w) => w.playerId),
      winnerLabelZh,
      reasonZh: `${this.getPlayerDisplayName(loser)} 主动投降！`,
      rounds: this.state.roundNumber,
      durationMs: Math.max(0, Date.now() - this.state.startedAt),
    };

    this.surrenderWinnerResult = result;
    this.state.victory = result;
    this.log(`${this.getPlayerDisplayName(loser)} 投降，对局结束。`, 'system');
    this.emitFx({
      type: 'banner',
      textZh: `${winnerLabelZh} 获胜！`,
      tone: 'victory',
    });
    this.notifyStateChange();

    if (!this.abortController.signal.aborted) {
      this.abortController.abort('surrender');
    }
  }

  /** SINGLE anti-cheat entry point projecting authoritative GameState -> ClientGameState. */
  projectState(viewerId: string): ClientGameState {
    return this.projector.project(this.state, this.modifiers, this.mode, viewerId);
  }

  /** Validates a candidate response strictly against the active request & authoritative state. */
  validateResponse(
    playerId: string,
    request: InteractionRequest,
    response: InteractionResponse
  ): ValidationResult {
    return validateInteractionResponse(this.state, playerId, request, response);
  }

  /** Computes a guaranteed-legal HeuristicAI response for AI seats, trustee, or prompt timeouts. */
  computeAiResponse<R extends InteractionRequest>(
    playerId: string,
    request: R
  ): ResponseForRequest<R> {
    return this.ai.computeResponse(this.state, this.mode, playerId, request);
  }

  // ==========================================================================
  // Internal / Skill-Accessible Helpers
  // ==========================================================================

  getPromptTimeoutMs(): number {
    return Math.max(5, this.state.roomConfig.turnTimeoutSec || 30) * 1000;
  }

  getPlayerDisplayName(player: PlayerState): string {
    if (player.generalId && player.generalId !== 'blank') {
      const meta = getGeneralMeta(player.generalId);
      return `${player.nickname}(${meta.nameZh})`;
    }
    return player.nickname;
  }

  checkAborted(): void {
    if (this.surrenderWinnerResult) {
      this.state.victory = this.surrenderWinnerResult;
      throw new GameVictoryError();
    }
    if (this.state.aborted || this.abortController.signal.aborted) {
      throw new GameAbortedError(
        typeof this.abortController.signal.reason === 'string'
          ? this.abortController.signal.reason
          : 'Game aborted'
      );
    }
  }

  checkAndHandleVictory(): void {
    if (this.state.victory) {
      throw new GameVictoryError();
    }
    const result = this.mode.checkVictory(this.state);
    if (result) {
      this.state.victory = result;
      this.log(`对局结束：${result.winnerLabelZh} 获胜！（${result.reasonZh}）`, 'system');
      this.emitFx({
        type: 'banner',
        textZh: `${result.winnerLabelZh} 获胜！`,
        tone: 'victory',
      });
      this.notifyStateChange();
      throw new GameVictoryError();
    }
  }

  notifyStateChange(): void {
    this.callbacks.onStateChange((viewerId) => this.projectState(viewerId));
  }

  emitFx(event: FxEventInput): void {
    const full = {
      ...event,
      id: `fx_${this.state.nextFxId++}`,
      timestamp: Date.now(),
    } as FxEvent;
    this.callbacks.onFxEvents([full]);
  }

  log(text: string, category: GameLogCategory = 'action'): void {
    const entry = appendLog(this.state, text, category);
    this.callbacks.onLog?.(entry);
  }

  /**
   * Optional visual beat pause for live matches (no-op in headless/unit tests when
   * `callbacks.onPaceDelay` is omitted).
   */
  async pace(ms: number, reason?: string): Promise<void> {
    if (
      !this.callbacks.onPaceDelay ||
      ms <= 0 ||
      this.state.aborted ||
      this.state.victory
    ) {
      return;
    }
    this.checkAborted();
    await this.callbacks.onPaceDelay(ms, reason);
    this.checkAborted();
  }

  /** Sends a typed interaction prompt through the InteractionPort. */
  async ask<R extends InteractionRequest>(
    playerId: string,
    request: R
  ): Promise<ResponseForRequest<R>> {
    this.checkAborted();
    const response = await askPlayer(
      this.port,
      this.state,
      playerId,
      request,
      this.abortController.signal
    );
    this.checkAborted();
    return response;
  }

  async promptYesNo(
    playerId: string,
    reason: string,
    promptText: string,
    titleZh?: string
  ): Promise<boolean> {
    const req: ChooseOptionRequest = {
      kind: 'choose_option',
      requestId: nextRequestId(this.state),
      playerId,
      timeoutMs: this.getPromptTimeoutMs(),
      promptText,
      cancellable: true,
      reason,
      titleZh,
      options: [
        { id: 'yes', labelZh: '发动' },
        { id: 'no', labelZh: '取消' },
      ],
    };
    const resp = await this.ask(playerId, req);
    return !resp.cancelled && resp.optionId === 'yes';
  }

  async promptChooseGeneral(
    playerId: string,
    params: {
      draftMode: DraftMode;
      candidateGeneralIds: GeneralId[];
      alreadyPickedByOthers: GeneralId[];
    }
  ): Promise<GeneralId> {
    const req: ChooseGeneralRequest = {
      kind: 'choose_general',
      requestId: nextRequestId(this.state),
      playerId,
      timeoutMs: this.getPromptTimeoutMs(),
      promptText:
        params.draftMode === 'random5'
          ? '请从 5 名候选武将中选择你的出战武将'
          : '请自由选择你的出战武将',
      cancellable: false,
      draftMode: params.draftMode,
      candidateGeneralIds: params.candidateGeneralIds,
      alreadyPickedByOthers: params.alreadyPickedByOthers,
    };
    const resp = await this.ask(playerId, req);
    return resp.generalId;
  }

  async promptMulligan(
    playerId: string,
    currentHand: CardInstance[],
    remainingCount: number
  ): Promise<boolean> {
    const req: MulliganRequest = {
      kind: 'mulligan',
      requestId: nextRequestId(this.state),
      playerId,
      timeoutMs: this.getPromptTimeoutMs(),
      promptText: `是否使用免费手气卡重新摸取起始手牌？（剩余 ${remainingCount} 次）`,
      cancellable: false,
      currentHand: currentHand.map((c) => ({ ...c })),
      remainingCount,
    };
    const resp = await this.ask(playerId, req);
    return Boolean(resp.redraw);
  }
}
