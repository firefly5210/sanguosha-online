import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROOM_CONFIG,
  type CardInstance,
  type CardName,
  type DamageElement,
  type EngineMatchConfig,
  type InteractionPort,
  type InteractionRequest,
  type Rank,
  type ResponseForRequest,
  type Suit,
} from '@sgs/shared';
import {
  GameEngine,
  cardToVirtualCard,
  createCardInstance,
  createJunzhengDeck,
  drawCards,
  executeTurn,
  moveCards,
  recastCard,
  registerSkill,
  useCard,
} from '../index.js';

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

function createTrickHarness(
  playerCount = 2,
  scriptHandler?: ScriptHandler
): {
  engine: GameEngine;
  prompts: { playerId: string; request: InteractionRequest }[];
} {
  const prompts: { playerId: string; request: InteractionRequest }[] = [];

  const players = Array.from({ length: playerCount }, (_, idx) => ({
    playerId: `p${idx + 1}`,
    seatIndex: idx,
    nickname: `Player${idx + 1}`,
    isAi: false,
  }));

  const config: EngineMatchConfig = {
    gameId: 'test_tricks',
    seed: 99,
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
        const res = scriptHandler(playerId, request);
        if (res !== undefined) {
          return res as ResponseForRequest<R>;
        }
      }
      return engineRef.computeAiResponse(playerId, request);
    },
  };

  engineRef = new GameEngine(config, port, {
    onStateChange: () => {},
    onFxEvents: () => {},
  });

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

  return { engine: engineRef, prompts };
}

