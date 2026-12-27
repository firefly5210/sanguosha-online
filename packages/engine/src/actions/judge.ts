import {
  formatRank,
  getCardDisplayName,
  SUIT_SYMBOL,
  type CardInstance,
} from '@sgs/shared';
import type { PlayerState } from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import { moveCards } from './card-move.js';

export interface JudgeResult {
  card: CardInstance;
  success: boolean;
  modifiedBy?: PlayerState;
}

/**
 * Full Sanguosha judge pipeline:
 * 1. Flip top card of drawPile into processing zone.
 * 2. Emit `judge_modify` clockwise (e.g. 界司马懿 鬼才 replaces `event.card`).
 * 3. Evaluate predicate against final judge card & emit `judge_result` FX.
 * 4. Emit `after_judge` (e.g. 界郭嘉 天妒 obtains judge card from processing).
 * 5. Move judge card to discardPile if it is still in processing.
 */
export async function runJudge(
  engine: GameEngine,
  player: PlayerState,
  reason: string,
  predicate: (card: CardInstance) => boolean,
  labelZh?: string
): Promise<JudgeResult | null> {
  const { state } = engine;

  if (state.drawPile.length === 0) {
    engine.pile.reshuffleDiscardIntoDraw(state);
  }
  const topCard = state.drawPile[0];
  if (!topCard) return null;

  await moveCards(
    engine,
    [
      {
        card: topCard,
        fromZone: 'draw_pile',
        toZone: 'processing',
        processingMeta: {
          fromPlayerId: player.playerId,
          labelZh: labelZh ?? `判定(${reason})`,
        },
        reason: `judge_${reason}`,
      },
    ],
    { skipEvent: true }
  );

  const modifyPayload = {
    player,
    reason,
    card: topCard,
    modifiedBy: undefined as PlayerState | undefined,
  };

  engine.log(
    `${engine.getPlayerDisplayName(player)} 进行【${labelZh ?? reason}】判定，翻出 ${SUIT_SYMBOL[topCard.suit]}${formatRank(topCard.rank)} ${getCardDisplayName(topCard.name, topCard.element)}。`,
    'judge'
  );

  // Clockwise judge modification (鬼才)
  await engine.events.emit(engine, 'judge_modify', modifyPayload);

  const finalCard = modifyPayload.card;
  const success = predicate(finalCard);

  engine.emitFx({
    type: 'judge_result',
    playerId: player.playerId,
    reason: labelZh ?? reason,
    card: { ...finalCard },
    success,
    modifiedByPlayerId: modifyPayload.modifiedBy?.playerId,
  });

  engine.log(
    `${engine.getPlayerDisplayName(player)} 的【${labelZh ?? reason}】判定结果为 ${SUIT_SYMBOL[finalCard.suit]}${formatRank(finalCard.rank)} ${getCardDisplayName(finalCard.name, finalCard.element)}（${success ? '生效' : '未生效'}）。`,
    'judge'
  );
  await engine.pace(player.isAi || player.trustee ? 750 : 300, 'judge');

  // After judge resolved (天妒)
  await engine.events.emit(engine, 'after_judge', {
    player,
    reason,
    card: finalCard,
    success,
  });

  // Discard if still in processing
  const stillInProcessing = state.processingCards.some(
    (e) => e.card.id === finalCard.id
  );
  if (stillInProcessing) {
    await moveCards(
      engine,
      [
        {
          card: finalCard,
          fromZone: 'processing',
          toZone: 'discard_pile',
          reason: `judge_cleanup_${reason}`,
        },
      ],
      { skipEvent: true }
    );
  }

  return {
    card: finalCard,
    success,
    modifiedBy: modifyPayload.modifiedBy,
  };
}
