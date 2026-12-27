import type { GameModeId } from '@sgs/shared';
import type { GameModePlugin } from './types.js';
import { duel1v1Mode } from './duel-1v1.js';

const modeRegistry = new Map<GameModeId, GameModePlugin>();

export function registerGameMode(mode: GameModePlugin): void {
  modeRegistry.set(mode.id, mode);
}

export function getGameMode(id: GameModeId): GameModePlugin {
  const mode = modeRegistry.get(id);
  if (!mode) {
    throw new Error(`Unsupported game mode: ${id}`);
  }
  return mode;
}

export function getAllGameModes(): GameModePlugin[] {
  return [...modeRegistry.values()];
}

// Register built-in V1 mode
registerGameMode(duel1v1Mode);
