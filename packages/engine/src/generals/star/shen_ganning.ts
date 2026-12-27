import { getGeneralMeta, type CardInstance } from '@sgs/shared';
import type { PlayerState } from '../../core/GameState.js';
import type { GameEngine } from '../../core/GameEngine.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  addTempHandPeek,
  askCardPicker,
  askChooseTarget,
  askYesNo,
  clearTempHandPeek,
  discardCards,
  drawCards,
  emitSkillFx,
  getMark,
  loseMaxHp,
  moveCards,
  recoverHp,
  removeMark,
  setMark,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('shen_ganning');
const poxiMeta = meta.skills.find((s) => s.id === 'poxi')!;
const jieyingMeta = meta.skills.find((s) => s.id === 'jieying')!;

export const YING_MARK_KEY = 'ying';
const YING_OWNER_MARK_KEY = 'ying_owner';

export function hasYingMark(player: PlayerState): boolean {
  return Boolean(getMark(player, YING_MARK_KEY));
}

function isYingOwnedBy(player: PlayerState, ownerId: string): boolean {
  const yingOwner = getMark<string>(player, YING_OWNER_MARK_KEY);
  return !yingOwner || yingOwner === ownerId;
}

function grantYingMark(
  engine: GameEngine,
  holder: PlayerState,
  sourceOwnerId: string
): void {
  setMark(engine, holder, YING_MARK_KEY, '营', true, true);
  setMark(engine, holder, YING_OWNER_MARK_KEY, '营归属', sourceOwnerId, false);
}

function clearYingMark(engine: GameEngine, holder: PlayerState): void {
  removeMark(engine, holder, YING_MARK_KEY);
  removeMark(engine, holder, YING_OWNER_MARK_KEY);
}

