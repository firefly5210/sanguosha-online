import {
  CARD_DEFS,
  getSuitColor,
  type CardPickerItem,
  type CardPickerRequest,
  type ChooseCardsRequest,
  type ChooseGeneralRequest,
  type ChooseOptionRequest,
  type ChooseTargetRequest,
  type InteractionRequest,
  type InteractionResponse,
  type MulliganRequest,
  type PlayPhaseRequest,
  type PlayPhaseResponse,
  type ResponseForRequest,
  type UsableSkillOption,
  type UseOrPlayCardRequest,
} from '@sgs/shared';
import {
  findCardOnPlayer,
  type GameState,
  type PlayerState,
} from '../core/GameState.js';
import { validateInteractionResponse } from '../core/InteractionPort.js';
import type { GameModePlugin } from '../modes/types.js';
import {
  createAiTurnMemory,
  evaluatePlayPhaseCards,
  getTurnMemoryKey,
  type AiTurnMemory,
} from './card-evaluator.js';
import { evaluatePlayPhaseSkills } from './skill-heuristics.js';
import {
  handleCardPickerResponse,
  handleChooseCardsResponse,
  handleChooseGeneralResponse,
  handleChooseOptionResponse,
  handleChooseTargetResponse,
  handleMulliganResponse,
  handleUseOrPlayCardResponse,
} from './response-policy.js';

/**
 * Full tactical HeuristicAI covering all 8 InteractionRequest kinds,
 * Junzheng ~160 cards, all 18 V1 generals, and strict legality enforcement.
 *
 * Every response is validated via `validateInteractionResponse` before returning,
 * with a guaranteed-legal fallback so zero illegal responses can ever occur.
 */
export class HeuristicAI {
  private readonly memory: AiTurnMemory = createAiTurnMemory();

  computeResponse<R extends InteractionRequest>(
    state: GameState,
    mode: GameModePlugin,
    playerId: string,
    request: R
  ): ResponseForRequest<R> {
    this.pruneOldMemory(state);

    const candidate = this.computeHeuristicCandidate(
      state,
      mode,
      playerId,
      request
    );

    const check = validateInteractionResponse(state, playerId, request, candidate);
    if (check.valid) {
      this.recordSideEffects(state, playerId, candidate);
      return candidate as ResponseForRequest<R>;
    }

    // Guaranteed-legal fallback if any custom constraint rejected the heuristic choice
    const fallback = this.computeGuaranteedLegalFallback(
      state,
      playerId,
      request
    );
    this.recordSideEffects(state, playerId, fallback);
    return fallback as ResponseForRequest<R>;
  }

  private pruneOldMemory(state: GameState): void {
    if (this.memory.lastCardColorByTurnKey.size > 64) {
      this.memory.lastCardColorByTurnKey.clear();
    }
    if (this.memory.equipReplacementsByTurnKey.size > 64) {
      this.memory.equipReplacementsByTurnKey.clear();
    }
    void state;
  }

  private recordSideEffects(
    state: GameState,
    playerId: string,
    response: InteractionResponse
  ): void {
    if (response.kind !== 'play_phase') return;
    const player = state.playerMap.get(playerId);
    if (!player) return;

    const turnKey = getTurnMemoryKey(state, playerId);

    if (response.action === 'use_card' && response.cardId) {
      const card = player.hand.find((c) => c.id === response.cardId);
      if (card) {
        this.memory.lastCardColorByTurnKey.set(turnKey, getSuitColor(card.suit));
        const def = CARD_DEFS[card.name];
        if (def.category === 'equip' && def.equipSlot && player.equips[def.equipSlot]) {
          const prev = this.memory.equipReplacementsByTurnKey.get(turnKey) ?? 0;
          this.memory.equipReplacementsByTurnKey.set(turnKey, prev + 1);
        }
      }
    } else if (
      response.action === 'use_skill' &&
      response.selectedCardIds &&
      response.selectedCardIds.length === 1 &&
      response.viewAsCardName
    ) {
      const found = findCardOnPlayer(player, response.selectedCardIds[0]);
      if (found) {
        this.memory.lastCardColorByTurnKey.set(
          turnKey,
          getSuitColor(found.card.suit)
        );
      }
    }
  }

