import { CARD_DEFS, type Suit, type VirtualCard } from '@sgs/shared';
import type { CardUseContext, GameState, PlayerState } from './GameState.js';
import type { ModifierSkillDef, SkillDef } from '../skills/types.js';
import {
  getPlayerEquipSkills,
  getPlayerGeneralSkills,
} from '../skills/registry.js';

interface ActiveModifierEntry {
  owner: PlayerState;
  skill: SkillDef;
  modifier: ModifierSkillDef;
  isGeneralSkill: boolean;
}

/**
 * Dynamic rule modifier calculator (WuMingSha-style).
 * Computes live stats and rule overrides without mutating base fields.
 */
export class ModifierEngine {
  /**
   * Checks whether `player`'s non-locked general skills are currently disabled
   * (e.g. via 界马超 铁骑 or 界关羽 义绝).
   */
  isNonLockedSkillsDisabled(state: GameState, player: PlayerState): boolean {
    if (player.turnFlags['sealed_non_locked'] === true) {
      return true;
    }
    // Check locked modifiers that disable non-locked skills (avoid recursion by only checking locked/equip)
    for (const p of state.players) {
      if (!p.alive) continue;
      for (const s of getPlayerGeneralSkills(p)) {
        if (!s.locked || !s.modifier?.disableNonLockedSkills) continue;
        if (s.modifier.global || p.playerId === player.playerId) {
          if (s.modifier.disableNonLockedSkills(state, p, player)) {
            return true;
          }
        }
      }
    }
    return false;
  }

  /**
   * Collects all active modifier entries applicable to `subject`.
   */
  private getApplicableModifiers(
    state: GameState,
    subject: PlayerState
  ): ActiveModifierEntry[] {
    const entries: ActiveModifierEntry[] = [];

    for (const owner of state.players) {
      if (!owner.alive) continue;
      const ownerSealed = this.isNonLockedSkillsDisabled(state, owner);

      for (const skill of getPlayerGeneralSkills(owner)) {
        if (!skill.modifier) continue;
        if (!skill.locked && ownerSealed) continue;
        if (skill.modifier.global || owner.playerId === subject.playerId) {
          entries.push({
            owner,
            skill,
            modifier: skill.modifier,
            isGeneralSkill: true,
          });
        }
      }

      for (const { skill } of getPlayerEquipSkills(owner)) {
        if (!skill.modifier) continue;
        if (skill.modifier.global || owner.playerId === subject.playerId) {
          entries.push({
            owner,
            skill,
            modifier: skill.modifier,
            isGeneralSkill: false,
          });
        }
      }
    }

    return entries;
  }

  /** Base attack range is 1 (or equipped weapon's attackRange), plus modifier deltas. Minimum 1. */
  getAttackRange(state: GameState, player: PlayerState): number {
    let base = 1;
    if (player.equips.weapon) {
      const def = CARD_DEFS[player.equips.weapon.name];
      if (typeof def.attackRange === 'number') {
        base = def.attackRange;
      }
    }
    let delta = 0;
    for (const { owner, modifier } of this.getApplicableModifiers(state, player)) {
      if (modifier.attackRangeDelta) {
        delta += modifier.attackRangeDelta(state, owner, player);
      }
    }
    return Math.max(1, base + delta);
  }

  /** Sum of distance-from modifiers (e.g. 马术 -1). */
  getDistanceFromModifier(
    state: GameState,
    from: PlayerState,
    to: PlayerState
  ): number {
    let delta = 0;
    for (const { owner, modifier } of this.getApplicableModifiers(state, from)) {
      if (modifier.distanceFromDelta) {
        delta += modifier.distanceFromDelta(state, owner, from, to);
      }
    }
    return delta;
  }

  /** Sum of distance-to modifiers. */
  getDistanceToModifier(
    state: GameState,
    from: PlayerState,
    to: PlayerState
  ): number {
    let delta = 0;
    for (const { owner, modifier } of this.getApplicableModifiers(state, to)) {
      if (modifier.distanceToDelta) {
        delta += modifier.distanceToDelta(state, owner, from, to);
      }
    }
    return delta;
  }

  /** True if `player` has unlimited distance when using `card` (optionally on `target`). */
  hasUnlimitedDistance(
    state: GameState,
    player: PlayerState,
    card: VirtualCard,
    target?: PlayerState
  ): boolean {
    for (const { owner, modifier } of this.getApplicableModifiers(state, player)) {
      if (modifier.unlimitedDistance?.(state, owner, player, card, target)) {
        return true;
      }
    }
    return false;
  }

  /** Play-phase slash usage limit (default 1 + deltas). */
  getSlashLimit(state: GameState, player: PlayerState): number {
    let limit = 1;
    for (const { owner, modifier } of this.getApplicableModifiers(state, player)) {
      if (modifier.slashLimitDelta) {
        limit += modifier.slashLimitDelta(state, owner, player);
      }
    }
    return Math.max(0, limit);
  }

  /** True if `player` can use `card` bypassing slash count limit (e.g. 诸葛连弩, 成略). */
  bypassesSlashLimit(
    state: GameState,
    player: PlayerState,
    card: VirtualCard
  ): boolean {
    for (const { owner, modifier } of this.getApplicableModifiers(state, player)) {
      if (modifier.bypassSlashLimit?.(state, owner, player, card)) {
        return true;
      }
    }
    return false;
  }