export const poxiSkill: SkillDef = {
  id: poxiMeta.id,
  nameZh: poxiMeta.nameZh,
  type: poxiMeta.type,
  descriptionZh: poxiMeta.descriptionZh,
  active: {
    maxUsesPerPhase: 1,
    getOption: (ctx) => {
      const { engine, state, owner } = ctx;
      const validTargets = engine.seats
        .getClockwiseOrder(state, owner.playerId, false)
        .filter((p) => p.alive && p.hand.length > 0);
      if (validTargets.length === 0) return null;

      return {
        skillId: 'poxi',
        labelZh: '魄袭',
        mode: 'active',
        minCards: 0,
        maxCards: 0,
        validCardIds: [],
        minTargets: 1,
        maxTargets: 1,
        validTargetIds: validTargets.map((p) => p.playerId),
        hintZh:
          '观看一名其他角色的手牌，并可弃置你与其手里共计 4 张不同花色的牌',
      };
    },

    execute: async (ctx, { targetIds }) => {
      const { engine, state, owner } = ctx;
      const target = targetIds[0] ? state.playerMap.get(targetIds[0]) : undefined;
      if (!target || !target.alive || target.hand.length === 0) return;

      emitSkillFx(
        engine,
        owner,
        'poxi',
        '魄袭',
        `${engine.getPlayerDisplayName(owner)} 对 ${engine.getPlayerDisplayName(target)} 发动了【魄袭】，观看其手牌！`
      );

      addTempHandPeek(engine, owner.playerId, target.playerId);
      try {
        // Check if combined hands have all 4 distinct suits
        const combinedSuits = new Set<string>();
        for (const c of owner.hand) combinedSuits.add(c.suit);
        for (const c of target.hand) combinedSuits.add(c.suit);

        if (combinedSuits.size < 4) {
          engine.log(
            `【魄袭】双方手牌花色不足四种，未能弃置四张不同花色的牌。`,
            'skill'
          );
          // Let human players actually inspect the opponent's hand before closing peek!
          if (!owner.isAi && !owner.trustee) {
            await askCardPicker(engine, owner, {
              reason: 'custom',
              titleZh: '魄袭 · 观看手牌（双方花色不足 4 种）',
              promptText: `已观看 ${engine.getPlayerDisplayName(target)} 的全部手牌，因双方花色不足 4 种无法弃牌，点击下方按钮关闭。`,
              target,
              zones: ['hand'],
              revealHand: true,
              minSelect: 0,
              maxSelect: 0,
              cancellable: true,
            });
          }
          return;
        }

        const picks = await askCardPicker(engine, owner, {
          reason: 'poxi',
          titleZh: '魄袭（选择 4 张不同花色的牌）',
          promptText: `请从 ${engine.getPlayerDisplayName(target)} 与你的手牌中共计选择 4 张不同花色的牌弃置（可取消）`,
          target,
          zones: ['hand'],
          revealHand: true,
          extraTargets: [
            {
              player: owner,
              zones: ['hand'],
              revealHand: true,
              labelPrefix: `${engine.getPlayerDisplayName(owner)}（自己）`,
            },
          ],
          minSelect: 4,
          maxSelect: 4,
          distinctSuits: true,
          cancellable: true,
        });

        if (picks.length !== 4) return;
        const distinctCheck = new Set(picks.map((p) => p.card.suit));
        if (distinctCheck.size !== 4) return;

        const selfCards: CardInstance[] = [];
        const targetCards: CardInstance[] = [];
        for (const p of picks) {
          if (p.ownerPlayerId === owner.playerId) {
            selfCards.push(p.card);
          } else if (p.ownerPlayerId === target.playerId) {
            targetCards.push(p.card);
          }
        }

        if (selfCards.length > 0) {
          await discardCards(engine, owner, selfCards, 'poxi');
        }
        if (targetCards.length > 0) {
          await discardCards(engine, target, targetCards, 'poxi');
        }

        const selfCount = selfCards.length;
        engine.log(
          `${engine.getPlayerDisplayName(owner)}【魄袭】弃置了自己 ${selfCount} 张牌与 ${engine.getPlayerDisplayName(target)} ${targetCards.length} 张牌。`,
          'skill'
        );

        if (!owner.alive || state.victory || state.aborted) return;

        switch (selfCount) {
          case 0:
            await loseMaxHp(engine, owner, 1);
            break;
          case 1: {
            state.turn.endPlayPhase = true;
            const prevDelta =
              typeof owner.turnFlags['max_hand_cards_delta'] === 'number'
                ? (owner.turnFlags['max_hand_cards_delta'] as number)
                : 0;
            owner.turnFlags['max_hand_cards_delta'] = prevDelta - 1;
            engine.log(
              `【魄袭】弃置自己 1 张牌：${engine.getPlayerDisplayName(owner)} 结束出牌阶段且本回合手牌上限 -1！`,
              'skill'
            );
            engine.notifyStateChange();
            break;
          }
          case 2:
            // Balanced 2-for-2: no additional effect
            break;
          case 3:
            await recoverHp(engine, owner, 1, owner);
            break;
          case 4:
            await drawCards(engine, owner, 4, { reason: 'poxi' });
            break;
        }
      } finally {
        clearTempHandPeek(engine, owner.playerId, target.playerId);
      }
    },
  },
};

