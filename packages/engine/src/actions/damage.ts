import type { DamageElement, VirtualCard } from '@sgs/shared';
import type { CardUseContext, PlayerState } from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import { handleDying } from './hp.js';

export interface DealDamageParams {
  source?: PlayerState;
  target: PlayerState;
  amount: number;
  element?: DamageElement;
  virtualCard?: VirtualCard;
  useCtx?: CardUseContext;
  /** True when this damage is propagated via 铁索连环 (iron chain). */
  isChained?: boolean;
}

const ELEMENT_LABEL_ZH: Record<DamageElement, string> = {
  normal: '',
  fire: '火焰',
  thunder: '雷电',
};

/**
 * Authoritative Sanguosha damage pipeline with strict iron chain propagation:
 *
 * 1. Primary target (`isChained === false`):
 *    - Applies card-use primary bonuses (`useCtx.extraDamage` [酒/2牌龙魂] + `extraDamageByTarget` [烈弓]).
 *    - Emits `damage_inflict` (古锭刀, 界徐盛破军, 界关羽义绝, 寒冰剑 prevent, 麒麟弓).
 *    - Emits `damage_receive` (藤甲 +1 fire, 白银狮子 cap to 1).
 *    - Unchains primary target if elemental & chained, deducts HP, runs dying peach loop,
 *      then emits `after_damage` (奸雄/遗计/反馈) and `after_damage_dealt` (利驭).
 * 2. Iron chain propagation (when primary target was chained & element is fire/thunder):
 *    - Iterates remaining chained alive players clockwise from `state.turn.activePlayerId`.
 *    - Deals `finalAmount` of the same `element` with `isChained: true`.
 *    - Primary-only boosts (酒/古锭刀/破军/烈弓) are NOT re-applied, while each chained
 *      target's OWN 藤甲 / 白银狮子 / dying / 卖血技 still run in full!
 */
export async function dealDamage(
  engine: GameEngine,
  params: DealDamageParams
): Promise<number> {
  const { state } = engine;
  const { source, target, virtualCard, useCtx } = params;
  const element: DamageElement = params.element ?? 'normal';
  const isChained = Boolean(params.isChained);

  if (!target.alive || params.amount <= 0 || state.victory || state.aborted) {
    return 0;
  }

  let initialAmount = params.amount;

  // Apply primary-target card-use bonuses ONLY on primary hit (NEVER re-stack on chained propagation)
  if (!isChained && useCtx) {
    initialAmount += useCtx.extraDamage;
    const perTargetBonus = useCtx.extraDamageByTarget.get(target.playerId) ?? 0;
    initialAmount += perTargetBonus;
  }

  const wasChained = target.chained;
  const isElemental = element === 'fire' || element === 'thunder';

  const dmgEvent = {
    source,
    target,
    amount: initialAmount,
    element,
    virtualCard,
    useCtx,
    isChained,
    prevented: false,
  };

  // Phase 1: Damage inflict (source side: 古锭刀, 破军, 义绝, 寒冰剑, 麒麟弓)
  await engine.events.emit(engine, 'damage_inflict', dmgEvent);
  if (
    dmgEvent.prevented ||
    dmgEvent.amount <= 0 ||
    !target.alive ||
    state.victory ||
    state.aborted
  ) {
    return 0;
  }

  // Phase 2: Damage receive (target side: 藤甲, 白银狮子)
  await engine.events.emit(engine, 'damage_receive', dmgEvent);
  if (
    dmgEvent.prevented ||
    dmgEvent.amount <= 0 ||
    !target.alive ||
    state.victory ||
    state.aborted
  ) {
    return 0;
  }

  const finalAmount = dmgEvent.amount;
  const shouldPropagate = !isChained && wasChained && isElemental;

  // Unchain target when taking elemental damage
  if (wasChained && isElemental) {
    target.chained = false;
    engine.emitFx({
      type: 'chain_toggle',
      playerId: target.playerId,
      chained: false,
    });
  }

  // Deduct HP
  target.hp -= finalAmount;

  engine.emitFx({
    type: 'damage',
    fromPlayerId: source?.playerId,
    toPlayerId: target.playerId,
    amount: finalAmount,
    element,
    chained: isChained,
  });

  const elemZh = ELEMENT_LABEL_ZH[element];
  const chainPrefix = isChained ? '（铁索传导）' : '';
  const srcText = source ? `来自 ${engine.getPlayerDisplayName(source)} 的 ` : '';
  engine.log(
    `${engine.getPlayerDisplayName(target)} 受到${chainPrefix}${srcText}${finalAmount} 点${elemZh}伤害（当前体力 ${target.hp}/${target.maxHp}）。`,
    'damage'
  );

  engine.notifyStateChange();
  if (source?.isAi || source?.trustee || (!source && (target.isAi || target.trustee))) {
    await engine.pace(550, 'damage');
  }

  // Dying rescue loop
  if (target.hp <= 0) {
    await handleDying(engine, target, source);
  }

  if (state.victory || state.aborted) {
    return finalAmount;
  }

  const sourceCards = useCtx?.sourceCards ?? virtualCard?.sourceCards ?? [];

  // Target-side after_damage (奸雄, 遗计, 反馈)
  if (target.alive) {
    await engine.events.emit(engine, 'after_damage', {
      source,
      target,
      amount: finalAmount,
      element,
      virtualCard,
      useCtx,
      isChained,
      sourceCards,
    });
  }

  if (state.victory || state.aborted) {
    return finalAmount;
  }

  // Source-side after_damage_dealt (界吕布 利驭)
  if (source?.alive) {
    await engine.events.emit(engine, 'after_damage_dealt', {
      source,
      target,
      amount: finalAmount,
      element,
      virtualCard,
      useCtx,
      isChained,
      sourceCards,
    });
  }

  // Iron chain propagation clockwise from active turn player
  if (shouldPropagate && !state.victory && !state.aborted) {
    const chainedQueue = engine.seats
      .getClockwiseOrder(state, state.turn.activePlayerId, true)
      .filter((p) => p.alive && p.chained && p.playerId !== target.playerId);

    for (const chainedTarget of chainedQueue) {
      if (state.victory || state.aborted) break;
      if (!chainedTarget.alive || !chainedTarget.chained) continue;

      await dealDamage(engine, {
        source,
        target: chainedTarget,
        amount: finalAmount,
        element,
        virtualCard,
        useCtx,
        isChained: true,
      });
    }
  }

  return finalAmount;
}
