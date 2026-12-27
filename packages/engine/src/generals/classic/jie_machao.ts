import {
  getGeneralMeta,
  SUIT_NAME_ZH,
  SUIT_SYMBOL,
} from '@sgs/shared';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askYesNo,
  emitSkillFx,
  runJudge,
  setTurnFlag,
} from '../../skills/helpers.js';
import { askCardResponse } from '../../actions/card-response.js';

const meta = getGeneralMeta('jie_machao');
const mashuMeta = meta.skills.find((s) => s.id === 'mashu')!;
const tieqiMeta = meta.skills.find((s) => s.id === 'tieqi')!;

const mashuSkill: SkillDef = {
  id: mashuMeta.id,
  nameZh: mashuMeta.nameZh,
  type: mashuMeta.type,
  locked: true,
  descriptionZh: mashuMeta.descriptionZh,
  modifier: {
    distanceFromDelta: (_state, owner, from, to) => {
      if (owner.playerId === from.playerId && from.playerId !== to.playerId) {
        return -1;
      }
      return 0;
    },
  },
};

const tieqiSkill: SkillDef = {
  id: tieqiMeta.id,
  nameZh: tieqiMeta.nameZh,
  type: tieqiMeta.type,
  locked: tieqiMeta.locked,
  descriptionZh: tieqiMeta.descriptionZh,
  triggers: [
    {
      event: 'after_target_specified',
      priority: 20,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        payload.virtualCard.name === 'sha' &&
        payload.target.alive &&
        ctx.owner.alive,
      handler: async (ctx, payload) => {
        const { engine, state, owner } = ctx;
        const { target, useCtx } = payload;

        const activate = await askYesNo(
          engine,
          owner,
          'tieqi',
          `是否对 ${engine.getPlayerDisplayName(target)} 发动【铁骑】（令其本回合非锁定技失效并判定）？`,
          '铁骑'
        );
        if (!activate) return;

        emitSkillFx(
          engine,
          owner,
          'tieqi',
          '铁骑',
          `${engine.getPlayerDisplayName(owner)} 对 ${engine.getPlayerDisplayName(target)} 发动了【铁骑】，令其本回合所有非锁定技失效！`
        );

        // Seal target's non-locked skills until end of turn
        setTurnFlag(target, 'sealed_non_locked', true);
        engine.notifyStateChange();

        // Run judge (subject to 鬼才 & 天妒)
        const judgeRes = await runJudge(
          engine,
          owner,
          'tieqi',
          () => true,
          '铁骑'
        );
        if (!judgeRes || !target.alive || state.victory || state.aborted) {
          return;
        }

        const suit = judgeRes.card.suit;
        const resp = await askCardResponse(engine, target, {
          usage: 'play',
          reason: 'tieqi_discard',
          requiredSuits: [suit],
          allowEquipCards: true,
          cancellable: true,
          sourcePlayerId: owner.playerId,
          targetPlayerId: target.playerId,
          cardName: 'sha',
          judgeCard: judgeRes.card,
          promptText: `【铁骑】判定结果为 ${SUIT_NAME_ZH[suit]}(${SUIT_SYMBOL[suit]})，是否弃置一张 ${SUIT_SYMBOL[suit]} 牌？否则不能使用【闪】响应此【杀】。`,
        });

        if (resp) {
          engine.emitFx({
            type: 'discard_cards',
            playerId: target.playerId,
            cards: resp.sourceCards.map((c) => ({ ...c })),
          });
          engine.log(
            `${engine.getPlayerDisplayName(target)} 弃置了一张 ${SUIT_NAME_ZH[suit]} 牌，仍可使用【闪】响应此【杀】。`,
            'action'
          );
        } else {
          useCtx.unrespondableTargets.add(target.playerId);
          engine.log(
            `${engine.getPlayerDisplayName(target)} 未弃置 ${SUIT_NAME_ZH[suit]} 牌，无法使用【闪】响应此【杀】！`,
            'skill'
          );
        }
      },
    },
  ],
};

export const JIE_MACHAO: GeneralDef = {
  id: 'jie_machao',
  meta,
  skills: [mashuSkill, tieqiSkill],
};
