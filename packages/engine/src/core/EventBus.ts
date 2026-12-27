import type { CardUseContext, GameState, PlayerState } from './GameState.js';
import type { GameEngine } from './GameEngine.js';
import type {
  EngineEventMap,
  EngineEventName,
  SkillContext,
  TriggerHandlerDef,
} from '../skills/types.js';
import {
  getPlayerEquipSkills,
  getPlayerGeneralSkills,
} from '../skills/registry.js';

export interface SystemEventListener<K extends EngineEventName = EngineEventName> {
  id: string;
  event: K;
  priority: number;
  handler: (engine: GameEngine, payload: EngineEventMap[K]) => Promise<void>;
}

interface ResolvedTrigger<K extends EngineEventName> {
  kind: 'player' | 'system';
  seatOrder: number;
  priority: number;
  player?: PlayerState;
  skillId?: string;
  isGeneralSkill?: boolean;
  isLocked?: boolean;
  isArmor?: boolean;
  trigger?: TriggerHandlerDef<K>;
  systemListener?: SystemEventListener<K>;
}

/**
 * WuMingSha-style event bus with clockwise seat-priority dispatch.
 * Automatically queries alive players' general skills & equipped card triggers,
 * plus any static system listeners (e.g. 白银狮子 equip-lost heal).
 */
export class EventBus {
  private systemListeners = new Map<
    EngineEventName,
    SystemEventListener<EngineEventName>[]
  >();

  on<K extends EngineEventName>(
    event: K,
    id: string,
    handler: (engine: GameEngine, payload: EngineEventMap[K]) => Promise<void>,
    priority = 0
  ): void {
    const list = this.systemListeners.get(event) ?? [];
    // Prevent duplicate registrations by ID
    const existingIdx = list.findIndex((l) => l.id === id);
    const entry = {
      id,
      event,
      priority,
      handler,
    } as unknown as SystemEventListener<EngineEventName>;
    if (existingIdx >= 0) {
      list[existingIdx] = entry;
    } else {
      list.push(entry);
    }
    this.systemListeners.set(event, list);
  }

  off(event: EngineEventName, id: string): void {
    const list = this.systemListeners.get(event);
    if (!list) return;
    const idx = list.findIndex((l) => l.id === id);
    if (idx >= 0) list.splice(idx, 1);
  }

  private extractUseCtx<K extends EngineEventName>(
    payload: EngineEventMap[K]
  ): CardUseContext | undefined {
    const p = payload as unknown as { useCtx?: CardUseContext };
    return p?.useCtx;
  }

  /**
   * Emits an event in clockwise seat order starting from `startPlayerId`
   * (defaults to current active turn player).
   */
  async emit<K extends EngineEventName>(
    engine: GameEngine,
    event: K,
    payload: EngineEventMap[K],
    options?: { startPlayerId?: string }
  ): Promise<EngineEventMap[K]> {
    const state: GameState = engine.state;
    if (state.victory || state.aborted) return payload;

    const startId =
      options?.startPlayerId ??
      state.turn.activePlayerId ??
      state.players[0]?.playerId ??
      '';

    // Include all players in clockwise order (dead players are filtered unless trigger.allowDead)
    const allPlayers = state.players;
    const total = allPlayers.length;
    const originIdx = Math.max(
      0,
      allPlayers.findIndex((p) => p.playerId === startId)
    );
    const seatOrderedPlayers: PlayerState[] = [];
    for (let offset = 0; offset < total; offset++) {
      seatOrderedPlayers.push(allPlayers[(originIdx + offset) % total]);
    }

    const candidates: ResolvedTrigger<K>[] = [];

    // 1. Player general & equipment triggers
    for (let seatOrder = 0; seatOrder < seatOrderedPlayers.length; seatOrder++) {
      const player = seatOrderedPlayers[seatOrder];

      const generalSkills = getPlayerGeneralSkills(player);
      for (const skill of generalSkills) {
        if (!skill.triggers) continue;
        for (const trig of skill.triggers) {
          if (trig.event !== event) continue;
          candidates.push({
            kind: 'player',
            seatOrder,
            priority: trig.priority ?? 0,
            player,
            skillId: skill.id,
            isGeneralSkill: true,
            isLocked: Boolean(skill.locked),
            isArmor: false,
            trigger: trig as unknown as TriggerHandlerDef<K>,
          });
        }
      }

      const equipSkills = getPlayerEquipSkills(player);
      for (const { skill, slot } of equipSkills) {
        if (!skill.triggers) continue;
        for (const trig of skill.triggers) {
          if (trig.event !== event) continue;
          candidates.push({
            kind: 'player',
            seatOrder,
            priority: trig.priority ?? 0,
            player,
            skillId: skill.id,
            isGeneralSkill: false,
            isLocked: Boolean(skill.locked),
            isArmor: slot === 'armor',
            trigger: trig as unknown as TriggerHandlerDef<K>,
          });
        }
      }
    }

    // 2. System listeners
    const sysList = this.systemListeners.get(event) ?? [];
    for (const listener of sysList) {
      candidates.push({
        kind: 'system',
        seatOrder: -1,
        priority: listener.priority,
        systemListener: listener as unknown as SystemEventListener<K>,
      });
    }

    // Sort: system listeners with priority > 0 run first, otherwise clockwise seat order then priority desc
    candidates.sort((a, b) => {
      if (a.kind === 'system' && b.kind === 'system') {
        return b.priority - a.priority;
      }
      if (a.kind === 'system') {
        return a.priority >= 0 ? -1 : 1;
      }
      if (b.kind === 'system') {
        return b.priority >= 0 ? 1 : -1;
      }
      if (a.seatOrder !== b.seatOrder) {
        return a.seatOrder - b.seatOrder;
      }
      return b.priority - a.priority;
    });

    const useCtx = this.extractUseCtx(payload);

    for (const item of candidates) {
      if (state.victory || state.aborted) break;

      if (item.kind === 'system' && item.systemListener) {
        await item.systemListener.handler(engine, payload);
        continue;
      }

      const player = item.player!;
      const trig = item.trigger!;

      if (!player.alive && !trig.allowDead) continue;

      // Skip non-locked general skills if player's non-locked skills are sealed (铁骑 / 义绝)
      if (
        item.isGeneralSkill &&
        !item.isLocked &&
        engine.modifiers.isNonLockedSkillsDisabled(state, player)
      ) {
        continue;
      }

      // Skip armor triggers if armor is ignored by this card use (青釭剑)
      if (item.isArmor && useCtx?.ignoreArmorTargets.has(player.playerId)) {
        continue;
      }

      // Re-verify equipment is still equipped if this is an equipment trigger
      if (!item.isGeneralSkill) {
        const stillEquipped = getPlayerEquipSkills(player).some(
          (e) => e.skill.id === item.skillId
        );
        if (!stillEquipped) continue;
      }

      const ctx: SkillContext = {
        engine,
        state,
        owner: player,
        skillId: item.skillId!,
      };

      if (trig.canTrigger(ctx, payload)) {
        await trig.handler(ctx, payload);
      }
    }

    return payload;
  }
}
