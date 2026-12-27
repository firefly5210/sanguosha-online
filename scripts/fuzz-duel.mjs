#!/usr/bin/env node
/**
 * Dual-AI Self-Play Fuzzing & Coverage Runner for Sanguosha Online.
 *
 * Exercises:
 *   1. High-volume headless engine matches (HeuristicAI + optional Chaos Legal Mixer)
 *      with strict per-step invariants (card conservation, uniqueness, HP/equip bounds,
 *      anti-cheat StateProjector isolation, legality validation, deadlock/round guards).
 *   2. Deterministic 18x18 general pair coverage (round-robin or all-ordered).
 *   3. Real server-layer GameRoom + RoomInteractionBridge + StateProjector smoke matches.
 *   4. Detailed coverage report (generals, 41+2 cards, skills, rare mechanisms) + failure dumps.
 *
 * Usage:
 *   node scripts/fuzz-duel.mjs
 *   node scripts/fuzz-duel.mjs --games=2000 --mode=mixed --chaos=0.25
 *   node scripts/fuzz-duel.mjs --mode=all-ordered --games=306
 *   node scripts/fuzz-duel.mjs --replay=20261227 --p0=shen_ganning --p1=mou_huangzhong --chaos=0.2
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CARD_DEFS,
  DEFAULT_ROOM_CONFIG,
  getGeneralMeta,
} from '../packages/shared/dist/index.js';
import {
  createGameEngine,
  getPlayerEquipSkills,
  getPlayerGeneralSkills,
  getRegisteredGeneralIds,
  JUNZHENG_DECK_BLUEPRINTS,
  registerArmorSkills,
  registerWeaponSkills,
} from '../packages/engine/dist/index.js';
import { GameRoom, SessionStore } from '../packages/server/dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const QA_OUT_DIR = path.join(ROOT, 'tools', 'qa');
const FAILURES_DIR = path.join(QA_OUT_DIR, 'fuzz-failures');

const DECK_SIZE = JUNZHENG_DECK_BLUEPRINTS.length; // 160
const MAX_PROMPTS_PER_GAME = 5000;
const MAX_ROUNDS_PER_GAME = 150;
const MAX_FAILURE_FILES = 20;

// ============================================================================
// CLI Argument Parsing
// ============================================================================

function parseArgs(argv) {
  const opts = {
    games: 300,
    mode: 'mixed', // mixed | round-robin | all-ordered | random
    chaos: null, // null -> alternating pure HeuristicAI & mixed exploration
    seed: 20261227,
    serverGames: 10,
    replaySeed: null,
    p0: null,
    p1: null,
    jsonPath: null,
    strictCoverage: false,
    quiet: false,
  };

  for (const raw of argv) {
    if (raw === '--strict-coverage') opts.strictCoverage = true;
    else if (raw === '--quiet') opts.quiet = true;
    else if (raw.startsWith('--games=')) opts.games = Math.max(1, Number(raw.slice(8)) || 300);
    else if (raw.startsWith('--mode=')) opts.mode = raw.slice(7);
    else if (raw.startsWith('--chaos=')) {
      const v = Number(raw.slice(8));
      opts.chaos = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
    } else if (raw.startsWith('--seed=')) {
      opts.seed = Number(raw.slice(7)) >>> 0;
    } else if (raw.startsWith('--server-games=')) {
      const v = Number(raw.slice(15));
      opts.serverGames = Number.isFinite(v) && v >= 0 ? Math.floor(v) : 10;
    } else if (raw.startsWith('--replay=')) {
      opts.replaySeed = Number(raw.slice(9)) >>> 0;
    } else if (raw.startsWith('--p0=')) opts.p0 = raw.slice(5);
    else if (raw.startsWith('--p1=')) opts.p1 = raw.slice(5);
    else if (raw.startsWith('--json=')) opts.jsonPath = path.resolve(ROOT, raw.slice(7));
  }

  return opts;
}

// ============================================================================
// Deterministic PRNG (Mulberry32)
// ============================================================================

function createRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickRandom(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffleInPlace(rng, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ============================================================================
// Coverage Tracking
// ============================================================================

function buildDeckCardKeys() {
  const keys = new Set();
  for (const bp of JUNZHENG_DECK_BLUEPRINTS) {
    keys.add(bp.name);
    if (bp.name === 'sha' && bp.element === 'fire') keys.add('sha:fire');
    if (bp.name === 'sha' && bp.element === 'thunder') keys.add('sha:thunder');
  }
  return [...keys].sort();
}

function createCoverageTracker(allGenerals, expectedCards, expectedSkills) {
  return {
    allGenerals,
    expectedCards,
    expectedSkills,
    generalPicks: Object.fromEntries(allGenerals.map((g) => [g, 0])),
    generalWins: Object.fromEntries(allGenerals.map((g) => [g, 0])),
    generalSeat0Picks: Object.fromEntries(allGenerals.map((g) => [g, 0])),
    generalSeat0Wins: Object.fromEntries(allGenerals.map((g) => [g, 0])),
    unorderedPairs: new Set(),
    orderedPairs: new Set(),
    cardsUsed: {},
    skillsTriggered: {},
    events: {
      nullificationPrompts: 0,
      nullificationPlayed: 0,
      nullificationMaxDepth: 0,
      nullificationDepthGe2: 0,
      judgeTotal: 0,
      judgeHit: 0,
      judgeModified: 0,
      judgeByReason: {},
      damageTotal: 0,
      damageByElement: { normal: 0, fire: 0, thunder: 0 },
      chainedDamage: 0,
      healTotal: 0,
      recastCount: 0,
      mulliganRedraws: 0,
      peachSavePrompts: 0,
      drawPileReshuffles: 0,
      deaths: 0,
      chainToggles: 0,
      chaosOverrides: 0,
    },
  };
}

function inc(map, key, by = 1) {
  map[key] = (map[key] ?? 0) + by;
}

function recordCardUse(cov, name, element) {
  if (!name) return;
  inc(cov.cardsUsed, name);
  if (name === 'sha' && element === 'fire') inc(cov.cardsUsed, 'sha:fire');
  if (name === 'sha' && element === 'thunder') inc(cov.cardsUsed, 'sha:thunder');
}

function recordPair(cov, g0, g1) {
  if (!g0 || !g1 || g0 === 'blank' || g1 === 'blank') return;
  cov.orderedPairs.add(`${g0}|${g1}`);
  const pair = [g0, g1].sort().join('|');
  cov.unorderedPairs.add(pair);
}

// ============================================================================
// Match Schedule Builder (Round-Robin / All-Ordered / Mixed / Random)
// ============================================================================

function buildUnorderedPairs(generals) {
  const pairs = [];
  for (let i = 0; i < generals.length; i++) {
    for (let j = i + 1; j < generals.length; j++) {
      pairs.push([generals[i], generals[j]]);
    }
  }
  return pairs;
}

function buildOrderedPairs(generals) {
  const pairs = [];
  for (let i = 0; i < generals.length; i++) {
    for (let j = 0; j < generals.length; j++) {
      if (i !== j) pairs.push([generals[i], generals[j]]);
    }
  }
  return pairs;
}

function buildMatchPlan(opts, generals) {
  if (opts.replaySeed !== null) {
    return [
      {
        index: 0,
        seed: opts.replaySeed,
        draftMode: opts.p0 && opts.p1 ? 'free_pick' : 'random5',
        mulliganCount: 1,
        forcedGenerals: opts.p0 && opts.p1 ? { p0: opts.p0, p1: opts.p1 } : null,
        chaosRatio: opts.chaos ?? 0,
      },
    ];
  }

  const plan = [];
  const unordered = buildUnorderedPairs(generals);
  const ordered = buildOrderedPairs(generals);

  for (let i = 0; i < opts.games; i++) {
    const seed = (opts.seed + i * 7919) >>> 0;
    let draftMode = i % 4 === 0 ? 'free_pick' : 'random5';
    let mulliganCount = i % 3; // 0, 1, 2
    let forcedGenerals = null;
    let chaosRatio =
      opts.chaos !== null
        ? opts.chaos
        : i % 2 === 0
          ? 0
          : 0.18 + ((i % 5) * 0.04); // 0.18..0.34 mixed legal chaos

    if (opts.mode === 'round-robin') {
      const [a, b] = unordered[i % unordered.length];
      const swap = Math.floor(i / unordered.length) % 2 === 1 || i % 2 === 1;
      forcedGenerals = swap ? { p0: b, p1: a } : { p0: a, p1: b };
      draftMode = 'free_pick';
    } else if (opts.mode === 'all-ordered') {
      const [a, b] = ordered[i % ordered.length];
      forcedGenerals = { p0: a, p1: b };
      draftMode = 'free_pick';
    } else if (opts.mode === 'mixed' && i < unordered.length) {
      const [a, b] = unordered[i];
      forcedGenerals = i % 2 === 1 ? { p0: b, p1: a } : { p0: a, p1: b };
      draftMode = 'free_pick';
    }

    plan.push({
      index: i,
      seed,
      draftMode,
      mulliganCount,
      forcedGenerals,
      chaosRatio,
    });
  }

  return plan;
}

// ============================================================================
// Invariant Verifiers
// ============================================================================

function collectAllCards(state) {
  const seen = new Map(); // cardId -> location
  const duplicates = [];
  let total = 0;

  const track = (card, loc) => {
    total += 1;
    if (!card || !card.id) {
      duplicates.push({ cardId: '<missing-id>', prevLoc: 'none', nextLoc: loc });
      return;
    }
    if (seen.has(card.id)) {
      duplicates.push({ cardId: card.id, prevLoc: seen.get(card.id), nextLoc: loc });
    } else {
      seen.set(card.id, loc);
    }
  };

  for (const c of state.drawPile) track(c, 'drawPile');
  for (const c of state.discardPile) track(c, 'discardPile');
  for (const entry of state.processingCards) track(entry.card, 'processingCards');
  for (const p of state.players) {
    for (const c of p.hand) track(c, `${p.playerId}.hand`);
    for (const slot of ['weapon', 'armor', 'plusHorse', 'minusHorse']) {
      if (p.equips[slot]) track(p.equips[slot], `${p.playerId}.equips.${slot}`);
    }
    for (const j of p.judgeZone) track(j.card, `${p.playerId}.judgeZone`);
    for (const ex of p.exiles) {
      for (const c of ex.cards) track(c, `${p.playerId}.exiles.${ex.tag}`);
    }
  }

  return { total, seen, duplicates };
}

function checkStateInvariants(engine, phaseLabel, expectedDeckIds) {
  const { state } = engine;
  const issues = [];

  // 1) Card conservation & uniqueness
  const cardAudit = collectAllCards(state);
  if (cardAudit.duplicates.length > 0) {
    issues.push({
      type: 'DUPLICATE_CARDS',
      phase: phaseLabel,
      duplicates: cardAudit.duplicates.slice(0, 10),
    });
  }
  if (cardAudit.total !== DECK_SIZE) {
    const missing = [];
    for (const id of expectedDeckIds) {
      if (!cardAudit.seen.has(id)) missing.push(id);
    }
    const extra = [];
    for (const id of cardAudit.seen.keys()) {
      if (!expectedDeckIds.has(id)) extra.push(id);
    }
    issues.push({
      type: 'CARD_CONSERVATION',
      phase: phaseLabel,
      total: cardAudit.total,
      expected: DECK_SIZE,
      missing: missing.slice(0, 15),
      extra: extra.slice(0, 15),
    });
  }

  // 2) Player HP / alive / dying / equip slot consistency
  for (const p of state.players) {
    if (!Number.isFinite(p.maxHp) || p.maxHp < 0) {
      issues.push({ type: 'INVALID_MAX_HP', playerId: p.playerId, maxHp: p.maxHp });
    }
    if (!Number.isFinite(p.hp) || p.hp > p.maxHp) {
      issues.push({ type: 'HP_EXCEEDS_MAX', playerId: p.playerId, hp: p.hp, maxHp: p.maxHp });
    }
    if (p.dying && p.hp > 0) {
      issues.push({ type: 'DYING_WITH_POSITIVE_HP', playerId: p.playerId, hp: p.hp });
    }
    if (!p.alive && p.dying) {
      issues.push({ type: 'DEAD_AND_DYING', playerId: p.playerId });
    }
    for (const slot of ['weapon', 'armor', 'plusHorse', 'minusHorse']) {
      const eq = p.equips[slot];
      if (eq) {
        const expectedSlot = CARD_DEFS[eq.name]?.equipSlot;
        if (expectedSlot !== slot) {
          issues.push({
            type: 'WRONG_EQUIP_SLOT',
            playerId: p.playerId,
            slot,
            cardName: eq.name,
            expectedSlot,
          });
        }
      }
    }
  }

  return issues;
}

function checkProjectionAntiCheat(engine) {
  const { state } = engine;
  const issues = [];

  for (const viewer of state.players) {
    const view = engine.projectState(viewer.playerId);

    if ('drawPile' in view) {
      issues.push({ type: 'LEAK_DRAW_PILE', viewerId: viewer.playerId });
    }

    const tempPeeks = state.tempHandPeek.get(viewer.playerId);
    for (const other of state.players) {
      const pub = view.players.find((p) => p.playerId === other.playerId);
      if (!pub || pub.handCount !== other.hand.length) {
        issues.push({
          type: 'HAND_COUNT_MISMATCH',
          viewerId: viewer.playerId,
          targetId: other.playerId,
          projected: pub?.handCount,
          actual: other.hand.length,
        });
      }
      if (other.playerId !== viewer.playerId) {
        const canPeek = Boolean(tempPeeks?.has(other.playerId));
        if (!canPeek && view.self.knownOtherHands?.[other.playerId]) {
          issues.push({
            type: 'LEAK_OPPONENT_HAND',
            viewerId: viewer.playerId,
            targetId: other.playerId,
          });
        }
        // Hidden exile pile leak check
        for (const ex of other.exiles) {
          const allowed =
            ex.visibleTo === 'all' ||
            (Array.isArray(ex.visibleTo) && ex.visibleTo.includes(viewer.playerId));
          if (!allowed && ex.cards.length > 0) {
            const pubEx = pub?.exiles.find((e) => e.tag === ex.tag);
            if (pubEx && pubEx.cards) {
              issues.push({
                type: 'LEAK_EXILE_CARDS',
                viewerId: viewer.playerId,
                targetId: other.playerId,
                tag: ex.tag,
              });
            }
          }
        }
      }
    }
  }

  return issues;
}

// ============================================================================
// Chaos Legal Action Mixer (explores rare legal branches without invalid moves)
// ============================================================================

function findCardOnPlayer(player, cardId) {
  const h = player.hand.find((c) => c.id === cardId);
  if (h) return h;
  for (const s of ['weapon', 'armor', 'plusHorse', 'minusHorse']) {
    if (player.equips[s]?.id === cardId) return player.equips[s];
  }
  const j = player.judgeZone.find((e) => e.card.id === cardId);
  if (j) return j.card;
  return null;
}

function buildRandomCardSubset(rng, player, validCardIds, minCount, maxCount, sameSuit, distinctSuits) {
  const ids = shuffleInPlace(rng, [...validCardIds]);
  if (minCount === 0 && rng() < 0.2) return [];
  const targetCount =
    maxCount > minCount
      ? minCount + Math.floor(rng() * (maxCount - minCount + 1))
      : minCount;

  if (sameSuit) {
    const bySuit = new Map();
    for (const id of ids) {
      const card = findCardOnPlayer(player, id);
      if (!card) continue;
      if (!bySuit.has(card.suit)) bySuit.set(card.suit, []);
      bySuit.get(card.suit).push(id);
    }
    const buckets = [...bySuit.values()].filter((b) => b.length >= minCount);
    if (buckets.length === 0) return null;
    const bucket = pickRandom(rng, buckets);
    const take = Math.min(targetCount, bucket.length);
    return bucket.slice(0, take);
  }

  if (distinctSuits) {
    const picked = [];
    const seen = new Set();
    for (const id of ids) {
      const card = findCardOnPlayer(player, id);
      if (!card || seen.has(card.suit)) continue;
      seen.add(card.suit);
      picked.push(id);
      if (picked.length >= targetCount) break;
    }
    if (picked.length < minCount) return null;
    return picked;
  }

  if (ids.length < minCount) return null;
  return ids.slice(0, Math.min(targetCount, ids.length));
}

function computeChaosCandidate(engine, rng, playerId, request) {
  const player = engine.state.playerMap.get(playerId);
  if (!player) return null;

  switch (request.kind) {
    case 'play_phase': {
      const actions = [];
      for (const opt of request.playableCards) {
        if (opt.canRecast) {
          actions.push({ kind: 'play_phase', requestId: request.requestId, action: 'recast_card', cardId: opt.cardId });
        }
        if (opt.needsTarget || opt.minTargets > 0) {
          if (opt.validTargetIds.length >= opt.minTargets) {
            const shuffledTargets = shuffleInPlace(rng, [...opt.validTargetIds]);
            const tCount =
              opt.maxTargets > opt.minTargets
                ? opt.minTargets + Math.floor(rng() * (Math.min(opt.maxTargets, shuffledTargets.length) - opt.minTargets + 1))
                : opt.minTargets;
            actions.push({
              kind: 'play_phase',
              requestId: request.requestId,
              action: 'use_card',
              cardId: opt.cardId,
              targetIds: shuffledTargets.slice(0, tCount),
            });
          }
        } else {
          actions.push({ kind: 'play_phase', requestId: request.requestId, action: 'use_card', cardId: opt.cardId });
        }
      }
      for (const sk of request.usableSkills) {
        const cards = buildRandomCardSubset(
          rng,
          player,
          sk.validCardIds,
          sk.minCards,
          sk.maxCards,
          sk.sameSuitRequired,
          false
        );
        if (!cards) continue;
        if (sk.minTargets > 0 && sk.validTargetIds.length < sk.minTargets) continue;
        const shuffledTargets = shuffleInPlace(rng, [...sk.validTargetIds]);
        const maxT = Math.min(sk.maxTargets, shuffledTargets.length);
        const tCount = sk.maxTargets > sk.minTargets ? sk.minTargets + Math.floor(rng() * (maxT - sk.minTargets + 1)) : sk.minTargets;
        // Favor including skills more often so rare general hooks trigger
        const resp = {
          kind: 'play_phase',
          requestId: request.requestId,
          action: 'use_skill',
          skillId: sk.skillId,
          selectedCardIds: cards,
          targetIds: shuffledTargets.slice(0, tCount),
          ...(sk.viewAsCardName ? { viewAsCardName: sk.viewAsCardName } : {}),
        };
        actions.push(resp, resp);
      }
      actions.push({ kind: 'play_phase', requestId: request.requestId, action: 'end_phase' });
      return pickRandom(rng, actions);
    }

    case 'use_or_play_card': {
      const choices = [];
      for (const cid of request.validCardIds) {
        choices.push({ kind: 'use_or_play_card', requestId: request.requestId, cardId: cid });
      }
      for (const sk of request.usableViewAsSkills) {
        const cards = buildRandomCardSubset(
          rng,
          player,
          sk.validCardIds,
          sk.minCards,
          sk.maxCards,
          sk.sameSuitRequired,
          false
        );
        if (!cards) continue;
        choices.push({
          kind: 'use_or_play_card',
          requestId: request.requestId,
          skillId: sk.skillId,
          selectedCardIds: cards,
          ...(sk.viewAsCardName ? { viewAsCardName: sk.viewAsCardName } : {}),
        });
      }
      if (request.cancellable) {
        choices.push({ kind: 'use_or_play_card', requestId: request.requestId, cancelled: true });
      }
      return choices.length > 0 ? pickRandom(rng, choices) : null;
    }

    case 'choose_cards': {
      if (request.cancellable && rng() < 0.25) {
        return { kind: 'choose_cards', requestId: request.requestId, cancelled: true, selectedCardIds: [] };
      }
      const picked = buildRandomCardSubset(
        rng,
        player,
        request.validCardIds,
        request.minCount,
        request.maxCount,
        request.sameSuitRequired,
        request.distinctSuitsRequired
      );
      if (!picked) return null;
      return { kind: 'choose_cards', requestId: request.requestId, selectedCardIds: picked };
    }

    case 'choose_target': {
      if (request.cancellable && rng() < 0.2) {
        return { kind: 'choose_target', requestId: request.requestId, cancelled: true, targetIds: [] };
      }
      if (request.validTargetIds.length < request.minTargets) return null;
      const shuffled = shuffleInPlace(rng, [...request.validTargetIds]);
      const maxT = Math.min(request.maxTargets, shuffled.length);
      const tCount = request.maxTargets > request.minTargets ? request.minTargets + Math.floor(rng() * (maxT - request.minTargets + 1)) : request.minTargets;
      return { kind: 'choose_target', requestId: request.requestId, targetIds: shuffled.slice(0, tCount) };
    }

    case 'choose_option': {
      const enabled = request.options.filter((o) => !o.disabled);
      if (enabled.length === 0) return null;
      return { kind: 'choose_option', requestId: request.requestId, optionId: pickRandom(rng, enabled).id };
    }

    case 'card_picker': {
      if (request.cancellable && rng() < 0.2) {
        return { kind: 'card_picker', requestId: request.requestId, cancelled: true, selectedPickIds: [] };
      }
      const items = [];
      for (const sec of request.sections) {
        for (const item of sec.items) {
          if (!item.disabled) items.push(item);
        }
      }
      shuffleInPlace(rng, items);
      const targetCount =
        request.maxSelect > request.minSelect
          ? request.minSelect + Math.floor(rng() * (Math.min(request.maxSelect, items.length) - request.minSelect + 1))
          : request.minSelect;
      if (request.distinctSuits) {
        const picked = [];
        const seen = new Set();
        for (const item of items) {
          if (item.faceUp && item.card) {
            if (seen.has(item.card.suit)) continue;
            seen.add(item.card.suit);
          }
          picked.push(item.pickId);
          if (picked.length >= targetCount) break;
        }
        if (picked.length < request.minSelect) return null;
        return { kind: 'card_picker', requestId: request.requestId, selectedPickIds: picked };
      }
      if (items.length < request.minSelect) return null;
      return {
        kind: 'card_picker',
        requestId: request.requestId,
        selectedPickIds: items.slice(0, targetCount).map((i) => i.pickId),
      };
    }

    case 'mulligan':
      if (request.remainingCount <= 0) return null;
      return { kind: 'mulligan', requestId: request.requestId, redraw: rng() < 0.5 };

    default:
      return null;
  }
}

// ============================================================================
// Failure Reporter
// ============================================================================

let savedFailures = 0;

function saveFailureDump(spec, engine, errorMsg, issues, recentPrompts) {
  if (savedFailures >= MAX_FAILURE_FILES) return null;
  savedFailures += 1;
  mkdirSync(FAILURES_DIR, { recursive: true });
  const p0 = engine?.state?.players?.[0]?.generalId ?? spec.forcedGenerals?.p0 ?? 'unknown';
  const p1 = engine?.state?.players?.[1]?.generalId ?? spec.forcedGenerals?.p1 ?? 'unknown';
  const file = path.join(FAILURES_DIR, `fail-${spec.seed}-${Date.now()}.json`);
  const replayCmd = `node scripts/fuzz-duel.mjs --replay=${spec.seed} --p0=${p0} --p1=${p1} --chaos=${spec.chaosRatio.toFixed(2)}`;
  const payload = {
    seed: spec.seed,
    gameIndex: spec.index,
    draftMode: spec.draftMode,
    mulliganCount: spec.mulliganCount,
    chaosRatio: spec.chaosRatio,
    p0General: p0,
    p1General: p1,
    replayCmd,
    error: errorMsg,
    issues,
    roundNumber: engine?.state?.roundNumber ?? 0,
    phase: engine?.state?.turn?.phase ?? 'unknown',
    recentPrompts: recentPrompts.slice(-10),
    recentLogs: engine?.state?.logs?.slice(-30) ?? [],
  };
  writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8');
  return { file, replayCmd };
}

// ============================================================================
// Single Engine Match Runner
// ============================================================================

async function runSingleEngineMatch(spec, expectedDeckIds, cov) {
  const rng = createRng((spec.seed ^ 0x9e3779b9) >>> 0);
  const recentPrompts = [];
  let promptCount = 0;
  let lastDrawCount = DECK_SIZE;
  let nulliDepth = 0;
  let firstInvariantIssue = null;
  let engine;

  const config = {
    gameId: `fuzz_${spec.index + 1}_${spec.seed}`,
    seed: spec.seed,
    roomConfig: {
      ...DEFAULT_ROOM_CONFIG,
      mode: 'duel-1v1',
      draftMode: spec.draftMode,
      mulliganCount: spec.mulliganCount,
      enableBlankGenerals: false,
      allowGeneralDuplicates: false,
    },
    players: [
      { playerId: 'ai_1', seatIndex: 0, nickname: 'AI-先手', isAi: true },
      { playerId: 'ai_2', seatIndex: 1, nickname: 'AI-后手', isAi: true },
    ],
  };

  const port = {
    async ask(playerId, request) {
      promptCount += 1;

      if (promptCount > MAX_PROMPTS_PER_GAME) {
        engine.abort(`exceeded ${MAX_PROMPTS_PER_GAME} prompts`);
        throw new Error(`PROMPT_CAP_EXCEEDED (${MAX_PROMPTS_PER_GAME}) at round ${engine.state.roundNumber}`);
      }
      if (engine.state.roundNumber > MAX_ROUNDS_PER_GAME) {
        engine.abort(`exceeded ${MAX_ROUNDS_PER_GAME} rounds`);
        throw new Error(`ROUND_CAP_EXCEEDED (${MAX_ROUNDS_PER_GAME})`);
      }

      // Check dead player never gets play_phase
      const actor = engine.state.playerMap.get(playerId);
      if (request.kind === 'play_phase' && actor && !actor.alive) {
        throw new Error(`DEAD_PLAYER_PLAY_PHASE (${playerId})`);
      }

      // Detect drawPile reshuffle
      if (engine.state.drawPile.length > lastDrawCount + 2) {
        cov.events.drawPileReshuffles += 1;
      }
      lastDrawCount = engine.state.drawPile.length;

      // Track request metrics
      if (request.kind === 'use_or_play_card' && request.reason === 'nullification') {
        cov.events.nullificationPrompts += 1;
      }
      if (request.kind === 'use_or_play_card' && request.reason === 'peach_save') {
        cov.events.peachSavePrompts += 1;
      }

      // Check mid-game invariants (after initial deck dealt; during draft hand/draw may still be full 160)
      if (!firstInvariantIssue && engine.state.drawPile.length + engine.state.discardPile.length >= 0) {
        const inv = checkStateInvariants(engine, `ask:${request.kind}:${request.reason ?? ''}`, expectedDeckIds);
        if (inv.length > 0) {
          firstInvariantIssue = inv;
        }
        if (!firstInvariantIssue && promptCount % 12 === 0) {
          const ac = checkProjectionAntiCheat(engine);
          if (ac.length > 0) firstInvariantIssue = ac;
        }
      }

      // Forced round-robin / replay general selection
      let resp = null;
      if (request.kind === 'choose_general' && spec.forcedGenerals) {
        const targetGen = playerId === 'ai_1' ? spec.forcedGenerals.p0 : spec.forcedGenerals.p1;
        if (request.candidateGeneralIds.includes(targetGen)) {
          resp = { kind: 'choose_general', requestId: request.requestId, generalId: targetGen };
        }
      }

      // Chaos legal move exploration
      if (!resp && spec.chaosRatio > 0 && request.kind !== 'choose_general' && rng() < spec.chaosRatio) {
        const candidate = computeChaosCandidate(engine, rng, playerId, request);
        if (candidate && engine.validateResponse(playerId, request, candidate).valid) {
          resp = candidate;
          cov.events.chaosOverrides += 1;
        }
      }

      // Default HeuristicAI decision
      if (!resp) {
        resp = engine.computeAiResponse(playerId, request);
      }

      // Strict validation gate
      const validation = engine.validateResponse(playerId, request, resp);
      if (!validation.valid) {
        throw new Error(`ILLEGAL_RESPONSE (${request.kind}): ${validation.code} - ${validation.message}`);
      }

      // Track selected skills / recast / mulligan / nullification chains
      if (resp.kind === 'play_phase' && resp.action === 'recast_card') {
        cov.events.recastCount += 1;
      }
      if (resp.kind === 'play_phase' && resp.action === 'use_skill' && resp.skillId) {
        inc(cov.skillsTriggered, resp.skillId);
      }
      if (resp.kind === 'use_or_play_card' && resp.skillId) {
        inc(cov.skillsTriggered, resp.skillId);
      }
      if (resp.kind === 'use_or_play_card' && request.reason === 'nullification') {
        if (!resp.cancelled) {
          cov.events.nullificationPlayed += 1;
          nulliDepth += 1;
          if (nulliDepth > cov.events.nullificationMaxDepth) {
            cov.events.nullificationMaxDepth = nulliDepth;
          }
          if (nulliDepth >= 2) cov.events.nullificationDepthGe2 += 1;
        }
      } else {
        nulliDepth = 0;
      }
      if (resp.kind === 'mulligan' && resp.redraw) {
        cov.events.mulliganRedraws += 1;
      }

      recentPrompts.push({
        kind: request.kind,
        reason: request.reason ?? null,
        playerId,
        action: resp.action ?? (resp.cancelled ? 'cancelled' : resp.cardId ?? resp.skillId ?? resp.optionId ?? resp.generalId ?? resp.redraw),
      });
      if (recentPrompts.length > 15) recentPrompts.shift();

      return resp;
    },
  };

  engine = createGameEngine(config, port, {
    onStateChange: () => {},
    onFxEvents: (events) => {
      for (const ev of events) {
        if (ev.type === 'card_use') {
          recordCardUse(cov, ev.virtualName ?? ev.card?.name, ev.virtualElement ?? ev.card?.element);
          if (ev.skillId) inc(cov.skillsTriggered, ev.skillId);
        } else if (ev.type === 'skill_trigger') {
          inc(cov.skillsTriggered, ev.skillId);
        } else if (ev.type === 'judge_result') {
          cov.events.judgeTotal += 1;
          if (ev.success) cov.events.judgeHit += 1;
          if (ev.modifiedByPlayerId) cov.events.judgeModified += 1;
          inc(cov.events.judgeByReason, ev.reason);
        } else if (ev.type === 'damage') {
          cov.events.damageTotal += 1;
          inc(cov.events.damageByElement, ev.element ?? 'normal');
          if (ev.chained) cov.events.chainedDamage += 1;
        } else if (ev.type === 'heal') {
          cov.events.healTotal += 1;
        } else if (ev.type === 'chain_toggle') {
          cov.events.chainToggles += 1;
        } else if (ev.type === 'death') {
          cov.events.deaths += 1;
        }
      }
    },
  });

  try {
    const result = await engine.start();

    // End-of-game sanity & invariants
    const endIssues = [
      ...(firstInvariantIssue ?? []),
      ...checkStateInvariants(engine, 'end_of_game', expectedDeckIds),
      ...checkProjectionAntiCheat(engine),
    ];

    if (!result || result.rounds <= 0 || result.rounds > MAX_ROUNDS_PER_GAME || result.winnerPlayerIds.length > 1) {
      endIssues.push({ type: 'INVALID_VICTORY_RESULT', result });
    }

    if (endIssues.length > 0) {
      const dump = saveFailureDump(spec, engine, `Invariant violation (${endIssues[0].type})`, endIssues, recentPrompts);
      return { ok: false, issues: endIssues, dump, prompts: promptCount, rounds: result?.rounds ?? 0 };
    }

    // Track general stats
    const p0 = engine.state.players[0];
    const p1 = engine.state.players[1];
    if (p0?.generalId) {
      inc(cov.generalPicks, p0.generalId);
      inc(cov.generalSeat0Picks, p0.generalId);
    }
    if (p1?.generalId) inc(cov.generalPicks, p1.generalId);
    recordPair(cov, p0?.generalId, p1?.generalId);

    const winnerId = result.winnerPlayerIds[0] ?? null;
    if (winnerId === 'ai_1' && p0?.generalId) {
      inc(cov.generalWins, p0.generalId);
      inc(cov.generalSeat0Wins, p0.generalId);
    } else if (winnerId === 'ai_2' && p1?.generalId) {
      inc(cov.generalWins, p1.generalId);
    }

    return {
      ok: true,
      winnerId,
      rounds: result.rounds,
      prompts: promptCount,
      logs: engine.state.logs,
    };
  } catch (err) {
    const dump = saveFailureDump(
      spec,
      engine,
      err instanceof Error ? `${err.message}\n${err.stack}` : String(err),
      firstInvariantIssue ?? [],
      recentPrompts
    );
    return { ok: false, error: err?.message ?? String(err), dump, prompts: promptCount, rounds: engine?.state?.roundNumber ?? 0 };
  }
}

// ============================================================================
// Server-Layer Smoke Fuzz (real GameRoom + RoomInteractionBridge + StateProjector)
// ============================================================================

async function runServerRoomSmoke(count, baseSeed) {
  if (count <= 0) return { ok: true, games: 0, failures: [], rematchVerified: false };
  const failures = [];
  let rematchVerified = false;
  let totalMessages = 0;

  for (let i = 0; i < count; i++) {
    const sessionStore = new SessionStore();
    const received = [];
    let leakDetected = null;
    let gameOverResolve;
    let gameOverPromise = new Promise((r) => { gameOverResolve = r; });

    const mockWs = {
      readyState: 1,
      OPEN: 1,
      CONNECTING: 0,
      send(raw) {
        totalMessages += 1;
        const msg = JSON.parse(String(raw));
        received.push(msg);
        if (msg.type === 'GAME_STATE') {
          if ('drawPile' in msg.state) leakDetected = 'LEAK_DRAW_PILE_WS';
          if (typeof msg.state.drawPileCount !== 'number') leakDetected = 'INVALID_DRAW_COUNT_WS';
          if (!Array.isArray(msg.state.self?.hand)) leakDetected = 'MISSING_SELF_HAND_WS';
        }
        if (msg.type === 'GAME_OVER') {
          gameOverResolve(msg);
        }
      },
      close() { this.readyState = 3; },
    };

    const hostSession = sessionStore.createSession(`FuzzHost${i}`, mockWs);
    const room = new GameRoom({
      roomId: `FZZ${String(i).padStart(3, '0')}`,
      hostSession,
      vsAi: true,
      config: {
        mode: 'duel-1v1',
        draftMode: i % 2 === 0 ? 'random5' : 'free_pick',
        mulliganCount: i % 2 === 0 ? 1 : 0,
        enableBlankGenerals: false,
      },
      sessionStore,
      createEngine: createGameEngine,
      bridgeTiming: {
        aiDelayMs: 0,
        trusteeDelayMs: 0,
        offlineGraceMs: 0,
        minReplayTimeoutMs: 100,
        paceScale: 0,
      },
      onRoomEmpty: () => {},
    });

    try {
      const startRes = room.startGame(hostSession.playerId);
      if (!startRes.ok) throw new Error(`startGame failed: ${startRes.message}`);
      // launchMatch resets seat.trustee to false, so enable trustee AFTER startGame
      room.setTrustee(hostSession.playerId, true);

      const overMsg = await Promise.race([
        gameOverPromise,
        new Promise((_, rej) => setTimeout(() => rej(new Error(`Server GameRoom match ${i + 1} timed out`)), 15_000)),
      ]);
      if (!overMsg?.result?.winnerLabelZh) {
        throw new Error(`Invalid GAME_OVER payload on room ${i + 1}`);
      }
      if (leakDetected) {
        throw new Error(`Server projection violation: ${leakDetected}`);
      }

      // Verify playAgain() resets cleanly and finishes a 2nd match on the very first room
      if (i === 0) {
        gameOverPromise = new Promise((r) => { gameOverResolve = r; });
        const rematchRes = room.playAgain(hostSession.playerId);
        if (!rematchRes.ok) throw new Error(`playAgain failed: ${rematchRes.message}`);
        room.setTrustee(hostSession.playerId, true);
        const over2 = await Promise.race([
          gameOverPromise,
          new Promise((_, rej) => setTimeout(() => rej(new Error('Server rematch timed out')), 15_000)),
        ]);
        if (!over2?.result?.winnerLabelZh) throw new Error('Invalid rematch GAME_OVER payload');
        rematchVerified = true;
      }
    } catch (err) {
      failures.push({ roomIndex: i, seed: baseSeed + i, error: err?.message ?? String(err) });
    } finally {
      room.close('fuzz_done');
    }
  }

  return { ok: failures.length === 0, games: count, totalMessages, rematchVerified, failures };
}

// ============================================================================
// Main Entrypoint
// ============================================================================

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.jsonPath && opts.replaySeed === null) {
    opts.jsonPath = path.join(QA_OUT_DIR, 'fuzz-report.json');
  }
  registerWeaponSkills();
  registerArmorSkills();
  const generals = getRegisteredGeneralIds(false).sort();
  const expectedDeckIds = new Set(JUNZHENG_DECK_BLUEPRINTS.map((_, idx) => `card_${idx + 1}`));
  const expectedCards = buildDeckCardKeys();

  // Gather all expected skill IDs (18 generals + equipped weapon/armor triggers)
  const expectedSkillsSet = new Set();
  const passiveSkillsSet = new Set();
  const classifySkill = (sk) => {
    expectedSkillsSet.add(sk.id);
    if (sk.modifier && (!sk.triggers || sk.triggers.length === 0) && !sk.active && !sk.viewAs) {
      passiveSkillsSet.add(sk.id);
    }
  };
  for (const gid of generals) {
    for (const sk of getPlayerGeneralSkills({ generalId: gid, extraSkills: [] })) {
      classifySkill(sk);
    }
  }
  for (const [cardName, def] of Object.entries(CARD_DEFS)) {
    if (def.category === 'equip' && (def.subType === 'weapon' || def.subType === 'armor')) {
      for (const e of getPlayerEquipSkills({ equips: { weapon: def.subType === 'weapon' ? { name: cardName } : null, armor: def.subType === 'armor' ? { name: cardName } : null, plusHorse: null, minusHorse: null } })) {
        classifySkill(e.skill);
      }
    }
  }
  const expectedSkills = [...expectedSkillsSet].sort();
  const activeExpectedSkills = expectedSkills.filter((s) => !passiveSkillsSet.has(s));
  const passiveSkills = [...passiveSkillsSet].sort();

  const cov = createCoverageTracker(generals, expectedCards, expectedSkills);
  const plan = buildMatchPlan(opts, generals);

  if (!opts.quiet) {
    console.log(
      `=== Sanguosha Dual-AI Fuzz (${plan.length} engine games, mode=${opts.mode}, chaos=${opts.chaos ?? 'mixed'}, server=${opts.replaySeed !== null ? 0 : opts.serverGames}) ===`
    );
  }

  const startMs = Date.now();
  let passed = 0;
  let failed = 0;
  let totalPrompts = 0;
  let totalRounds = 0;
  let maxRounds = 0;
  let p0Wins = 0;
  let p1Wins = 0;
  let draws = 0;
  const failures = [];

  for (const spec of plan) {
    const res = await runSingleEngineMatch(spec, expectedDeckIds, cov);
    totalPrompts += res.prompts;
    totalRounds += res.rounds;
    if (res.rounds > maxRounds) maxRounds = res.rounds;

    if (res.ok) {
      passed += 1;
      if (res.winnerId === 'ai_1') p0Wins += 1;
      else if (res.winnerId === 'ai_2') p1Wins += 1;
      else draws += 1;
      if (opts.replaySeed !== null && res.logs) {
        console.log(`\n[Replay seed=${spec.seed}] OK in ${res.rounds} rounds, ${res.prompts} prompts, winner=${res.winnerId ?? 'draw'}`);
        for (const l of res.logs.slice(-30)) console.log(`  [R${l.id}] ${l.text}`);
      }
    } else {
      failed += 1;
      failures.push({
        seed: spec.seed,
        index: spec.index,
        error: res.error ?? res.issues?.[0]?.type,
        replayCmd: res.dump?.replayCmd,
        dumpFile: res.dump?.file,
      });
      if (!opts.quiet) {
        console.error(
          `[FAIL] game #${spec.index + 1} seed=${spec.seed}: ${res.error ?? JSON.stringify(res.issues?.[0])}`
        );
        if (res.dump?.replayCmd) console.error(`       Replay: ${res.dump.replayCmd}`);
      }
    }
  }

  const engineElapsedMs = Date.now() - startMs;

  // Run server GameRoom smoke fuzz unless replaying a single seed
  let serverResult = { ok: true, games: 0, failures: [], rematchVerified: false, totalMessages: 0 };
  if (opts.replaySeed === null && opts.serverGames > 0) {
    const srvStart = Date.now();
    serverResult = await runServerRoomSmoke(opts.serverGames, opts.seed + 99999);
    serverResult.elapsedMs = Date.now() - srvStart;
    if (!serverResult.ok && !opts.quiet) {
      for (const f of serverResult.failures) {
        console.error(`[FAIL] Server GameRoom #${f.roomIndex + 1}: ${f.error}`);
      }
    }
  }

  // Coverage gaps (separate passive modifier-only skills from active/triggered skills)
  const uncoveredGenerals = generals.filter((g) => (cov.generalPicks[g] ?? 0) === 0);
  const uncoveredCards = expectedCards.filter((c) => !cov.cardsUsed[c]);
  const uncoveredSkills = activeExpectedSkills.filter((s) => !cov.skillsTriggered[s]);

  const totalUnordered = (generals.length * (generals.length - 1)) / 2;
  const totalOrdered = generals.length * (generals.length - 1);

  const report = {
    timestamp: new Date().toISOString(),
    config: {
      games: plan.length,
      mode: opts.mode,
      chaos: opts.chaos ?? 'mixed',
      seed: opts.seed,
      serverGames: opts.replaySeed !== null ? 0 : opts.serverGames,
    },
    engine: {
      passed,
      failed,
      elapsedMs: engineElapsedMs,
      totalPrompts,
      avgRounds: Number((totalRounds / Math.max(1, plan.length)).toFixed(2)),
      maxRounds,
      p0Wins,
      p1Wins,
      draws,
      failures,
    },
    server: serverResult,
    coverage: {
      generalsHit: `${generals.length - uncoveredGenerals.length}/${generals.length}`,
      unorderedPairsHit: `${cov.unorderedPairs.size}/${totalUnordered}`,
      orderedPairsHit: `${cov.orderedPairs.size}/${totalOrdered}`,
      cardsHit: `${expectedCards.length - uncoveredCards.length}/${expectedCards.length}`,
      skillsHit: `${activeExpectedSkills.length - uncoveredSkills.length}/${activeExpectedSkills.length}`,
      passiveSkills,
      uncoveredGenerals,
      uncoveredCards,
      uncoveredSkills,
      events: cov.events,
      generalStats: generals.map((g) => ({
        generalId: g,
        nameZh: getGeneralMeta(g).nameZh,
        picks: cov.generalPicks[g],
        wins: cov.generalWins[g],
        winRate: cov.generalPicks[g] ? Number(((cov.generalWins[g] / cov.generalPicks[g]) * 100).toFixed(1)) : 0,
        seat0WinRate: cov.generalSeat0Picks[g] ? Number(((cov.generalSeat0Wins[g] / cov.generalSeat0Picks[g]) * 100).toFixed(1)) : 0,
      })),
    },
  };

  if (opts.jsonPath) {
    mkdirSync(path.dirname(opts.jsonPath), { recursive: true });
    writeFileSync(opts.jsonPath, JSON.stringify(report, null, 2), 'utf8');
  }

  // Console summary
  console.log(
    `[Engine Fuzz] ${passed}/${plan.length} passed (${failed} failed) in ${engineElapsedMs}ms | ` +
      `prompts=${totalPrompts} | avgRounds=${report.engine.avgRounds} (max=${maxRounds}) | ` +
      `P1=${p0Wins} P2=${p1Wins} draw=${draws}`
  );
  console.log(
    `[Coverage] Generals=${report.coverage.generalsHit} | Pairs=${report.coverage.unorderedPairsHit} (ordered ${report.coverage.orderedPairsHit}) | ` +
      `Cards=${report.coverage.cardsHit} | ActiveSkills=${report.coverage.skillsHit} (+${passiveSkills.length} passive)`
  );
  console.log(
    `[Rare Events] nulliPrompts=${cov.events.nullificationPrompts} (played=${cov.events.nullificationPlayed}, depth>=2=${cov.events.nullificationDepthGe2}, maxDepth=${cov.events.nullificationMaxDepth}) | ` +
      `judges=${cov.events.judgeTotal} (hit=${cov.events.judgeHit}, modified=${cov.events.judgeModified}) | ` +
      `dmg=${JSON.stringify(cov.events.damageByElement)} chained=${cov.events.chainedDamage} | ` +
      `recast=${cov.events.recastCount} mulligan=${cov.events.mulliganRedraws} peachSave=${cov.events.peachSavePrompts} reshuffle=${cov.events.drawPileReshuffles} chaos=${cov.events.chaosOverrides}`
  );
  if (serverResult.games > 0) {
    console.log(
      `[Server Smoke] ${serverResult.games - serverResult.failures.length}/${serverResult.games} GameRoom matches passed in ${serverResult.elapsedMs}ms | ` +
        `msgs=${serverResult.totalMessages} | rematch=${serverResult.rematchVerified ? 'OK' : 'SKIP/FAIL'}`
    );
  }
  if (uncoveredCards.length > 0 || uncoveredSkills.length > 0 || uncoveredGenerals.length > 0) {
    console.log(
      `[WARN Coverage Gaps] generals=${uncoveredGenerals.join(',') || 'none'} | ` +
        `cards=${uncoveredCards.join(',') || 'none'} | skills=${uncoveredSkills.join(',') || 'none'}`
    );
  }
  if (opts.jsonPath && existsSync(opts.jsonPath) && !opts.quiet) {
    console.log(`[Report] ${opts.jsonPath}`);
  }

  const coverageFailed =
    opts.strictCoverage && (uncoveredGenerals.length > 0 || uncoveredCards.length > 0 || uncoveredSkills.length > 0);
  process.exit(failed === 0 && serverResult.ok && !coverageFailed ? 0 : 1);
}

main().catch((err) => {
  console.error('[fuzz-duel] Fatal error:', err);
  process.exit(1);
});
