import type { GameState, PlayerState } from './GameState.js';
import type { ModifierEngine } from './ModifierEngine.js';

/**
 * 2~8 player circular seat topology and distance calculator.
 */
export class SeatRing {
  /** Returns all alive players in seat order. */
  getAlivePlayers(state: GameState): PlayerState[] {
    return state.players.filter((p) => p.alive);
  }

  /**
   * Returns alive players in clockwise order starting from `startPlayerId`.
   * If `startPlayerId` is dead, starts from the next alive seat clockwise after it.
   */
  getClockwiseOrder(
    state: GameState,
    startPlayerId: string,
    includeStart = true
  ): PlayerState[] {
    const all = state.players;
    const total = all.length;
    if (total === 0) return [];

    const startIdx = all.findIndex((p) => p.playerId === startPlayerId);
    const origin = startIdx >= 0 ? startIdx : 0;
    const result: PlayerState[] = [];

    for (let offset = 0; offset < total; offset++) {
      const idx = (origin + offset) % total;
      const p = all[idx];
      if (!p.alive) continue;
      if (offset === 0 && !includeStart && p.playerId === startPlayerId) {
        continue;
      }
      result.push(p);
    }
    return result;
  }

  /** Returns alive players in counter-clockwise order starting from `startPlayerId`. */
  getCounterClockwiseOrder(
    state: GameState,
    startPlayerId: string,
    includeStart = true
  ): PlayerState[] {
    const all = state.players;
    const total = all.length;
    if (total === 0) return [];

    const startIdx = all.findIndex((p) => p.playerId === startPlayerId);
    const origin = startIdx >= 0 ? startIdx : 0;
    const result: PlayerState[] = [];

    for (let offset = 0; offset < total; offset++) {
      const idx = (origin - offset + total) % total;
      const p = all[idx];
      if (!p.alive) continue;
      if (offset === 0 && !includeStart && p.playerId === startPlayerId) {
        continue;
      }
      result.push(p);
    }
    return result;
  }

  /** Returns the next alive player clockwise after `playerId`, or null if none. */
  getNextAlive(state: GameState, playerId: string): PlayerState | null {
    const others = this.getClockwiseOrder(state, playerId, false);
    return others[0] ?? null;
  }

  /**
   * Base circular seat distance between two alive players (ignoring equipment and skills).
   * Returns 0 if same player.
   */
  getSeatDistance(state: GameState, fromId: string, toId: string): number {
    if (fromId === toId) return 0;
    const alive = this.getAlivePlayers(state);
    const n = alive.length;
    if (n <= 1) return 0;
    const fromIdx = alive.findIndex((p) => p.playerId === fromId);
    const toIdx = alive.findIndex((p) => p.playerId === toId);
    if (fromIdx === -1 || toIdx === -1) return Number.POSITIVE_INFINITY;

    const cw = (toIdx - fromIdx + n) % n;
    const ccw = (fromIdx - toIdx + n) % n;
    return Math.min(cw, ccw);
  }

  /**
   * Full Sanguosha distance from `from` to `to`, including:
   * - base circular seat distance
   * - `from`'s -1 horse (`minusHorse`)
   * - `to`'s +1 horse (`plusHorse`)
   * - ModifierEngine `distanceFrom` (e.g. 马术) and `distanceTo` hooks
   * Minimum effective distance between distinct players is always 1.
   */
  getDistance(
    state: GameState,
    modifiers: ModifierEngine,
    fromId: string,
    toId: string
  ): number {
    if (fromId === toId) return 0;
    const from = state.playerMap.get(fromId);
    const to = state.playerMap.get(toId);
    if (!from || !to || !from.alive || !to.alive) {
      return Number.POSITIVE_INFINITY;
    }

    let dist = this.getSeatDistance(state, fromId, toId);

    // Horse modifiers
    if (from.equips.minusHorse) {
      dist -= 1;
    }
    if (to.equips.plusHorse) {
      dist += 1;
    }

    // Skill / dynamic modifiers
    dist += modifiers.getDistanceFromModifier(state, from, to);
    dist += modifiers.getDistanceToModifier(state, from, to);

    return Math.max(1, dist);
  }

  /**
   * Checks whether `targetId` is within `attackerId`'s attack range.
   */
  isInAttackRange(
    state: GameState,
    modifiers: ModifierEngine,
    attackerId: string,
    targetId: string
  ): boolean {
    if (attackerId === targetId) return false;
    const attacker = state.playerMap.get(attackerId);
    const target = state.playerMap.get(targetId);
    if (!attacker || !target || !attacker.alive || !target.alive) return false;

    const range = modifiers.getAttackRange(state, attacker);
    const dist = this.getDistance(state, modifiers, attackerId, targetId);
    return dist <= range;
  }
}
