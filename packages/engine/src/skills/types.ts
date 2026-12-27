import type {
  CardInstance,
  CardName,
  CardZone,
  DamageElement,
  GeneralId,
  GeneralMeta,
  SkillMeta,
  SkillType,
  Suit,
  TurnPhase,
  UsableSkillOption,
  UseOrPlayCardReason,
  VirtualCard,
} from '@sgs/shared';
import type { CardUseContext, GameState, PlayerState } from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';

export interface CardMoveRecord {
  card: CardInstance;
  fromPlayerId?: string;
  fromZone: CardZone;
  fromExileTag?: string;
  toPlayerId?: string;
  toZone: CardZone;
  toExileTag?: string;
  reason?: string;
}

export interface EngineEventMap {
  game_start: Record<string, never>;
  round_start: { roundNumber: number };
  turn_start: { player: PlayerState };
  phase_start: { player: PlayerState; phase: TurnPhase; skip: boolean };
  phase_draw_modify: { player: PlayerState; drawCount: number };
  phase_end: { player: PlayerState; phase: TurnPhase };
  turn_end: { player: PlayerState };
  card_used: {
    player: PlayerState;
    virtualCard: VirtualCard;
    targets: PlayerState[];
    useCtx: CardUseContext;
  };
  card_responded: {
    player: PlayerState;
    virtualCard: VirtualCard;
    reason: UseOrPlayCardReason;
    usage: 'use' | 'play';
    sourcePlayerId?: string;
    targetPlayerId?: string;
  };
  after_target_specified: {
    player: PlayerState;
    target: PlayerState;
    virtualCard: VirtualCard;
    useCtx: CardUseContext;
  };
  target_confirmed: {
    player: PlayerState;
    target: PlayerState;
    virtualCard: VirtualCard;
    useCtx: CardUseContext;
  };
  card_missed: {
    player: PlayerState;
    target: PlayerState;
    virtualCard: VirtualCard;
    useCtx: CardUseContext;
    /** Set true by skills/weapons like 贯石斧 to force the slash to still deal damage. */
    overrideHit: boolean;
  };
  card_use_end: {
    player: PlayerState;
    virtualCard: VirtualCard;
    targets: PlayerState[];
    useCtx: CardUseContext;
  };
  damage_inflict: {
    source?: PlayerState;
    target: PlayerState;
    amount: number;
    element: DamageElement;
    virtualCard?: VirtualCard;
    useCtx?: CardUseContext;
    isChained: boolean;
    prevented: boolean;
  };
  damage_receive: {
    source?: PlayerState;
    target: PlayerState;
    amount: number;
    element: DamageElement;
    virtualCard?: VirtualCard;
    useCtx?: CardUseContext;
    isChained: boolean;
    prevented: boolean;
  };
  after_damage: {
    source?: PlayerState;
    target: PlayerState;
    amount: number;
    element: DamageElement;
    virtualCard?: VirtualCard;
    useCtx?: CardUseContext;
    isChained: boolean;
    sourceCards: CardInstance[];
  };
  after_damage_dealt: {
    source: PlayerState;
    target: PlayerState;
    amount: number;
    element: DamageElement;
    virtualCard?: VirtualCard;
    useCtx?: CardUseContext;
    isChained: boolean;
    sourceCards: CardInstance[];
  };
  after_hp_lost: {
    player: PlayerState;
    amount: number;
  };
  entering_dying: {
    player: PlayerState;
    source?: PlayerState;
  };
  leaving_dying: {
    player: PlayerState;
  };
  player_died: {
    victim: PlayerState;
    killer?: PlayerState;
  };
  judge_modify: {
    player: PlayerState;
    reason: string;
    card: CardInstance;
    modifiedBy?: PlayerState;
  };
  after_judge: {
    player: PlayerState;
    reason: string;
    card: CardInstance;
    success: boolean;
  };
  cards_moved: {
    moves: CardMoveRecord[];
  };
}

