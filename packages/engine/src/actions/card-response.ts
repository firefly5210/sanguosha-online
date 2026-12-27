import {
  getCardDisplayName,
  getSuitColor,
  type CardInstance,
  type CardName,
  type Suit,
  type UsableSkillOption,
  type UseOrPlayCardReason,
  type UseOrPlayCardRequest,
  type VirtualCard,
} from '@sgs/shared';
import {
  findCardOnPlayer,
  type PlayerState,
} from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import { nextRequestId } from '../core/InteractionPort.js';
import {
  getPlayerEquipSkills,
  getPlayerGeneralSkills,
} from '../skills/registry.js';
import type { SkillDef, ViewAsResponseContext } from '../skills/types.js';
import { moveCards, type CardMoveSpec } from './card-move.js';
import { runJudge } from './judge.js';

export interface AskCardResponseOptions {
  usage: 'use' | 'play';
  reason: UseOrPlayCardReason;
  requiredCardNames?: CardName[];
  requiredSuits?: Suit[];
  /** Suits forbidden from being used (e.g. 谋黄忠 烈弓 forbidding recorded suits for 闪). */
  forbiddenSuits?: Set<Suit>;
  /** Allow selecting equipped cards as direct physical cards (e.g. 鬼才 / 铁骑 discard). */
  allowEquipCards?: boolean;
  /** Ignore player's armor (e.g. 青釭剑 prevents 八卦阵). */
  ignoreArmor?: boolean;
  /** Leave played card(s) in `processing` zone instead of moving to discard (used by 鬼才/青龙刀/借刀). */
  keepInProcessing?: boolean;
  /** Skip running ViewAs `onUsed` inside `askCardResponse` because caller will pass card to `useCard`. */
  skipOnUsed?: boolean;
  /** Allow fast-skipping when the player has zero matching cards/skills (e.g. optional follow-up like 青龙偃月刀). */
  allowFastSkip?: boolean;
  promptText: string;
  cancellable?: boolean;
  sourcePlayerId?: string;
  targetPlayerId?: string;
  cardName?: CardName;
  damageAmount?: number;
  judgeCard?: CardInstance;
  needCount?: number;
}

export interface CardResponseResult {
  virtualCard: VirtualCard;
  sourceCards: CardInstance[];
  skillId?: string;
  usedSkill?: SkillDef;
  usedBagua?: boolean;
  extraHeal?: number;
  extraData?: Record<string, unknown>;
}

/**
 * Collects all physical card IDs and ViewAs skill options `player` can legally use
 * to satisfy a `use_or_play_card` request.
 */
export function getAvailableResponseOptions(
  engine: GameEngine,
  player: PlayerState,
  opts: {
    usage: 'use' | 'play';
    reason: UseOrPlayCardReason;
    requiredCardNames?: CardName[];
    requiredSuits?: Suit[];
    forbiddenSuits?: Set<Suit>;
    allowEquipCards?: boolean;
    sourcePlayerId?: string;
    targetPlayerId?: string;
  }
): {
  validCardIds: string[];
  usableViewAsSkills: UsableSkillOption[];
  viewAsSkillMap: Map<string, SkillDef>;
} {
  const { state, modifiers } = engine;
  const handBlocked = modifiers.cannotUseOrPlayHand(state, player);
  const validCardIds: string[] = [];

  const checkCard = (card: CardInstance): boolean => {
    if (opts.requiredCardNames && opts.requiredCardNames.length > 0) {
      if (!opts.requiredCardNames.includes(card.name)) return false;
    }
    if (opts.requiredSuits && opts.requiredSuits.length > 0) {
      if (!opts.requiredSuits.includes(card.suit)) return false;
    }
    if (opts.forbiddenSuits && opts.forbiddenSuits.has(card.suit)) {
      return false;
    }
    return true;
  };

  if (!handBlocked) {
    for (const c of player.hand) {
      if (checkCard(c)) {
        validCardIds.push(c.id);
      }
    }
  }

  if (opts.allowEquipCards) {
    const equips = [
      player.equips.weapon,
      player.equips.armor,
      player.equips.plusHorse,
      player.equips.minusHorse,
    ];
    for (const eq of equips) {
      if (eq && checkCard(eq)) {
        validCardIds.push(eq.id);
      }
    }
  }

  const usableViewAsSkills: UsableSkillOption[] = [];
  const viewAsSkillMap = new Map<string, SkillDef>();
  const sealed = modifiers.isNonLockedSkillsDisabled(state, player);

  const reqCtx: ViewAsResponseContext = {
    usage: opts.usage,
    reason: opts.reason,
    requiredCardNames: opts.requiredCardNames,
    requiredSuits: opts.requiredSuits,
    sourcePlayerId: opts.sourcePlayerId,
    targetPlayerId: opts.targetPlayerId,
    forbiddenSuits: opts.forbiddenSuits,
  };

  const inspectSkill = (skill: SkillDef, isGeneral: boolean): void => {
    if (!skill.viewAs?.getResponseOptions) return;
    if (isGeneral && !skill.locked && sealed) return;

    const options = skill.viewAs.getResponseOptions(
      { engine, state, owner: player, skillId: skill.id },
      reqCtx
    );
    for (const opt of options) {
      // Filter out hand cards if hand use/play is blocked (界关羽 义绝)
      let filteredValidIds = opt.validCardIds;
      if (handBlocked) {
        const handIds = new Set(player.hand.map((c) => c.id));
        filteredValidIds = filteredValidIds.filter((id) => !handIds.has(id));
      }
      // Filter forbidden suits (谋黄忠 烈弓) when single-suit conversion
      if (opts.forbiddenSuits && opts.forbiddenSuits.size > 0) {
        filteredValidIds = filteredValidIds.filter((id) => {
          const found = findCardOnPlayer(player, id);
          return found ? !opts.forbiddenSuits!.has(found.card.suit) : false;
        });
      }
      if (filteredValidIds.length >= opt.minCards) {
        usableViewAsSkills.push({
          ...opt,
          validCardIds: filteredValidIds,
        });
        viewAsSkillMap.set(skill.id, skill);
      }
    }
  };

  for (const s of getPlayerGeneralSkills(player)) {
    inspectSkill(s, true);
  }
  for (const { skill } of getPlayerEquipSkills(player)) {
    inspectSkill(skill, false);
  }

  return { validCardIds, usableViewAsSkills, viewAsSkillMap };
}

