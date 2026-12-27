import type {
  CardInstance,
  CardName,
  DamageElement,
  InteractionRequest,
  InteractionResponse,
  PlayPhaseRequest,
  UseOrPlayCardRequest,
  UsableSkillOption,
  ValidationResult,
  CardPickerItem,
} from '@sgs/shared';
import {
  type AbortSignalLike,
  type InteractionPort,
  type ResponseForRequest,
} from '@sgs/shared';
import { findCardOnPlayer, type GameState } from './GameState.js';
import { GameAbortedError } from './GameError.js';

export type { AbortSignalLike, InteractionPort, ResponseForRequest };

export function nextRequestId(state: GameState): string {
  return `req_${state.nextRequestSeq++}`;
}

/**
 * Wraps an InteractionPort with abort checks and strict response validation.
 * If an external port ever resolves with an invalid payload (e.g. buggy test stub),
 * falls back to throwing or rejecting cleanly, while `validateInteractionResponse`
 * is exposed directly on GameEngineHandle for server-side validation.
 */
export async function askPlayer<R extends InteractionRequest>(
  port: InteractionPort,
  state: GameState,
  playerId: string,
  request: R,
  signal: AbortSignalLike
): Promise<ResponseForRequest<R>> {
  if (signal.aborted || state.aborted) {
    throw new GameAbortedError(
      typeof signal.reason === 'string' ? signal.reason : 'Game aborted'
    );
  }

  const response = await port.ask(playerId, request, signal);

  if (signal.aborted || state.aborted) {
    throw new GameAbortedError(
      typeof signal.reason === 'string' ? signal.reason : 'Game aborted'
    );
  }

  return response;
}

function ok(): ValidationResult {
  return { valid: true };
}

function fail(code: string, message: string): ValidationResult {
  return { valid: false, code, message };
}

function hasUniqueIds(ids: string[]): boolean {
  return new Set(ids).size === ids.length;
}

function checkSameSuit(
  state: GameState,
  playerId: string,
  cardIds: string[]
): boolean {
  if (cardIds.length <= 1) return true;
  const player = state.playerMap.get(playerId);
  if (!player) return false;
  let suit: string | null = null;
  for (const id of cardIds) {
    const found = findCardOnPlayer(player, id);
    if (!found) return false;
    if (suit === null) {
      suit = found.card.suit;
    } else if (found.card.suit !== suit) {
      return false;
    }
  }
  return true;
}

function checkDistinctSuitsOnPlayer(
  state: GameState,
  playerId: string,
  cardIds: string[]
): boolean {
  const player = state.playerMap.get(playerId);
  if (!player) return false;
  const seen = new Set<string>();
  for (const id of cardIds) {
    const found = findCardOnPlayer(player, id);
    if (!found) return false;
    if (seen.has(found.card.suit)) return false;
    seen.add(found.card.suit);
  }
  return true;
}

function validateSkillSelection(
  state: GameState,
  playerId: string,
  option: UsableSkillOption,
  selectedCardIds: string[],
  targetIds: string[],
  requireTargets: boolean
): ValidationResult {
  if (!hasUniqueIds(selectedCardIds)) {
    return fail('DUPLICATE_CARDS', '所选卡牌包含重复项');
  }
  if (
    selectedCardIds.length < option.minCards ||
    selectedCardIds.length > option.maxCards
  ) {
    return fail(
      'INVALID_CARD_COUNT',
      `技能「${option.labelZh}」需要选择 ${option.minCards}~${option.maxCards} 张牌`
    );
  }
  const validCardSet = new Set(option.validCardIds);
  for (const cid of selectedCardIds) {
    if (!validCardSet.has(cid)) {
      return fail('INVALID_CARD', '包含了不可用于该技能的卡牌');
    }
  }
  if (option.sameSuitRequired && !checkSameSuit(state, playerId, selectedCardIds)) {
    return fail('SAME_SUIT_REQUIRED', `技能「${option.labelZh}」所选牌须为相同花色`);
  }

  if (requireTargets) {
    if (!hasUniqueIds(targetIds)) {
      return fail('DUPLICATE_TARGETS', '所选目标包含重复项');
    }
    if (
      targetIds.length < option.minTargets ||
      targetIds.length > option.maxTargets
    ) {
      return fail(
        'INVALID_TARGET_COUNT',
        `技能「${option.labelZh}」需要选择 ${option.minTargets}~${option.maxTargets} 名目标`
      );
    }
    const validTargetSet = new Set(option.validTargetIds);
    for (const tid of targetIds) {
      if (!validTargetSet.has(tid)) {
        return fail('INVALID_TARGET', '所选目标不合法');
      }
    }
  }

  return ok();
}

