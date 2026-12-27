import type {
  CardInstance,
  CardName,
  CardPickerReason,
  CardPickerRequest,
  CardPickerSection,
  ChoiceOption,
  ChooseCardsReason,
  ChooseCardsRequest,
  ChooseOptionRequest,
  ChooseTargetRequest,
  DamageElement,
  GeneralId,
  VirtualCard,
} from '@sgs/shared';
import {
  findCardOnPlayer,
  getPlayerEquipList,
  type PlayerState,
} from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import { nextRequestId } from '../core/InteractionPort.js';
import {
  discardCards as rawDiscardCards,
  drawCards as rawDrawCards,
  exileCards as rawExileCards,
  moveCards as rawMoveCards,
  returnExileCards as rawReturnExileCards,
  type CardMoveSpec,
} from '../actions/card-move.js';
import { dealDamage as rawDealDamage, type DealDamageParams } from '../actions/damage.js';
import {
  loseHp as rawLoseHp,
  loseMaxHp as rawLoseMaxHp,
  recoverHp as rawRecoverHp,
} from '../actions/hp.js';
import { runJudge as rawRunJudge, type JudgeResult } from '../actions/judge.js';
import { useCard } from '../actions/card-use.js';

export { rawMoveCards as moveCards };
export { rawDrawCards as drawCards };
export { rawDiscardCards as discardCards };
export { rawExileCards as exileCards };
export { rawReturnExileCards as returnExileCards };
export { rawDealDamage as dealDamage };
export { rawLoseHp as loseHp };
export { rawLoseMaxHp as loseMaxHp };
export { rawRecoverHp as recoverHp };
export { rawRunJudge as runJudge };
export type { CardMoveSpec, DealDamageParams, JudgeResult };

/** Emits a skill_trigger FX event and appends a skill log entry. */
export function emitSkillFx(
  engine: GameEngine,
  player: PlayerState,
  skillId: string,
  skillNameZh: string,
  logText?: string
): void {
  const generalId: GeneralId = player.generalId ?? 'blank';
  engine.emitFx({
    type: 'skill_trigger',
    playerId: player.playerId,
    generalId,
    skillId,
    skillNameZh,
    voiceKey: `${generalId}_${skillId}`,
  });
  engine.log(
    logText ?? `${engine.getPlayerDisplayName(player)} 发动了【${skillNameZh}】！`,
    'skill'
  );
}

// ============================================================================
// Marks, Switch States, Turn Flags & Phase Flags
// ============================================================================

export function setMark(
  engine: GameEngine,
  player: PlayerState,
  key: string,
  labelZh: string,
  value: number | string | string[] | boolean,
  isPublic = true
): void {
  player.marks[key] = { key, labelZh, value, public: isPublic };
  engine.notifyStateChange();
}

export function getMark<T = number | string | string[] | boolean>(
  player: PlayerState,
  key: string
): T | undefined {
  return player.marks[key]?.value as T | undefined;
}

export function addMark(
  engine: GameEngine,
  player: PlayerState,
  key: string,
  labelZh: string,
  delta = 1,
  isPublic = true
): number {
  const current =
    typeof player.marks[key]?.value === 'number'
      ? (player.marks[key].value as number)
      : 0;
  const next = current + delta;
  if (next <= 0) {
    delete player.marks[key];
  } else {
    player.marks[key] = { key, labelZh, value: next, public: isPublic };
  }
  engine.notifyStateChange();
  return Math.max(0, next);
}

export function removeMark(
  engine: GameEngine,
  player: PlayerState,
  key: string
): void {
  if (key in player.marks) {
    delete player.marks[key];
    engine.notifyStateChange();
  }
}

export function setTurnFlag<T>(
  player: PlayerState,
  key: string,
  value: T
): void {
  player.turnFlags[key] = value;
}

export function getTurnFlag<T>(
  player: PlayerState,
  key: string
): T | undefined {
  return player.turnFlags[key] as T | undefined;
}

export function setPhaseFlag<T>(
  player: PlayerState,
  key: string,
  value: T
): void {
  player.phaseFlags[key] = value;
}

export function getPhaseFlag<T>(
  player: PlayerState,
  key: string
): T | undefined {
  return player.phaseFlags[key] as T | undefined;
}

export function getSkillUsedCount(player: PlayerState, skillId: string): number {
  const key = `skill_used_${skillId}`;
  return typeof player.phaseFlags[key] === 'number'
    ? (player.phaseFlags[key] as number)
    : 0;
}

export function incrementSkillUsedCount(
  player: PlayerState,
  skillId: string
): number {
  const key = `skill_used_${skillId}`;
  const next = getSkillUsedCount(player, skillId) + 1;
  player.phaseFlags[key] = next;
  player.turnFlags[key] =
    (typeof player.turnFlags[key] === 'number'
      ? (player.turnFlags[key] as number)
      : 0) + 1;
  return next;
}

