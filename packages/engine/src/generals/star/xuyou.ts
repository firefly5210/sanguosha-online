import {
  CARD_DEFS,
  getCardDisplayName,
  getGeneralMeta,
  SUIT_SYMBOL,
  type CardCategory,
  type CardInstance,
  type CardZone,
  type Suit,
} from '@sgs/shared';
import { getPlayerEquipList, type PlayerState } from '../../core/GameState.js';
import type { GameEngine } from '../../core/GameEngine.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askChooseCards,
  askYesNo,
  discardCards,
  drawCards,
  emitSkillFx,
  getSwitchState,
  getTurnFlag,
  moveCards,
  removeMark,
  setMark,
  setTurnFlag,
  toggleSwitchState,
  type CardMoveSpec,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('xuyou');
const chenglueMeta = meta.skills.find((s) => s.id === 'chenglue')!;
const shicaiMeta = meta.skills.find((s) => s.id === 'shicai')!;
const cunmuMeta = meta.skills.find((s) => s.id === 'cunmu')!;

export const CHENGLUE_SUITS_FLAG = 'chenglue_suits';
export const CHENGLUE_SUITS_MARK_KEY = 'chenglue_suits';
const SHICAI_USED_CATEGORIES_FLAG = 'shicai_used_categories';

function getChenglueSuits(player: PlayerState): Set<Suit> | undefined {
  return getTurnFlag<Set<Suit>>(player, CHENGLUE_SUITS_FLAG);
}

function getShicaiCategories(player: PlayerState): Set<CardCategory> {
  let set = getTurnFlag<Set<CardCategory>>(player, SHICAI_USED_CATEGORIES_FLAG);
  if (!set) {
    set = new Set<CardCategory>();
    setTurnFlag(player, SHICAI_USED_CATEGORIES_FLAG, set);
  }
  return set;
}

/**
 * Finds the current movable location of physical source cards just used by 许攸,
 * respecting whether another skill (e.g. 界曹操 奸雄) already moved them elsewhere.
 */
function findShicaiMovableCards(
  engine: GameEngine,
  owner: PlayerState,
  sourceCards: CardInstance[],
  category: CardCategory,
  subType: string,
  targets: PlayerState[]
): { card: CardInstance; fromZone: CardZone; fromPlayerId?: string }[] {
  const { state } = engine;
  const movable: {
    card: CardInstance;
    fromZone: CardZone;
    fromPlayerId?: string;
  }[] = [];

  for (const card of sourceCards) {
    if (state.processingCards.some((e) => e.card.id === card.id)) {
      movable.push({ card, fromZone: 'processing' });
      continue;
    }

    if (category === 'equip') {
      if (getPlayerEquipList(owner).some((e) => e.id === card.id)) {
        movable.push({
          card,
          fromZone: 'equip',
          fromPlayerId: owner.playerId,
        });
      }
      continue;
    }

    if (subType === 'delayed_trick') {
      const holder = targets.find((t) =>
        t.judgeZone.some((j) => j.card.id === card.id)
      );
      if (holder) {
        movable.push({
          card,
          fromZone: 'judge',
          fromPlayerId: holder.playerId,
        });
      }
    }
  }

  return movable;
}

async function tryTriggerShicai(
  engine: GameEngine,
  owner: PlayerState,
  cardName: CardInstance['name'],
  element: CardInstance['element'],
  movable: { card: CardInstance; fromZone: CardZone; fromPlayerId?: string }[]
): Promise<void> {
  if (!owner.alive || movable.length === 0) return;

  const displayName = getCardDisplayName(cardName, element);
  const activate = await askYesNo(
    engine,
    owner,
    'shicai',
    `是否发动【恃才】，将【${displayName}】置于牌堆顶并摸一张牌？`,
    '恃才'
  );
  if (!activate) return;

  emitSkillFx(
    engine,
    owner,
    'shicai',
    '恃才',
    `${engine.getPlayerDisplayName(owner)} 发动【恃才】，将【${displayName}】置于牌堆顶并摸一张牌！`
  );

  // Place cards on top of drawPile in order (reverse push to unshift preserves original order)
  const specs: CardMoveSpec[] = [...movable].reverse().map((m) => ({
    card: m.card,
    fromPlayerId: m.fromPlayerId,
    fromZone: m.fromZone,
    toZone: 'draw_pile',
    toTopOfDrawPile: true,
    reason: 'shicai',
  }));
  await moveCards(engine, specs);

  if (owner.alive && !engine.state.victory && !engine.state.aborted) {
    await drawCards(engine, owner, 1, { reason: 'shicai' });
  }
}

