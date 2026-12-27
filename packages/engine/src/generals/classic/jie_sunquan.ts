import { getGeneralMeta } from '@sgs/shared';
import { getPlayerEquipList } from '../../core/GameState.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  discardCards,
  drawCards,
  emitSkillFx,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('jie_sunquan');
const zhihengMeta = meta.skills.find((s) => s.id === 'zhiheng')!;

const zhihengSkill: SkillDef = {
  id: zhihengMeta.id,
  nameZh: zhihengMeta.nameZh,
  type: zhihengMeta.type,
  locked: zhihengMeta.locked,
  descriptionZh: zhihengMeta.descriptionZh,
  active: {
    maxUsesPerPhase: 1,
    getOption: (ctx) => {
      const { owner } = ctx;
      const allCards = [...owner.hand, ...getPlayerEquipList(owner)];
      if (allCards.length === 0) return null;

      return {
        skillId: 'zhiheng',
        labelZh: '制衡',
        mode: 'active',
        minCards: 1,
        maxCards: allCards.length,
        validCardIds: allCards.map((c) => c.id),
        allowEquipCards: true,
        minTargets: 0,
        maxTargets: 0,
        validTargetIds: [],
        hintZh: '选择任意张手牌或装备牌弃置并摸等量牌（弃光手牌多摸1张）',
      };
    },
    execute: async (ctx, { selectedCards }) => {
      const { engine, owner } = ctx;
      if (selectedCards.length === 0 || !owner.alive) return;

      const selectedIds = new Set(selectedCards.map((c) => c.id));
      const hadHandCards = owner.hand.length > 0;
      const discardedAllHand =
        hadHandCards && owner.hand.every((c) => selectedIds.has(c.id));

      emitSkillFx(
        engine,
        owner,
        'zhiheng',
        '制衡',
        `${engine.getPlayerDisplayName(owner)} 发动了【制衡】，弃置 ${selectedCards.length} 张牌${discardedAllHand ? '（弃光所有手牌，额外多摸 1 张）' : ''}！`
      );

      const discarded = await discardCards(engine, owner, selectedCards, 'zhiheng');
      if (!owner.alive || engine.state.victory || engine.state.aborted) return;

      const drawCount = discarded.length + (discardedAllHand ? 1 : 0);
      if (drawCount > 0) {
        await drawCards(engine, owner, drawCount, { reason: 'zhiheng' });
      }
    },
  },
};

export const JIE_SUNQUAN: GeneralDef = {
  id: 'jie_sunquan',
  meta,
  skills: [zhihengSkill],
};
