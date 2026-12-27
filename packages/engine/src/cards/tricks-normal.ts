import {
  formatRank,
  getCardDisplayName,
  SUIT_SYMBOL,
  type CardInstance,
  type VirtualCard,
} from '@sgs/shared';
import {
  getPlayerAllCards,
  type CardUseContext,
  type PlayerState,
} from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import { askCardResponse } from '../actions/card-response.js';
import { dealDamage } from '../actions/damage.js';
import { recoverHp } from '../actions/hp.js';
import { drawCards, moveCards } from '../actions/card-move.js';
import { askNullification } from '../actions/nullification.js';
import {
  askCardPicker,
  askChooseCards,
  askChooseTarget,
  askProcessingCardPicker,
} from '../skills/helpers.js';
import { useCard } from '../actions/card-use.js';
import type { PlayableSpec } from './basic.js';

function hasAnyAreaCard(player: PlayerState): boolean {
  return getPlayerAllCards(player, true).length > 0;
}

export function getNormalTrickPlayableSpec(
  engine: GameEngine,
  player: PlayerState,
  virtualCard: VirtualCard
): PlayableSpec {
  const { state, modifiers, seats } = engine;
  const extraTargets = modifiers.getExtraCardTargets(state, player, virtualCard);
  const others = seats.getClockwiseOrder(state, player.playerId, false);
  const allAlive = seats.getClockwiseOrder(state, player.playerId, true);

  switch (virtualCard.name) {
    case 'guohe_chaiqiao': {
      const valid = others.filter(
        (t) => hasAnyAreaCard(t) && modifiers.canTarget(state, player, virtualCard, t)
      );
      return {
        playable: valid.length > 0,
        needsTarget: true,
        minTargets: 1,
        maxTargets: Math.min(1 + extraTargets, valid.length),
        validTargetIds: valid.map((t) => t.playerId),
      };
    }

    case 'shunshou_qianyang': {
      const unlimited = modifiers.hasUnlimitedDistance(state, player, virtualCard);
      const valid = others.filter((t) => {
        if (!hasAnyAreaCard(t)) return false;
        if (!modifiers.canTarget(state, player, virtualCard, t)) return false;
        if (
          unlimited ||
          modifiers.hasUnlimitedDistance(state, player, virtualCard, t)
        ) {
          return true;
        }
        return seats.getDistance(state, modifiers, player.playerId, t.playerId) <= 1;
      });
      return {
        playable: valid.length > 0,
        needsTarget: true,
        minTargets: 1,
        maxTargets: Math.min(1 + extraTargets, valid.length),
        validTargetIds: valid.map((t) => t.playerId),
      };
    }

    case 'wuzhong_shengyou':
      return {
        playable: true,
        needsTarget: false,
        minTargets: 0,
        maxTargets: 0,
        validTargetIds: [player.playerId],
      };

    case 'juedou': {
      const valid = others.filter((t) =>
        modifiers.canTarget(state, player, virtualCard, t)
      );
      return {
        playable: valid.length > 0,
        needsTarget: true,
        minTargets: 1,
        maxTargets: Math.min(1 + extraTargets, valid.length),
        validTargetIds: valid.map((t) => t.playerId),
      };
    }

    case 'jiedao_sharen': {
      const valid = others.filter((t) => {
        if (!t.equips.weapon) return false;
        if (!modifiers.canTarget(state, player, virtualCard, t)) return false;
        // Must have at least 1 alive player inside `t`'s attack range
        return allAlive.some(
          (victim) =>
            victim.playerId !== t.playerId &&
            seats.isInAttackRange(state, modifiers, t.playerId, victim.playerId)
        );
      });
      return {
        playable: valid.length > 0,
        needsTarget: true,
        minTargets: 1,
        maxTargets: 1,
        validTargetIds: valid.map((t) => t.playerId),
      };
    }

    case 'nanman_ruqin':
    case 'wanjian_qifa': {
      const valid = others.filter((t) =>
        modifiers.canTarget(state, player, virtualCard, t)
      );
      return {
        playable: valid.length > 0,
        needsTarget: false,
        minTargets: 0,
        maxTargets: 0,
        validTargetIds: valid.map((t) => t.playerId),
      };
    }

    case 'taoyuan_jieyi':
    case 'wugu_fengdeng': {
      const valid = allAlive.filter((t) =>
        modifiers.canTarget(state, player, virtualCard, t)
      );
      return {
        playable: valid.length > 0,
        needsTarget: false,
        minTargets: 0,
        maxTargets: 0,
        validTargetIds: valid.map((t) => t.playerId),
      };
    }

    case 'huogong': {
      const valid = allAlive.filter(
        (t) => t.hand.length > 0 && modifiers.canTarget(state, player, virtualCard, t)
      );
      return {
        playable: valid.length > 0,
        needsTarget: true,
        minTargets: 1,
        maxTargets: Math.min(1 + extraTargets, valid.length),
        validTargetIds: valid.map((t) => t.playerId),
      };
    }

    case 'tiesuo_lianhuan': {
      const valid = allAlive.filter((t) =>
        modifiers.canTarget(state, player, virtualCard, t)
      );
      return {
        playable: true,
        needsTarget: true,
        minTargets: 1,
        maxTargets: Math.min(2 + extraTargets, valid.length),
        validTargetIds: valid.map((t) => t.playerId),
        canRecast: true,
      };
    }

    case 'wuxie_keji':
    default:
      return {
        playable: false,
        needsTarget: false,
        minTargets: 0,
        maxTargets: 0,
        validTargetIds: [],
      };
  }
}

