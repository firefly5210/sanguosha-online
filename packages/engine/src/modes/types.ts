import type {
  GameModeId,
  PlayerRelation,
  RoleId,
  VictoryResult,
} from '@sgs/shared';
import type { GameState } from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';

/**
 * 2~8 player pluggable game mode contract.
 * V1 ships `duel-1v1`; future modes (doudizhu-3p, rank-2v2, identity)
 * plug directly into this interface without changing core engine code.
 */
export interface GameModePlugin {
  readonly id: GameModeId;
  readonly name: string;
  readonly minPlayers: number;
  readonly maxPlayers: number;

  assignRoles(playerIds: string[]): Record<string, RoleId>;
  getRelation(
    state: GameState,
    viewerId: string,
    targetId: string
  ): PlayerRelation;
  /** Optional teammate hand visibility (e.g. rank-2v2 returns true for allies). */
  canSeeHand?(state: GameState, viewerId: string, targetId: string): boolean;
  /** Draft phase: general selection (random5 / free_pick / landlord bid, etc.). */
  runDraft(engine: GameEngine): Promise<void>;
  /** Deal initial hands, apply mode balance rules (1v1 P2 +1 card / lord +1 hp), run mulligans. */
  setupInitialState(engine: GameEngine): Promise<void>;
  /** Called immediately after a player dies (rewards/penalties, role reveals, etc.). */
  onPlayerDeath(
    engine: GameEngine,
    victimId: string,
    killerId?: string
  ): Promise<void>;
  /** Evaluates victory conditions; returns null if match continues. */
  checkVictory(state: GameState): VictoryResult | null;
}
