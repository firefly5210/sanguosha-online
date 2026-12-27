import {
  getGeneralMeta,
  getSuitColor,
  type CardInstance,
  type CardName,
  type DamageElement,
  type Suit,
  type UsableSkillOption,
  type VirtualCard,
} from '@sgs/shared';
import { getPlayerAllCards, getPlayerEquipList } from '../../core/GameState.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askCardPicker,
  discardCards,
  drawCards,
  emitSkillFx,
} from '../../skills/helpers.js';
import { getBasicPlayableSpec } from '../../cards/basic.js';

const meta = getGeneralMeta('shen_zhaoyun');
const juejingMeta = meta.skills.find((s) => s.id === 'juejing')!;
const longhunMeta = meta.skills.find((s) => s.id === 'longhun')!;

interface LonghunMapping {
  name: CardName;
  element?: DamageElement;
  labelZh: string;
  hintZh: string;
}

const LONGHUN_SUIT_MAP: Record<Suit, LonghunMapping> = {
  heart: {
    name: 'tao',
    labelZh: '龙魂(桃)',
    hintZh: '选择 1~2 张红桃牌当【桃】使用（2 张回复 +1）',
  },
  diamond: {
    name: 'sha',
    element: 'fire',
    labelZh: '龙魂(火杀)',
    hintZh: '选择 1~2 张方块牌当火【杀】使用或打出（2 张使用伤害 +1）',
  },
  club: {
    name: 'shan',
    labelZh: '龙魂(闪)',
    hintZh: '选择 1~2 张梅花牌当【闪】使用或打出（2 张弃置当前回合角色 1 张牌）',
  },
  spade: {
    name: 'wuxie_keji',
    labelZh: '龙魂(无懈)',
    hintZh: '选择 1~2 张黑桃牌当【无懈可击】使用（2 张弃置当前回合角色 1 张牌）',
  },
};

function getCardsBySuit(
  cards: CardInstance[],
  suit: Suit,
  forbiddenSuits?: Set<Suit>
): CardInstance[] {
  if (forbiddenSuits?.has(suit)) return [];
  return cards.filter((c) => c.suit === suit);
}

export const juejingSkill: SkillDef = {
  id: juejingMeta.id,
  nameZh: juejingMeta.nameZh,
  type: juejingMeta.type,
  locked: true,
  descriptionZh: juejingMeta.descriptionZh,
  modifier: {
    maxHandCardsDelta: (_state, owner, player) =>
      owner.playerId === player.playerId ? 2 : 0,
  },
  triggers: [
    {
      event: 'entering_dying',
      priority: 10,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId && ctx.owner.alive,
      handler: async (ctx) => {
        emitSkillFx(
          ctx.engine,
          ctx.owner,
          'juejing',
          '绝境',
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 进入濒死状态，触发【绝境】摸一张牌！`
        );
        await drawCards(ctx.engine, ctx.owner, 1, {
          reason: 'juejing_entering_dying',
        });
      },
    },
    {
      event: 'leaving_dying',
      priority: 10,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId && ctx.owner.alive,
      handler: async (ctx) => {
        emitSkillFx(
          ctx.engine,
          ctx.owner,
          'juejing',
          '绝境',
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 脱离濒死状态，触发【绝境】摸一张牌！`
        );
        await drawCards(ctx.engine, ctx.owner, 1, {
          reason: 'juejing_leaving_dying',
        });
      },
    },
  ],
};

