import {
  getCardDisplayName,
  getSuitColor,
  type CardInstance,
  type VirtualCard,
} from '@sgs/shared';
import { getPlayerEquipList } from '../core/GameState.js';
import { registerEquipSkill } from '../skills/registry.js';
import type { SkillDef } from '../skills/types.js';
import {
  askCardPicker,
  askChooseCards,
  askChooseOption,
  askYesNo,
  discardCards,
  drawCards,
} from '../skills/helpers.js';
import { askCardResponse } from '../actions/card-response.js';
import { useCard } from '../actions/card-use.js';
import type { GameEngine } from '../core/GameEngine.js';
import type { PlayerState } from '../core/GameState.js';
import { getBasicPlayableSpec } from './basic.js';
import { isHorseCard } from './equips-horse.js';

function emitWeaponFx(
  engine: GameEngine,
  owner: PlayerState,
  skillId: string,
  skillNameZh: string
): void {
  engine.emitFx({
    type: 'skill_trigger',
    playerId: owner.playerId,
    generalId: owner.generalId ?? 'blank',
    skillId,
    skillNameZh,
  });
}

const zhugeLiannuSkill: SkillDef = {
  id: 'zhuge_liannu',
  nameZh: '诸葛连弩',
  type: 'locked',
  locked: true,
  descriptionZh: '出牌阶段你使用【杀】无次数限制。',
  modifier: {
    bypassSlashLimit: (_state, _owner, _player, card) => card.name === 'sha',
  },
};

const cixiongShuanggujianSkill: SkillDef = {
  id: 'cixiong_shuanggujian',
  nameZh: '雌雄双股剑',
  type: 'trigger',
  descriptionZh:
    '当你使用【杀】指定一名异性角色为目标后，可令其选择：弃置一张手牌，或令你摸一张牌。',
  triggers: [
    {
      event: 'after_target_specified',
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        payload.virtualCard.name === 'sha' &&
        payload.target.alive &&
        Boolean(ctx.owner.gender) &&
        Boolean(payload.target.gender) &&
        ctx.owner.gender !== payload.target.gender,
      handler: async (ctx, payload) => {
        const { engine, owner } = ctx;
        const { target } = payload;
        const activate = await askYesNo(
          engine,
          owner,
          'cixiong_shuanggujian',
          `是否对异性目标 ${engine.getPlayerDisplayName(target)} 发动【雌雄双股剑】？`,
          '雌雄双股剑'
        );
        if (!activate) return;

        emitWeaponFx(engine, owner, 'cixiong_shuanggujian', '雌雄双股剑');
        engine.log(
          `${engine.getPlayerDisplayName(owner)} 发动了【雌雄双股剑】！`,
          'skill'
        );

        if (target.hand.length === 0) {
          await drawCards(engine, owner, 1, { reason: 'cixiong_shuanggujian' });
          return;
        }

        const choice = await askChooseOption(engine, target, {
          reason: 'cixiong_shuanggujian_choice',
          titleZh: '雌雄双股剑',
          promptText: `${engine.getPlayerDisplayName(owner)} 发动【雌雄双股剑】，请选择一项：`,
          options: [
            { id: 'discard', labelZh: '弃置一张手牌' },
            {
              id: 'let_draw',
              labelZh: `令 ${engine.getPlayerDisplayName(owner)} 摸一张牌`,
            },
          ],
          cancellable: false,
        });

        if (choice === 'discard') {
          const picked = await askChooseCards(engine, target, {
            reason: 'discard_cost',
            promptText: '【雌雄双股剑】请选择弃置一张手牌',
            minCount: 1,
            maxCount: 1,
            validCards: target.hand,
            zones: ['hand'],
            cancellable: false,
          });
          if (picked.length > 0) {
            await discardCards(engine, target, picked, 'cixiong_shuanggujian');
            return;
          }
        }

        await drawCards(engine, owner, 1, { reason: 'cixiong_shuanggujian' });
      },
    },
  ],
};

