import type {
  CreateGameEngineFn,
  EngineCallbacks,
  EngineMatchConfig,
  GameEngineHandle,
  InteractionPort,
} from '@sgs/shared';
import { GameEngine } from './core/GameEngine.js';

/**
 * Primary engine factory matching `CreateGameEngineFn` in `@sgs/shared`.
 */
export const createGameEngine: CreateGameEngineFn = (
  config: EngineMatchConfig,
  port: InteractionPort,
  callbacks: EngineCallbacks
): GameEngineHandle => {
  return new GameEngine(config, port, callbacks);
};

// Core classes & state types
export { GameEngine } from './core/GameEngine.js';
export * from './core/GameState.js';
export * from './core/GameError.js';
export * from './core/SeatRing.js';
export * from './core/CardPile.js';
export * from './core/EventBus.js';
export * from './core/ModifierEngine.js';
export * from './core/InteractionPort.js';
export * from './core/StateProjector.js';

// Atomic action pipelines
export * from './actions/card-move.js';
export * from './actions/card-response.js';
export * from './actions/card-use.js';
export * from './actions/damage.js';
export * from './actions/hp.js';
export * from './actions/judge.js';
export * from './actions/nullification.js';
export * from './actions/turn.js';

// Cards & Junzheng deck
export * from './cards/deck-junzheng.js';
export * from './cards/basic.js';
export * from './cards/tricks-normal.js';
export * from './cards/tricks-delayed.js';
export * from './cards/equips-weapon.js';
export * from './cards/equips-armor.js';
export * from './cards/equips-horse.js';

// Skills & Generals registries + helpers
export * from './skills/types.js';
export * from './skills/registry.js';
export * from './skills/helpers.js';
export * from './generals/index.js';

// Modes
export * from './modes/types.js';
export * from './modes/registry.js';
export * from './modes/duel-1v1.js';

// AI
export { HeuristicAI } from './ai/HeuristicAI.js';
