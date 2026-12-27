import {
  CARD_DEFS,
  getSuitColor,
  type CardColor,
  type CardInstance,
  type EquipSlot,
  type PlayPhaseRequest,
  type PlayPhaseResponse,
  type PlayableCardOption,
  type Suit,
} from '@sgs/shared';
import {
  getPlayerAllCards,
  getPlayerEquipList,
  type GameState,
  type PlayerState,
} from '../core/GameState.js';
import { ModifierEngine } from '../core/ModifierEngine.js';
import { SeatRing } from '../core/SeatRing.js';
import type { GameModePlugin } from '../modes/types.js';

export const aiSeats = new SeatRing();
export const aiModifiers = new ModifierEngine();

export interface ScoredPlayAction {
  score: number;
  response: Omit<PlayPhaseResponse, 'requestId' | 'kind'>;
  debugReason?: string;
}

export interface AiTurnMemory {
  /** Fallback tracking for 留赞 奋音 last card color used in this turn. */
  lastCardColorByTurnKey: Map<string, CardColor>;
  /** Tracks how many times AI replaced an already-filled equip slot this turn (loop guard). */
  equipReplacementsByTurnKey: Map<string, number>;
}

export function createAiTurnMemory(): AiTurnMemory {
  return {
    lastCardColorByTurnKey: new Map(),
    equipReplacementsByTurnKey: new Map(),
  };
}

export function getTurnMemoryKey(state: GameState, playerId: string): string {
  return `${state.gameId}:${state.turn.turnNumber}:${playerId}`;
}

export function getEnemies(
  state: GameState,
  mode: GameModePlugin,
  playerId: string
): PlayerState[] {
  return aiSeats
    .getAlivePlayers(state)
    .filter(
      (p) =>
        p.playerId !== playerId &&
        mode.getRelation(state, playerId, p.playerId) === 'enemy'
    );
}

export function getAllies(
  state: GameState,
  mode: GameModePlugin,
  playerId: string
): PlayerState[] {
  return aiSeats
    .getAlivePlayers(state)
    .filter(
      (p) =>
        p.playerId !== playerId &&
        mode.getRelation(state, playerId, p.playerId) === 'ally'
    );
}

export function getPlayerEquipCount(player: PlayerState): number {
  return getPlayerEquipList(player).length;
}

// ============================================================================
// General-State Inspection Helpers (resilient to mark / flag naming conventions)
// ============================================================================

const ALL_SUITS: readonly Suit[] = ['spade', 'heart', 'club', 'diamond'];

function isSuitValue(v: unknown): v is Suit {
  return v === 'spade' || v === 'heart' || v === 'club' || v === 'diamond';
}

/** Detects recorded suits for 谋黄忠 烈弓 from player.marks or turnFlags. */
export function getLiegongRecordedSuits(player: PlayerState): Suit[] {
  const found = new Set<Suit>();
  for (const [key, mark] of Object.entries(player.marks)) {
    const lk = key.toLowerCase();
    if (!lk.includes('liegong') && !lk.includes('suit')) continue;
    if (Array.isArray(mark.value)) {
      for (const v of mark.value) {
        if (isSuitValue(v)) found.add(v);
      }
    } else if (typeof mark.value === 'string') {
      if (mark.value.includes('♠') || mark.value.includes('spade')) found.add('spade');
      if (mark.value.includes('♥') || mark.value.includes('heart')) found.add('heart');
      if (mark.value.includes('♣') || mark.value.includes('club')) found.add('club');
      if (mark.value.includes('♦') || mark.value.includes('diamond')) found.add('diamond');
    }
  }
  return [...found];
}

/** Detects last played card color this turn for 留赞 奋音. */
export function getLiuzanLastColor(
  state: GameState,
  player: PlayerState,
  memory?: AiTurnMemory
): CardColor | null {
  for (const [key, val] of Object.entries(player.turnFlags)) {
    const lk = key.toLowerCase();
    if ((lk.includes('fenyin') || lk.includes('color')) && (val === 'red' || val === 'black')) {
      return val;
    }
  }
  for (const [key, val] of Object.entries(state.turn.flags)) {
    const lk = key.toLowerCase();
    if ((lk.includes('fenyin') || lk.includes('color')) && (val === 'red' || val === 'black')) {
      return val;
    }
  }
  for (const [key, mark] of Object.entries(player.marks)) {
    const lk = key.toLowerCase();
    if (lk.includes('fenyin')) {
      if (mark.value === 'red' || mark.value === '红') return 'red';
      if (mark.value === 'black' || mark.value === '黑') return 'black';
    }
  }
  if (memory) {
    return memory.lastCardColorByTurnKey.get(getTurnMemoryKey(state, player.playerId)) ?? null;
  }
  return null;
}

/** Detects suits granted unlimited distance/uses by 许攸 成略 this turn. */
export function getChenglueUnlimitedSuits(player: PlayerState): Set<Suit> {
  const suits = new Set<Suit>();
  for (const [key, val] of Object.entries(player.turnFlags)) {
    const lk = key.toLowerCase();
    if (!lk.includes('chenglue')) continue;
    if (Array.isArray(val)) {
      for (const v of val) {
        if (isSuitValue(v)) suits.add(v);
      }
    } else if (val instanceof Set) {
      for (const v of val) {
        if (isSuitValue(v)) suits.add(v);
      }
    } else if (isSuitValue(val)) {
      suits.add(val);
    }
  }
  for (const [key, mark] of Object.entries(player.marks)) {
    if (!key.toLowerCase().includes('chenglue')) continue;
    if (Array.isArray(mark.value)) {
      for (const v of mark.value) {
        if (isSuitValue(v)) suits.add(v);
      }
    }
  }
  return suits;
}

/** Detects whether 界黄盖 诈降 is active this turn. */
export function isZhaxiangActive(player: PlayerState): boolean {
  if (player.generalId !== 'jie_huanggai') return false;
  for (const [key, val] of Object.entries(player.turnFlags)) {
    const lk = key.toLowerCase();
    if (lk.includes('zhaxiang') && Boolean(val)) return true;
    if (lk === 'skill_used_kurou' && typeof val === 'number' && val > 0) return true;
  }
  return false;
}

