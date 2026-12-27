import {
  getCardDisplayName,
  type CardName,
  type VirtualCard,
} from '@sgs/shared';
import type { PlayerState } from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import {
  askCardResponse,
  getAvailableResponseOptions,
} from './card-response.js';

export interface NullificationQuery {
  trickName: CardName;
  trickCard?: VirtualCard;
  sourcePlayerId?: string;
  targetPlayerId?: string;
  targetDescriptionZh?: string;
}

/**
 * Checks whether `player` currently possesses any usable 无懈可击 (physical or ViewAs like 神赵云 龙魂黑桃).
 */
export function hasUsableNullification(
  engine: GameEngine,
  player: PlayerState
): boolean {
  if (!player.alive) return false;
  const { validCardIds, usableViewAsSkills } = getAvailableResponseOptions(
    engine,
    player,
    {
      usage: 'use',
      reason: 'nullification',
      requiredCardNames: ['wuxie_keji'],
    }
  );
  return validCardIds.length > 0 || usableViewAsSkills.length > 0;
}

/**
 * Recursive 无懈可击 (Nullification) chain.
 *
 * Returns `true` if the target trick / nullification IS nullified, `false` otherwise.
 *
 * Key guarantees (Section 4.1):
 * - 0ms FAST SKIP: Scans all alive players via `hasUsableNullification` before sending
 *   any prompt; if nobody can play a 无懈可击, returns `false` immediately!
 * - Clockwise order starting from `state.turn.activePlayerId`.
 * - Each played 无懈可击 recursively invokes `askNullification` on itself; if counter-nullified,
 *   continues allowing anyone with a remaining usable 无懈可击 to nullify the original trick.
 */
export async function askNullification(
  engine: GameEngine,
  query: NullificationQuery
): Promise<boolean> {
  const { state } = engine;
  if (state.victory || state.aborted) return false;

  const trickLabel = getCardDisplayName(query.trickName);
  const rawDesc = query.targetDescriptionZh ?? `【${trickLabel}】`;
  const desc = rawDesc.replace(/^对\s*/, '');

  while (!state.victory && !state.aborted) {
    const aliveOrder = engine.seats.getClockwiseOrder(
      state,
      state.turn.activePlayerId,
      true
    );

    // 0ms fast-skip if NO alive player has a usable 无懈可击 (physical or ViewAs)
    const eligiblePlayers = aliveOrder.filter((p) =>
      hasUsableNullification(engine, p)
    );
    if (eligiblePlayers.length === 0) {
      return false;
    }

    let someonePlayedWuxie = false;

    for (const player of eligiblePlayers) {
      if (state.victory || state.aborted) return false;
      if (!player.alive || !hasUsableNullification(engine, player)) continue;

      const resp = await askCardResponse(engine, player, {
        usage: 'use',
        reason: 'nullification',
        requiredCardNames: ['wuxie_keji'],
        promptText: `是否对 ${desc} 使用【无懈可击】？`,
        cancellable: true,
        sourcePlayerId: query.sourcePlayerId,
        targetPlayerId: query.targetPlayerId,
        cardName: query.trickName,
      });

      if (!resp) {
        continue;
      }

      someonePlayedWuxie = true;
      engine.log(
        `${engine.getPlayerDisplayName(player)} 对 ${desc} 使用了【无懈可击】！`,
        'action'
      );
      engine.emitFx({
        type: 'banner',
        textZh: `${engine.getPlayerDisplayName(player)} 使用【无懈可击】`,
        tone: 'info',
      });

      // Recursively ask if anyone nullifies THIS 无懈可击
      const thisWuxieNullified = await askNullification(engine, {
        trickName: 'wuxie_keji',
        trickCard: resp.virtualCard,
        sourcePlayerId: player.playerId,
        targetPlayerId: query.targetPlayerId,
        targetDescriptionZh: `${engine.getPlayerDisplayName(player)}的【无懈可击】`,
      });

      if (!thisWuxieNullified) {
        // This 无懈可击 resolved -> original trick/nullification is nullified!
        return true;
      }

      // This 无懈可击 was counter-nullified -> restart clockwise scan so players can play another 无懈
      engine.log(
        `${engine.getPlayerDisplayName(player)} 的【无懈可击】被抵消！`,
        'action'
      );
      break;
    }

    if (!someonePlayedWuxie) {
      return false;
    }
  }

  return false;
}
