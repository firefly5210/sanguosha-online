import { getGeneralMeta } from '@sgs/shared';
import { getPlayerEquipList } from '../../core/GameState.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askCardPicker,
  askYesNo,
  emitSkillFx,
  exileCards,
  returnExileCards,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('jie_xusheng');
const pojunMeta = meta.skills.find((s) => s.id === 'pojun')!;

export const POJUN_EXILE_TAG = 'pojun';
const POJUN_TURN_END_LISTENER_ID = 'pojun_return_all';

export const pojunSkill: SkillDef = {
  id: pojunMeta.id,
  nameZh: pojunMeta.nameZh,
  type: pojunMeta.type,
  descriptionZh: pojunMeta.descriptionZh,
  triggers: [
    {
      event: 'after_target_specified',
      priority: 15,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        payload.virtualCard.name === 'sha' &&
        payload.target.alive &&
        payload.target.hp > 0 &&
        (payload.target.hand.length > 0 ||
          getPlayerEquipList(payload.target).length > 0),
      handler: async (ctx, payload) => {
        const { engine, owner } = ctx;
        const { target } = payload;
        const totalAvailable =
          target.hand.length + getPlayerEquipList(target).length;
        const maxExile = Math.min(target.hp, totalAvailable);
        if (maxExile <= 0) return;

        const activate = await askYesNo(
          engine,
          owner,
          'pojun',
          `是否对 ${engine.getPlayerDisplayName(target)} 发动【破军】，扣置其至多 ${maxExile} 张牌于其武将牌上？`,
          '破军'
        );
        if (!activate) return;

        const picks = await askCardPicker(engine, owner, {
          reason: 'pojun',
          titleZh: `破军（至多选择 ${maxExile} 张）`,
          promptText: `请选择扣置 ${engine.getPlayerDisplayName(target)} 的 1~${maxExile} 张牌（本回合结束时归还）`,
          target,
          zones: ['hand', 'equip'],
          minSelect: 1,
          maxSelect: maxExile,
          cancellable: true,
          revealHand: false,
        });

        if (picks.length === 0) return;

        emitSkillFx(
          engine,
          owner,
          'pojun',
          '破军',
          `${engine.getPlayerDisplayName(owner)} 对 ${engine.getPlayerDisplayName(target)} 发动【破军】，扣置了其 ${picks.length} 张牌！`
        );

        await exileCards(
          engine,
          target,
          picks.map((p) => p.card),
          {
            tag: POJUN_EXILE_TAG,
            labelZh: '破军',
            visibleTo: [],
            fromPlayerId: target.playerId,
            reason: 'pojun',
          }
        );

        // Register a turn-end system listener so exiled cards ALWAYS return at turn_end
        // even if 界徐盛 dies or has skills sealed later in the turn.
        engine.events.on(
          'turn_end',
          POJUN_TURN_END_LISTENER_ID,
          async (eng) => {
            eng.events.off('turn_end', POJUN_TURN_END_LISTENER_ID);
            for (const p of eng.state.players) {
              if (
                p.exiles.some(
                  (e) => e.tag === POJUN_EXILE_TAG && e.cards.length > 0
                )
              ) {
                const returned = await returnExileCards(
                  eng,
                  p,
                  POJUN_EXILE_TAG,
                  p,
                  'hand'
                );
                if (returned.length > 0 && p.alive) {
                  eng.log(
                    `回合结束，${eng.getPlayerDisplayName(p)} 收回了因【破军】扣置的 ${returned.length} 张牌。`,
                    'skill'
                  );
                }
              }
            }
          }
        );
      },
    },
    {
      event: 'damage_inflict',
      priority: 20,
      canTrigger: (ctx, payload) =>
        !payload.isChained &&
        !payload.prevented &&
        payload.source?.playerId === ctx.owner.playerId &&
        payload.virtualCard?.name === 'sha' &&
        payload.target.hand.length <= ctx.owner.hand.length &&
        getPlayerEquipList(payload.target).length <=
          getPlayerEquipList(ctx.owner).length,
      handler: async (ctx, payload) => {
        payload.amount += 1;
        emitSkillFx(
          ctx.engine,
          ctx.owner,
          'pojun',
          '破军',
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 的【破军】生效（目标手牌数与装备数均不大于你），此【杀】伤害 +1！`
        );
      },
    },
  ],
};

export const jieXushengGeneral: GeneralDef = {
  id: meta.id,
  meta,
  skills: [pojunSkill],
};
