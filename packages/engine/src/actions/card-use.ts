import {
  CARD_DEFS,
  getCardDisplayName,
  getSuitColor,
  type CardInstance,
  type PlayableCardOption,
  type UsableSkillOption,
  type VirtualCard,
} from '@sgs/shared';
import {
  createCardUseContext,
  findCardOnPlayer,
  type PlayerState,
} from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import {
  getPlayerEquipSkills,
  getPlayerGeneralSkills,
} from '../skills/registry.js';
import type { SkillDef } from '../skills/types.js';
import { getSkillUsedCount } from '../skills/helpers.js';
import { drawCards, moveCards, type CardMoveSpec } from './card-move.js';
import {
  getBasicPlayableSpec,
  resolveBasicCardTarget,
} from '../cards/basic.js';
import {
  getNormalTrickPlayableSpec,
  resolveNormalTrick,
} from '../cards/tricks-normal.js';
import { getDelayedTrickPlayableSpec } from '../cards/tricks-delayed.js';

export function cardToVirtualCard(card: CardInstance): VirtualCard {
  return {
    name: card.name,
    element: card.element,
    suit: card.suit,
    color: getSuitColor(card.suit),
    rank: card.rank,
    sourceCards: [card],
  };
}

/**
 * Computes all hand cards `player` can currently use or recast in their play phase.
 */
export function getPlayableCardOptions(
  engine: GameEngine,
  player: PlayerState
): PlayableCardOption[] {
  const { state, modifiers } = engine;
  if (!player.alive) return [];
  if (modifiers.cannotUseOrPlayHand(state, player)) {
    return [];
  }

  const options: PlayableCardOption[] = [];

  for (const card of player.hand) {
    const def = CARD_DEFS[card.name];
    const vcard = cardToVirtualCard(card);

    if (def.category === 'equip') {
      options.push({
        cardId: card.id,
        needsTarget: false,
        minTargets: 0,
        maxTargets: 0,
        validTargetIds: [player.playerId],
      });
      continue;
    }

    if (def.category === 'basic') {
      const spec = getBasicPlayableSpec(engine, player, vcard);
      if (spec.playable) {
        options.push({
          cardId: card.id,
          needsTarget: spec.needsTarget,
          minTargets: spec.minTargets,
          maxTargets: spec.maxTargets,
          validTargetIds: spec.validTargetIds,
        });
      }
      continue;
    }

    if (def.subType === 'normal_trick') {
      const spec = getNormalTrickPlayableSpec(engine, player, vcard);
      if (spec.playable || spec.canRecast) {
        options.push({
          cardId: card.id,
          needsTarget: spec.needsTarget,
          minTargets: spec.minTargets,
          maxTargets: spec.maxTargets,
          validTargetIds: spec.validTargetIds,
          canRecast: spec.canRecast,
        });
      }
      continue;
    }

    if (def.subType === 'delayed_trick') {
      const spec = getDelayedTrickPlayableSpec(engine, player, vcard);
      if (spec.playable) {
        options.push({
          cardId: card.id,
          needsTarget: spec.needsTarget,
          minTargets: spec.minTargets,
          maxTargets: spec.maxTargets,
          validTargetIds: spec.validTargetIds,
        });
      }
    }
  }

  return options;
}

/**
 * Computes all active and ViewAs skills `player` can use in their play phase.
 */