export const chenglueSkill: SkillDef = {
  id: chenglueMeta.id,
  nameZh: chenglueMeta.nameZh,
  type: chenglueMeta.type,
  isSwitch: true,
  descriptionZh: chenglueMeta.descriptionZh,
  active: {
    maxUsesPerPhase: 1,
    getOption: (ctx) => {
      const mode = getSwitchState(ctx.owner, 'chenglue');
      return {
        skillId: 'chenglue',
        labelZh:
          mode === 'yang' ? '成略(阳:摸1弃2)' : '成略(阴:摸2弃1)',
        mode: 'active',
        minCards: 0,
        maxCards: 0,
        validCardIds: [],
        minTargets: 0,
        maxTargets: 0,
        validTargetIds: [],
        hintZh:
          mode === 'yang'
            ? '摸 1 张牌然后弃置 2 张手牌，本回合使用所弃花色牌无距离与次数限制'
            : '摸 2 张牌然后弃置 1 张手牌，本回合使用所弃花色牌无距离与次数限制',
      };
    },

    execute: async (ctx) => {
      const { engine, owner } = ctx;
      const current = getSwitchState(owner, 'chenglue');
      const drawCount = current === 'yang' ? 1 : 2;
      const discardCount = current === 'yang' ? 2 : 1;

      toggleSwitchState(engine, owner, 'chenglue');

      emitSkillFx(
        engine,
        owner,
        'chenglue',
        '成略',
        `${engine.getPlayerDisplayName(owner)} 发动【成略（${current === 'yang' ? '阳' : '阴'}）】，摸 ${drawCount} 张牌然后弃置 ${discardCount} 张手牌！`
      );

      await drawCards(engine, owner, drawCount, { reason: 'chenglue' });
      if (!owner.alive || owner.hand.length === 0) return;

      const actualDiscard = Math.min(discardCount, owner.hand.length);
      let chosen: CardInstance[];

      if (owner.hand.length <= actualDiscard) {
        chosen = [...owner.hand];
      } else {
        chosen = await askChooseCards(engine, owner, {
          reason: 'discard_cost',
          promptText: `【成略】请选择弃置 ${actualDiscard} 张手牌（本回合使用对应花色牌无距离和次数限制）`,
          minCount: actualDiscard,
          maxCount: actualDiscard,
          validCards: owner.hand,
          zones: ['hand'],
          cancellable: false,
        });

        // Safety net if fewer cards returned
        if (chosen.length < actualDiscard) {
          const pickedIds = new Set(chosen.map((c) => c.id));
          for (const c of owner.hand) {
            if (chosen.length >= actualDiscard) break;
            if (!pickedIds.has(c.id)) {
              chosen.push(c);
              pickedIds.add(c.id);
            }
          }
        }
      }

      const discarded = await discardCards(engine, owner, chosen, 'chenglue');
      if (discarded.length === 0) return;

      const suitSet = getChenglueSuits(owner) ?? new Set<Suit>();
      for (const c of discarded) {
        suitSet.add(c.suit);
      }
      setTurnFlag(owner, CHENGLUE_SUITS_FLAG, suitSet);
      setMark(
        engine,
        owner,
        CHENGLUE_SUITS_MARK_KEY,
        '成略',
        [...suitSet].map((s) => SUIT_SYMBOL[s]).join(''),
        true
      );
      engine.log(
        `${engine.getPlayerDisplayName(owner)} 本回合使用 ${[...suitSet].map((s) => SUIT_SYMBOL[s]).join('')} 花色的牌无距离和次数限制！`,
        'skill'
      );
    },
  },
  modifier: {
    unlimitedDistance: (_state, owner, player, card) => {
      if (owner.playerId !== player.playerId) return false;
      const suits = getChenglueSuits(owner);
      return Boolean(
        suits && card.suit && card.suit !== 'none' && suits.has(card.suit)
      );
    },
    bypassSlashLimit: (_state, owner, player, card) => {
      if (owner.playerId !== player.playerId) return false;
      if (card.name !== 'sha') return false;
      const suits = getChenglueSuits(owner);
      return Boolean(
        suits && card.suit && card.suit !== 'none' && suits.has(card.suit)
      );
    },
  },
  triggers: [
    {
      event: 'turn_end',
      allowDead: true,
      canTrigger: (ctx) => Boolean(ctx.owner.marks[CHENGLUE_SUITS_MARK_KEY]),
      handler: async (ctx) => {
        removeMark(ctx.engine, ctx.owner, CHENGLUE_SUITS_MARK_KEY);
      },
    },
  ],
};

