import {
  CARD_DEFS,
  getGeneralMeta,
  type CardInstance,
  type CardName,
  type CardZone,
  type DiscardCardEntry,
  type EquipSlot,
} from '@sgs/shared';
import type { GameState, PlayerState, ProcessingCardEntry } from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import type { CardMoveRecord } from '../skills/types.js';

export interface CardMoveSpec {
  card: CardInstance;
  fromPlayerId?: string;
  fromZone: CardZone;
  fromExileTag?: string;
  toPlayerId?: string;
  toZone: CardZone;
  toExileTag?: string;
  exileLabelZh?: string;
  exileVisibleTo?: string[] | 'all';
  toTopOfDrawPile?: boolean;
  asJudgeName?: CardName;
  judgeSourcePlayerId?: string;
  processingMeta?: Omit<ProcessingCardEntry, 'card'>;
  reason?: string;
}

function formatActionZh(reason?: string, toZone?: CardZone): string {
  if (toZone === 'equip') return '装备';
  if (toZone === 'judge') return '延时锦囊';
  if (!reason) return '弃置';
  if (reason === 'recast') return '重铸';
  if (reason === 'discard_phase') return '弃牌';
  if (reason === 'equip_replace') return '替换装备';
  if (reason === 'guicai_replaced') return '改判替换';
  if (reason === 'guohe_chaiqiao') return '被拆弃';
  if (reason === 'hanbing_jian') return '寒冰弃置';
  if (reason === 'qilin_gong') return '麒麟弃置';
  if (reason.startsWith('judge')) return '判定';
  if (reason === 'response_cleanup_shan' || reason === 'response_shan') return '出闪';
  if (reason === 'response_cleanup_nullification' || reason === 'response_nullification') return '无懈';
  if (reason === 'response_cleanup_peach_save' || reason === 'response_peach_save') return '救治';
  if (reason === 'response_cleanup_guicai' || reason === 'response_guicai') return '鬼才改判';
  if (
    reason === 'response_cleanup_huogong_discard' ||
    reason === 'response_huogong_discard' ||
    reason === 'response_cleanup_tieqi_discard' ||
    reason === 'response_tieqi_discard'
  ) {
    return '弃置';
  }
  if (reason.startsWith('response')) return '打出';
  if (reason.startsWith('cleanup_') || reason.startsWith('use_')) return '使用';
  if (reason.startsWith('return_')) return '归还';
  return '弃置';
}

function resolveActorLabelZh(state: GameState, playerId?: string): string | undefined {
  if (!playerId) return undefined;
  const p = state.playerMap.get(playerId);
  if (!p) return undefined;
  if (p.generalId && p.generalId !== 'blank') {
    return getGeneralMeta(p.generalId).nameZh;
  }
  return p.nickname;
}

function removeCardFromZone(
  state: GameState,
  spec: CardMoveSpec
): { ok: boolean; processingEntry?: ProcessingCardEntry } {
  const { card, fromZone, fromPlayerId, fromExileTag } = spec;

  switch (fromZone) {
    case 'draw_pile': {
      const idx = state.drawPile.findIndex((c) => c.id === card.id);
      if (idx === -1) return { ok: false };
      state.drawPile.splice(idx, 1);
      return { ok: true };
    }
    case 'discard_pile': {
      const idx = state.discardPile.findIndex((c) => c.id === card.id);
      if (idx === -1) return { ok: false };
      state.discardPile.splice(idx, 1);
      const hIdx = state.discardHistory.findIndex((e) => e.card.id === card.id);
      if (hIdx !== -1) state.discardHistory.splice(hIdx, 1);
      return { ok: true };
    }
    case 'processing': {
      const idx = state.processingCards.findIndex((e) => e.card.id === card.id);
      if (idx === -1) return { ok: false };
      const [removed] = state.processingCards.splice(idx, 1);
      return { ok: true, processingEntry: removed };
    }
    case 'hand': {
      const p = fromPlayerId ? state.playerMap.get(fromPlayerId) : undefined;
      if (!p) return { ok: false };
      const idx = p.hand.findIndex((c) => c.id === card.id);
      if (idx === -1) return { ok: false };
      p.hand.splice(idx, 1);
      return { ok: true };
    }
    case 'equip': {
      const p = fromPlayerId ? state.playerMap.get(fromPlayerId) : undefined;
      if (!p) return { ok: false };
      const slots: EquipSlot[] = ['weapon', 'armor', 'plusHorse', 'minusHorse'];
      for (const slot of slots) {
        if (p.equips[slot]?.id === card.id) {
          p.equips[slot] = null;
          return { ok: true };
        }
      }
      return { ok: false };
    }
    case 'judge': {
      const p = fromPlayerId ? state.playerMap.get(fromPlayerId) : undefined;
      if (!p) return { ok: false };
      const idx = p.judgeZone.findIndex((j) => j.card.id === card.id);
      if (idx === -1) return { ok: false };
      p.judgeZone.splice(idx, 1);
      return { ok: true };
    }
    case 'exile': {
      const p = fromPlayerId ? state.playerMap.get(fromPlayerId) : undefined;
      if (!p) return { ok: false };
      for (const pile of p.exiles) {
        if (fromExileTag && pile.tag !== fromExileTag) continue;
        const idx = pile.cards.findIndex((c) => c.id === card.id);
        if (idx !== -1) {
          pile.cards.splice(idx, 1);
          return { ok: true };
        }
      }
      return { ok: false };
    }
    case 'removed':
      return { ok: true };
  }
}

