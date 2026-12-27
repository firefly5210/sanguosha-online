import { describe, expect, it } from 'vitest';
import {
  ALL_GENERAL_METAS,
  DEFAULT_ROOM_CONFIG,
  getGeneralMeta,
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
  CLASSIC_GENERALS,
  GameEngine,
  cardToVirtualCard,
  createCardInstance,
  createGameEngine,
  createJunzhengDeck,
  dealDamage,
  discardCards,
  executeTurn,
  getGeneralDef,
  getPlayableCardOptions,
  getUsablePlayPhaseSkills,
  incrementSkillUsedCount,
  loseHp,
  runJudge,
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

function assignGeneral(
  engine: GameEngine,
  playerId: string,
  generalId: GeneralId
): void {
  const player = engine.state.playerMap.get(playerId)!;
  const meta = getGeneralMeta(generalId);
  player.generalId = generalId;
  player.kingdom = meta.kingdom;
  player.gender = meta.gender;
  player.maxHp = meta.maxHp;
  player.hp = meta.initialHp ?? meta.maxHp;
}

function createClassicHarness(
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

  const players = generals.map((_, idx) => ({
    playerId: `p${idx + 1}`,
    seatIndex: idx,
    nickname: `P${idx + 1}`,
    isAi: false,
  }));

  const config: EngineMatchConfig = {
    gameId: 'test_classic',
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
        const custom = scriptHandler(playerId, request);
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
    onFxEvents: (ev) => fxEvents.push(...ev),
  });

  engineRef.pile.initDeck(engineRef.state, createJunzhengDeck());
  generals.forEach((gid, idx) => assignGeneral(engineRef, `p${idx + 1}`, gid));

  engineRef.state.turn.activePlayerId = 'p1';
  engineRef.state.turn.phase = 'play';
  engineRef.state.roundNumber = 1;

  return { engine: engineRef, fxEvents, prompts };
}

async function invokeActiveSkill(
  engine: GameEngine,
  playerId: string,
  skillId: string,
  selectedCards: CardInstance[],
  targetIds: string[] = []
): Promise<void> {
  const player = engine.state.playerMap.get(playerId)!;
  const { options, skillMap } = getUsablePlayPhaseSkills(engine, player);
  const opt = options.find((o) => o.skillId === skillId);
  expect(opt, `Skill ${skillId} should be usable`).toBeDefined();
  const skill = skillMap.get(skillId)!;
  expect(skill.active).toBeDefined();
  incrementSkillUsedCount(player, skill.id);
  await skill.active!.execute(
    { engine, state: engine.state, owner: player, skillId: skill.id },
    { selectedCards, targetIds }
  );
}

async function invokeViewAsPlay(
  engine: GameEngine,
  playerId: string,
  skillId: string,
  selectedCards: CardInstance[],
  targetIds: string[] = []
): Promise<void> {
  const player = engine.state.playerMap.get(playerId)!;
  const { options, skillMap } = getUsablePlayPhaseSkills(engine, player);
  const opt = options.find((o) => o.skillId === skillId);
  expect(opt, `ViewAs skill ${skillId} should be usable`).toBeDefined();
  const skill = skillMap.get(skillId)!;
  expect(skill.viewAs).toBeDefined();
  const vcard = skill.viewAs!.buildVirtualCard(
    { engine, state: engine.state, owner: player, skillId: skill.id },
    selectedCards,
    opt?.viewAsCardName
  );
  expect(vcard).not.toBeNull();
  await useCard(engine, player, vcard!, targetIds, { viewAsSkill: skill });
}

// ============================================================================
// 0. Registry & Metadata Alignment
// ============================================================================

describe('Classic 12 Generals Registry & ALL_GENERAL_METAS Alignment', () => {
  it('registers all 12 classic generals with 100% matching metadata and skill definitions', () => {
    const classicMetas = ALL_GENERAL_METAS.filter((m) => m.group === 'classic');
    expect(classicMetas).toHaveLength(12);
    expect(CLASSIC_GENERALS).toHaveLength(12);

    for (const meta of classicMetas) {
      const def = getGeneralDef(meta.id);
      expect(def, `General ${meta.id} should be registered`).toBeDefined();
      expect(def!.meta).toEqual(meta);
      expect(def!.skills.map((s) => s.id)).toEqual(meta.skills.map((s) => s.id));
      for (const sm of meta.skills) {
        const sd = def!.skills.find((s) => s.id === sm.id)!;
        expect(sd.nameZh).toBe(sm.nameZh);
        expect(sd.type).toBe(sm.type);
        expect(Boolean(sd.locked)).toBe(Boolean(sm.locked));
        expect(sd.descriptionZh).toBe(sm.descriptionZh);
      }
    }
  });
});

// ============================================================================
// 1. 界孙权 — 制衡
// ============================================================================

describe('界孙权 (jie_sunquan) — 制衡', () => {
  it('discards partial hand cards to draw equal count and limits to once per play phase', async () => {
    const { engine } = createClassicHarness(['jie_sunquan', 'blank']);
    const p1 = engine.state.playerMap.get('p1')!;
    const c1 = makeCard('c1', 'sha', 'spade', 7, 'normal');
    const c2 = makeCard('c2', 'shan', 'diamond', 2);
    const c3 = makeCard('c3', 'tao', 'heart', 4);
    p1.hand.push(c1, c2, c3);

    await invokeActiveSkill(engine, 'p1', 'zhiheng', [c1, c2]);

    // Kept c3 + drew 2 = 3 hand cards (no +1 bonus because c3 remained)
    expect(p1.hand).toHaveLength(3);
    expect(p1.hand.some((c) => c.id === 'c3')).toBe(true);

    // Cannot use 制衡 a second time in the same play phase
    const { options } = getUsablePlayPhaseSkills(engine, p1);
    expect(options.find((o) => o.skillId === 'zhiheng')).toBeUndefined();
  });

  it('draws N+1 cards when discarding ALL hand cards (including mixed with equips)', async () => {
    const { engine } = createClassicHarness(['jie_sunquan', 'blank']);
    const p1 = engine.state.playerMap.get('p1')!;
    const h1 = makeCard('h1', 'sha', 'spade', 7, 'normal');
    const h2 = makeCard('h2', 'shan', 'diamond', 2);
    const eq = makeCard('eq1', 'chitu', 'heart', 5);
    p1.hand.push(h1, h2);
    p1.equips.minusHorse = eq;

    await invokeActiveSkill(engine, 'p1', 'zhiheng', [h1, h2, eq]);

    // Discarded 3 cards including ALL hand cards -> draws 3 + 1 = 4!
    expect(p1.equips.minusHorse).toBeNull();
    expect(p1.hand).toHaveLength(4);
  });

  it('does NOT grant +1 bonus when hand was already empty and only an equip is discarded', async () => {
    const { engine } = createClassicHarness(['jie_sunquan', 'blank']);
    const p1 = engine.state.playerMap.get('p1')!;
    const eq = makeCard('eq1', 'dilu', 'club', 5);
    p1.equips.plusHorse = eq;

    await invokeActiveSkill(engine, 'p1', 'zhiheng', [eq]);

    expect(p1.equips.plusHorse).toBeNull();
    expect(p1.hand).toHaveLength(1); // Only 1 card drawn, NOT 2
  });
});

// ============================================================================
// 2. 界黄盖 — 苦肉 / 诈降
// ============================================================================

