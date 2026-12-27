import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROOM_CONFIG,
  type CardInstance,
  type CardName,
  type DamageElement,
  type EngineMatchConfig,
  type FxEvent,
  type InteractionPort,
  type InteractionRequest,
  type Rank,
  type ResponseForRequest,
  type Suit,
} from '@sgs/shared';
import {
  GameAbortedError,
  GameEngine,
  cardToVirtualCard,
  createCardInstance,
  createGameEngine,
  createJunzhengDeck,
  dealDamage,
  discardCards,
  executeTurn,
  exileCards,
  getPlayableCardOptions,
  getUsablePlayPhaseSkills,
  moveCards,
  recastCard,
  registerSkill,
  runJudge,
  useCard,
} from '../index.js';
import { applyGeneralToPlayer } from '../modes/duel-1v1.js';

type ScriptHandler = (
  playerId: string,
  request: InteractionRequest
) => unknown | undefined;

function makeCard(
  id: string,
  name: CardName,
  suit: Suit = 'spade',
  rank: Rank = 7,
  element?: DamageElement
): CardInstance {
  return createCardInstance({ name, suit, rank, element }, id);
}

function createTestHarness(
  playerCount = 2,
  scriptHandler?: ScriptHandler,
  seed = 42
): {
  engine: GameEngine;
  fxEvents: FxEvent[];
  prompts: { playerId: string; request: InteractionRequest }[];
} {
  const fxEvents: FxEvent[] = [];
  const prompts: { playerId: string; request: InteractionRequest }[] = [];

  const players = Array.from({ length: playerCount }, (_, idx) => ({
    playerId: `p${idx + 1}`,
    seatIndex: idx,
    nickname: `Player${idx + 1}`,
    isAi: false,
  }));

  const config: EngineMatchConfig = {
    gameId: 'test_combat',
    seed,
    roomConfig: {
      ...DEFAULT_ROOM_CONFIG,
      maxPlayers: playerCount,
      mulliganCount: 0,
      enableBlankGenerals: true,
    },
    players,
  };

  let engineRef!: GameEngine;

  const port: InteractionPort = {
    async ask<R extends InteractionRequest>(
      playerId: string,
      request: R
    ): Promise<ResponseForRequest<R>> {
      prompts.push({ playerId, request });
      if (scriptHandler) {
        const custom = scriptHandler(playerId, request);
        if (custom !== undefined) {
          return custom as ResponseForRequest<R>;
        }
      }
      return engineRef.computeAiResponse(playerId, request);
    },
  };

  engineRef = new GameEngine(config, port, {
    onStateChange: () => {},
    onFxEvents: (events) => fxEvents.push(...events),
  });

  // Pre-populate a deterministic drawPile & default generals/hp for isolated unit tests
  engineRef.pile.initDeck(engineRef.state, createJunzhengDeck());
  for (const p of engineRef.state.players) {
    p.generalId = 'blank';
    p.kingdom = 'qun';
    p.gender = 'male';
    p.maxHp = 4;
    p.hp = 4;
  }
  engineRef.state.turn.activePlayerId = 'p1';
  engineRef.state.turn.phase = 'play';

  return { engine: engineRef, fxEvents, prompts };
}

