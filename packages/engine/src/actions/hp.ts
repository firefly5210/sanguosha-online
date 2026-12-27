import { getCardDisplayName } from '@sgs/shared';
import type { PlayerState } from '../core/GameState.js';
import type { GameEngine } from '../core/GameEngine.js';
import { moveCards } from './card-move.js';
import { askCardResponse } from './card-response.js';

/**
 * Recovers up to `amount` HP for `player` (clamped at `player.maxHp`).
 */
export async function recoverHp(
  engine: GameEngine,
  player: PlayerState,
  amount: number,
  source?: PlayerState
): Promise<number> {
  if (!player.alive || amount <= 0) return 0;
  const actual = Math.min(amount, Math.max(0, player.maxHp - player.hp));
  if (actual <= 0) return 0;

  player.hp += actual;
  engine.emitFx({
    type: 'heal',
    playerId: player.playerId,
    amount: actual,
  });

  const srcText =
    source && source.playerId !== player.playerId
      ? `（由 ${engine.getPlayerDisplayName(source)} 救治）`
      : '';
  engine.log(
    `${engine.getPlayerDisplayName(player)} 回复了 ${actual} 点体力${srcText}（当前 ${player.hp}/${player.maxHp}）。`,
    'action'
  );
  engine.notifyStateChange();
  return actual;
}

/**
 * Reduces `player.maxHp` by `amount` (e.g. 神甘宁 魄袭 0-self-card penalty).
 */
export async function loseMaxHp(
  engine: GameEngine,
  player: PlayerState,
  amount: number
): Promise<void> {
  if (!player.alive || amount <= 0) return;
  player.maxHp = Math.max(0, player.maxHp - amount);
  if (player.hp > player.maxHp) {
    player.hp = player.maxHp;
  }
  engine.log(
    `${engine.getPlayerDisplayName(player)} 减少了 ${amount} 点体力上限（当前 ${player.hp}/${player.maxHp}）。`,
    'damage'
  );
  engine.notifyStateChange();

  if (player.maxHp <= 0) {
    await killPlayer(engine, player);
  } else if (player.hp <= 0) {
    await handleDying(engine, player);
  }
}

/**
 * Causes `player` to lose `amount` HP (not damage; ignores armor/卖血技, triggers `after_hp_lost` e.g. 诈降).
 */
export async function loseHp(
  engine: GameEngine,
  player: PlayerState,
  amount: number,
  source?: PlayerState
): Promise<void> {
  if (!player.alive || amount <= 0) return;
  player.hp -= amount;
  engine.log(
    `${engine.getPlayerDisplayName(player)} 失去了 ${amount} 点体力（当前 ${player.hp}/${player.maxHp}）。`,
    'damage'
  );
  engine.notifyStateChange();

  if (player.hp <= 0) {
    await handleDying(engine, player, source);
  }

  if (player.alive && !engine.state.victory && !engine.state.aborted) {
    await engine.events.emit(engine, 'after_hp_lost', { player, amount });
  }
}

/**
 * Dying rescue loop (`while (victim.hp <= 0)`):
 * 1. Marks `victim.dying = true` and emits `entering_dying` BEFORE asking for 桃/酒
 *    (critical for 神赵云 绝境!).
 * 2. Loops clockwise from current turn player asking for 桃 (or 酒 for self) until
 *    `victim.hp > 0` or a full pass declines.
 * 3. On survival: marks `victim.dying = false` and emits `leaving_dying`.
 * 4. On failure: runs `killPlayer`.
 */