/** Detects whether a target is currently under 界关羽 义绝 black debuff. */
export function isYijueBlackDebuffed(state: GameState, target: PlayerState): boolean {
  if (aiModifiers.cannotUseOrPlayHand(state, target)) return true;
  for (const [key, val] of Object.entries(target.turnFlags)) {
    if (key.toLowerCase().includes('yijue') && Boolean(val)) return true;
  }
  return false;
}

/** Detects whether a player has 神甘宁 劫营's 'ying' mark. */
export function hasYingMark(player: PlayerState): boolean {
  for (const [key, mark] of Object.entries(player.marks)) {
    const lk = key.toLowerCase();
    if ((lk === 'ying' || lk.includes('jieying') || mark.labelZh.includes('营')) && Boolean(mark.value)) {
      return true;
    }
  }
  return false;
}

/** Checks whether a general is a 卖血 (damage-triggered value) general. */
export function isMaixueGeneral(player: PlayerState): boolean {
  return (
    player.generalId === 'jie_caocao' ||
    player.generalId === 'jie_guojia' ||
    player.generalId === 'jie_simayi'
  );
}

/** Checks whether a player threatens heavy fire damage (risky for equipping 藤甲). */
export function isHighFireThreat(enemy: PlayerState): boolean {
  if (enemy.generalId === 'mou_huangzhong') return true;
  if (enemy.generalId === 'shen_zhaoyun') return true;
  if (enemy.equips.weapon?.name === 'zhuque_yushan') return true;
  return false;
}

/** True if `attacker` ignores `target`'s armor when attacking with `sha`. */
export function ignoresTargetArmor(
  attacker: PlayerState,
  _target: PlayerState
): boolean {
  return attacker.equips.weapon?.name === 'qinggang_jian';
}

/**
 * Predicts whether a `sha` of given color/element from `attacker` to `target`
 * will be completely nullified by `target`'s armor.
 */
export function willShaBeNullifiedByArmor(
  state: GameState,
  attacker: PlayerState,
  target: PlayerState,
  color: CardColor | 'none',
  element: CardInstance['element'] = 'normal'
): boolean {
  if (ignoresTargetArmor(attacker, target)) return false;
  const armor = target.equips.armor?.name;
  if (!armor) return false;

  if (armor === 'renwang_dun' && color === 'black') {
    // Black sha is nullified by 仁王盾 (unless 青釭剑; note 铁骑/义绝 seal general skills, not armor)
    return true;
  }
  if (armor === 'tengjia' && (!element || element === 'normal')) {
    // Normal sha is nullified by 藤甲 UNLESS attacker has 朱雀羽扇 to convert it to fire sha!
    if (attacker.equips.weapon?.name === 'zhuque_yushan') {
      return false;
    }
    return true;
  }
  void state;
  return false;
}

// ============================================================================
// Card Retention & Pickup Valuation
// ============================================================================

/**
 * Scores how valuable it is for `player` to KEEP `card` in hand/equip (higher = keep, lower = discard first).
 * Hierarchy: 桃 > 酒 > 闪 > 无懈 > 属性杀/杀 > 强锦囊 > 功能锦囊 > 冗余装备.
 */
export function scoreCardRetention(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  card: CardInstance
): number {
  const def = CARD_DEFS[card.name];
  const lowHp = player.hp <= 2;
  const criticalHp = player.hp <= 1;
  const enemies = getEnemies(state, mode, player.playerId);

  let score = 30;

  switch (card.name) {
    case 'tao':
      score = criticalHp ? 150 : lowHp ? 130 : 105;
      break;
    case 'jiu':
      score = criticalHp ? 135 : lowHp ? 110 : 88;
      break;
    case 'shan': {
      const shanCount = player.hand.filter((c) => c.name === 'shan').length;
      score = criticalHp ? 115 : lowHp ? 98 : 84;
      if (shanCount >= 3) score -= 12;
      break;
    }
    case 'wuxie_keji':
      score = 80;
      break;
    case 'sha': {
      const shaCount = player.hand.filter((c) => c.name === 'sha').length;
      score = card.element === 'fire' || card.element === 'thunder' ? 74 : 64;
      if (
        card.element === 'fire' &&
        enemies.some((e) => e.equips.armor?.name === 'tengjia')
      ) {
        score += 18;
      }
      if (shaCount >= 3 && player.equips.weapon?.name !== 'zhuge_liannu') {
        score -= 14;
      }
      if (player.equips.weapon?.name === 'zhuge_liannu') {
        score += 14;
      }
      break;
    }
    case 'wuzhong_shengyou':
      score = 92;
      break;
    case 'lebu_sishu':
      score = 78;
      break;
    case 'shunshou_qianyang':
      score = 76;
      break;
    case 'bingliang_cunduan':
      score = 72;
      break;
    case 'guohe_chaiqiao':
      score = 68;
      break;
    case 'nanman_ruqin':
    case 'wanjian_qifa':
      score = 62;
      break;
    case 'juedou':
      score = 58;
      break;
    case 'huogong':
      score = 52;
      break;
    case 'jiedao_sharen':
      score = enemies.some((e) => Boolean(e.equips.weapon)) ? 54 : 24;
      break;
    case 'taoyuan_jieyi':
      score = player.hp < player.maxHp ? 50 : 18;
      break;
    case 'wugu_fengdeng':
      score = 32;
      break;
    case 'tiesuo_lianhuan':
      score = 38;
      break;
    case 'shandian':
      score = player.generalId === 'jie_simayi' ? 42 : 12;
      break;
    default: {
      if (def.category === 'equip' && def.equipSlot) {
        const alreadyFilled = Boolean(player.equips[def.equipSlot]);
        const eqVal = scoreEquipValue(state, mode, player, card);
        if (alreadyFilled) {
          // Redundant equip in hand — low retention unless 枭姬 or injured 白银狮子 swap
          score = player.generalId === 'jie_sunshangxiang' ? 56 : Math.min(34, eqVal * 0.4);
          if (
            card.name === 'baiyin_shizi' &&
            player.hp < player.maxHp &&
            player.equips.armor?.id === card.id
          ) {
            // Equipped 白银狮子 is actually great to discard when injured!
            score = 8;
          }
        } else {
          score = Math.min(72, Math.max(25, eqVal * 0.72));
        }
      }
      break;
    }
  }

  // General-specific retention synergies
  const color = getSuitColor(card.suit);
  switch (player.generalId) {
    case 'shen_zhaoyun':
      if (card.suit === 'heart') score += criticalHp ? 32 : 16;
      if (card.suit === 'club') score += 10;
      if (card.suit === 'diamond') score += 9;
      if (card.suit === 'spade') score += 6;
      break;
    case 'jie_guanyu':
      if (color === 'red') score += 12;
      if (card.suit === 'heart' && card.name === 'sha') score += 10;
      break;
    case 'sp_zhaoyun':
      if (card.name === 'sha' || card.name === 'shan') score += 12;
      break;
    case 'jie_huanggai':
      if (card.name === 'sha' && color === 'red') score += 16;
      break;
    case 'jie_simayi':
      if (card.suit === 'heart' || card.suit === 'club') score += 5;
      if (card.suit === 'spade' && card.rank >= 2 && card.rank <= 9) {
        const hasShandianInPlay = state.players.some(
          (p) => p.alive && p.judgeZone.some((j) => j.asName === 'shandian')
        );
        if (hasShandianInPlay) score += 28;
      }
      break;
    case 'liuzan': {
      // Preserve color balance so next turn can chain 奋音
      const sameColorCount = player.hand.filter(
        (c) => getSuitColor(c.suit) === color
      ).length;
      if (sameColorCount === 1) score += 10;
      break;
    }
    case 'jie_lvbu':
      if (card.name === 'sha' || card.name === 'juedou') score += 12;
      break;
    default:
      break;
  }

  return score;
}