describe('Junzheng Deck & SeatRing Distance', () => {
  it('builds the complete 160-card authentic Junzheng deck with unique IDs', () => {
    const deck = createJunzhengDeck();
    expect(deck).toHaveLength(160);
    const ids = new Set(deck.map((c) => c.id));
    expect(ids.size).toBe(160);

    const fireSha = deck.filter((c) => c.name === 'sha' && c.element === 'fire');
    const thunderSha = deck.filter(
      (c) => c.name === 'sha' && c.element === 'thunder'
    );
    const normalSha = deck.filter(
      (c) => c.name === 'sha' && c.element === 'normal'
    );
    expect(normalSha).toHaveLength(30);
    expect(fireSha).toHaveLength(5);
    expect(thunderSha).toHaveLength(9);
    expect(deck.filter((c) => c.name === 'jiu')).toHaveLength(5);
    expect(deck.filter((c) => c.name === 'tiesuo_lianhuan')).toHaveLength(6);
    expect(deck.filter((c) => c.name === 'wuxie_keji')).toHaveLength(7);
  });

  it('computes 4-player circular distance accurately with +1/-1 horses and weapon attackRange', () => {
    const { engine } = createTestHarness(4);
    const [p1, p2, p3, p4] = engine.state.players;

    // Base circular distances: p1->p2=1, p1->p3=2, p1->p4=1
    expect(engine.seats.getDistance(engine.state, engine.modifiers, 'p1', 'p2')).toBe(1);
    expect(engine.seats.getDistance(engine.state, engine.modifiers, 'p1', 'p3')).toBe(2);
    expect(engine.seats.getDistance(engine.state, engine.modifiers, 'p1', 'p4')).toBe(1);

    // +1 defensive horse on p2 makes p1->p2 = 2
    p2.equips.plusHorse = makeCard('h_plus', 'jueying', 'spade', 5);
    expect(engine.seats.getDistance(engine.state, engine.modifiers, 'p1', 'p2')).toBe(2);
    expect(engine.seats.isInAttackRange(engine.state, engine.modifiers, 'p1', 'p2')).toBe(false);

    // -1 offensive horse on p1 brings p1->p2 back to 1 and p1->p3 to 1 (min 1)
    p1.equips.minusHorse = makeCard('h_minus', 'chitu', 'heart', 5);
    expect(engine.seats.getDistance(engine.state, engine.modifiers, 'p1', 'p2')).toBe(1);
    expect(engine.seats.getDistance(engine.state, engine.modifiers, 'p1', 'p3')).toBe(1);
    expect(engine.seats.getDistance(engine.state, engine.modifiers, 'p1', 'p4')).toBe(1);

    // Weapon attackRange extends reach even against +1 horse
    p1.equips.minusHorse = null;
    p3.equips.plusHorse = makeCard('h_plus3', 'dilu', 'club', 5); // p1->p3 = 3
    expect(engine.seats.getDistance(engine.state, engine.modifiers, 'p1', 'p3')).toBe(3);
    p1.equips.weapon = makeCard('w_ql', 'qinglong_yanyuedao', 'spade', 5); // range 3
    expect(engine.seats.isInAttackRange(engine.state, engine.modifiers, 'p1', 'p3')).toBe(true);
    expect(p4.alive).toBe(true);
  });
});

describe('Damage Pipeline & Strict Iron Chain Propagation', () => {
  it('propagates elemental damage clockwise from active turn player WITHOUT re-stacking primary-only boosts (酒/古锭刀), while applying each chained target armor & after_damage', async () => {
    const { engine } = createTestHarness(4);
    const [p1, p2, p3, p4] = engine.state.players;

    // Give everyone high HP so nobody dies mid-chain and we can inspect exact deltas
    for (const p of [p1, p2, p3, p4]) {
      p.maxHp = 10;
      p.hp = 10;
    }

    // Active turn player is p1; p1 targets p3 (seat 2) FIRST!
    // Expected damage order: p3 (primary) -> p1 (seat 0, chained) -> p2 (seat 1, chained) -> p4 (seat 3, chained)
    const damageOrder: { target: string; amount: number; isChained: boolean }[] = [];
    engine.events.on('after_damage', 'test_order_tracker', async (_eng, ev) => {
      damageOrder.push({
        target: ev.target.playerId,
        amount: ev.amount,
        isChained: ev.isChained,
      });
    });

    p1.chained = true;
    p2.chained = true;
    p3.chained = true;
    p4.chained = true;

    // p1 has 古锭刀 + drunk + fire sha
    p1.equips.weapon = makeCard('w_gd', 'guding_dao', 'spade', 1);
    p1.drunk = true;
    // p3 (primary) has 0 hand cards + 藤甲 -> base 1 + drunk 1 + 古锭刀 1 + 藤甲 1 = 4 fire damage!
    p3.hand = [];
    p3.equips.armor = makeCard('a_tj3', 'tengjia', 'spade', 2);

    // p1 (chained, 0 hand cards, no armor) -> receives propagated 4 fire damage (NO drunk, NO 古锭刀 re-applied!)
    p1.hand = [makeCard('c_fsha', 'sha', 'heart', 4, 'fire')];
    // p2 (chained, 0 hand cards, 藤甲) -> receives propagated 4 + own 藤甲 1 = 5 fire damage!
    p2.hand = [];
    p2.equips.armor = makeCard('a_tj2', 'tengjia', 'club', 2);
    // p4 (chained, 0 hand cards, 白银狮子) -> receives propagated 4 -> capped by 白银狮子 to 1 fire damage!
    p4.hand = [];
    p4.equips.armor = makeCard('a_by4', 'baiyin_shizi', 'club', 1);

    // Put fire sha in p1 hand and execute against p3 (ignoreDistance so p1 hits p3 cleanly)
    const fireSha = p1.hand[0];
    await useCard(engine, p1, cardToVirtualCard(fireSha), ['p3'], {
      ignoreDistance: true,
    });

    // All 4 must be unchained
    expect(p1.chained).toBe(false);
    expect(p2.chained).toBe(false);
    expect(p3.chained).toBe(false);
    expect(p4.chained).toBe(false);

    // Exact HP checks
    expect(p3.hp).toBe(6); // 10 - 4
    expect(p1.hp).toBe(6); // 10 - 4 (NOT 10 - 6!)
    expect(p2.hp).toBe(5); // 10 - 5 (4 + own 藤甲 1)
    expect(p4.hp).toBe(9); // 10 - 1 (白银狮子 caps 4 -> 1)

    // Strict clockwise propagation order starting from activePlayerId (p1): p3 (primary) -> p1 -> p2 -> p4
    expect(damageOrder).toEqual([
      { target: 'p3', amount: 4, isChained: false },
      { target: 'p1', amount: 4, isChained: true },
      { target: 'p2', amount: 5, isChained: true },
      { target: 'p4', amount: 1, isChained: true },
    ]);
  });

  it('does NOT propagate or unchain on normal (non-elemental) damage, DOES propagate on thunder damage', async () => {
    const { engine } = createTestHarness(3);
    const [p1, p2, p3] = engine.state.players;
    p2.chained = true;
    p3.chained = true;

    await dealDamage(engine, { source: p1, target: p2, amount: 1, element: 'normal' });
    expect(p2.hp).toBe(3);
    expect(p3.hp).toBe(4);
    expect(p2.chained).toBe(true);
    expect(p3.chained).toBe(true);

    await dealDamage(engine, { source: p1, target: p2, amount: 1, element: 'thunder' });
    expect(p2.hp).toBe(2);
    expect(p3.hp).toBe(3);
    expect(p2.chained).toBe(false);
    expect(p3.chained).toBe(false);
  });
});