export const shicaiSkill: SkillDef = {
  id: shicaiMeta.id,
  nameZh: shicaiMeta.nameZh,
  type: shicaiMeta.type,
  descriptionZh: shicaiMeta.descriptionZh,
  triggers: [
    {
      // Record first-used category per turn when card use begins (handles nested card uses accurately)
      event: 'card_used',
      priority: 15,
      canTrigger: (ctx, payload) => {
        if (payload.player.playerId !== ctx.owner.playerId) return false;
        const category = CARD_DEFS[payload.virtualCard.name].category;
        return !getShicaiCategories(ctx.owner).has(category);
      },
      handler: async (ctx, payload) => {
        const category = CARD_DEFS[payload.virtualCard.name].category;
        getShicaiCategories(ctx.owner).add(category);
        payload.useCtx.extraData['shicai_eligible'] = true;
      },
    },
    {
      // Trigger after the first-of-category card settles
      event: 'card_use_end',
      priority: 10,
      canTrigger: (ctx, payload) => {
        if (
          payload.player.playerId !== ctx.owner.playerId ||
          !ctx.owner.alive ||
          payload.useCtx.extraData['shicai_eligible'] !== true ||
          payload.useCtx.sourceCards.length === 0
        ) {
          return false;
        }
        const def = CARD_DEFS[payload.virtualCard.name];
        const movable = findShicaiMovableCards(
          ctx.engine,
          ctx.owner,
          payload.useCtx.sourceCards,
          def.category,
          def.subType,
          payload.targets
        );
        return movable.length > 0;
      },
      handler: async (ctx, payload) => {
        const def = CARD_DEFS[payload.virtualCard.name];
        const movable = findShicaiMovableCards(
          ctx.engine,
          ctx.owner,
          payload.useCtx.sourceCards,
          def.category,
          def.subType,
          payload.targets
        );
        await tryTriggerShicai(
          ctx.engine,
          ctx.owner,
          payload.virtualCard.name,
          payload.virtualCard.element,
          movable
        );
      },
    },
    {
      // Also support first-of-category response uses (e.g. 【闪】/【桃】/【无懈可击】 on any turn)
      event: 'card_responded',
      priority: 10,
      canTrigger: (ctx, payload) => {
        if (
          payload.player.playerId !== ctx.owner.playerId ||
          !ctx.owner.alive ||
          payload.usage !== 'use' ||
          payload.reason === 'sha' ||
          payload.virtualCard.sourceCards.length === 0
        ) {
          return false;
        }
        const category = CARD_DEFS[payload.virtualCard.name].category;
        if (getShicaiCategories(ctx.owner).has(category)) return false;
        return payload.virtualCard.sourceCards.some((c) =>
          ctx.state.processingCards.some((e) => e.card.id === c.id)
        );
      },
      handler: async (ctx, payload) => {
        const category = CARD_DEFS[payload.virtualCard.name].category;
        getShicaiCategories(ctx.owner).add(category);
        const movable = payload.virtualCard.sourceCards
          .filter((c) =>
            ctx.state.processingCards.some((e) => e.card.id === c.id)
          )
          .map((card) => ({ card, fromZone: 'processing' as const }));
        await tryTriggerShicai(
          ctx.engine,
          ctx.owner,
          payload.virtualCard.name,
          payload.virtualCard.element,
          movable
        );
      },
    },
  ],
};

export const cunmuSkill: SkillDef = {
  id: cunmuMeta.id,
  nameZh: cunmuMeta.nameZh,
  type: cunmuMeta.type,
  locked: true,
  descriptionZh: cunmuMeta.descriptionZh,
  modifier: {
    drawFromBottom: (_state, owner, player) =>
      owner.playerId === player.playerId,
  },
};

export const xuyouGeneral: GeneralDef = {
  id: meta.id,
  meta,
  skills: [chenglueSkill, shicaiSkill, cunmuSkill],
};
