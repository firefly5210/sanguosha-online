import {
  TURN_PHASE_NAME_ZH,
  type PlayPhaseRequest,
  type TurnPhase,
} from '@sgs/shared';
import { findCardOnPlayer, type PlayerState } from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import { nextRequestId } from '../core/InteractionPort.js';
import { resolveJudgePhaseTricks } from '../cards/tricks-delayed.js';
import { askChooseCards, incrementSkillUsedCount } from '../skills/helpers.js';
import { discardCards, drawCards } from './card-move.js';
import {
  cardToVirtualCard,
  getPlayableCardOptions,
  getUsablePlayPhaseSkills,
  recastCard,
  useCard,
} from './card-use.js';

const TURN_PHASES: readonly TurnPhase[] = [
  'start',
  'judge',
  'draw',
  'play',
  'discard',
  'end',
];

/**
 * Runs a complete 6-phase Sanguosha turn for `player`:
 * start (准备) -> judge (判定) -> draw (摸牌) -> play (出牌) -> discard (弃牌) -> end (结束),
 * honoring `skipPhases`, `endPlayPhase`, `endTurnEarly`, and firing all phase/turn events.
 */
export async function executeTurn(
  engine: GameEngine,
  player: PlayerState
): Promise<void> {
  const { state, modifiers } = engine;
  if (!player.alive || state.victory || state.aborted) return;

  // Handle flipped general (翻面 skips turn and flips back face-up)
  if (player.flipped) {
    player.flipped = false;
    engine.log(
      `${engine.getPlayerDisplayName(player)} 将武将牌翻回正面，跳过本回合。`,
      'system'
    );
    engine.notifyStateChange();
    return;
  }

  state.turn = {
    turnNumber: state.turn.turnNumber + 1,
    activePlayerId: player.playerId,
    phase: 'start',
    slashUsedCount: 0,
    jiuUsedCount: 0,
    skipPhases: new Set<TurnPhase>(),
    endPlayPhase: false,
    endTurnEarly: false,
    flags: {},
  };

  engine.emitFx({
    type: 'banner',
    textZh: `${engine.getPlayerDisplayName(player)} 的回合`,
    tone: 'phase',
  });
  engine.log(
    `===== 第 ${state.roundNumber} 轮：${engine.getPlayerDisplayName(player)} 的回合 =====`,
    'system'
  );
  engine.notifyStateChange();
  if (player.isAi || player.trustee) {
    await engine.pace(550, 'turn_start');
  }

  try {
    await engine.events.emit(engine, 'turn_start', { player });

    for (const phase of TURN_PHASES) {
      if (
        !player.alive ||
        state.victory ||
        state.aborted ||
        state.turn.endTurnEarly
      ) {
        break;
      }

      if (state.turn.skipPhases.has(phase)) {
        engine.log(
          `${engine.getPlayerDisplayName(player)} 跳过了${TURN_PHASE_NAME_ZH[phase]}。`,
          'system'
        );
        continue;
      }

      // Clear per-phase flags for all players
      for (const p of state.players) {
        p.phaseFlags = {};
      }

      state.turn.phase = phase;
      engine.notifyStateChange();

      const phaseStartPayload = { player, phase, skip: false };
      await engine.events.emit(engine, 'phase_start', phaseStartPayload);

      if (
        phaseStartPayload.skip ||
        state.turn.skipPhases.has(phase) ||
        !player.alive ||
        state.victory ||
        state.aborted ||
        state.turn.endTurnEarly
      ) {
        continue;
      }

      switch (phase) {
        case 'start':
          // Handled via phase_start / phase_end triggers
          break;

        case 'judge':
          await resolveJudgePhaseTricks(engine, player);
          break;

        case 'draw': {
          const baseDraw = 2 + modifiers.getExtraDrawCount(state, player);
          const drawPayload = { player, drawCount: baseDraw };
          await engine.events.emit(engine, 'phase_draw_modify', drawPayload);
          if (
            drawPayload.drawCount > 0 &&
            player.alive &&
            !state.victory &&
            !state.aborted
          ) {
            await drawCards(engine, player, drawPayload.drawCount, {
              reason: 'draw_phase',
            });
            if (player.isAi || player.trustee) {
              await engine.pace(600, 'draw_phase');
            }
          }
          break;
        }

        case 'play':
          await runPlayPhase(engine, player);
          break;

        case 'discard':
          await runDiscardPhase(engine, player);
          break;

        case 'end':
          // Handled via phase_start / phase_end triggers
          break;
      }

      if (player.alive && !state.victory && !state.aborted) {
        await engine.events.emit(engine, 'phase_end', { player, phase });
      }
    }
  } finally {
    if (!state.victory && !state.aborted) {
      await engine.events.emit(engine, 'turn_end', { player });
    }

    // Always clean up turn-scoped states & flags for every player
    for (const p of state.players) {
      p.drunk = false;
      p.turnFlags = {};
      p.phaseFlags = {};
    }
    state.turn.flags = {};
    engine.notifyStateChange();
  }
}

