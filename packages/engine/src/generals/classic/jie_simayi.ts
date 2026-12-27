import {
  CARD_DEFS,
  formatRank,
  getCardDisplayName,
  getGeneralMeta,
  SUIT_SYMBOL,
  type CardName,
} from '@sgs/shared';
import { getPlayerEquipList } from '../../core/GameState.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askCardPicker,
  askYesNo,
  emitSkillFx,
  moveCards,
} from '../../skills/helpers.js';
import { askCardResponse } from '../../actions/card-response.js';

const JUDGE_REASON_LABEL_ZH: Record<string, string> = {
  lebu_sishu: '乐不思蜀',
  bingliang_cunduan: '兵粮寸断',
  shandian: '闪电',
  bagua_zhen: '八卦阵',
  tieqi: '铁骑',
};

const meta = getGeneralMeta('jie_simayi');
const fankuiMeta = meta.skills.find((s) => s.id === 'fankui')!;
const guicaiMeta = meta.skills.find((s) => s.id === 'guicai')!;

const fankuiSkill: SkillDef = {
  id: fankuiMeta.id,
  nameZh: fankuiMeta.nameZh,
  type: fankuiMeta.type,
  locked: fankuiMeta.locked,
  descriptionZh: fankuiMeta.descriptionZh,
  triggers: [
    {
      event: 'after_damage',
      canTrigger: (ctx, payload) => {
        if (payload.target.playerId !== ctx.owner.playerId) return false;
        if (!ctx.owner.alive || payload.amount <= 0) return false;
        const source = payload.source;
        if (!source || !source.alive || source.playerId === ctx.owner.playerId) {
          return false;
        }
        return source.hand.length > 0 || getPlayerEquipList(source).length > 0;
      },
      handler: async (ctx, payload) => {
        const { engine, state, owner } = ctx;
        const source = payload.source;
        if (!source) return;

        for (let i = 0; i < payload.amount; i++) {
          if (
            !owner.alive ||
            !source.alive ||
            state.victory ||
            state.aborted ||
            (source.hand.length === 0 && getPlayerEquipList(source).length === 0)
          ) {
            break;
          }

          const activate = await askYesNo(
            engine,
            owner,
            'fankui',
            `是否对 ${engine.getPlayerDisplayName(source)} 发动【反馈】，获得其一张牌？（第 ${i + 1}/${payload.amount} 点伤害）`,
            '反馈'
          );
          if (!activate) break;

          emitSkillFx(
            engine,
            owner,
            'fankui',
            '反馈',
            `${engine.getPlayerDisplayName(owner)} 对 ${engine.getPlayerDisplayName(source)} 发动了【反馈】！`
          );

          const picks = await askCardPicker(engine, owner, {
            reason: 'feedback',
            titleZh: '反馈',
            promptText: `【反馈】请选择获得 ${engine.getPlayerDisplayName(source)} 的一张牌`,
            target: source,
            zones: ['hand', 'equip'],
            minSelect: 1,
            maxSelect: 1,
            cancellable: false,
          });

          const pick = picks[0];
          if (!pick) break;

          await moveCards(engine, [
            {
              card: pick.card,
              fromPlayerId: source.playerId,
              fromZone: pick.zone,
              toPlayerId: owner.playerId,
              toZone: 'hand',
              reason: 'fankui',
            },
          ]);
        }
      },
    },
  ],
};

const guicaiSkill: SkillDef = {
  id: guicaiMeta.id,
  nameZh: guicaiMeta.nameZh,
  type: guicaiMeta.type,
  locked: guicaiMeta.locked,
  descriptionZh: guicaiMeta.descriptionZh,
  triggers: [
    {
      event: 'judge_modify',
      canTrigger: (ctx) => {
        const { engine, state, owner } = ctx;
        if (!owner.alive) return false;
        const canUseHand =
          owner.hand.length > 0 && !engine.modifiers.cannotUseOrPlayHand(state, owner);
        const hasEquip = getPlayerEquipList(owner).length > 0;
        return canUseHand || hasEquip;
      },
      handler: async (ctx, payload) => {
        const { engine, owner } = ctx;
        const curCard = payload.card;
        const curDesc = `${SUIT_SYMBOL[curCard.suit]}${formatRank(curCard.rank)}【${getCardDisplayName(curCard.name, curCard.element)}】`;
        const reasonLabel =
          JUDGE_REASON_LABEL_ZH[payload.reason] ?? payload.reason;
        const judgeCardName =
          payload.reason in CARD_DEFS ? (payload.reason as CardName) : undefined;

        const resp = await askCardResponse(engine, owner, {
          usage: 'play',
          reason: 'guicai',
          allowEquipCards: true,
          keepInProcessing: true,
          cancellable: true,
          targetPlayerId: payload.player.playerId,
          cardName: judgeCardName,
          judgeCard: curCard,
          promptText: `${engine.getPlayerDisplayName(payload.player)} 进行【${reasonLabel}】判定，当前判定牌为 ${curDesc}，是否发动【鬼才】打出一张手牌或装备牌代替之？`,
        });

        if (!resp || resp.sourceCards.length === 0) return;

        const replacement = resp.sourceCards[0];
        const oldCard = payload.card;

        // Move old judge card from processing to discardPile
        await moveCards(
          engine,
          [
            {
              card: oldCard,
              fromZone: 'processing',
              toZone: 'discard_pile',
              reason: 'guicai_replaced',
            },
          ],
          { skipEvent: true }
        );

        payload.card = replacement;
        payload.modifiedBy = owner;

        const repDesc = `${SUIT_SYMBOL[replacement.suit]}${formatRank(replacement.rank)}【${getCardDisplayName(replacement.name, replacement.element)}】`;
        emitSkillFx(
          engine,
          owner,
          'guicai',
          '鬼才',
          `${engine.getPlayerDisplayName(owner)} 发动了【鬼才】，打出 ${repDesc} 替换了判定牌！`
        );
      },
    },
  ],
};

export const JIE_SIMAYI: GeneralDef = {
  id: 'jie_simayi',
  meta,
  skills: [fankuiSkill, guicaiSkill],
};
