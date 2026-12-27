import {
  CARD_DEFS,
  getCardDisplayName,
  getGeneralMeta,
} from '@sgs/shared';
import {
  findCardOnPlayer,
  getPlayerEquipList,
} from '../../core/GameState.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askChooseOption,
  askYesNo,
  discardCards,
  drawCards,
  emitSkillFx,
  moveCards,
  recoverHp,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('jie_sunshangxiang');
const jieyinMeta = meta.skills.find((s) => s.id === 'jieyin')!;
const xiaojiMeta = meta.skills.find((s) => s.id === 'xiaoji')!;

const jieyinSkill: SkillDef = {
  id: jieyinMeta.id,
  nameZh: jieyinMeta.nameZh,
  type: jieyinMeta.type,
  locked: jieyinMeta.locked,
  descriptionZh: jieyinMeta.descriptionZh,
  active: {
    maxUsesPerPhase: 1,
    getOption: (ctx) => {
      const { engine, state, owner } = ctx;
      const validCards = [...owner.hand, ...getPlayerEquipList(owner)];
      if (validCards.length === 0) return null;

      const maleTargets = engine.seats
        .getClockwiseOrder(state, owner.playerId, false)
        .filter((p) => p.gender === 'male');
      if (maleTargets.length === 0) return null;

      return {
        skillId: 'jieyin',
        labelZh: '结姻',
        mode: 'active',
        minCards: 1,
        maxCards: 1,
        validCardIds: validCards.map((c) => c.id),
        allowEquipCards: true,
        minTargets: 1,
        maxTargets: 1,
        validTargetIds: maleTargets.map((p) => p.playerId),
        hintZh: '弃置1张手牌或将1张装备牌置入一名男性角色的装备区',
      };
    },
    execute: async (ctx, { selectedCards, targetIds }) => {
      const { engine, state, owner } = ctx;
      const card = selectedCards[0];
      const target = targetIds[0] ? state.playerMap.get(targetIds[0]) : undefined;
      if (!card || !target || !owner.alive || !target.alive) return;

      const found = findCardOnPlayer(owner, card.id);
      if (!found) return;

      const isEquipCard = CARD_DEFS[card.name].category === 'equip';
      let mode: 'discard' | 'equip_target';

      if (found.zone === 'equip') {
        // An equipped card can only be placed into target's equip zone
        mode = 'equip_target';
      } else if (isEquipCard) {
        // An equip card in hand can be either discarded or placed into target's equip zone
        const chosen = await askChooseOption(engine, owner, {
          reason: 'jieyin_mode',
          titleZh: '结姻',
          promptText: `请选择如何使用【${getCardDisplayName(card.name)}】发动【结姻】：`,
          options: [
            {
              id: 'equip_target',
              labelZh: `置入 ${engine.getPlayerDisplayName(target)} 的装备区`,
            },
            {
              id: 'discard',
              labelZh: '弃置此手牌',
            },
          ],
          cancellable: false,
        });
        mode = chosen === 'discard' ? 'discard' : 'equip_target';
      } else {
        mode = 'discard';
      }

      emitSkillFx(
        engine,
        owner,
        'jieyin',
        '结姻',
        mode === 'equip_target'
          ? `${engine.getPlayerDisplayName(owner)} 对 ${engine.getPlayerDisplayName(target)} 发动了【结姻】，将【${getCardDisplayName(card.name)}】置入其装备区！`
          : `${engine.getPlayerDisplayName(owner)} 对 ${engine.getPlayerDisplayName(target)} 发动了【结姻】，弃置了一张手牌！`
      );

      if (mode === 'equip_target') {
        await moveCards(engine, [
          {
            card,
            fromPlayerId: owner.playerId,
            fromZone: found.zone,
            toPlayerId: target.playerId,
            toZone: 'equip',
            reason: 'jieyin',
          },
        ]);
      } else {
        await discardCards(engine, owner, [card], 'jieyin');
      }

      if (!owner.alive || !target.alive || state.victory || state.aborted) {
        return;
      }

      if (owner.hp > target.hp) {
        await drawCards(engine, owner, 1, { reason: 'jieyin' });
        if (target.alive && !state.victory && !state.aborted) {
          await recoverHp(engine, target, 1, owner);
        }
      } else if (target.hp > owner.hp) {
        await drawCards(engine, target, 1, { reason: 'jieyin' });
        if (owner.alive && !state.victory && !state.aborted) {
          await recoverHp(engine, owner, 1, owner);
        }
      } else {
        engine.log(
          `${engine.getPlayerDisplayName(owner)} 与 ${engine.getPlayerDisplayName(target)} 体力值相同，无摸牌或回复效果。`,
          'skill'
        );
      }
    },
  },
};

const xiaojiSkill: SkillDef = {
  id: xiaojiMeta.id,
  nameZh: xiaojiMeta.nameZh,
  type: xiaojiMeta.type,
  locked: xiaojiMeta.locked,
  descriptionZh: xiaojiMeta.descriptionZh,
  triggers: [
    {
      event: 'cards_moved',
      canTrigger: (ctx, payload) =>
        ctx.owner.alive &&
        payload.moves.some(
          (m) => m.fromZone === 'equip' && m.fromPlayerId === ctx.owner.playerId
        ),
      handler: async (ctx, payload) => {
        const { engine, state, owner } = ctx;
        const lostCount = payload.moves.filter(
          (m) => m.fromZone === 'equip' && m.fromPlayerId === owner.playerId
        ).length;

        for (let i = 0; i < lostCount; i++) {
          if (!owner.alive || state.victory || state.aborted) break;

          const activate = await askYesNo(
            engine,
            owner,
            'xiaoji',
            '你失去了装备区里的一张牌，是否发动【枭姬】摸两张牌？',
            '枭姬'
          );
          if (!activate) continue;

          emitSkillFx(
            engine,
            owner,
            'xiaoji',
            '枭姬',
            `${engine.getPlayerDisplayName(owner)} 发动了【枭姬】，摸两张牌！`
          );

          await drawCards(engine, owner, 2, { reason: 'xiaoji' });
        }
      },
    },
  ],
};

export const JIE_SUNSHANGXIANG: GeneralDef = {
  id: 'jie_sunshangxiang',
  meta,
  skills: [jieyinSkill, xiaojiSkill],
};