describe('Nullification (无懈可击) Chains & Anti-Peek Prompts', () => {
  it('still prompts non-source human players with empty 无懈可击 to avoid leaking hand info, while skipping source and AI seats', async () => {
    const { engine, prompts } = createTrickHarness(3);
    const [p1, , p3] = engine.state.players;
    p3.isAi = true; // AI seat fast-skips when holding no 无懈可击
    const wuzhong = makeCard('wz1', 'wuzhong_shengyou', 'heart', 7);
    p1.hand.push(wuzhong);

    await useCard(engine, p1, cardToVirtualCard(wuzhong), []);

    expect(p1.hand).toHaveLength(2);
    const nullPrompts = prompts.filter(
      (p) => p.request.kind === 'use_or_play_card' && p.request.reason === 'nullification'
    );
    expect(nullPrompts.map((p) => p.playerId)).toEqual(['p2']);
  });

  it('still prompts human targets lacking 闪 or 杀 to hide empty hands, while fast-skipping 青龙偃月刀 follow-up', async () => {
    const { engine, prompts } = createTrickHarness(2);
    const [p1, p2] = engine.state.players;

    // 1) Slash against human p2 with ZERO 闪 -> still prompts p2!
    const sha = makeCard('sha_bluff', 'sha', 'spade', 7, 'normal');
    p1.hand.push(sha);
    await useCard(engine, p1, cardToVirtualCard(sha), ['p2']);
    expect(p2.hp).toBe(3);
    expect(
      prompts.some(
        (p) =>
          p.playerId === 'p2' &&
          p.request.kind === 'use_or_play_card' &&
          p.request.reason === 'shan' &&
          p.request.validCardIds.length === 0
      )
    ).toBe(true);

    // 2) 南蛮入侵 against human p2 with ZERO 杀 -> still prompts p2!
    prompts.length = 0;
    const nm = makeCard('nm_bluff', 'nanman_ruqin', 'spade', 7);
    p1.hand.push(nm);
    await useCard(engine, p1, cardToVirtualCard(nm), []);
    expect(p2.hp).toBe(2);
    expect(
      prompts.some(
        (p) =>
          p.playerId === 'p2' &&
          p.request.kind === 'use_or_play_card' &&
          p.request.reason === 'sha' &&
          p.request.validCardIds.length === 0
      )
    ).toBe(true);

    // 3) 青龙偃月刀 follow-up when attacker p1 has ZERO extra 杀 -> still fast-skips!
    prompts.length = 0;
    p1.equips.weapon = makeCard('ql_test', 'qinglong_yanyuedao', 'spade', 5);
    const sha2 = makeCard('sha_ql', 'sha', 'heart', 7, 'normal');
    p1.hand.push(sha2);
    p2.hand.push(makeCard('shan_ql', 'shan', 'diamond', 2));
    await useCard(engine, p1, cardToVirtualCard(sha2), ['p2']);
    expect(
      prompts.some(
        (p) =>
          p.playerId === 'p1' &&
          p.request.kind === 'use_or_play_card' &&
          p.request.reason === 'sha'
      )
    ).toBe(false);
  });

  it('supports depth-1 nullification (cancels 无中生有)', async () => {
    const { engine, prompts } = createTrickHarness(2, (pid, req) => {
      if (pid === 'p2' && req.kind === 'use_or_play_card' && req.reason === 'nullification') {
        return {
          kind: 'use_or_play_card',
          requestId: req.requestId,
          cardId: req.validCardIds[0],
        };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    const wuzhong = makeCard('wz1', 'wuzhong_shengyou', 'heart', 8);
    p1.hand.push(wuzhong);
    p2.hand.push(makeCard('wx1', 'wuxie_keji', 'spade', 11));

    await useCard(engine, p1, cardToVirtualCard(wuzhong), []);

    expect(p1.hand).toHaveLength(0); // Nullified! Drew 0 cards
    expect(p2.hand).toHaveLength(0); // Spent 无懈可击
    expect(prompts.some((p) => p.request.kind === 'use_or_play_card')).toBe(true);
  });

  it('supports nested depth-2 (反无懈 -> trick resolves) and depth-3 (反反无懈 -> trick cancelled)', async () => {
    // Depth-2: p2 nullifies p1's 无中生有 -> p1 counter-nullifies p2's 无懈 -> p1 draws 2!
    {
      const { engine } = createTrickHarness(2, (_pid, req) => {
        if (req.kind === 'use_or_play_card' && req.reason === 'nullification') {
          // Both players always play 无懈 when asked
          if (req.validCardIds.length > 0) {
            // Avoid self-nullifying own initial 无中生有!
            if (req.playerId === 'p1' && req.context?.cardName === 'wuzhong_shengyou') {
              return { kind: 'use_or_play_card', requestId: req.requestId, cancelled: true };
            }
            return {
              kind: 'use_or_play_card',
              requestId: req.requestId,
              cardId: req.validCardIds[0],
            };
          }
        }
        return undefined;
      });
      const [p1, p2] = engine.state.players;
      const wz = makeCard('wz_d2', 'wuzhong_shengyou', 'heart', 9);
      p1.hand.push(wz, makeCard('wx_p1', 'wuxie_keji', 'heart', 1));
      p2.hand.push(makeCard('wx_p2', 'wuxie_keji', 'spade', 11));

      await useCard(engine, p1, cardToVirtualCard(wz), []);
      expect(p1.hand).toHaveLength(2); // Counter-nullified -> 无中生有 resolved!
      expect(p2.hand).toHaveLength(0);
    }

    // Depth-3: p2 plays 无懈#1 -> p1 counter-nullifies with 无懈#2 -> p2 counter-counter-nullifies with 无懈#3 -> 无中生有 cancelled!
    {
      const { engine } = createTrickHarness(2, (_pid, req) => {
        if (req.kind === 'use_or_play_card' && req.reason === 'nullification') {
          if (req.playerId === 'p1' && req.context?.cardName === 'wuzhong_shengyou') {
            return { kind: 'use_or_play_card', requestId: req.requestId, cancelled: true };
          }
          if (req.validCardIds.length > 0) {
            return {
              kind: 'use_or_play_card',
              requestId: req.requestId,
              cardId: req.validCardIds[0],
            };
          }
        }
        return undefined;
      });
      const [p1, p2] = engine.state.players;
      const wz = makeCard('wz_d3', 'wuzhong_shengyou', 'heart', 11);
      p1.hand.push(wz, makeCard('wx_p1', 'wuxie_keji', 'heart', 1));
      p2.hand.push(
        makeCard('wx_p2_1', 'wuxie_keji', 'spade', 11),
        makeCard('wx_p2_2', 'wuxie_keji', 'club', 12)
      );

      await useCard(engine, p1, cardToVirtualCard(wz), []);
      expect(p1.hand).toHaveLength(0); // Cancelled!
      expect(p2.hand).toHaveLength(0); // Spent both 无懈可击
    }
  });

  it('detects ViewAs 无懈可击 skills (e.g. 龙魂黑桃) inside askNullification', async () => {
    registerSkill({
      id: 'test_spade_wuxie',
      nameZh: '黑桃化无懈',
      type: 'viewAs',
      descriptionZh: '将一张黑桃牌当无懈可击使用',
      viewAs: {
        getResponseOptions: (ctx, reqCtx) => {
          if (!reqCtx.requiredCardNames?.includes('wuxie_keji')) return [];
          const spades = ctx.owner.hand.filter((c) => c.suit === 'spade');
          if (spades.length === 0) return [];
          return [
            {
              skillId: 'test_spade_wuxie',
              labelZh: '黑桃化无懈',
              mode: 'viewAs',
              minCards: 1,
              maxCards: 1,
              validCardIds: spades.map((c) => c.id),
              minTargets: 0,
              maxTargets: 0,
              validTargetIds: [],
              viewAsCardName: 'wuxie_keji',
            },
          ];
        },
        buildVirtualCard: (_ctx, cards) =>
          cards.length === 1
            ? {
                name: 'wuxie_keji',
                suit: cards[0].suit,
                color: 'black',
                rank: cards[0].rank,
                sourceCards: [...cards],
                skillId: 'test_spade_wuxie',
              }
            : null,
      },
    });

    const { engine } = createTrickHarness(2, (pid, req) => {
      if (pid === 'p2' && req.kind === 'use_or_play_card' && req.reason === 'nullification') {
        const opt = req.usableViewAsSkills.find((s) => s.skillId === 'test_spade_wuxie');
        if (opt) {
          return {
            kind: 'use_or_play_card',
            requestId: req.requestId,
            skillId: opt.skillId,
            selectedCardIds: [opt.validCardIds[0]],
            viewAsCardName: 'wuxie_keji',
          };
        }
      }
      return undefined;
    });

    const [p1, p2] = engine.state.players;
    p2.extraSkills.push('test_spade_wuxie');
    const wz = makeCard('wz_va', 'wuzhong_shengyou', 'heart', 7);
    p1.hand.push(wz);
    p2.hand.push(makeCard('spade_sha', 'sha', 'spade', 7, 'normal'));

    await useCard(engine, p1, cardToVirtualCard(wz), []);
    expect(p1.hand).toHaveLength(0); // Cancelled by ViewAs 无懈!
    expect(p2.hand).toHaveLength(0);
  });
});

describe('Delayed Tricks & Judge Pipeline (乐不思蜀, 兵粮寸断, 闪电, 改判, 天妒)', () => {
  it('乐不思蜀 skips play phase on non-heart, and judge_modify (鬼才) + after_judge (天妒) work seamlessly', async () => {
    const { engine } = createTrickHarness(2);
    const [p1, p2] = engine.state.players;

    // Place 乐不思蜀 on p1
    p1.judgeZone.push({
      card: makeCard('lb1', 'lebu_sishu', 'spade', 6),
      asName: 'lebu_sishu',
      sourcePlayerId: 'p2',
    });

    // Stack spade on top -> non-heart -> skips play phase!
    engine.pile.putOnTop(engine.state, [makeCard('j_spade', 'sha', 'spade', 8, 'normal')]);

    let enteredPlayPhase = false;
    engine.events.on('phase_start', 'test_check_play', async (_eng, ev) => {
      if (ev.player.playerId === 'p1' && ev.phase === 'play') {
        enteredPlayPhase = true;
      }
    });

    await executeTurn(engine, p1);
    expect(enteredPlayPhase).toBe(false);
    expect(p1.judgeZone).toHaveLength(0);

    // Now test judge_modify (鬼才) turning a spade into a heart + after_judge (天妒) obtaining the judge card!
    const heartReplace = makeCard('gc_heart', 'tao', 'heart', 6);
    p2.hand.push(heartReplace);
    p1.judgeZone.push({
      card: makeCard('lb2', 'lebu_sishu', 'club', 6),
      asName: 'lebu_sishu',
      sourcePlayerId: 'p2',
    });
    engine.pile.putOnTop(engine.state, [makeCard('j_club', 'sha', 'club', 5, 'normal')]);

    engine.events.on('judge_modify', 'mock_guicai', async (eng, ev) => {
      // Discard old judge card and substitute p2's heart card into processing
      await moveCards(
        eng,
        [
          {
            card: ev.card,
            fromZone: 'processing',
            toZone: 'discard_pile',
          },
          {
            card: heartReplace,
            fromPlayerId: 'p2',
            fromZone: 'hand',
            toZone: 'processing',
          },
        ],
        { skipEvent: true }
      );
      ev.card = heartReplace;
      ev.modifiedBy = p2;
    });

    engine.events.on('after_judge', 'mock_tiandu', async (eng, ev) => {
      if (ev.player.playerId === 'p1') {
        await moveCards(eng, [
          {
            card: ev.card,
            fromZone: 'processing',
            toPlayerId: 'p1',
            toZone: 'hand',
          },
        ]);
      }
    });

    enteredPlayPhase = false;
    await executeTurn(engine, p1);
    expect(enteredPlayPhase).toBe(true); // Heart judge -> NOT skipped!
    expect(p1.hand.some((c) => c.id === 'gc_heart')).toBe(true); // 天妒 obtained modified judge card!
  });

  it('兵粮寸断 skips draw phase on non-club and allows draw on club', async () => {
    const { engine } = createTrickHarness(2);
    const [p1] = engine.state.players;

    p1.judgeZone.push({
      card: makeCard('bl1', 'bingliang_cunduan', 'spade', 10),
      asName: 'bingliang_cunduan',
      sourcePlayerId: 'p2',
    });
    engine.pile.putOnTop(engine.state, [makeCard('j_dia', 'shan', 'diamond', 5)]);

    await executeTurn(engine, p1);
    expect(p1.hand).toHaveLength(0); // Draw phase skipped!

    p1.judgeZone.push({
      card: makeCard('bl2', 'bingliang_cunduan', 'club', 4),
      asName: 'bingliang_cunduan',
      sourcePlayerId: 'p2',
    });
    engine.pile.putOnTop(engine.state, [makeCard('j_clb', 'sha', 'club', 9, 'normal')]);
    // Keep draw cards safe (put non-playable shans so AI keeps them)
    engine.pile.putOnTop(engine.state, [
      makeCard('j_clb_top', 'sha', 'club', 9, 'normal'),
      makeCard('d1', 'shan', 'diamond', 2),
      makeCard('d2', 'shan', 'diamond', 3),
    ]);

    await executeTurn(engine, p1);
    expect(p1.hand).toHaveLength(2); // Club judge -> drew 2 cards!
  });

  it('闪电 deals 3 thunder damage (propagating via iron chain) on spade 2~9, and passes to next player otherwise', async () => {
    const { engine } = createTrickHarness(2);
    const [p1, p2] = engine.state.players;

    // Pass case: heart Q -> passes to p2!
    const sd1 = makeCard('sd1', 'shandian', 'spade', 1);
    p1.judgeZone.push({ card: sd1, asName: 'shandian' });
    engine.pile.putOnTop(engine.state, [makeCard('j_miss', 'tao', 'heart', 12)]);

    await executeTurn(engine, p1);
    expect(p1.hp).toBe(4);
    expect(p1.judgeZone).toHaveLength(0);
    expect(p2.judgeZone.map((j) => j.card.id)).toEqual(['sd1']);

    // Hit case: spade 5 on p2 while p1 & p2 are BOTH chained -> both take 3 thunder damage!
    p1.chained = true;
    p2.chained = true;
    p1.hand = [];
    p2.hand = [];
    engine.pile.putOnTop(engine.state, [
      makeCard('j_hit', 'sha', 'spade', 5, 'thunder'),
      makeCard('pad1', 'shan', 'diamond', 2),
      makeCard('pad2', 'shan', 'diamond', 3),
    ]);

    await executeTurn(engine, p2);
    expect(p2.hp).toBe(1); // 4 - 3
    expect(p1.hp).toBe(1); // 4 - 3 via iron chain propagation!
    expect(p2.judgeZone).toHaveLength(0);
    expect(p1.chained).toBe(false);
    expect(p2.chained).toBe(false);
  });
});

describe('Normal Tricks: 五谷丰登, 火攻, 借刀杀人, 铁索连环, 决斗, 拆顺, 寸目底摸', () => {
  it('五谷丰登 deals N revealed cards clockwise and discards leftover if someone is nullified', async () => {
    const { engine } = createTrickHarness(2, (pid, req) => {
      if (
        pid === 'p1' &&
        req.kind === 'use_or_play_card' &&
        req.reason === 'nullification' &&
        req.context?.targetPlayerId === 'p2'
      ) {
        return {
          kind: 'use_or_play_card',
          requestId: req.requestId,
          cardId: req.validCardIds[0],
        };
      }
      if (req.kind === 'use_or_play_card' && req.reason === 'nullification') {
        return { kind: 'use_or_play_card', requestId: req.requestId, cancelled: true };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    const wugu = makeCard('wg1', 'wugu_fengdeng', 'heart', 3);
    const wx = makeCard('wx_wg', 'wuxie_keji', 'spade', 11);
    p1.hand.push(wugu, wx);

    engine.pile.putOnTop(engine.state, [
      makeCard('wg_top1', 'tao', 'heart', 4),
      makeCard('wg_top2', 'jiu', 'spade', 3),
    ]);

    await useCard(engine, p1, cardToVirtualCard(wugu), []);
    expect(p1.hand.map((c) => c.id)).toEqual(['wg_top1']);
    expect(p2.hand).toHaveLength(0); // Nullified!
    expect(engine.state.discardPile.some((c) => c.id === 'wg_top2')).toBe(true); // Leftover cleaned up
  });

  it('火攻 shows target card and deals 1 fire damage when user discards matching suit', async () => {
    const { engine } = createTrickHarness(2);
    const [p1, p2] = engine.state.players;
    const hg = makeCard('hg1', 'huogong', 'heart', 2);
    const matchHeart = makeCard('h_disc', 'tao', 'heart', 6);
    p1.hand.push(hg, matchHeart);
    p2.hand.push(makeCard('p2_h', 'shan', 'heart', 2));
    p2.equips.armor = makeCard('a_tj', 'tengjia', 'club', 2); // +1 fire damage!

    await useCard(engine, p1, cardToVirtualCard(hg), ['p2']);
    expect(p1.hand).toHaveLength(0);
    expect(p2.hp).toBe(2); // 1 fire + 1 藤甲 = 2
  });

  it('借刀杀人 forces target to slash specified victim OR surrender weapon to user', async () => {
    // Case A: victim declines to slash -> loses weapon to user
    {
      const { engine } = createTrickHarness(2);
      const [p1, p2] = engine.state.players;
      const jd = makeCard('jd1', 'jiedao_sharen', 'club', 12);
      const w = makeCard('p2_w', 'qinggang_jian', 'spade', 6);
      p1.hand.push(jd);
      p2.equips.weapon = w;
      // p2 has no 杀

      await useCard(engine, p1, cardToVirtualCard(jd), ['p2']);
      expect(p2.equips.weapon).toBeNull();
      expect(p1.hand.map((c) => c.id)).toEqual(['p2_w']);
    }

    // Case B: victim has 杀 and uses it on p1 -> keeps weapon, p1 takes 1 damage
    {
      const { engine } = createTrickHarness(2);
      const [p1, p2] = engine.state.players;
      const jd = makeCard('jd2', 'jiedao_sharen', 'club', 13);
      const w = makeCard('p2_w2', 'qinggang_jian', 'spade', 6);
      p1.hand.push(jd);
      p2.equips.weapon = w;
      p2.hand.push(makeCard('p2_sha', 'sha', 'heart', 10, 'normal'));

      await useCard(engine, p1, cardToVirtualCard(jd), ['p2']);
      expect(p2.equips.weapon?.id).toBe('p2_w2');
      expect(p1.hp).toBe(3);
    }
  });

  it('铁索连环 supports both targeting (chaining/unchaining) and recasting (no nullification)', async () => {
    const { engine, prompts } = createTrickHarness(2);
    const [p1, p2] = engine.state.players;

    // Target both p1 & p2
    const ts1 = makeCard('ts_use', 'tiesuo_lianhuan', 'spade', 11);
    p1.hand.push(ts1);
    await useCard(engine, p1, cardToVirtualCard(ts1), ['p1', 'p2']);
    expect(p1.chained).toBe(true);
    expect(p2.chained).toBe(true);

    // Recast even if p2 holds 无懈可击 -> CANNOT be nullified!
    p2.hand.push(makeCard('p2_wx', 'wuxie_keji', 'heart', 1));
    const ts2 = makeCard('ts_recast', 'tiesuo_lianhuan', 'club', 11);
    p1.hand.push(ts2);
    prompts.length = 0;
    await recastCard(engine, p1, ts2);
    expect(p1.hand).toHaveLength(1);
    expect(prompts).toHaveLength(0);
  });

  it('supports drawFromBottom modifier (许攸 寸目) cleanly via drawCards', async () => {
    registerSkill({
      id: 'test_cunmu_mock',
      nameZh: '模拟寸目',
      type: 'locked',
      locked: true,
      descriptionZh: '改为从牌堆底摸牌',
      modifier: {
        drawFromBottom: () => true,
      },
    });

    const { engine } = createTrickHarness(2);
    const [p1] = engine.state.players;
    p1.extraSkills.push('test_cunmu_mock');

    const bottomCard = makeCard('bottom_special', 'tao', 'heart', 12);
    engine.pile.putOnBottom(engine.state, [bottomCard]);

    const drawn = await drawCards(engine, p1, 1);
    expect(drawn.map((c) => c.id)).toEqual(['bottom_special']);
    expect(p1.hand.map((c) => c.id)).toEqual(['bottom_special']);
  });
});
