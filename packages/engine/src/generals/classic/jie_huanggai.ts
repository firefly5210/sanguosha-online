import { getGeneralMeta } from '@sgs/shared';
import { getPlayerEquipList } from '../../core/GameState.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  discardCards,
  drawCards,
  emitSkillFx,
  getTurnFlag,
  loseHp,
  setTurnFlag,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('jie_huanggai');
const kurouMeta = meta.skills.find((s) => s.id === 'kurou')!;
const zhaxiangMeta = meta.skills.find((s) => s.id === 'zhaxiang')!;

const ZHAXIANG_PLAY_COUNT_FLAG = 'zhaxiang_play_count';
const ZHAXIANG_RED_SHA_FLAG = 'zhaxiang_red_sha';

const kurouSkill: SkillDef = {
  id: kurouMeta.id,
  nameZh: kurouMeta.nameZh,
  type: kurouMeta.type,
  locked: kurouMeta.locked,
  descriptionZh: kurouMeta.descriptionZh,
  active: {
    maxUsesPerPhase: 1,
    getOption: (ctx) => {
      const { owner } = ctx;
      const allCards = [...owner.hand, ...getPlayerEquipList(owner)];
      if (allCards.length === 0) return null;

      return {
        skillId: 'kurou',
        labelZh: '苦肉',
        mode: 'active',
        minCards: 1,
        maxCards: 1,
        validCardIds: allCards.map((c) => c.id),
        allowEquipCards: true,
        minTargets: 0,
        maxTargets: 0,
        validTargetIds: [],
        hintZh: '弃置1张牌，然后失去1点体力',
      };
    },
    execute: async (ctx, { selectedCards }) => {
      const { engine, owner } = ctx;
      if (selectedCards.length !== 1 || !owner.alive) return;

      emitSkillFx(
        engine,
        owner,
        'kurou',
        '苦肉',
        `${engine.getPlayerDisplayName(owner)} 发动了【苦肉】，弃置一张牌并失去 1 点体力！`
      );

      await discardCards(engine, owner, selectedCards, 'kurou');
      if (!owner.alive || engine.state.victory || engine.state.aborted) return;

      await loseHp(engine, owner, 1, owner);
    },
  },
};

const zhaxiangSkill: SkillDef = {
  id: zhaxiangMeta.id,
  nameZh: zhaxiangMeta.nameZh,
  type: zhaxiangMeta.type,
  locked: true,
  descriptionZh: zhaxiangMeta.descriptionZh,
  triggers: [
    {
      event: 'after_hp_lost',
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        payload.amount > 0 &&
        ctx.owner.alive,
      handler: async (ctx, payload) => {
        const { engine, state, owner } = ctx;
        const inOwnPlayPhase =
          state.turn.activePlayerId === owner.playerId &&
          state.turn.phase === 'play';

        for (let i = 0; i < payload.amount; i++) {
          if (!owner.alive || state.victory || state.aborted) break;

          emitSkillFx(
            engine,
            owner,
            'zhaxiang',
            '诈降',
            `${engine.getPlayerDisplayName(owner)} 触发【诈降】，摸三张牌${inOwnPlayPhase ? '，本回合红【杀】无距离限制且不可闪避，出【杀】次数+1' : ''}！`
          );

          await drawCards(engine, owner, 3, { reason: 'zhaxiang' });

          if (inOwnPlayPhase) {
            const prevCount =
              getTurnFlag<number>(owner, ZHAXIANG_PLAY_COUNT_FLAG) ?? 0;
            setTurnFlag(owner, ZHAXIANG_PLAY_COUNT_FLAG, prevCount + 1);
            setTurnFlag(owner, ZHAXIANG_RED_SHA_FLAG, true);
            engine.notifyStateChange();
          }
        }
      },
    },
  ],
  modifier: {
    slashLimitDelta: (_state, owner, player) => {
      if (owner.playerId !== player.playerId) return 0;
      return getTurnFlag<number>(player, ZHAXIANG_PLAY_COUNT_FLAG) ?? 0;
    },
    unlimitedDistance: (_state, owner, player, card) => {
      if (owner.playerId !== player.playerId) return false;
      if (!getTurnFlag<boolean>(player, ZHAXIANG_RED_SHA_FLAG)) return false;
      return card.name === 'sha' && card.color === 'red';
    },
    isUnrespondable: (_state, owner, attacker, _target, card) => {
      if (owner.playerId !== attacker.playerId) return false;
      if (!getTurnFlag<boolean>(attacker, ZHAXIANG_RED_SHA_FLAG)) return false;
      return card.name === 'sha' && card.color === 'red';
    },
  },
};

export const JIE_HUANGGAI: GeneralDef = {
  id: 'jie_huanggai',
  meta,
  skills: [kurouSkill, zhaxiangSkill],
};