function recordPublicTableEntry(
  state: GameState,
  spec: CardMoveSpec,
  processingEntry?: ProcessingCardEntry,
  pushToDiscardHistory = false
): void {
  const actorId = spec.fromPlayerId ?? processingEntry?.fromPlayerId;
  const rawTargetIds = processingEntry?.toPlayerIds ?? [];
  const nonSelfTargetIds = rawTargetIds.filter((id) => id !== actorId);
  const toLabelZh =
    rawTargetIds.length === 1 && nonSelfTargetIds.length === 1
      ? resolveActorLabelZh(state, nonSelfTargetIds[0])
      : rawTargetIds.length > 1
        ? `${resolveActorLabelZh(state, nonSelfTargetIds[0] ?? rawTargetIds[0]) ?? '多人'}等${rawTargetIds.length}人`
        : undefined;
  const entry: DiscardCardEntry = {
    card: { ...spec.card },
    fromPlayerId: actorId,
    fromLabelZh: resolveActorLabelZh(state, actorId),
    ...(toLabelZh ? { toLabelZh } : {}),
    actionZh: formatActionZh(spec.reason, spec.toZone),
    virtualName: processingEntry?.virtualName,
    virtualElement: processingEntry?.virtualElement,
    roundNumber: state.roundNumber,
  };
  if (pushToDiscardHistory) {
    state.discardHistory.push(entry);
  }
  state.recentTableCards.push(entry);
  if (state.recentTableCards.length > 10) {
    state.recentTableCards.splice(0, state.recentTableCards.length - 10);
  }
}

function insertCardToZone(
  state: GameState,
  spec: CardMoveSpec,
  processingEntry?: ProcessingCardEntry
): void {
  const { card, toZone, toPlayerId } = spec;

  switch (toZone) {
    case 'draw_pile':
      if (spec.toTopOfDrawPile) {
        state.drawPile.unshift(card);
      } else {
        state.drawPile.push(card);
      }
      return;
    case 'discard_pile':
      state.discardPile.push(card);
      recordPublicTableEntry(state, spec, processingEntry, true);
      return;
    case 'processing':
      state.processingCards.push({
        card,
        ...spec.processingMeta,
      });
      return;
    case 'hand': {
      const p = toPlayerId ? state.playerMap.get(toPlayerId) : undefined;
      if (p) {
        p.hand.push(card);
      } else {
        state.discardPile.push(card);
        recordPublicTableEntry(state, spec, processingEntry, true);
      }
      return;
    }
    case 'equip': {
      const p = toPlayerId ? state.playerMap.get(toPlayerId) : undefined;
      const slot = CARD_DEFS[card.name].equipSlot;
      if (p && slot) {
        p.equips[slot] = card;
        if (spec.fromZone === 'processing') {
          recordPublicTableEntry(state, spec, processingEntry, false);
        }
      } else {
        state.discardPile.push(card);
        recordPublicTableEntry(state, spec, processingEntry, true);
      }
      return;
    }
    case 'judge': {
      const p = toPlayerId ? state.playerMap.get(toPlayerId) : undefined;
      if (p) {
        p.judgeZone.push({
          card,
          asName: spec.asJudgeName ?? card.name,
          sourcePlayerId: spec.judgeSourcePlayerId,
        });
        if (spec.fromZone === 'processing') {
          recordPublicTableEntry(state, spec, processingEntry, false);
        }
      } else {
        state.discardPile.push(card);
        recordPublicTableEntry(state, spec, processingEntry, true);
      }
      return;
    }
    case 'exile': {
      const p = toPlayerId ? state.playerMap.get(toPlayerId) : undefined;
      if (!p) {
        state.discardPile.push(card);
        recordPublicTableEntry(state, spec, processingEntry, true);
        return;
      }
      const tag = spec.toExileTag ?? 'exile';
      let pile = p.exiles.find((e) => e.tag === tag);
      if (!pile) {
        pile = {
          tag,
          labelZh: spec.exileLabelZh ?? tag,
          cards: [],
          visibleTo: spec.exileVisibleTo ?? [],
        };
        p.exiles.push(pile);
      }
      pile.cards.push(card);
      return;
    }
    case 'removed':
      return;
  }
}