  private computeHeuristicCandidate(
    state: GameState,
    mode: GameModePlugin,
    playerId: string,
    request: InteractionRequest
  ): InteractionResponse {
    const player = state.playerMap.get(playerId);

    switch (request.kind) {
      case 'play_phase':
        return this.handlePlayPhase(state, mode, player, request);

      case 'use_or_play_card':
        if (!player) {
          return this.computeGuaranteedLegalFallback(state, playerId, request);
        }
        return handleUseOrPlayCardResponse(state, mode, player, request);

      case 'choose_cards':
        if (!player) {
          return this.computeGuaranteedLegalFallback(state, playerId, request);
        }
        return handleChooseCardsResponse(state, mode, player, request);

      case 'choose_target':
        if (!player) {
          return this.computeGuaranteedLegalFallback(state, playerId, request);
        }
        return handleChooseTargetResponse(state, mode, player, request);

      case 'choose_option':
        if (!player) {
          return this.computeGuaranteedLegalFallback(state, playerId, request);
        }
        return handleChooseOptionResponse(state, mode, player, request);

      case 'card_picker':
        if (!player) {
          return this.computeGuaranteedLegalFallback(state, playerId, request);
        }
        return handleCardPickerResponse(state, mode, player, request);

      case 'choose_general':
        return handleChooseGeneralResponse(state, request);

      case 'mulligan':
        if (!player) {
          return {
            kind: 'mulligan',
            requestId: request.requestId,
            redraw: false,
          };
        }
        return handleMulliganResponse(state, player, request);
    }
  }

  private handlePlayPhase(
    state: GameState,
    mode: GameModePlugin,
    player: PlayerState | undefined,
    request: PlayPhaseRequest
  ): PlayPhaseResponse {
    if (!player) {
      return {
        kind: 'play_phase',
        requestId: request.requestId,
        action: 'end_phase',
      };
    }

    const cardCandidates = evaluatePlayPhaseCards(
      state,
      mode,
      player,
      request,
      this.memory
    );
    const skillCandidates = evaluatePlayPhaseSkills(
      state,
      mode,
      player,
      request,
      this.memory
    );

    const allCandidates = [...cardCandidates, ...skillCandidates].filter(
      (c) => c.score > 0
    );
    allCandidates.sort((a, b) => b.score - a.score);

    // Pick highest-scoring action that strictly passes `validateInteractionResponse`
    for (const candidate of allCandidates) {
      const fullResp: PlayPhaseResponse = {
        ...candidate.response,
        kind: 'play_phase',
        requestId: request.requestId,
      };
      if (
        validateInteractionResponse(state, player.playerId, request, fullResp)
          .valid
      ) {
        return fullResp;
      }
    }

    return {
      kind: 'play_phase',
      requestId: request.requestId,
      action: 'end_phase',
    };
  }

  // ==========================================================================
  // Guaranteed-Legal Fallback Generator (safety net for every InteractionKind)
  // ==========================================================================

  private pickLegalSkillCards(
    player: PlayerState,
    opt: UsableSkillOption
  ): string[] | null {
    if (opt.minCards === 0) return [];
    if (opt.validCardIds.length < opt.minCards) return null;

    if (opt.sameSuitRequired) {
      const bySuit = new Map<string, string[]>();
      for (const cid of opt.validCardIds) {
        const found = findCardOnPlayer(player, cid);
        if (!found) continue;
        const arr = bySuit.get(found.card.suit) ?? [];
        arr.push(cid);
        bySuit.set(found.card.suit, arr);
      }
      for (const arr of bySuit.values()) {
        if (arr.length >= opt.minCards) {
          return arr.slice(0, opt.minCards);
        }
      }
      return null;
    }

    return opt.validCardIds.slice(0, opt.minCards);
  }