const qinggangJianSkill: SkillDef = {
  id: 'qinggang_jian',
  nameZh: '青釭剑',
  type: 'locked',
  locked: true,
  descriptionZh: '锁定技，当你使用【杀】指定目标后，无视目标防具。',
  triggers: [
    {
      event: 'after_target_specified',
      priority: 30,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        payload.virtualCard.name === 'sha',
      handler: async (ctx, payload) => {
        payload.useCtx.ignoreArmorTargets.add(payload.target.playerId);
        emitWeaponFx(ctx.engine, ctx.owner, 'qinggang_jian', '青釭剑');
        ctx.engine.log(
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 的【青釭剑】生效，无视 ${ctx.engine.getPlayerDisplayName(payload.target)} 的防具！`,
          'skill'
        );
      },
    },
  ],
};

const qinglongYanyuedaoSkill: SkillDef = {
  id: 'qinglong_yanyuedao',
  nameZh: '青龙偃月刀',
  type: 'trigger',
  descriptionZh:
    '当你使用的【杀】被目标【闪】抵消时，你可以对其再使用一张【杀】（无距离限制）。',
  triggers: [
    {
      event: 'card_missed',
      priority: 5,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        payload.virtualCard.name === 'sha' &&
        !payload.overrideHit &&
        payload.target.alive &&
        ctx.owner.alive,
      handler: async (ctx, payload) => {
        const { engine, owner } = ctx;
        const { target } = payload;

        const resp = await askCardResponse(engine, owner, {
          usage: 'use',
          reason: 'sha',
          requiredCardNames: ['sha'],
          keepInProcessing: true,
          skipOnUsed: true,
          allowFastSkip: true,
          promptText: `【青龙偃月刀】你的【杀】被抵消，是否对 ${engine.getPlayerDisplayName(target)} 再使用一张【杀】？`,
          cancellable: true,
          sourcePlayerId: owner.playerId,
          targetPlayerId: target.playerId,
          cardName: 'qinglong_yanyuedao',
        });

        if (!resp) return;

        emitWeaponFx(engine, owner, 'qinglong_yanyuedao', '青龙偃月刀');
        engine.log(
          `${engine.getPlayerDisplayName(owner)} 发动【青龙偃月刀】追击 ${engine.getPlayerDisplayName(target)}！`,
          'skill'
        );

        await useCard(engine, owner, resp.virtualCard, [target.playerId], {
          ignoreSlashLimit: true,
          ignoreDistance: true,
          alreadyInProcessing: true,
          viewAsSkill: resp.usedSkill,
        });
      },
    },
  ],
};

function computeZhangbaColor(cards: CardInstance[]): 'red' | 'black' | 'none' {
  if (cards.length === 0) return 'none';
  const colors = new Set(cards.map((c) => getSuitColor(c.suit)));
  if (colors.size === 1) {
    return colors.has('red') ? 'red' : 'black';
  }
  return 'none';
}

const zhangbaShemaoSkill: SkillDef = {
  id: 'zhangba_shemao',
  nameZh: '丈八蛇矛',
  type: 'viewAs',
  descriptionZh: '你可以将两张手牌当一张普通【杀】使用或打出。',
  viewAs: {
    getPlayPhaseOptions: (ctx) => {
      const { engine, owner } = ctx;
      if (owner.hand.length < 2) return [];
      const dummy: VirtualCard = {
        name: 'sha',
        element: 'normal',
        suit: 'none',
        color: 'none',
        sourceCards: [],
        skillId: 'zhangba_shemao',
      };
      const spec = getBasicPlayableSpec(engine, owner, dummy);
      if (!spec.playable) return [];
      return [
        {
          skillId: 'zhangba_shemao',
          labelZh: '丈八蛇矛(杀)',
          mode: 'viewAs',
          minCards: 2,
          maxCards: 2,
          validCardIds: owner.hand.map((c) => c.id),
          allowEquipCards: false,
          minTargets: spec.minTargets,
          maxTargets: spec.maxTargets,
          validTargetIds: spec.validTargetIds,
          viewAsCardName: 'sha',
          viewAsElement: 'normal',
          hintZh: '选择 2 张手牌当普通【杀】使用',
        },
      ];
    },
    getResponseOptions: (ctx, reqCtx) => {
      const { owner } = ctx;
      if (owner.hand.length < 2) return [];
      if (!reqCtx.requiredCardNames?.includes('sha')) return [];
      return [
        {
          skillId: 'zhangba_shemao',
          labelZh: '丈八蛇矛(杀)',
          mode: 'viewAs',
          minCards: 2,
          maxCards: 2,
          validCardIds: owner.hand.map((c) => c.id),
          allowEquipCards: false,
          minTargets: 0,
          maxTargets: 0,
          validTargetIds: [],
          viewAsCardName: 'sha',
          viewAsElement: 'normal',
          hintZh: '选择 2 张手牌当普通【杀】打出/使用',
        },
      ];
    },
    buildVirtualCard: (_ctx, selectedCards) => {
      if (selectedCards.length !== 2) return null;
      return {
        name: 'sha',
        element: 'normal',
        suit: 'none',
        color: computeZhangbaColor(selectedCards),
        sourceCards: [...selectedCards],
        skillId: 'zhangba_shemao',
      };
    },
  },
};

const guanshiFuSkill: SkillDef = {
  id: 'guanshi_fu',
  nameZh: '贯石斧',
  type: 'trigger',
  descriptionZh:
    '当你使用的【杀】被目标【闪】抵消时，你可以弃置两张牌（不含贯石斧），令此【杀】依然造成伤害。',
  triggers: [
    {
      event: 'card_missed',
      priority: 15,
      canTrigger: (ctx, payload) => {
        if (
          payload.player.playerId !== ctx.owner.playerId ||
          payload.virtualCard.name !== 'sha' ||
          payload.overrideHit ||
          !payload.target.alive
        ) {
          return false;
        }
        const available = [
          ...ctx.owner.hand,
          ...getPlayerEquipList(ctx.owner).filter(
            (c) => c.id !== ctx.owner.equips.weapon?.id
          ),
        ];
        return available.length >= 2;
      },
      handler: async (ctx, payload) => {
        const { engine, owner } = ctx;
        const available = [
          ...owner.hand,
          ...getPlayerEquipList(owner).filter(
            (c) => c.id !== owner.equips.weapon?.id
          ),
        ];
        if (available.length < 2) return;

        const activate = await askYesNo(
          engine,
          owner,
          'guanshi_fu',
          '是否发动【贯石斧】，弃置两张牌令此【杀】强制造成伤害？',
          '贯石斧'
        );
        if (!activate) return;

        const chosen = await askChooseCards(engine, owner, {
          reason: 'discard_cost',
          promptText: '【贯石斧】请选择弃置两张牌（不能选择贯石斧本身）',
          minCount: 2,
          maxCount: 2,
          validCards: available,
          zones: ['hand', 'equip'],
          cancellable: true,
        });

        if (chosen.length === 2) {
          await discardCards(engine, owner, chosen, 'guanshi_fu');
          payload.overrideHit = true;
          emitWeaponFx(engine, owner, 'guanshi_fu', '贯石斧');
          engine.log(
            `${engine.getPlayerDisplayName(owner)} 发动【贯石斧】弃置两张牌，强制命中！`,
            'skill'
          );
        }
      },
    },
  ],
};

const fangtianHuajiSkill: SkillDef = {
  id: 'fangtian_huaji',
  nameZh: '方天画戟',
  type: 'modifier',
  descriptionZh:
    '若你使用的【杀】是你最后一张手牌，你可以为此【杀】额外指定至多两个目标。',
  modifier: {
    extraSlashTargets: (_state, owner, player, card) => {
      if (owner.playerId !== player.playerId || card.name !== 'sha') return 0;
      if (player.hand.length === 0 || card.sourceCards.length === 0) return 0;
      const srcIds = new Set(card.sourceCards.map((c) => c.id));
      const allHandUsed = player.hand.every((c) => srcIds.has(c.id));
      return allHandUsed ? 2 : 0;
    },
  },
};

const qilinGongSkill: SkillDef = {
  id: 'qilin_gong',
  nameZh: '麒麟弓',
  type: 'trigger',
  descriptionZh:
    '当你使用【杀】对目标造成伤害时，你可以弃置其装备区里的一张坐骑牌。',
  triggers: [
    {
      event: 'damage_inflict',
      priority: 5,
      canTrigger: (ctx, payload) =>
        !payload.isChained &&
        !payload.prevented &&
        payload.source?.playerId === ctx.owner.playerId &&
        payload.virtualCard?.name === 'sha' &&
        Boolean(
          payload.target.equips.plusHorse || payload.target.equips.minusHorse
        ),
      handler: async (ctx, payload) => {
        const { engine, owner } = ctx;
        const { target } = payload;
        const horses = [
          target.equips.plusHorse,
          target.equips.minusHorse,
        ].filter((c): c is CardInstance => Boolean(c));
        if (horses.length === 0) return;

        const activate = await askYesNo(
          engine,
          owner,
          'qilin_gong',
          `是否发动【麒麟弓】弃置 ${engine.getPlayerDisplayName(target)} 装备区的一张坐骑牌？`,
          '麒麟弓'
        );
        if (!activate) return;

        let chosenHorse: CardInstance | undefined;
        if (horses.length === 1) {
          chosenHorse = horses[0];
        } else {
          const picks = await askCardPicker(engine, owner, {
            reason: 'qilin',
            titleZh: '麒麟弓',
            promptText: `请选择弃置 ${engine.getPlayerDisplayName(target)} 的一张坐骑牌`,
            target,
            zones: ['equip'],
            minSelect: 1,
            maxSelect: 1,
            cancellable: false,
            cardFilter: (card) => isHorseCard(card),
          });
          chosenHorse = picks[0]?.card ?? horses[0];
        }

        if (chosenHorse) {
          await discardCards(engine, target, [chosenHorse], 'qilin_gong');
          emitWeaponFx(engine, owner, 'qilin_gong', '麒麟弓');
          engine.log(
            `${engine.getPlayerDisplayName(owner)} 发动【麒麟弓】弃置了 ${engine.getPlayerDisplayName(target)} 的【${getCardDisplayName(chosenHorse.name)}】！`,
            'skill'
          );
        }
      },
    },
  ],
};

const gudingDaoSkill: SkillDef = {
  id: 'guding_dao',
  nameZh: '古锭刀',
  type: 'locked',
  locked: true,
  descriptionZh:
    '锁定技，当你使用【杀】对没有手牌的目标造成伤害时，此伤害+1。',
  triggers: [
    {
      event: 'damage_inflict',
      priority: 15,
      canTrigger: (ctx, payload) =>
        !payload.isChained &&
        !payload.prevented &&
        payload.source?.playerId === ctx.owner.playerId &&
        payload.virtualCard?.name === 'sha' &&
        payload.target.hand.length === 0,
      handler: async (ctx, payload) => {
        payload.amount += 1;
        emitWeaponFx(ctx.engine, ctx.owner, 'guding_dao', '古锭刀');
        ctx.engine.log(
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 的【古锭刀】生效，伤害 +1！`,
          'skill'
        );
      },
    },
  ],
};