/**
 * Scores how valuable it is to PICK UP `card` (e.g. from 五谷丰登).
 */
export function scoreCardPickupValue(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  card: CardInstance
): number {
  let score = scoreCardRetention(state, mode, player, card);
  if (card.name === 'wuzhong_shengyou') score += 35;
  if (card.name === 'tao' && player.hp < player.maxHp) score += 35;
  if (card.name === 'shunshou_qianyang') score += 20;
  if (card.name === 'lebu_sishu') score += 18;
  return score;
}

/**
 * Evaluates tactical value of equipping `card` for `player` (0..100, negative if dangerous).
 */
export function scoreEquipValue(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  card: CardInstance
): number {
  const def = CARD_DEFS[card.name];
  if (def.category !== 'equip') return 0;

  const enemies = getEnemies(state, mode, player.playerId);
  const shaCount = player.hand.filter((c) => c.name === 'sha').length;
  const anyEnemyHasArmor = enemies.some((e) => Boolean(e.equips.armor));
  const anyEnemyHasTengjia = enemies.some((e) => e.equips.armor?.name === 'tengjia');
  const anyEnemyHasPlusHorse = enemies.some((e) => Boolean(e.equips.plusHorse));
  const anyEnemyHasHorse = enemies.some(
    (e) => Boolean(e.equips.plusHorse || e.equips.minusHorse)
  );
  const anyEnemyLowHand = enemies.some((e) => e.hand.length <= 1);
  const anyEnemyOppGender = enemies.some(
    (e) => Boolean(player.gender && e.gender && player.gender !== e.gender)
  );

  // Armors
  if (def.equipSlot === 'armor') {
    switch (card.name) {
      case 'bagua_zhen':
        return 92;
      case 'renwang_dun':
        return 86;
      case 'baiyin_shizi': {
        const highBurstEnemy = enemies.some(
          (e) =>
            e.generalId === 'jie_xusheng' ||
            e.generalId === 'mou_huangzhong' ||
            e.generalId === 'shen_zhaoyun' ||
            e.generalId === 'jie_guanyu'
        );
        return highBurstEnemy ? 94 : 82;
      }
      case 'tengjia': {
        const fireThreat = enemies.some((e) => isHighFireThreat(e));
        if (fireThreat && player.hp <= 2) return -60;
        if (fireThreat) return -15;
        if (player.hp <= 1) return -25;
        return 80;
      }
      default:
        return 60;
    }
  }

  // Horses
  if (def.equipSlot === 'plusHorse') {
    return 88;
  }
  if (def.equipSlot === 'minusHorse') {
    return anyEnemyHasPlusHorse ? 84 : 74;
  }

  // Weapons
  switch (card.name) {
    case 'zhuge_liannu': {
      // Amazing with multiple 杀 (or 武圣/龙胆/龙魂 generators), weak if 0-1 杀 and enemy has +1 horse
      const hasGenerators =
        player.generalId === 'jie_guanyu' ||
        player.generalId === 'sp_zhaoyun' ||
        player.generalId === 'shen_zhaoyun' ||
        player.generalId === 'xuyou' ||
        player.generalId === 'liuzan';
      const distBlocked =
        anyEnemyHasPlusHorse &&
        !player.equips.minusHorse &&
        player.generalId !== 'jie_machao';
      if (shaCount >= 2 || (hasGenerators && player.hand.length >= 4)) {
        return distBlocked ? 72 : 98;
      }
      return distBlocked ? 32 : 58;
    }
    case 'qinggang_jian':
      return anyEnemyHasArmor ? 96 : 64;
    case 'zhuque_yushan':
      return anyEnemyHasTengjia ? 95 : 74;
    case 'guding_dao':
      return anyEnemyLowHand || player.generalId === 'jie_xusheng' ? 92 : 68;
    case 'guanshi_fu':
      return 78;
    case 'qinglong_yanyuedao':
      return shaCount >= 2 ? 82 : 70;
    case 'hanbing_jian':
      return enemies.some((e) => isMaixueGeneral(e)) ? 86 : 72;
    case 'zhangba_shemao':
      return player.generalId === 'liuzan' || player.hand.length >= 5 ? 80 : 66;
    case 'qilin_gong':
      return anyEnemyHasHorse ? 82 : 64;
    case 'cixiong_shuanggujian':
      return anyEnemyOppGender ? 84 : 60;
    case 'fangtian_huaji':
      return enemies.length >= 2 ? 78 : 62;
    default:
      return 55;
  }
}