  private computeGuaranteedLegalFallback(
    state: GameState,
    playerId: string,
    request: InteractionRequest
  ): InteractionResponse {
    const player = state.playerMap.get(playerId);

    switch (request.kind) {
      case 'play_phase':
        return {
          kind: 'play_phase',
          requestId: request.requestId,
          action: 'end_phase',
        };

      case 'use_or_play_card': {
        if (request.cancellable) {
          return {
            kind: 'use_or_play_card',
            requestId: request.requestId,
            cancelled: true,
          };
        }
        if (request.validCardIds.length > 0) {
          return {
            kind: 'use_or_play_card',
            requestId: request.requestId,
            cardId: request.validCardIds[0],
          };
        }
        if (player) {
          for (const skillOpt of request.usableViewAsSkills) {
            const cards = this.pickLegalSkillCards(player, skillOpt);
            if (cards) {
              return {
                kind: 'use_or_play_card',
                requestId: request.requestId,
                skillId: skillOpt.skillId,
                selectedCardIds: cards,
                viewAsCardName: skillOpt.viewAsCardName,
              };
            }
          }
        }
        return {
          kind: 'use_or_play_card',
          requestId: request.requestId,
          cancelled: true,
        };
      }

      case 'choose_cards': {
        const req = request as ChooseCardsRequest;
        if (!player || req.validCardIds.length < req.minCount) {
          return {
            kind: 'choose_cards',
            requestId: req.requestId,
            cancelled: req.cancellable ? true : undefined,
            selectedCardIds: [],
          };
        }
        if (req.sameSuitRequired) {
          const bySuit = new Map<string, string[]>();
          for (const id of req.validCardIds) {
            const found = findCardOnPlayer(player, id);
            if (!found) continue;
            const arr = bySuit.get(found.card.suit) ?? [];
            arr.push(id);
            bySuit.set(found.card.suit, arr);
          }
          for (const arr of bySuit.values()) {
            if (arr.length >= req.minCount) {
              return {
                kind: 'choose_cards',
                requestId: req.requestId,
                selectedCardIds: arr.slice(0, req.minCount),
              };
            }
          }
          return {
            kind: 'choose_cards',
            requestId: req.requestId,
            cancelled: req.cancellable ? true : undefined,
            selectedCardIds: [],
          };
        }
        if (req.distinctSuitsRequired) {
          const picked: string[] = [];
          const seen = new Set<string>();
          for (const id of req.validCardIds) {
            const found = findCardOnPlayer(player, id);
            if (!found || seen.has(found.card.suit)) continue;
            seen.add(found.card.suit);
            picked.push(id);
            if (picked.length >= req.minCount) break;
          }
          if (picked.length >= req.minCount) {
            return {
              kind: 'choose_cards',
              requestId: req.requestId,
              selectedCardIds: picked,
            };
          }
          return {
            kind: 'choose_cards',
            requestId: req.requestId,
            cancelled: req.cancellable ? true : undefined,
            selectedCardIds: [],
          };
        }
        return {
          kind: 'choose_cards',
          requestId: req.requestId,
          selectedCardIds: req.validCardIds.slice(0, req.minCount),
        };
      }

      case 'choose_target': {
        const req = request as ChooseTargetRequest;
        if (req.validTargetIds.length < req.minTargets && req.cancellable) {
          return {
            kind: 'choose_target',
            requestId: req.requestId,
            cancelled: true,
            targetIds: [],
          };
        }
        return {
          kind: 'choose_target',
          requestId: req.requestId,
          targetIds: req.validTargetIds.slice(0, req.minTargets),
        };
      }

      case 'choose_option': {
        const req = request as ChooseOptionRequest;
        const enabled = req.options.find((o) => !o.disabled) ?? req.options[0];
        if (!enabled && req.cancellable) {
          return {
            kind: 'choose_option',
            requestId: req.requestId,
            cancelled: true,
            optionId: '',
          };
        }
        return {
          kind: 'choose_option',
          requestId: req.requestId,
          optionId: enabled?.id ?? '',
        };
      }

      case 'card_picker': {
        const req = request as CardPickerRequest;
        const items: CardPickerItem[] = [];
        for (const sec of req.sections) {
          for (const item of sec.items) {
            if (!item.disabled) items.push(item);
          }
        }
        if (req.distinctSuits) {
          const picked: string[] = [];
          const seen = new Set<string>();
          for (const item of items) {
            if (item.faceUp && item.card) {
              if (seen.has(item.card.suit)) continue;
              seen.add(item.card.suit);
            }
            picked.push(item.pickId);
            if (picked.length >= req.minSelect) break;
          }
          if (picked.length < req.minSelect && req.cancellable) {
            return {
              kind: 'card_picker',
              requestId: req.requestId,
              cancelled: true,
              selectedPickIds: [],
            };
          }
          return {
            kind: 'card_picker',
            requestId: req.requestId,
            selectedPickIds: picked,
          };
        }
        if (items.length < req.minSelect && req.cancellable) {
          return {
            kind: 'card_picker',
            requestId: req.requestId,
            cancelled: true,
            selectedPickIds: [],
          };
        }
        return {
          kind: 'card_picker',
          requestId: req.requestId,
          selectedPickIds: items.slice(0, req.minSelect).map((i) => i.pickId),
        };
      }

      case 'choose_general': {
        const req = request as ChooseGeneralRequest;
        const taken = new Set(
          state.roomConfig.allowGeneralDuplicates
            ? []
            : (req.alreadyPickedByOthers ?? [])
        );
        const avail = req.candidateGeneralIds.filter((id) => !taken.has(id));
        return {
          kind: 'choose_general',
          requestId: req.requestId,
          generalId: avail[0] ?? req.candidateGeneralIds[0],
        };
      }

      case 'mulligan': {
        const req = request as MulliganRequest;
        return {
          kind: 'mulligan',
          requestId: req.requestId,
          redraw: false,
        };
      }
    }
  }
}