export const longhunSkill: SkillDef = {
  id: longhunMeta.id,
  nameZh: longhunMeta.nameZh,
  type: longhunMeta.type,
  descriptionZh: longhunMeta.descriptionZh,
  viewAs: {
    getPlayPhaseOptions: (ctx) => {
      const { engine, owner } = ctx;
      const allCards = getPlayerAllCards(owner, false);
      const options: UsableSkillOption[] = [];

      // Heart -> 【桃】
      const hearts = getCardsBySuit(allCards, 'heart');
      if (hearts.length > 0) {
        const dummyTao: VirtualCard = {
          name: 'tao',
          suit: 'heart',
          color: 'red',
          sourceCards: [],
          skillId: 'longhun',
        };
        const spec = getBasicPlayableSpec(engine, owner, dummyTao);
        if (spec.playable) {
          options.push({
            skillId: 'longhun',
            labelZh: LONGHUN_SUIT_MAP.heart.labelZh,
            mode: 'viewAs',
            minCards: 1,
            maxCards: Math.min(2, hearts.length),
            validCardIds: hearts.map((c) => c.id),
            allowEquipCards: true,
            sameSuitRequired: true,
            minTargets: 0,
            maxTargets: 0,
            validTargetIds: [],
            viewAsCardName: 'tao',
            hintZh: LONGHUN_SUIT_MAP.heart.hintZh,
          });
        }
      }

      // Diamond -> 火【杀】
      const diamonds = getCardsBySuit(allCards, 'diamond');
      if (diamonds.length > 0) {
        const dummyFireSha: VirtualCard = {
          name: 'sha',
          element: 'fire',
          suit: 'diamond',
          color: 'red',
          sourceCards: [],
          skillId: 'longhun',
        };
        const spec = getBasicPlayableSpec(engine, owner, dummyFireSha);
        if (spec.playable) {
          options.push({
            skillId: 'longhun',
            labelZh: LONGHUN_SUIT_MAP.diamond.labelZh,
            mode: 'viewAs',
            minCards: 1,
            maxCards: Math.min(2, diamonds.length),
            validCardIds: diamonds.map((c) => c.id),
            allowEquipCards: true,
            sameSuitRequired: true,
            minTargets: spec.minTargets,
            maxTargets: spec.maxTargets,
            validTargetIds: spec.validTargetIds,
            viewAsCardName: 'sha',
            viewAsElement: 'fire',
            hintZh: LONGHUN_SUIT_MAP.diamond.hintZh,
          });
        }
      }

      return options;
    },

    getResponseOptions: (ctx, reqCtx) => {
      const { owner } = ctx;
      const required = reqCtx.requiredCardNames;
      if (!required || required.length === 0) return [];

      const allCards = getPlayerAllCards(owner, false);
      const options: UsableSkillOption[] = [];

      const suits: Suit[] = ['heart', 'diamond', 'club', 'spade'];
      for (const suit of suits) {
        const mapping = LONGHUN_SUIT_MAP[suit];
        if (!required.includes(mapping.name)) continue;

        const matchingCards = getCardsBySuit(
          allCards,
          suit,
          reqCtx.forbiddenSuits
        );
        if (matchingCards.length === 0) continue;

        options.push({
          skillId: 'longhun',
          labelZh: mapping.labelZh,
          mode: 'viewAs',
          minCards: 1,
          maxCards: Math.min(2, matchingCards.length),
          validCardIds: matchingCards.map((c) => c.id),
          allowEquipCards: true,
          sameSuitRequired: true,
          minTargets: 0,
          maxTargets: 0,
          validTargetIds: [],
          viewAsCardName: mapping.name,
          viewAsElement: mapping.element,
          hintZh: mapping.hintZh,
        });
      }

      return options;
    },

    buildVirtualCard: (_ctx, selectedCards, requestedCardName) => {
      if (selectedCards.length < 1 || selectedCards.length > 2) return null;
      const suit = selectedCards[0].suit;
      if (!selectedCards.every((c) => c.suit === suit)) return null;

      const mapping = LONGHUN_SUIT_MAP[suit];
      if (!mapping) return null;
      if (requestedCardName && requestedCardName !== mapping.name) {
        return null;
      }

      return {
        name: mapping.name,
        element: mapping.element,
        suit,
        color: getSuitColor(suit),
        rank: selectedCards.length === 1 ? selectedCards[0].rank : undefined,
        sourceCards: [...selectedCards],
        skillId: 'longhun',
      };
    },

    onUsed: async (ctx, { virtualCard, useCtx, responseCtx }) => {
      const { engine, state, owner } = ctx;
      const count = virtualCard.sourceCards.length;

      emitSkillFx(
        engine,
        owner,
        'longhun',
        '龙魂',
        `${engine.getPlayerDisplayName(owner)} 发动【龙魂】，将 ${count} 张牌转化为【${
          virtualCard.name === 'sha'
            ? '火杀'
            : virtualCard.name === 'tao'
              ? '桃'
              : virtualCard.name === 'shan'
                ? '闪'
                : '无懈可击'
        }】！`
      );

      if (count !== 2) return;

      // Two-card enhanced effects
      if (virtualCard.name === 'sha' && useCtx) {
        useCtx.extraDamage += 1;
        engine.log(
          `${engine.getPlayerDisplayName(owner)}【龙魂】两张方块牌转化火【杀】，此伤害 +1！`,
          'skill'
        );
        return;
      }

      if (virtualCard.name === 'tao') {
        if (useCtx) {
          useCtx.extraHeal += 1;
        } else if (responseCtx) {
          state.turn.flags['__last_response_extra_heal'] = 1;
        }
        engine.log(
          `${engine.getPlayerDisplayName(owner)}【龙魂】两张红桃牌转化【桃】，回复量 +1！`,
          'skill'
        );
        return;
      }

      if (virtualCard.name === 'shan' || virtualCard.name === 'wuxie_keji') {
        const activePlayer = state.playerMap.get(state.turn.activePlayerId);
        if (
          !activePlayer ||
          !activePlayer.alive ||
          (activePlayer.hand.length === 0 &&
            getPlayerEquipList(activePlayer).length === 0)
        ) {
          return;
        }

        const picks = await askCardPicker(engine, owner, {
          reason: 'dismantle',
          titleZh: '龙魂（弃置当前回合角色一张牌）',
          promptText: `【龙魂】两张牌强化生效，请选择弃置 ${engine.getPlayerDisplayName(activePlayer)} 的一张牌`,
          target: activePlayer,
          zones: ['hand', 'equip'],
          minSelect: 1,
          maxSelect: 1,
          cancellable: false,
        });

        const pick = picks[0];
        if (pick) {
          await discardCards(engine, activePlayer, [pick.card], 'longhun');
          engine.log(
            `${engine.getPlayerDisplayName(owner)}【龙魂】两张牌强化生效，弃置了 ${engine.getPlayerDisplayName(activePlayer)} 的一张牌！`,
            'skill'
          );
        }
      }
    },
  },
};

export const shenZhaoyunGeneral: GeneralDef = {
  id: meta.id,
  meta,
  skills: [juejingSkill, longhunSkill],
};