/** Scores how high-priority an enemy target is (higher = better target to attack/control). */
export function scoreEnemyThreat(
  _state: GameState,
  enemy: PlayerState
): number {
  let score = 50;
  // Prefer finishing off low-HP enemies
  if (enemy.hp <= 1) score += 45;
  else if (enemy.hp <= 2) score += 20;
  // High-hand or dangerous star generals
  score += Math.min(25, enemy.hand.length * 4);
  if (
    enemy.generalId === 'xuyou' ||
    enemy.generalId === 'liuzan' ||
    enemy.generalId === 'shen_ganning' ||
    enemy.generalId === 'jie_xusheng' ||
    enemy.generalId === 'mou_huangzhong' ||
    enemy.generalId === 'jie_sunquan' ||
    enemy.generalId === 'jie_huanggai'
  ) {
    score += 12;
  }
  return score;
}

/** Counts how many `sha` (physical + ViewAs generators) `player` can roughly produce. */
export function estimateAvailableShaCount(player: PlayerState): number {
  let count = player.hand.filter((c) => c.name === 'sha').length;
  if (player.generalId === 'sp_zhaoyun') {
    count += player.hand.filter((c) => c.name === 'shan').length;
  } else if (player.generalId === 'jie_guanyu') {
    count += player.hand.filter(
      (c) => c.name !== 'sha' && getSuitColor(c.suit) === 'red' && c.name !== 'tao'
    ).length;
  } else if (player.generalId === 'shen_zhaoyun') {
    count += player.hand.filter(
      (c) => c.name !== 'sha' && c.suit === 'diamond'
    ).length;
  } else if (player.equips.weapon?.name === 'zhangba_shemao') {
    const nonSha = player.hand.filter((c) => c.name !== 'sha').length;
    count += Math.floor(nonSha / 2);
  }
  return count;
}

// ============================================================================
// Play-Phase Card Evaluation (Priorities 1 through 5)
// ============================================================================

function computeLiuzanColorBonus(
  state: GameState,
  player: PlayerState,
  cardColor: CardColor,
  playableCards: PlayableCardOption[],
  memory?: AiTurnMemory
): number {
  if (player.generalId !== 'liuzan') return 0;
  const lastColor = getLiuzanLastColor(state, player, memory);
  if (lastColor !== null) {
    // Strongly favor alternating color to chain 奋音 draws!
    return cardColor !== lastColor ? 70 : -35;
  }
  // No card played yet this turn: start with the majority color among playable cards
  let redCount = 0;
  let blackCount = 0;
  for (const opt of playableCards) {
    const c = player.hand.find((h) => h.id === opt.cardId);
    if (!c) continue;
    if (getSuitColor(c.suit) === 'red') redCount++;
    else blackCount++;
  }
  if (redCount > blackCount && cardColor === 'red') return 22;
  if (blackCount > redCount && cardColor === 'black') return 22;
  return 0;
}

function computeMouHuangzhongSuitBonus(
  player: PlayerState,
  card: CardInstance
): number {
  if (player.generalId !== 'mou_huangzhong') return 0;
  if (card.name === 'sha') return 0;
  const recorded = getLiegongRecordedSuits(player);
  if (!recorded.includes(card.suit)) {
    // Encourage playing unrecorded suits BEFORE playing 杀 to stack 烈弓!
    return 28;
  }
  return 0;
}

/**
 * Evaluates all `request.playableCards` and returns scored candidate PlayPhase actions.
 */
