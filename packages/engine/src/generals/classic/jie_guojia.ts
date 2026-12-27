import {
  formatRank,
  getCardDisplayName,
  getGeneralMeta,
  SUIT_SYMBOL,
} from '@sgs/shared';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askChooseCards,
  askChooseTarget,
  askYesNo,
  drawCards,
  emitSkillFx,
  moveCards,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('jie_guojia');
const tianduMeta = meta.skills.find((s) => s.id === 'tiandu')!;
const yijiMeta = meta.skills.find((s) => s.id === 'yiji')!;

const tianduSkill: SkillDef = {
  id: tianduMeta.id,
  nameZh: tianduMeta.nameZh,
  type: tianduMeta.type,
  locked: tianduMeta.locked,
  descriptionZh: tianduMeta.descriptionZh,
  triggers: [
    {
      event: 'after_judge',
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        ctx.owner.alive &&
        ctx.state.processingCards.some((e) => e.card.id === payload.card.id),
      handler: async (ctx, payload) => {
        const { engine, state, owner } = ctx;
        const cardDesc = `${SUIT_SYMBOL[payload.card.suit]}${formatRank(payload.card.rank)}【${getCardDisplayName(payload.card.name, payload.card.element)}】`;

        const activate = await askYesNo(
          engine,
          owner,
          'tiandu',
          `是否发动【天妒】获得判定牌 ${cardDesc}？`,
          '天妒'
        );
        if (!activate) return;

        if (!state.processingCards.some((e) => e.card.id === payload.card.id)) {
          return;
        }

        emitSkillFx(
          engine,
          owner,
          'tiandu',
          '天妒',
          `${engine.getPlayerDisplayName(owner)} 发动了【天妒】，获得了判定牌 ${cardDesc}！`
        );

        await moveCards(engine, [
          {
            card: payload.card,
            fromZone: 'processing',
            toPlayerId: owner.playerId,
            toZone: 'hand',
            reason: 'tiandu',
          },
        ]);
      },
    },
  ],
};

const yijiSkill: SkillDef = {
  id: yijiMeta.id,
  nameZh: yijiMeta.nameZh,
  type: yijiMeta.type,
  locked: yijiMeta.locked,
  descriptionZh: yijiMeta.descriptionZh,
  triggers: [
    {
      event: 'after_damage',
      canTrigger: (ctx, payload) =>
        payload.target.playerId === ctx.owner.playerId &&
        payload.amount > 0 &&
        ctx.owner.alive,
      handler: async (ctx, payload) => {
        const { engine, state, owner } = ctx;

        for (let i = 0; i < payload.amount; i++) {
          if (!owner.alive || state.victory || state.aborted) break;

          const activate = await askYesNo(
            engine,
            owner,
            'yiji',
            `是否发动【遗计】摸两张牌并可分配至多两张手牌给其他角色？（第 ${i + 1}/${payload.amount} 点伤害）`,
            '遗计'
          );
          if (!activate) break;

          emitSkillFx(
            engine,
            owner,
            'yiji',
            '遗计',
            `${engine.getPlayerDisplayName(owner)} 发动了【遗计】，摸两张牌！`
          );

          await drawCards(engine, owner, 2, { reason: 'yiji' });

          let remainingToGive = 2;
          while (
            remainingToGive > 0 &&
            owner.alive &&
            owner.hand.length > 0 &&
            !state.victory &&
            !state.aborted
          ) {
            const others = engine.seats.getClockwiseOrder(
              state,
              owner.playerId,
              false
            );
            if (others.length === 0) break;

            const chosenCards = await askChooseCards(engine, owner, {
              reason: 'give_cards',
              promptText: `【遗计】你可以选择至多 ${remainingToGive} 张手牌交给一名其他角色（取消则不再分配）`,
              minCount: 1,
              maxCount: Math.min(remainingToGive, owner.hand.length),
              validCards: owner.hand,
              zones: ['hand'],
              cancellable: true,
            });
            if (chosenCards.length === 0) break;

            const targets = await askChooseTarget(engine, owner, {
              reason: 'yiji_give',
              promptText: `【遗计】请选择接收这 ${chosenCards.length} 张牌的其他角色`,
              validTargets: others,
              minTargets: 1,
              maxTargets: 1,
              cancellable: true,
            });
            const recipient = targets[0];
            if (!recipient || !recipient.alive) break;

            await moveCards(
              engine,
              chosenCards.map((card) => ({
                card,
                fromPlayerId: owner.playerId,
                fromZone: 'hand' as const,
                toPlayerId: recipient.playerId,
                toZone: 'hand' as const,
                reason: 'yiji',
              }))
            );

            engine.log(
              `${engine.getPlayerDisplayName(owner)} 通过【遗计】将 ${chosenCards.length} 张牌交给了 ${engine.getPlayerDisplayName(recipient)}。`,
              'skill'
            );

            remainingToGive -= chosenCards.length;
          }
        }
      },
    },
  ],
};

export const JIE_GUOJIA: GeneralDef = {
  id: 'jie_guojia',
  meta,
  skills: [tianduSkill, yijiSkill],
};
