import type { CardInstance, CardName, DamageElement } from './card.js';
import type { GeneralId } from './general.js';

export interface FxEventBase {
  id: string;
  timestamp: number;
}

export interface CardUseFxEvent extends FxEventBase {
  type: 'card_use';
  playerId: string;
  card: CardInstance;
  virtualName?: CardName;
  virtualElement?: DamageElement;
  targetIds: string[];
  skillId?: string;
}

export interface LineTargetFxEvent extends FxEventBase {
  type: 'line_target';
  fromPlayerId: string;
  toPlayerIds: string[];
  color?: 'red' | 'gold' | 'blue' | 'purple';
  labelZh?: string;
}

export interface DamageFxEvent extends FxEventBase {
  type: 'damage';
  fromPlayerId?: string;
  toPlayerId: string;
  amount: number;
  element: DamageElement;
  chained?: boolean;
}

export interface HealFxEvent extends FxEventBase {
  type: 'heal';
  playerId: string;
  amount: number;
}

export interface ChainToggleFxEvent extends FxEventBase {
  type: 'chain_toggle';
  playerId: string;
  chained: boolean;
}

export interface JudgeResultFxEvent extends FxEventBase {
  type: 'judge_result';
  playerId: string;
  reason: string;
  card: CardInstance;
  success: boolean;
  modifiedByPlayerId?: string;
}

export interface SkillTriggerFxEvent extends FxEventBase {
  type: 'skill_trigger';
  playerId: string;
  generalId: GeneralId;
  skillId: string;
  skillNameZh: string;
  /** Audio manifest key, typically "<generalId>_<skillId>". */
  voiceKey?: string;
}

export interface DeathFxEvent extends FxEventBase {
  type: 'death';
  playerId: string;
  generalId: GeneralId;
  killerPlayerId?: string;
  /** Audio manifest key, typically "<generalId>_die". */
  voiceKey?: string;
}

export interface BannerFxEvent extends FxEventBase {
  type: 'banner';
  textZh: string;
  tone?: 'info' | 'warning' | 'victory' | 'phase';
}

export interface DrawCardsFxEvent extends FxEventBase {
  type: 'draw_cards';
  playerId: string;
  count: number;
  fromBottom?: boolean;
}

export interface DiscardCardsFxEvent extends FxEventBase {
  type: 'discard_cards';
  playerId: string;
  cards: CardInstance[];
}

export type FxEvent =
  | CardUseFxEvent
  | LineTargetFxEvent
  | DamageFxEvent
  | HealFxEvent
  | ChainToggleFxEvent
  | JudgeResultFxEvent
  | SkillTriggerFxEvent
  | DeathFxEvent
  | BannerFxEvent
  | DrawCardsFxEvent
  | DiscardCardsFxEvent;