/**
 * Resolves a normal trick across all its targets (handling Wugu shared pool,
 * Jiedao sub-target selection, per-target nullification, and effects).
 */
export async function resolveNormalTrick(
  engine: GameEngine,
  user: PlayerState,
  targets: PlayerState[],
  useCtx: CardUseContext
): Promise<void> {
  const { state, seats, modifiers } = engine;
  const trickName = useCtx.virtualCard.name;
  const trickLabel = getCardDisplayName(trickName);

  // Special pre-step for 五谷丰登: reveal N cards into processing BEFORE nullification
  let wuguPool: CardInstance[] = [];
  if (trickName === 'wugu_fengdeng') {
    const aliveTargets = targets.filter((t) => t.alive);
    const revealed = engine.pile.draw(state, aliveTargets.length, 'top');
    wuguPool = [...revealed];
    for (const card of revealed) {
      state.processingCards.push({
        card,
        labelZh: '五谷丰登',
      });
    }
    engine.log(
      `【五谷丰登】亮出 ${revealed.map((c) => `${SUIT_SYMBOL[c.suit]}${formatRank(c.rank)}${getCardDisplayName(c.name, c.element)}`).join('、')}。`,
      'action'
    );
    engine.notifyStateChange();
  }

  // Special pre-step for 借刀杀人: choose slash target B before nullification
  if (trickName === 'jiedao_sharen' && targets[0]) {
    const weaponHolder = targets[0];
    const validSlashTargets = seats
      .getClockwiseOrder(state, weaponHolder.playerId, false)
      .filter((victim) =>
        seats.isInAttackRange(
          state,
          modifiers,
          weaponHolder.playerId,
          victim.playerId
        )
      );
    if (validSlashTargets.length === 0) return;

    let slashTarget: PlayerState | undefined;
    if (validSlashTargets.length === 1) {
      slashTarget = validSlashTargets[0];
    } else {
      const chosen = await askChooseTarget(engine, user, {
        reason: 'jiedao_slash_target',
        promptText: `请为 ${engine.getPlayerDisplayName(weaponHolder)} 指定【借刀杀人】出【杀】的目标`,
        validTargets: validSlashTargets,
        minTargets: 1,
        maxTargets: 1,
        cancellable: false,
      });
      slashTarget = chosen[0] ?? validSlashTargets[0];
    }
    useCtx.extraData['jiedaoSlashTargetId'] = slashTarget.playerId;
    engine.log(
      `${engine.getPlayerDisplayName(user)} 指定 ${engine.getPlayerDisplayName(weaponHolder)} 对 ${engine.getPlayerDisplayName(slashTarget)} 出【杀】。`,
      'action'
    );
  }

  try {
    for (const target of targets) {
      if (state.victory || state.aborted) break;
      if (!target.alive) continue;
      if (useCtx.nullifiedTargets.has(target.playerId)) {
        engine.log(
          `【${trickLabel}】对 ${engine.getPlayerDisplayName(target)} 无效。`,
          'action'
        );
        continue;
      }

      // Skip nullification prompt on full-HP target of 桃园结义 (no effect)
      if (trickName === 'taoyuan_jieyi' && target.hp >= target.maxHp) {
        continue;
      }

      // Recursive 无懈可击 check for this target
      const nullified = await askNullification(engine, {
        trickName,
        trickCard: useCtx.virtualCard,
        sourcePlayerId: user.playerId,
        targetPlayerId: target.playerId,
        targetDescriptionZh: `对 ${engine.getPlayerDisplayName(target)} 的【${trickLabel}】`,
      });
      if (nullified) {
        engine.log(
          `对 ${engine.getPlayerDisplayName(target)} 的【${trickLabel}】被【无懈可击】抵消！`,
          'action'
        );
        continue;
      }

      if (!target.alive || state.victory || state.aborted) continue;

      switch (trickName) {
        case 'guohe_chaiqiao': {
          if (!hasAnyAreaCard(target)) break;
          const picks = await askCardPicker(engine, user, {
            reason: 'dismantle',
            titleZh: '过河拆桥',
            promptText: `请选择弃置 ${engine.getPlayerDisplayName(target)} 的一张牌`,
            target,
            zones: ['hand', 'equip', 'judge'],
            minSelect: 1,
            maxSelect: 1,
            cancellable: false,
          });
          const pick = picks[0];
          if (pick) {
            await moveCards(engine, [
              {
                card: pick.card,
                fromPlayerId: target.playerId,
                fromZone: pick.zone,
                toZone: 'discard_pile',
                reason: 'guohe_chaiqiao',
              },
            ]);
            engine.emitFx({
              type: 'discard_cards',
              playerId: target.playerId,
              cards: [{ ...pick.card }],
            });
            engine.log(
              `${engine.getPlayerDisplayName(user)} 弃置了 ${engine.getPlayerDisplayName(target)} 的【${getCardDisplayName(pick.card.name, pick.card.element)}】。`,
              'action'
            );
          }
          break;
        }

        case 'shunshou_qianyang': {
          if (!hasAnyAreaCard(target)) break;
          const picks = await askCardPicker(engine, user, {
            reason: 'snatch',
            titleZh: '顺手牵羊',
            promptText: `请选择获得 ${engine.getPlayerDisplayName(target)} 的一张牌`,
            target,
            zones: ['hand', 'equip', 'judge'],
            minSelect: 1,
            maxSelect: 1,
            cancellable: false,
          });
          const pick = picks[0];
          if (pick) {
            await moveCards(engine, [
              {
                card: pick.card,
                fromPlayerId: target.playerId,
                fromZone: pick.zone,
                toPlayerId: user.playerId,
                toZone: 'hand',
                reason: 'shunshou_qianyang',
              },
            ]);
            engine.log(
              `${engine.getPlayerDisplayName(user)} 获得了 ${engine.getPlayerDisplayName(target)} 的一张牌。`,
              'action'
            );
          }
          break;
        }

        case 'wuzhong_shengyou': {
          await drawCards(engine, target, 2, { reason: 'wuzhong_shengyou' });
          break;
        }

        case 'juedou': {
          let currentResponder = target;
          let currentAsker = user;

          while (
            currentResponder.alive &&
            currentAsker.alive &&
            !state.victory &&
            !state.aborted
          ) {
            const needed = modifiers.getRequiredJuedouShaCount(
              state,
              currentAsker,
              currentResponder
            );
            let playedCount = 0;
            while (
              playedCount < needed &&
              currentResponder.alive &&
              !state.victory &&
              !state.aborted
            ) {
              const rem = needed - playedCount;
              const resp = await askCardResponse(engine, currentResponder, {
                usage: 'play',
                reason: 'sha',
                requiredCardNames: ['sha'],
                promptText:
                  needed > 1
                    ? `【决斗】请打出一张【杀】（还需 ${rem} 张），否则受到 ${engine.getPlayerDisplayName(currentAsker)} 造成的 1 点伤害。`
                    : `【决斗】请打出一张【杀】，否则受到 ${engine.getPlayerDisplayName(currentAsker)} 造成的 1 点伤害。`,
                cancellable: true,
                sourcePlayerId: currentAsker.playerId,
                targetPlayerId: currentResponder.playerId,
                cardName: 'juedou',
                needCount: rem,
              });
              if (!resp) break;
              playedCount += 1;
            }

            if (playedCount < needed) {
              await dealDamage(engine, {
                source: currentAsker,
                target: currentResponder,
                amount: 1,
                element: 'normal',
                virtualCard: useCtx.virtualCard,
                useCtx,
              });
              break;
            }

            // Swap roles
            const tmp = currentResponder;
            currentResponder = currentAsker;
            currentAsker = tmp;
          }
          break;
        }

        case 'jiedao_sharen': {
          const slashTargetId = useCtx.extraData['jiedaoSlashTargetId'] as
            | string
            | undefined;
          const slashTarget = slashTargetId
            ? state.playerMap.get(slashTargetId)
            : undefined;

          let usedSlash = false;
          if (slashTarget && slashTarget.alive) {
            const resp = await askCardResponse(engine, target, {
              usage: 'use',
              reason: 'sha',
              requiredCardNames: ['sha'],
              keepInProcessing: true,
              skipOnUsed: true,
              promptText: `【借刀杀人】请对 ${engine.getPlayerDisplayName(slashTarget)} 使用一张【杀】，否则将你的武器交给 ${engine.getPlayerDisplayName(user)}。`,
              cancellable: true,
              sourcePlayerId: user.playerId,
              targetPlayerId: slashTarget.playerId,
              cardName: 'jiedao_sharen',
            });

            if (resp) {
              usedSlash = true;
              await useCard(
                engine,
                target,
                resp.virtualCard,
                [slashTarget.playerId],
                {
                  ignoreSlashLimit: true,
                  ignoreDistance: true,
                  alreadyInProcessing: true,
                  viewAsSkill: resp.usedSkill,
                }
              );
            }
          }

          if (!usedSlash && target.alive && target.equips.weapon && user.alive) {
            const weapon = target.equips.weapon;
            await moveCards(engine, [
              {
                card: weapon,
                fromPlayerId: target.playerId,
                fromZone: 'equip',
                toPlayerId: user.playerId,
                toZone: 'hand',
                reason: 'jiedao_sharen',
              },
            ]);
            engine.log(
              `${engine.getPlayerDisplayName(target)} 未出【杀】，将武器【${getCardDisplayName(weapon.name)}】交给了 ${engine.getPlayerDisplayName(user)}。`,
              'action'
            );
          }
          break;
        }

        case 'nanman_ruqin': {
          const resp = await askCardResponse(engine, target, {
            usage: 'play',
            reason: 'sha',
            requiredCardNames: ['sha'],
            promptText: '【南蛮入侵】请打出一张【杀】，否则受到 1 点伤害。',
            cancellable: true,
            sourcePlayerId: user.playerId,
            targetPlayerId: target.playerId,
            cardName: 'nanman_ruqin',
          });
          if (!resp) {
            await dealDamage(engine, {
              source: user,
              target,
              amount: 1,
              element: 'normal',
              virtualCard: useCtx.virtualCard,
              useCtx,
            });
          }
          break;
        }

        case 'wanjian_qifa': {
          const resp = await askCardResponse(engine, target, {
            usage: 'play',
            reason: 'shan',
            requiredCardNames: ['shan'],
            promptText: '【万箭齐发】请打出一张【闪】，否则受到 1 点伤害。',
            cancellable: true,
            sourcePlayerId: user.playerId,
            targetPlayerId: target.playerId,
            cardName: 'wanjian_qifa',
          });
          if (!resp) {
            await dealDamage(engine, {
              source: user,
              target,
              amount: 1,
              element: 'normal',
              virtualCard: useCtx.virtualCard,
              useCtx,
            });
          }
          break;
        }

        case 'taoyuan_jieyi': {
          if (target.hp < target.maxHp) {
            await recoverHp(engine, target, 1, user);
          }
          break;
        }

        case 'wugu_fengdeng': {
          if (wuguPool.length === 0) break;
          const chosen = await askProcessingCardPicker(engine, target, {
            reason: 'wugu',
            titleZh: '五谷丰登',
            promptText: '请从【五谷丰登】亮出的牌中挑选一张获得',
            cards: wuguPool,
            minSelect: 1,
            maxSelect: 1,
            cancellable: false,
          });
          const picked = chosen[0] ?? wuguPool[0];
          if (picked) {
            wuguPool = wuguPool.filter((c) => c.id !== picked.id);
            await moveCards(engine, [
              {
                card: picked,
                fromZone: 'processing',
                toPlayerId: target.playerId,
                toZone: 'hand',
                reason: 'wugu_fengdeng',
              },
            ]);
            engine.log(
              `${engine.getPlayerDisplayName(target)} 从【五谷丰登】获得了【${getCardDisplayName(picked.name, picked.element)}】。`,
              'action'
            );
          }
          break;
        }

        case 'huogong': {
          if (target.hand.length === 0) break;
          const shownList = await askChooseCards(engine, target, {
            reason: 'show_card',
            promptText: '【火攻】请展示一张手牌',
            minCount: 1,
            maxCount: 1,
            validCards: target.hand,
            zones: ['hand'],
            cancellable: false,
          });
          const shown = shownList[0] ?? target.hand[0];
          if (!shown) break;

          engine.log(
            `${engine.getPlayerDisplayName(target)} 展示了 ${SUIT_SYMBOL[shown.suit]}${formatRank(shown.rank)} 【${getCardDisplayName(shown.name, shown.element)}】。`,
            'action'
          );

          if (!user.alive) break;
          const discardResp = await askCardResponse(engine, user, {
            usage: 'play',
            reason: 'huogong_discard',
            requiredSuits: [shown.suit],
            promptText: `【火攻】是否弃置一张 ${SUIT_SYMBOL[shown.suit]} 手牌，对 ${engine.getPlayerDisplayName(target)} 造成 1 点火焰伤害？`,
            cancellable: true,
            sourcePlayerId: user.playerId,
            targetPlayerId: target.playerId,
            cardName: 'huogong',
          });

          if (discardResp) {
            await dealDamage(engine, {
              source: user,
              target,
              amount: 1,
              element: 'fire',
              virtualCard: useCtx.virtualCard,
              useCtx,
            });
          }
          break;
        }

        case 'tiesuo_lianhuan': {
          target.chained = !target.chained;
          engine.emitFx({
            type: 'chain_toggle',
            playerId: target.playerId,
            chained: target.chained,
          });
          engine.log(
            `${engine.getPlayerDisplayName(target)} ${target.chained ? '横置（连环状态）' : '重置（解除连环）'}。`,
            'action'
          );
          engine.notifyStateChange();
          break;
        }

        default:
          break;
      }
    }
  } finally {
    // Discard any unpicked 五谷丰登 cards remaining in processing
    if (wuguPool.length > 0) {
      const cleanup = wuguPool
        .filter((c) => state.processingCards.some((e) => e.card.id === c.id))
        .map((card) => ({
          card,
          fromZone: 'processing' as const,
          toZone: 'discard_pile' as const,
          reason: 'wugu_cleanup',
        }));
      if (cleanup.length > 0) {
        await moveCards(engine, cleanup, { skipEvent: true });
      }
    }
  }
}