async function runPlayPhase(
  engine: GameEngine,
  player: PlayerState
): Promise<void> {
  const { state } = engine;
  let safetyCounter = 0;
  const MAX_ACTIONS_PER_PLAY_PHASE = 200;

  while (
    player.alive &&
    !state.turn.endPlayPhase &&
    !state.turn.endTurnEarly &&
    !state.victory &&
    !state.aborted
  ) {
    if (++safetyCounter > MAX_ACTIONS_PER_PLAY_PHASE) {
      engine.log('出牌阶段达到安全操作上限，自动结束出牌阶段。', 'system');
      break;
    }

    const playableCards = getPlayableCardOptions(engine, player);
    const { options: usableSkills, skillMap } = getUsablePlayPhaseSkills(
      engine,
      player
    );

    const request: PlayPhaseRequest = {
      kind: 'play_phase',
      requestId: nextRequestId(state),
      playerId: player.playerId,
      timeoutMs: engine.getPromptTimeoutMs(),
      promptText: '出牌阶段：请选择要使用的牌、发动技能，或结束出牌阶段。',
      cancellable: true,
      playableCards,
      usableSkills,
    };

    const response = await engine.ask(player.playerId, request);

    if (response.cancelled || response.action === 'end_phase') {
      break;
    }

    if (response.action === 'recast_card' && response.cardId) {
      const card = player.hand.find((c) => c.id === response.cardId);
      if (card) {
        await recastCard(engine, player, card);
      }
      continue;
    }

    if (response.action === 'use_card' && response.cardId) {
      const card = player.hand.find((c) => c.id === response.cardId);
      if (card) {
        await useCard(
          engine,
          player,
          cardToVirtualCard(card),
          response.targetIds ?? []
        );
      }
      continue;
    }

    if (response.action === 'use_skill' && response.skillId) {
      const skill = skillMap.get(response.skillId);
      if (!skill) continue;

      const selectedCards = (response.selectedCardIds ?? [])
        .map((id) => findCardOnPlayer(player, id)?.card)
        .filter((c): c is NonNullable<typeof c> => Boolean(c));

      if (skill.active) {
        incrementSkillUsedCount(player, skill.id);
        await skill.active.execute(
          { engine, state, owner: player, skillId: skill.id },
          {
            selectedCards,
            targetIds: response.targetIds ?? [],
          }
        );
        continue;
      }

      if (skill.viewAs) {
        const vcard = skill.viewAs.buildVirtualCard(
          { engine, state, owner: player, skillId: skill.id },
          selectedCards,
          response.viewAsCardName
        );
        if (vcard) {
          await useCard(engine, player, vcard, response.targetIds ?? [], {
            viewAsSkill: skill,
          });
        }
      }
    }
  }
}

async function runDiscardPhase(
  engine: GameEngine,
  player: PlayerState
): Promise<void> {
  const { state, modifiers } = engine;
  const maxHand = modifiers.getMaxHandCards(state, player);
  const excess = player.hand.length - maxHand;
  if (excess <= 0) return;

  let toDiscard = await askChooseCards(engine, player, {
    reason: 'discard_phase',
    promptText: `弃牌阶段：当前手牌 ${player.hand.length} 张，手牌上限 ${maxHand}，请弃置 ${excess} 张手牌。`,
    minCount: excess,
    maxCount: excess,
    validCards: player.hand,
    zones: ['hand'],
    cancellable: false,
  });

  // Safety net: ensure exact excess count is discarded
  if (toDiscard.length < excess) {
    const pickedIds = new Set(toDiscard.map((c) => c.id));
    for (const c of player.hand) {
      if (toDiscard.length >= excess) break;
      if (!pickedIds.has(c.id)) {
        toDiscard.push(c);
        pickedIds.add(c.id);
      }
    }
  }

  await discardCards(engine, player, toDiscard, 'discard_phase');
  engine.log(
    `${engine.getPlayerDisplayName(player)} 在弃牌阶段弃置了 ${toDiscard.length} 张手牌。`,
    'action'
  );
  if (player.isAi || player.trustee) {
    await engine.pace(650, 'discard_phase');
  }
}
