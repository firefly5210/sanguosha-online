import { getCardDisplayName, type VirtualCard } from '@sgs/shared';
import type { JudgeEntry, PlayerState } from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import { dealDamage } from '../actions/damage.js';
import { moveCards } from '../actions/card-move.js';
import { runJudge } from '../actions/judge.js';
import { askNullification } from '../actions/nullification.js';
import type { PlayableSpec } from './basic.js';

function hasJudgeOfName(player: PlayerState, name: string): boolean {
  return player.judgeZone.some((j) => j.asName === name);
}

export function getDelayedTrickPlayableSpec(
  engine: GameEngine,
  player: PlayerState,
  virtualCard: VirtualCard
): PlayableSpec {
  const { state, modifiers, seats } = engine;
  const others = seats.getClockwiseOrder(state, player.playerId, false);

  switch (virtualCard.name) {
    case 'lebu_sishu': {
      const valid = others.filter(
        (t) =>
          !hasJudgeOfName(t, 'lebu_sishu') &&
          modifiers.canTarget(state, player, virtualCard, t)
      );
      return {
        playable: valid.length > 0,
        needsTarget: true,
        minTargets: 1,
        maxTargets: 1,
        validTargetIds: valid.map((t) => t.playerId),
      };
    }

    case 'bingliang_cunduan': {
      const unlimited = modifiers.hasUnlimitedDistance(state, player, virtualCard);
      const valid = others.filter((t) => {
        if (hasJudgeOfName(t, 'bingliang_cunduan')) return false;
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
        maxTargets: 1,
        validTargetIds: valid.map((t) => t.playerId),
      };
    }

    case 'shandian': {
      const canUse = !hasJudgeOfName(player, 'shandian');
      return {
        playable: canUse,
        needsTarget: false,
        minTargets: 0,
        maxTargets: 0,
        validTargetIds: canUse ? [player.playerId] : [],
      };
    }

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
 * Resolves all delayed tricks in `player.judgeZone` during their judge phase
 * in LIFO order (last placed resolves first).
 */
export async function resolveJudgePhaseTricks(
  engine: GameEngine,
  player: PlayerState
): Promise<void> {
  const { state, seats } = engine;

  while (
    player.alive &&
    player.judgeZone.length > 0 &&
    !state.victory &&
    !state.aborted
  ) {
    // LIFO: last placed delayed trick resolves first
    const entry: JudgeEntry = player.judgeZone[player.judgeZone.length - 1];
    const trickName = entry.asName;
    const trickLabel = getCardDisplayName(trickName);

    // Move delayed trick card from judgeZone into processing
    await moveCards(engine, [
      {
        card: entry.card,
        fromPlayerId: player.playerId,
        fromZone: 'judge',
        toZone: 'processing',
        processingMeta: {
          virtualName: trickName,
          fromPlayerId: player.playerId,
          labelZh: trickLabel,
        },
        reason: `resolve_judge_${trickName}`,
      },
    ]);

    // Ask for 无懈可击 before running judge
    const nullified = await askNullification(engine, {
      trickName,
      sourcePlayerId: entry.sourcePlayerId,
      targetPlayerId: player.playerId,
      targetDescriptionZh: `${engine.getPlayerDisplayName(player)} 判定区的【${trickLabel}】`,
    });

    if (nullified) {
      engine.log(
        `${engine.getPlayerDisplayName(player)} 的【${trickLabel}】被【无懈可击】抵消！`,
        'judge'
      );
      if (trickName === 'shandian') {
        await passShandianToNext(engine, player, entry);
      } else {
        await discardProcessingDelayedCard(engine, entry);
      }
      continue;
    }

    if (!player.alive || state.victory || state.aborted) break;

    if (trickName === 'lebu_sishu') {
      const res = await runJudge(
        engine,
        player,
        'lebu_sishu',
        (c) => c.suit !== 'heart',
        '乐不思蜀'
      );
      await discardProcessingDelayedCard(engine, entry);
      if (res?.success) {
        state.turn.skipPhases.add('play');
        engine.log(
          `${engine.getPlayerDisplayName(player)}【乐不思蜀】判定生效，跳过本回合出牌阶段！`,
          'judge'
        );
      }
    } else if (trickName === 'bingliang_cunduan') {
      const res = await runJudge(
        engine,
        player,
        'bingliang_cunduan',
        (c) => c.suit !== 'club',
        '兵粮寸断'
      );
      await discardProcessingDelayedCard(engine, entry);
      if (res?.success) {
        state.turn.skipPhases.add('draw');
        engine.log(
          `${engine.getPlayerDisplayName(player)}【兵粮寸断】判定生效，跳过本回合摸牌阶段！`,
          'judge'
        );
      }
    } else if (trickName === 'shandian') {
      const res = await runJudge(
        engine,
        player,
        'shandian',
        (c) => c.suit === 'spade' && c.rank >= 2 && c.rank <= 9,
        '闪电'
      );
      if (res?.success) {
        await discardProcessingDelayedCard(engine, entry);
        engine.log(
          `天雷降世！${engine.getPlayerDisplayName(player)} 受到【闪电】3 点雷电伤害！`,
          'damage'
        );
        await dealDamage(engine, {
          target: player,
          amount: 3,
          element: 'thunder',
          virtualCard: {
            name: 'shandian',
            suit: entry.card.suit,
            rank: entry.card.rank,
            sourceCards: [entry.card],
          },
        });
      } else {
        await passShandianToNext(engine, player, entry);
      }
    } else {
      await discardProcessingDelayedCard(engine, entry);
    }
  }
}

async function discardProcessingDelayedCard(
  engine: GameEngine,
  entry: JudgeEntry
): Promise<void> {
  if (
    engine.state.processingCards.some((e) => e.card.id === entry.card.id)
  ) {
    await moveCards(
      engine,
      [
        {
          card: entry.card,
          fromZone: 'processing',
          toZone: 'discard_pile',
          reason: `delayed_cleanup_${entry.asName}`,
        },
      ],
      { skipEvent: true }
    );
  }
}

async function passShandianToNext(
  engine: GameEngine,
  current: PlayerState,
  entry: JudgeEntry
): Promise<void> {
  const { state, seats } = engine;
  const candidates = seats.getClockwiseOrder(state, current.playerId, false);
  const nextRecipient =
    candidates.find((p) => !hasJudgeOfName(p, 'shandian')) ??
    (current.alive && !hasJudgeOfName(current, 'shandian')
      ? current
      : undefined);

  if (!nextRecipient) {
    await discardProcessingDelayedCard(engine, entry);
    return;
  }

  await moveCards(engine, [
    {
      card: entry.card,
      fromZone: 'processing',
      toPlayerId: nextRecipient.playerId,
      toZone: 'judge',
      asJudgeName: 'shandian',
      judgeSourcePlayerId: entry.sourcePlayerId,
      reason: 'shandian_pass',
    },
  ]);

  engine.log(
    `【闪电】未生效，传递给 ${engine.getPlayerDisplayName(nextRecipient)}。`,
    'judge'
  );
}
