import {
  formatRank,
  getCardDisplayName,
  getGeneralMeta,
  SUIT_SYMBOL,
  type Suit,
} from '@sgs/shared';
import type { PlayerState } from '../../core/GameState.js';
import type { GameEngine } from '../../core/GameEngine.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askYesNo,
  emitSkillFx,
  getMark,
  removeMark,
  revealTopCards,
  setMark,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('mou_huangzhong');
const liegongMeta = meta.skills.find((s) => s.id === 'liegong_mou')!;

export const LIEGONG_SUITS_MARK_KEY = 'liegong_suits';

const SYMBOL_TO_SUIT: Record<string, Suit> = {
  '♠': 'spade',
  '♥': 'heart',
  '♣': 'club',
  '♦': 'diamond',
  spade: 'spade',
  heart: 'heart',
  club: 'club',
  diamond: 'diamond',
};

const VALID_SUITS: readonly Suit[] = ['spade', 'heart', 'club', 'diamond'];

function isSuit(value: string | undefined): value is Suit {
  return value !== undefined && (VALID_SUITS as readonly string[]).includes(value);
}

/**
 * Reads recorded 烈弓 suits from `player.marks['liegong_suits']`,
 * accepting symbol strings (`'♠♥'`), arrays of symbols (`['♠', '♥']`), or canonical `Suit` arrays (`['spade', 'heart']`).
 */
export function getRecordedLiegongSuits(player: PlayerState): Suit[] {
  const raw = getMark<string | string[]>(player, LIEGONG_SUITS_MARK_KEY);
  const result: Suit[] = [];
  if (typeof raw === 'string') {
    for (const ch of raw) {
      const suit = SYMBOL_TO_SUIT[ch];
      if (suit && !result.includes(suit)) {
        result.push(suit);
      }
    }
    for (const suit of VALID_SUITS) {
      if (raw.includes(suit) && !result.includes(suit)) {
        result.push(suit);
      }
    }
    return result;
  }
  if (!Array.isArray(raw)) return [];
  for (const item of raw) {
    const suit = SYMBOL_TO_SUIT[item];
    if (suit && !result.includes(suit)) {
      result.push(suit);
    }
  }
  return result;
}

function recordLiegongSuit(
  engine: GameEngine,
  owner: PlayerState,
  suit: Suit | 'none' | undefined
): boolean {
  if (!isSuit(suit)) return false;
  const current = getRecordedLiegongSuits(owner);
  if (current.length >= 4 || current.includes(suit)) return false;
  const next = [...current, suit];
  const symbolStr = next.map((s) => SUIT_SYMBOL[s]).join('');
  setMark(engine, owner, LIEGONG_SUITS_MARK_KEY, '烈弓', symbolStr, true);
  engine.log(
    `${engine.getPlayerDisplayName(owner)}【烈弓】记录了花色 ${SUIT_SYMBOL[suit]}（当前已记录：${symbolStr}）。`,
    'skill'
  );
  return true;
}

function coerceShaToNormalIfUnarmed(
  engine: GameEngine,
  owner: PlayerState,
  virtualCard: { name: string; element?: string; sourceCards: { id: string }[] }
): void {
  if (owner.equips.weapon) return;
  if (virtualCard.name !== 'sha') return;
  if (!virtualCard.element || virtualCard.element === 'normal') return;

  virtualCard.element = 'normal';
  for (const src of virtualCard.sourceCards) {
    const proc = engine.state.processingCards.find((e) => e.card.id === src.id);
    if (proc) {
      proc.virtualElement = 'normal';
      proc.labelZh = '杀';
    }
  }
  engine.notifyStateChange();
  engine.log(
    `${engine.getPlayerDisplayName(owner)} 未装备武器，【烈弓】令此【杀】视为普通【杀】。`,
    'skill'
  );
}