  /** Maximum hand cards retained at discard phase (base hp, or overridden base + deltas). */
  getMaxHandCards(state: GameState, player: PlayerState): number {
    let base = Math.max(0, player.hp);
    let overrideBase: number | undefined;
    let delta = 0;

    for (const { owner, modifier } of this.getApplicableModifiers(state, player)) {
      if (modifier.maxHandCardsBase) {
        const val = modifier.maxHandCardsBase(state, owner, player);
        if (typeof val === 'number') {
          overrideBase =
            overrideBase === undefined ? val : Math.max(overrideBase, val);
        }
      }
      if (modifier.maxHandCardsDelta) {
        delta += modifier.maxHandCardsDelta(state, owner, player);
      }
    }

    if (typeof player.turnFlags['max_hand_cards_delta'] === 'number') {
      delta += player.turnFlags['max_hand_cards_delta'] as number;
    }

    return Math.max(0, (overrideBase ?? base) + delta);
  }

  /** Extra cards drawn during draw phase (base is 2). */
  getExtraDrawCount(state: GameState, player: PlayerState): number {
    let extra = 0;
    for (const { owner, modifier } of this.getApplicableModifiers(state, player)) {
      if (modifier.extraDrawCount) {
        extra += modifier.extraDrawCount(state, owner, player);
      }
    }
    return extra;
  }

  /** True if `player` draws from the bottom of drawPile (许攸 寸目). */
  drawsFromBottom(state: GameState, player: PlayerState): boolean {
    for (const { owner, modifier } of this.getApplicableModifiers(state, player)) {
      if (modifier.drawFromBottom?.(state, owner, player)) {
        return true;
      }
    }
    return false;
  }

  /** Extra targets allowed for `sha` (e.g. 方天画戟 +2). */
  getExtraSlashTargets(
    state: GameState,
    player: PlayerState,
    card: VirtualCard
  ): number {
    let extra = 0;
    for (const { owner, modifier } of this.getApplicableModifiers(state, player)) {
      if (modifier.extraSlashTargets) {
        extra += modifier.extraSlashTargets(state, owner, player, card);
      }
    }
    return Math.max(0, extra);
  }

  /** Extra targets allowed for any card. */
  getExtraCardTargets(
    state: GameState,
    player: PlayerState,
    card: VirtualCard
  ): number {
    let extra = 0;
    for (const { owner, modifier } of this.getApplicableModifiers(state, player)) {
      if (modifier.extraCardTargets) {
        extra += modifier.extraCardTargets(state, owner, player, card);
      }
    }
    return Math.max(0, extra);
  }

  /** Checks whether `player` is allowed to target `target` with `card`. */
  canTarget(
    state: GameState,
    player: PlayerState,
    card: VirtualCard,
    target: PlayerState
  ): boolean {
    for (const { owner, modifier } of this.getApplicableModifiers(state, target)) {
      if (modifier.canTarget?.(state, owner, player, card, target) === false) {
        return false;
      }
    }
    for (const { owner, modifier } of this.getApplicableModifiers(state, player)) {
      if (modifier.canTarget?.(state, owner, player, card, target) === false) {
        return false;
      }
    }
    return true;
  }

  /** True if `player` is prevented from using or playing hand cards (e.g. 界关羽 义绝). */
  cannotUseOrPlayHand(state: GameState, player: PlayerState): boolean {
    if (player.turnFlags['cannot_use_or_play_hand'] === true) {
      return true;
    }
    for (const { owner, modifier } of this.getApplicableModifiers(state, player)) {
      if (modifier.cannotUseOrPlayHand?.(state, owner, player)) {
        return true;
      }
    }
    return false;
  }

  /** True if `target` cannot respond to `card` used by `attacker`. */
  isUnrespondable(
    state: GameState,
    attacker: PlayerState,
    target: PlayerState,
    card: VirtualCard,
    useCtx?: CardUseContext
  ): boolean {
    if (useCtx?.unrespondableTargets.has(target.playerId)) {
      return true;
    }
    for (const { owner, modifier } of this.getApplicableModifiers(state, attacker)) {
      if (modifier.isUnrespondable?.(state, owner, attacker, target, card)) {
        return true;
      }
    }
    return false;
  }

  /** Returns set of forbidden suits for dodging `sha` (e.g. 谋黄忠 烈弓). */
  getForbiddenDodgeSuits(
    target: PlayerState,
    useCtx?: CardUseContext
  ): Set<Suit> | undefined {
    return useCtx?.forbiddenDodgeSuitsByTarget.get(target.playerId);
  }

  /** Number of 闪 required to dodge `sha` (default 1; 界吕布 无双 -> 2). */
  getRequiredShanCount(
    state: GameState,
    attacker: PlayerState,
    target: PlayerState,
    card: VirtualCard,
    useCtx?: CardUseContext
  ): number {
    let required = useCtx?.requiredShanCountByTarget.get(target.playerId) ?? 1;
    for (const { owner, modifier } of this.getApplicableModifiers(state, attacker)) {
      const val = modifier.requiredShanCount?.(
        state,
        owner,
        attacker,
        target,
        card
      );
      if (typeof val === 'number' && val > required) {
        required = val;
      }
    }
    return required;
  }

  /** Number of 杀 required per round in 决斗 (default 1; 界吕布 无双 -> 2). */
  getRequiredJuedouShaCount(
    state: GameState,
    asker: PlayerState,
    responder: PlayerState
  ): number {
    let required = 1;
    for (const { owner, modifier } of this.getApplicableModifiers(state, asker)) {
      const val = modifier.requiredJuedouShaCount?.(
        state,
        owner,
        asker,
        responder
      );
      if (typeof val === 'number' && val > required) {
        required = val;
      }
    }
    return required;
  }
}