export function getSwitchState(
  player: PlayerState,
  skillId: string
): 'yang' | 'yin' {
  return player.switchStates[skillId] ?? 'yang';
}

export function toggleSwitchState(
  engine: GameEngine,
  player: PlayerState,
  skillId: string
): 'yang' | 'yin' {
  const next = getSwitchState(player, skillId) === 'yang' ? 'yin' : 'yang';
  player.switchStates[skillId] = next;
  engine.notifyStateChange();
  return next;
}

/** Grants temporary hand visibility (e.g. 神甘宁 魄袭). Always clear in `finally`. */
export function addTempHandPeek(
  engine: GameEngine,
  viewerId: string,
  targetPlayerId: string
): void {
  let set = engine.state.tempHandPeek.get(viewerId);
  if (!set) {
    set = new Set();
    engine.state.tempHandPeek.set(viewerId, set);
  }
  set.add(targetPlayerId);
  engine.notifyStateChange();
}

export function clearTempHandPeek(
  engine: GameEngine,
  viewerId: string,
  targetPlayerId?: string
): void {
  if (!targetPlayerId) {
    engine.state.tempHandPeek.delete(viewerId);
  } else {
    const set = engine.state.tempHandPeek.get(viewerId);
    set?.delete(targetPlayerId);
    if (set && set.size === 0) {
      engine.state.tempHandPeek.delete(viewerId);
    }
  }
  engine.notifyStateChange();
}

/**
 * Reveals the top `count` cards of drawPile, logs them, and moves them to discardPile
 * (used by 谋黄忠 烈弓).
 */
export async function revealTopCards(
  engine: GameEngine,
  count: number,
  reason = 'reveal'
): Promise<CardInstance[]> {
  if (count <= 0) return [];
  const { state } = engine;
  const revealed = engine.pile.draw(state, count, 'top');
  if (revealed.length === 0) return [];

  for (const card of revealed) {
    state.processingCards.push({
      card,
      labelZh: '亮出',
    });
  }
  engine.notifyStateChange();

  // Move revealed cards from processing to discardPile
  const specs: CardMoveSpec[] = revealed.map((card) => ({
    card,
    fromZone: 'processing',
    toZone: 'discard_pile',
    reason,
  }));
  await rawMoveCards(engine, specs, { skipEvent: true });
  return revealed;
}

/**
 * Uses a virtual card programmatically (e.g. 界吕布 利驭 virtual 决斗).
 */
export async function useVirtualCard(
  engine: GameEngine,
  user: PlayerState,
  cardName: CardName,
  targets: PlayerState[],
  options?: {
    element?: DamageElement;
    skillId?: string;
    ignoreSlashLimit?: boolean;
    ignoreDistance?: boolean;
  }
): Promise<void> {
  const virtualCard: VirtualCard = {
    name: cardName,
    element: options?.element,
    suit: 'none',
    color: 'none',
    sourceCards: [],
    skillId: options?.skillId,
  };
  await useCard(engine, user, virtualCard, targets.map((t) => t.playerId), {
    ignoreSlashLimit: options?.ignoreSlashLimit ?? true,
    ignoreDistance: options?.ignoreDistance ?? true,
  });
}

// ============================================================================
// Typed Interactive Prompts for Skills & Cards
// ============================================================================

export async function askYesNo(
  engine: GameEngine,
  player: PlayerState,
  reason: string,
  promptText: string,
  titleZh?: string
): Promise<boolean> {
  return engine.promptYesNo(player.playerId, reason, promptText, titleZh);
}

export async function askChooseOption(
  engine: GameEngine,
  player: PlayerState,
  params: {
    reason: string;
    titleZh?: string;
    promptText: string;
    options: ChoiceOption[];
    cancellable?: boolean;
  }
): Promise<string | null> {
  const req: ChooseOptionRequest = {
    kind: 'choose_option',
    requestId: nextRequestId(engine.state),
    playerId: player.playerId,
    timeoutMs: engine.getPromptTimeoutMs(),
    promptText: params.promptText,
    cancellable: params.cancellable ?? false,
    reason: params.reason,
    titleZh: params.titleZh,
    options: params.options,
  };
  const resp = await engine.ask(player.playerId, req);
  if (resp.cancelled) return null;
  return resp.optionId;
}