export type EngineEventName = keyof EngineEventMap;

export interface SkillContext {
  engine: GameEngine;
  state: GameState;
  /** The player who owns this skill or equipment. */
  owner: PlayerState;
  skillId: string;
}

export interface TriggerHandlerDef<K extends EngineEventName = EngineEventName> {
  event: K;
  /** Higher runs earlier within the same seat. Default 0. */
  priority?: number;
  /** Allow firing even if owner is dead (e.g. death triggers). Default false. */
  allowDead?: boolean;
  /** Optional quick check; return true if this trigger wants to execute. */
  canTrigger: (ctx: SkillContext, payload: EngineEventMap[K]) => boolean;
  /** Async execution body. */
  handler: (ctx: SkillContext, payload: EngineEventMap[K]) => Promise<void>;
}

export type AnyTriggerHandlerDef = {
  [K in EngineEventName]: TriggerHandlerDef<K>;
}[EngineEventName];

export interface ActiveSkillDef {
  /** Max times usable per play phase (default 1; set Infinity for unlimited). */
  maxUsesPerPhase?: number;
  /** Return null if currently unusable, or a UsableSkillOption describing valid cards/targets. */
  getOption: (ctx: SkillContext) => UsableSkillOption | null;
  /** Execute the active skill with validated selected cards and targets. */
  execute: (
    ctx: SkillContext,
    params: {
      selectedCards: CardInstance[];
      targetIds: string[];
    }
  ) => Promise<void>;
}

export interface ViewAsResponseContext {
  usage: 'use' | 'play';
  reason: UseOrPlayCardReason;
  requiredCardNames?: CardName[];
  requiredSuits?: Suit[];
  sourcePlayerId?: string;
  targetPlayerId?: string;
  forbiddenSuits?: Set<Suit>;
}

export interface ViewAsSkillDef {
  /** Return usable ViewAs options during the owner's play phase. */
  getPlayPhaseOptions?: (ctx: SkillContext) => UsableSkillOption[];
  /** Return usable ViewAs options during a response prompt (`use_or_play_card`). */
  getResponseOptions?: (
    ctx: SkillContext,
    reqCtx: ViewAsResponseContext
  ) => UsableSkillOption[];
  /** Convert selected physical cards into a VirtualCard. */
  buildVirtualCard: (
    ctx: SkillContext,
    selectedCards: CardInstance[],
    requestedCardName?: CardName
  ) => VirtualCard | null;
  /**
   * Optional callback fired right after this ViewAs skill creates a card use or response
   * (e.g. 神赵云 龙魂 2-card bonus, SP赵云 冲阵).
   */
  onUsed?: (
    ctx: SkillContext,
    params: {
      virtualCard: VirtualCard;
      useCtx?: CardUseContext;
      responseCtx?: ViewAsResponseContext;
    }
  ) => Promise<void>;
}

