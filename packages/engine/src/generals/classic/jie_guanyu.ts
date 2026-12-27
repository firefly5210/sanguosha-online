import {
  formatRank,
  getCardDisplayName,
  getGeneralMeta,
  getSuitColor,
  SUIT_SYMBOL,
  type UsableSkillOption,
  type VirtualCard,
} from '@sgs/shared';
import { getPlayerEquipList } from '../../core/GameState.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askChooseCards,
  askYesNo,
  discardCards,
  emitSkillFx,
  getTurnFlag,
  moveCards,
  recoverHp,
  setTurnFlag,
} from '../../skills/helpers.js';
import { getBasicPlayableSpec } from '../../cards/basic.js';

const meta = getGeneralMeta('jie_guanyu');
const wushengMeta = meta.skills.find((s) => s.id === 'wusheng')!;
const yijueMeta = meta.skills.find((s) => s.id === 'yijue')!;

const YIJUE_BLACK_TARGETS_FLAG = 'yijue_black_targets';

const wushengSkill: SkillDef = {
  id: wushengMeta.id,
  nameZh: wushengMeta.nameZh,
  type: wushengMeta.type,
  locked: wushengMeta.locked,
  descriptionZh: wushengMeta.descriptionZh,
  viewAs: {
    getPlayPhaseOptions: (ctx) => {
      const { engine, owner } = ctx;
      const redCards = [
        ...owner.hand,
        ...getPlayerEquipList(owner),
      ].filter((c) => getSuitColor(c.suit) === 'red');
      if (redCards.length === 0) return [];

      const diamondCards = redCards.filter((c) => c.suit === 'diamond');
      const heartCards = redCards.filter((c) => c.suit === 'heart');

      const diamondSpec = getBasicPlayableSpec(engine, owner, {
        name: 'sha',
        element: 'normal',
        suit: 'diamond',
        color: 'red',
        sourceCards: [],
        skillId: 'wusheng',
      });
      const heartSpec = getBasicPlayableSpec(engine, owner, {
        name: 'sha',
        element: 'normal',
        suit: 'heart',
        color: 'red',
        sourceCards: [],
        skillId: 'wusheng',
      });

      // If diamond & heart share the exact same legal targets, return one unified option
      const sameTargets =
        diamondSpec.playable === heartSpec.playable &&
        diamondSpec.validTargetIds.length === heartSpec.validTargetIds.length &&
        diamondSpec.validTargetIds.every(
          (id, idx) => id === heartSpec.validTargetIds[idx]
        );

      if (sameTargets) {
        if (!diamondSpec.playable) return [];
        return [
          {
            skillId: 'wusheng',
            labelZh: '武圣(杀)',
            mode: 'viewAs',
            minCards: 1,
            maxCards: 1,
            validCardIds: redCards.map((c) => c.id),
            allowEquipCards: true,
            minTargets: diamondSpec.minTargets,
            maxTargets: diamondSpec.maxTargets,
            validTargetIds: diamondSpec.validTargetIds,
            viewAsCardName: 'sha',
            viewAsElement: 'normal',
            hintZh: '选择 1 张红色手牌或装备牌当【杀】使用（方块无距离限制）',
          },
        ];
      }

      // Otherwise split diamond (unlimited distance) vs heart (range-limited) so heart cannot hit out-of-range targets
      const options: UsableSkillOption[] = [];
      if (diamondCards.length > 0 && diamondSpec.playable) {
        options.push({
          skillId: 'wusheng',
          labelZh: '武圣(方块杀·无距离)',
          mode: 'viewAs',
          minCards: 1,
          maxCards: 1,
          validCardIds: diamondCards.map((c) => c.id),
          allowEquipCards: true,
          minTargets: diamondSpec.minTargets,
          maxTargets: diamondSpec.maxTargets,
          validTargetIds: diamondSpec.validTargetIds,
          viewAsCardName: 'sha',
          viewAsElement: 'normal',
          hintZh: '选择 1 张方块牌当【杀】使用（无距离限制）',
        });
      }
      if (heartCards.length > 0 && heartSpec.playable) {
        options.push({
          skillId: 'wusheng',
          labelZh: '武圣(红桃杀)',
          mode: 'viewAs',
          minCards: 1,
          maxCards: 1,
          validCardIds: heartCards.map((c) => c.id),
          allowEquipCards: true,
          minTargets: heartSpec.minTargets,
          maxTargets: heartSpec.maxTargets,
          validTargetIds: heartSpec.validTargetIds,
          viewAsCardName: 'sha',
          viewAsElement: 'normal',
          hintZh: '选择 1 张红桃牌当【杀】使用',
        });
      }
      return options;
    },
    getResponseOptions: (ctx, reqCtx) => {
      const { owner } = ctx;
      if (!reqCtx.requiredCardNames?.includes('sha')) return [];
      const redCards = [
        ...owner.hand,
        ...getPlayerEquipList(owner),
      ].filter((c) => getSuitColor(c.suit) === 'red');
      if (redCards.length === 0) return [];

      return [
        {
          skillId: 'wusheng',
          labelZh: '武圣(杀)',
          mode: 'viewAs',
          minCards: 1,
          maxCards: 1,
          validCardIds: redCards.map((c) => c.id),
          allowEquipCards: true,
          minTargets: 0,
          maxTargets: 0,
          validTargetIds: [],
          viewAsCardName: 'sha',
          viewAsElement: 'normal',
          hintZh: '选择 1 张红色手牌或装备牌当【杀】使用或打出',
        },
      ];
    },
    buildVirtualCard: (_ctx, selectedCards, requestedCardName) => {
      const card = selectedCards[0];
      if (selectedCards.length !== 1 || !card) return null;
      if (getSuitColor(card.suit) !== 'red') return null;
      if (requestedCardName && requestedCardName !== 'sha') return null;

      const vcard: VirtualCard = {
        name: 'sha',
        element: 'normal',
        suit: card.suit,
        color: 'red',
        rank: card.rank,
        sourceCards: [card],
        skillId: 'wusheng',
      };
      return vcard;
    },
    onUsed: async (ctx) => {
      const { engine, owner } = ctx;
      emitSkillFx(
        engine,
        owner,
        'wusheng',
        '武圣',
        `${engine.getPlayerDisplayName(owner)} 发动了【武圣】，将一张红色牌当作【杀】！`
      );
    },
  },
  modifier: {
    unlimitedDistance: (_state, owner, player, card) =>
      owner.playerId === player.playerId &&
      card.name === 'sha' &&
      card.suit === 'diamond',
  },
};