export function getUsablePlayPhaseSkills(
  engine: GameEngine,
  player: PlayerState
): { options: UsableSkillOption[]; skillMap: Map<string, SkillDef> } {
  const { state, modifiers } = engine;
  const options: UsableSkillOption[] = [];
  const skillMap = new Map<string, SkillDef>();
  if (!player.alive) return { options, skillMap };

  const sealed = modifiers.isNonLockedSkillsDisabled(state, player);
  const handBlocked = modifiers.cannotUseOrPlayHand(state, player);
  const handIds = new Set(player.hand.map((c) => c.id));

  const inspectSkill = (skill: SkillDef, isGeneral: boolean): void => {
    if (isGeneral && !skill.locked && sealed) return;
    const ctx = { engine, state, owner: player, skillId: skill.id };

    if (skill.active) {
      const maxUses = skill.active.maxUsesPerPhase ?? 1;
      if (getSkillUsedCount(player, skill.id) < maxUses) {
        const opt = skill.active.getOption(ctx);
        if (opt) {
          options.push(opt);
          skillMap.set(skill.id, skill);
        }
      }
    }

    if (skill.viewAs?.getPlayPhaseOptions) {
      const viewOpts = skill.viewAs.getPlayPhaseOptions(ctx);
      for (const opt of viewOpts) {
        let validCardIds = opt.validCardIds;
        if (handBlocked) {
          validCardIds = validCardIds.filter((id) => !handIds.has(id));
        }
        if (validCardIds.length >= opt.minCards) {
          options.push({ ...opt, validCardIds });
          skillMap.set(skill.id, skill);
        }
      }
    }
  };

  for (const s of getPlayerGeneralSkills(player)) {
    inspectSkill(s, true);
  }
  for (const { skill } of getPlayerEquipSkills(player)) {
    inspectSkill(skill, false);
  }

  return { options, skillMap };
}

/**
 * Recasts a recastable card (e.g. 铁索连环): moves directly to discardPile and draws 1 card.
 */
export async function recastCard(
  engine: GameEngine,
  user: PlayerState,
  card: CardInstance
): Promise<void> {
  if (!user.alive) return;
  await moveCards(engine, [
    {
      card,
      fromPlayerId: user.playerId,
      fromZone: 'hand',
      toZone: 'discard_pile',
      reason: 'recast',
    },
  ]);

  engine.emitFx({
    type: 'discard_cards',
    playerId: user.playerId,
    cards: [{ ...card }],
  });

  engine.log(
    `${engine.getPlayerDisplayName(user)} 重铸了【${getCardDisplayName(card.name, card.element)}】，摸一张牌。`,
    'action'
  );

  await drawCards(engine, user, 1, { reason: 'recast' });
}

export interface UseCardOptions {
  ignoreSlashLimit?: boolean;
  ignoreDistance?: boolean;
  alreadyInProcessing?: boolean;
  viewAsSkill?: SkillDef;
}

/**
 * Full Sanguosha card use pipeline:
 * 1. Resolve canonical target list (clockwise order).
 * 2. Consume slash limit & drunk bonus (for `sha`).
 * 3. Move physical sourceCards into `processing` zone & emit FX.
 * 4. Invoke ViewAs `onUsed` callback (if any) & emit `card_used`.
 * 5. Handle equips & delayed tricks placement directly, OR run
 *    `after_target_specified` -> `target_confirmed` -> resolve per target.
 * 6. Emit `card_use_end` (while cards are still in processing, for 许攸 恃才 & 谋黄忠 烈弓 cleanup).
 * 7. Move any remaining physical cards in processing to `discard_pile`.
 */
