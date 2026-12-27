import type {
  CardInstance,
  ClientGameState,
  ExilePileView,
  PrivatePlayerView,
  ProcessingCardView,
  PublicPlayerView,
  SkillStateView,
} from '@sgs/shared';
import type { GameModePlugin } from '../modes/types.js';
import { getPlayerGeneralSkills } from '../skills/registry.js';
import {
  getPublicMarks,
  type GameState,
  type PlayerState,
} from './GameState.js';
import type { ModifierEngine } from './ModifierEngine.js';

/**
 * SINGLE anti-cheat projection gate transforming authoritative GameState
 * into a sanitized ClientGameState for a specific `viewerId`.
 *
 * Guarantees:
 * - Draw pile contents are NEVER exposed (count only).
 * - Non-authorized hands are NEVER exposed (count only).
 * - Exile piles only include `cards` when `visibleTo === 'all'` or includes `viewerId`.
 * - Respects mode `canSeeHand` (e.g. 2v2 ally) and temporary peeks (e.g. 魄袭).
 */
export class StateProjector {
  project(
    state: GameState,
    modifiers: ModifierEngine,
    mode: GameModePlugin,
    viewerId: string
  ): ClientGameState {
    const players: PublicPlayerView[] = state.players.map((p) =>
      this.projectPublicPlayer(state, modifiers, mode, viewerId, p)
    );

    const viewer = state.playerMap.get(viewerId);
    const knownOtherHands: Record<string, CardInstance[]> = {};
    const tempPeeks = state.tempHandPeek.get(viewerId);

    for (const p of state.players) {
      if (p.playerId === viewerId) continue;
      const canSeeByMode = mode.canSeeHand?.(state, viewerId, p.playerId) ?? false;
      const canSeeByPeek = tempPeeks?.has(p.playerId) ?? false;
      if (canSeeByMode || canSeeByPeek) {
        knownOtherHands[p.playerId] = p.hand.map((c) => ({ ...c }));
      }
    }

    const selfView: PrivatePlayerView = {
      playerId: viewerId,
      hand: viewer ? viewer.hand.map((c) => ({ ...c })) : [],
      mulligansRemaining: viewer?.mulligansRemaining ?? 0,
      ...(Object.keys(knownOtherHands).length > 0 ? { knownOtherHands } : {}),
    };

    // Show top 5 latest discard cards (newest last) plus full public discard history
    const topDiscardCards = state.discardPile
      .slice(-5)
      .map((c) => ({ ...c }));

    const discardHistory = state.discardHistory.map((entry) => ({
      ...entry,
      card: { ...entry.card },
    }));

    const recentTableCards = state.recentTableCards.slice(-8).map((entry) => ({
      ...entry,
      card: { ...entry.card },
    }));

    const processingCards: ProcessingCardView[] = state.processingCards.map(
      (entry) => ({
        card: { ...entry.card },
        virtualName: entry.virtualName,
        virtualElement: entry.virtualElement,
        fromPlayerId: entry.fromPlayerId,
        toPlayerIds: entry.toPlayerIds ? [...entry.toPlayerIds] : undefined,
        labelZh: entry.labelZh,
      })
    );

    return {
      gameId: state.gameId,
      mode: state.mode,
      roundNumber: state.roundNumber,
      activePlayerId: state.turn.activePlayerId,
      phase: state.turn.phase,
      drawPileCount: state.drawPile.length,
      discardPileCount: state.discardPile.length,
      topDiscardCards,
      discardHistory,
      recentTableCards,
      processingCards,
      players,
      self: selfView,
      logs: state.logs.slice(-80).map((l) => ({ ...l })),
      victory: state.victory ? { ...state.victory } : null,
    };
  }

  private projectPublicPlayer(
    state: GameState,
    modifiers: ModifierEngine,
    mode: GameModePlugin,
    viewerId: string,
    player: PlayerState
  ): PublicPlayerView {
    const sealedNonLocked = modifiers.isNonLockedSkillsDisabled(state, player);
    const generalSkills = getPlayerGeneralSkills(player);

    const skills: SkillStateView[] = generalSkills.map((s) => {
      const usedKey = `skill_used_${s.id}`;
      const usedThisTurn =
        typeof player.phaseFlags[usedKey] === 'number'
          ? (player.phaseFlags[usedKey] as number)
          : typeof player.turnFlags[usedKey] === 'number'
            ? (player.turnFlags[usedKey] as number)
            : 0;
      return {
        skillId: s.id,
        usedThisTurn,
        sealed: !s.locked && sealedNonLocked,
        switchState: s.isSwitch
          ? (player.switchStates[s.id] ?? 'yang')
          : undefined,
      };
    });

    const exiles: ExilePileView[] = player.exiles
      .filter((e) => e.cards.length > 0)
      .map((e) => {
        const canSee =
          e.visibleTo === 'all' ||
          (Array.isArray(e.visibleTo) && e.visibleTo.includes(viewerId));
        return {
          tag: e.tag,
          labelZh: e.labelZh,
          count: e.cards.length,
          ...(canSee ? { cards: e.cards.map((c) => ({ ...c })) } : {}),
        };
      });

    return {
      playerId: player.playerId,
      seatIndex: player.seatIndex,
      nickname: player.nickname,
      isAi: player.isAi,
      connected: player.connected,
      trustee: player.trustee,
      alive: player.alive,
      generalId: player.generalId,
      kingdom: player.kingdom,
      gender: player.gender,
      role: player.role,
      relation: mode.getRelation(state, viewerId, player.playerId),
      hp: player.hp,
      maxHp: player.maxHp,
      handCount: player.hand.length,
      handLimit: modifiers.getMaxHandCards(state, player),
      chained: player.chained,
      flipped: player.flipped,
      drunk: player.drunk,
      dying: player.dying,
      equips: {
        weapon: player.equips.weapon ? { ...player.equips.weapon } : null,
        armor: player.equips.armor ? { ...player.equips.armor } : null,
        plusHorse: player.equips.plusHorse
          ? { ...player.equips.plusHorse }
          : null,
        minusHorse: player.equips.minusHorse
          ? { ...player.equips.minusHorse }
          : null,
      },
      judgeZone: player.judgeZone.map((j) => ({
        card: { ...j.card },
        asName: j.asName,
      })),
      exiles,
      marks: getPublicMarks(player),
      skills,
      sealedNonLocked,
      attackRange: modifiers.getAttackRange(state, player),
    };
  }
}