export async function handleDying(
  engine: GameEngine,
  victim: PlayerState,
  killer?: PlayerState
): Promise<void> {
  const { state } = engine;
  if (!victim.alive || victim.hp > 0) return;

  victim.dying = true;
  engine.log(
    `${engine.getPlayerDisplayName(victim)} 进入濒死状态！（需回复 ${1 - victim.hp} 点体力）`,
    'damage'
  );
  engine.notifyStateChange();

  // Step 1: Fire `entering_dying` BEFORE peach/wine rescue loop (神赵云 绝境!)
  await engine.events.emit(engine, 'entering_dying', {
    player: victim,
    source: killer,
  });

  if (!victim.alive || state.victory || state.aborted) return;

  if (victim.hp > 0) {
    victim.dying = false;
    engine.notifyStateChange();
    await engine.events.emit(engine, 'leaving_dying', { player: victim });
    return;
  }

  // Step 2: Dying rescue loop
  while (victim.alive && victim.hp <= 0 && !state.victory && !state.aborted) {
    const order = engine.seats.getClockwiseOrder(
      state,
      state.turn.activePlayerId,
      true
    );
    let anySavedThisPass = false;

    for (const saver of order) {
      if (!victim.alive || victim.hp > 0 || state.victory || state.aborted) {
        break;
      }
      if (!saver.alive) continue;

      const isSelf = saver.playerId === victim.playerId;
      const requiredCardNames = isSelf ? (['tao', 'jiu'] as const) : (['tao'] as const);

      while (victim.alive && victim.hp <= 0 && saver.alive) {
        const needed = 1 - victim.hp;
        const resp = await askCardResponse(engine, saver, {
          usage: 'use',
          reason: 'peach_save',
          requiredCardNames: [...requiredCardNames],
          promptText: isSelf
            ? `你处于濒死状态（需 ${needed} 桃/酒），是否使用【桃】或【酒】自救？`
            : `${engine.getPlayerDisplayName(victim)} 处于濒死状态（需 ${needed} 桃），是否对其使用【桃】？`,
          cancellable: true,
          sourcePlayerId: killer?.playerId,
          targetPlayerId: victim.playerId,
          needCount: needed,
        });

        if (!resp) {
          break;
        }

        const healAmount = 1 + (resp.extraHeal ?? 0);
        const cardLabel = getCardDisplayName(
          resp.virtualCard.name,
          resp.virtualCard.element
        );
        engine.log(
          `${engine.getPlayerDisplayName(saver)} 对 ${engine.getPlayerDisplayName(victim)} 使用了【${cardLabel}】。`,
          'action'
        );

        await recoverHp(engine, victim, healAmount, saver);
        anySavedThisPass = true;
      }
    }

    if (!anySavedThisPass && victim.hp <= 0) {
      await killPlayer(engine, victim, killer);
      return;
    }
  }

  if (victim.alive && victim.hp > 0) {
    victim.dying = false;
    engine.log(`${engine.getPlayerDisplayName(victim)} 脱离了濒死状态。`, 'action');
    engine.notifyStateChange();
    await engine.events.emit(engine, 'leaving_dying', { player: victim });
  }
}

/**
 * Kills a player, emits death FX, cleans up all cards into discardPile,
 * triggers `player_died` & mode `onPlayerDeath`, and checks match victory.
 */
export async function killPlayer(
  engine: GameEngine,
  victim: PlayerState,
  killer?: PlayerState
): Promise<void> {
  if (!victim.alive) return;

  victim.alive = false;
  victim.dying = false;
  victim.chained = false;
  victim.drunk = false;

  engine.emitFx({
    type: 'death',
    playerId: victim.playerId,
    generalId: victim.generalId ?? 'blank',
    killerPlayerId: killer?.playerId,
    voiceKey: `${victim.generalId ?? 'blank'}_die`,
  });

  // Discard all victim's cards silently (skipEvent: true because victim is already dead)
  const cleanupSpecs = [
    ...victim.hand.map((card) => ({
      card,
      fromPlayerId: victim.playerId,
      fromZone: 'hand' as const,
      toZone: 'discard_pile' as const,
      reason: 'death_cleanup',
    })),
    ...(victim.equips.weapon
      ? [
          {
            card: victim.equips.weapon,
            fromPlayerId: victim.playerId,
            fromZone: 'equip' as const,
            toZone: 'discard_pile' as const,
            reason: 'death_cleanup',
          },
        ]
      : []),
    ...(victim.equips.armor
      ? [
          {
            card: victim.equips.armor,
            fromPlayerId: victim.playerId,
            fromZone: 'equip' as const,
            toZone: 'discard_pile' as const,
            reason: 'death_cleanup',
          },
        ]
      : []),
    ...(victim.equips.plusHorse
      ? [
          {
            card: victim.equips.plusHorse,
            fromPlayerId: victim.playerId,
            fromZone: 'equip' as const,
            toZone: 'discard_pile' as const,
            reason: 'death_cleanup',
          },
        ]
      : []),
    ...(victim.equips.minusHorse
      ? [
          {
            card: victim.equips.minusHorse,
            fromPlayerId: victim.playerId,
            fromZone: 'equip' as const,
            toZone: 'discard_pile' as const,
            reason: 'death_cleanup',
          },
        ]
      : []),
    ...victim.judgeZone.map((j) => ({
      card: j.card,
      fromPlayerId: victim.playerId,
      fromZone: 'judge' as const,
      toZone: 'discard_pile' as const,
      reason: 'death_cleanup',
    })),
    ...victim.exiles.flatMap((ex) =>
      ex.cards.map((card) => ({
        card,
        fromPlayerId: victim.playerId,
        fromZone: 'exile' as const,
        fromExileTag: ex.tag,
        toZone: 'discard_pile' as const,
        reason: 'death_cleanup',
      }))
    ),
  ];

  if (cleanupSpecs.length > 0) {
    await moveCards(engine, cleanupSpecs, { skipEvent: true, silent: true });
  }

  engine.notifyStateChange();

  await engine.events.emit(engine, 'player_died', { victim, killer });
  await engine.mode.onPlayerDeath(engine, victim.playerId, killer?.playerId);
  engine.checkAndHandleVictory();
}