export interface ModifierSkillDef {
  /**
   * If true, this modifier is evaluated for ALL players (not only `owner`),
   * e.g. 神甘宁 劫营 granting bonuses to whichever player holds the 'ying' mark.
   */
  global?: boolean;
  /** Delta to attack range. */
  attackRangeDelta?: (state: GameState, owner: PlayerState, target: PlayerState) => number;
  /** Delta to distance calculated FROM `from` TO `to` (e.g. 马术 returns -1). */
  distanceFromDelta?: (
    state: GameState,
    owner: PlayerState,
    from: PlayerState,
    to: PlayerState
  ) => number;
  /** Delta to distance calculated TO `to` FROM `from` (e.g. +1 horse). */
  distanceToDelta?: (
    state: GameState,
    owner: PlayerState,
    from: PlayerState,
    to: PlayerState
  ) => number;
  /** True if `player` ignores distance when using `card` on `target`. */
  unlimitedDistance?: (
    state: GameState,
    owner: PlayerState,
    player: PlayerState,
    card: VirtualCard,
    target?: PlayerState
  ) => boolean;
  /** Delta to play-phase slash limit (e.g. +1). */
  slashLimitDelta?: (state: GameState, owner: PlayerState, player: PlayerState) => number;
  /** True if `player` bypasses slash count limit for `card` (e.g. 诸葛连弩, 许攸 成略). */
  bypassSlashLimit?: (
    state: GameState,
    owner: PlayerState,
    player: PlayerState,
    card: VirtualCard
  ) => boolean;
  /** Override base maxHandCards (e.g. 界周瑜 英姿 sets base = maxHp). Takes max of overrides if multiple. */
  maxHandCardsBase?: (
    state: GameState,
    owner: PlayerState,
    player: PlayerState
  ) => number | undefined;
  /** Delta to maxHandCards (e.g. 绝境 +2, 劫营 +1, 魄袭 -1). */
  maxHandCardsDelta?: (
    state: GameState,
    owner: PlayerState,
    player: PlayerState
  ) => number;
  /** Delta to draw phase card count (e.g. 英姿 +1, 劫营 +1). */
  extraDrawCount?: (
    state: GameState,
    owner: PlayerState,
    player: PlayerState
  ) => number;
  /** True if `player` draws from the bottom of drawPile (许攸 寸目). */
  drawFromBottom?: (
    state: GameState,
    owner: PlayerState,
    player: PlayerState
  ) => boolean;
  /** Extra targets allowed for `sha` (e.g. 方天画戟 +2). */
  extraSlashTargets?: (
    state: GameState,
    owner: PlayerState,
    player: PlayerState,
    card: VirtualCard
  ) => number;
  /** Extra targets allowed for any card. */
  extraCardTargets?: (
    state: GameState,
    owner: PlayerState,
    player: PlayerState,
    card: VirtualCard
  ) => number;
  /** Return false to forbid `player` targeting `target` with `card`. */
  canTarget?: (
    state: GameState,
    owner: PlayerState,
    player: PlayerState,
    card: VirtualCard,
    target: PlayerState
  ) => boolean;
  /** True if `target` cannot respond to `card` used by `attacker` (e.g. 诈降 red sha). */
  isUnrespondable?: (
    state: GameState,
    owner: PlayerState,
    attacker: PlayerState,
    target: PlayerState,
    card: VirtualCard
  ) => boolean;
  /** True if `player`'s non-locked skills are sealed. */
  disableNonLockedSkills?: (
    state: GameState,
    owner: PlayerState,
    player: PlayerState
  ) => boolean;
  /** True if `player` cannot use or play hand cards (e.g. 界关羽 义绝 black). */
  cannotUseOrPlayHand?: (
    state: GameState,
    owner: PlayerState,
    player: PlayerState
  ) => boolean;
  /** Override required 闪 count for `sha` (e.g. 界吕布 无双 -> 2). */
  requiredShanCount?: (
    state: GameState,
    owner: PlayerState,
    attacker: PlayerState,
    target: PlayerState,
    card: VirtualCard
  ) => number | undefined;
  /** Override required 杀 count in 决斗 (e.g. 界吕布 无双 -> 2). */
  requiredJuedouShaCount?: (
    state: GameState,
    owner: PlayerState,
    asker: PlayerState,
    responder: PlayerState
  ) => number | undefined;
}

export interface SkillDef {
  id: string;
  nameZh: string;
  type: SkillType;
  locked?: boolean;
  isSwitch?: boolean;
  descriptionZh: string;
  triggers?: AnyTriggerHandlerDef[];
  active?: ActiveSkillDef;
  viewAs?: ViewAsSkillDef;
  modifier?: ModifierSkillDef;
}

export interface GeneralDef {
  id: GeneralId;
  meta: GeneralMeta;
  skills: SkillDef[];
}

export function skillMetaFromDef(def: SkillDef): SkillMeta {
  return {
    id: def.id,
    nameZh: def.nameZh,
    type: def.type,
    locked: def.locked,
    descriptionZh: def.descriptionZh,
  };
}
