import { getGeneralMeta } from '@sgs/shared';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askCardPicker,
  askChooseTarget,
  emitSkillFx,
  moveCards,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('jie_zhangliao');
const tuxiMeta = meta.skills.find((s) => s.id === 'tuxi')!;

const tuxiSkill: SkillDef = {
  id: tuxiMeta.id,
  nameZh: tuxiMeta.nameZh,
  type: tuxiMeta.type,
  locked: tuxiMeta.locked,
  descriptionZh: tuxiMeta.descriptionZh,
  triggers: [
    {
      event: 'phase_draw_modify',
      canTrigger: (ctx, payload) => {
        if (payload.player.playerId !== ctx.owner.playerId) return false;
        if (!ctx.owner.alive || payload.drawCount <= 0) return false;
        return ctx.engine.seats
          .getClockwiseOrder(ctx.state, ctx.owner.playerId, false)
          .some((p) => p.hand.length > 0);
      },
      handler: async (ctx, payload) => {
        const { engine, state, owner } = ctx;
        const eligibleTargets = engine.seats
          .getClockwiseOrder(state, owner.playerId, false)
          .filter((p) => p.hand.length > 0);

        const maxSteal = Math.min(payload.drawCount, eligibleTargets.length);
        if (maxSteal <= 0) return;

        const chosenTargets = await askChooseTarget(engine, owner, {
          reason: 'tuxi',
          promptText: `是否发动【突袭】，少摸至多 ${maxSteal} 张牌，改为获得等量其他角色的各一张手牌？（取消则正常摸牌）`,
          validTargets: eligibleTargets,
          minTargets: 1,
          maxTargets: maxSteal,
          cancellable: true,
        });

        if (chosenTargets.length === 0) return;

        // Sort targets clockwise from owner
        const chosenSet = new Set(chosenTargets.map((t) => t.playerId));
        const orderedTargets = engine.seats
          .getClockwiseOrder(state, owner.playerId, false)
          .filter((p) => chosenSet.has(p.playerId));

        payload.drawCount = Math.max(0, payload.drawCount - orderedTargets.length);

        emitSkillFx(
          engine,
          owner,
          'tuxi',
          '突袭',
          `${engine.getPlayerDisplayName(owner)} 发动了【突袭】，少摸 ${orderedTargets.length} 张牌，改为获得 ${orderedTargets.map((t) => engine.getPlayerDisplayName(t)).join('、')} 各一张手牌！`
        );

        for (const target of orderedTargets) {
          if (
            !owner.alive ||
            !target.alive ||
            target.hand.length === 0 ||
            state.victory ||
            state.aborted
          ) {
            continue;
          }

          const picks = await askCardPicker(engine, owner, {
            reason: 'snatch',
            titleZh: '突袭',
            promptText: `【突袭】请选择获得 ${engine.getPlayerDisplayName(target)} 的一张手牌`,
            target,
            zones: ['hand'],
            minSelect: 1,
            maxSelect: 1,
            cancellable: false,
          });

          const pick = picks[0];
          if (pick) {
            await moveCards(engine, [
              {
                card: pick.card,
                fromPlayerId: target.playerId,
                fromZone: 'hand',
                toPlayerId: owner.playerId,
                toZone: 'hand',
                reason: 'tuxi',
              },
            ]);
          }
        }
      },
    },
  ],
};

export const JIE_ZHANGLIAO: GeneralDef = {
  id: 'jie_zhangliao',
  meta,
  skills: [tuxiSkill],
};
