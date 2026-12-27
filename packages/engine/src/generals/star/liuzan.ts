import {
  getGeneralMeta,
  getSuitColor,
  type CardColor,
  type VirtualCard,
} from '@sgs/shared';
import type { PlayerState } from '../../core/GameState.js';
import type { GameEngine } from '../../core/GameEngine.js';
import type { GeneralDef, SkillDef } from '../../skills/types.js';
import {
  askYesNo,
  drawCards,
  emitSkillFx,
  getTurnFlag,
  removeMark,
  setMark,
  setTurnFlag,
} from '../../skills/helpers.js';

const meta = getGeneralMeta('liuzan');
const fenyinMeta = meta.skills.find((s) => s.id === 'fenyin')!;

export const FENYIN_LAST_COLOR_FLAG = 'fenyin_last_color';
export const FENYIN_COLOR_MARK_KEY = 'fenyin_color';

type TrackedColor = CardColor | 'none';

function resolveVirtualCardColor(virtualCard: VirtualCard): TrackedColor {
  if (virtualCard.color === 'red' || virtualCard.color === 'black') {
    return virtualCard.color;
  }
  if (virtualCard.suit && virtualCard.suit !== 'none') {
    return getSuitColor(virtualCard.suit);
  }
  return 'none';
}

async function handleFenyinCardUse(
  engine: GameEngine,
  owner: PlayerState,
  virtualCard: VirtualCard
): Promise<void> {
  const prevColor = getTurnFlag<TrackedColor>(owner, FENYIN_LAST_COLOR_FLAG);
  const currColor = resolveVirtualCardColor(virtualCard);

  // Always update last used card color for this turn (even if user declines draw or card is colorless)
  setTurnFlag<TrackedColor>(owner, FENYIN_LAST_COLOR_FLAG, currColor);
  if (currColor === 'red' || currColor === 'black') {
    setMark(
      engine,
      owner,
      FENYIN_COLOR_MARK_KEY,
      '奋音',
      currColor === 'red' ? '红' : '黑',
      true
    );
  } else {
    removeMark(engine, owner, FENYIN_COLOR_MARK_KEY);
  }

  const isDifferentColor =
    (prevColor === 'red' || prevColor === 'black') &&
    (currColor === 'red' || currColor === 'black') &&
    prevColor !== currColor;

  if (!isDifferentColor || !owner.alive) return;

  const activate = await askYesNo(
    engine,
    owner,
    'fenyin',
    `此牌（${currColor === 'red' ? '红色' : '黑色'}）与上一张使用牌颜色不同，是否发动【奋音】摸一张牌？`,
    '奋音'
  );
  if (!activate) return;

  emitSkillFx(
    engine,
    owner,
    'fenyin',
    '奋音',
    `${engine.getPlayerDisplayName(owner)} 发动【奋音】，摸一张牌！`
  );
  await drawCards(engine, owner, 1, { reason: 'fenyin' });
}

export const fenyinSkill: SkillDef = {
  id: fenyinMeta.id,
  nameZh: fenyinMeta.nameZh,
  type: fenyinMeta.type,
  descriptionZh: fenyinMeta.descriptionZh,
  triggers: [
    {
      event: 'card_used',
      priority: 10,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        ctx.state.turn.activePlayerId === ctx.owner.playerId &&
        ctx.owner.alive,
      handler: async (ctx, payload) => {
        await handleFenyinCardUse(ctx.engine, ctx.owner, payload.virtualCard);
      },
    },
    {
      // Also handle response cards USED (not played) during 留赞's own turn (e.g. 【无懈可击】/【桃】/【闪】)
      event: 'card_responded',
      priority: 10,
      canTrigger: (ctx, payload) =>
        payload.player.playerId === ctx.owner.playerId &&
        ctx.state.turn.activePlayerId === ctx.owner.playerId &&
        payload.usage === 'use' &&
        payload.reason !== 'sha' &&
        ctx.owner.alive,
      handler: async (ctx, payload) => {
        await handleFenyinCardUse(ctx.engine, ctx.owner, payload.virtualCard);
      },
    },
    {
      event: 'turn_end',
      allowDead: true,
      canTrigger: (ctx) => Boolean(ctx.owner.marks[FENYIN_COLOR_MARK_KEY]),
      handler: async (ctx) => {
        removeMark(ctx.engine, ctx.owner, FENYIN_COLOR_MARK_KEY);
      },
    },
  ],
};

export const liuzanGeneral: GeneralDef = {
  id: meta.id,
  meta,
  skills: [fenyinSkill],
};