export function validateInteractionResponse(
  state: GameState,
  playerId: string,
  request: InteractionRequest,
  response: InteractionResponse
): ValidationResult {
  if (request.playerId !== playerId) {
    return fail('WRONG_PLAYER', '当前询问不属于该玩家');
  }
  if (response.requestId !== request.requestId) {
    return fail('STALE_REQUEST', '询问 ID 不匹配或已过期');
  }
  if (response.kind !== request.kind) {
    return fail('KIND_MISMATCH', '响应类型与当前询问不一致');
  }

  if (response.cancelled) {
    if (!request.cancellable) {
      return fail('NOT_CANCELLABLE', '该操作不可取消');
    }
    return ok();
  }

  switch (request.kind) {
    case 'play_phase': {
      const req = request as PlayPhaseRequest;
      if (response.kind !== 'play_phase') return fail('KIND_MISMATCH', '类型不匹配');
      if (response.action === 'end_phase') {
        return ok();
      }
      if (response.action === 'recast_card') {
        if (!response.cardId) return fail('MISSING_CARD', '未指定重铸卡牌');
        const opt = req.playableCards.find(
          (c) => c.cardId === response.cardId && c.canRecast
        );
        if (!opt) return fail('CANNOT_RECAST', '该牌不可重铸');
        return ok();
      }
      if (response.action === 'use_card') {
        if (!response.cardId) return fail('MISSING_CARD', '未指定使用卡牌');
        const opt = req.playableCards.find((c) => c.cardId === response.cardId);
        if (!opt) return fail('CARD_NOT_PLAYABLE', '该牌当前不可使用');
        const targets = response.targetIds ?? [];
        if (!hasUniqueIds(targets)) {
          return fail('DUPLICATE_TARGETS', '所选目标重复');
        }
        if (opt.needsTarget || opt.minTargets > 0) {
          if (targets.length < opt.minTargets || targets.length > opt.maxTargets) {
            return fail(
              'INVALID_TARGET_COUNT',
              `需要选择 ${opt.minTargets}~${opt.maxTargets} 名目标`
            );
          }
          const validSet = new Set(opt.validTargetIds);
          for (const tid of targets) {
            if (!validSet.has(tid)) {
              return fail('INVALID_TARGET', '存在不合法的目标');
            }
          }
        }
        return ok();
      }
      if (response.action === 'use_skill') {
        if (!response.skillId) return fail('MISSING_SKILL', '未指定发动的技能');
        const selectedCards = response.selectedCardIds ?? [];
        const targets = response.targetIds ?? [];

        // Match across ALL usable options for this skillId (handles split options like 界关羽 武圣 diamond vs heart!)
        const matchingOptions = req.usableSkills.filter(
          (o) =>
            o.skillId === response.skillId &&
            (!response.viewAsCardName || o.viewAsCardName === response.viewAsCardName)
        );
        if (matchingOptions.length === 0) {
          return fail('SKILL_NOT_USABLE', '该技能当前不可发动');
        }
        let lastErr: ValidationResult = fail('SKILL_NOT_USABLE', '该技能当前不可发动');
        for (const opt of matchingOptions) {
          const res = validateSkillSelection(
            state,
            playerId,
            opt,
            selectedCards,
            targets,
            true
          );
          if (res.valid) return res;
          lastErr = res;
        }
        return lastErr;
      }
      return fail('INVALID_ACTION', '未知出牌阶段动作');
    }

    case 'use_or_play_card': {
      const req = request as UseOrPlayCardRequest;
      if (response.kind !== 'use_or_play_card') {
        return fail('KIND_MISMATCH', '类型不匹配');
      }
      if (response.skillId) {
        const selectedCards = response.selectedCardIds ?? [];
        const matchingOptions = req.usableViewAsSkills.filter(
          (o) =>
            o.skillId === response.skillId &&
            (!response.viewAsCardName || o.viewAsCardName === response.viewAsCardName)
        );
        if (matchingOptions.length === 0) {
          return fail('SKILL_NOT_USABLE', '该转化技当前不可用于响应');
        }
        let lastErr: ValidationResult = fail('SKILL_NOT_USABLE', '该转化技当前不可用于响应');
        for (const opt of matchingOptions) {
          const res = validateSkillSelection(
            state,
            playerId,
            opt,
            selectedCards,
            [],
            false
          );
          if (res.valid) return res;
          lastErr = res;
        }
        return lastErr;
      }
      if (!response.cardId) {
        return fail('MISSING_CARD', '请选择要使用或打出的牌');
      }
      if (!req.validCardIds.includes(response.cardId)) {
        return fail('INVALID_CARD', '该牌不符合响应要求');
      }
      return ok();
    }

    case 'choose_cards': {
      if (response.kind !== 'choose_cards') return fail('KIND_MISMATCH', '类型不匹配');
      const ids = response.selectedCardIds ?? [];
      if (!hasUniqueIds(ids)) return fail('DUPLICATE_CARDS', '不能重复选择同一张牌');
      if (ids.length < request.minCount || ids.length > request.maxCount) {
        return fail(
          'INVALID_CARD_COUNT',
          `请选择 ${request.minCount}~${request.maxCount} 张牌`
        );
      }
      const validSet = new Set(request.validCardIds);
      for (const cid of ids) {
        if (!validSet.has(cid)) return fail('INVALID_CARD', '包含不可选择的牌');
      }
      if (request.sameSuitRequired && !checkSameSuit(state, playerId, ids)) {
        return fail('SAME_SUIT_REQUIRED', '所选牌必须花色相同');
      }
      if (
        request.distinctSuitsRequired &&
        !checkDistinctSuitsOnPlayer(state, playerId, ids)
      ) {
        return fail('DISTINCT_SUITS_REQUIRED', '所选牌花色必须各不相同');
      }
      return ok();
    }

    case 'choose_target': {
      if (response.kind !== 'choose_target') return fail('KIND_MISMATCH', '类型不匹配');
      const ids = response.targetIds ?? [];
      if (!hasUniqueIds(ids)) return fail('DUPLICATE_TARGETS', '目标不能重复');
      if (ids.length < request.minTargets || ids.length > request.maxTargets) {
        return fail(
          'INVALID_TARGET_COUNT',
          `请选择 ${request.minTargets}~${request.maxTargets} 名目标`
        );
      }
      const validSet = new Set(request.validTargetIds);
      for (const tid of ids) {
        if (!validSet.has(tid)) return fail('INVALID_TARGET', '存在不合法的目标');
      }
      return ok();
    }

    case 'choose_option': {
      if (response.kind !== 'choose_option') return fail('KIND_MISMATCH', '类型不匹配');
      const opt = request.options.find(
        (o) => o.id === response.optionId && !o.disabled
      );
      if (!opt) return fail('INVALID_OPTION', '无效选项');
      return ok();
    }

    case 'card_picker': {
      if (response.kind !== 'card_picker') return fail('KIND_MISMATCH', '类型不匹配');
      const ids = response.selectedPickIds ?? [];
      if (!hasUniqueIds(ids)) return fail('DUPLICATE_PICKS', '不能重复选择同一项');
      if (ids.length < request.minSelect || ids.length > request.maxSelect) {
        return fail(
          'INVALID_PICK_COUNT',
          `请选择 ${request.minSelect}~${request.maxSelect} 张牌`
        );
      }
      const itemMap = new Map<string, CardPickerItem>();
      for (const sec of request.sections) {
        for (const item of sec.items) {
          itemMap.set(item.pickId, item);
        }
      }
      const seenSuits = new Set<string>();
      for (const pid of ids) {
        const item = itemMap.get(pid);
        if (!item || item.disabled) {
          return fail('INVALID_PICK', '包含不可选择的项');
        }
        if (request.distinctSuits && item.faceUp && item.card) {
          if (seenSuits.has(item.card.suit)) {
            return fail('DISTINCT_SUITS_REQUIRED', '所选卡牌花色必须互不相同');
          }
          seenSuits.add(item.card.suit);
        }
      }
      return ok();
    }

    case 'choose_general': {
      if (response.kind !== 'choose_general') return fail('KIND_MISMATCH', '类型不匹配');
      if (!request.candidateGeneralIds.includes(response.generalId)) {
        return fail('INVALID_GENERAL', '该武将不在候选列表中');
      }
      const hasNonTakenOption = request.candidateGeneralIds.some(
        (id) => !request.alreadyPickedByOthers?.includes(id)
      );
      if (
        !state.roomConfig.allowGeneralDuplicates &&
        hasNonTakenOption &&
        request.alreadyPickedByOthers?.includes(response.generalId)
      ) {
        return fail('GENERAL_TAKEN', '该武将已被其他玩家选择');
      }
      return ok();
    }

    case 'mulligan': {
      if (response.kind !== 'mulligan') return fail('KIND_MISMATCH', '类型不匹配');
      if (typeof response.redraw !== 'boolean') {
        return fail('INVALID_MULLIGAN', '无效手气卡选择');
      }
      if (response.redraw && request.remainingCount <= 0) {
        return fail('NO_MULLIGANS_LEFT', '已无可用手气卡');
      }
      return ok();
    }
  }
}

export interface VirtualCardBuildResult {
  name: CardName;
  element?: DamageElement;
  sourceCards: CardInstance[];
}
