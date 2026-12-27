import {
  getGeneralMeta,
  type GeneralId,
  type PlayerRelation,
  type RoleId,
  type VictoryResult,
} from '@sgs/shared';
import { nextRandom, type GameState } from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import { getRegisteredGeneralIds } from '../skills/registry.js';
import type { GameModePlugin } from './types.js';

function shuffleIds(state: GameState, list: GeneralId[]): GeneralId[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(state) * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * V1 1v1 Single-General Duel Mode.
 *
 * Balance rules:
 * - Seat 0 (`duelist_a`) moves first and starts with 4 hand cards.
 * - Seat 1 (`duelist_b`) moves second and receives going-second compensation:
 *   starts with 5 hand cards (+1 opening card) to counterbalance first-turn tempo.
 * - Configurable free opening mulligans (`roomConfig.mulliganCount`, preserves initial hand count).
 * - Immediate victory when the opponent dies.
 */
export const duel1v1Mode: GameModePlugin = {
  id: 'duel-1v1',
  name: '1v1 单将快速对决',
  minPlayers: 2,
  maxPlayers: 2,

  assignRoles(playerIds: string[]): Record<string, RoleId> {
    const roles: Record<string, RoleId> = {};
    if (playerIds[0]) roles[playerIds[0]] = 'duelist_a';
    if (playerIds[1]) roles[playerIds[1]] = 'duelist_b';
    return roles;
  },

  getRelation(
    _state: GameState,
    viewerId: string,
    targetId: string
  ): PlayerRelation {
    return viewerId === targetId ? 'self' : 'enemy';
  },

  async runDraft(engine: GameEngine): Promise<void> {
    const { state } = engine;
    if (state.players.length >= 2) {
      engine.log(
        `先后手已确定：【先手】${state.players[0].nickname}（起手 4 张）｜【后手】${state.players[1].nickname}（起手 5 张）。`,
        'system'
      );
      engine.notifyStateChange();
    }
    const includeBlank = Boolean(state.roomConfig.enableBlankGenerals);
    let pool = getRegisteredGeneralIds(includeBlank);
    if (pool.length === 0) {
      pool = ['blank'];
    }

    const draftMode = state.roomConfig.draftMode;
    const allowDuplicates =
      Boolean(state.roomConfig.allowGeneralDuplicates) ||
      pool.length < state.players.length;

    if (draftMode === 'random5') {
      const shuffled = shuffleIds(state, pool);
      // Pre-deal disjoint 5-general slices to every player simultaneously
      const candidatesByPlayer = state.players.map((_player, i) => {
        if (allowDuplicates) {
          return shuffleIds(state, pool).slice(0, Math.min(5, pool.length));
        }
        const slice = shuffled.slice(i * 5, (i + 1) * 5);
        if (slice.length >= Math.min(5, pool.length)) {
          return slice;
        }
        // Fallback when pool is small: take disjoint portion plus wrapped fillers
        const fallback = [...slice];
        for (const id of shuffled) {
          if (fallback.length >= Math.min(5, pool.length)) break;
          if (!fallback.includes(id)) fallback.push(id);
        }
        return fallback.length > 0 ? fallback : [pool[0]];
      });

      // Blind simultaneous general selection (both pick at the same time; reveal together!)
      const choices = await Promise.all(
        state.players.map((player, i) =>
          engine.promptChooseGeneral(player.playerId, {
            draftMode: 'random5',
            candidateGeneralIds: candidatesByPlayer[i],
            alreadyPickedByOthers: [],
          })
        )
      );

      for (let i = 0; i < state.players.length; i++) {
        applyGeneralToPlayer(engine, state.players[i].playerId, choices[i]);
      }
    } else {
      // free_pick: blind simultaneous pick; if both pick the same general without allowDuplicates, re-prompt
      let choices: GeneralId[] = [];
      const maxAttempts = 5;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        choices = await Promise.all(
          state.players.map((player) =>
            engine.promptChooseGeneral(player.playerId, {
              draftMode: 'free_pick',
              candidateGeneralIds: [...pool],
              alreadyPickedByOthers: [],
            })
          )
        );
        if (allowDuplicates) break;
        const unique = new Set(choices);
        if (unique.size === choices.length) break;
        if (attempt < maxAttempts) {
          engine.log(
            `双方同时选中了相同武将【${getGeneralMeta(choices[0]).nameZh}】，请重新选择。`,
            'system'
          );
          engine.notifyStateChange();
        }
      }

      for (let i = 0; i < state.players.length; i++) {
        applyGeneralToPlayer(engine, state.players[i].playerId, choices[i]);
      }
    }
  },

  async setupInitialState(engine: GameEngine): Promise<void> {
    const { state } = engine;

    // Deal initial opening hands: P1 gets 4 cards, P2 gets 5 cards (+1 going-second compensation)
    for (let i = 0; i < state.players.length; i++) {
      const player = state.players[i];
      const initialCount = i === 1 ? 5 : 4;
      const cards = engine.pile.draw(state, initialCount, 'top');
      player.hand.push(...cards);
      if (i === 1) {
        engine.log(
          `${engine.getPlayerDisplayName(player)} 获得后手补偿，起始手牌为 ${initialCount} 张。`,
          'system'
        );
      }
    }
    engine.notifyStateChange();

    // Free opening mulligan (手气卡): both players redraw simultaneously and wait for each other!
    await Promise.all(
      state.players.map(async (player) => {
        const targetHandSize = player.hand.length;
        while (player.mulligansRemaining > 0) {
          const redraw = await engine.promptMulligan(
            player.playerId,
            player.hand,
            player.mulligansRemaining
          );
          if (!redraw) {
            player.mulligansRemaining = 0;
            break;
          }
          player.mulligansRemaining -= 1;
          // Synchronous deck swap + shuffle + redraw (atomic on JS event loop)
          const returned = player.hand.splice(0, player.hand.length);
          state.drawPile.push(...returned);
          engine.pile.shuffle(state, state.drawPile);
          const fresh = engine.pile.draw(state, targetHandSize, 'top');
          player.hand.push(...fresh);
          engine.log(
            `${engine.getPlayerDisplayName(player)} 使用了手气卡重新摸牌。`,
            'system'
          );
          engine.notifyStateChange();
        }
      })
    );
  },

  async onPlayerDeath(
    engine: GameEngine,
    victimId: string,
    killerId?: string
  ): Promise<void> {
    const victim = engine.state.playerMap.get(victimId);
    const killer = killerId ? engine.state.playerMap.get(killerId) : undefined;
    if (victim) {
      engine.log(
        killer
          ? `${engine.getPlayerDisplayName(killer)} 击杀了 ${engine.getPlayerDisplayName(victim)}！`
          : `${engine.getPlayerDisplayName(victim)} 阵亡！`,
        'death'
      );
    }
  },

  checkVictory(state: GameState): VictoryResult | null {
    const alive = state.players.filter((p) => p.alive);
    if (alive.length === 1) {
      const winner = alive[0];
      const meta = winner.generalId ? getGeneralMeta(winner.generalId) : null;
      const label = meta
        ? `${winner.nickname}（${meta.nameZh}）`
        : winner.nickname;
      return {
        winnerPlayerIds: [winner.playerId],
        winnerLabelZh: label,
        reasonZh: '对手阵亡，取得 1v1 对决胜利！',
        rounds: state.roundNumber,
        durationMs: Math.max(0, Date.now() - state.startedAt),
      };
    }
    if (alive.length === 0) {
      return {
        winnerPlayerIds: [],
        winnerLabelZh: '平局',
        reasonZh: '双方同归于尽。',
        rounds: state.roundNumber,
        durationMs: Math.max(0, Date.now() - state.startedAt),
      };
    }
    return null;
  },
};

export function applyGeneralToPlayer(
  engine: GameEngine,
  playerId: string,
  generalId: GeneralId
): void {
  const player = engine.state.playerMap.get(playerId);
  if (!player) return;
  const meta = getGeneralMeta(generalId);
  player.generalId = meta.id;
  player.kingdom = meta.kingdom;
  player.gender = meta.gender;
  player.maxHp = meta.maxHp;
  player.hp = meta.initialHp ?? meta.maxHp;

  // Initialize switch skills to 'yang'
  for (const s of meta.skills) {
    if (s.id === 'chenglue') {
      player.switchStates[s.id] = 'yang';
    }
  }

  engine.log(
    `${player.nickname} 选择了武将【${meta.nameZh}】（体力 ${player.hp}/${player.maxHp}）。`,
    'system'
  );
  engine.notifyStateChange();
}
