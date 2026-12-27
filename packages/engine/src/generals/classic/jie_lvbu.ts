import {
  CARD_DEFS,
  formatRank,
  getCardDisplayName,
  getGeneralMeta,
  SUIT_SYMBOL,
  type VirtualCard,
} from '@sgs/shared';
import { getPlayerAllCards } from '../../core/GameState.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askCardPicker,
  askChooseTarget,
  askYesNo,
  drawCards,
  emitSkillFx,
  moveCards,
  useVirtualCard,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('jie_lvbu');
const wushuangMeta = meta.skills.find((s) => s.id === 'wushuang')!;
const liyuMeta = meta.skills.find((s) => s.id === 'liyu')!;

const wushuangSkill: SkillDef = {
  id: wushuangMeta.id,
  nameZh: wushuangMeta.nameZh,
  type: wushuangMeta.type,
  locked: true,
  descriptionZh: wushuangMeta.descriptionZh,
  triggers: [
    {
      event: 'after_target_specified',
      priority: 10,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        (payload.virtualCard.name === 'sha' ||
          payload.virtualCard.name === 'juedou'),
      handler: async (ctx, payload) => {
        const { engine, owner } = ctx;
        const msg =
          payload.virtualCard.name === 'sha'
            ? `${engine.getPlayerDisplayName(owner)} 的【无双】生效，${engine.getPlayerDisplayName(payload.target)} 须连续使用两张【闪】抵消！`
            : `${engine.getPlayerDisplayName(owner)} 的【无双】生效，${engine.getPlayerDisplayName(payload.target)} 每次须连续打出两张【杀】！`;
        emitSkillFx(engine, owner, 'wushuang', '无双', msg);
      },
    },
    {
      event: 'target_confirmed',
      priority: 10,
      canTrigger: (ctx, payload) =>
        payload.target.playerId === ctx.owner.playerId &&
        payload.virtualCard.name === 'juedou',
      handler: async (ctx, payload) => {
        const { engine, owner } = ctx;
        emitSkillFx(
          engine,
          owner,
          'wushuang',
          '无双',
          `${engine.getPlayerDisplayName(owner)} 的【无双】生效，${engine.getPlayerDisplayName(payload.player)} 每次须连续打出两张【杀】！`
        );
      },
    },
  ],
  modifier: {
    requiredShanCount: (_state, owner, attacker, _target, card) => {
      if (owner.playerId === attacker.playerId && card.name === 'sha') {
        return 2;
      }
      return undefined;
    },
    requiredJuedouShaCount: (_state, owner, asker, _responder) => {
      if (owner.playerId === asker.playerId) {
        return 2;
      }
      return undefined;
    },
  },
};

const liyuSkill: SkillDef = {
  id: liyuMeta.id,
  nameZh: liyuMeta.nameZh,
  type: liyuMeta.type,
  locked: liyuMeta.locked,
  descriptionZh: liyuMeta.descriptionZh,
  triggers: [
    {
      event: 'after_damage_dealt',
      canTrigger: (ctx, payload) =>
        payload.source.playerId === ctx.owner.playerId &&
        payload.target.playerId !== ctx.owner.playerId &&
        ctx.owner.alive &&
        payload.target.alive &&
        payload.virtualCard?.name === 'sha' &&
        getPlayerAllCards(payload.target, true).length > 0,
      handler: async (ctx, payload) => {
        const { engine, state, owner } = ctx;
        const { target } = payload;

        const activate = await askYesNo(
          engine,
          owner,
          'liyu',
          `是否对 ${engine.getPlayerDisplayName(target)} 发动【利驭】，获得其区域内一张牌？`,
          '利驭'
        );
        if (!activate) return;

        emitSkillFx(
          engine,
          owner,
          'liyu',
          '利驭',
          `${engine.getPlayerDisplayName(owner)} 对 ${engine.getPlayerDisplayName(target)} 发动了【利驭】！`
        );

        const picks = await askCardPicker(engine, owner, {
          reason: 'snatch',
          titleZh: '利驭',
          promptText: `【利驭】请选择获得 ${engine.getPlayerDisplayName(target)} 区域内的一张牌`,
          target,
          zones: ['hand', 'equip', 'judge'],
          minSelect: 1,
          maxSelect: 1,
          cancellable: false,
        });

        const pick = picks[0];
        if (!pick) return;

        const obtainedCard = pick.card;
        await moveCards(engine, [
          {
            card: obtainedCard,
            fromPlayerId: target.playerId,
            fromZone: pick.zone,
            toPlayerId: owner.playerId,
            toZone: 'hand',
            reason: 'liyu',
          },
        ]);

        const cardDesc = `${SUIT_SYMBOL[obtainedCard.suit]}${formatRank(obtainedCard.rank)}【${getCardDisplayName(obtainedCard.name, obtainedCard.element)}】`;
        const isEquipCard = CARD_DEFS[obtainedCard.name].category === 'equip';

        if (!owner.alive || !target.alive || state.victory || state.aborted) {
          return;
        }

        if (isEquipCard) {
          engine.log(
            `${engine.getPlayerDisplayName(owner)} 通过【利驭】获得了装备牌 ${cardDesc}，令 ${engine.getPlayerDisplayName(target)} 摸一张牌。`,
            'skill'
          );
          await drawCards(engine, target, 1, { reason: 'liyu' });
        } else {
          const virtualDuel: VirtualCard = {
            name: 'juedou',
            suit: 'none',
            color: 'none',
            sourceCards: [],
            skillId: 'liyu',
          };
          const duelCandidates = engine.seats
            .getClockwiseOrder(state, target.playerId, false)
            .filter(
              (p) =>
                p.playerId !== owner.playerId &&
                p.playerId !== target.playerId &&
                engine.modifiers.canTarget(state, owner, virtualDuel, p)
            );

          if (duelCandidates.length === 0) {
            engine.log(
              `${engine.getPlayerDisplayName(owner)} 通过【利驭】获得了非装备牌 ${cardDesc}，但场上无其他可被指定为【决斗】目标的角色。`,
              'skill'
            );
            return;
          }

          const chosenTargets = await askChooseTarget(engine, target, {
            reason: 'liyu_duel_target',
            promptText: `【利驭】请指定另一名角色，视为 ${engine.getPlayerDisplayName(owner)} 对其使用一张【决斗】`,
            validTargets: duelCandidates,
            minTargets: 1,
            maxTargets: 1,
            cancellable: false,
          });
          const duelTarget = chosenTargets[0] ?? duelCandidates[0];
          if (!duelTarget || !duelTarget.alive) return;

          engine.log(
            `${engine.getPlayerDisplayName(target)} 指定 ${engine.getPlayerDisplayName(duelTarget)}，视为 ${engine.getPlayerDisplayName(owner)} 对其使用一张【决斗】！`,
            'skill'
          );

          await useVirtualCard(engine, owner, 'juedou', [duelTarget], {
            skillId: 'liyu',
          });
        }
      },
    },
  ],
};

export const JIE_LVBU: GeneralDef = {
  id: 'jie_lvbu',
  meta,
  skills: [wushuangSkill, liyuSkill],
};
