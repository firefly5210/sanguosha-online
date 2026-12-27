import { describe, expect, it } from 'vitest';
import {
  ALL_GENERAL_METAS,
  DEFAULT_ROOM_CONFIG,
  type CardInstance,
  type CardName,
  type DamageElement,
  type EngineMatchConfig,
  type FxEvent,
  type GeneralId,
  type InteractionPort,
  type InteractionRequest,
  type Rank,
  type ResponseForRequest,
  type Suit,
} from '@sgs/shared';
import {
  GameEngine,
  STAR_GENERALS,
  applyGeneralToPlayer,
  cardToVirtualCard,
  createCardInstance,
  createGameEngine,
  createJunzhengDeck,
  dealDamage,
  drawCards,
  executeTurn,
  getGeneralDef,
  getPlayableCardOptions,
  getSkillDef,
  getUsablePlayPhaseSkills,
  hasUsableNullification,
  moveCards,
  useCard,
} from '../index.js';
import { POJUN_EXILE_TAG } from '../generals/star/jie_xusheng.js';
import {
  LIEGONG_SUITS_MARK_KEY,
  getRecordedLiegongSuits,
} from '../generals/star/mou_huangzhong.js';
import {
  YING_MARK_KEY,
  hasYingMark,
} from '../generals/star/shen_ganning.js';
import {
  CHENGLUE_SUITS_MARK_KEY,
} from '../generals/star/xuyou.js';
import {
  FENYIN_COLOR_MARK_KEY,
} from '../generals/star/liuzan.js';

