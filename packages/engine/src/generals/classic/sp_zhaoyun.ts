import {
  getGeneralMeta,
  getSuitColor,
  type VirtualCard,
} from '@sgs/shared';
import type { PlayerState } from '../../core/GameState.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askCardPicker,
  askChooseTarget,
  askYesNo,
  emitSkillFx,
  moveCards,
} from '../../skills/helpers.js';
import { getBasicPlayableSpec } from '../../cards/basic.js';

const meta = getGeneralMeta('sp_zhaoyun');
const longdanMeta = meta.skills.find((s) => s.id === 'longdan')!;
const chongzhenMeta = meta.skills.find((s) => s.id === 'chongzhen')!;

const longdanSkill: SkillDef = {
  id: longdanMeta.id,
  nameZh: longdanMeta.nameZh,
  type: longdanMeta.type,
  locked: longdanMeta.locked,
  descriptionZh: longdanMeta.descriptionZh,
  viewAs: {
    getPlayPhaseOptions: (ctx) => {
      const { engine, owner } = ctx;
      const shans = owner.hand.filter((c) => c.name === 'shan');
      if (shans.length === 0) return [];

      const dummySha: VirtualCard = {
        name: 'sha',
        element: 'normal',
        suit: shans[0].suit,
        color: getSuitColor(shans[0].suit),
        sourceCards: [],
        skillId: 'longdan',
      };
      const spec = getBasicPlayableSpec(engine, owner, dummySha);
      if (!spec.playable) return [];

      return [
        {
          skillId: 'longdan',
          labelZh: '龙胆(杀)',
          mode: 'viewAs',
          minCards: 1,
          maxCards: 1,
          validCardIds: shans.map((c) => c.id),
          allowEquipCards: false,
          minTargets: spec.minTargets,
          maxTargets: spec.maxTargets,
          validTargetIds: spec.validTargetIds,
          viewAsCardName: 'sha',
          viewAsElement: 'normal',
          hintZh: '选择 1 张手牌【闪】当普通【杀】使用',
        },
      ];
    },
    getResponseOptions: (ctx, reqCtx) => {
      const { owner } = ctx;
      const options = [];

      if (reqCtx.requiredCardNames?.includes('shan')) {
        const shas = owner.hand.filter((c) => c.name === 'sha');
        if (shas.length > 0) {
          options.push({
            skillId: 'longdan',
            labelZh: '龙胆(闪)',
            mode: 'viewAs' as const,
            minCards: 1,
            maxCards: 1,
            validCardIds: shas.map((c) => c.id),
            allowEquipCards: false,
            minTargets: 0,
            maxTargets: 0,
            validTargetIds: [],
            viewAsCardName: 'shan' as const,
            hintZh: '选择 1 张手牌【杀】当【闪】使用或打出',
          });
        }
      }

      if (reqCtx.requiredCardNames?.includes('sha')) {
        const shans = owner.hand.filter((c) => c.name === 'shan');
        if (shans.length > 0) {
          options.push({
            skillId: 'longdan',
            labelZh: '龙胆(杀)',
            mode: 'viewAs' as const,
            minCards: 1,
            maxCards: 1,
            validCardIds: shans.map((c) => c.id),
            allowEquipCards: false,
            minTargets: 0,
            maxTargets: 0,
            validTargetIds: [],
            viewAsCardName: 'sha' as const,
            viewAsElement: 'normal' as const,
            hintZh: '选择 1 张手牌【闪】当普通【杀】使用或打出',
          });
        }
      }

      return options;
    },
    buildVirtualCard: (_ctx, selectedCards, requestedCardName) => {
      const card = selectedCards[0];
      if (selectedCards.length !== 1 || !card) return null;

      if (
        card.name === 'sha' &&
        (!requestedCardName || requestedCardName === 'shan')
      ) {
        return {
          name: 'shan',
          suit: card.suit,
          color: getSuitColor(card.suit),
          rank: card.rank,
          sourceCards: [card],
          skillId: 'longdan',
        };
      }

      if (
        card.name === 'shan' &&
        (!requestedCardName || requestedCardName === 'sha')
      ) {
        return {
          name: 'sha',
          element: 'normal',
          suit: card.suit,
          color: getSuitColor(card.suit),
          rank: card.rank,
          sourceCards: [card],
          skillId: 'longdan',
        };
      }

      return null;
    },
    onUsed: async (ctx, { virtualCard }) => {
      const { engine, owner } = ctx;
      const asLabel = virtualCard.name === 'shan' ? '闪' : '杀';
      emitSkillFx(
        engine,
        owner,
        'longdan',
        '龙胆',
        `${engine.getPlayerDisplayName(owner)} 发动了【龙胆】，将手牌当作【${asLabel}】！`
      );
    },
  },
};