/**
 * SINGLE unified card movement primitive.
 * All draws, discards, gives, steals, equips, judges, and exiles pass through here
 * so `cards_moved` triggers (枭姬, 白银狮子, etc.) fire reliably without duplication.
 */
export async function moveCards(
  engine: GameEngine,
  specs: CardMoveSpec[],
  options?: { silent?: boolean; skipEvent?: boolean }
): Promise<CardMoveRecord[]> {
  if (specs.length === 0) return [];
  const { state } = engine;

  // Handle equip slot replacement BEFORE inserting the new equip card
  const replacedEquipSpecs: CardMoveSpec[] = [];
  for (const spec of specs) {
    if (spec.toZone === 'equip' && spec.toPlayerId) {
      const target = state.playerMap.get(spec.toPlayerId);
      const slot = CARD_DEFS[spec.card.name].equipSlot;
      if (target && slot && target.equips[slot]) {
        const oldEquip = target.equips[slot]!;
        if (oldEquip.id !== spec.card.id) {
          replacedEquipSpecs.push({
            card: oldEquip,
            fromPlayerId: target.playerId,
            fromZone: 'equip',
            toZone: 'discard_pile',
            reason: 'equip_replace',
          });
        }
      }
    }
  }

  if (replacedEquipSpecs.length > 0) {
    await moveCards(engine, replacedEquipSpecs, options);
  }

  const applied: CardMoveRecord[] = [];
  for (const spec of specs) {
    const removed = removeCardFromZone(state, spec);
    if (!removed.ok) continue;
    insertCardToZone(state, spec, removed.processingEntry);
    applied.push({
      card: spec.card,
      fromPlayerId: spec.fromPlayerId,
      fromZone: spec.fromZone,
      fromExileTag: spec.fromExileTag,
      toPlayerId: spec.toPlayerId,
      toZone: spec.toZone,
      toExileTag: spec.toExileTag,
      reason: spec.reason,
    });
  }

  // Clean up empty exile piles
  for (const p of state.players) {
    if (p.exiles.some((e) => e.cards.length === 0)) {
      p.exiles = p.exiles.filter((e) => e.cards.length > 0);
    }
  }

  if (applied.length === 0) return [];

  if (!options?.silent) {
    engine.notifyStateChange();
  }

  if (!options?.skipEvent) {
    await engine.events.emit(engine, 'cards_moved', { moves: applied });
  }

  return applied;
}

/**
 * Draws `count` cards for `player`, automatically honoring `drawFromBottom` (许攸 寸目).
 */
export async function drawCards(
  engine: GameEngine,
  player: PlayerState,
  count: number,
  options?: { reason?: string; forceSide?: 'top' | 'bottom' }
): Promise<CardInstance[]> {
  if (!player.alive || count <= 0) return [];
  const { state } = engine;
  const fromBottom =
    options?.forceSide !== undefined
      ? options.forceSide === 'bottom'
      : engine.modifiers.drawsFromBottom(state, player);

  const side = fromBottom ? 'bottom' : 'top';
  const drawn: CardInstance[] = [];

  for (let i = 0; i < count; i++) {
    if (state.drawPile.length === 0) {
      if (!engine.pile.reshuffleDiscardIntoDraw(state)) {
        break;
      }
    }
    const card =
      side === 'bottom'
        ? state.drawPile[state.drawPile.length - 1]
        : state.drawPile[0];
    if (!card) break;
    drawn.push(card);
    // Remove immediately from drawPile so subsequent loop iterations don't pick the same card
    if (side === 'bottom') {
      state.drawPile.pop();
    } else {
      state.drawPile.shift();
    }
  }

  if (drawn.length === 0) return [];

  // Re-insert into hand via moveCards using fromZone: 'removed' isn't right for event metadata,
  // so insert cleanly and emit `cards_moved` with fromZone: 'draw_pile' -> toZone: 'hand'.
  for (const c of drawn) {
    player.hand.push(c);
  }

  engine.emitFx({
    type: 'draw_cards',
    playerId: player.playerId,
    count: drawn.length,
    fromBottom,
  });

  engine.notifyStateChange();

  const moves: CardMoveRecord[] = drawn.map((card) => ({
    card,
    fromZone: 'draw_pile',
    toPlayerId: player.playerId,
    toZone: 'hand',
    reason: options?.reason ?? 'draw',
  }));

  await engine.events.emit(engine, 'cards_moved', { moves });
  return drawn;
}