export const jieyingSkill: SkillDef = {
  id: jieyingMeta.id,
  nameZh: jieyingMeta.nameZh,
  type: jieyingMeta.type,
  descriptionZh: jieyingMeta.descriptionZh,
  modifier: {
    global: true,
    extraDrawCount: (_state, owner, player) =>
      hasYingMark(player) && isYingOwnedBy(player, owner.playerId) ? 1 : 0,
    slashLimitDelta: (_state, owner, player) =>
      hasYingMark(player) && isYingOwnedBy(player, owner.playerId) ? 1 : 0,
    maxHandCardsDelta: (_state, owner, player) =>
      hasYingMark(player) && isYingOwnedBy(player, owner.playerId) ? 1 : 0,
  },
  triggers: [
    {
      // Game start: 神甘宁 acquires the '营' mark
      event: 'game_start',
      canTrigger: (ctx) => ctx.owner.alive && !hasYingMark(ctx.owner),
      handler: async (ctx) => {
        grantYingMark(ctx.engine, ctx.owner, ctx.owner.playerId);
        emitSkillFx(
          ctx.engine,
          ctx.owner,
          'jieying',
          '劫营',
          `${ctx.engine.getPlayerDisplayName(ctx.owner)} 发动【劫营】，获得了“营”标记！`
        );
      },
    },
    {
      // End phase: either 神甘宁 transfers '营', OR another holder loses '营' and hands over all hand cards
      event: 'phase_start',
      canTrigger: (ctx, payload) => {
        if (payload.phase !== 'end' || !ctx.owner.alive) return false;
        // Case 1: 神甘宁's own end phase while holding '营'
        if (payload.player.playerId === ctx.owner.playerId) {
          if (!hasYingMark(ctx.owner)) return false;
          const others = ctx.engine.seats.getClockwiseOrder(
            ctx.state,
            ctx.owner.playerId,
            false
          );
          return others.length > 0;
        }
        // Case 2: Another player holding this 神甘宁's '营' enters their end phase
        return (
          hasYingMark(payload.player) &&
          isYingOwnedBy(payload.player, ctx.owner.playerId)
        );
      },
      handler: async (ctx, payload) => {
        const { engine, state, owner } = ctx;

        // Case 1: Transfer '营' at 神甘宁's end phase
        if (payload.player.playerId === owner.playerId) {
          const others = engine.seats.getClockwiseOrder(
            state,
            owner.playerId,
            false
          );
          if (others.length === 0) return;

          const activate = await askYesNo(
            engine,
            owner,
            'jieying_transfer',
            others.length === 1
              ? `结束阶段：是否发动【劫营】，将“营”标记移给 ${engine.getPlayerDisplayName(others[0])}？`
              : '结束阶段：是否发动【劫营】，将“营”标记移给一名其他角色？',
            '劫营'
          );
          if (!activate) return;

          let recipient: PlayerState | undefined;
          if (others.length === 1) {
            recipient = others[0];
          } else {
            const chosen = await askChooseTarget(engine, owner, {
              reason: 'jieying_transfer',
              promptText: '【劫营】请选择获得“营”标记的其他角色',
              validTargets: others,
              minTargets: 1,
              maxTargets: 1,
              cancellable: true,
            });
            recipient = chosen[0];
          }
          if (!recipient || !recipient.alive) return;

          clearYingMark(engine, owner);
          grantYingMark(engine, recipient, owner.playerId);
          emitSkillFx(
            engine,
            owner,
            'jieying',
            '劫营',
            `${engine.getPlayerDisplayName(owner)} 发动【劫营】，将“营”标记移给了 ${engine.getPlayerDisplayName(recipient)}！`
          );
          return;
        }

        // Case 2: Target holding '营' reaches end phase -> discard '营', steal all hand cards, return '营'
        const target = payload.player;
        clearYingMark(engine, target);
        grantYingMark(engine, owner, owner.playerId);

        const stolenCards = [...target.hand];
        emitSkillFx(
          engine,
          owner,
          'jieying',
          '劫营',
          `${engine.getPlayerDisplayName(target)} 弃置“营”标记，${engine.getPlayerDisplayName(owner)} 发动【劫营】收回“营”并获得其 ${stolenCards.length} 张手牌！`
        );

        if (stolenCards.length > 0) {
          await moveCards(
            engine,
            stolenCards.map((card) => ({
              card,
              fromPlayerId: target.playerId,
              fromZone: 'hand',
              toPlayerId: owner.playerId,
              toZone: 'hand',
              reason: 'jieying_steal',
            }))
          );
        }
      },
    },
    {
      // Safety net for 3+ player games: if the player holding '营' dies, return '营' to 神甘宁
      event: 'player_died',
      canTrigger: (ctx, payload) =>
        ctx.owner.alive &&
        payload.victim.playerId !== ctx.owner.playerId &&
        hasYingMark(payload.victim) &&
        isYingOwnedBy(payload.victim, ctx.owner.playerId),
      handler: async (ctx, payload) => {
        clearYingMark(ctx.engine, payload.victim);
        grantYingMark(ctx.engine, ctx.owner, ctx.owner.playerId);
        ctx.engine.log(
          `${ctx.engine.getPlayerDisplayName(payload.victim)} 阵亡，${ctx.engine.getPlayerDisplayName(ctx.owner)} 收回了“营”标记。`,
          'skill'
        );
      },
    },
  ],
};

export const shenGanningGeneral: GeneralDef = {
  id: meta.id,
  meta,
  skills: [poxiSkill, jieyingSkill],
};