async function stealOneHandCardForChongzhen(
  ctx: Parameters<NonNullable<SkillDef['triggers']>[number]['handler']>[0],
  candidates: PlayerState[]
): Promise<void> {
  const { engine, state, owner } = ctx;
  const eligible = candidates.filter(
    (p) => p.alive && p.playerId !== owner.playerId && p.hand.length > 0
  );
  if (eligible.length === 0 || !owner.alive || state.victory || state.aborted) {
    return;
  }

  const targetPrompt =
    eligible.length === 1
      ? `是否发动【冲阵】，立即获得 ${engine.getPlayerDisplayName(eligible[0])} 的一张手牌？`
      : '是否发动【冲阵】，立即获得一名目标角色的一张手牌？';

  const activate = await askYesNo(
    engine,
    owner,
    'chongzhen',
    targetPrompt,
    '冲阵'
  );
  if (!activate) return;

  let target: PlayerState | undefined;
  if (eligible.length === 1) {
    target = eligible[0];
  } else {
    const picked = await askChooseTarget(engine, owner, {
      reason: 'chongzhen_target',
      promptText: '【冲阵】请选择要获得手牌的目标角色',
      validTargets: eligible,
      minTargets: 1,
      maxTargets: 1,
      cancellable: true,
    });
    target = picked[0];
  }

  if (!target || !target.alive || target.hand.length === 0) return;

  emitSkillFx(
    engine,
    owner,
    'chongzhen',
    '冲阵',
    `${engine.getPlayerDisplayName(owner)} 发动了【冲阵】，从 ${engine.getPlayerDisplayName(target)} 处获得一张手牌！`
  );

  const picks = await askCardPicker(engine, owner, {
    reason: 'snatch',
    titleZh: '冲阵',
    promptText: `【冲阵】请选择获得 ${engine.getPlayerDisplayName(target)} 的一张手牌`,
    target,
    zones: ['hand'],
    minSelect: 1,
    maxSelect: 1,
    cancellable: false,
  });

  const pick = picks[0];
  if (!pick) return;

  await moveCards(engine, [
    {
      card: pick.card,
      fromPlayerId: target.playerId,
      fromZone: 'hand',
      toPlayerId: owner.playerId,
      toZone: 'hand',
      reason: 'chongzhen',
    },
  ]);
}

const chongzhenSkill: SkillDef = {
  id: chongzhenMeta.id,
  nameZh: chongzhenMeta.nameZh,
  type: chongzhenMeta.type,
  locked: chongzhenMeta.locked,
  descriptionZh: chongzhenMeta.descriptionZh,
  triggers: [
    {
      // Fired when SP赵云 uses 龙胆 (闪 -> 杀) in play phase, 借刀杀人, or 青龙偃月刀
      event: 'card_used',
      priority: 10,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        payload.virtualCard.skillId === 'longdan' &&
        payload.virtualCard.sourceCards.length > 0 &&
        payload.targets.some(
          (t) => t.alive && t.playerId !== ctx.owner.playerId && t.hand.length > 0
        ),
      handler: async (ctx, payload) => {
        await stealOneHandCardForChongzhen(ctx, payload.targets);
      },
    },
    {
      // Fired when SP赵云 responds with 龙胆 (杀 -> 闪 against 杀/万箭, 闪 -> 杀 against 决斗/南蛮)
      event: 'card_responded',
      priority: 10,
      canTrigger: (ctx, payload) => {
        if (payload.player.playerId !== ctx.owner.playerId) return false;
        if (payload.virtualCard.skillId !== 'longdan') return false;
        if (payload.virtualCard.sourceCards.length === 0) return false;
        // Skip usage==='use' && reason==='sha' because 借刀杀人/青龙偃月刀 immediately calls useCard -> card_used
        if (payload.usage === 'use' && payload.reason === 'sha') return false;
        const opponent = payload.sourcePlayerId
          ? ctx.state.playerMap.get(payload.sourcePlayerId)
          : undefined;
        return Boolean(
          opponent &&
            opponent.alive &&
            opponent.playerId !== ctx.owner.playerId &&
            opponent.hand.length > 0
        );
      },
      handler: async (ctx, payload) => {
        const opponent = payload.sourcePlayerId
          ? ctx.state.playerMap.get(payload.sourcePlayerId)
          : undefined;
        if (!opponent) return;
        await stealOneHandCardForChongzhen(ctx, [opponent]);
      },
    },
  ],
};

export const SP_ZHAOYUN: GeneralDef = {
  id: 'sp_zhaoyun',
  meta,
  skills: [longdanSkill, chongzhenSkill],
};