export async function useCard(
  engine: GameEngine,
  user: PlayerState,
  virtualCard: VirtualCard,
  rawTargetIds: string[] = [],
  options?: UseCardOptions
): Promise<void> {
  const { state, seats, modifiers } = engine;
  if (!user.alive || state.victory || state.aborted) return;

  const def = CARD_DEFS[virtualCard.name];

  // Resolve target players
  let targets: PlayerState[];
  if (
    def.category === 'equip' ||
    virtualCard.name === 'tao' ||
    virtualCard.name === 'jiu' ||
    virtualCard.name === 'wuzhong_shengyou' ||
    virtualCard.name === 'shandian'
  ) {
    targets = [user];
  } else if (
    virtualCard.name === 'nanman_ruqin' ||
    virtualCard.name === 'wanjian_qifa'
  ) {
    targets = seats
      .getClockwiseOrder(state, user.playerId, false)
      .filter((t) => modifiers.canTarget(state, user, virtualCard, t));
  } else if (
    virtualCard.name === 'taoyuan_jieyi' ||
    virtualCard.name === 'wugu_fengdeng'
  ) {
    targets = seats
      .getClockwiseOrder(state, user.playerId, true)
      .filter((t) => modifiers.canTarget(state, user, virtualCard, t));
  } else {
    // Explicit target list sorted clockwise from user
    const targetSet = new Set(rawTargetIds);
    targets = seats
      .getClockwiseOrder(state, user.playerId, true)
      .filter((p) => targetSet.has(p.playerId));
  }

  const targetIds = targets.map((t) => t.playerId);
  const useCtx = createCardUseContext(state, user.playerId, virtualCard, targetIds, {
    ignoreSlashLimit: options?.ignoreSlashLimit,
    ignoreDistance: options?.ignoreDistance,
  });

  // Track play-phase slash limit & consume drunk state on `sha`
  if (virtualCard.name === 'sha') {
    if (
      state.turn.activePlayerId === user.playerId &&
      state.turn.phase === 'play' &&
      !options?.ignoreSlashLimit &&
      !modifiers.bypassesSlashLimit(state, user, virtualCard)
    ) {
      state.turn.slashUsedCount += 1;
    }
    if (user.drunk) {
      user.drunk = false;
      useCtx.extraDamage += 1;
    }
  }

  // Move physical cards into processing (unless already moved by caller e.g. 借刀杀人/青龙刀)
  if (!options?.alreadyInProcessing && virtualCard.sourceCards.length > 0) {
    const specs: CardMoveSpec[] = [];
    for (const card of virtualCard.sourceCards) {
      const found = findCardOnPlayer(user, card.id);
      if (!found) continue;
      specs.push({
        card,
        fromPlayerId: user.playerId,
        fromZone: found.zone,
        toZone: 'processing',
        processingMeta: {
          virtualName: virtualCard.name,
          virtualElement: virtualCard.element,
          fromPlayerId: user.playerId,
          toPlayerIds: targetIds,
          labelZh: getCardDisplayName(virtualCard.name, virtualCard.element),
        },
        reason: `use_${virtualCard.name}`,
      });
    }
    if (specs.length > 0) {
      await moveCards(engine, specs);
    }
  }

  // Emit card_use & targeting line FX
  const displayName = getCardDisplayName(virtualCard.name, virtualCard.element);
  const repCard = virtualCard.sourceCards[0];
  if (repCard) {
    engine.emitFx({
      type: 'card_use',
      playerId: user.playerId,
      card: { ...repCard },
      virtualName: virtualCard.name,
      virtualElement: virtualCard.element,
      targetIds,
      skillId: virtualCard.skillId,
    });
  }

  const otherTargetIds = targetIds.filter((id) => id !== user.playerId);
  if (otherTargetIds.length > 0) {
    engine.emitFx({
      type: 'line_target',
      fromPlayerId: user.playerId,
      toPlayerIds: otherTargetIds,
      color:
        virtualCard.name === 'sha'
          ? 'red'
          : def.category === 'trick'
            ? 'gold'
            : 'blue',
      labelZh: displayName,
    });
  }

  const targetNames =
    otherTargetIds.length > 0
      ? ` 对 ${targets
          .filter((t) => t.playerId !== user.playerId)
          .map((t) => engine.getPlayerDisplayName(t))
          .join('、')}`
      : '';
  engine.log(
    `${engine.getPlayerDisplayName(user)}${targetNames} 使用了【${displayName}】。`,
    'action'
  );
  if (user.isAi || user.trustee) {
    await engine.pace(700, 'card_use');
  }

  // Run ViewAs skill onUsed hook (e.g. 神赵云 龙魂 2-card bonus)
  if (options?.viewAsSkill?.viewAs?.onUsed) {
    await options.viewAsSkill.viewAs.onUsed(
      { engine, state, owner: user, skillId: options.viewAsSkill.id },
      { virtualCard, useCtx }
    );
  }

  // Emit `card_used` (朱雀羽扇, 谋黄忠 烈弓 suit record, 留赞 奋音, SP赵云 冲阵)
  await engine.events.emit(engine, 'card_used', {
    player: user,
    virtualCard,
    targets,
    useCtx,
  });

  if (state.victory || state.aborted) return;

  // Handle Equip card placement
  if (def.category === 'equip') {
    const equipCard = virtualCard.sourceCards[0];
    if (equipCard && user.alive) {
      await moveCards(engine, [
        {
          card: equipCard,
          fromZone: 'processing',
          toPlayerId: user.playerId,
          toZone: 'equip',
          reason: 'equip',
        },
      ]);
    }
    await engine.events.emit(engine, 'card_use_end', {
      player: user,
      virtualCard,
      targets,
      useCtx,
    });
    if (user.isAi || user.trustee) {
      await engine.pace(450, 'equip_end');
    }
    return;
  }

  // Handle Delayed Trick placement into judgeZone
  if (def.subType === 'delayed_trick') {
    const destTarget = targets[0] ?? user;
    await engine.events.emit(engine, 'after_target_specified', {
      player: user,
      target: destTarget,
      virtualCard,
      useCtx,
    });
    await engine.events.emit(engine, 'target_confirmed', {
      player: user,
      target: destTarget,
      virtualCard,
      useCtx,
    });

    const delayedCard = virtualCard.sourceCards[0];
    if (delayedCard && destTarget.alive) {
      await moveCards(engine, [
        {
          card: delayedCard,
          fromZone: 'processing',
          toPlayerId: destTarget.playerId,
          toZone: 'judge',
          asJudgeName: virtualCard.name,
          judgeSourcePlayerId: user.playerId,
          reason: `place_${virtualCard.name}`,
        },
      ]);
    }

    await engine.events.emit(engine, 'card_use_end', {
      player: user,
      virtualCard,
      targets,
      useCtx,
    });
    if (user.isAi || user.trustee) {
      await engine.pace(450, 'equip_end');
    }
    return;
  }

  // Target-locking triggers: `after_target_specified` then `target_confirmed`
  for (const target of targets) {
    if (state.victory || state.aborted) break;
    if (!target.alive) continue;
    await engine.events.emit(engine, 'after_target_specified', {
      player: user,
      target,
      virtualCard,
      useCtx,
    });
  }

  for (const target of targets) {
    if (state.victory || state.aborted) break;
    if (!target.alive) continue;
    await engine.events.emit(engine, 'target_confirmed', {
      player: user,
      target,
      virtualCard,
      useCtx,
    });
  }

  // Resolve card effect
  if (!state.victory && !state.aborted) {
    if (def.category === 'basic') {
      for (const target of targets) {
        if (state.victory || state.aborted) break;
        if (!target.alive) continue;
        await resolveBasicCardTarget(engine, user, target, useCtx);
      }
    } else if (def.subType === 'normal_trick') {
      await resolveNormalTrick(engine, user, targets, useCtx);
    }
  }

  // Emit `card_use_end` BEFORE cleanup so 许攸 恃才 can place card on top of drawPile
  if (!state.victory && !state.aborted) {
    await engine.events.emit(engine, 'card_use_end', {
      player: user,
      virtualCard,
      targets,
      useCtx,
    });
  }

  // Move any remaining sourceCards from processing -> discard_pile
  const cleanupSpecs: CardMoveSpec[] = [];
  for (const card of useCtx.sourceCards) {
    if (state.processingCards.some((e) => e.card.id === card.id)) {
      cleanupSpecs.push({
        card,
        fromZone: 'processing',
        toZone: 'discard_pile',
        reason: `cleanup_${virtualCard.name}`,
      });
    }
  }
  if (cleanupSpecs.length > 0) {
    await moveCards(engine, cleanupSpecs, { skipEvent: true });
  }
  if (user.isAi || user.trustee) {
    await engine.pace(450, 'card_end');
  }
}