export function evaluatePlayPhaseCards(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  request: PlayPhaseRequest,
  memory?: AiTurnMemory
): ScoredPlayAction[] {
  const candidates: ScoredPlayAction[] = [];
  const enemies = getEnemies(state, mode, player.playerId);
  const allies = getAllies(state, mode, player.playerId);
  const maxHand = aiModifiers.getMaxHandCards(state, player);
  const overHandLimit = player.hand.length > maxHand;
  const chenglueSuits = getChenglueUnlimitedSuits(player);
  const zhaxiangActive = isZhaxiangActive(player);
  const turnKey = getTurnMemoryKey(state, player.playerId);
  const equipReplacements = memory?.equipReplacementsByTurnKey.get(turnKey) ?? 0;

  // Pre-check whether player has a hittable `sha` (physical or ViewAs) for 酒 combo evaluation
  const hasHittablePhysicalSha = request.playableCards.some((opt) => {
    const c = player.hand.find((h) => h.id === opt.cardId);
    if (!c || c.name !== 'sha') return false;
    return opt.validTargetIds.some((tid) => {
      if (mode.getRelation(state, player.playerId, tid) !== 'enemy') return false;
      const target = state.playerMap.get(tid);
      if (!target) return false;
      return !willShaBeNullifiedByArmor(
        state,
        player,
        target,
        getSuitColor(c.suit),
        c.element
      );
    });
  });

  const hasHittableViewAsSha = request.usableSkills.some((s) => {
    if (s.viewAsCardName !== 'sha') return false;
    if (s.validCardIds.length < s.minCards) return false;
    return s.validTargetIds.some(
      (tid) => mode.getRelation(state, player.playerId, tid) === 'enemy'
    );
  });

  const hasAnyHittableSha = hasHittablePhysicalSha || hasHittableViewAsSha;

  // Check if player holds fire/thunder damage for 铁索连环 decision
  const hasElementalAttack = player.hand.some(
    (c) =>
      (c.name === 'sha' && (c.element === 'fire' || c.element === 'thunder')) ||
      c.name === 'huogong' ||
      (c.name === 'sha' && player.equips.weapon?.name === 'zhuque_yushan')
  );

  for (const opt of request.playableCards) {
    const card = player.hand.find((c) => c.id === opt.cardId);
    if (!card) continue;

    const def = CARD_DEFS[card.name];
    const cardColor = getSuitColor(card.suit);
    const liuzanBonus = computeLiuzanColorBonus(
      state,
      player,
      cardColor,
      request.playableCards,
      memory
    );
    const liegongBonus = computeMouHuangzhongSuitBonus(player, card);

    // -----------------------------------------------------------------------
    // Priority 1: Peach (桃) when injured
    // -----------------------------------------------------------------------
    if (card.name === 'tao') {
      if (player.hp < player.maxHp) {
        const urgency =
          player.hp <= 1 ? 1200 : player.hp === 2 ? 1080 : 980;
        candidates.push({
          score: urgency + liuzanBonus * 0.3 + liegongBonus,
          response: { action: 'use_card', cardId: opt.cardId },
          debugReason: 'P1:tao_heal',
        });
      }
      continue;
    }

    // -----------------------------------------------------------------------
    // Priority 2: Card advantage & draw tricks
    // -----------------------------------------------------------------------
    if (card.name === 'wuzhong_shengyou') {
      candidates.push({
        score: 950 + liuzanBonus + liegongBonus,
        response: { action: 'use_card', cardId: opt.cardId },
        debugReason: 'P2:wuzhong',
      });
      continue;
    }

    if (card.name === 'wugu_fengdeng') {
      // Beneficial when allies >= enemies, OR over hand limit, OR 奋音/恃才, OR desperate for cards
      let score = -20;
      if (allies.length + 1 > enemies.length) score = 680;
      else if (player.generalId === 'liuzan' && liuzanBonus > 0) score = 640;
      else if (player.generalId === 'xuyou') score = 620;
      else if (overHandLimit) score = 460;
      else if (player.hp <= 1 && !player.hand.some((c) => c.name === 'tao')) {
        score = 520;
      } else if (player.hand.length <= 2 && !hasAnyHittableSha) {
        score = 350;
      }
      if (score > 0) {
        candidates.push({
          score: score + liuzanBonus + liegongBonus,
          response: { action: 'use_card', cardId: opt.cardId },
          debugReason: 'P2:wugu',
        });
      }
      continue;
    }

    if (card.name === 'tiesuo_lianhuan') {
      // Option A: Chain 2 enemies when holding elemental damage (multiplayer)
      const unchainedEnemies = opt.validTargetIds
        .map((id) => state.playerMap.get(id))
        .filter(
          (p): p is PlayerState =>
            Boolean(p) &&
            mode.getRelation(state, player.playerId, p!.playerId) === 'enemy' &&
            !p!.chained
        );
      if (
        hasElementalAttack &&
        unchainedEnemies.length >= 2 &&
        opt.maxTargets >= 2
      ) {
        const targets = unchainedEnemies
          .sort((a, b) => scoreEnemyThreat(state, b) - scoreEnemyThreat(state, a))
          .slice(0, Math.min(2, opt.maxTargets))
          .map((p) => p.playerId);
        candidates.push({
          score: 760 + liuzanBonus + liegongBonus,
          response: {
            action: 'use_card',
            cardId: opt.cardId,
            targetIds: targets,
          },
          debugReason: 'P2:tiesuo_chain_enemies',
        });
      } else if (
        player.chained &&
        opt.validTargetIds.includes(player.playerId) &&
        !enemies.some((e) => e.chained)
      ) {
        // Unchain self if chained while enemy is not
        candidates.push({
          score: 720 + liuzanBonus + liegongBonus,
          response: {
            action: 'use_card',
            cardId: opt.cardId,
            targetIds: [player.playerId],
          },
          debugReason: 'P2:tiesuo_unchain_self',
        });
      }

      // Option B: Recast 铁索连环 (free card cycle!)
      if (opt.canRecast) {
        // Note: recast does NOT trigger 奋音 (not "use"), so don't add liuzanBonus here
        candidates.push({
          score: 860,
          response: { action: 'recast_card', cardId: opt.cardId },
          debugReason: 'P2:tiesuo_recast',
        });
      }
      continue;
    }

    // -----------------------------------------------------------------------
    // Priority 3: Control tricks (乐, 兵, 顺, 拆)
    // -----------------------------------------------------------------------
    if (card.name === 'lebu_sishu') {
      const validEnemies = opt.validTargetIds
        .map((id) => state.playerMap.get(id))
        .filter(
          (p): p is PlayerState =>
            Boolean(p) &&
            mode.getRelation(state, player.playerId, p!.playerId) === 'enemy'
        );
      if (validEnemies.length > 0) {
        validEnemies.sort((a, b) => {
          const sa = scoreEnemyThreat(state, a) + a.hand.length * 10 + a.hp * 8;
          const sb = scoreEnemyThreat(state, b) + b.hand.length * 10 + b.hp * 8;
          return sb - sa;
        });
        const best = validEnemies[0];
        candidates.push({
          score: 875 + liuzanBonus + liegongBonus,
          response: {
            action: 'use_card',
            cardId: opt.cardId,
            targetIds: [best.playerId],
          },
          debugReason: 'P3:lebu',
        });
      }
      continue;
    }

    if (card.name === 'bingliang_cunduan') {
      const validEnemies = opt.validTargetIds
        .map((id) => state.playerMap.get(id))
        .filter(
          (p): p is PlayerState =>
            Boolean(p) &&
            mode.getRelation(state, player.playerId, p!.playerId) === 'enemy'
        );
      if (validEnemies.length > 0) {
        validEnemies.sort((a, b) => {
          const sa = scoreEnemyThreat(state, a) + (a.generalId === 'jie_zhouyu' ? 20 : 0);
          const sb = scoreEnemyThreat(state, b) + (b.generalId === 'jie_zhouyu' ? 20 : 0);
          return sb - sa;
        });
        candidates.push({
          score: 855 + liuzanBonus + liegongBonus,
          response: {
            action: 'use_card',
            cardId: opt.cardId,
            targetIds: [validEnemies[0].playerId],
          },
          debugReason: 'P3:bingliang',
        });
      }
      continue;
    }

    if (card.name === 'shunshou_qianyang' || card.name === 'guohe_chaiqiao') {
      const isSnatch = card.name === 'shunshou_qianyang';
      let bestTargetId: string | null = null;
      let bestTargetVal = -999;

      for (const tid of opt.validTargetIds) {
        const target = state.playerMap.get(tid);
        if (!target) continue;
        const rel = mode.getRelation(state, player.playerId, tid);
        let val = -100;

        if (rel === 'ally') {
          // Help ally by removing 乐/兵 from their judge zone
          const hasHarmfulJudge = target.judgeZone.some(
            (j) => j.asName === 'lebu_sishu' || j.asName === 'bingliang_cunduan'
          );
          if (hasHarmfulJudge) val = 95;
        } else if (rel === 'enemy') {
          const hasStealableNonJudge =
            target.hand.length > 0 || getPlayerEquipCount(target) > 0;
          if (!hasStealableNonJudge) {
            // Only judge cards on enemy — don't remove our own 乐/兵!
            val = -120;
          } else {
            val = 60;
            const armor = target.equips.armor?.name;
            if (armor === 'tengjia' || armor === 'renwang_dun' || armor === 'bagua_zhen') {
              val += 40;
            }
            if (target.equips.plusHorse) val += 35;
            if (target.equips.weapon?.name === 'zhuge_liannu') val += 32;
            if (target.hand.length > 0 && target.hand.length <= 2) val += 25;
            // Avoid dismantling injured enemy's ONLY card if it's 白银狮子
            if (
              !isSnatch &&
              target.hand.length === 0 &&
              getPlayerEquipCount(target) === 1 &&
              armor === 'baiyin_shizi' &&
              target.hp < target.maxHp
            ) {
              val = -80;
            }
          }
        }

        if (val > bestTargetVal) {
          bestTargetVal = val;
          bestTargetId = tid;
        }
      }

      if (bestTargetId && bestTargetVal > 0) {
        const base = isSnatch ? 885 : 845;
        candidates.push({
          score: base + bestTargetVal * 0.25 + liuzanBonus + liegongBonus,
          response: {
            action: 'use_card',
            cardId: opt.cardId,
            targetIds: [bestTargetId],
          },
          debugReason: isSnatch ? 'P3:shunshou' : 'P3:guohe',
        });
      }
      continue;
    }

    // -----------------------------------------------------------------------
    // Priority 4: Equipment upgrade
    // -----------------------------------------------------------------------
    if (def.category === 'equip' && def.equipSlot) {
      const slot: EquipSlot = def.equipSlot;
      const currentEquip = player.equips[slot];
      const newVal = scoreEquipValue(state, mode, player, card);

      // Avoid suicidal 藤甲!
      if (newVal < 0) continue;

      if (!currentEquip) {
        candidates.push({
          score: 740 + newVal * 0.8 + liuzanBonus + liegongBonus,
          response: { action: 'use_card', cardId: opt.cardId },
          debugReason: `P4:equip_empty_${card.name}`,
        });
      } else {
        // Guard against any repetitive equip swapping loops
        if (equipReplacements >= 3) continue;

        // Special high-value swap 1: Replacing 白银狮子 while injured heals +1 HP!
        if (
          slot === 'armor' &&
          currentEquip.name === 'baiyin_shizi' &&
          player.hp < player.maxHp
        ) {
          candidates.push({
            score: 990 + liuzanBonus + liegongBonus,
            response: { action: 'use_card', cardId: opt.cardId },
            debugReason: 'P1/P4:baiyin_swap_heal',
          });
          continue;
        }

        const currentVal = scoreEquipValue(state, mode, player, currentEquip);

        // Avoid replacing 诸葛连弩 when holding >= 2 杀 (unless enemy out of range 1 and new weapon reaches!)
        if (currentEquip.name === 'zhuge_liannu') {
          const shaInHand = player.hand.filter((c) => c.name === 'sha').length;
          const anyInRange1 = enemies.some(
            (e) => aiSeats.getDistance(state, aiModifiers, player.playerId, e.playerId) <= 1
          );
          if (shaInHand >= 2 && anyInRange1) {
            continue;
          }
        }

        // Special high-value swap 2: 界孙尚香 枭姬 draws 2 cards when replacing any equip!
        if (player.generalId === 'jie_sunshangxiang' && newVal >= 30) {
          candidates.push({
            score: 830 + newVal * 0.3 + liuzanBonus,
            response: { action: 'use_card', cardId: opt.cardId },
            debugReason: `P4:xiaoji_swap_${card.name}`,
          });
          continue;
        }

        // Standard upgrade: replace only when strictly better by a clear margin
        // OR when current weapon can't reach any enemy and new weapon can!
        const currentlyOutOfRange =
          slot === 'weapon' &&
          enemies.length > 0 &&
          enemies.every(
            (e) =>
              !aiSeats.isInAttackRange(state, aiModifiers, player.playerId, e.playerId)
          );
        const newRange = def.attackRange ?? 1;
        const newCanReach =
          slot === 'weapon' &&
          enemies.some(
            (e) =>
              aiSeats.getDistance(state, aiModifiers, player.playerId, e.playerId) <=
              newRange
          );

        if (currentlyOutOfRange && newCanReach) {
          candidates.push({
            score: 760 + newVal * 0.5 + liuzanBonus + liegongBonus,
            response: { action: 'use_card', cardId: opt.cardId },
            debugReason: `P4:equip_range_fix_${card.name}`,
          });
        } else if (newVal >= currentVal + 20) {
          candidates.push({
            score: 700 + (newVal - currentVal) + liuzanBonus + liegongBonus,
            response: { action: 'use_card', cardId: opt.cardId },
            debugReason: `P4:equip_upgrade_${card.name}`,
          });
        }
      }
      continue;
    }

    // -----------------------------------------------------------------------
    // Priority 5: Burst damage combos & AOE / 决斗 / 火攻 / 借刀 / 酒 / 杀
    // -----------------------------------------------------------------------
    if (card.name === 'wanjian_qifa' || card.name === 'nanman_ruqin') {
      const affectedEnemies = enemies.filter(
        (e) => e.equips.armor?.name !== 'tengjia'
      );
      const affectedAllies = allies.filter(
        (a) => a.equips.armor?.name !== 'tengjia'
      );
      if (
        affectedEnemies.length > 0 &&
        affectedEnemies.length >= affectedAllies.length
      ) {
        // Play 万箭 before 杀 (drains 闪), 南蛮 before 决斗 (drains 杀)
        const base = card.name === 'wanjian_qifa' ? 685 : 675;
        candidates.push({
          score: base + affectedEnemies.length * 18 + liuzanBonus + liegongBonus,
          response: { action: 'use_card', cardId: opt.cardId },
          debugReason: `P5:aoe_${card.name}`,
        });
      } else if (
        affectedAllies.length === 0 &&
        (overHandLimit || (player.generalId === 'liuzan' && liuzanBonus > 0))
      ) {
        // Even against solo 藤甲, useful to trigger 奋音 or avoid discard
        candidates.push({
          score: 300 + liuzanBonus,
          response: { action: 'use_card', cardId: opt.cardId },
          debugReason: `P5:aoe_cycle_${card.name}`,
        });
      }
      continue;
    }

    if (card.name === 'juedou') {
      const myShaCount = estimateAvailableShaCount(player);
      const validEnemies = opt.validTargetIds
        .map((id) => state.playerMap.get(id))
        .filter(
          (p): p is PlayerState =>
            Boolean(p) &&
            mode.getRelation(state, player.playerId, p!.playerId) === 'enemy'
        );
      let bestEnemy: PlayerState | null = null;
      let bestScore = -999;

      for (const e of validEnemies) {
        const enemyIsLvbu = e.generalId === 'jie_lvbu';
        const selfIsLvbu = player.generalId === 'jie_lvbu';
        const enemyLocked = isYijueBlackDebuffed(state, e);

        let s = 0;
        if (enemyLocked || e.hand.length === 0) {
          s = 680;
        } else if (selfIsLvbu && (myShaCount >= 1 || e.hand.length <= 2)) {
          s = 665;
        } else if (enemyIsLvbu && myShaCount < 2 && e.hand.length >= 2) {
          s = -100; // Don't duel 界吕布 without >= 2 杀!
        } else if (myShaCount >= 2 || e.hand.length <= 1) {
          s = 635 + Math.min(30, myShaCount * 10);
        } else if (myShaCount === 1 && e.hp <= 1) {
          s = 610;
        } else if (myShaCount === 1 && player.hp >= 3 && e.hand.length <= 2) {
          s = 530;
        } else {
          s = -40;
        }

        s += scoreEnemyThreat(state, e) * 0.25;
        if (s > bestScore) {
          bestScore = s;
          bestEnemy = e;
        }
      }

      if (bestEnemy && bestScore > 0) {
        candidates.push({
          score: bestScore + liuzanBonus + liegongBonus,
          response: {
            action: 'use_card',
            cardId: opt.cardId,
            targetIds: [bestEnemy.playerId],
          },
          debugReason: 'P5:juedou',
        });
      }
      continue;
    }

    if (card.name === 'huogong') {
      const otherHandSuits = new Set(
        player.hand.filter((c) => c.id !== card.id).map((c) => c.suit)
      );
      const distinctCount = otherHandSuits.size;
      const validEnemies = opt.validTargetIds
        .map((id) => state.playerMap.get(id))
        .filter(
          (p): p is PlayerState =>
            Boolean(p) &&
            p!.playerId !== player.playerId &&
            mode.getRelation(state, player.playerId, p!.playerId) === 'enemy' &&
            p!.hand.length > 0
        );

      if (validEnemies.length > 0 && distinctCount >= 1) {
        let bestEnemy: PlayerState | null = null;
        let bestScore = -999;
        for (const e of validEnemies) {
          let s = -20;
          const hasTengjia = e.equips.armor?.name === 'tengjia';
          if (distinctCount >= 3) s = 645;
          else if (distinctCount === 2 && (hasTengjia || e.chained || e.hp <= 2 || overHandLimit)) {
            s = 610;
          } else if (distinctCount === 2) {
            s = 490;
          } else if (distinctCount === 1 && (hasTengjia || overHandLimit)) {
            s = 360;
          }
          if (hasTengjia) s += 45;
          if (e.chained) s += 20;
          s += scoreEnemyThreat(state, e) * 0.2;
          if (s > bestScore) {
            bestScore = s;
            bestEnemy = e;
          }
        }
        if (bestEnemy && bestScore > 0) {
          candidates.push({
            score: bestScore + liuzanBonus + liegongBonus,
            response: {
              action: 'use_card',
              cardId: opt.cardId,
              targetIds: [bestEnemy.playerId],
            },
            debugReason: 'P5:huogong',
          });
        }
      }
      continue;
    }

    if (card.name === 'jiedao_sharen') {
      const validEnemies = opt.validTargetIds
        .map((id) => state.playerMap.get(id))
        .filter(
          (p): p is PlayerState =>
            Boolean(p) &&
            mode.getRelation(state, player.playerId, p!.playerId) === 'enemy' &&
            Boolean(p!.equips.weapon)
        );
      if (validEnemies.length > 0) {
        const aliveCount = aiSeats.getAlivePlayers(state).length;
        const selfSafeFromSlash =
          player.hand.some((c) => c.name === 'shan') ||
          player.equips.armor?.name === 'bagua_zhen' ||
          player.equips.armor?.name === 'tengjia' ||
          player.equips.armor?.name === 'renwang_dun' ||
          player.hp >= 3;

        for (const e of validEnemies) {
          // In 1v1, enemy would slash US if they have a 杀 — only play if safe or enemy low hand or weapon is huge
          const weaponVal = e.equips.weapon
            ? scoreEquipValue(state, mode, player, e.equips.weapon)
            : 50;
          const worthIt =
            aliveCount > 2 ||
            e.hand.length <= 1 ||
            selfSafeFromSlash ||
            weaponVal >= 85;
          if (worthIt) {
            candidates.push({
              score: 630 + weaponVal * 0.25 + liuzanBonus + liegongBonus,
              response: {
                action: 'use_card',
                cardId: opt.cardId,
                targetIds: [e.playerId],
              },
              debugReason: 'P5:jiedao',
            });
          }
        }
      }
      continue;
    }

    if (card.name === 'jiu') {
      // Drink 酒 BEFORE 杀 when we have a hittable 杀 and aren't risking dying without 桃!
      if (!hasAnyHittableSha) continue;
      const keepForSurvival =
        player.hp <= 1 &&
        !player.hand.some((c) => c.name === 'tao') &&
        enemies.every((e) => e.hp >= 3 && e.hand.length >= 3);
      if (keepForSurvival) continue;

      const likelyToHit = enemies.some(
        (e) =>
          e.hand.length <= 2 ||
          e.hp <= 2 ||
          isYijueBlackDebuffed(state, e) ||
          zhaxiangActive ||
          player.generalId === 'jie_machao' ||
          player.generalId === 'jie_xusheng' ||
          player.generalId === 'mou_huangzhong' ||
          player.generalId === 'jie_lvbu' ||
          player.equips.weapon?.name === 'guanshi_fu'
      );

      if (likelyToHit || overHandLimit) {
        // Strictly higher than 杀 (~500..590) so 酒 ALWAYS triggers BEFORE 杀!
        candidates.push({
          score: 655 + (likelyToHit ? 35 : 0) + liuzanBonus * 0.4 + liegongBonus,
          response: { action: 'use_card', cardId: opt.cardId },
          debugReason: 'P5:jiu_before_sha',
        });
      }
      continue;
    }

    if (card.name === 'sha') {
      const validEnemies = opt.validTargetIds
        .map((id) => state.playerMap.get(id))
        .filter(
          (p): p is PlayerState =>
            Boolean(p) &&
            mode.getRelation(state, player.playerId, p!.playerId) === 'enemy'
        );
      if (validEnemies.length === 0) continue;

      // Filter out targets whose armor completely nullifies this 杀!
      const hittableEnemies = validEnemies.filter(
        (e) => !willShaBeNullifiedByArmor(state, player, e, cardColor, card.element)
      );
      if (hittableEnemies.length === 0) {
        // Exception: 界马超 铁骑 or 界徐盛 破军 can still seal skills / exile cards if holding another red/fire sha
        const canBenefitDespiteArmor =
          (player.generalId === 'jie_machao' || player.generalId === 'jie_xusheng') &&
          player.equips.weapon?.name === 'zhuge_liannu' &&
          player.hand.filter((c) => c.name === 'sha').length >= 2;
        if (!canBenefitDespiteArmor) continue;
      }

      const pool = hittableEnemies.length > 0 ? hittableEnemies : validEnemies;
      pool.sort((a, b) => {
        const scoreTarget = (t: PlayerState): number => {
          let ts = scoreEnemyThreat(state, t);
          if (t.hand.length === 0) ts += 28; // Guaranteed hit (+古锭刀!)
          if (t.equips.armor?.name === 'tengjia' && card.element === 'fire') ts += 45;
          if (t.chained && (card.element === 'fire' || card.element === 'thunder')) ts += 25;
          if (isYijueBlackDebuffed(state, t)) ts += 45;
          if (t.equips.armor?.name === 'bagua_zhen' && !ignoresTargetArmor(player, t)) ts -= 15;
          return ts;
        };
        return scoreTarget(b) - scoreTarget(a);
      });

      const chosenTargets = pool
        .slice(0, Math.min(opt.maxTargets, pool.length))
        .map((t) => t.playerId);
      const primary = pool[0];

      let score = 520;
      if (player.drunk) score += 70; // Spend 酒 buff immediately!
      if (card.element === 'fire' && primary.equips.armor?.name === 'tengjia') score += 55;
      if (card.element === 'fire' || card.element === 'thunder') score += 12;
      if (zhaxiangActive && cardColor === 'red') score += 45; // Unrespondable red 杀!
      if (isYijueBlackDebuffed(state, primary) && card.suit === 'heart') score += 50; // +1 dmg heart 杀!
      if (chenglueSuits.has(card.suit)) score += 42; // Free unlimited-count 杀 first!
      if (primary.hp <= 1) score += 35;

      // 谋黄忠: slight penalty to playing 杀 early if we still have non-杀 cards of unrecorded suits
      if (player.generalId === 'mou_huangzhong') {
        const recorded = getLiegongRecordedSuits(player);
        const hasOtherUnrecorded = request.playableCards.some((o) => {
          const other = player.hand.find((h) => h.id === o.cardId);
          return (
            other &&
            other.name !== 'sha' &&
            other.name !== 'taoyuan_jieyi' &&
            other.name !== 'shandian' &&
            !recorded.includes(other.suit)
          );
        });
        if (hasOtherUnrecorded && recorded.length < 3) {
          score -= 40;
        }
      }

      candidates.push({
        score: score + liuzanBonus,
        response: {
          action: 'use_card',
          cardId: opt.cardId,
          targetIds: chosenTargets,
        },
        debugReason: `P5:sha_${card.element ?? 'normal'}`,
      });
      continue;
    }

    // -----------------------------------------------------------------------
    // Avoid wasteful self-harm: 桃园结义 & 闪电
    // -----------------------------------------------------------------------
    if (card.name === 'taoyuan_jieyi') {
      // NEVER play 桃园结义 when self is at full HP and enemy benefits more!
      const selfBenefit = player.hp < player.maxHp ? 1 : 0;
      const allyBenefit = allies.filter((a) => a.hp < a.maxHp).length;
      const enemyBenefit = enemies.filter((e) => e.hp < e.maxHp).length;

      if (selfBenefit === 0 && allyBenefit <= enemyBenefit) {
        continue;
      }
      if (player.hp <= 1) {
        candidates.push({
          score: 940 + liuzanBonus,
          response: { action: 'use_card', cardId: opt.cardId },
          debugReason: 'P1:taoyuan_emergency',
        });
      } else if (selfBenefit + allyBenefit > enemyBenefit) {
        candidates.push({
          score: 790 + liuzanBonus + liegongBonus,
          response: { action: 'use_card', cardId: opt.cardId },
          debugReason: 'P2:taoyuan_net_positive',
        });
      }
      continue;
    }

    if (card.name === 'shandian') {
      // Only play 闪电 if we are 界司马懿 (can steer with 鬼才) or strictly behind & about to discard it
      const enemyAvgHp =
        enemies.length > 0
          ? enemies.reduce((sum, e) => sum + e.hp, 0) / enemies.length
          : 4;
      if (
        player.generalId === 'jie_simayi' ||
        (overHandLimit && player.hp < enemyAvgHp && player.hp >= 2)
      ) {
        candidates.push({
          score: 340 + liuzanBonus,
          response: { action: 'use_card', cardId: opt.cardId },
          debugReason: 'P5:shandian',
        });
      }
      continue;
    }
  }

  return candidates;
}

/** Utility returning all 4 suits (exported for skill heuristics). */
export { ALL_SUITS, getPlayerAllCards };
