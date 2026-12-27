import { getCardDisplayName, type VirtualCard } from '@sgs/shared';
import type { CardUseContext, PlayerState } from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import { askCardResponse } from '../actions/card-response.js';
import { dealDamage } from '../actions/damage.js';
import { recoverHp } from '../actions/hp.js';

export interface PlayableSpec {
  playable: boolean;
  needsTarget: boolean;
  minTargets: number;
  maxTargets: number;
  validTargetIds: string[];
  canRecast?: boolean;
}

export function getBasicPlayableSpec(
  engine: GameEngine,
  player: PlayerState,
  virtualCard: VirtualCard,
  options?: { ignoreSlashLimit?: boolean; ignoreDistance?: boolean }
): PlayableSpec {
  const { state, modifiers, seats } = engine;

  switch (virtualCard.name) {
    case 'sha': {
      const bypassLimit =
        Boolean(options?.ignoreSlashLimit) ||
        modifiers.bypassesSlashLimit(state, player, virtualCard);
      if (
        !bypassLimit &&
        state.turn.slashUsedCount >= modifiers.getSlashLimit(state, player)
      ) {
        return {
          playable: false,
          needsTarget: true,
          minTargets: 1,
          maxTargets: 1,
          validTargetIds: [],
        };
      }

      const unlimitedDist =
        Boolean(options?.ignoreDistance) ||
        modifiers.hasUnlimitedDistance(state, player, virtualCard);

      const validTargets = seats
        .getClockwiseOrder(state, player.playerId, false)
        .filter((target) => {
          if (!modifiers.canTarget(state, player, virtualCard, target)) {
            return false;
          }
          if (
            unlimitedDist ||
            modifiers.hasUnlimitedDistance(state, player, virtualCard, target)
          ) {
            return true;
          }
          return seats.isInAttackRange(
            state,
            modifiers,
            player.playerId,
            target.playerId
          );
        });

      const maxTargets =
        1 +
        modifiers.getExtraSlashTargets(state, player, virtualCard) +
        modifiers.getExtraCardTargets(state, player, virtualCard);

      return {
        playable: validTargets.length > 0,
        needsTarget: true,
        minTargets: 1,
        maxTargets: Math.min(maxTargets, validTargets.length),
        validTargetIds: validTargets.map((t) => t.playerId),
      };
    }

    case 'tao': {
      const canUse = player.hp < player.maxHp;
      return {
        playable: canUse,
        needsTarget: false,
        minTargets: 0,
        maxTargets: 0,
        validTargetIds: canUse ? [player.playerId] : [],
      };
    }

    case 'jiu': {
      const canUse = state.turn.jiuUsedCount < 1 && !player.drunk;
      return {
        playable: canUse,
        needsTarget: false,
        minTargets: 0,
        maxTargets: 0,
        validTargetIds: canUse ? [player.playerId] : [],
      };
    }

    case 'shan':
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

export async function resolveBasicCardTarget(
  engine: GameEngine,
  user: PlayerState,
  target: PlayerState,
  useCtx: CardUseContext
): Promise<void> {
  const { state, modifiers } = engine;
  const { virtualCard } = useCtx;

  switch (virtualCard.name) {
    case 'sha': {
      if (!target.alive || useCtx.nullifiedTargets.has(target.playerId)) {
        return;
      }

      const unrespondable = modifiers.isUnrespondable(
        state,
        user,
        target,
        virtualCard,
        useCtx
      );
      const requiredShan = modifiers.getRequiredShanCount(
        state,
        user,
        target,
        virtualCard,
        useCtx
      );
      const forbiddenSuits = modifiers.getForbiddenDodgeSuits(target, useCtx);
      const ignoreArmor = useCtx.ignoreArmorTargets.has(target.playerId);

      let dodged = false;
      if (!unrespondable) {
        let shanUsed = 0;
        while (shanUsed < requiredShan && target.alive && !state.victory && !state.aborted) {
          const remaining = requiredShan - shanUsed;
          const cardLabel = getCardDisplayName(
            virtualCard.name,
            virtualCard.element
          );
          const resp = await askCardResponse(engine, target, {
            usage: 'use',
            reason: 'shan',
            requiredCardNames: ['shan'],
            forbiddenSuits,
            ignoreArmor,
            promptText:
              requiredShan > 1
                ? `${engine.getPlayerDisplayName(user)} 对你使用了【${cardLabel}】，请使用【闪】抵消（还需 ${remaining} 张）。`
                : `${engine.getPlayerDisplayName(user)} 对你使用了【${cardLabel}】，是否使用【闪】抵消？`,
            cancellable: true,
            sourcePlayerId: user.playerId,
            targetPlayerId: target.playerId,
            cardName: 'sha',
            needCount: remaining,
          });

          if (!resp) {
            break;
          }
          shanUsed += 1;
        }
        dodged = shanUsed >= requiredShan;
      }

      if (dodged) {
        engine.log(
          `${engine.getPlayerDisplayName(target)} 使用【闪】抵消了 ${engine.getPlayerDisplayName(user)} 的【${getCardDisplayName(virtualCard.name, virtualCard.element)}】。`,
          'action'
        );
        const missedPayload = {
          player: user,
          target,
          virtualCard,
          useCtx,
          overrideHit: false,
        };
        await engine.events.emit(engine, 'card_missed', missedPayload);
        if (!missedPayload.overrideHit) {
          return;
        }
      }

      if (!target.alive || state.victory || state.aborted) return;

      await dealDamage(engine, {
        source: user,
        target,
        amount: 1,
        element: virtualCard.element ?? 'normal',
        virtualCard,
        useCtx,
      });
      return;
    }

    case 'tao': {
      if (!target.alive) return;
      await recoverHp(engine, target, 1 + useCtx.extraHeal, user);
      return;
    }

    case 'jiu': {
      if (!target.alive) return;
      target.drunk = true;
      state.turn.jiuUsedCount += 1;
      engine.log(
        `${engine.getPlayerDisplayName(target)} 使用了【酒】，本回合下一张【杀】基础伤害 +1。`,
        'action'
      );
      engine.notifyStateChange();
      return;
    }

    default:
      return;
  }
}