export async function askChooseCards(
  engine: GameEngine,
  player: PlayerState,
  params: {
    reason: ChooseCardsReason;
    promptText: string;
    minCount: number;
    maxCount: number;
    validCards: CardInstance[];
    zones?: ('hand' | 'equip')[];
    sameSuitRequired?: boolean;
    distinctSuitsRequired?: boolean;
    cancellable?: boolean;
  }
): Promise<CardInstance[]> {
  if (params.validCards.length < params.minCount) return [];
  const req: ChooseCardsRequest = {
    kind: 'choose_cards',
    requestId: nextRequestId(engine.state),
    playerId: player.playerId,
    timeoutMs: engine.getPromptTimeoutMs(),
    promptText: params.promptText,
    cancellable: params.cancellable ?? false,
    reason: params.reason,
    minCount: params.minCount,
    maxCount: Math.min(params.maxCount, params.validCards.length),
    validCardIds: params.validCards.map((c) => c.id),
    zones: params.zones ?? ['hand'],
    sameSuitRequired: params.sameSuitRequired,
    distinctSuitsRequired: params.distinctSuitsRequired,
  };
  const resp = await engine.ask(player.playerId, req);
  if (resp.cancelled || resp.selectedCardIds.length === 0) return [];
  const selected: CardInstance[] = [];
  for (const id of resp.selectedCardIds) {
    const found = findCardOnPlayer(player, id);
    if (found) selected.push(found.card);
  }
  return selected;
}

export async function askChooseTarget(
  engine: GameEngine,
  player: PlayerState,
  params: {
    reason: string;
    promptText: string;
    validTargets: PlayerState[];
    minTargets?: number;
    maxTargets?: number;
    cancellable?: boolean;
  }
): Promise<PlayerState[]> {
  const minT = params.minTargets ?? 1;
  const maxT = Math.min(params.maxTargets ?? 1, params.validTargets.length);
  if (params.validTargets.length < minT) return [];

  const req: ChooseTargetRequest = {
    kind: 'choose_target',
    requestId: nextRequestId(engine.state),
    playerId: player.playerId,
    timeoutMs: engine.getPromptTimeoutMs(),
    promptText: params.promptText,
    cancellable: params.cancellable ?? false,
    reason: params.reason,
    minTargets: minT,
    maxTargets: maxT,
    validTargetIds: params.validTargets.map((p) => p.playerId),
  };

  const resp = await engine.ask(player.playerId, req);
  if (resp.cancelled || resp.targetIds.length === 0) return [];
  return resp.targetIds
    .map((id) => engine.state.playerMap.get(id))
    .filter((p): p is PlayerState => Boolean(p));
}

export interface CardPickerResolvedChoice {
  pickId: string;
  ownerPlayerId?: string;
  zone: 'hand' | 'equip' | 'judge' | 'processing';
  card: CardInstance;
}

export interface BuildTargetPickerOptions {
  reason: CardPickerReason;
  titleZh: string;
  promptText: string;
  target: PlayerState;
  zones: ('hand' | 'equip' | 'judge')[];
  minSelect?: number;
  maxSelect?: number;
  cancellable?: boolean;
  revealHand?: boolean;
  /** Optional extra sections (e.g. self hand for 神甘宁 魄袭). */
  extraTargets?: {
    player: PlayerState;
    zones: ('hand' | 'equip' | 'judge')[];
    revealHand?: boolean;
    labelPrefix?: string;
  }[];
  distinctSuits?: boolean;
  /** Optional filter predicate for cards allowed to be picked. */
  cardFilter?: (card: CardInstance, zone: 'hand' | 'equip' | 'judge') => boolean;
}

/**
 * Builds a cheat-proof `card_picker` prompt (opaque pickIds for hidden hand cards!)
 * and resolves the player's selections back to authoritative `{ card, ownerPlayerId, zone }` items.
 */