type ScriptHandler = (
  playerId: string,
  request: InteractionRequest,
  engine: GameEngine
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

function createStarHarness(
  generals: GeneralId[],
  scriptHandler?: ScriptHandler,
  seed = 1001
): {
  engine: GameEngine;
  fxEvents: FxEvent[];
  prompts: { playerId: string; request: InteractionRequest }[];
} {
  const fxEvents: FxEvent[] = [];
  const prompts: { playerId: string; request: InteractionRequest }[] = [];

  const players = generals.map((_g, idx) => ({
    playerId: `p${idx + 1}`,
    seatIndex: idx,
    nickname: `Player${idx + 1}`,
    isAi: false,
  }));

  const config: EngineMatchConfig = {
    gameId: `test_star_${seed}`,
    seed,
    roomConfig: {
      ...DEFAULT_ROOM_CONFIG,
      maxPlayers: generals.length,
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
        const custom = scriptHandler(playerId, request, engineRef);
        if (custom !== undefined) {
          const check = engineRef.validateResponse(
            playerId,
            request,
            custom as ResponseForRequest<R>
          );
          if (!check.valid) {
            throw new Error(
              `Test script returned invalid response for ${request.kind}: ${check.message}`
            );
          }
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

  engineRef.pile.initDeck(engineRef.state, createJunzhengDeck());
  for (let i = 0; i < generals.length; i++) {
    applyGeneralToPlayer(engineRef, `p${i + 1}`, generals[i]);
  }
  engineRef.state.turn.activePlayerId = 'p1';
  engineRef.state.turn.phase = 'play';

  return { engine: engineRef, fxEvents, prompts };
}

// ============================================================================
// Metadata & Registry Alignment
// ============================================================================

describe('Star Generals Registry & ALL_GENERAL_METAS Alignment', () => {
  it('registers all 6 Star Generals matching ALL_GENERAL_METAS 100%', () => {
    const expectedIds: GeneralId[] = [
      'jie_xusheng',
      'mou_huangzhong',
      'shen_zhaoyun',
      'shen_ganning',
      'xuyou',
      'liuzan',
    ];

    expect(STAR_GENERALS.map((g) => g.id)).toEqual(expectedIds);

    for (const id of expectedIds) {
      const sharedMeta = ALL_GENERAL_METAS.find((m) => m.id === id);
      expect(sharedMeta).toBeDefined();
      const def = getGeneralDef(id);
      expect(def).toBeDefined();
      expect(def!.meta).toEqual(sharedMeta);
      expect(def!.skills.map((s) => s.id)).toEqual(
        sharedMeta!.skills.map((s) => s.id)
      );

      for (const sm of sharedMeta!.skills) {
        const skillDef = getSkillDef(sm.id);
        expect(skillDef).toBeDefined();
        expect(skillDef!.nameZh).toBe(sm.nameZh);
        expect(skillDef!.type).toBe(sm.type);
        expect(skillDef!.descriptionZh).toBe(sm.descriptionZh);
        if (sm.locked) {
          expect(skillDef!.locked).toBe(true);
        }
      }
    }
  });
});

// ============================================================================
// 1. 界徐盛（破军）
// ============================================================================

describe('界徐盛 — 破军 (pojun)', () => {
  it('exiles target hand & equip cards face-down up to target HP, strips armor before target_confirmed, boosts damage +1, and returns cards at turn_end', async () => {
    const { engine, prompts } = createStarHarness(
      ['jie_xusheng', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'pojun') {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
        }
        if (pid === 'p1' && req.kind === 'card_picker' && req.reason === 'pojun') {
          // Exile ALL 3 available items (2 hand + 1 armor, maxSelect = min(3 HP, 3 cards) = 3)
          const allIds = req.sections.flatMap((s) => s.items.map((i) => i.pickId));
          return {
            kind: 'card_picker',
            requestId: req.requestId,
            selectedPickIds: allIds.slice(0, req.maxSelect),
          };
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    p2.hp = 3;
    const blackSha = makeCard('xs_sha', 'sha', 'spade', 7, 'normal');
    const p1Spare = makeCard('xs_spare', 'tao', 'heart', 4);
    p1.hand.push(blackSha, p1Spare);

    const p2Shan = makeCard('t_shan', 'shan', 'diamond', 2);
    const p2Extra = makeCard('t_tao', 'tao', 'heart', 6);
    const p2Armor = makeCard('t_rw', 'renwang_dun', 'club', 2);
    p2.hand.push(p2Shan, p2Extra);
    p2.equips.armor = p2Armor;

    await useCard(engine, p1, cardToVirtualCard(blackSha), ['p2']);

    // Picker offered maxSelect = 3 (target HP = 3, 2 hand + 1 equip) with face-down hand cards
    const pickerPrompt = prompts.find(
      (p) => p.request.kind === 'card_picker' && p.request.reason === 'pojun'
    );
    expect(pickerPrompt).toBeDefined();
    if (pickerPrompt?.request.kind === 'card_picker') {
      expect(pickerPrompt.request.maxSelect).toBe(3);
      const handSec = pickerPrompt.request.sections.find((s) => s.zone === 'hand')!;
      expect(handSec.items.every((i) => i.faceUp === false && i.card === undefined)).toBe(
        true
      );
    }

    // All 3 cards exiled face-down (hidden to both p1 & p2 in StateProjector!)
    expect(p2.hand).toHaveLength(0);
    expect(p2.equips.armor).toBeNull();
    const exilePile = p2.exiles.find((e) => e.tag === POJUN_EXILE_TAG);
    expect(exilePile?.cards).toHaveLength(3);

    const viewP1 = engine.projectState('p1');
    const viewP2 = engine.projectState('p2');
    expect(
      viewP1.players.find((p) => p.playerId === 'p2')!.exiles[0].cards
    ).toBeUndefined();
    expect(
      viewP2.players.find((p) => p.playerId === 'p2')!.exiles[0].cards
    ).toBeUndefined();

    // Black 杀 was NOT blocked by exiled 仁王盾, p2 couldn't 闪, and 破军 boosted 1 -> 2 damage!
    expect(p2.hp).toBe(1); // 3 - 2 = 1

    // Emit turn_end -> all 3 exiled cards return to p2's hand!
    await engine.events.emit(engine, 'turn_end', { player: p1 });
    expect(p2.exiles).toHaveLength(0);
    expect(p2.hand.map((c) => c.id).sort()).toEqual(
      ['t_rw', 't_shan', 't_tao'].sort()
    );
  });

  it('does NOT boost damage when target has more hand or equip cards, and does NOT re-stack on iron-chain propagation', async () => {
    const { engine } = createStarHarness(
      ['jie_xusheng', 'blank', 'blank'],
      (pid, req) => {
        // Decline pojun exile to isolate damage condition
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'pojun') {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'no' };
        }
        return undefined;
      }
    );

    const [p1, p2, p3] = engine.state.players;
    // Case A: p2 has more hand cards than p1 (2 > 0 after sha leaves hand) -> NO boost
    const sha1 = makeCard('s1', 'sha', 'heart', 10, 'normal');
    p1.hand.push(sha1);
    p2.hand.push(makeCard('h1', 'tao', 'heart', 3), makeCard('h2', 'jiu', 'club', 9));

    await useCard(engine, p1, cardToVirtualCard(sha1), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(p2.hp).toBe(3); // 4 - 1 = 3 (no +1 boost)

    // Case B: p2 has 0 hand but 1 equip > p1's 0 equip -> NO boost
    p2.hand = [];
    p2.equips.plusHorse = makeCard('eq1', 'jueying', 'spade', 5);
    const sha2 = makeCard('s2', 'sha', 'heart', 11, 'normal');
    p1.hand.push(sha2);
    await useCard(engine, p1, cardToVirtualCard(sha2), ['p2'], {
      ignoreSlashLimit: true,
      ignoreDistance: true,
    });
    expect(p2.hp).toBe(2); // 3 - 1 = 2 (no +1 boost because 1 equip > 0 equip)

    // Case C: Fire sha with iron chain: p1 has 1 equip & 1 spare hand, p2 & p3 chained with 0 hand / 0 equip
    p2.equips.plusHorse = null;
    p2.hp = 5;
    p2.maxHp = 5;
    p3.hp = 5;
    p3.maxHp = 5;
    p2.chained = true;
    p3.chained = true;
    const fireSha = makeCard('fs', 'sha', 'heart', 4, 'fire');
    p1.hand.push(fireSha);
    await useCard(engine, p1, cardToVirtualCard(fireSha), ['p2'], {
      ignoreSlashLimit: true,
      ignoreDistance: true,
    });

    // Primary p2: base 1 + pojun 1 = 2 fire damage -> 3 HP
    // Chained p3: receives propagated 2 fire damage (NO second +1 from pojun!) -> 3 HP
    expect(p2.hp).toBe(3);
    expect(p3.hp).toBe(3);
  });

  it('caps exile count by target current HP and returns exiled cards at turn_end even if 界徐盛 dies', async () => {
    const { engine, prompts } = createStarHarness(
      ['jie_xusheng', 'blank', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'pojun') {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    p2.hp = 1; // Only 1 HP despite 3 hand cards!
    p2.hand.push(
      makeCard('c1', 'tao', 'heart', 3),
      makeCard('c2', 'jiu', 'spade', 9),
      makeCard('c3', 'wuzhong_shengyou', 'heart', 7)
    );
    // Give p2 a 闪 NOT picked or prevent damage so p2 survives (use 仁王盾? No, let's set p2 hp = 2 and decline damage with 闪)
    p2.hp = 1;
    // Actually give p1 a black 杀 and p2 仁王盾 (not exiled since picker picks 1st hand card!) so p2 survives with 1 exiled card!
    p2.equips.armor = makeCard('rw', 'renwang_dun', 'club', 2);
    const blackSha = makeCard('bs', 'sha', 'spade', 8, 'normal');
    p1.hand.push(blackSha);

    await useCard(engine, p1, cardToVirtualCard(blackSha), ['p2']);

    const picker = prompts.find(
      (p) => p.request.kind === 'card_picker' && p.request.reason === 'pojun'
    );
    expect(picker?.request.kind === 'card_picker' && picker.request.maxSelect).toBe(1);
    expect(p2.exiles.find((e) => e.tag === POJUN_EXILE_TAG)?.cards).toHaveLength(1);

    // Simulate 界徐盛 dying before turn_end (p3 keeps game alive)
    p1.alive = false;
    await engine.events.emit(engine, 'turn_end', { player: p1 });

    // p2 MUST still get their exiled card back!
    expect(p2.exiles).toHaveLength(0);
    expect(p2.hand).toHaveLength(3);
  });

  it('stacks 破军 +1 with 酒 +1 and 古锭刀 +1 for a 4-damage burst when target is stripped empty', async () => {
    const { engine } = createStarHarness(
      ['jie_xusheng', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'pojun') {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    p2.maxHp = 5;
    p2.hp = 5;
    p1.equips.weapon = makeCard('gd', 'guding_dao', 'spade', 1);
    const jiu = makeCard('j1', 'jiu', 'club', 9);
    const sha = makeCard('s1', 'sha', 'heart', 10, 'normal');
    p1.hand.push(jiu, sha);
    p2.hand.push(makeCard('p2_last', 'shan', 'diamond', 2));

    await useCard(engine, p1, cardToVirtualCard(jiu), []);
    await useCard(engine, p1, cardToVirtualCard(sha), ['p2']);

    // 1 base + 1 酒 + 1 破军 + 1 古锭刀 = 4 damage -> 5 - 4 = 1 HP!
    expect(p2.hp).toBe(1);
    expect(p2.exiles.find((e) => e.tag === POJUN_EXILE_TAG)?.cards).toHaveLength(1);
  });
});

// ============================================================================
// 2. 谋黄忠（烈弓）
// ============================================================================

describe('谋黄忠 — 烈弓 (liegong_mou)', () => {
  it('records suits from card uses, response uses, and becoming a 杀 target (max 4), ignoring played cards', async () => {
    const { engine } = createStarHarness(
      ['mou_huangzhong', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'liegong_mou') {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'no' };
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    p1.hp = 3;

    // 1. Use ♥桃 -> records heart
    const heartTao = makeCard('hz_tao', 'tao', 'heart', 4);
    p1.hand.push(heartTao);
    await useCard(engine, p1, cardToVirtualCard(heartTao), []);
    expect(getRecordedLiegongSuits(p1)).toEqual(['heart']);

    // 2. Duplicate ♥ card does not duplicate
    const heartWuzhong = makeCard('hz_wz', 'wuzhong_shengyou', 'heart', 7);
    p1.hand.push(heartWuzhong);
    await useCard(engine, p1, cardToVirtualCard(heartWuzhong), []);
    expect(getRecordedLiegongSuits(p1)).toEqual(['heart']);

    // 3. Become target of ♠杀 -> records spade, AND respond with ♦闪 (usage: 'use') -> records diamond!
    p1.hand = [makeCard('hz_shan', 'shan', 'diamond', 2)];
    const enemySha = makeCard('e_sha', 'sha', 'spade', 7, 'normal');
    p2.hand.push(enemySha);
    await useCard(engine, p2, cardToVirtualCard(enemySha), ['p1']);
    expect(getRecordedLiegongSuits(p1)).toEqual(['heart', 'spade', 'diamond']);

    // 4. Play ♣杀 in response to 南蛮入侵 (usage: 'play') -> NOT a use, so club NOT recorded!
    p1.hand = [makeCard('hz_csha', 'sha', 'club', 8, 'normal')];
    const nanman = makeCard('e_nm', 'nanman_ruqin', 'spade', 7);
    p2.hand.push(nanman);
    await useCard(engine, p2, cardToVirtualCard(nanman), []);
    expect(getRecordedLiegongSuits(p1)).toEqual(['heart', 'spade', 'diamond']);

    // 5. Use ♣铁索连环 -> records club (4 suits max)
    const clubTiesuo = makeCard('hz_ts', 'tiesuo_lianhuan', 'club', 11);
    p1.hand.push(clubTiesuo);
    await useCard(engine, p1, cardToVirtualCard(clubTiesuo), ['p2']);
    expect(getRecordedLiegongSuits(p1)).toEqual([
      'heart',
      'spade',
      'diamond',
      'club',
    ]);
  });

  it('reveals (suits - 1) top cards for +1 damage per match, blocks recorded-suit 闪, and clears marks after settlement', async () => {
    const { engine } = createStarHarness(
      ['mou_huangzhong', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'liegong_mou') {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    // Pre-use ♠ and ♥ cards (2 suits)
    const spadeJiu = makeCard('sp_t', 'tiesuo_lianhuan', 'spade', 11);
    const heartWz = makeCard('ht_wz', 'wuzhong_shengyou', 'heart', 8);
    p1.hand.push(spadeJiu, heartWz);
    await useCard(engine, p1, cardToVirtualCard(spadeJiu), ['p2']);
    await useCard(engine, p1, cardToVirtualCard(heartWz), []);
    expect(getRecordedLiegongSuits(p1)).toEqual(['spade', 'heart']);

    // Stack top 2 cards of drawPile: ♠ (match!) and ♥ (match!)
    const top1 = makeCard('rev1', 'sha', 'spade', 9, 'normal');
    const top2 = makeCard('rev2', 'tao', 'heart', 3);
    engine.pile.putOnTop(engine.state, [top1, top2]);

    // Give p2 a ♠闪 and ♣闪 — both will be in recorded suits {spade, heart, club}!
    p2.hand = [
      makeCard('p2_shan_sp', 'shan', 'spade', 2),
      makeCard('p2_shan_cl', 'shan', 'club', 2),
    ];

    // p1 uses ♣杀 -> records club (now 3 suits -> reveals 3 - 1 = 2 cards!)
    const clubSha = makeCard('hz_sha', 'sha', 'club', 7, 'normal');
    p1.hand.push(clubSha);
    await useCard(engine, p1, cardToVirtualCard(clubSha), ['p2']);

    // p2 could NOT use either forbidden-suit 闪 -> took 1 base + 2 matched = 3 damage!
    expect(p2.hp).toBe(1); // 4 - 3 = 1
    expect(p2.hand).toHaveLength(2); // Both 闪 stayed unusable in hand
    // Revealed cards went to discardPile
    expect(engine.state.discardPile.map((c) => c.id)).toContain('rev1');
    expect(engine.state.discardPile.map((c) => c.id)).toContain('rev2');
    // Marks cleared after settlement
    expect(getRecordedLiegongSuits(p1)).toEqual([]);
    expect(p1.marks[LIEGONG_SUITS_MARK_KEY]).toBeUndefined();
  });

  it('allows target to dodge with an unrecorded-suit 闪 and still clears recorded suits after settlement; preserves suits when declined', async () => {
    let activateLiegong = false;
    const { engine } = createStarHarness(
      ['mou_huangzhong', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'liegong_mou') {
          return {
            kind: 'choose_option',
            requestId: req.requestId,
            optionId: activateLiegong ? 'yes' : 'no',
          };
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    // Record ♥ then use ♠杀 while declining 烈弓 -> suits kept!
    const heartWz = makeCard('h_wz', 'wuzhong_shengyou', 'heart', 7);
    const spadeSha1 = makeCard('sp_s1', 'sha', 'spade', 8, 'normal');
    p1.hand.push(heartWz, spadeSha1);
    p2.hand.push(makeCard('p2_sh1', 'shan', 'heart', 2));

    await useCard(engine, p1, cardToVirtualCard(heartWz), []);
    await useCard(engine, p1, cardToVirtualCard(spadeSha1), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(p2.hp).toBe(4); // Dodged with ♥闪 because 烈弓 wasn't activated
    expect(getRecordedLiegongSuits(p1)).toEqual(['heart', 'spade']);

    // Now activate 烈弓 with ♥ and ♠ recorded; p2 has ♦闪 (NOT recorded) -> can dodge, marks STILL cleared!
    activateLiegong = true;
    const spadeSha2 = makeCard('sp_s2', 'sha', 'spade', 9, 'normal');
    p1.hand.push(spadeSha2);
    p2.hand = [makeCard('p2_sh_dia', 'shan', 'diamond', 4)];

    await useCard(engine, p1, cardToVirtualCard(spadeSha2), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(p2.hp).toBe(4); // Dodged with unblocked ♦闪
    expect(p2.hand).toHaveLength(0);
    expect(getRecordedLiegongSuits(p1)).toEqual([]); // Cleared after settlement!

    // 1-suit 烈弓 (X = 0): blocks that 1 recorded suit of 闪 without revealing cards, then clears record
    const drawCountBefore = engine.state.drawPile.length;
    const heartSha = makeCard('ht_s3', 'sha', 'heart', 10, 'normal');
    p1.hand.push(heartSha);
    p2.hand = [makeCard('p2_hshan', 'shan', 'heart', 2)]; // Matches the 1 recorded suit ♥!
    await useCard(engine, p1, cardToVirtualCard(heartSha), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(engine.state.drawPile.length).toBe(drawCountBefore); // X = 0 revealed
    expect(p2.hp).toBe(3); // ♥闪 was blocked -> took 1 damage!
    expect(p2.hand).toHaveLength(1);
    expect(getRecordedLiegongSuits(p1)).toEqual([]);
  });

  it('records suits from ANY card targeted by another player, coerces fire/thunder 杀 to normal when unarmed, and requires a unique target', async () => {
    const { engine, prompts } = createStarHarness(
      ['mou_huangzhong', 'blank', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'liegong_mou') {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
        }
        return undefined;
      }
    );

    const [p1, p2, p3] = engine.state.players;

    // 1. Other player targets 谋黄忠 with ♣过河拆桥 -> records club!
    p1.hand = [makeCard('p1_dummy', 'tao', 'heart', 3)];
    const guohe = makeCard('p2_gh', 'guohe_chaiqiao', 'club', 4);
    p2.hand.push(guohe);
    await useCard(engine, p2, cardToVirtualCard(guohe), ['p1']);
    expect(getRecordedLiegongSuits(p1)).toEqual(['club']);

    // 2. Other player places ♦乐不思蜀 on 谋黄忠 -> records diamond!
    const lebu = makeCard('p2_lb', 'lebu_sishu', 'diamond', 6);
    p2.hand.push(lebu);
    await useCard(engine, p2, cardToVirtualCard(lebu), ['p1']);
    expect(getRecordedLiegongSuits(p1)).toEqual(['club', 'diamond']);

    // 3. Unarmed 谋黄忠 uses 火杀 on 藤甲 target -> coerced to normal 杀, so 藤甲 prevents damage!
    p2.equips.armor = makeCard('p2_tj', 'tengjia', 'spade', 2);
    p2.hand = [];
    const fireShaUnarmed = makeCard('hz_fsha_1', 'sha', 'heart', 4, 'fire');
    p1.hand = [fireShaUnarmed];
    await useCard(engine, p1, cardToVirtualCard(fireShaUnarmed), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(p2.hp).toBe(4); // Immune! Unarmed 谋黄忠's 火杀 became normal 杀!
    expect(getRecordedLiegongSuits(p1)).toEqual([]); // Cleared because 烈弓 activated

    // 4. Armed 谋黄忠 uses 火杀 on 藤甲 target -> keeps fire element (+1 fire damage = 2)!
    p1.equips.weapon = makeCard('hz_wpn', 'zhuge_liannu', 'spade', 1);
    const fireShaArmed = makeCard('hz_fsha_2', 'sha', 'heart', 10, 'fire');
    p1.hand = [fireShaArmed];
    await useCard(engine, p1, cardToVirtualCard(fireShaArmed), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(p2.hp).toBe(2); // 4 - 2 (base 1 + 藤甲 fire 1) = 2!
    expect(getRecordedLiegongSuits(p1)).toEqual([]); // Cleared because 烈弓 activated in step 4

    // 5. Multi-target 杀 (e.g. 方天画戟 hitting both p2 and p3) does NOT trigger 烈弓 prompt!
    p2.equips.armor = null;
    p2.hp = 4;
    p3.hp = 4;
    p2.hand = [];
    p3.hand = [];
    const promptCountBefore = prompts.filter(
      (p) => p.request.kind === 'choose_option' && p.request.reason === 'liegong_mou'
    ).length;
    const multiSha = makeCard('hz_multi', 'sha', 'spade', 9, 'normal');
    p1.hand = [multiSha];
    await useCard(engine, p1, cardToVirtualCard(multiSha), ['p2', 'p3'], {
      ignoreSlashLimit: true,
      ignoreDistance: true,
    });
    const promptCountAfter = prompts.filter(
      (p) => p.request.kind === 'choose_option' && p.request.reason === 'liegong_mou'
    ).length;
    expect(promptCountAfter).toBe(promptCountBefore);
    expect(getRecordedLiegongSuits(p1)).toEqual(['spade']); // Preserved since 烈弓 did not trigger
  });
});

// ============================================================================
// 3. 神赵云（绝境 + 龙魂）
// ============================================================================

describe('神赵云 — 绝境 (juejing) & 龙魂 (longhun)', () => {
  it('绝境 grants locked +2 hand limit (even when sealed) and draws 1 on entering_dying BEFORE rescue + 1 on leaving_dying', async () => {
    const { engine } = createStarHarness(
      ['blank', 'shen_zhaoyun'],
      (pid, req) => {
        if (pid === 'p2' && req.kind === 'use_or_play_card' && req.reason === 'peach_save') {
          const longhun = req.usableViewAsSkills.find(
            (s) => s.skillId === 'longhun' && s.viewAsCardName === 'tao'
          );
          if (longhun) {
            return {
              kind: 'use_or_play_card',
              requestId: req.requestId,
              skillId: 'longhun',
              selectedCardIds: [longhun.validCardIds[0]],
              viewAsCardName: 'tao',
            };
          }
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    expect(p2.maxHp).toBe(2);
    expect(p2.hp).toBe(2);
    expect(engine.modifiers.getMaxHandCards(engine.state, p2)).toBe(4);

    // Locked skill persists even if non-locked skills are sealed!
    p2.turnFlags['sealed_non_locked'] = true;
    expect(engine.modifiers.getMaxHandCards(engine.state, p2)).toBe(4);
    delete p2.turnFlags['sealed_non_locked'];

    // Stack 2 cards on top of drawPile: first is ♥ (drawn on entering_dying -> used via 龙魂 to self-save!),
    // second is ♣ (drawn on leaving_dying!).
    const rescueHeart = makeCard('jj_heart', 'shan', 'heart', 2);
    const leaveCard = makeCard('jj_leave', 'sha', 'club', 5, 'normal');
    engine.pile.putOnTop(engine.state, [rescueHeart, leaveCard]);

    p2.hand = [];
    await dealDamage(engine, { source: p1, target: p2, amount: 2 });

    expect(p2.alive).toBe(true);
    expect(p2.hp).toBe(1);
    expect(p2.dying).toBe(false);
    // Rescue heart was spent to save; leaveCard was drawn on leaving_dying
    expect(p2.hand.map((c) => c.id)).toEqual(['jj_leave']);
  });

  it('龙魂 converts 1~2 ♥ cards (hand+equip) into 【桃】: 2 cards heal +2 in play phase AND +2 in dying rescue (-1 HP -> 1 HP)', async () => {
    const { engine } = createStarHarness(
      ['shen_zhaoyun', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'use_or_play_card' && req.reason === 'peach_save') {
          const longhun = req.usableViewAsSkills.find(
            (s) => s.skillId === 'longhun' && s.viewAsCardName === 'tao'
          );
          if (longhun && longhun.validCardIds.length >= 2) {
            return {
              kind: 'use_or_play_card',
              requestId: req.requestId,
              skillId: 'longhun',
              selectedCardIds: longhun.validCardIds.slice(0, 2),
              viewAsCardName: 'tao',
            };
          }
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    // Play phase 2-card heart (1 hand + 1 equip) -> heals +2 HP!
    p1.maxHp = 4;
    p1.hp = 1;
    const hHand = makeCard('lh_h1', 'sha', 'heart', 10, 'normal');
    const hEquip = makeCard('lh_h2', 'chitu', 'heart', 5);
    p1.hand.push(hHand);
    p1.equips.minusHorse = hEquip;

    const { options, skillMap } = getUsablePlayPhaseSkills(engine, p1);
    const taoOpt = options.find(
      (o) => o.skillId === 'longhun' && o.viewAsCardName === 'tao'
    );
    expect(taoOpt).toBeDefined();
    expect(taoOpt!.maxCards).toBe(2);
    expect(taoOpt!.validCardIds.sort()).toEqual(['lh_h1', 'lh_h2']);

    const skill = skillMap.get('longhun')!;
    const vTao = skill.viewAs!.buildVirtualCard(
      { engine, state: engine.state, owner: p1, skillId: 'longhun' },
      [hHand, hEquip],
      'tao'
    )!;
    await useCard(engine, p1, vTao, [], { viewAsSkill: skill });
    expect(p1.hp).toBe(3); // 1 + 2 = 3!
    expect(p1.hand).toHaveLength(0);
    expect(p1.equips.minusHorse).toBeNull();

    // Dying rescue: drop from 2 HP to -1 HP (3 damage), rescue with 2 hearts in ONE response (+2 heal -> +1 HP)!
    p1.maxHp = 2;
    p1.hp = 2;
    p1.hand = [
      makeCard('d_h1', 'shan', 'heart', 2),
      makeCard('d_h2', 'wuzhong_shengyou', 'heart', 7),
    ];
    await dealDamage(engine, { source: p2, target: p1, amount: 3 });
    expect(p1.alive).toBe(true);
    expect(p1.hp).toBe(1); // -1 + 2 = 1!
  });

  it('龙魂 converts 1~2 ♦ cards into 火【杀】 (2 cards deal +1 fire damage, stacks with 藤甲 +1 = 3) and supports playing ♦ as 【杀】 against 南蛮入侵', async () => {
    const { engine } = createStarHarness(
      ['shen_zhaoyun', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'use_or_play_card' && req.reason === 'sha') {
          const longhun = req.usableViewAsSkills.find(
            (s) => s.skillId === 'longhun' && s.viewAsCardName === 'sha'
          );
          if (longhun) {
            return {
              kind: 'use_or_play_card',
              requestId: req.requestId,
              skillId: 'longhun',
              selectedCardIds: [longhun.validCardIds[0]],
              viewAsCardName: 'sha',
            };
          }
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    const d1 = makeCard('d1', 'shan', 'diamond', 3);
    const d2 = makeCard('d2', 'fangtian_huaji', 'diamond', 12);
    p1.hand.push(d1);
    p1.equips.weapon = d2;
    p2.equips.armor = makeCard('tj', 'tengjia', 'spade', 2);

    const { options, skillMap } = getUsablePlayPhaseSkills(engine, p1);
    const shaOpt = options.find(
      (o) => o.skillId === 'longhun' && o.viewAsCardName === 'sha'
    );
    expect(shaOpt).toBeDefined();
    expect(shaOpt!.viewAsElement).toBe('fire');
    expect(shaOpt!.maxCards).toBe(2);

    const skill = skillMap.get('longhun')!;
    const vFireSha = skill.viewAs!.buildVirtualCard(
      { engine, state: engine.state, owner: p1, skillId: 'longhun' },
      [d1, d2],
      'sha'
    )!;
    await useCard(engine, p1, vFireSha, ['p2'], { viewAsSkill: skill });

    // Base 1 + 2-card 龙魂 1 + 藤甲 fire 1 = 3 damage!
    expect(p2.hp).toBe(1);

    // 1-card ♦ as 【杀】 response to 南蛮入侵
    p1.hand = [makeCard('d_nm', 'tao', 'diamond', 12)];
    const nanman = makeCard('nm', 'nanman_ruqin', 'spade', 7);
    p2.hand.push(nanman);
    await useCard(engine, p2, cardToVirtualCard(nanman), []);
    expect(p1.hp).toBe(2); // Undamaged
    expect(p1.hand).toHaveLength(0);
  });

  it('龙魂 converts 1~2 ♣ cards into 【闪】 and 1~2 ♠ cards into 【无懈可击】, discarding 1 card from active turn player on 2-card use', async () => {
    const { engine } = createStarHarness(
      ['blank', 'shen_zhaoyun'],
      (pid, req) => {
        if (pid === 'p2' && req.kind === 'use_or_play_card') {
          const lh = req.usableViewAsSkills.find((s) => s.skillId === 'longhun');
          if (lh) {
            return {
              kind: 'use_or_play_card',
              requestId: req.requestId,
              skillId: 'longhun',
              // Always use all available (1 or 2)
              selectedCardIds: lh.validCardIds.slice(0, lh.maxCards),
              viewAsCardName: lh.viewAsCardName,
            };
          }
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    engine.state.turn.activePlayerId = 'p1';

    // 1. 2-card ♣ -> 【闪】: dodges p1's 杀 AND discards 1 card from p1!
    const p1Sha = makeCard('p1_sha', 'sha', 'heart', 10, 'normal');
    const p1Spare = makeCard('p1_spare', 'tao', 'heart', 6);
    p1.hand.push(p1Sha, p1Spare);
    p2.hand.push(
      makeCard('c1', 'sha', 'club', 3, 'normal'),
      makeCard('c2', 'jiu', 'club', 9)
    );

    await useCard(engine, p1, cardToVirtualCard(p1Sha), ['p2']);
    expect(p2.hp).toBe(2); // Dodged!
    expect(p2.hand).toHaveLength(0);
    expect(p1.hand).toHaveLength(0); // p1Spare discarded by 2-card 龙魂!

    // 2. 2-card ♠ -> 【无懈可击】: nullifies p1's 无中生有 AND discards 1 card from p1!
    expect(hasUsableNullification(engine, p2)).toBe(false); // 0ms fast skip when no spades
    const s1 = makeCard('s1', 'sha', 'spade', 7, 'normal');
    const s2 = makeCard('s2', 'jueying', 'spade', 5);
    p2.hand.push(s1);
    p2.equips.plusHorse = s2;
    expect(hasUsableNullification(engine, p2)).toBe(true);

    const p1Wz = makeCard('p1_wz', 'wuzhong_shengyou', 'heart', 7);
    const p1Equip = makeCard('p1_eq', 'chitu', 'heart', 5);
    p1.hand.push(p1Wz);
    p1.equips.minusHorse = p1Equip;

    await useCard(engine, p1, cardToVirtualCard(p1Wz), []);
    expect(p1.hand).toHaveLength(0); // 无中生有 was nullified (drew 0!)
    expect(p1.equips.minusHorse).toBeNull(); // p1Equip discarded by 2-card 龙魂 无懈!
    expect(p2.hand).toHaveLength(0);
    expect(p2.equips.plusHorse).toBeNull();

    // 3. 1-card ♣ -> 【闪】 dodges without discarding p1's card; 2-card ♣ against 万箭齐发 DOES discard!
    const p1Sha2 = makeCard('p1_sha2', 'sha', 'spade', 9, 'normal');
    const p1Keep = makeCard('p1_keep', 'tao', 'heart', 5);
    p1.hand.push(p1Sha2, p1Keep);
    p2.hand.push(makeCard('c_one', 'sha', 'club', 4, 'normal'));
    await useCard(engine, p1, cardToVirtualCard(p1Sha2), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(p2.hp).toBe(2);
    expect(p1.hand.map((c) => c.id)).toEqual(['p1_keep']); // NOT discarded on 1-card 龙魂!

    const wanjian = makeCard('p1_wj', 'wanjian_qifa', 'heart', 1);
    p1.hand.push(wanjian);
    p2.hand.push(
      makeCard('c_wj1', 'sha', 'club', 6, 'normal'),
      makeCard('c_wj2', 'jiu', 'club', 9)
    );
    await useCard(engine, p1, cardToVirtualCard(wanjian), []);
    expect(p2.hp).toBe(2);
    expect(p1.hand).toHaveLength(0); // p1Keep discarded by 2-card ♣ 龙魂!
  });
});

// ============================================================================
// 4. 神甘宁（魄袭 + 劫营）
// ============================================================================

describe('神甘宁 — 魄袭 (poxi) & 劫营 (jieying)', () => {
  it('starts at 3/6 HP, exposes target hand via tempHandPeek ONLY during 魄袭, and handles all 5 discard outcomes (0/1/2/3/4 self cards) + <4 suits', async () => {
    let desiredSelfCount = 0;
    let sawPeekDuringPicker = false;

    const { engine } = createStarHarness(
      ['shen_ganning', 'blank'],
      (pid, req, eng) => {
        if (pid === 'p1' && req.kind === 'card_picker' && req.reason === 'poxi') {
          const view = eng.projectState('p1');
          sawPeekDuringPicker = Boolean(view.self.knownOtherHands?.['p2']);

          const targetSec = req.sections.find((s) => s.ownerPlayerId === 'p2')!;
          const selfSec = req.sections.find((s) => s.ownerPlayerId === 'p1')!;

          // Pick `desiredSelfCount` distinct suits from self and remaining (4 - desiredSelfCount) from target
          const picks: string[] = [];
          const usedSuits = new Set<string>();
          for (const item of selfSec.items) {
            if (picks.length >= desiredSelfCount) break;
            if (item.card && !usedSuits.has(item.card.suit)) {
              usedSuits.add(item.card.suit);
              picks.push(item.pickId);
            }
          }
          for (const item of targetSec.items) {
            if (picks.length >= 4) break;
            if (item.card && !usedSuits.has(item.card.suit)) {
              usedSuits.add(item.card.suit);
              picks.push(item.pickId);
            }
          }

          return {
            kind: 'card_picker',
            requestId: req.requestId,
            selectedPickIds: picks,
          };
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    expect(p1.hp).toBe(3);
    expect(p1.maxHp).toBe(6);

    const runPoxi = async (selfCnt: number) => {
      desiredSelfCount = selfCnt;
      p1.phaseFlags = {};
      p1.turnFlags = {};
      engine.state.turn.endPlayPhase = false;
      const { skillMap } = getUsablePlayPhaseSkills(engine, p1);
      const poxi = skillMap.get('poxi')!;
      await poxi.active!.execute(
        { engine, state: engine.state, owner: p1, skillId: 'poxi' },
        { selectedCards: [], targetIds: ['p2'] }
      );
    };

    const fourSuitSet = (prefix: string) => [
      makeCard(`${prefix}_s`, 'sha', 'spade', 7, 'normal'),
      makeCard(`${prefix}_h`, 'tao', 'heart', 4),
      makeCard(`${prefix}_c`, 'jiu', 'club', 9),
      makeCard(`${prefix}_d`, 'shan', 'diamond', 2),
    ];

    // Outcome 0: 0 self + 4 target -> lose 1 maxHp (6 -> 5)
    p1.hand = fourSuitSet('o0_p1');
    p2.hand = fourSuitSet('o0_p2');
    await runPoxi(0);
    expect(sawPeekDuringPicker).toBe(true);
    expect(engine.projectState('p1').self.knownOtherHands).toBeUndefined(); // Cleared!
    expect(p1.maxHp).toBe(5);
    expect(p1.hp).toBe(3);
    expect(p2.hand).toHaveLength(0);

    // Outcome 1: 1 self + 3 target -> endPlayPhase = true & maxHandCards - 1 this turn
    p1.hand = fourSuitSet('o1_p1');
    p2.hand = fourSuitSet('o1_p2');
    await runPoxi(1);
    expect(engine.state.turn.endPlayPhase).toBe(true);
    expect(engine.modifiers.getMaxHandCards(engine.state, p1)).toBe(p1.hp - 1);
    expect(p1.hand).toHaveLength(3);
    expect(p2.hand).toHaveLength(1);

    // Outcome 2: 2 self + 2 target -> no extra effect
    p1.hand = fourSuitSet('o2_p1');
    p2.hand = fourSuitSet('o2_p2');
    const hpBefore2 = p1.hp;
    const maxHpBefore2 = p1.maxHp;
    await runPoxi(2);
    expect(p1.hp).toBe(hpBefore2);
    expect(p1.maxHp).toBe(maxHpBefore2);
    expect(engine.state.turn.endPlayPhase).toBe(false);
    expect(p1.hand).toHaveLength(2);
    expect(p2.hand).toHaveLength(2);

    // Outcome 3: 3 self + 1 target -> recover 1 HP (3 -> 4)
    p1.hand = fourSuitSet('o3_p1');
    p2.hand = fourSuitSet('o3_p2');
    await runPoxi(3);
    expect(p1.hp).toBe(4);
    expect(p1.hand).toHaveLength(1);
    expect(p2.hand).toHaveLength(3);

    // Outcome 4: 4 self + 0 target -> draw 4 cards (4 - 4 + 4 = 4)
    p1.hand = fourSuitSet('o4_p1');
    p2.hand = fourSuitSet('o4_p2');
    await runPoxi(4);
    expect(p1.hand).toHaveLength(4);
    expect(p2.hand).toHaveLength(4);

    // Edge case: < 4 combined suits -> human receives read-only peek prompt (maxSelect=0), AI skips cleanly, peek cleared
    p1.hand = [makeCard('u1', 'sha', 'spade', 7, 'normal')];
    p2.hand = [makeCard('u2', 'sha', 'spade', 8, 'normal')];
    await runPoxi(0);
    expect(p1.hand).toHaveLength(1);
    expect(p2.hand).toHaveLength(1);
    expect(engine.projectState('p1').self.knownOtherHands).toBeUndefined();

    // Verify human receives read-only peek with target hand faceUp when < 4 suits
    let peekSawTargetCard = false;
    let peekMaxSelect = -1;
    const { engine: humanEng } = createStarHarness(
      ['shen_ganning', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'card_picker' && req.maxSelect === 0) {
          peekMaxSelect = req.maxSelect;
          peekSawTargetCard = Boolean(
            req.sections[0]?.items[0]?.faceUp &&
              req.sections[0]?.items[0]?.card?.id === 'peek_only_card'
          );
          return {
            kind: 'card_picker',
            requestId: req.requestId,
            selectedPickIds: [],
          };
        }
        return undefined;
      }
    );
    const [hp1, hp2] = humanEng.state.players;
    hp1.hand = [makeCard('self_sp', 'sha', 'spade', 7, 'normal')];
    hp2.hand = [makeCard('peek_only_card', 'tao', 'spade', 8)];
    const poxiDef = getUsablePlayPhaseSkills(humanEng, hp1).skillMap.get('poxi')!;
    await poxiDef.active!.execute(
      { engine: humanEng, state: humanEng.state, owner: hp1, skillId: 'poxi' },
      { selectedCards: [], targetIds: ['p2'] }
    );
    expect(peekMaxSelect).toBe(0);
    expect(peekSawTargetCard).toBe(true);
    expect(humanEng.projectState('p1').self.knownOtherHands).toBeUndefined();

    // Verify HeuristicAI / timeout legally resolves a read-only peek card_picker (minSelect=0, maxSelect=0)
    const peekReq = {
      kind: 'card_picker' as const,
      requestId: 'req_peek_timeout',
      playerId: 'p1',
      timeoutMs: 30_000,
      promptText: 'peek',
      cancellable: true,
      reason: 'custom' as const,
      titleZh: '魄袭 · 观看手牌',
      minSelect: 0,
      maxSelect: 0,
      sections: [
        {
          sectionId: 'p2_hand',
          ownerPlayerId: 'p2',
          zone: 'hand' as const,
          labelZh: '对手手牌',
          items: [
            {
              pickId: 'pick_1',
              faceUp: true,
              card: makeCard('peek_c', 'tao', 'spade', 8),
            },
          ],
        },
      ],
    };
    const aiPeekResp = humanEng.computeAiResponse('p1', peekReq);
    expect(aiPeekResp.selectedPickIds).toEqual([]);
    expect(humanEng.validateResponse('p1', peekReq, aiPeekResp).valid).toBe(true);
  });

  it('劫营 acquires 营 at game_start, grants +1 draw/+1 slash/+1 handLimit to holder, transfers at end phase, and steals ALL target hand cards at target end phase', async () => {
    const { engine } = createStarHarness(
      ['shen_ganning', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'play_phase') {
          return { kind: 'play_phase', requestId: req.requestId, action: 'end_phase' };
        }
        if (pid === 'p2' && req.kind === 'play_phase') {
          return { kind: 'play_phase', requestId: req.requestId, action: 'end_phase' };
        }
        if (
          pid === 'p1' &&
          req.kind === 'choose_option' &&
          req.reason === 'jieying_transfer'
        ) {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;

    // 1. game_start grants 营 to 神甘宁 (boolean true so UI renders clean 营 badge, not "营 1")
    await engine.events.emit(engine, 'game_start', {});
    expect(hasYingMark(p1)).toBe(true);
    expect(p1.marks[YING_MARK_KEY]?.value).toBe(true);
    expect(hasYingMark(p2)).toBe(false);

    // Verify bonuses while 神甘宁 holds 营: draw +1 (3), slash limit +1 (2), maxHand +1 (3+1=4)
    expect(engine.modifiers.getExtraDrawCount(engine.state, p1)).toBe(1);
    expect(engine.modifiers.getSlashLimit(engine.state, p1)).toBe(2);
    expect(engine.modifiers.getMaxHandCards(engine.state, p1)).toBe(4);
    expect(engine.modifiers.getExtraDrawCount(engine.state, p2)).toBe(0);

    // 2. Run 神甘宁's turn: draws 3 cards in draw phase, ends play phase, transfers 营 to p2 at end phase
    p1.hand = [];
    await executeTurn(engine, p1);
    expect(p1.hand).toHaveLength(3); // Drew 2 + 1 = 3 cards
    expect(hasYingMark(p1)).toBe(false);
    expect(hasYingMark(p2)).toBe(true);

    // Verify bonuses moved to p2!
    expect(engine.modifiers.getExtraDrawCount(engine.state, p1)).toBe(0);
    expect(engine.modifiers.getSlashLimit(engine.state, p1)).toBe(1);
    expect(engine.modifiers.getExtraDrawCount(engine.state, p2)).toBe(1);
    expect(engine.modifiers.getSlashLimit(engine.state, p2)).toBe(2);
    expect(engine.modifiers.getMaxHandCards(engine.state, p2)).toBe(5); // p2 hp=4 + 1 = 5

    // 3. Run p2's turn: p2 starts with 1 card, draws 3 -> has 4 cards (<= handLimit 5, keeps all 4),
    //    then at p2's end phase 神甘宁 reclaims 营 and steals ALL 4 hand cards!
    p2.hand = [makeCard('p2_keep', 'tao', 'heart', 4)];
    const p1HandBeforeSteal = p1.hand.length;
    await executeTurn(engine, p2);

    expect(hasYingMark(p2)).toBe(false);
    expect(hasYingMark(p1)).toBe(true);
    expect(p2.hand).toHaveLength(0);
    expect(p1.hand).toHaveLength(p1HandBeforeSteal + 4);
    expect(p1.hand.map((c) => c.id)).toContain('p2_keep');
  });
});

// ============================================================================
// 5. 许攸（成略 + 恃才 + 寸目）
// ============================================================================

describe('许攸 — 成略 (chenglue), 恃才 (shicai), 寸目 (cunmu)', () => {
  it('寸目 always draws from the bottom of drawPile (locked even when non-locked skills are sealed)', async () => {
    const { engine } = createStarHarness(['xuyou', 'blank']);
    const [p1] = engine.state.players;
    p1.turnFlags['sealed_non_locked'] = true;

    const topCard = makeCard('top_c', 'tao', 'heart', 3);
    const botCard = makeCard('bot_c', 'wuzhong_shengyou', 'heart', 7);
    engine.pile.putOnTop(engine.state, [topCard]);
    engine.pile.putOnBottom(engine.state, [botCard]);

    const drawn = await drawCards(engine, p1, 1, { reason: 'test' });
    expect(drawn.map((c) => c.id)).toEqual(['bot_c']);
    expect(engine.state.drawPile[0].id).toBe('top_c');
  });

  it('成略 switches yang (draw 1, discard 2) <-> yin (draw 2, discard 1) and grants unlimited distance & slash count for discarded suits', async () => {
    const { engine } = createStarHarness(
      ['xuyou', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_cards' && req.reason === 'discard_cost') {
          // Discard specifically 'cl_d1' and 'cl_d2' on yang, or first card on yin
          const preferred = ['cl_d1', 'cl_d2'].filter((id) =>
            req.validCardIds.includes(id)
          );
          if (preferred.length === req.minCount) {
            return {
              kind: 'choose_cards',
              requestId: req.requestId,
              selectedCardIds: preferred,
            };
          }
          return {
            kind: 'choose_cards',
            requestId: req.requestId,
            selectedCardIds: req.validCardIds.slice(0, req.minCount),
          };
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    expect(p1.switchStates['chenglue']).toBe('yang');

    // Put +1 horse on p2 so distance p1->p2 = 2 (out of normal attackRange 1 and 顺手牵羊 range 1!)
    p2.equips.plusHorse = makeCard('p2_horse', 'jueying', 'spade', 5);
    p2.hand.push(makeCard('p2_h', 'tao', 'heart', 3));

    const clD1 = makeCard('cl_d1', 'shan', 'spade', 2);
    const clD2 = makeCard('cl_d2', 'shan', 'heart', 2);
    const spadeSha1 = makeCard('sp_sha1', 'sha', 'spade', 7, 'normal');
    const spadeSha2 = makeCard('sp_sha2', 'sha', 'spade', 8, 'normal');
    const heartShun = makeCard('ht_shun', 'shunshou_qianyang', 'heart', 3);
    const clubSha = makeCard('cl_sha', 'sha', 'club', 9, 'normal');
    p1.hand.push(clD1, clD2, spadeSha1, spadeSha2, heartShun, clubSha);

    // Stack a specific bottom card for yang's draw 1
    const yangBot = makeCard('yang_bot', 'jiu', 'diamond', 9);
    engine.pile.putOnBottom(engine.state, [yangBot]);

    // Execute 成略 (阳): draw 1 from bottom, discard 2 (♠ & ♥) -> switches to yin
    const { skillMap } = getUsablePlayPhaseSkills(engine, p1);
    const chenglue = skillMap.get('chenglue')!;
    await chenglue.active!.execute(
      { engine, state: engine.state, owner: p1, skillId: 'chenglue' },
      { selectedCards: [], targetIds: [] }
    );

    expect(p1.switchStates['chenglue']).toBe('yin');
    expect(p1.hand.map((c) => c.id)).toContain('yang_bot');
    expect(p1.marks[CHENGLUE_SUITS_MARK_KEY]).toBeDefined();

    // Check playable options with distance=2!
    const playable = getPlayableCardOptions(engine, p1);
    const playableIds = playable.map((o) => o.cardId);
    // ♠杀 and ♥顺手牵羊 bypass distance=2! ♣杀 does NOT!
    expect(playableIds).toContain('sp_sha1');
    expect(playableIds).toContain('sp_sha2');
    expect(playableIds).toContain('ht_shun');
    expect(playableIds).not.toContain('cl_sha');

    // Use TWO ♠杀 in the same play phase despite slashLimit = 1!
    await useCard(engine, p1, cardToVirtualCard(spadeSha1), ['p2']);
    await useCard(engine, p1, cardToVirtualCard(spadeSha2), ['p2']);
    expect(p2.hp).toBe(2); // Hit twice!
    expect(engine.state.turn.slashUsedCount).toBe(0); // Unlimited-count 杀 did not consume quota!

    // End turn -> chenglue suits mark & turnFlags cleared
    await engine.events.emit(engine, 'turn_end', { player: p1 });
    p1.turnFlags = {};
    p1.phaseFlags = {};
    expect(p1.marks[CHENGLUE_SUITS_MARK_KEY]).toBeUndefined();

    // Turn 2: 成略 (阴): draw 2 from bottom, discard 1 -> switches back to yang
    const yinBot1 = makeCard('yin_bot1', 'tao', 'diamond', 6);
    const yinBot2 = makeCard('yin_bot2', 'tao', 'club', 6);
    engine.pile.putOnBottom(engine.state, [yinBot2, yinBot1]); // pop takes yinBot1 then yinBot2
    const handBeforeYin = p1.hand.length;

    await chenglue.active!.execute(
      { engine, state: engine.state, owner: p1, skillId: 'chenglue' },
      { selectedCards: [], targetIds: [] }
    );
    expect(p1.switchStates['chenglue']).toBe('yang');
    expect(p1.hand.length).toBe(handBeforeYin + 2 - 1);
  });

  it('恃才 triggers once per category per turn (basic/trick/equip), puts card on TOP and draws 1 from BOTTOM, handles response 闪, respects decline, and ignores cards stolen from processing', async () => {
    let acceptShicai = true;
    const shicaiPromptCount = { count: 0 };

    const { engine } = createStarHarness(
      ['xuyou', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'shicai') {
          shicaiPromptCount.count += 1;
          return {
            kind: 'choose_option',
            requestId: req.requestId,
            optionId: acceptShicai ? 'yes' : 'no',
          };
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    p1.hp = 2; // Injured so 桃 and 白银狮子 heal work
    p2.maxHp = 10;
    p2.hp = 10;

    // 1. First BASIC (桃) -> put on TOP of drawPile, draw 1 from BOTTOM!
    const bot1 = makeCard('sc_bot1', 'sha', 'club', 5, 'normal');
    engine.pile.putOnBottom(engine.state, [bot1]);
    const tao = makeCard('sc_tao', 'tao', 'heart', 4);
    p1.hand.push(tao);

    await useCard(engine, p1, cardToVirtualCard(tao), []);
    expect(engine.state.drawPile[0].id).toBe('sc_tao'); // Placed on TOP!
    expect(p1.hand.map((c) => c.id)).toContain('sc_bot1'); // Drew from BOTTOM!
    expect(shicaiPromptCount.count).toBe(1);

    // 2. Second BASIC (杀) in same turn -> MUST NOT trigger 恃才!
    const sha2 = makeCard('sc_sha2', 'sha', 'spade', 7, 'normal');
    p1.hand.push(sha2);
    await useCard(engine, p1, cardToVirtualCard(sha2), ['p2']);
    expect(shicaiPromptCount.count).toBe(1);

    // 3. First TRICK (无中生有) -> triggers 恃才!
    const bot2 = makeCard('sc_bot2', 'shan', 'diamond', 3);
    const bot3 = makeCard('sc_bot3', 'shan', 'diamond', 4);
    const bot4 = makeCard('sc_bot4', 'jiu', 'club', 9);
    // 无中 draws 2 (bot4, bot3), then 恃才 draws 1 (bot2)
    engine.pile.putOnBottom(engine.state, [bot2, bot3, bot4]);
    const wz = makeCard('sc_wz', 'wuzhong_shengyou', 'heart', 7);
    p1.hand.push(wz);
    await useCard(engine, p1, cardToVirtualCard(wz), []);
    expect(engine.state.drawPile[0].id).toBe('sc_wz');
    expect(shicaiPromptCount.count).toBe(2);

    // 4. First EQUIP (白银狮子) -> triggers 恃才: moves from equip to TOP, heals 1 HP (if injured), draws 1!
    p1.hp = 2;
    const lion = makeCard('sc_lion', 'baiyin_shizi', 'club', 1);
    p1.hand.push(lion);
    await useCard(engine, p1, cardToVirtualCard(lion), []);
    expect(p1.equips.armor).toBeNull();
    expect(engine.state.drawPile[0].id).toBe('sc_lion');
    expect(p1.hp).toBe(3); // 白银狮子 equip-lost heal!
    expect(shicaiPromptCount.count).toBe(3);

    // 5. New turn: DECLINE 恃才 on first basic -> second basic STILL does not trigger!
    p1.turnFlags = {};
    acceptShicai = false;
    const jiu1 = makeCard('sc_jiu', 'jiu', 'spade', 9);
    const shaNext = makeCard('sc_sha_next', 'sha', 'heart', 10, 'normal');
    p1.hand.push(jiu1, shaNext);
    await useCard(engine, p1, cardToVirtualCard(jiu1), []);
    expect(shicaiPromptCount.count).toBe(4);
    await useCard(engine, p1, cardToVirtualCard(shaNext), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(shicaiPromptCount.count).toBe(4); // Did NOT prompt on 2nd basic!

    // 6. Opponent's turn: 许攸 responds with 【闪】 -> 恃才 puts 【闪】 on TOP & draws 1 from BOTTOM!
    p1.turnFlags = {};
    engine.state.turn.activePlayerId = 'p2';
    acceptShicai = true;
    const respShan = makeCard('sc_rshan', 'shan', 'diamond', 2);
    p1.hand = [respShan];
    const enemySha = makeCard('e_sha_sc', 'sha', 'spade', 8, 'normal');
    p2.hand.push(enemySha);
    await useCard(engine, p2, cardToVirtualCard(enemySha), ['p1']);
    expect(engine.state.drawPile[0].id).toBe('sc_rshan');
    expect(shicaiPromptCount.count).toBe(5);

    // 7. Card stolen from processing before card_use_end (e.g. 界曹操 奸雄) -> 恃才 must NOT rip it out of enemy hand!
    p1.turnFlags = {};
    engine.state.turn.activePlayerId = 'p1';
    engine.events.on('after_damage', 'mock_jianxiong_steal', async (eng, ev) => {
      if (ev.target.playerId === 'p2' && ev.sourceCards[0]) {
        await moveCards(eng, [
          {
            card: ev.sourceCards[0],
            fromZone: 'processing',
            toPlayerId: 'p2',
            toZone: 'hand',
            reason: 'mock_jianxiong',
          },
        ]);
      }
    });
    const stolenSha = makeCard('sc_stolen', 'sha', 'spade', 10, 'normal');
    p1.hand = [stolenSha];
    p2.hand = [];
    await useCard(engine, p1, cardToVirtualCard(stolenSha), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(p2.hand.map((c) => c.id)).toEqual(['sc_stolen']);
    expect(engine.state.drawPile[0].id).not.toBe('sc_stolen');
    expect(shicaiPromptCount.count).toBe(5); // Not prompted because card left processing!
  });
});

// ============================================================================
// 6. 留赞（奋音）
// ============================================================================

describe('留赞 — 奋音 (fenyin)', () => {
  it('draws 1 on alternating red/black uses on own turn, skips same color & colorless, updates last color even when declined, ignores opponent turn, and resets on turn_end', async () => {
    let acceptFenyin = true;
    let fenyinPrompts = 0;

    const { engine } = createStarHarness(
      ['liuzan', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'fenyin') {
          fenyinPrompts += 1;
          return {
            kind: 'choose_option',
            requestId: req.requestId,
            optionId: acceptFenyin ? 'yes' : 'no',
          };
        }
        return undefined;
      }
    );

    const [p1, p2] = engine.state.players;
    p1.hp = 3; // allow 桃
    p2.hp = 10;
    p2.maxHp = 10;

    // 1. Red ♥ (1st card of turn) -> no draw, marks red
    const c1 = makeCard('lz1', 'tao', 'heart', 4);
    p1.hand = [c1];
    await useCard(engine, p1, cardToVirtualCard(c1), []);
    expect(fenyinPrompts).toBe(0);
    expect(p1.hand).toHaveLength(0);
    expect(p1.marks[FENYIN_COLOR_MARK_KEY]?.value).toBe('红');

    // 2. Red ♦ (same color) -> no draw
    const c2 = makeCard('lz2', 'sha', 'diamond', 7, 'normal');
    p1.hand = [c2];
    await useCard(engine, p1, cardToVirtualCard(c2), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(fenyinPrompts).toBe(0);
    expect(p1.hand).toHaveLength(0);

    // 3. Black ♠ (different color!) -> draws 1 card!
    const c3 = makeCard('lz3', 'sha', 'spade', 8, 'normal');
    p1.hand = [c3];
    await useCard(engine, p1, cardToVirtualCard(c3), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(fenyinPrompts).toBe(1);
    expect(p1.hand).toHaveLength(1);
    expect(p1.marks[FENYIN_COLOR_MARK_KEY]?.value).toBe('黑');

    // 4. Red ♥ (different color!) -> draws 1 card!
    const c4 = makeCard('lz4', 'sha', 'heart', 10, 'normal');
    p1.hand = [c4];
    await useCard(engine, p1, cardToVirtualCard(c4), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(fenyinPrompts).toBe(2);
    expect(p1.hand).toHaveLength(1);

    // 5. Black ♣ while declining 奋音 -> 0 draw, BUT last color still becomes black!
    acceptFenyin = false;
    const c5 = makeCard('lz5', 'sha', 'club', 9, 'normal');
    p1.hand = [c5];
    await useCard(engine, p1, cardToVirtualCard(c5), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(fenyinPrompts).toBe(3);
    expect(p1.hand).toHaveLength(0);
    expect(p1.marks[FENYIN_COLOR_MARK_KEY]?.value).toBe('黑');

    // 6. Red ♦ with acceptFenyin = true -> differs from declined black -> draws 1!
    acceptFenyin = true;
    const c6 = makeCard('lz6', 'sha', 'diamond', 8, 'normal');
    p1.hand = [c6];
    await useCard(engine, p1, cardToVirtualCard(c6), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(fenyinPrompts).toBe(4);
    expect(p1.hand).toHaveLength(1);

    // 7. Colorless virtual 杀 (丈八蛇矛 1 red + 1 black) -> color 'none' -> no draw & breaks chain
    p1.equips.weapon = makeCard('lz_zb', 'zhangba_shemao', 'spade', 12);
    const rCard = makeCard('lz_r', 'tao', 'heart', 3);
    const bCard = makeCard('lz_b', 'jiu', 'spade', 3);
    p1.hand = [rCard, bCard];
    const zbSkill = getSkillDef('zhangba_shemao')!;
    const colorlessSha = zbSkill.viewAs!.buildVirtualCard(
      { engine, state: engine.state, owner: p1, skillId: 'zhangba_shemao' },
      [rCard, bCard]
    )!;
    expect(colorlessSha.color).toBe('none');
    await useCard(engine, p1, colorlessSha, ['p2'], { ignoreSlashLimit: true });
    expect(fenyinPrompts).toBe(4);
    expect(p1.hand).toHaveLength(0);

    // 8. Black ♠ right after colorless -> previous was 'none' -> NO draw!
    const c8 = makeCard('lz8', 'sha', 'spade', 10, 'normal');
    p1.hand = [c8];
    await useCard(engine, p1, cardToVirtualCard(c8), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(fenyinPrompts).toBe(4);
    expect(p1.hand).toHaveLength(0);

    // 9. Turn ends -> mark & turnFlags cleared
    await engine.events.emit(engine, 'turn_end', { player: p1 });
    p1.turnFlags = {};
    expect(p1.marks[FENYIN_COLOR_MARK_KEY]).toBeUndefined();

    // 10. Opponent's turn -> using red 闪 then black 无懈 does NOT trigger 奋音
    engine.state.turn.activePlayerId = 'p2';
    p1.hand = [
      makeCard('opp_shan', 'shan', 'diamond', 2),
      makeCard('opp_wx', 'wuxie_keji', 'spade', 11),
    ];
    const p2Sha = makeCard('p2_s', 'sha', 'spade', 7, 'normal');
    const p2Chai = makeCard('p2_c', 'guohe_chaiqiao', 'club', 3);
    p2.hand = [p2Sha, p2Chai];
    await useCard(engine, p2, cardToVirtualCard(p2Sha), ['p1']);
    await useCard(engine, p2, cardToVirtualCard(p2Chai), ['p1']);
    expect(fenyinPrompts).toBe(4); // Zero triggers on opponent's turn!
  });
});

// ============================================================================
// Full 1v1 AI-vs-AI Integration Smoke Matches across ALL 6 Star Generals
// ============================================================================

describe('All 6 Star Generals — Full 1v1 Match Integration', () => {
  const matchups: [GeneralId, GeneralId, number][] = [
    ['jie_xusheng', 'mou_huangzhong', 20261],
    ['shen_zhaoyun', 'shen_ganning', 20262],
    ['xuyou', 'liuzan', 20263],
  ];

  for (const [g1, g2, seed] of matchups) {
    it(`completes full 1v1 match (${g1} vs ${g2}) with 100% valid responses and clean VictoryResult`, async () => {
      const config: EngineMatchConfig = {
        gameId: `star_duel_${g1}_${g2}`,
        seed,
        roomConfig: {
          ...DEFAULT_ROOM_CONFIG,
          draftMode: 'free_pick',
          mulliganCount: 0,
        },
        players: [
          { playerId: 'ai1', seatIndex: 0, nickname: g1, isAi: true },
          { playerId: 'ai2', seatIndex: 1, nickname: g2, isAi: true },
        ],
      };

      let handle!: ReturnType<typeof createGameEngine>;
      let responseCount = 0;

      const port: InteractionPort = {
        async ask<R extends InteractionRequest>(
          playerId: string,
          request: R
        ): Promise<ResponseForRequest<R>> {
          let resp: InteractionResponse;
          if (request.kind === 'choose_general') {
            resp = {
              kind: 'choose_general',
              requestId: request.requestId,
              generalId: playerId === 'ai1' ? g1 : g2,
            };
          } else {
            resp = handle.computeAiResponse(playerId, request);
          }
          const check = handle.validateResponse(playerId, request, resp);
          expect(check.valid, `Invalid response: ${check.message}`).toBe(true);
          responseCount += 1;
          return resp as ResponseForRequest<R>;
        },
      };

      type InteractionResponse = ResponseForRequest<InteractionRequest>;

      handle = createGameEngine(config, port, {
        onStateChange: () => {},
        onFxEvents: () => {},
      });

      const result = await handle.start();
      expect(result.winnerPlayerIds).toHaveLength(1);
      expect(result.rounds).toBeGreaterThan(0);
      expect(responseCount).toBeGreaterThan(0);
    });
  }

  it('runs simultaneous blind draft (with free_pick collision retry) and simultaneous mulligan prompts', async () => {
    const config: EngineMatchConfig = {
      gameId: 'simultaneous_draft_mulligan',
      seed: 99991,
      roomConfig: {
        ...DEFAULT_ROOM_CONFIG,
        draftMode: 'free_pick',
        allowGeneralDuplicates: false,
        mulliganCount: 1,
      },
      players: [
        { playerId: 'p1', seatIndex: 0, nickname: 'P1', isAi: false },
        { playerId: 'p2', seatIndex: 1, nickname: 'P2', isAi: false },
      ],
    };

    const activeDrafts = new Set<string>();
    const activeMulligans = new Set<string>();
    let sawConcurrentDrafts = false;
    let sawConcurrentMulligans = false;
    let draftRound = 0;

    let releaseDraft!: () => void;
    let draftBarrier = new Promise<void>((r) => {
      releaseDraft = r;
    });

    let releaseMulligan!: () => void;
    const mulliganBarrier = new Promise<void>((r) => {
      releaseMulligan = r;
    });

    let handle!: ReturnType<typeof createGameEngine>;
    const port: InteractionPort = {
      async ask<R extends InteractionRequest>(
        playerId: string,
        request: R
      ): Promise<ResponseForRequest<R>> {
        if (request.kind === 'choose_general') {
          expect(request.alreadyPickedByOthers).toEqual([]);
          activeDrafts.add(playerId);
          if (activeDrafts.size === 2) {
            sawConcurrentDrafts = true;
            draftRound += 1;
            const prevRelease = releaseDraft;
            draftBarrier = new Promise<void>((r) => {
              releaseDraft = r;
            });
            prevRelease();
          } else {
            await draftBarrier;
          }
          // Round 1: both blindly pick jie_xusheng -> triggers collision retry!
          // Round 2: distinct picks -> reveals together!
          const pick: GeneralId =
            draftRound === 1
              ? 'jie_xusheng'
              : playerId === 'p1'
                ? 'jie_xusheng'
                : 'mou_huangzhong';
          activeDrafts.delete(playerId);
          return {
            kind: 'choose_general',
            requestId: request.requestId,
            generalId: pick,
          } as ResponseForRequest<R>;
        }

        if (request.kind === 'mulligan') {
          activeMulligans.add(playerId);
          if (activeMulligans.size === 2) {
            sawConcurrentMulligans = true;
            releaseMulligan();
          } else {
            await mulliganBarrier;
          }
          activeMulligans.delete(playerId);
          return {
            kind: 'mulligan',
            requestId: request.requestId,
            redraw: false,
          } as ResponseForRequest<R>;
        }

        return handle.computeAiResponse(playerId, request);
      },
    };

    handle = createGameEngine(config, port, {
      onStateChange: () => {},
      onFxEvents: () => {},
    });

    const result = await handle.start();
    expect(sawConcurrentDrafts).toBe(true);
    expect(sawConcurrentMulligans).toBe(true);
    expect(draftRound).toBe(2);
    expect(result.winnerPlayerIds).toHaveLength(1);
  });
});