const zhuqueYushanSkill: SkillDef = {
  id: 'zhuque_yushan',
  nameZh: '朱雀羽扇',
  type: 'viewAs',
  descriptionZh: '你可以将一张普通【杀】当火【杀】使用。',
  viewAs: {
    getPlayPhaseOptions: (ctx) => {
      const { engine, owner } = ctx;
      const normalShas = owner.hand.filter(
        (c) => c.name === 'sha' && (!c.element || c.element === 'normal')
      );
      if (normalShas.length === 0) return [];

      // Group playable normal 杀 cards by target set (handles 界黄盖 诈降 red 杀 / 许攸 成略 suit bonuses!)
      const grouped = new Map<
        string,
        {
          cards: CardInstance[];
          spec: ReturnType<typeof getBasicPlayableSpec>;
        }
      >();
      for (const card of normalShas) {
        const dummy: VirtualCard = {
          name: 'sha',
          element: 'fire',
          suit: card.suit,
          color: getSuitColor(card.suit),
          rank: card.rank,
          sourceCards: [card],
          skillId: 'zhuque_yushan',
        };
        const spec = getBasicPlayableSpec(engine, owner, dummy);
        if (!spec.playable) continue;
        const key = `${spec.minTargets}:${spec.maxTargets}:${spec.validTargetIds.join(',')}`;
        const existing = grouped.get(key);
        if (existing) {
          existing.cards.push(card);
        } else {
          grouped.set(key, { cards: [card], spec });
        }
      }
      if (grouped.size === 0) return [];

      const entries = [...grouped.values()];
      return entries.map(({ cards, spec }, idx) => ({
        skillId: 'zhuque_yushan',
        labelZh:
          entries.length === 1
            ? '朱雀羽扇(火杀)'
            : `朱雀羽扇(火杀${idx + 1})`,
        mode: 'viewAs' as const,
        minCards: 1,
        maxCards: 1,
        validCardIds: cards.map((c) => c.id),
        allowEquipCards: false,
        minTargets: spec.minTargets,
        maxTargets: spec.maxTargets,
        validTargetIds: spec.validTargetIds,
        viewAsCardName: 'sha' as const,
        viewAsElement: 'fire' as const,
        hintZh: '选择 1 张普通【杀】当火【杀】使用',
      }));
    },
    buildVirtualCard: (_ctx, selectedCards) => {
      const card = selectedCards[0];
      if (
        selectedCards.length !== 1 ||
        !card ||
        card.name !== 'sha' ||
        (card.element && card.element !== 'normal')
      ) {
        return null;
      }
      return {
        name: 'sha',
        element: 'fire',
        suit: card.suit,
        color: getSuitColor(card.suit),
        rank: card.rank,
        sourceCards: [card],
        skillId: 'zhuque_yushan',
      };
    },
  },
  triggers: [
    {
      // Also allow converting a directly played normal 杀 via yes/no prompt
      event: 'card_used',
      priority: 50,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        payload.virtualCard.name === 'sha' &&
        (!payload.virtualCard.element ||
          payload.virtualCard.element === 'normal'),
      handler: async (ctx, payload) => {
        const activate = await askYesNo(
          ctx.engine,
          ctx.owner,
          'zhuque_yushan',
          '是否发动【朱雀羽扇】，将此普通【杀】转化为火【杀】？',
          '朱雀羽扇'
        );
        if (!activate) return;
        emitWeaponFx(ctx.engine, ctx.owner, 'zhuque_yushan', '朱雀羽扇');
        payload.virtualCard.element = 'fire';
        for (const src of payload.virtualCard.sourceCards) {
          const proc = ctx.state.processingCards.find((e) => e.card.id === src.id);
          if (proc) {
            proc.virtualElement = 'fire';
            proc.labelZh = '火杀';
          }
        }
        ctx.engine.notifyStateChange();
        ctx.engine.log(
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 发动【朱雀羽扇】，将普通【杀】转化为【火杀】！`,
          'skill'
        );
      },
    },
  ],
};

const hanbingJianSkill: SkillDef = {
  id: 'hanbing_jian',
  nameZh: '寒冰剑',
  type: 'trigger',
  descriptionZh:
    '当你使用【杀】对目标造成伤害时，若目标有牌，你可以防止此伤害，改为依次弃置其至多两张牌。',
  triggers: [
    {
      event: 'damage_inflict',
      priority: 10,
      canTrigger: (ctx, payload) =>
        !payload.isChained &&
        !payload.prevented &&
        payload.source?.playerId === ctx.owner.playerId &&
        payload.virtualCard?.name === 'sha' &&
        (payload.target.hand.length > 0 ||
          getPlayerEquipList(payload.target).length > 0),
      handler: async (ctx, payload) => {
        const { engine, owner } = ctx;
        const { target } = payload;

        const activate = await askYesNo(
          engine,
          owner,
          'hanbing_jian',
          `是否发动【寒冰剑】防止此伤害，改为依次弃置 ${engine.getPlayerDisplayName(target)} 至多两张牌？`,
          '寒冰剑'
        );
        if (!activate) return;

        payload.prevented = true;
        emitWeaponFx(engine, owner, 'hanbing_jian', '寒冰剑');
        engine.log(
          `${engine.getPlayerDisplayName(owner)} 发动【寒冰剑】，防止伤害并改为弃置 ${engine.getPlayerDisplayName(target)} 的牌！`,
          'skill'
        );

        for (let step = 1; step <= 2; step++) {
          if (
            !target.alive ||
            (target.hand.length === 0 && getPlayerEquipList(target).length === 0)
          ) {
            break;
          }
          const picks = await askCardPicker(engine, owner, {
            reason: 'hanbing',
            titleZh: `寒冰剑（第 ${step}/2 张）`,
            promptText: `请选择弃置 ${engine.getPlayerDisplayName(target)} 的第 ${step} 张牌`,
            target,
            zones: ['hand', 'equip'],
            minSelect: 1,
            maxSelect: 1,
            cancellable: step === 2,
          });
          const pick = picks[0];
          if (!pick) break;
          await discardCards(engine, target, [pick.card], 'hanbing_jian');
        }
      },
    },
  ],
};

let weaponsRegistered = false;

export function registerWeaponSkills(): void {
  if (weaponsRegistered) return;
  weaponsRegistered = true;
  registerEquipSkill('zhuge_liannu', zhugeLiannuSkill);
  registerEquipSkill('cixiong_shuanggujian', cixiongShuanggujianSkill);
  registerEquipSkill('qinggang_jian', qinggangJianSkill);
  registerEquipSkill('qinglong_yanyuedao', qinglongYanyuedaoSkill);
  registerEquipSkill('zhangba_shemao', zhangbaShemaoSkill);
  registerEquipSkill('guanshi_fu', guanshiFuSkill);
  registerEquipSkill('fangtian_huaji', fangtianHuajiSkill);
  registerEquipSkill('qilin_gong', qilinGongSkill);
  registerEquipSkill('guding_dao', gudingDaoSkill);
  registerEquipSkill('zhuque_yushan', zhuqueYushanSkill);
  registerEquipSkill('hanbing_jian', hanbingJianSkill);
}
