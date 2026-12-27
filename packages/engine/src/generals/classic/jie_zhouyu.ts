import {
  formatRank,
  getCardDisplayName,
  getGeneralMeta,
  SUIT_NAME_ZH,
  SUIT_SYMBOL,
} from '@sgs/shared';
import { getPlayerEquipList } from '../../core/GameState.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askChooseOption,
  discardCards,
  emitSkillFx,
  loseHp,
  moveCards,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('jie_zhouyu');
const yingziMeta = meta.skills.find((s) => s.id === 'yingzi')!;
const fanjianMeta = meta.skills.find((s) => s.id === 'fanjian')!;

const yingziSkill: SkillDef = {
  id: yingziMeta.id,
  nameZh: yingziMeta.nameZh,
  type: yingziMeta.type,
  locked: true,
  descriptionZh: yingziMeta.descriptionZh,
  triggers: [
    {
      event: 'phase_draw_modify',
      priority: 20,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId && ctx.owner.alive,
      handler: async (ctx) => {
        const { engine, owner } = ctx;
        emitSkillFx(
          engine,
          owner,
          'yingzi',
          '英姿',
          `${engine.getPlayerDisplayName(owner)} 触发【英姿】，摸牌阶段额外摸一张牌！`
        );
      },
    },
  ],
  modifier: {
    extraDrawCount: (_state, owner, player) =>
      owner.playerId === player.playerId ? 1 : 0,
    maxHandCardsBase: (_state, owner, player) =>
      owner.playerId === player.playerId ? player.maxHp : undefined,
  },
};

const fanjianSkill: SkillDef = {
  id: fanjianMeta.id,
  nameZh: fanjianMeta.nameZh,
  type: fanjianMeta.type,
  locked: fanjianMeta.locked,
  descriptionZh: fanjianMeta.descriptionZh,
  active: {
    maxUsesPerPhase: 1,
    getOption: (ctx) => {
      const { engine, state, owner } = ctx;
      if (owner.hand.length === 0) return null;
      const others = engine.seats.getClockwiseOrder(state, owner.playerId, false);
      if (others.length === 0) return null;

      return {
        skillId: 'fanjian',
        labelZh: '反间',
        mode: 'active',
        minCards: 1,
        maxCards: 1,
        validCardIds: owner.hand.map((c) => c.id),
        allowEquipCards: false,
        minTargets: 1,
        maxTargets: 1,
        validTargetIds: others.map((p) => p.playerId),
        hintZh: '展示1张手牌并交给一名其他角色',
      };
    },
    execute: async (ctx, { selectedCards, targetIds }) => {
      const { engine, state, owner } = ctx;
      const card = selectedCards[0];
      const target = targetIds[0] ? state.playerMap.get(targetIds[0]) : undefined;
      if (!card || !target || !owner.alive || !target.alive) return;

      const suit = card.suit;
      const cardDesc = `${SUIT_SYMBOL[suit]}${formatRank(card.rank)}【${getCardDisplayName(card.name, card.element)}】`;

      emitSkillFx(
        engine,
        owner,
        'fanjian',
        '反间',
        `${engine.getPlayerDisplayName(owner)} 对 ${engine.getPlayerDisplayName(target)} 发动了【反间】，展示了 ${cardDesc} 并交给对方！`
      );

      await moveCards(engine, [
        {
          card,
          fromPlayerId: owner.playerId,
          fromZone: 'hand',
          toPlayerId: target.playerId,
          toZone: 'hand',
          reason: 'fanjian',
        },
      ]);

      if (!target.alive || state.victory || state.aborted) return;

      const choice = await askChooseOption(engine, target, {
        reason: 'fanjian_choice',
        titleZh: '反间',
        promptText: `${engine.getPlayerDisplayName(owner)} 发动【反间】交给你一张 ${SUIT_NAME_ZH[suit]}(${SUIT_SYMBOL[suit]}) 牌，请选择一项：`,
        options: [
          {
            id: 'discard_suit',
            labelZh: `展示所有手牌并弃置所有 ${SUIT_NAME_ZH[suit]} 牌`,
            descriptionZh: `弃置手牌区与装备区全部 ${SUIT_SYMBOL[suit]} 牌`,
          },
          {
            id: 'lose_hp',
            labelZh: '失去 1 点体力',
          },
        ],
        cancellable: false,
      });

      if (choice === 'lose_hp') {
        await loseHp(engine, target, 1, owner);
        return;
      }

      // Option 1: Reveal all hand cards & discard all cards of `suit` (hand + equip)
      const revealedText = target.hand
        .map(
          (c) =>
            `${SUIT_SYMBOL[c.suit]}${formatRank(c.rank)}【${getCardDisplayName(c.name, c.element)}】`
        )
        .join('、');
      engine.log(
        `${engine.getPlayerDisplayName(target)} 展示了全部手牌：${revealedText || '（无）'}。`,
        'action'
      );

      const toDiscard = [
        ...target.hand,
        ...getPlayerEquipList(target),
      ].filter((c) => c.suit === suit);

      if (toDiscard.length > 0) {
        await discardCards(engine, target, toDiscard, 'fanjian');
        engine.log(
          `${engine.getPlayerDisplayName(target)} 弃置了全部 ${toDiscard.length} 张 ${SUIT_NAME_ZH[suit]} 牌。`,
          'action'
        );
      }
    },
  },
};

export const JIE_ZHOUYU: GeneralDef = {
  id: 'jie_zhouyu',
  meta,
  skills: [yingziSkill, fanjianSkill],
};