const yijueSkill: SkillDef = {
  id: yijueMeta.id,
  nameZh: yijueMeta.nameZh,
  type: yijueMeta.type,
  locked: yijueMeta.locked,
  descriptionZh: yijueMeta.descriptionZh,
  active: {
    maxUsesPerPhase: 1,
    getOption: (ctx) => {
      const { engine, state, owner } = ctx;
      const allCards = [...owner.hand, ...getPlayerEquipList(owner)];
      if (allCards.length === 0) return null;

      const validTargets = engine.seats
        .getClockwiseOrder(state, owner.playerId, false)
        .filter((p) => p.hand.length > 0);
      if (validTargets.length === 0) return null;

      return {
        skillId: 'yijue',
        labelZh: '义绝',
        mode: 'active',
        minCards: 1,
        maxCards: 1,
        validCardIds: allCards.map((c) => c.id),
        allowEquipCards: true,
        minTargets: 1,
        maxTargets: 1,
        validTargetIds: validTargets.map((p) => p.playerId),
        hintZh: '弃置1张牌，令一名有手牌的其他角色展示1张手牌',
      };
    },
    execute: async (ctx, { selectedCards, targetIds }) => {
      const { engine, state, owner } = ctx;
      const costCard = selectedCards[0];
      const target = targetIds[0] ? state.playerMap.get(targetIds[0]) : undefined;
      if (!costCard || !target || !owner.alive || !target.alive) return;

      emitSkillFx(
        engine,
        owner,
        'yijue',
        '义绝',
        `${engine.getPlayerDisplayName(owner)} 对 ${engine.getPlayerDisplayName(target)} 发动了【义绝】！`
      );

      await discardCards(engine, owner, [costCard], 'yijue');

      if (
        !owner.alive ||
        !target.alive ||
        target.hand.length === 0 ||
        state.victory ||
        state.aborted
      ) {
        return;
      }

      const shownList = await askChooseCards(engine, target, {
        reason: 'show_card',
        promptText: `【义绝】${engine.getPlayerDisplayName(owner)} 对你发动【义绝】，请展示一张手牌`,
        minCount: 1,
        maxCount: 1,
        validCards: target.hand,
        zones: ['hand'],
        cancellable: false,
      });
      const shown = shownList[0] ?? target.hand[0];
      if (!shown) return;

      const cardDesc = `${SUIT_SYMBOL[shown.suit]}${formatRank(shown.rank)}【${getCardDisplayName(shown.name, shown.element)}】`;
      engine.log(
        `${engine.getPlayerDisplayName(target)} 展示了 ${cardDesc}。`,
        'skill'
      );

      if (getSuitColor(shown.suit) === 'black') {
        setTurnFlag(target, 'sealed_non_locked', true);
        setTurnFlag(target, 'cannot_use_or_play_hand', true);

        const existing =
          getTurnFlag<string[]>(owner, YIJUE_BLACK_TARGETS_FLAG) ?? [];
        if (!existing.includes(target.playerId)) {
          setTurnFlag(owner, YIJUE_BLACK_TARGETS_FLAG, [
            ...existing,
            target.playerId,
          ]);
        }

        engine.log(
          `展示牌为黑色！${engine.getPlayerDisplayName(target)} 本回合所有非锁定技失效、不能使用或打出手牌，且 ${engine.getPlayerDisplayName(owner)} 对其使用红桃【杀】伤害 +1！`,
          'skill'
        );
        engine.notifyStateChange();
      } else {
        await moveCards(engine, [
          {
            card: shown,
            fromPlayerId: target.playerId,
            fromZone: 'hand',
            toPlayerId: owner.playerId,
            toZone: 'hand',
            reason: 'yijue',
          },
        ]);

        engine.log(
          `展示牌为红色！${engine.getPlayerDisplayName(owner)} 获得了 ${cardDesc}。`,
          'skill'
        );

        if (
          owner.alive &&
          target.alive &&
          target.hp < target.maxHp &&
          !state.victory &&
          !state.aborted
        ) {
          const heal = await askYesNo(
            engine,
            owner,
            'yijue_heal',
            `【义绝】是否令 ${engine.getPlayerDisplayName(target)} 回复 1 点体力？`,
            '义绝'
          );
          if (heal) {
            await recoverHp(engine, target, 1, owner);
          }
        }
      }
    },
  },
  triggers: [
    {
      event: 'damage_inflict',
      priority: 15,
      canTrigger: (ctx, payload) => {
        if (payload.isChained || payload.prevented) return false;
        if (payload.source?.playerId !== ctx.owner.playerId) return false;
        if (payload.virtualCard?.name !== 'sha') return false;
        if (payload.virtualCard.suit !== 'heart') return false;
        const blackTargets = getTurnFlag<string[]>(
          ctx.owner,
          YIJUE_BLACK_TARGETS_FLAG
        );
        return Boolean(blackTargets?.includes(payload.target.playerId));
      },
      handler: async (ctx, payload) => {
        payload.amount += 1;
        ctx.engine.log(
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 的【义绝】生效，红桃【杀】对 ${ctx.engine.getPlayerDisplayName(payload.target)} 伤害 +1！`,
          'skill'
        );
      },
    },
  ],
};

export const JIE_GUANYU: GeneralDef = {
  id: 'jie_guanyu',
  meta,
  skills: [wushengSkill, yijueSkill],
};