export async function askCardPicker(
  engine: GameEngine,
  chooser: PlayerState,
  opts: BuildTargetPickerOptions
): Promise<CardPickerResolvedChoice[]> {
  const pickMap = new Map<string, CardPickerResolvedChoice>();
  const sections: CardPickerSection[] = [];
  let seq = 1;

  const keepEmptySections =
    !opts.extraTargets &&
    !opts.distinctSuits &&
    opts.reason !== 'wugu' &&
    opts.reason !== 'custom';

  const appendPlayerSections = (
    p: PlayerState,
    zones: ('hand' | 'equip' | 'judge')[],
    revealHand: boolean,
    labelPrefix?: string
  ): void => {
    const prefix = labelPrefix ?? engine.getPlayerDisplayName(p);

    if (zones.includes('hand')) {
      const handCards = opts.cardFilter
        ? p.hand.filter((c) => opts.cardFilter!(c, 'hand'))
        : p.hand;
      if (handCards.length > 0 || keepEmptySections) {
        const showFace = revealHand || p.playerId === chooser.playerId;
        const items = handCards.map((card) => {
          const pickId = `pick_${seq++}`;
          pickMap.set(pickId, {
            pickId,
            ownerPlayerId: p.playerId,
            zone: 'hand',
            card,
          });
          return {
            pickId,
            faceUp: showFace,
            ...(showFace ? { card: { ...card } } : {}),
          };
        });
        sections.push({
          sectionId: `${p.playerId}_hand`,
          ownerPlayerId: p.playerId,
          zone: 'hand',
          labelZh: `${prefix} 的手牌`,
          items,
        });
      }
    }

    if (zones.includes('equip')) {
      const equipCards = getPlayerEquipList(p).filter((c) =>
        opts.cardFilter ? opts.cardFilter(c, 'equip') : true
      );
      if (equipCards.length > 0 || keepEmptySections) {
        const items = equipCards.map((card) => {
          const pickId = `pick_${seq++}`;
          pickMap.set(pickId, {
            pickId,
            ownerPlayerId: p.playerId,
            zone: 'equip',
            card,
          });
          return {
            pickId,
            faceUp: true,
            card: { ...card },
          };
        });
        sections.push({
          sectionId: `${p.playerId}_equip`,
          ownerPlayerId: p.playerId,
          zone: 'equip',
          labelZh: `${prefix} 的装备区`,
          items,
        });
      }
    }

    if (zones.includes('judge')) {
      const judgeCards = p.judgeZone
        .map((j) => j.card)
        .filter((c) => (opts.cardFilter ? opts.cardFilter(c, 'judge') : true));
      if (judgeCards.length > 0 || keepEmptySections) {
        const items = judgeCards.map((card) => {
          const pickId = `pick_${seq++}`;
          pickMap.set(pickId, {
            pickId,
            ownerPlayerId: p.playerId,
            zone: 'judge',
            card,
          });
          return {
            pickId,
            faceUp: true,
            card: { ...card },
          };
        });
        sections.push({
          sectionId: `${p.playerId}_judge`,
          ownerPlayerId: p.playerId,
          zone: 'judge',
          labelZh: `${prefix} 的判定区`,
          items,
        });
      }
    }
  };

  appendPlayerSections(opts.target, opts.zones, Boolean(opts.revealHand));
  if (opts.extraTargets) {
    for (const extra of opts.extraTargets) {
      appendPlayerSections(
        extra.player,
        extra.zones,
        Boolean(extra.revealHand),
        extra.labelPrefix
      );
    }
  }

  const totalItems = pickMap.size;
  const minSelect = opts.minSelect ?? 1;
  const maxSelect = Math.min(opts.maxSelect ?? 1, totalItems);
  if (totalItems < minSelect || totalItems === 0) {
    return [];
  }

  const req: CardPickerRequest = {
    kind: 'card_picker',
    requestId: nextRequestId(engine.state),
    playerId: chooser.playerId,
    timeoutMs: engine.getPromptTimeoutMs(),
    promptText: opts.promptText,
    cancellable: opts.cancellable ?? false,
    reason: opts.reason,
    titleZh: opts.titleZh,
    minSelect,
    maxSelect,
    distinctSuits: opts.distinctSuits,
    sections,
  };

  const resp = await engine.ask(chooser.playerId, req);
  if (resp.cancelled || resp.selectedPickIds.length === 0) {
    return [];
  }

  const resolved: CardPickerResolvedChoice[] = [];
  for (const pid of resp.selectedPickIds) {
    const item = pickMap.get(pid);
    if (item) resolved.push(item);
  }
  return resolved;
}

/**
 * Picks from a list of face-up cards in the processing area (e.g. 五谷丰登).
 */
export async function askProcessingCardPicker(
  engine: GameEngine,
  chooser: PlayerState,
  params: {
    reason: CardPickerReason;
    titleZh: string;
    promptText: string;
    cards: CardInstance[];
    minSelect?: number;
    maxSelect?: number;
    cancellable?: boolean;
  }
): Promise<CardInstance[]> {
  if (params.cards.length === 0) return [];
  const pickMap = new Map<string, CardInstance>();
  const items = params.cards.map((card, i) => {
    const pickId = `proc_${i + 1}_${card.id}`;
    pickMap.set(pickId, card);
    return {
      pickId,
      faceUp: true,
      card: { ...card },
    };
  });

  const req: CardPickerRequest = {
    kind: 'card_picker',
    requestId: nextRequestId(engine.state),
    playerId: chooser.playerId,
    timeoutMs: engine.getPromptTimeoutMs(),
    promptText: params.promptText,
    cancellable: params.cancellable ?? false,
    reason: params.reason,
    titleZh: params.titleZh,
    minSelect: params.minSelect ?? 1,
    maxSelect: Math.min(params.maxSelect ?? 1, params.cards.length),
    sections: [
      {
        sectionId: 'processing_pool',
        zone: 'processing',
        labelZh: params.titleZh,
        items,
      },
    ],
  };

  const resp = await engine.ask(chooser.playerId, req);
  if (resp.cancelled) return [];
  return resp.selectedPickIds
    .map((pid) => pickMap.get(pid))
    .filter((c): c is CardInstance => Boolean(c));
}