describe('界黄盖 (jie_huanggai) — 苦肉 / 诈降', () => {
  it('苦肉 discards 1 card & loses 1 HP -> 诈降 draws 3, grants +1 slash limit, and makes red 杀 unlimited distance & unrespondable', async () => {
    const { engine } = createClassicHarness(['jie_huanggai', 'blank']);
    const [p1, p2] = engine.state.players;
    p2.equips.plusHorse = makeCard('p2_horse', 'jueying', 'spade', 5); // distance = 2 (out of range 1!)
    p2.hand.push(
      makeCard('p2_s1', 'shan', 'diamond', 2),
      makeCard('p2_s2', 'shan', 'heart', 2)
    );

    const cost = makeCard('cost', 'dilu', 'club', 5);
    const redSha1 = makeCard('rs1', 'sha', 'heart', 10, 'normal');
    const redSha2 = makeCard('rs2', 'sha', 'diamond', 7, 'normal');
    p1.equips.plusHorse = cost;
    p1.hand.push(redSha1, redSha2);

    // Before 苦肉: distance 2 > range 1, redSha1 is not playable
    expect(getPlayableCardOptions(engine, p1)).toHaveLength(0);

    await invokeActiveSkill(engine, 'p1', 'kurou', [cost]);

    expect(p1.equips.plusHorse).toBeNull();
    expect(p1.hp).toBe(3); // 4 - 1
    expect(p1.hand).toHaveLength(5); // 2 initial + 3 from 诈降
    expect(engine.modifiers.getSlashLimit(engine.state, p1)).toBe(2);

    // Both red 杀 can reach distance 2 AND bypass p2's 闪!
    const playable = getPlayableCardOptions(engine, p1).map((o) => o.cardId);
    expect(playable).toContain('rs1');
    expect(playable).toContain('rs2');

    await useCard(engine, p1, cardToVirtualCard(redSha1), ['p2']);
    await useCard(engine, p1, cardToVirtualCard(redSha2), ['p2']);

    expect(p2.hp).toBe(2); // Took both hits (2 damage) despite holding 2 闪!
    expect(p2.hand).toHaveLength(2); // Could not use 闪 at all!
  });

  it('诈降 does NOT make black 杀 unrespondable or unlimited distance', async () => {
    const { engine } = createClassicHarness(['jie_huanggai', 'blank']);
    const [p1, p2] = engine.state.players;
    p2.hand.push(makeCard('p2_shan', 'shan', 'diamond', 2));
    const cost = makeCard('cost', 'tao', 'heart', 3);
    const blackSha = makeCard('bs1', 'sha', 'spade', 8, 'normal');
    p1.hand.push(cost, blackSha);

    await invokeActiveSkill(engine, 'p1', 'kurou', [cost]);
    await useCard(engine, p1, cardToVirtualCard(blackSha), ['p2']);

    expect(p2.hand).toHaveLength(0); // p2 dodged the black 杀 with 闪
    expect(p2.hp).toBe(4);
  });

  it('诈降 outside own play phase draws 3 cards per HP lost without granting play-phase slash buffs', async () => {
    const { engine } = createClassicHarness(['blank', 'jie_huanggai']);
    const p2 = engine.state.playerMap.get('p2')!;
    engine.state.turn.activePlayerId = 'p1';
    engine.state.turn.phase = 'play';

    await loseHp(engine, p2, 2);

    expect(p2.hp).toBe(2);
    expect(p2.hand).toHaveLength(6); // 3 * 2 = 6 cards!
    expect(engine.modifiers.getSlashLimit(engine.state, p2)).toBe(1);
    expect(
      engine.modifiers.isUnrespondable(
        engine.state,
        p2,
        engine.state.players[0],
        cardToVirtualCard(makeCard('rs', 'sha', 'heart', 10, 'normal'))
      )
    ).toBe(false);
  });
});

// ============================================================================
// 3. 界马超 — 马术 / 铁骑
// ============================================================================