/**
 * Discards cards belonging to `player` (automatically detecting hand / equip / judge zone).
 */
export async function discardCards(
  engine: GameEngine,
  player: PlayerState,
  cards: CardInstance[],
  reason = 'discard'
): Promise<CardInstance[]> {
  if (cards.length === 0) return [];
  const specs: CardMoveSpec[] = [];

  for (const card of cards) {
    let fromZone: CardZone | null = null;
    if (player.hand.some((c) => c.id === card.id)) {
      fromZone = 'hand';
    } else if (
      player.equips.weapon?.id === card.id ||
      player.equips.armor?.id === card.id ||
      player.equips.plusHorse?.id === card.id ||
      player.equips.minusHorse?.id === card.id
    ) {
      fromZone = 'equip';
    } else if (player.judgeZone.some((j) => j.card.id === card.id)) {
      fromZone = 'judge';
    }
    if (fromZone) {
      specs.push({
        card,
        fromPlayerId: player.playerId,
        fromZone,
        toZone: 'discard_pile',
        reason,
      });
    }
  }

  if (specs.length === 0) return [];

  const moved = await moveCards(engine, specs);
  if (moved.length > 0) {
    engine.emitFx({
      type: 'discard_cards',
      playerId: player.playerId,
      cards: moved.map((m) => m.card),
    });
  }
  return moved.map((m) => m.card);
}

/**
 * Moves cards into `target`'s exile pile (e.g. 界徐盛 破军).
 */
export async function exileCards(
  engine: GameEngine,
  owner: PlayerState,
  cards: CardInstance[],
  options: {
    tag: string;
    labelZh: string;
    visibleTo?: string[] | 'all';
    fromPlayerId?: string;
    reason?: string;
  }
): Promise<CardMoveRecord[]> {
  const fromPlayer = options.fromPlayerId
    ? engine.state.playerMap.get(options.fromPlayerId)
    : owner;
  if (!fromPlayer || cards.length === 0) return [];

  const specs: CardMoveSpec[] = [];
  for (const card of cards) {
    let fromZone: CardZone = 'hand';
    if (fromPlayer.hand.some((c) => c.id === card.id)) {
      fromZone = 'hand';
    } else if (
      fromPlayer.equips.weapon?.id === card.id ||
      fromPlayer.equips.armor?.id === card.id ||
      fromPlayer.equips.plusHorse?.id === card.id ||
      fromPlayer.equips.minusHorse?.id === card.id
    ) {
      fromZone = 'equip';
    } else if (fromPlayer.judgeZone.some((j) => j.card.id === card.id)) {
      fromZone = 'judge';
    }
    specs.push({
      card,
      fromPlayerId: fromPlayer.playerId,
      fromZone,
      toPlayerId: owner.playerId,
      toZone: 'exile',
      toExileTag: options.tag,
      exileLabelZh: options.labelZh,
      exileVisibleTo: options.visibleTo ?? [],
      reason: options.reason ?? options.tag,
    });
  }

  return moveCards(engine, specs);
}

/**
 * Returns all cards in `owner`'s exile pile with `tag` back to `toPlayer` (default `owner`) hand or discard.
 */
export async function returnExileCards(
  engine: GameEngine,
  owner: PlayerState,
  tag: string,
  toPlayer?: PlayerState,
  toZone: 'hand' | 'discard_pile' = 'hand'
): Promise<CardMoveRecord[]> {
  const pile = owner.exiles.find((e) => e.tag === tag);
  if (!pile || pile.cards.length === 0) return [];

  const cards = [...pile.cards];
  const destPlayer = toPlayer ?? owner;
  const destZone: CardZone =
    toZone === 'hand' && destPlayer.alive ? 'hand' : 'discard_pile';

  const specs: CardMoveSpec[] = cards.map((card) => ({
    card,
    fromPlayerId: owner.playerId,
    fromZone: 'exile',
    fromExileTag: tag,
    toPlayerId: destZone === 'hand' ? destPlayer.playerId : undefined,
    toZone: destZone,
    reason: `return_${tag}`,
  }));

  return moveCards(engine, specs);
}
