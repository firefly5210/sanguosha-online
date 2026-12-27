import type { EventBus } from '../core/EventBus.js';
import type { GameEngine } from '../core/GameEngine.js';
import type { PlayerState } from '../core/GameState.js';
import { registerEquipSkill } from '../skills/registry.js';
import type { SkillDef } from '../skills/types.js';
import { recoverHp } from '../actions/hp.js';

function emitArmorFx(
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

const baguaZhenSkill: SkillDef = {
  id: 'bagua_zhen',
  nameZh: '八卦阵',
  type: 'trigger',
  descriptionZh:
    '当你需要使用或打出【闪】时，你可以进行判定：若结果为红色，视为你使用或打出了一张【闪】。',
  // Invoked directly inside askCardResponse when reason === 'shan' and !ignoreArmor
};

const renwangDunSkill: SkillDef = {
  id: 'renwang_dun',
  nameZh: '仁王盾',
  type: 'locked',
  locked: true,
  descriptionZh: '锁定技，黑色的【杀】对你无效。',
  triggers: [
    {
      event: 'target_confirmed',
      priority: 20,
      canTrigger: (ctx, payload) =>
        payload.target.playerId === ctx.owner.playerId &&
        payload.virtualCard.name === 'sha' &&
        payload.virtualCard.color === 'black',
      handler: async (ctx, payload) => {
        payload.useCtx.nullifiedTargets.add(ctx.owner.playerId);
        emitArmorFx(ctx.engine, ctx.owner, 'renwang_dun', '仁王盾');
        ctx.engine.log(
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 的【仁王盾】生效，黑色【杀】无效！`,
          'skill'
        );
      },
    },
  ],
};

const tengjiaSkill: SkillDef = {
  id: 'tengjia',
  nameZh: '藤甲',
  type: 'locked',
  locked: true,
  descriptionZh:
    '锁定技，【南蛮入侵】、【万箭齐发】和普通【杀】对你无效；当你受到火焰伤害时，此伤害+1。',
  triggers: [
    {
      event: 'target_confirmed',
      priority: 20,
      canTrigger: (ctx, payload) => {
        if (payload.target.playerId !== ctx.owner.playerId) return false;
        const name = payload.virtualCard.name;
        if (name === 'nanman_ruqin' || name === 'wanjian_qifa') return true;
        if (
          name === 'sha' &&
          (!payload.virtualCard.element ||
            payload.virtualCard.element === 'normal')
        ) {
          return true;
        }
        return false;
      },
      handler: async (ctx, payload) => {
        payload.useCtx.nullifiedTargets.add(ctx.owner.playerId);
        emitArmorFx(ctx.engine, ctx.owner, 'tengjia', '藤甲');
        ctx.engine.log(
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 的【藤甲】生效，该牌对其无效！`,
          'skill'
        );
      },
    },
    {
      event: 'damage_receive',
      priority: 10,
      canTrigger: (ctx, payload) =>
        payload.target.playerId === ctx.owner.playerId &&
        !payload.prevented &&
        payload.element === 'fire',
      handler: async (ctx, payload) => {
        payload.amount += 1;
        emitArmorFx(ctx.engine, ctx.owner, 'tengjia', '藤甲');
        ctx.engine.log(
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 装备【藤甲】，火焰伤害 +1！`,
          'skill'
        );
      },
    },
  ],
};

const baiyinShiziSkill: SkillDef = {
  id: 'baiyin_shizi',
  nameZh: '白银狮子',
  type: 'locked',
  locked: true,
  descriptionZh:
    '锁定技，当你受到超过1点的伤害时，防止多余伤害；当你失去装备区里的【白银狮子】后，你回复1点体力。',
  triggers: [
    {
      event: 'damage_receive',
      priority: -10,
      canTrigger: (ctx, payload) =>
        payload.target.playerId === ctx.owner.playerId &&
        !payload.prevented &&
        payload.amount > 1,
      handler: async (ctx, payload) => {
        payload.amount = 1;
        emitArmorFx(ctx.engine, ctx.owner, 'baiyin_shizi', '白银狮子');
        ctx.engine.log(
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 的【白银狮子】生效，伤害锁定为 1 点！`,
          'skill'
        );
      },
    },
  ],
};

let armorsRegistered = false;

export function registerArmorSkills(): void {
  if (armorsRegistered) return;
  armorsRegistered = true;
  registerEquipSkill('bagua_zhen', baguaZhenSkill);
  registerEquipSkill('renwang_dun', renwangDunSkill);
  registerEquipSkill('tengjia', tengjiaSkill);
  registerEquipSkill('baiyin_shizi', baiyinShiziSkill);
}

/**
 * Attaches the permanent system listener for 白银狮子's equip-lost heal
 * (fires even though 白银狮子 is no longer in the equip slot once `cards_moved` runs).
 */
export function attachArmorSystemListeners(eventBus: EventBus): void {
  eventBus.on(
    'cards_moved',
    'system_baiyin_shizi_lost',
    async (engine, payload) => {
      for (const move of payload.moves) {
        if (
          move.fromZone === 'equip' &&
          move.fromPlayerId &&
          move.card.name === 'baiyin_shizi'
        ) {
          const owner = engine.state.playerMap.get(move.fromPlayerId);
          if (owner && owner.alive && owner.hp < owner.maxHp) {
            emitArmorFx(engine, owner, 'baiyin_shizi', '白银狮子');
            engine.log(
              `${engine.getPlayerDisplayName(owner)} 失去装备区的【白银狮子】，回复 1 点体力！`,
              'skill'
            );
            await recoverHp(engine, owner, 1);
          }
        }
      }
    },
    10
  );
}