describe('界马超 (jie_machao) — 马术 / 铁骑', () => {
  it('马术 reduces distance to all other players by 1 (minimum 1)', () => {
    const { engine } = createClassicHarness([
      'jie_machao',
      'blank',
      'blank',
      'blank',
    ]);
    const p2 = engine.state.playerMap.get('p2')!;
    p2.equips.plusHorse = makeCard('h1', 'jueying', 'spade', 5);

    // p1 -> p2: seat 1 + horse 1 - mashu 1 = 1
    expect(engine.seats.getDistance(engine.state, engine.modifiers, 'p1', 'p2')).toBe(1);
    // p1 -> p3: seat 2 - mashu 1 = 1
    expect(engine.seats.getDistance(engine.state, engine.modifiers, 'p1', 'p3')).toBe(1);
    // p1 -> p4: seat 1 - mashu 1 -> clamped to 1
    expect(engine.seats.getDistance(engine.state, engine.modifiers, 'p1', 'p4')).toBe(1);
    // Reverse distance p3 -> p1 is still 2
    expect(engine.seats.getDistance(engine.state, engine.modifiers, 'p3', 'p1')).toBe(2);
  });

  it('铁骑 seals target non-locked skills (preventing 奸雄) and blocks 闪 when target cannot discard matching suit', async () => {
    const { engine } = createClassicHarness(['jie_machao', 'jie_caocao'], (pid, req) => {
      if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'tieqi') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;

    // Stack a ♠ card on top of drawPile for 铁骑 judge
    engine.pile.putOnTop(engine.state, [makeCard('j_spade', 'sha', 'spade', 6, 'normal')]);
    // p2 holds only ♦ 闪 (cannot discard ♠!)
    p2.hand.push(makeCard('p2_shan', 'shan', 'diamond', 3));
    const sha = makeCard('s1', 'sha', 'heart', 10, 'normal');
    p1.hand.push(sha);

    await useCard(engine, p1, cardToVirtualCard(sha), ['p2']);

    expect(p2.hp).toBe(3); // Could NOT dodge with 闪!
    expect(p2.hand).toHaveLength(1); // Did NOT trigger 奸雄 (non-locked skill sealed!)
    expect(engine.modifiers.isNonLockedSkillsDisabled(engine.state, p2)).toBe(true);
    expect(engine.projectState('p1').players[1].sealedNonLocked).toBe(true);
  });

  it('铁骑 allows target to dodge if target discards a matching-suit card (hand or equip)', async () => {
    const { engine } = createClassicHarness(['jie_machao', 'blank'], (pid, req) => {
      if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'tieqi') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      if (pid === 'p2' && req.kind === 'use_or_play_card' && req.reason === 'tieqi_discard') {
        return {
          kind: 'use_or_play_card',
          requestId: req.requestId,
          cardId: 'p2_eq_club',
        };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;

    // Judge flips ♣
    engine.pile.putOnTop(engine.state, [makeCard('j_club', 'sha', 'club', 8, 'normal')]);
    p2.equips.plusHorse = makeCard('p2_eq_club', 'dilu', 'club', 5);
    p2.hand.push(makeCard('p2_shan', 'shan', 'diamond', 4));

    const sha = makeCard('s1', 'sha', 'spade', 9, 'normal');
    p1.hand.push(sha);

    await useCard(engine, p1, cardToVirtualCard(sha), ['p2']);

    expect(p2.equips.plusHorse).toBeNull(); // Discarded ♣ equip to pass 铁骑
    expect(p2.hand).toHaveLength(0); // Then used 闪 to dodge!
    expect(p2.hp).toBe(4);
  });

  it('铁骑 does NOT seal target locked skills (界黄盖 诈降 still works)', async () => {
    const { engine } = createClassicHarness(['jie_machao', 'jie_huanggai'], (pid, req) => {
      if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'tieqi') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    engine.pile.putOnTop(engine.state, [makeCard('j1', 'sha', 'spade', 7, 'normal')]);
    const sha = makeCard('s1', 'sha', 'heart', 10, 'normal');
    p1.hand.push(sha);

    await useCard(engine, p1, cardToVirtualCard(sha), ['p2']);
    expect(engine.modifiers.isNonLockedSkillsDisabled(engine.state, p2)).toBe(true);

    // Locked skill 诈降 MUST still fire when p2 loses HP this turn
    await loseHp(engine, p2, 1);
    expect(p2.hand).toHaveLength(3);
  });
});

// ============================================================================
// 4. SP赵云 — 龙胆 / 冲阵
// ============================================================================

describe('SP赵云 (sp_zhaoyun) — 龙胆 / 冲阵', () => {
  it('龙胆 uses 闪 as 杀 in play phase and 冲阵 steals target hand card BEFORE target can dodge', async () => {
    const { engine } = createClassicHarness(['sp_zhaoyun', 'blank'], (pid, req) => {
      if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'chongzhen') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    const p1Shan = makeCard('p1_shan', 'shan', 'diamond', 2);
    const p2OnlyShan = makeCard('p2_shan', 'shan', 'heart', 2);
    p1.hand.push(p1Shan);
    p2.hand.push(p2OnlyShan);

    await invokeViewAsPlay(engine, 'p1', 'longdan', [p1Shan], ['p2']);

    // 冲阵 stole p2's only 闪 before dodge prompt, so p2 took 1 damage!
    expect(p1.hand.map((c) => c.id)).toEqual(['p2_shan']);
    expect(p2.hand).toHaveLength(0);
    expect(p2.hp).toBe(3);
  });

  it('龙胆 uses 杀 as 闪 to dodge incoming 杀 and 冲阵 steals attacker hand card', async () => {
    const { engine } = createClassicHarness(['blank', 'sp_zhaoyun'], (pid, req) => {
      if (pid === 'p2' && req.kind === 'choose_option' && req.reason === 'chongzhen') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    const p1Sha = makeCard('p1_sha', 'sha', 'spade', 7, 'normal');
    const p1Extra = makeCard('p1_tao', 'tao', 'heart', 4);
    const p2Sha = makeCard('p2_sha', 'sha', 'club', 8, 'normal');
    p1.hand.push(p1Sha, p1Extra);
    p2.hand.push(p2Sha);

    await useCard(engine, p1, cardToVirtualCard(p1Sha), ['p2']);

    expect(p2.hp).toBe(3); // Dodged via 龙胆!
    expect(p1.hand).toHaveLength(0); // p1's remaining card was stolen by 冲阵!
    expect(p2.hand.map((c) => c.id)).toEqual(['p1_tao']);
  });

  it('龙胆 responds to 决斗 (闪 as 杀) & 万箭齐发 (杀 as 闪) and triggers 冲阵', async () => {
    const { engine } = createClassicHarness(['blank', 'sp_zhaoyun'], (pid, req) => {
      if (pid === 'p2' && req.kind === 'choose_option' && req.reason === 'chongzhen') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    const juedou = makeCard('jd1', 'juedou', 'spade', 1);
    const p1Reserve = makeCard('p1_r1', 'tao', 'heart', 6);
    const p2Shan = makeCard('p2_shan', 'shan', 'diamond', 5);
    p1.hand.push(juedou, p1Reserve);
    p2.hand.push(p2Shan);

    await useCard(engine, p1, cardToVirtualCard(juedou), ['p2']);

    // p2 played 闪 as 杀 via 龙胆 -> stole p1_r1 -> p1 had no 杀 -> p1 took 1 damage!
    expect(p1.hp).toBe(3);
    expect(p2.hp).toBe(3);
    expect(p2.hand.map((c) => c.id)).toEqual(['p1_r1']);
  });

  it('借刀杀人 using 龙胆 (闪 as 杀) triggers 冲阵 ONCE against the slash target (never double-fires)', async () => {
    let chongzhenPromptCount = 0;
    const { engine } = createClassicHarness(
      ['blank', 'sp_zhaoyun', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_target' && req.reason === 'jiedao_slash_target') {
          return { kind: 'choose_target', requestId: req.requestId, targetIds: ['p3'] };
        }
        if (pid === 'p2' && req.kind === 'choose_option' && req.reason === 'chongzhen') {
          chongzhenPromptCount += 1;
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
        }
        return undefined;
      }
    );
    const [p1, p2, p3] = engine.state.players;
    p2.equips.weapon = makeCard('w2', 'qinggang_jian', 'spade', 6);
    const jiedao = makeCard('jd', 'jiedao_sharen', 'club', 12);
    p1.hand.push(jiedao, makeCard('p1_c', 'tao', 'heart', 4));
    p2.hand.push(makeCard('p2_shan', 'shan', 'diamond', 3));
    p3.hand.push(
      makeCard('p3_c1', 'tao', 'heart', 7),
      makeCard('p3_c2', 'jiu', 'spade', 9)
    );

    await useCard(engine, p1, cardToVirtualCard(jiedao), ['p2']);

    // 冲阵 must fire EXACTLY once and steal from p3 (the slash target), NOT from p1!
    expect(chongzhenPromptCount).toBe(1);
    expect(p1.hand.map((c) => c.id)).toEqual(['p1_c']);
    expect(p3.hand).toHaveLength(1);
    expect(p2.hand).toHaveLength(1);
    expect(p3.hp).toBe(3);
  });
});

// ============================================================================
// 5. 界曹操 — 奸雄
// ============================================================================

describe('界曹操 (jie_caocao) — 奸雄', () => {
  it('obtains damage-causing card(s) and draws 1 card on damage (once even for 2-dmg drunk 杀)', async () => {
    const { engine } = createClassicHarness(['blank', 'jie_caocao'], (pid, req) => {
      if (pid === 'p2' && req.kind === 'choose_option' && req.reason === 'jianxiong') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    p1.drunk = true;
    const sha = makeCard('s_drunk', 'sha', 'heart', 10, 'fire');
    p1.hand.push(sha);

    await useCard(engine, p1, cardToVirtualCard(sha), ['p2']);

    expect(p2.hp).toBe(2); // 4 - 2
    expect(p2.hand).toHaveLength(2); // 1 damage card (s_drunk) + 1 drawn card
    expect(p2.hand.some((c) => c.id === 's_drunk')).toBe(true);
    expect(engine.state.discardPile.some((c) => c.id === 's_drunk')).toBe(false);
  });

  it('draws 1 card via 奸雄 even when damage has no physical source card', async () => {
    const { engine } = createClassicHarness(['blank', 'jie_caocao'], (pid, req) => {
      if (pid === 'p2' && req.kind === 'choose_option' && req.reason === 'jianxiong') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;

    await dealDamage(engine, { source: p1, target: p2, amount: 1 });

    expect(p2.hp).toBe(3);
    expect(p2.hand).toHaveLength(1);
  });

  it('obtains 闪电 card and draws 1 card when struck by 闪电', async () => {
    const { engine } = createClassicHarness(['jie_caocao', 'blank'], (pid, req) => {
      if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'jianxiong') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      if (pid === 'p1' && req.kind === 'play_phase') {
        return { kind: 'play_phase', requestId: req.requestId, action: 'end_phase' };
      }
      return undefined;
    });
    const p1 = engine.state.playerMap.get('p1')!;
    const shandian = makeCard('sd_card', 'shandian', 'spade', 1);
    p1.judgeZone.push({ card: shandian, asName: 'shandian', sourcePlayerId: 'p1' });

    // Top card is ♠5 -> triggers 闪电 (3 thunder dmg), followed by 3 cards for 奸雄 + draw phase
    engine.pile.putOnTop(engine.state, [
      makeCard('j_bolt', 'sha', 'spade', 5, 'normal'),
      makeCard('d1', 'tao', 'heart', 3),
      makeCard('d2', 'shan', 'diamond', 2),
      makeCard('d3', 'jiu', 'club', 9),
    ]);
    // Skip draw/play/discard to inspect right after judge phase? Let's skip draw/play/discard via phase_start
    engine.events.on('phase_start', 'skip_after_judge', async (eng, ev) => {
      if (ev.phase === 'draw' || ev.phase === 'play' || ev.phase === 'discard') {
        ev.skip = true;
      }
      void eng;
    });

    await executeTurn(engine, p1);

    expect(p1.hp).toBe(1); // 4 - 3
    expect(p1.hand.some((c) => c.id === 'sd_card')).toBe(true);
    expect(p1.hand).toHaveLength(2); // sd_card + 1 drawn card
  });
});

// ============================================================================
// 6. 界张辽 — 突袭
// ============================================================================

describe('界张辽 (jie_zhangliao) — 突袭', () => {
  it('steals 1 hand card from 1 target and draws 1 less card in 2-player draw phase', async () => {
    const { engine } = createClassicHarness(['jie_zhangliao', 'blank'], (pid, req) => {
      if (pid === 'p1' && req.kind === 'choose_target' && req.reason === 'tuxi') {
        return { kind: 'choose_target', requestId: req.requestId, targetIds: ['p2'] };
      }
      if (pid === 'p1' && req.kind === 'play_phase') {
        return { kind: 'play_phase', requestId: req.requestId, action: 'end_phase' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    p2.hand.push(makeCard('p2_c1', 'tao', 'heart', 4));

    await executeTurn(engine, p1);

    expect(p2.hand).toHaveLength(0);
    expect(p1.hand).toHaveLength(2); // 1 stolen + 1 drawn from pile
    expect(p1.hand.some((c) => c.id === 'p2_c1')).toBe(true);
  });

  it('steals 1 card from EACH of 2 targets in 3-player game and draws 0 cards from pile', async () => {
    const { engine } = createClassicHarness(
      ['jie_zhangliao', 'blank', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_target' && req.reason === 'tuxi') {
          return {
            kind: 'choose_target',
            requestId: req.requestId,
            targetIds: ['p2', 'p3'],
          };
        }
        if (pid === 'p1' && req.kind === 'play_phase') {
          return { kind: 'play_phase', requestId: req.requestId, action: 'end_phase' };
        }
        return undefined;
      }
    );
    const [p1, p2, p3] = engine.state.players;
    p2.hand.push(makeCard('p2_c', 'shan', 'diamond', 2));
    p3.hand.push(makeCard('p3_c', 'tao', 'heart', 6));
    const drawBefore = engine.state.drawPile.length;

    await executeTurn(engine, p1);

    expect(engine.state.drawPile.length).toBe(drawBefore); // 0 drawn from pile!
    expect(p1.hand.map((c) => c.id).sort()).toEqual(['p2_c', 'p3_c']);
    expect(p2.hand).toHaveLength(0);
    expect(p3.hand).toHaveLength(0);
  });

  it('draws full 2 cards normally when declining 突袭', async () => {
    const { engine } = createClassicHarness(['jie_zhangliao', 'blank'], (pid, req) => {
      if (pid === 'p1' && req.kind === 'choose_target' && req.reason === 'tuxi') {
        return {
          kind: 'choose_target',
          requestId: req.requestId,
          cancelled: true,
          targetIds: [],
        };
      }
      if (pid === 'p1' && req.kind === 'play_phase') {
        return { kind: 'play_phase', requestId: req.requestId, action: 'end_phase' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    p2.hand.push(makeCard('p2_c1', 'tao', 'heart', 4));

    await executeTurn(engine, p1);

    expect(p2.hand).toHaveLength(1);
    expect(p1.hand).toHaveLength(2);
    expect(p1.hand.some((c) => c.id === 'p2_c1')).toBe(false);
  });
});

// ============================================================================
// 7. 界郭嘉 — 天妒 / 遗计
// ============================================================================

describe('界郭嘉 (jie_guojia) — 天妒 / 遗计', () => {
  it('天妒 obtains own judge card (including 界司马懿 鬼才 replacement card!)', async () => {
    const { engine } = createClassicHarness(
      ['jie_guojia', 'jie_simayi'],
      (pid, req) => {
        if (pid === 'p2' && req.kind === 'use_or_play_card' && req.reason === 'guicai') {
          return {
            kind: 'use_or_play_card',
            requestId: req.requestId,
            cardId: 'sima_spade',
          };
        }
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'tiandu') {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
        }
        return undefined;
      }
    );
    const [p1, p2] = engine.state.players;
    engine.pile.putOnTop(engine.state, [makeCard('orig_heart', 'tao', 'heart', 6)]);
    p2.hand.push(makeCard('sima_spade', 'sha', 'spade', 9, 'normal'));

    const res = await runJudge(
      engine,
      p1,
      'lebu_sishu',
      (c) => c.suit !== 'heart',
      '乐不思蜀'
    );

    expect(res?.success).toBe(true); // 鬼才 swapped ♥ -> ♠ so 乐不思蜀 succeeded
    expect(res?.card.id).toBe('sima_spade');
    // 天妒 obtained the FINAL judge card (sima_spade), while orig_heart went to discardPile
    expect(p1.hand.map((c) => c.id)).toEqual(['sima_spade']);
    expect(engine.state.discardPile.some((c) => c.id === 'orig_heart')).toBe(true);
    expect(engine.state.discardPile.some((c) => c.id === 'sima_spade')).toBe(false);
  });

  it('遗计 triggers once per damage point (2 dmg -> 4 cards) and splits distributed cards across multiple recipients', async () => {
    let giveStep = 0;
    const { engine } = createClassicHarness(
      ['blank', 'jie_guojia', 'blank'],
      (pid, req) => {
        if (pid === 'p2' && req.kind === 'choose_option' && req.reason === 'yiji') {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
        }
        if (pid === 'p2' && req.kind === 'choose_cards' && req.reason === 'give_cards') {
          giveStep += 1;
          // On first 遗计 trigger: give 1st card to p1, 2nd card to p3; on second trigger: keep both!
          if (giveStep === 1 || giveStep === 2) {
            return {
              kind: 'choose_cards',
              requestId: req.requestId,
              selectedCardIds: [req.validCardIds[0]],
            };
          }
          return {
            kind: 'choose_cards',
            requestId: req.requestId,
            cancelled: true,
            selectedCardIds: [],
          };
        }
        if (pid === 'p2' && req.kind === 'choose_target' && req.reason === 'yiji_give') {
          return {
            kind: 'choose_target',
            requestId: req.requestId,
            targetIds: [giveStep === 1 ? 'p1' : 'p3'],
          };
        }
        return undefined;
      }
    );
    const [p1, p2, p3] = engine.state.players;

    await dealDamage(engine, { source: p1, target: p2, amount: 2 });

    expect(p2.hp).toBe(1); // 3 - 2
    // Drew 4 total: gave 1 to p1, 1 to p3, kept 2!
    expect(p1.hand).toHaveLength(1);
    expect(p3.hand).toHaveLength(1);
    expect(p2.hand).toHaveLength(2);
  });
});

// ============================================================================
// 8. 界司马懿 — 反馈 / 鬼才
// ============================================================================

describe('界司马懿 (jie_simayi) — 反馈 / 鬼才', () => {
  it('反馈 triggers once per damage point, taking hand and equip cards from source (never judge zone)', async () => {
    const { engine } = createClassicHarness(['blank', 'jie_simayi'], (pid, req) => {
      if (pid === 'p2' && req.kind === 'choose_option' && req.reason === 'fankui') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    p1.hand.push(makeCard('p1_h', 'tao', 'heart', 4));
    p1.equips.weapon = makeCard('p1_w', 'qinggang_jian', 'spade', 6);
    p1.judgeZone.push({
      card: makeCard('p1_j', 'lebu_sishu', 'heart', 6),
      asName: 'lebu_sishu',
    });

    await dealDamage(engine, { source: p1, target: p2, amount: 2 });

    expect(p2.hp).toBe(1); // 3 - 2
    expect(p1.hand).toHaveLength(0);
    expect(p1.equips.weapon).toBeNull();
    expect(p1.judgeZone).toHaveLength(1); // Judge zone untouched!
    expect(p2.hand.map((c) => c.id).sort()).toEqual(['p1_h', 'p1_w']);
  });

  it('鬼才 can play an EQUIPPED card (e.g. 白银狮子) to replace a judge card and still heal from equip loss', async () => {
    const { engine } = createClassicHarness(['blank', 'jie_simayi'], (pid, req) => {
      if (pid === 'p2' && req.kind === 'use_or_play_card' && req.reason === 'guicai') {
        return {
          kind: 'use_or_play_card',
          requestId: req.requestId,
          cardId: 'sima_lion',
        };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    p2.hp = 2; // Injured so 白银狮子 heals on loss
    p2.equips.armor = makeCard('sima_lion', 'baiyin_shizi', 'club', 1);

    // p1 runs 兵粮寸断 judge (fails on ♣, succeeds otherwise); top card is ♥ -> 鬼才 swaps in ♣ 白银狮子!
    engine.pile.putOnTop(engine.state, [makeCard('j_heart', 'tao', 'heart', 8)]);

    const res = await runJudge(
      engine,
      p1,
      'bingliang_cunduan',
      (c) => c.suit !== 'club',
      '兵粮寸断'
    );

    expect(res?.card.id).toBe('sima_lion');
    expect(res?.success).toBe(false); // ♣ negated 兵粮寸断!
    expect(p2.equips.armor).toBeNull();
    expect(p2.hp).toBe(3); // 白银狮子 healed 1 HP!
  });
});

// ============================================================================
// 9. 界吕布 — 无双 / 利驭
// ============================================================================

describe('界吕布 (jie_lvbu) — 无双 / 利驭', () => {
  it('无双 requires TWO 闪 to dodge 界吕布 杀 (1 闪 fails, 2 闪 dodges)', async () => {
    const { engine } = createClassicHarness(['jie_lvbu', 'blank'], (pid, req) => {
      if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'liyu') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'no' };
      }
      // Explicitly script p2 to always play an available 闪 even if only 1 left
      if (pid === 'p2' && req.kind === 'use_or_play_card' && req.reason === 'shan') {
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

    // Case 1: p2 has only 1 闪 -> plays 1 闪 and STILL takes 1 damage!
    const sha1 = makeCard('s1', 'sha', 'spade', 7, 'normal');
    p1.hand.push(sha1);
    p2.hand.push(makeCard('p2_sh1', 'shan', 'diamond', 2));
    await useCard(engine, p1, cardToVirtualCard(sha1), ['p2'], { ignoreSlashLimit: true });
    expect(p2.hand).toHaveLength(0);
    expect(p2.hp).toBe(3);

    // Case 2: p2 has 2 闪 -> plays both and dodges completely!
    const sha2 = makeCard('s2', 'sha', 'heart', 10, 'normal');
    p1.hand.push(sha2);
    p2.hand.push(
      makeCard('p2_sh2', 'shan', 'diamond', 3),
      makeCard('p2_sh3', 'shan', 'heart', 2)
    );
    await useCard(engine, p1, cardToVirtualCard(sha2), ['p2'], { ignoreSlashLimit: true });
    expect(p2.hand).toHaveLength(0);
    expect(p2.hp).toBe(3); // Dodged!
  });

  it('无双 requires opponent to play TWO 杀 per round in 决斗 (both offensive and defensive)', async () => {
    const { engine } = createClassicHarness(['blank', 'jie_lvbu'], (_pid, req) => {
      // Force players to always play an available 杀 in 决斗 so we test exact counts
      if (req.kind === 'use_or_play_card' && req.reason === 'sha' && req.validCardIds.length > 0) {
        return {
          kind: 'use_or_play_card',
          requestId: req.requestId,
          cardId: req.validCardIds[0],
        };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;

    // Direction 1 (defensive): p1 initiates 决斗 against 界吕布:
    // p2 plays 1 杀 -> p1 needs 2 杀 (has only 1 杀) -> p1 plays 1 杀, fails 2nd, takes 1 damage!
    const jd1 = makeCard('jd1', 'juedou', 'spade', 1);
    p1.hand.push(jd1, makeCard('p1_s1', 'sha', 'club', 7, 'normal'));
    p2.hand.push(makeCard('p2_s1', 'sha', 'spade', 8, 'normal'));

    await useCard(engine, p1, cardToVirtualCard(jd1), ['p2']);

    expect(p2.hand).toHaveLength(0);
    expect(p1.hand).toHaveLength(0);
    expect(p1.hp).toBe(3); // Failed 2nd 杀 requirement!
    expect(p2.hp).toBe(5);

    // Direction 2 (offensive): 界吕布 initiates 决斗 against p1 who holds 2 杀:
    // p1 plays 2 杀 -> 界吕布 plays 1 杀 -> p1 needs 2 more 杀 (has 0) -> p1 takes 1 damage!
    const jd2 = makeCard('jd2', 'juedou', 'club', 1);
    p2.hand.push(jd2, makeCard('p2_s2', 'sha', 'heart', 10, 'normal'));
    p1.hand.push(
      makeCard('p1_s2', 'sha', 'spade', 7, 'normal'),
      makeCard('p1_s3', 'sha', 'club', 8, 'normal')
    );

    await useCard(engine, p2, cardToVirtualCard(jd2), ['p1']);

    expect(p1.hand).toHaveLength(0); // Played both 杀 on round 1
    expect(p2.hand).toHaveLength(0); // Played 1 杀 on round 2
    expect(p1.hp).toBe(2); // Failed round 3
    expect(p2.hp).toBe(5);
  });

  it('利驭 stealing an equip card (even from hand) makes target draw 1 card', async () => {
    const { engine } = createClassicHarness(['jie_lvbu', 'blank'], (pid, req) => {
      if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'liyu') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    const sha = makeCard('s1', 'sha', 'spade', 8, 'normal');
    const handEquip = makeCard('p2_eq_in_hand', 'zhuge_liannu', 'club', 1);
    p1.hand.push(sha);
    p2.hand.push(handEquip);

    await useCard(engine, p1, cardToVirtualCard(sha), ['p2']);

    expect(p2.hp).toBe(3);
    expect(p1.hand.map((c) => c.id)).toEqual(['p2_eq_in_hand']);
    expect(p2.hand).toHaveLength(1); // Target drew 1 card because stolen card is an equip!
    expect(p2.hand[0].id).not.toBe('p2_eq_in_hand');
  });

  it('利驭 stealing a non-equip card triggers free virtual 决斗 (with 无双!) on 3rd player in 3P, and cleanly skips duel in 1v1', async () => {
    // 3-player test
    const { engine } = createClassicHarness(
      ['jie_lvbu', 'blank', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'liyu') {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
        }
        if (pid === 'p2' && req.kind === 'choose_target' && req.reason === 'liyu_duel_target') {
          return { kind: 'choose_target', requestId: req.requestId, targetIds: ['p3'] };
        }
        if (pid === 'p3' && req.kind === 'use_or_play_card' && req.reason === 'sha' && req.validCardIds.length > 0) {
          return {
            kind: 'use_or_play_card',
            requestId: req.requestId,
            cardId: req.validCardIds[0],
          };
        }
        return undefined;
      }
    );
    const [p1, p2, p3] = engine.state.players;
    const sha = makeCard('s1', 'sha', 'spade', 8, 'normal');
    p1.hand.push(sha);
    p2.hand.push(makeCard('p2_tao', 'tao', 'heart', 4));
    // p3 has only 1 杀 -> plays 1 杀, fails 2nd 杀 requirement of 无双 决斗!
    p3.hand.push(makeCard('p3_sha', 'sha', 'club', 7, 'normal'));

    await useCard(engine, p1, cardToVirtualCard(sha), ['p2']);

    expect(p1.hand.map((c) => c.id)).toEqual(['p2_tao']);
    expect(p2.hp).toBe(3);
    expect(p2.hand).toHaveLength(0); // Non-equip -> target did NOT draw
    expect(p3.hp).toBe(3); // Took 1 damage from 界吕布's free 无双 virtual 决斗!
    expect(p3.hand).toHaveLength(0);

    // 1v1 test (no 3rd player)
    const { engine: e2 } = createClassicHarness(['jie_lvbu', 'blank'], (pid, req) => {
      if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'liyu') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [a1, a2] = e2.state.players;
    const sha2 = makeCard('s2', 'sha', 'spade', 9, 'normal');
    a1.hand.push(sha2);
    a2.hand.push(makeCard('a2_tao', 'tao', 'heart', 5));

    await useCard(e2, a1, cardToVirtualCard(sha2), ['p2']);
    expect(a1.hand.map((c) => c.id)).toEqual(['a2_tao']);
    expect(a2.hand).toHaveLength(0);
    expect(a2.hp).toBe(3);
  });
});

// ============================================================================
// 10. 界关羽 — 武圣 / 义绝
// ============================================================================

describe('界关羽 (jie_guanyu) — 武圣 / 义绝', () => {
  it('武圣 converts red hand/equip cards into 杀 and grants unlimited distance to ♦ 杀 (not ♥ 杀)', async () => {
    const { engine } = createClassicHarness(['jie_guanyu', 'blank']);
    const [p1, p2] = engine.state.players;
    p2.equips.plusHorse = makeCard('p2_h', 'jueying', 'spade', 5); // distance 2 > range 1

    const heartCard = makeCard('hc', 'tao', 'heart', 4);
    const diamondEquip = makeCard('de', 'fangtian_huaji', 'diamond', 12);
    const diamondHand = makeCard('dh', 'shan', 'diamond', 2);
    p1.hand.push(heartCard, diamondHand);

    // Heart card cannot reach distance 2; diamond hand card CAN reach distance 2!
    const { options } = getUsablePlayPhaseSkills(engine, p1);
    const wsOpts = options.filter((o) => o.skillId === 'wusheng');
    expect(wsOpts).toHaveLength(1);
    expect(wsOpts[0].validCardIds).toEqual(['dh']);
    expect(wsOpts[0].validTargetIds).toEqual(['p2']);

    // Use ♦ hand card via 武圣 against out-of-range p2!
    await invokeViewAsPlay(engine, 'p1', 'wusheng', [diamondHand], ['p2']);
    expect(p2.hp).toBe(3);

    // Also verify red EQUIPPED card can be played as 杀 in 决斗 response!
    p1.equips.weapon = diamondEquip;
    p1.hand = [];
    const juedou = makeCard('jd', 'juedou', 'spade', 1);
    p2.hand.push(juedou);
    await useCard(engine, p2, cardToVirtualCard(juedou), ['p1']);
    expect(p1.equips.weapon).toBeNull(); // Used equipped ♦ 方天画戟 via 武圣!
    expect(p2.hp).toBe(2); // p2 had no 杀 -> took 1 damage!
  });

  it('validates both split 武圣 options (diamond unlimited vs heart in-range) even when client sends viewAsCardName="sha"', async () => {
    const { engine } = createClassicHarness(['jie_guanyu', 'blank', 'blank']);
    const [p1, p2, p3] = engine.state.players;
    // p2 at distance 1 (in-range for heart & diamond); p3 has +1 horse -> distance 2 (diamond only!)
    p3.equips.plusHorse = makeCard('p3_h', 'jueying', 'spade', 5);

    const heartCard = makeCard('ws_hc', 'tao', 'heart', 4);
    const diamondCard = makeCard('ws_dc', 'shan', 'diamond', 2);
    p1.hand.push(heartCard, diamondCard);

    const { options } = getUsablePlayPhaseSkills(engine, p1);
    const wsOpts = options.filter((o) => o.skillId === 'wusheng');
    expect(wsOpts).toHaveLength(2);

    const req = {
      kind: 'play_phase' as const,
      requestId: 'req_ws_split',
      playerId: 'p1',
      timeoutMs: 30_000,
      promptText: 'play',
      cancellable: true,
      playableCards: [],
      usableSkills: options,
    };

    // Heart card targeting in-range p2 with explicit viewAsCardName: 'sha' MUST validate!
    expect(
      engine.validateResponse('p1', req, {
        kind: 'play_phase',
        requestId: 'req_ws_split',
        action: 'use_skill',
        skillId: 'wusheng',
        selectedCardIds: ['ws_hc'],
        targetIds: ['p2'],
        viewAsCardName: 'sha',
      }).valid
    ).toBe(true);

    // Heart card targeting out-of-range p3 MUST fail validation!
    expect(
      engine.validateResponse('p1', req, {
        kind: 'play_phase',
        requestId: 'req_ws_split',
        action: 'use_skill',
        skillId: 'wusheng',
        selectedCardIds: ['ws_hc'],
        targetIds: ['p3'],
        viewAsCardName: 'sha',
      }).valid
    ).toBe(false);

    // Diamond card targeting out-of-range p3 MUST validate!
    expect(
      engine.validateResponse('p1', req, {
        kind: 'play_phase',
        requestId: 'req_ws_split',
        action: 'use_skill',
        skillId: 'wusheng',
        selectedCardIds: ['ws_dc'],
        targetIds: ['p3'],
        viewAsCardName: 'sha',
      }).valid
    ).toBe(true);
  });

  it('义绝 (black revealed) seals non-locked skills, blocks hand use/play, and gives ♥ 杀 +1 damage (not ♦ 杀)', async () => {
    const { engine } = createClassicHarness(['jie_guanyu', 'jie_caocao'], (pid, req) => {
      if (pid === 'p2' && req.kind === 'choose_cards' && req.reason === 'show_card') {
        return {
          kind: 'choose_cards',
          requestId: req.requestId,
          selectedCardIds: ['p2_black'],
        };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    const cost = makeCard('cost', 'jiu', 'club', 9);
    const heartForWusheng = makeCard('h_ws', 'tao', 'heart', 4);
    const diamondSha = makeCard('d_sha', 'sha', 'diamond', 7, 'normal');
    p1.hand.push(cost, heartForWusheng, diamondSha);
    // p2 has a black card (to show) AND a 闪 (which p2 will be FORBIDDEN from playing!)
    p2.hand.push(
      makeCard('p2_black', 'sha', 'spade', 7, 'normal'),
      makeCard('p2_shan', 'shan', 'diamond', 2)
    );

    await invokeActiveSkill(engine, 'p1', 'yijue', [cost], ['p2']);

    expect(engine.modifiers.isNonLockedSkillsDisabled(engine.state, p2)).toBe(true);
    expect(engine.modifiers.cannotUseOrPlayHand(engine.state, p2)).toBe(true);

    // 1. Use 武圣 with ♥ card -> hits p2 without dodge possible, deals 1 + 1 = 2 damage, and p2 cannot trigger 奸雄!
    await invokeViewAsPlay(engine, 'p1', 'wusheng', [heartForWusheng], ['p2']);
    expect(p2.hp).toBe(2); // 4 - 2 (义绝 ♥ 杀 +1 damage!)
    expect(p2.hand).toHaveLength(2); // Could NOT play 闪 AND could NOT trigger 奸雄!

    // 2. ♦ 杀 against the same black-义绝 target does NOT get +1 damage (still un-dodgeable due to hand lock, deals 1)
    await useCard(engine, p1, cardToVirtualCard(diamondSha), ['p2'], {
      ignoreSlashLimit: true,
    });
    expect(p2.hp).toBe(1); // Only 1 damage from ♦ 杀!
  });

  it('义绝 (red revealed) gives revealed card to 界关羽 and optionally heals target 1 HP', async () => {
    const { engine } = createClassicHarness(['jie_guanyu', 'blank'], (pid, req) => {
      if (pid === 'p2' && req.kind === 'choose_cards' && req.reason === 'show_card') {
        return {
          kind: 'choose_cards',
          requestId: req.requestId,
          selectedCardIds: ['p2_red'],
        };
      }
      if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'yijue_heal') {
        return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    p2.hp = 2;
    const cost = makeCard('cost', 'sha', 'spade', 7, 'normal');
    p1.hand.push(cost);
    p2.hand.push(makeCard('p2_red', 'tao', 'heart', 6));

    await invokeActiveSkill(engine, 'p1', 'yijue', [cost], ['p2']);

    expect(p1.hand.map((c) => c.id)).toEqual(['p2_red']);
    expect(p2.hand).toHaveLength(0);
    expect(p2.hp).toBe(3); // Healed 1 HP!
  });
});

// ============================================================================
// 11. 界周瑜 — 英姿 / 反间
// ============================================================================

describe('界周瑜 (jie_zhouyu) — 英姿 / 反间', () => {
  it('英姿 draws 3 cards in draw phase and keeps hand limit equal to maxHp even at 1 HP', async () => {
    const { engine } = createClassicHarness(['jie_zhouyu', 'blank'], (pid, req) => {
      if (pid === 'p1' && req.kind === 'play_phase') {
        return { kind: 'play_phase', requestId: req.requestId, action: 'end_phase' };
      }
      return undefined;
    });
    const p1 = engine.state.playerMap.get('p1')!;
    p1.hp = 1; // maxHp = 3
    p1.hand.push(makeCard('h1', 'shan', 'diamond', 2));

    expect(engine.modifiers.getMaxHandCards(engine.state, p1)).toBe(3);

    await executeTurn(engine, p1);

    // 1 initial + 3 from 英姿 = 4 -> discard phase keeps 3 (= maxHp, NOT 1 = hp!)
    expect(p1.hand).toHaveLength(3);
  });

  it('反间 option 1 (discard_suit) discards all matching-suit cards from target hand AND equip zone', async () => {
    const { engine } = createClassicHarness(['jie_zhouyu', 'blank'], (pid, req) => {
      if (pid === 'p2' && req.kind === 'choose_option' && req.reason === 'fanjian_choice') {
        return {
          kind: 'choose_option',
          requestId: req.requestId,
          optionId: 'discard_suit',
        };
      }
      return undefined;
    });
    const [p1, p2] = engine.state.players;
    const givenSpade = makeCard('zy_spade', 'sha', 'spade', 7, 'normal');
    p1.hand.push(givenSpade);
    p2.hand.push(
      makeCard('p2_spade', 'jiu', 'spade', 9),
      makeCard('p2_heart', 'tao', 'heart', 4)
    );
    p2.equips.weapon = makeCard('p2_eq_spade', 'qinggang_jian', 'spade', 6);
    p2.equips.armor = makeCard('p2_eq_club', 'renwang_dun', 'club', 2);

    await invokeActiveSkill(engine, 'p1', 'fanjian', [givenSpade], ['p2']);

    expect(p1.hand).toHaveLength(0);
    // p2 discarded zy_spade, p2_spade, and p2_eq_spade, keeping p2_heart and p2_eq_club!
    expect(p2.hand.map((c) => c.id)).toEqual(['p2_heart']);
    expect(p2.equips.weapon).toBeNull();
    expect(p2.equips.armor?.id).toBe('p2_eq_club');
    expect(p2.hp).toBe(4);
  });

  it('反间 option 2 (lose_hp) lets target keep the card and lose 1 HP (triggering 诈降)', async () => {
    const { engine } = createClassicHarness(
      ['jie_zhouyu', 'jie_huanggai'],
      (pid, req) => {
        if (pid === 'p2' && req.kind === 'choose_option' && req.reason === 'fanjian_choice') {
          return {
            kind: 'choose_option',
            requestId: req.requestId,
            optionId: 'lose_hp',
          };
        }
        return undefined;
      }
    );
    const [p1, p2] = engine.state.players;
    const given = makeCard('zy_card', 'tao', 'heart', 4);
    p1.hand.push(given);

    await invokeActiveSkill(engine, 'p1', 'fanjian', [given], ['p2']);

    expect(p2.hp).toBe(3); // Lost 1 HP
    expect(p2.hand.some((c) => c.id === 'zy_card')).toBe(true);
    expect(p2.hand).toHaveLength(4); // Kept zy_card + drew 3 from 诈降!
  });
});

// ============================================================================
// 12. 界孙尚香 — 结姻 / 枭姬
// ============================================================================

describe('界孙尚香 (jie_sunshangxiang) — 结姻 / 枭姬', () => {
  it('结姻 discards hand card: higher HP draws 1, lower HP heals 1, equal HP does neither, and only targets males', async () => {
    const { engine } = createClassicHarness([
      'jie_sunshangxiang',
      'blank',
      'jie_sunshangxiang',
    ]);
    const [p1, p2, p3] = engine.state.players;
    const c1 = makeCard('c1', 'sha', 'spade', 7, 'normal');
    p1.hand.push(c1);

    // Check valid targets: ONLY male p2, NEVER female p3!
    const { options } = getUsablePlayPhaseSkills(engine, p1);
    const jyOpt = options.find((o) => o.skillId === 'jieyin')!;
    expect(jyOpt.validTargetIds).toEqual(['p2']);

    // Case 1: p1 hp=2 < p2 hp=4 -> p2 draws 1, p1 heals 1 (to 3)
    p1.hp = 2;
    p2.hp = 4;
    await invokeActiveSkill(engine, 'p1', 'jieyin', [c1], ['p2']);
    expect(p1.hp).toBe(3);
    expect(p1.hand).toHaveLength(0);
    expect(p2.hand).toHaveLength(1);
    expect(p2.hp).toBe(4);

    // Case 2: p1 hp=3 > p2 hp=2 -> p1 draws 1, p2 heals 1 (to 3)
    p1.phaseFlags = {}; // Reset phase use count for test
    p2.hp = 2;
    p2.hand = [];
    const c2 = makeCard('c2', 'shan', 'diamond', 2);
    p1.hand.push(c2);
    await invokeActiveSkill(engine, 'p1', 'jieyin', [c2], ['p2']);
    expect(p1.hand).toHaveLength(1);
    expect(p2.hp).toBe(3);

    // Case 3: Equal HP (p1 hp=3 === p2 hp=3) -> neither draws nor heals
    p1.phaseFlags = {};
    p1.hand = [];
    p2.hand = [];
    const c3 = makeCard('c3', 'jiu', 'club', 9);
    p1.hand.push(c3);
    await invokeActiveSkill(engine, 'p1', 'jieyin', [c3], ['p2']);
    expect(p1.hp).toBe(3);
    expect(p2.hp).toBe(3);
    expect(p1.hand).toHaveLength(0);
    expect(p2.hand).toHaveLength(0);
    expect(p3.gender).toBe('female');
  });

  it('结姻 can place a hand equip into male target equip zone (or discard it) via mode choice', async () => {
    const { engine } = createClassicHarness(
      ['jie_sunshangxiang', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'jieyin_mode') {
          return {
            kind: 'choose_option',
            requestId: req.requestId,
            optionId: 'equip_target',
          };
        }
        return undefined;
      }
    );
    const [p1, p2] = engine.state.players;
    p1.hp = 2;
    p2.hp = 4;
    const handWeapon = makeCard('hw1', 'qinggang_jian', 'spade', 6);
    p1.hand.push(handWeapon);

    await invokeActiveSkill(engine, 'p1', 'jieyin', [handWeapon], ['p2']);

    expect(p1.hand).toHaveLength(0);
    expect(p2.equips.weapon?.id).toBe('hw1');
    expect(p1.hp).toBe(3); // Lower HP recovered 1
    expect(p2.hand).toHaveLength(1); // Higher HP drew 1
  });

  it('结姻 can move 界孙尚香 own equipped card into male target equip zone, triggering 枭姬 (+2 draw)', async () => {
    const { engine } = createClassicHarness(
      ['jie_sunshangxiang', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'xiaoji') {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
        }
        return undefined;
      }
    );
    const [p1, p2] = engine.state.players;
    p1.hp = 2; // lower than p2 (4)
    const chitu = makeCard('eq_chitu', 'chitu', 'heart', 5);
    p1.equips.minusHorse = chitu;

    await invokeActiveSkill(engine, 'p1', 'jieyin', [chitu], ['p2']);

    expect(p1.equips.minusHorse).toBeNull();
    expect(p2.equips.minusHorse?.id).toBe('eq_chitu');
    expect(p1.hand).toHaveLength(2); // Drew 2 from 枭姬!
    expect(p1.hp).toBe(3); // Recovered 1 HP from 结姻!
    expect(p2.hand).toHaveLength(1); // Higher HP p2 drew 1 from 结姻!
  });

  it('枭姬 triggers once per lost equip card (equip replacement & multi-equip loss)', async () => {
    const { engine } = createClassicHarness(
      ['jie_sunshangxiang', 'blank'],
      (pid, req) => {
        if (pid === 'p1' && req.kind === 'choose_option' && req.reason === 'xiaoji') {
          return { kind: 'choose_option', requestId: req.requestId, optionId: 'yes' };
        }
        return undefined;
      }
    );
    const p1 = engine.state.playerMap.get('p1')!;
    const oldWeapon = makeCard('w1', 'qinggang_jian', 'spade', 6);
    const newWeapon = makeCard('w2', 'zhuge_liannu', 'club', 1);
    const horse = makeCard('h1', 'chitu', 'heart', 5);
    p1.equips.weapon = oldWeapon;
    p1.equips.minusHorse = horse;
    p1.hand.push(newWeapon);

    // 1. Equipping new weapon replaces old weapon -> triggers 枭姬 (+2)
    await useCard(engine, p1, cardToVirtualCard(newWeapon), []);
    expect(p1.equips.weapon?.id).toBe('w2');
    expect(p1.hand).toHaveLength(2);

    // 2. Discarding 2 equips simultaneously -> triggers 枭姬 twice (+4)
    await discardCards(engine, p1, [newWeapon, horse], 'test_multi');
    expect(p1.hand).toHaveLength(6); // 2 + 4
  });

  it('runs a full AI-vs-AI 1v1 match across classic generals with 100% legal validated responses', async () => {
    const config: EngineMatchConfig = {
      gameId: 'classic_ai_smoke',
      seed: 20261226,
      roomConfig: {
        ...DEFAULT_ROOM_CONFIG,
        draftMode: 'free_pick',
        mulliganCount: 0,
      },
      players: [
        { playerId: 'ai1', seatIndex: 0, nickname: 'AI-SunQuan', isAi: true },
        { playerId: 'ai2', seatIndex: 1, nickname: 'AI-LvBu', isAi: true },
      ],
    };

    let handle!: ReturnType<typeof createGameEngine>;
    let turnsValidated = 0;

    const port: InteractionPort = {
      async ask<R extends InteractionRequest>(
        playerId: string,
        request: R
      ): Promise<ResponseForRequest<R>> {
        if (request.kind === 'choose_general') {
          const gid: GeneralId = playerId === 'ai1' ? 'jie_sunquan' : 'jie_lvbu';
          return {
            kind: 'choose_general',
            requestId: request.requestId,
            generalId: gid,
          } as ResponseForRequest<R>;
        }
        const resp = handle.computeAiResponse(playerId, request);
        const check = handle.validateResponse(playerId, request, resp);
        expect(check.valid, `Illegal response: ${check.message}`).toBe(true);
        turnsValidated += 1;
        return resp;
      },
    };

    handle = createGameEngine(config, port, {
      onStateChange: () => {},
      onFxEvents: () => {},
    });

    const result = await handle.start();
    expect(result.winnerPlayerIds).toHaveLength(1);
    expect(turnsValidated).toBeGreaterThan(0);
  });
});
