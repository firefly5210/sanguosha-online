import { getGeneralMeta } from '@sgs/shared';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askYesNo,
  drawCards,
  emitSkillFx,
  moveCards,
  type CardMoveSpec,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('jie_caocao');
const jianxiongMeta = meta.skills.find((s) => s.id === 'jianxiong')!;

const jianxiongSkill: SkillDef = {
  id: jianxiongMeta.id,
  nameZh: jianxiongMeta.nameZh,
  type: jianxiongMeta.type,
  locked: jianxiongMeta.locked,
  descriptionZh: jianxiongMeta.descriptionZh,
  triggers: [
    {
      event: 'after_damage',
      canTrigger: (ctx, payload) =>
        payload.target.playerId === ctx.owner.playerId && ctx.owner.alive,
      handler: async (ctx, payload) => {
        const { engine, state, owner } = ctx;

        const activate = await askYesNo(
          engine,
          owner,
          'jianxiong',
          '你受到了伤害，是否发动【奸雄】获得对你造成伤害的牌并摸一张牌？',
          '奸雄'
        );
        if (!activate) return;

        // Collect all physical damage-causing cards still available in processing
        // (or discardPile specifically for 闪电, which is moved to discard before dealDamage)
        const moveSpecs: CardMoveSpec[] = [];
        const seenIds = new Set<string>();
        const isShandian = payload.virtualCard?.name === 'shandian';

        for (const card of payload.sourceCards) {
          if (seenIds.has(card.id)) continue;
          if (state.processingCards.some((e) => e.card.id === card.id)) {
            seenIds.add(card.id);
            moveSpecs.push({
              card,
              fromZone: 'processing',
              toPlayerId: owner.playerId,
              toZone: 'hand',
              reason: 'jianxiong',
            });
          } else if (
            isShandian &&
            state.discardPile.some((c) => c.id === card.id)
          ) {
            seenIds.add(card.id);
            moveSpecs.push({
              card,
              fromZone: 'discard_pile',
              toPlayerId: owner.playerId,
              toZone: 'hand',
              reason: 'jianxiong',
            });
          }
        }

        emitSkillFx(
          engine,
          owner,
          'jianxiong',
          '奸雄',
          `${engine.getPlayerDisplayName(owner)} 发动了【奸雄】${moveSpecs.length > 0 ? `，获得了 ${moveSpecs.length} 张造成伤害的牌并` : '，'}摸一张牌！`
        );

        if (moveSpecs.length > 0) {
          await moveCards(engine, moveSpecs);
        }

        if (owner.alive && !state.victory && !state.aborted) {
          await drawCards(engine, owner, 1, { reason: 'jianxiong' });
        }
      },
    },
  ],
};

export const JIE_CAOCAO: GeneralDef = {
  id: 'jie_caocao',
  meta,
  skills: [jianxiongSkill],
};