const BLUFFABLE_RESPONSE_REASONS = new Set<UseOrPlayCardReason>([
  'shan',
  'sha',
  'nullification',
  'peach_save',
]);

/**
 * Prompts `player` to use or play a card matching `opts`.
 * Automatically handles:
 * - 八卦阵 (Bagua Zhen) judge before manual 闪 prompt
 * - Anti-information-leak prompts for human players on bluffable reasons (shan/sha/nullification/peach_save)
 *   so opponents cannot instantly deduce an empty response hand
 * - ViewAs skills (龙胆 / 武圣 / 龙魂 / 丈八蛇矛)
 * - Moving cards into processing, firing `card_responded`, and discarding afterwards.
 */
export async function askCardResponse(
  engine: GameEngine,
  player: PlayerState,
  opts: AskCardResponseOptions
): Promise<CardResponseResult | null> {
  const { state } = engine;
  if (!player.alive || state.victory || state.aborted) return null;

  // 1. 八卦阵 check when needing 闪 (and armor not ignored)
  if (
    opts.reason === 'shan' &&
    player.equips.armor?.name === 'bagua_zhen' &&
    !opts.ignoreArmor
  ) {
    const useBagua = await engine.promptYesNo(
      player.playerId,
      'bagua_zhen',
      '是否发动【八卦阵】进行判定（判定为红色视为使用/打出【闪】）？',
      '八卦阵'
    );
    if (useBagua) {
      engine.emitFx({
        type: 'skill_trigger',
        playerId: player.playerId,
        generalId: player.generalId ?? 'blank',
        skillId: 'bagua_zhen',
        skillNameZh: '八卦阵',
      });
      const judgeRes = await runJudge(
        engine,
        player,
        'bagua_zhen',
        (c) => getSuitColor(c.suit) === 'red',
        '八卦阵'
      );
      if (judgeRes?.success) {
        const virtualCard: VirtualCard = {
          name: 'shan',
          suit: 'none',
          color: 'none',
          sourceCards: [],
          skillId: 'bagua_zhen',
        };
        engine.log(
          `${engine.getPlayerDisplayName(player)} 发动【八卦阵】判定成功，视为${opts.usage === 'use' ? '使用' : '打出'}了一张【闪】。`,
          'skill'
        );
        await engine.events.emit(engine, 'card_responded', {
          player,
          virtualCard,
          reason: opts.reason,
          usage: opts.usage,
          sourcePlayerId: opts.sourcePlayerId,
          targetPlayerId: opts.targetPlayerId,
        });
        return {
          virtualCard,
          sourceCards: [],
          skillId: 'bagua_zhen',
          usedBagua: true,
        };
      }
    }
  }

  // 2. Gather valid physical cards & ViewAs skill options
  const { validCardIds, usableViewAsSkills, viewAsSkillMap } =
    getAvailableResponseOptions(engine, player, opts);

  if (validCardIds.length === 0 && usableViewAsSkills.length === 0) {
    const keepPromptToHideHand =
      !opts.allowFastSkip &&
      !player.isAi &&
      !player.trustee &&
      BLUFFABLE_RESPONSE_REASONS.has(opts.reason);
    if (!keepPromptToHideHand) {
      return null;
    }
  }

  const request: UseOrPlayCardRequest = {
    kind: 'use_or_play_card',
    requestId: nextRequestId(state),
    playerId: player.playerId,
    timeoutMs: engine.getPromptTimeoutMs(),
    promptText: opts.promptText,
    cancellable: opts.cancellable ?? true,
    usage: opts.usage,
    reason: opts.reason,
    requiredCardNames: opts.requiredCardNames,
    requiredSuits: opts.requiredSuits,
    validCardIds,
    usableViewAsSkills,
    context: {
      sourcePlayerId: opts.sourcePlayerId,
      targetPlayerId: opts.targetPlayerId,
      cardName: opts.cardName,
      damageAmount: opts.damageAmount,
      judgeCard: opts.judgeCard,
      needCount: opts.needCount,
    },
  };

  const response = await engine.ask(player.playerId, request);
  if (response.cancelled) return null;

  let virtualCard: VirtualCard | null = null;
  let sourceCards: CardInstance[] = [];
  let usedSkill: SkillDef | undefined;

  if (response.skillId) {
    usedSkill = viewAsSkillMap.get(response.skillId);
    if (!usedSkill?.viewAs) return null;
    const ids = response.selectedCardIds ?? [];
    for (const id of ids) {
      const found = findCardOnPlayer(player, id);
      if (found) sourceCards.push(found.card);
    }
    if (sourceCards.length !== ids.length) return null;
    virtualCard = usedSkill.viewAs.buildVirtualCard(
      { engine, state, owner: player, skillId: usedSkill.id },
      sourceCards,
      response.viewAsCardName
    );
    if (!virtualCard) return null;
  } else if (response.cardId) {
    const found = findCardOnPlayer(player, response.cardId);
    if (!found) return null;
    sourceCards = [found.card];
    virtualCard = {
      name: found.card.name,
      element: found.card.element,
      suit: found.card.suit,
      color: getSuitColor(found.card.suit),
      rank: found.card.rank,
      sourceCards: [found.card],
    };
  }

  if (!virtualCard) return null;

  // Move physical cards to processing
  const moveSpecs: CardMoveSpec[] = [];
  for (const card of sourceCards) {
    const found = findCardOnPlayer(player, card.id);
    if (!found) continue;
    moveSpecs.push({
      card,
      fromPlayerId: player.playerId,
      fromZone: found.zone,
      toZone: 'processing',
      processingMeta: {
        virtualName: virtualCard.name,
        virtualElement: virtualCard.element,
        fromPlayerId: player.playerId,
        toPlayerIds: opts.targetPlayerId ? [opts.targetPlayerId] : undefined,
        labelZh: getCardDisplayName(virtualCard.name, virtualCard.element),
      },
      reason: `response_${opts.reason}`,
    });
  }

  if (moveSpecs.length > 0) {
    await moveCards(engine, moveSpecs);
  }

  if (sourceCards[0] && !opts.skipOnUsed) {
    engine.emitFx({
      type: 'card_use',
      playerId: player.playerId,
      card: { ...sourceCards[0] },
      virtualName: virtualCard.name,
      virtualElement: virtualCard.element,
      targetIds: opts.targetPlayerId ? [opts.targetPlayerId] : [],
      skillId: virtualCard.skillId,
    });
    if (player.isAi || player.trustee) {
      await engine.pace(650, 'card_response');
    }
  }

  const result: CardResponseResult = {
    virtualCard,
    sourceCards,
    skillId: virtualCard.skillId,
    usedSkill,
    extraHeal: 0,
    extraData: {},
  };

  // Run ViewAs onUsed callback if defined (e.g. 神赵云 龙魂 2-card bonus)
  if (!opts.skipOnUsed && usedSkill?.viewAs?.onUsed) {
    const respCtx: ViewAsResponseContext = {
      usage: opts.usage,
      reason: opts.reason,
      requiredCardNames: opts.requiredCardNames,
      requiredSuits: opts.requiredSuits,
      sourcePlayerId: opts.sourcePlayerId,
      targetPlayerId: opts.targetPlayerId,
      forbiddenSuits: opts.forbiddenSuits,
    };
    await usedSkill.viewAs.onUsed(
      { engine, state, owner: player, skillId: usedSkill.id },
      { virtualCard, responseCtx: respCtx }
    );
    // Allow skill onUsed to pass extraHeal via virtualCard or turn/phase flag if needed;
    // we also check `state.turn.flags['__last_response_extra_heal']` for clean communication.
    if (typeof state.turn.flags['__last_response_extra_heal'] === 'number') {
      result.extraHeal = state.turn.flags['__last_response_extra_heal'] as number;
      delete state.turn.flags['__last_response_extra_heal'];
    }
  }

  // Emit `card_responded` (e.g. SP赵云 冲阵)
  await engine.events.emit(engine, 'card_responded', {
    player,
    virtualCard,
    reason: opts.reason,
    usage: opts.usage,
    sourcePlayerId: opts.sourcePlayerId,
    targetPlayerId: opts.targetPlayerId,
  });

  // Cleanup: move remaining sourceCards from processing -> discard_pile unless caller keeps them (鬼才)
  if (!opts.keepInProcessing) {
    const cleanupSpecs: CardMoveSpec[] = [];
    for (const card of sourceCards) {
      if (state.processingCards.some((e) => e.card.id === card.id)) {
        cleanupSpecs.push({
          card,
          fromZone: 'processing',
          toZone: 'discard_pile',
          reason: `response_cleanup_${opts.reason}`,
        });
      }
    }
    if (cleanupSpecs.length > 0) {
      await moveCards(engine, cleanupSpecs, { skipEvent: true });
    }
  }

  return result;
}
