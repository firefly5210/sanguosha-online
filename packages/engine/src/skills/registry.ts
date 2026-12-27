import type { CardName, GeneralId } from '@sgs/shared';
import type { PlayerState } from '../core/GameState.js';
import type { GeneralDef, SkillDef } from './types.js';

const generalRegistry = new Map<GeneralId, GeneralDef>();
const skillRegistry = new Map<string, SkillDef>();
const equipSkillRegistry = new Map<CardName, SkillDef>();

export function registerSkill(skill: SkillDef): void {
  skillRegistry.set(skill.id, skill);
}

export function getSkillDef(skillId: string): SkillDef | undefined {
  return skillRegistry.get(skillId);
}

export function registerEquipSkill(cardName: CardName, skill: SkillDef): void {
  equipSkillRegistry.set(cardName, skill);
  skillRegistry.set(skill.id, skill);
}

export function getEquipSkillDef(cardName: CardName): SkillDef | undefined {
  return equipSkillRegistry.get(cardName);
}

export function registerGeneral(general: GeneralDef): void {
  generalRegistry.set(general.id, general);
  for (const skill of general.skills) {
    registerSkill(skill);
  }
}

export function registerGenerals(generals: readonly GeneralDef[]): void {
  for (const g of generals) {
    registerGeneral(g);
  }
}

export function getGeneralDef(id: GeneralId): GeneralDef | undefined {
  return generalRegistry.get(id);
}

export function getAllRegisteredGenerals(includeBlank = false): GeneralDef[] {
  const list: GeneralDef[] = [];
  for (const g of generalRegistry.values()) {
    if (!includeBlank && g.id === 'blank') continue;
    list.push(g);
  }
  return list;
}

export function getRegisteredGeneralIds(includeBlank = false): GeneralId[] {
  return getAllRegisteredGenerals(includeBlank).map((g) => g.id);
}

/**
 * Returns all SkillDefs owned by a player (innate general skills + extraSkills).
 * Does NOT include equipment skills (those are fetched separately so armor-ignore
 * and non-locked-skill sealing rules stay crystal clear).
 */
export function getPlayerGeneralSkills(player: PlayerState): SkillDef[] {
  const result: SkillDef[] = [];
  const seen = new Set<string>();

  if (player.generalId) {
    const gen = generalRegistry.get(player.generalId);
    if (gen) {
      for (const s of gen.skills) {
        if (!seen.has(s.id)) {
          seen.add(s.id);
          result.push(s);
        }
      }
    }
  }

  for (const extraId of player.extraSkills) {
    if (seen.has(extraId)) continue;
    const s = skillRegistry.get(extraId);
    if (s) {
      seen.add(extraId);
      result.push(s);
    }
  }

  return result;
}

/**
 * Returns equipment SkillDefs currently equipped by a player (weapon + armor).
 */
export function getPlayerEquipSkills(
  player: PlayerState,
  options?: { ignoreArmor?: boolean }
): { skill: SkillDef; slot: 'weapon' | 'armor' }[] {
  const result: { skill: SkillDef; slot: 'weapon' | 'armor' }[] = [];
  if (player.equips.weapon) {
    const ws = equipSkillRegistry.get(player.equips.weapon.name);
    if (ws) result.push({ skill: ws, slot: 'weapon' });
  }
  if (player.equips.armor && !options?.ignoreArmor) {
    const as = equipSkillRegistry.get(player.equips.armor.name);
    if (as) result.push({ skill: as, slot: 'armor' });
  }
  return result;
}