export const liegongMouSkill: SkillDef = {
  id: liegongMeta.id,
  nameZh: liegongMeta.nameZh,
  type: liegongMeta.type,
  descriptionZh: liegongMeta.descriptionZh,
  triggers: [
    {
      // Shousha rule: without a weapon, 谋黄忠's 【杀】 can only be used as normal 【杀】
      event: 'card_used',
      priority: 100,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        !ctx.owner.equips.weapon &&
        payload.virtualCard.name === 'sha' &&
        Boolean(
          payload.virtualCard.element && payload.virtualCard.element !== 'normal'
        ),
      handler: async (ctx, payload) => {
        coerceShaToNormalIfUnarmed(ctx.engine, ctx.owner, payload.virtualCard);
      },
    },
    {
      // Shousha rule: without a weapon, 谋黄忠's played/used 【杀】 response is also coerced to normal 【杀】
      event: 'card_responded',
      priority: 100,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        !ctx.owner.equips.weapon &&
        payload.virtualCard.name === 'sha' &&
        Boolean(
          payload.virtualCard.element && payload.virtualCard.element !== 'normal'
        ),
      handler: async (ctx, payload) => {
        coerceShaToNormalIfUnarmed(ctx.engine, ctx.owner, payload.virtualCard);
      },
    },
    {
      // Record suit whenever 谋黄忠 uses a card (play phase / chased 杀)
      event: 'card_used',
      priority: 20,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        isSuit(payload.virtualCard.suit) &&
        !getRecordedLiegongSuits(ctx.owner).includes(payload.virtualCard.suit),
      handler: async (ctx, payload) => {
        recordLiegongSuit(ctx.engine, ctx.owner, payload.virtualCard.suit);
      },
    },
    {
      // Record suit when 谋黄忠 uses a response card (闪 / 濒死桃酒 / 无懈可击)
      event: 'card_responded',
      priority: 20,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        payload.usage === 'use' &&
        isSuit(payload.virtualCard.suit) &&
        !getRecordedLiegongSuits(ctx.owner).includes(payload.virtualCard.suit),
      handler: async (ctx, payload) => {
        recordLiegongSuit(ctx.engine, ctx.owner, payload.virtualCard.suit);
      },
    },
    {
      // Shousha rule: record suit when 谋黄忠 becomes the target of ANY card used by another player
      event: 'target_confirmed',
      priority: 20,
      canTrigger: (ctx, payload) =>
        payload.target.playerId === ctx.owner.playerId &&
        payload.player.playerId !== ctx.owner.playerId &&
        isSuit(payload.virtualCard.suit) &&
        !getRecordedLiegongSuits(ctx.owner).includes(payload.virtualCard.suit),
      handler: async (ctx, payload) => {
        recordLiegongSuit(ctx.engine, ctx.owner, payload.virtualCard.suit);
      },
    },
    {
      // Shousha rule: when 谋黄忠 uses 【杀】 and specifies a UNIQUE target, optionally unleash 烈弓
      event: 'after_target_specified',
      priority: 10,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        payload.virtualCard.name === 'sha' &&
        payload.useCtx.targets.length === 1 &&
        payload.target.alive &&
        getRecordedLiegongSuits(ctx.owner).length >= 1,
      handler: async (ctx, payload) => {
        const { engine, owner } = ctx;
        const { target, useCtx } = payload;
        const recordedSuits = getRecordedLiegongSuits(owner);
        if (recordedSuits.length === 0) return;

        const revealCount = Math.max(0, recordedSuits.length - 1);
        const suitLabels = recordedSuits.map((s) => SUIT_SYMBOL[s]).join('');
        const promptText =
          revealCount > 0
            ? `是否对 ${engine.getPlayerDisplayName(target)} 发动【烈弓】？当前记录 ${recordedSuits.length} 种花色（${suitLabels}），亮出牌堆顶 ${revealCount} 张牌增伤并封锁对应花色【闪】，结算后清空记录。`
            : `是否对 ${engine.getPlayerDisplayName(target)} 发动【烈弓】？当前记录 1 种花色（${suitLabels}），封锁对应花色【闪】并在结算后清空记录。`;

        const activate = await askYesNo(
          engine,
          owner,
          'liegong_mou',
          promptText,
          '烈弓'
        );
        if (!activate) return;

        emitSkillFx(
          engine,
          owner,
          'liegong_mou',
          '烈弓',
          `${engine.getPlayerDisplayName(owner)} 对 ${engine.getPlayerDisplayName(target)} 发动【烈弓】（已记录花色：${suitLabels}）！`
        );

        useCtx.extraData['liegong_mou_activated'] = true;

        // Forbid target from using 【闪】 of any recorded suit
        let forbidden = useCtx.forbiddenDodgeSuitsByTarget.get(target.playerId);
        if (!forbidden) {
          forbidden = new Set<Suit>();
          useCtx.forbiddenDodgeSuitsByTarget.set(target.playerId, forbidden);
        }
        for (const s of recordedSuits) {
          forbidden.add(s);
        }

        // Reveal top (recordedSuits.length - 1) cards and add +1 damage per matching suit
        if (revealCount > 0) {
          const revealed = await revealTopCards(
            engine,
            revealCount,
            'liegong_mou'
          );
          const recordedSet = new Set<Suit>(recordedSuits);
          const matches = revealed.filter((c) => recordedSet.has(c.suit)).length;
          const revealedText = revealed
            .map(
              (c) =>
                `${SUIT_SYMBOL[c.suit]}${formatRank(c.rank)}${getCardDisplayName(c.name, c.element)}`
            )
            .join('、');

          if (matches > 0) {
            const prevBonus =
              useCtx.extraDamageByTarget.get(target.playerId) ?? 0;
            useCtx.extraDamageByTarget.set(
              target.playerId,
              prevBonus + matches
            );
          }

          engine.log(
            `【烈弓】亮出牌堆顶 ${revealed.length} 张牌：${revealedText || '无'}，命中 ${matches} 张，此【杀】伤害 +${matches}！`,
            'skill'
          );
        }
      },
    },
    {
      // Clear recorded suits after the 烈弓-enhanced 【杀】 finishes resolving
      event: 'card_use_end',
      allowDead: true,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        payload.useCtx.extraData['liegong_mou_activated'] === true,
      handler: async (ctx) => {
        removeMark(ctx.engine, ctx.owner, LIEGONG_SUITS_MARK_KEY);
        ctx.engine.log(
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 的【烈弓】结算完毕，清空已记录花色。`,
          'skill'
        );
      },
    },
  ],
};

export const mouHuangzhongGeneral: GeneralDef = {
  id: meta.id,
  meta,
  skills: [liegongMouSkill],
};