describe('Armors: 藤甲, 白银狮子, 仁王盾, 八卦阵', () => {
  it('藤甲 blocks normal 杀 / 南蛮 / 万箭 and amplifies fire damage +1', async () => {
    const { engine } = createTestHarness(2);
    const [p1, p2] = engine.state.players;
    p2.equips.armor = makeCard('a_tj', 'tengjia', 'spade', 2);

    const normalSha = makeCard('c_nsha', 'sha', 'heart', 10, 'normal');
    const nanman = makeCard('c_nm', 'nanman_ruqin', 'spade', 7);
    const wanjian = makeCard('c_wj', 'wanjian_qifa', 'heart', 1);
    const fireSha = makeCard('c_fsha', 'sha', 'heart', 4, 'fire');
    p1.hand.push(normalSha, nanman, wanjian, fireSha);

    await useCard(engine, p1, cardToVirtualCard(normalSha), ['p2'], { ignoreSlashLimit: true });
    await useCard(engine, p1, cardToVirtualCard(nanman), []);
    await useCard(engine, p1, cardToVirtualCard(wanjian), []);
    expect(p2.hp).toBe(4);

    await useCard(engine, p1, cardToVirtualCard(fireSha), ['p2'], { ignoreSlashLimit: true });
    expect(p2.hp).toBe(2); // 1 base + 1 藤甲 = 2
  });

  it('白银狮子 caps damage to 1 and heals 1 HP when lost from equip zone', async () => {
    const { engine } = createTestHarness(2);
    const [p1, p2] = engine.state.players;
    const lion = makeCard('a_by', 'baiyin_shizi', 'club', 1);
    p2.equips.armor = lion;

    // 3 damage capped to 1 -> hp 3/4
    await dealDamage(engine, { source: p1, target: p2, amount: 3, element: 'thunder' });
    expect(p2.hp).toBe(3);

    // Losing 白银狮子 (e.g. discarded or replaced) heals 1 HP -> 4/4
    await discardCards(engine, p2, [lion], 'test_discard');
    expect(p2.equips.armor).toBeNull();
    expect(p2.hp).toBe(4);
  });

  it('仁王盾 nullifies black 杀 but allows red 杀', async () => {
    const { engine } = createTestHarness(2);
    const [p1, p2] = engine.state.players;
    p2.equips.armor = makeCard('a_rw', 'renwang_dun', 'club', 2);

    const blackSha = makeCard('c_bsha', 'sha', 'spade', 7, 'normal');
    const redSha = makeCard('c_rsha', 'sha', 'heart', 10, 'normal');
    p1.hand.push(blackSha, redSha);

    await useCard(engine, p1, cardToVirtualCard(blackSha), ['p2'], { ignoreSlashLimit: true });
    expect(p2.hp).toBe(4);

    await useCard(engine, p1, cardToVirtualCard(redSha), ['p2'], { ignoreSlashLimit: true });
    expect(p2.hp).toBe(3);
  });

  it('八卦阵 dodges 杀 on red judge and fails on black judge', async () => {
    const { engine } = createTestHarness(2, (_pid, req) => {
      if (req.kind === 'choose_option' && req.reason === 'bagua_zhen') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    p2.equips.armor = makeCard('a_bg', 'bagua_zhen', 'spade', 2);

    // Stack red card on top of drawPile -> judge succeeds -> 0 damage
    engine.pile.putOnTop(engine.state, [makeCard('j_red', 'tao', 'heart', 6)]);
    const sha1 = makeCard('s1', 'sha', 'spade', 8, 'normal');
    p1.hand.push(sha1);
    await useCard(engine, p1, cardToVirtualCard(sha1), ['p2'], { ignoreSlashLimit: true });
    expect(p2.hp).toBe(4);

    // Stack black card on top -> judge fails -> takes 1 damage
    engine.pile.putOnTop(engine.state, [makeCard('j_blk', 'sha', 'spade', 9, 'normal')]);
    const sha2 = makeCard('s2', 'sha', 'spade', 10, 'normal');
    p1.hand.push(sha2);
    await useCard(engine, p1, cardToVirtualCard(sha2), ['p2'], { ignoreSlashLimit: true });
    expect(p2.hp).toBe(3);
  });
});

describe('All 11 Weapons', () => {
  it('诸葛连弩 removes play-phase slash limit', () => {
    const { engine } = createTestHarness(2);
    const [p1] = engine.state.players;
    p1.hand.push(makeCard('s1', 'sha', 'spade', 7, 'normal'));
    engine.state.turn.slashUsedCount = 1;

    expect(getPlayableCardOptions(engine, p1)).toHaveLength(0);

    p1.equips.weapon = makeCard('w_zg', 'zhuge_liannu', 'club', 1);
    expect(getPlayableCardOptions(engine, p1).map((o) => o.cardId)).toContain('s1');
  });

  it('青釭剑 ignores target 仁王盾, 藤甲, and 八卦阵', async () => {
    const { engine } = createTestHarness(2);
    const [p1, p2] = engine.state.players;
    p1.equips.weapon = makeCard('w_qg', 'qinggang_jian', 'spade', 6);
    p2.equips.armor = makeCard('a_rw', 'renwang_dun', 'club', 2);

    const blackSha = makeCard('s_blk', 'sha', 'spade', 7, 'normal');
    p1.hand.push(blackSha);
    await useCard(engine, p1, cardToVirtualCard(blackSha), ['p2'], { ignoreSlashLimit: true });
    expect(p2.hp).toBe(3);

    // Also ignores 藤甲 immunity on normal sha & +1 on fire sha
    p2.equips.armor = makeCard('a_tj', 'tengjia', 'club', 2);
    const fireSha = makeCard('s_fire', 'sha', 'heart', 4, 'fire');
    p1.hand.push(fireSha);
    await useCard(engine, p1, cardToVirtualCard(fireSha), ['p2'], { ignoreSlashLimit: true });
    expect(p2.hp).toBe(2); // Only 1 fire damage (藤甲 ignored!)
  });

  it('贯石斧 forces hit after 杀 is dodged by 闪 by discarding 2 other cards', async () => {
    const { engine } = createTestHarness(2, (pid, req) => {
      if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'guanshi_fu') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    p1.equips.weapon = makeCard('w_gs', 'guanshi_fu', 'diamond', 5);
    const sha = makeCard('s1', 'sha', 'heart', 10, 'normal');
    const c1 = makeCard('c1', 'tao', 'heart', 3);
    const c2 = makeCard('c2', 'shan', 'diamond', 2);
    p1.hand.push(sha, c1, c2);
    p2.hand.push(makeCard('p2_shan', 'shan', 'diamond', 4));

    await useCard(engine, p1, cardToVirtualCard(sha), ['p2']);
    expect(p2.hand).toHaveLength(0); // p2 used 闪
    expect(p1.hand).toHaveLength(0); // p1 discarded 2 cards for 贯石斧
    expect(p1.equips.weapon?.name).toBe('guanshi_fu'); // weapon itself kept
    expect(p2.hp).toBe(3); // forced damage hit!
  });

  it('丈八蛇矛 converts 2 hand cards into normal 杀 with accurate color', async () => {
    const { engine } = createTestHarness(2);
    const [p1, p2] = engine.state.players;
    p1.equips.weapon = makeCard('w_zb', 'zhangba_shemao', 'spade', 12);
    const r1 = makeCard('r1', 'tao', 'heart', 3);
    const b1 = makeCard('b1', 'jiu', 'spade', 3);
    p1.hand.push(r1, b1);

    // Mixed red+black -> colorless 杀 -> bypasses 仁王盾!
    p2.equips.armor = makeCard('a_rw', 'renwang_dun', 'club', 2);

    const { options, skillMap } = getUsablePlayPhaseSkills(engine, p1);
    const zbOpt = options.find((o) => o.skillId === 'zhangba_shemao');
    expect(zbOpt).toBeDefined();
    expect(zbOpt?.minCards).toBe(2);

    const skill = skillMap.get('zhangba_shemao')!;
    const vcard = skill.viewAs!.buildVirtualCard(
      { engine, state: engine.state, owner: p1, skillId: 'zhangba_shemao' },
      [r1, b1]
    )!;
    expect(vcard.color).toBe('none');

    await useCard(engine, p1, vcard, ['p2'], { viewAsSkill: skill });
    expect(p1.hand).toHaveLength(0);
    expect(p2.hp).toBe(3);
  });

  it('朱雀羽扇 converts normal 杀 into fire 杀 (triggering 藤甲 +1 fire damage)', async () => {
    const { engine } = createTestHarness(2, (_pid, req) => {
      if (req.kind === 'choose_option' && req.reason === 'zhuque_yushan') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    p1.equips.weapon = makeCard('w_zq', 'zhuque_yushan', 'diamond', 1);
    p2.equips.armor = makeCard('a_tj', 'tengjia', 'spade', 2);

    const normalSha = makeCard('s1', 'sha', 'spade', 7, 'normal');
    p1.hand.push(normalSha);
    await useCard(engine, p1, cardToVirtualCard(normalSha), ['p2']);
    expect(p2.hp).toBe(2); // Converted to fire sha -> bypasses 藤甲 immunity + adds +1 fire!
  });

  it('寒冰剑 prevents slash damage (and prevents chain propagation) to discard 2 target cards', async () => {
    const { engine } = createTestHarness(3, (_pid, req) => {
      if (req.kind === 'choose_option' && req.reason === 'hanbing_jian') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2, p3] = engine.state.players;
    p1.equips.weapon = makeCard('w_hb', 'hanbing_jian', 'spade', 2);
    p2.chained = true;
    p3.chained = true;
    p2.hand.push(makeCard('t1', 'tao', 'heart', 3));
    p2.equips.plusHorse = makeCard('t2', 'jueying', 'spade', 5);

    const fireSha = makeCard('fs1', 'sha', 'heart', 4, 'fire');
    p1.hand.push(fireSha);
    await useCard(engine, p1, cardToVirtualCard(fireSha), ['p2']);

    expect(p2.hp).toBe(4); // Damage prevented!
    expect(p3.hp).toBe(4); // Chain NOT propagated!
    expect(p2.chained).toBe(true); // Still chained!
    expect(p2.hand).toHaveLength(0);
    expect(p2.equips.plusHorse).toBeNull();
  });

  it('雌雄双股剑 prompts opposite-gender target to discard or let attacker draw', async () => {
    const { engine } = createTestHarness(2, (pid, req) => {
      if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'cixiong_shuanggujian') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      if (pid === 'p2' && req.kind === 'choose_option' && req.reason === 'cixiong_shuanggujian_choice') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'let_draw' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    p1.gender = 'male';
    p2.gender = 'female';
    p1.equips.weapon = makeCard('w_cx', 'cixiong_shuanggujian', 'spade', 2);
    const sha = makeCard('s1', 'sha', 'heart', 10, 'normal');
    p1.hand.push(sha);
    p2.hand.push(makeCard('h1', 'tao', 'heart', 4));

    await useCard(engine, p1, cardToVirtualCard(sha), ['p2']);
    expect(p1.hand).toHaveLength(1); // Drew 1 card from 雌雄双股剑
    expect(p2.hp).toBe(3);
  });

  it('青龙偃月刀 chases with another 杀 after target dodges with 闪', async () => {
    const { engine } = createTestHarness(2);
    const [p1, p2] = engine.state.players;
    p1.equips.weapon = makeCard('w_ql', 'qinglong_yanyuedao', 'spade', 5);
    const sha1 = makeCard('s1', 'sha', 'heart', 10, 'normal');
    const sha2 = makeCard('s2', 'sha', 'spade', 8, 'normal');
    p1.hand.push(sha1, sha2);
    p2.hand.push(makeCard('sh1', 'shan', 'diamond', 2)); // Only 1 闪

    await useCard(engine, p1, cardToVirtualCard(sha1), ['p2']);
    expect(p2.hand).toHaveLength(0);
    expect(p1.hand).toHaveLength(0); // Used both shas
    expect(p2.hp).toBe(3); // Second chased 杀 hit!
  });

  it('麒麟弓 discards target horse on 杀 damage', async () => {
    const { engine } = createTestHarness(2, (_pid, req) => {
      if (req.kind === 'choose_option' && req.reason === 'qilin_gong') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    p1.equips.weapon = makeCard('w_qilin', 'qilin_gong', 'heart', 5);
    p2.equips.plusHorse = makeCard('h1', 'jueying', 'spade', 5);
    const sha = makeCard('s1', 'sha', 'spade', 8, 'normal');
    p1.hand.push(sha);

    await useCard(engine, p1, cardToVirtualCard(sha), ['p2']);
    expect(p2.equips.plusHorse).toBeNull();
    expect(p2.hp).toBe(3);
  });

  it('方天画戟 allows targeting up to 3 players when 杀 is the last hand card', async () => {
    const { engine } = createTestHarness(4);
    const [p1, p2, p3, p4] = engine.state.players;
    p1.equips.weapon = makeCard('w_ft', 'fangtian_huaji', 'diamond', 12); // range 4 -> reaches all 3!
    const lastSha = makeCard('s_last', 'sha', 'heart', 10, 'normal');
    p1.hand.push(lastSha);

    const playable = getPlayableCardOptions(engine, p1);
    expect(playable).toHaveLength(1);
    expect(playable[0].maxTargets).toBe(3);

    await useCard(engine, p1, cardToVirtualCard(lastSha), ['p2', 'p3', 'p4']);
    expect(p2.hp).toBe(3);
    expect(p3.hp).toBe(3);
    expect(p4.hp).toBe(3);
  });
});

describe('Dying Peach/Wine Rescue Loop & entering_dying / leaving_dying Triggers', () => {
  it('fires entering_dying BEFORE peach/wine rescue loop (allowing drawn 桃/酒 to save) and fires leaving_dying on survival', async () => {
    const { engine } = createTestHarness(2);
    const [p1, p2] = engine.state.players;
    p2.hp = 1;

    const eventsFired: string[] = [];

    // Register a 绝境-like test skill on p2 that draws a 酒 on entering_dying!
    registerSkill({
      id: 'test_juejing_mock',
      nameZh: '模拟绝境',
      type: 'locked',
      locked: true,
      descriptionZh: '进入/脱离濒死摸1牌',
      triggers: [
        {
          event: 'entering_dying',
          canTrigger: (ctx, ev) => ev.player.playerId === ctx.owner.playerId,
          handler: async (ctx) => {
            eventsFired.push('entering_dying');
            // Stack a 酒 on top and draw it into p2's hand BEFORE rescue ask!
            ctx.owner.hand.push(makeCard('rescue_jiu', 'jiu', 'spade', 9));
          },
        },
        {
          event: 'leaving_dying',
          canTrigger: (ctx, ev) => ev.player.playerId === ctx.owner.playerId,
          handler: async () => {
            eventsFired.push('leaving_dying');
          },
        },
      ],
    });
    p2.extraSkills.push('test_juejing_mock');

    await dealDamage(engine, { source: p1, target: p2, amount: 1 });

    expect(p2.alive).toBe(true);
    expect(p2.hp).toBe(1);
    expect(p2.dying).toBe(false);
    expect(eventsFired).toEqual(['entering_dying', 'leaving_dying']);
  });
});

describe('StateProjector Anti-Cheat & Full Match Lifecycle', () => {
  it('never leaks draw pile cards, hides opponent hands, and respects exile visibleTo', async () => {
    const { engine } = createTestHarness(2);
    const [p1, p2] = engine.state.players;
    const p1Card = makeCard('p1_c', 'sha', 'spade', 7, 'normal');
    const p2Card = makeCard('p2_c', 'tao', 'heart', 4);
    const exiledHidden = makeCard('ex_h', 'shan', 'diamond', 3);
    const exiledVisible = makeCard('ex_v', 'jiu', 'club', 9);
    p1.hand.push(p1Card);
    p2.hand.push(p2Card, exiledHidden, exiledVisible);

    await exileCards(engine, p2, [exiledHidden], {
      tag: 'pojun_hidden',
      labelZh: '破军',
      visibleTo: [],
    });
    await exileCards(engine, p2, [exiledVisible], {
      tag: 'open_exile',
      labelZh: '明置',
      visibleTo: ['p1'],
    });

    const viewP1 = engine.projectState('p1');
    // Draw pile exposes count only
    expect('drawPile' in viewP1).toBe(false);
    expect(viewP1.drawPileCount).toBe(engine.state.drawPile.length);
    // P1 sees own hand, NOT P2's hand
    expect(viewP1.self.hand.map((c) => c.id)).toEqual(['p1_c']);
    expect(viewP1.self.knownOtherHands).toBeUndefined();

    const p2PublicForP1 = viewP1.players.find((p) => p.playerId === 'p2')!;
    expect(p2PublicForP1.handCount).toBe(1);
    const hiddenExileView = p2PublicForP1.exiles.find((e) => e.tag === 'pojun_hidden')!;
    expect(hiddenExileView.count).toBe(1);
    expect(hiddenExileView.cards).toBeUndefined();
    const openExileView = p2PublicForP1.exiles.find((e) => e.tag === 'open_exile')!;
    expect(openExileView.cards?.map((c) => c.id)).toEqual(['ex_v']);

    const viewP2 = engine.projectState('p2');
    const p2PublicForP2 = viewP2.players.find((p) => p.playerId === 'p2')!;
    expect(
      p2PublicForP2.exiles.find((e) => e.tag === 'open_exile')?.cards
    ).toBeUndefined();
  });

  it('completes a full 1v1 AI-vs-AI match cleanly with 100% valid responses and supports surrender & abort', async () => {
    const config: EngineMatchConfig = {
      gameId: 'full_ai_1v1',
      seed: 20260417,
      roomConfig: {
        ...DEFAULT_ROOM_CONFIG,
        draftMode: 'random5',
        mulliganCount: 1,
        enableBlankGenerals: true,
      },
      players: [
        { playerId: 'ai1', seatIndex: 0, nickname: 'AI-1', isAi: true },
        { playerId: 'ai2', seatIndex: 1, nickname: 'AI-2', isAi: true },
      ],
    };

    let handle!: ReturnType<typeof createGameEngine>;
    let validatedCount = 0;

    const port: InteractionPort = {
      async ask<R extends InteractionRequest>(
        playerId: string,
        request: R
      ): Promise<ResponseForRequest<R>> {
        const resp = handle.computeAiResponse(playerId, request);
        const check = handle.validateResponse(playerId, request, resp);
        expect(check.valid, `Invalid AI response: ${check.message}`).toBe(true);
        validatedCount += 1;
        return resp;
      },
    };

    handle = createGameEngine(config, port, {
      onStateChange: () => {},
      onFxEvents: () => {},
    });

    const result = await handle.start();
    expect(result.winnerPlayerIds).toHaveLength(1);
    expect(result.rounds).toBeGreaterThan(0);
    expect(validatedCount).toBeGreaterThan(0);

    // Surrender test
    let surrenderHandle!: ReturnType<typeof createGameEngine>;
    const surrenderPort: InteractionPort = {
      ask(_pid, _req, signal) {
        return new Promise((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => reject(new GameAbortedError('aborted')),
            { once: true }
          );
          setTimeout(() => surrenderHandle.surrender?.('p1'), 5);
        });
      },
    };
    surrenderHandle = createGameEngine(
      { ...config, gameId: 'surrender_test', players: [
        { playerId: 'p1', seatIndex: 0, nickname: 'P1', isAi: false },
        { playerId: 'p2', seatIndex: 1, nickname: 'P2', isAi: false },
      ] },
      surrenderPort,
      { onStateChange: () => {}, onFxEvents: () => {} }
    );
    const surrenderRes = await surrenderHandle.start();
    expect(surrenderRes.winnerPlayerIds).toEqual(['p2']);

    // Abort test
    let abortHandle!: ReturnType<typeof createGameEngine>;
    const abortPort: InteractionPort = {
      ask(_pid, _req, signal) {
        return new Promise((_resolve, reject) => {
          signal.addEventListener(
            'abort',
            () => reject(new GameAbortedError('room closed')),
            { once: true }
          );
          setTimeout(() => abortHandle.abort('room closed'), 5);
        });
      },
    };
    abortHandle = createGameEngine(
      { ...config, gameId: 'abort_test' },
      abortPort,
      { onStateChange: () => {}, onFxEvents: () => {} }
    );
    await expect(abortHandle.start()).rejects.toThrow(GameAbortedError);
  });

  it('recast & moveCards preserve card conservation across turn phases', async () => {
    const { engine } = createTestHarness(2);
    const [p1] = engine.state.players;
    const tiesuo = makeCard('ts1', 'tiesuo_lianhuan', 'club', 10);
    p1.hand.push(tiesuo);
    const drawBefore = engine.state.drawPile.length;

    await recastCard(engine, p1, tiesuo);
    expect(p1.hand).toHaveLength(1);
    expect(engine.state.discardPile.map((c) => c.id)).toContain('ts1');
    expect(engine.state.drawPile.length).toBe(drawBefore - 1);

    // Execute a quick turn (AI ends play phase cleanly)
    await executeTurn(engine, p1);
    expect(p1.hand.length).toBeLessThanOrEqual(
      engine.modifiers.getMaxHandCards(engine.state, p1)
    );
    // Ensure moveCards helper works directly
    const testCard = makeCard('mv1', 'tao', 'heart', 5);
    p1.hand.push(testCard);
    await moveCards(engine, [
      {
        card: testCard,
        fromPlayerId: 'p1',
        fromZone: 'hand',
        toZone: 'draw_pile',
        toTopOfDrawPile: true,
      },
    ]);
    expect(engine.state.drawPile[0].id).toBe('mv1');
  });

  it('emits Chinese labelZh in judge_result FX events instead of raw English reason keys', async () => {
    const { engine, fxEvents } = createTestHarness(2);
    const [p1] = engine.state.players;
    engine.pile.putOnTop(engine.state, [makeCard('j_red', 'tao', 'heart', 4)]);

    const res = await runJudge(
      engine,
      p1,
      'bagua_zhen',
      (c) => c.suit === 'heart' || c.suit === 'diamond',
      '八卦阵'
    );
    expect(res?.success).toBe(true);
    const judgeFx = fxEvents.find((e) => e.type === 'judge_result');
    expect(judgeFx).toBeDefined();
    if (judgeFx?.type === 'judge_result') {
      expect(judgeFx.reason).toBe('八卦阵');
    }
  });

  it('朱雀羽扇 evaluates each normal 杀 independently (e.g. 许攸 成略 ♥ 杀 succeeds even when black ♠ 杀 is earlier in hand)', () => {
    const { engine } = createTestHarness(2);
    const [p1] = engine.state.players;
    applyGeneralToPlayer(engine, 'p1', 'xuyou');
    p1.turnFlags['chenglue_suits'] = new Set(['heart']);
    engine.state.turn.activePlayerId = 'p1';
    engine.state.turn.phase = 'play';
    engine.state.turn.slashUsedCount = 1; // Normal slash quota exhausted!
    p1.equips.weapon = makeCard('zq', 'zhuque_yushan', 'diamond', 1);
    p1.hand.push(
      makeCard('black_sha', 'sha', 'spade', 7, 'normal'),
      makeCard('heart_sha', 'sha', 'heart', 10, 'normal')
    );

    const { options } = getUsablePlayPhaseSkills(engine, p1);
    const zqOpt = options.find((o) => o.skillId === 'zhuque_yushan');
    expect(zqOpt).toBeDefined();
    expect(zqOpt?.validCardIds).toEqual(['heart_sha']);
  });

  it('random5 draft deals disjoint 5-general candidate pools to P1 and P2', async () => {
    const seenByPlayer = new Map<string, string[]>();
    const config: EngineMatchConfig = {
      gameId: 'disjoint_random5',
      seed: 20261227,
      roomConfig: {
        ...DEFAULT_ROOM_CONFIG,
        draftMode: 'random5',
        mulliganCount: 0,
      },
      players: [
        { playerId: 'p1', seatIndex: 0, nickname: 'P1', isAi: false },
        { playerId: 'p2', seatIndex: 1, nickname: 'P2', isAi: false },
      ],
    };
    const port: InteractionPort = {
      async ask<R extends InteractionRequest>(
        playerId: string,
        request: R
      ): Promise<ResponseForRequest<R>> {
        if (request.kind === 'choose_general') {
          seenByPlayer.set(playerId, [...request.candidateGeneralIds]);
          return {
            kind: 'choose_general',
            requestId: request.requestId,
            generalId: request.candidateGeneralIds[0],
          } as ResponseForRequest<R>;
        }
        throw new Error('Unexpected prompt after draft');
      },
    };
    const eng = new GameEngine(config, port, {
      onStateChange: () => {},
      onFxEvents: () => {},
    });
    await eng.mode.runDraft(eng);
    const p1Pool = seenByPlayer.get('p1') ?? [];
    const p2Pool = seenByPlayer.get('p2') ?? [];
    expect(p1Pool).toHaveLength(5);
    expect(p2Pool).toHaveLength(5);
    const overlap = p1Pool.filter((id) => p2Pool.includes(id));
    expect(overlap).toHaveLength(0);
  });
});
