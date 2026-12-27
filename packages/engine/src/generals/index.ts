import { BLANK_GENERAL_META } from '@sgs/shared';
import type { GeneralDef } from '../skills/types.js';
import { registerGeneral, registerGenerals } from '../skills/registry.js';
import { STAR_GENERALS } from './star/index.js';
import { CLASSIC_GENERALS } from './classic/index.js';

export const BLANK_GENERAL: GeneralDef = {
  id: 'blank',
  meta: BLANK_GENERAL_META,
  skills: [],
};

let initialized = false;

/**
 * Registers all built-in generals (star + classic + blank) into the global registry.
 * Safe to call multiple times (idempotent).
 */
export function registerAllGenerals(): void {
  if (initialized) return;
  initialized = true;
  registerGenerals(STAR_GENERALS);
  registerGenerals(CLASSIC_GENERALS);
  registerGeneral(BLANK_GENERAL);
}

// Register immediately on module import
registerAllGenerals();

export { STAR_GENERALS, CLASSIC_GENERALS };
