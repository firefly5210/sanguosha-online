import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROOM_CONFIG,
  type CardInstance,
  type CardName,
  type CardPickerRequest,
  type ChooseCardsRequest,
  type DamageElement,
  type EngineMatchConfig,
  type GeneralId,
  type InteractionPort,
  type InteractionRequest,
  type MulliganRequest,
  type PlayPhaseRequest,
  type Rank,
  type ResponseForRequest,
  type Suit,
  type UseOrPlayCardRequest,
} from '@sgs/shared';
import {
  GameEngine,
  createCardInstance,
  createGameEngine,
  createJunzhengDeck,
  getPlayableCardOptions,
  getRegisteredGeneralIds,
} from '../index.js';

function makeCard(
  id: string,
  name: CardName,
  suit: Suit = 'spade',
  rank: Rank = 7,
  element?: DamageElement
): CardInstance {
  return createCardInstance({ name, suit, rank, element }, id);
}

function createIsolatedEngine(seed = 12345): GameEngine {
  const config: EngineMatchConfig = {
    gameId: `ai_unit_${seed}`,
    seed,
    roomConfig: {
      ...DEFAULT_ROOM_CONFIG,
      mulliganCount: 0,
      enableBlankGenerals: true,
    },
    players: [
      { playerId: 'p1', seatIndex: 0, nickname: 'AI-1', isAi: true },
      { playerId: 'p2', seatIndex: 1, nickname: 'AI-2', isAi: true },
    ],
  };

  let engineRef!: GameEngine;
  const port: InteractionPort = {
    async ask<R extends InteractionRequest>(
      playerId: string,
      request: R
    ): Promise<ResponseForRequest<R>> {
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
  return engineRef;
}

describe('HeuristicAI Tactical Decision Unit Tests', () => {
  it('prioritizes 桃 when injured, drinks 酒 before 杀, and avoids black 杀 into 仁王盾 without 青釭剑', () => {
    const engine = createIsolatedEngine(101);
    const [p1, p2] = engine.state.players;

    // 1. Injured with 桃 + 无中生有 -> plays 桃 first
    p1.hp = 2;
    p1.hand = [
      makeCard('c_wuzhong', 'wuzhong_shengyou', 'heart', 7),
      makeCard('c_tao', 'tao', 'heart', 3),
    ];
    const req1: PlayPhaseRequest = {
      kind: 'play_phase',
      requestId: 'r1',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: 'play',
      cancellable: true,
      playableCards: getPlayableCardOptions(engine, p1),
      usableSkills: [],
    };
    const resp1 = engine.computeAiResponse('p1', req1);
    expect(engine.validateResponse('p1', req1, resp1).valid).toBe(true);
    expect(resp1.action).toBe('use_card');
    expect(resp1.cardId).toBe('c_tao');

    // 2. Full HP with 酒 + 红杀 -> drinks 酒 BEFORE playing 杀
    p1.hp = 4;
    p1.hand = [
      makeCard('c_sha', 'sha', 'heart', 10, 'normal'),
      makeCard('c_jiu', 'jiu', 'spade', 9),
    ];
    p2.hand = [makeCard('e1', 'shan', 'diamond', 2)];
    const req2: PlayPhaseRequest = {
      kind: 'play_phase',
      requestId: 'r2',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: 'play',
      cancellable: true,
      playableCards: getPlayableCardOptions(engine, p1),
      usableSkills: [],
    };
    const resp2 = engine.computeAiResponse('p1', req2);
    expect(engine.validateResponse('p1', req2, resp2).valid).toBe(true);
    expect(resp2.action).toBe('use_card');
    expect(resp2.cardId).toBe('c_jiu');

    // 3. Black 杀 into enemy 仁王盾 without 青釭剑 -> skips 杀 (ends play phase)
    p2.equips.armor = makeCard('e_rw', 'renwang_dun', 'club', 2);
    p1.hand = [makeCard('c_bsha', 'sha', 'spade', 7, 'normal')];
    const req3: PlayPhaseRequest = {
      kind: 'play_phase',
      requestId: 'r3',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: 'play',
      cancellable: true,
      playableCards: getPlayableCardOptions(engine, p1),
      usableSkills: [],
    };
    const resp3 = engine.computeAiResponse('p1', req3);
    expect(engine.validateResponse('p1', req3, resp3).valid).toBe(true);
    expect(resp3.action).toBe('end_phase');

    // 4. Equipping 青釭剑 enables black 杀 into 仁王盾!
    p1.equips.weapon = makeCard('w_qg', 'qinggang_jian', 'spade', 6);
    const resp4 = engine.computeAiResponse('p1', req3);
    expect(engine.validateResponse('p1', req3, resp4).valid).toBe(true);
    expect(resp4.action).toBe('use_card');
    expect(resp4.cardId).toBe('c_bsha');
  });

  it('avoids wasteful self-harm (no 桃园结义 at full HP when enemy injured, no suicidal 藤甲 vs 谋黄忠, never saves enemy)', () => {
    const engine = createIsolatedEngine(102);
    const [p1, p2] = engine.state.players;

    // 1. No 桃园结义 when self is full HP and enemy is injured
    p1.hp = 4;
    p2.hp = 2;
    p1.hand = [makeCard('c_ty', 'taoyuan_jieyi', 'heart', 1)];
    const req1: PlayPhaseRequest = {
      kind: 'play_phase',
      requestId: 'r1',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: 'play',
      cancellable: true,
      playableCards: getPlayableCardOptions(engine, p1),
      usableSkills: [],
    };
    expect(engine.computeAiResponse('p1', req1).action).toBe('end_phase');

    // 2. Avoid equipping 藤甲 at 1 HP vs 谋黄忠
    p1.hp = 1;
    p2.generalId = 'mou_huangzhong';
    p1.hand = [makeCard('c_tj', 'tengjia', 'spade', 2)];
    const req2: PlayPhaseRequest = {
      kind: 'play_phase',
      requestId: 'r2',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: 'play',
      cancellable: true,
      playableCards: getPlayableCardOptions(engine, p1),
      usableSkills: [],
    };
    expect(engine.computeAiResponse('p1', req2).action).toBe('end_phase');

    // 3. Never save dying enemy with 桃
    p1.hand = [makeCard('c_tao', 'tao', 'heart', 4)];
    const reqSave: UseOrPlayCardRequest = {
      kind: 'use_or_play_card',
      requestId: 'r3',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: 'save enemy?',
      cancellable: true,
      usage: 'use',
      reason: 'peach_save',
      requiredCardNames: ['tao'],
      validCardIds: ['c_tao'],
      usableViewAsSkills: [],
      context: { targetPlayerId: 'p2', needCount: 1 },
    };
    const respSave = engine.computeAiResponse('p1', reqSave);
    expect(engine.validateResponse('p1', reqSave, respSave).valid).toBe(true);
    expect(respSave.cancelled).toBe(true);
  });

  it('retains high-value cards during discard phase, picks enemy armor over enemy 乐不思蜀, and evaluates mulligan smartly', () => {
    const engine = createIsolatedEngine(103);
    const [p1, p2] = engine.state.players;

    // 1. Discard retention: keeps 桃/酒/闪 over redundant equip & 闪电
    p1.equips.weapon = makeCard('w_eq', 'qinggang_jian', 'spade', 6);
    const cTao = makeCard('d_tao', 'tao', 'heart', 3);
    const cShan = makeCard('d_shan', 'shan', 'diamond', 2);
    const cJiu = makeCard('d_jiu', 'jiu', 'spade', 9);
    const cShandian = makeCard('d_sd', 'shandian', 'spade', 1);
    const cDupWeapon = makeCard('d_w2', 'cixiong_shuanggujian', 'spade', 2);
    p1.hand = [cTao, cShan, cJiu, cShandian, cDupWeapon];

    const discReq: ChooseCardsRequest = {
      kind: 'choose_cards',
      requestId: 'rd1',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: '弃牌阶段',
      cancellable: false,
      reason: 'discard_phase',
      minCount: 2,
      maxCount: 2,
      validCardIds: p1.hand.map((c) => c.id),
      zones: ['hand'],
    };
    const discResp = engine.computeAiResponse('p1', discReq);
    expect(engine.validateResponse('p1', discReq, discResp).valid).toBe(true);
    expect(new Set(discResp.selectedCardIds)).toEqual(new Set(['d_sd', 'd_w2']));

    // 2. Dismantle card_picker: picks enemy 仁王盾, NEVER picks enemy 乐不思蜀 in judge zone
    const armor = makeCard('e_rw', 'renwang_dun', 'club', 2);
    const lebu = makeCard('e_lb', 'lebu_sishu', 'heart', 6);
    p2.equips.armor = armor;
    p2.judgeZone = [{ card: lebu, asName: 'lebu_sishu', sourcePlayerId: 'p1' }];
    const pickReq: CardPickerRequest = {
      kind: 'card_picker',
      requestId: 'rp1',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: '过河拆桥',
      cancellable: false,
      reason: 'dismantle',
      titleZh: '过河拆桥',
      minSelect: 1,
      maxSelect: 1,
      sections: [
        {
          sectionId: 'p2_judge',
          ownerPlayerId: 'p2',
          zone: 'judge',
          labelZh: '判定区',
          items: [{ pickId: 'pick_lebu', faceUp: true, card: lebu }],
        },
        {
          sectionId: 'p2_equip',
          ownerPlayerId: 'p2',
          zone: 'equip',
          labelZh: '装备区',
          items: [{ pickId: 'pick_armor', faceUp: true, card: armor }],
        },
      ],
    };
    const pickResp = engine.computeAiResponse('p1', pickReq);
    expect(engine.validateResponse('p1', pickReq, pickResp).valid).toBe(true);
    expect(pickResp.selectedPickIds).toEqual(['pick_armor']);

    // 3. Mulligan: redraws terrible hand, keeps strong hand
    const badMulligan: MulliganRequest = {
      kind: 'mulligan',
      requestId: 'rm1',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: '手气卡',
      cancellable: false,
      remainingCount: 2,
      currentHand: [
        makeCard('b1', 'shandian', 'spade', 1),
        makeCard('b2', 'fangtian_huaji', 'diamond', 12),
        makeCard('b3', 'cixiong_shuanggujian', 'spade', 2),
        makeCard('b4', 'qilin_gong', 'heart', 5),
      ],
    };
    expect(engine.computeAiResponse('p1', badMulligan).redraw).toBe(true);

    const goodMulligan: MulliganRequest = {
      kind: 'mulligan',
      requestId: 'rm2',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: '手气卡',
      cancellable: false,
      remainingCount: 2,
      currentHand: [
        makeCard('g1', 'tao', 'heart', 4),
        makeCard('g2', 'wuzhong_shengyou', 'heart', 7),
        makeCard('g3', 'shan', 'diamond', 2),
        makeCard('g4', 'sha', 'spade', 8, 'normal'),
      ],
    };
    expect(engine.computeAiResponse('p1', goodMulligan).redraw).toBe(false);
  });

  it('handles key general hooks (神甘宁 魄袭 avoids 0-self maxHp loss, 界司马懿 鬼才 steers 乐/闪电, 留赞 alternates red/black)', () => {
    const engine = createIsolatedEngine(104);
    const [p1, p2] = engine.state.players;

    // 1. 神甘宁 魄袭: avoids 0-self-discard maxHp loss when 2-self-2-enemy is available!
    p1.generalId = 'shen_ganning';
    p1.hp = 3;
    p1.maxHp = 6;
    const sSpade = makeCard('ss', 'shandian', 'spade', 1);
    const sClub = makeCard('sc', 'tiesuo_lianhuan', 'club', 12);
    const eSpade = makeCard('es', 'sha', 'spade', 7, 'normal');
    const eHeart = makeCard('eh', 'tao', 'heart', 4);
    const eClub = makeCard('ec', 'wuxie_keji', 'club', 12);
    const eDiamond = makeCard('ed', 'shan', 'diamond', 2);
    const poxiReq: CardPickerRequest = {
      kind: 'card_picker',
      requestId: 'rpoxi',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: '魄袭选4种花色',
      cancellable: true,
      reason: 'poxi',
      titleZh: '魄袭',
      minSelect: 4,
      maxSelect: 4,
      distinctSuits: true,
      sections: [
        {
          sectionId: 'p1_hand',
          ownerPlayerId: 'p1',
          zone: 'hand',
          labelZh: '你的手牌',
          items: [
            { pickId: 'self_s', faceUp: true, card: sSpade },
            { pickId: 'self_c', faceUp: true, card: sClub },
          ],
        },
        {
          sectionId: 'p2_hand',
          ownerPlayerId: 'p2',
          zone: 'hand',
          labelZh: '对手手牌',
          items: [
            { pickId: 'en_s', faceUp: true, card: eSpade },
            { pickId: 'en_h', faceUp: true, card: eHeart },
            { pickId: 'en_c', faceUp: true, card: eClub },
            { pickId: 'en_d', faceUp: true, card: eDiamond },
          ],
        },
      ],
    };
    const poxiResp = engine.computeAiResponse('p1', poxiReq);
    expect(engine.validateResponse('p1', poxiReq, poxiResp).valid).toBe(true);
    expect(poxiResp.cancelled).toBeFalsy();
    // Should include at least 1-2 self cards instead of 0 self cards (avoiding -1 maxHp!)
    const selfPicks = poxiResp.selectedPickIds.filter((id) => id.startsWith('self_'));
    expect(selfPicks.length).toBeGreaterThanOrEqual(1);

    // 2. 界司马懿 鬼才: swaps heart judge card on enemy's 乐不思蜀 to a non-heart card
    p1.generalId = 'jie_simayi';
    const smSpade = makeCard('sm_s', 'sha', 'spade', 5, 'normal');
    const smHeart = makeCard('sm_h', 'tao', 'heart', 3);
    p1.hand = [smSpade, smHeart];
    const guicaiReq: UseOrPlayCardRequest = {
      kind: 'use_or_play_card',
      requestId: 'rgc',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: '是否发动【鬼才】修改对手的【乐不思蜀】判定牌？',
      cancellable: true,
      usage: 'play',
      reason: 'guicai',
      validCardIds: ['sm_s', 'sm_h'],
      usableViewAsSkills: [],
      context: {
        targetPlayerId: 'p2',
        cardName: 'lebu_sishu',
        judgeCard: makeCard('j_h', 'shan', 'heart', 2),
      },
    };
    const gcResp = engine.computeAiResponse('p1', guicaiReq);
    expect(engine.validateResponse('p1', guicaiReq, gcResp).valid).toBe(true);
    expect(gcResp.cardId).toBe('sm_s');

    // 3. 留赞 奋音: after playing a red card, prefers playing a black card next
    p1.generalId = 'liuzan';
    p1.turnFlags['fenyin_last_color'] = 'red';
    p1.hand = [
      makeCard('lz_red_sha', 'sha', 'heart', 10, 'normal'),
      makeCard('lz_blk_sha', 'sha', 'spade', 8, 'normal'),
    ];
    p2.equips.armor = null;
    const lzReq: PlayPhaseRequest = {
      kind: 'play_phase',
      requestId: 'rlz',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: 'play',
      cancellable: true,
      playableCards: getPlayableCardOptions(engine, p1),
      usableSkills: [],
    };
    const lzResp = engine.computeAiResponse('p1', lzReq);
    expect(engine.validateResponse('p1', lzReq, lzResp).valid).toBe(true);
    expect(lzResp.action).toBe('use_card');
    expect(lzResp.cardId).toBe('lz_blk_sha');

    // 4. 界司马懿 鬼才 reads judge type from state.processingCards even when cardName is omitted!
    p1.generalId = 'jie_simayi';
    const smSpade2 = makeCard('sm_s2', 'sha', 'spade', 5, 'normal');
    p1.hand = [smSpade2];
    const judgeH = makeCard('j_h2', 'shan', 'heart', 2);
    engine.state.processingCards = [
      { card: judgeH, fromPlayerId: 'p2', labelZh: '乐不思蜀' },
    ];
    const guicaiProcReq: UseOrPlayCardRequest = {
      kind: 'use_or_play_card',
      requestId: 'rgc2',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: '对手的判定牌为 ♥2【闪】，是否发动【鬼才】打出一张手牌或装备牌代替之？',
      cancellable: true,
      usage: 'play',
      reason: 'guicai',
      validCardIds: ['sm_s2'],
      usableViewAsSkills: [],
      context: {
        targetPlayerId: 'p2',
        judgeCard: judgeH,
      },
    };
    const gcResp2 = engine.computeAiResponse('p1', guicaiProcReq);
    expect(engine.validateResponse('p1', guicaiProcReq, gcResp2).valid).toBe(true);
    expect(gcResp2.cardId).toBe('sm_s2');
    engine.state.processingCards = [];

    // 5. 许攸 恃才: declines putting 乐不思蜀 back on top, accepts putting 杀 on top!
    p1.generalId = 'xuyou';
    const shicaiLebu = engine.computeAiResponse('p1', {
      kind: 'choose_option',
      requestId: 'rsc1',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: '是否发动【恃才】，将【乐不思蜀】置于牌堆顶并摸一张牌？',
      cancellable: true,
      reason: 'shicai',
      titleZh: '恃才',
      options: [
        { id: 'yes', labelZh: '发动' },
        { id: 'no', labelZh: '取消' },
      ],
    });
    expect(shicaiLebu.optionId).toBe('no');

    const shicaiSha = engine.computeAiResponse('p1', {
      kind: 'choose_option',
      requestId: 'rsc2',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: '是否发动【恃才】，将【杀】置于牌堆顶并摸一张牌？',
      cancellable: true,
      reason: 'shicai',
      titleZh: '恃才',
      options: [
        { id: 'yes', labelZh: '发动' },
        { id: 'no', labelZh: '取消' },
      ],
    });
    expect(shicaiSha.optionId).toBe('yes');

    // 6. 界黄盖 苦肉: NEVER suicides at 1 HP without 桃!
    p1.generalId = 'jie_huanggai';
    p1.hp = 1;
    p1.hand = [makeCard('hg_c1', 'sha', 'spade', 7, 'normal')];
    const kurouReq: PlayPhaseRequest = {
      kind: 'play_phase',
      requestId: 'rkr1',
      playerId: 'p1',
      timeoutMs: 30000,
      promptText: 'play',
      cancellable: true,
      playableCards: [],
      usableSkills: [
        {
          skillId: 'kurou',
          labelZh: '苦肉',
          mode: 'active',
          minCards: 1,
          maxCards: 1,
          validCardIds: ['hg_c1'],
          allowEquipCards: true,
          minTargets: 0,
          maxTargets: 0,
          validTargetIds: [],
        },
      ],
    };
    const krResp = engine.computeAiResponse('p1', kurouReq);
    expect(engine.validateResponse('p1', kurouReq, krResp).valid).toBe(true);
    expect(krResp.action).toBe('end_phase');
  });
});

describe('AI vs AI 100-Game Randomized Fuzz Stress Test', () => {
  const TOTAL_GAMES = 100;
  const MAX_PROMPTS_PER_GAME = 5000;
  const MAX_ROUNDS_PER_GAME = 150;

  it(
    `completes ${TOTAL_GAMES} deterministic AI-vs-AI 1v1 matches with 0 crashes, 0 illegal responses, and 0 infinite loops`,
    async () => {
      const registeredNonBlank = getRegisteredGeneralIds(false);
      const hasLiveGenerals = registeredNonBlank.length >= 2;
      const generalPlayCounts = new Map<GeneralId, number>();

      let totalPromptsValidated = 0;
      let totalRoundsAcrossGames = 0;
      let maxRoundsSeen = 0;
      let p1Wins = 0;
      let p2Wins = 0;
      let draws = 0;
      const startTime = Date.now();

      for (let i = 0; i < TOTAL_GAMES; i++) {
        const seed = 20260001 + i * 7919;
        const draftMode = i % 5 === 0 ? 'free_pick' : 'random5';
        const mulliganCount = i % 3 === 0 ? 2 : 0;

        const config: EngineMatchConfig = {
          gameId: `fuzz_game_${i + 1}`,
          seed,
          roomConfig: {
            ...DEFAULT_ROOM_CONFIG,
            mode: 'duel-1v1',
            draftMode,
            mulliganCount,
            enableBlankGenerals: !hasLiveGenerals,
          },
          players: [
            { playerId: 'ai_1', seatIndex: 0, nickname: 'AI-先手', isAi: true },
            { playerId: 'ai_2', seatIndex: 1, nickname: 'AI-后手', isAi: true },
          ],
        };

        let engine!: GameEngine;
        let promptCount = 0;

        const port: InteractionPort = {
          async ask<R extends InteractionRequest>(
            playerId: string,
            request: R
          ): Promise<ResponseForRequest<R>> {
            promptCount += 1;
            if (promptCount > MAX_PROMPTS_PER_GAME) {
              engine.abort(
                `Game ${i + 1} (seed=${seed}) exceeded ${MAX_PROMPTS_PER_GAME} prompts (possible infinite loop)`
              );
              throw new Error(
                `Infinite loop guard triggered on game ${i + 1} (seed=${seed}, round=${engine.state.roundNumber})`
              );
            }
            if (engine.state.roundNumber > MAX_ROUNDS_PER_GAME) {
              engine.abort(
                `Game ${i + 1} (seed=${seed}) exceeded ${MAX_ROUNDS_PER_GAME} rounds`
              );
              throw new Error(
                `Turn cap guard triggered on game ${i + 1} (seed=${seed}, rounds=${engine.state.roundNumber})`
              );
            }

            const resp = engine.computeAiResponse(playerId, request);
            const validation = engine.validateResponse(playerId, request, resp);
            if (!validation.valid) {
              throw new Error(
                `Illegal AI response in game ${i + 1} (seed=${seed}, kind=${request.kind}, player=${playerId}): ${validation.code} - ${validation.message}`
              );
            }
            totalPromptsValidated += 1;
            return resp;
          },
        };

        engine = createGameEngine(config, port, {
          onStateChange: () => {},
          onFxEvents: () => {},
        }) as GameEngine;

        const result = await engine.start();

        // Verify valid VictoryResult
        expect(result).toBeDefined();
        expect(result.rounds).toBeGreaterThan(0);
        expect(result.rounds).toBeLessThanOrEqual(MAX_ROUNDS_PER_GAME);
        expect(result.winnerLabelZh.length).toBeGreaterThan(0);
        expect(result.winnerPlayerIds.length).toBeLessThanOrEqual(1);

        if (result.winnerPlayerIds[0] === 'ai_1') p1Wins++;
        else if (result.winnerPlayerIds[0] === 'ai_2') p2Wins++;
        else draws++;

        totalRoundsAcrossGames += result.rounds;
        if (result.rounds > maxRoundsSeen) maxRoundsSeen = result.rounds;

        for (const p of engine.state.players) {
          if (p.generalId) {
            generalPlayCounts.set(
              p.generalId,
              (generalPlayCounts.get(p.generalId) ?? 0) + 1
            );
          }
        }
      }

      const elapsedMs = Date.now() - startTime;
      expect(p1Wins + p2Wins + draws).toBe(TOTAL_GAMES);
      expect(totalPromptsValidated).toBeGreaterThan(TOTAL_GAMES * 10);
      if (registeredNonBlank.length >= 18) {
        expect(generalPlayCounts.size).toBe(registeredNonBlank.length);
      }

      // Summary log for visibility in vitest output
      console.log(
        `[AI Fuzz] ${TOTAL_GAMES} games finished in ${elapsedMs}ms | ` +
          `validated=${totalPromptsValidated} prompts | avgRounds=${(totalRoundsAcrossGames / TOTAL_GAMES).toFixed(1)} (max=${maxRoundsSeen}) | ` +
          `P1=${p1Wins}, P2=${p2Wins}, draws=${draws} | distinctGenerals=${generalPlayCounts.size}/${registeredNonBlank.length || 1}`
      );
    },
    30_000
  );
});
