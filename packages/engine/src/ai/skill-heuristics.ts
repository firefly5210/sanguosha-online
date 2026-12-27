import {
  getSuitColor,
  SUIT_NAME_ZH,
  SUIT_SYMBOL,
  type CardInstance,
  type CardPickerItem,
  type CardPickerRequest,
  type ChooseCardsRequest,
  type ChooseOptionRequest,
  type ChooseTargetRequest,
  type PlayPhaseRequest,
  type Suit,
  type UsableSkillOption,
  type UseOrPlayCardRequest,
} from '@sgs/shared';
import {
  findCardOnPlayer,
  getPlayerEquipList,
  type GameState,
  type PlayerState,
} from '../core/GameState.js';
import type { GameModePlugin } from '../modes/types.js';
import {
  ALL_SUITS,
  aiModifiers,
  estimateAvailableShaCount,
  getAllies,
  getEnemies,
  getLiegongRecordedSuits,
  getLiuzanLastColor,
  getPlayerEquipCount,
  ignoresTargetArmor,
  isMaixueGeneral,
  isYijueBlackDebuffed,
  scoreCardRetention,
  scoreEnemyThreat,
  scoreEquipValue,
  willShaBeNullifiedByArmor,
  type AiTurnMemory,
  type ScoredPlayAction,
} from './card-evaluator.js';

// ============================================================================
// Helper: Sort & Select Valid Skill Cards
// ============================================================================

function getValidCardsForOption(
  player: PlayerState,
  opt: UsableSkillOption
): CardInstance[] {
  const result: CardInstance[] = [];
  for (const id of opt.validCardIds) {
    const found = findCardOnPlayer(player, id);
    if (found) result.push(found.card);
  }
  return result;
}

function sortByLowestRetention(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  cards: CardInstance[]
): CardInstance[] {
  return [...cards].sort(
    (a, b) =>
      scoreCardRetention(state, mode, player, a) -
      scoreCardRetention(state, mode, player, b)
  );
}

function groupCardsBySuit(cards: CardInstance[]): Map<Suit, CardInstance[]> {
  const map = new Map<Suit, CardInstance[]>();
  for (const c of cards) {
    const arr = map.get(c.suit) ?? [];
    arr.push(c);
    map.set(c.suit, arr);
  }
  return map;
}

function pickBestEnemyTarget(
  state: GameState,
  mode: GameModePlugin,
  playerId: string,
  validTargetIds: string[],
  customScorer?: (target: PlayerState) => number
): PlayerState | null {
  const enemies = validTargetIds
    .map((id) => state.playerMap.get(id))
    .filter(
      (p): p is PlayerState =>
        Boolean(p) && mode.getRelation(state, playerId, p!.playerId) === 'enemy'
    );
  if (enemies.length === 0) return null;
  enemies.sort((a, b) => {
    const sa = customScorer ? customScorer(a) : scoreEnemyThreat(state, a);
    const sb = customScorer ? customScorer(b) : scoreEnemyThreat(state, b);
    return sb - sa;
  });
  return enemies[0];
}

function findEnabledOptionId(
  request: ChooseOptionRequest,
  predicate: (opt: { id: string; labelZh: string; descriptionZh?: string }) => boolean
): string | null {
  const found = request.options.find((o) => !o.disabled && predicate(o));
  return found ? found.id : null;
}

function findYesOptionId(request: ChooseOptionRequest): string | null {
  return findEnabledOptionId(
    request,
    (o) =>
      o.id === 'yes' ||
      o.id === 'confirm' ||
      o.labelZh.includes('发动') ||
      o.labelZh.includes('确定') ||
      o.labelZh.includes('是')
  );
}

function findNoOptionId(request: ChooseOptionRequest): string | null {
  return findEnabledOptionId(
    request,
    (o) =>
      o.id === 'no' ||
      o.id === 'cancel' ||
      o.labelZh.includes('取消') ||
      o.labelZh.includes('否') ||
      o.labelZh.includes('放弃')
  );
}

// ============================================================================
// 1. Play-Phase Skill Heuristics (Active & ViewAs skills for all 18 generals + weapons)
// ============================================================================

export function evaluatePlayPhaseSkills(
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
  const hasPhysicalShaPlayable = request.playableCards.some((o) => {
    const c = player.hand.find((h) => h.id === o.cardId);
    return c?.name === 'sha';
  });

  for (const opt of request.usableSkills) {
    const validCards = getValidCardsForOption(player, opt);
    if (validCards.length < opt.minCards) continue;

    switch (opt.skillId) {
      // -------------------------------------------------------------------
      // 神甘宁: 魄袭 (poxi)
      // -------------------------------------------------------------------
      case 'poxi': {
        const bestEnemy = pickBestEnemyTarget(
          state,
          mode,
          player.playerId,
          opt.validTargetIds,
          (e) => scoreEnemyThreat(state, e) + e.hand.length * 16
        );
        if (!bestEnemy) break;
        // Target enemy with >= 1 hand card (or self has 4 distinct suits to cycle)
        const selfSuits = new Set(player.hand.map((c) => c.suit)).size;
        if (bestEnemy.hand.length > 0 || (selfSuits === 4 && player.hand.length >= 4)) {
          // Run after P1/P2/P3 control or before 杀 when enemy has cards to strip 闪
          const score = bestEnemy.hand.length >= 2 ? 785 : 540;
          candidates.push({
            score,
            response: {
              action: 'use_skill',
              skillId: opt.skillId,
              selectedCardIds: [],
              targetIds: [bestEnemy.playerId],
            },
            debugReason: 'skill:poxi',
          });
        }
        break;
      }

      // -------------------------------------------------------------------
      // 许攸: 成略 (chenglue)
      // -------------------------------------------------------------------
      case 'chenglue': {
        const switchState = player.switchStates['chenglue'] ?? 'yang';
        if (switchState === 'yin') {
          // Yin: draw 2, discard 1 -> ALWAYS huge positive!
          candidates.push({
            score: 935,
            response: {
              action: 'use_skill',
              skillId: opt.skillId,
              selectedCardIds: [],
              targetIds: [],
            },
            debugReason: 'skill:chenglue_yin',
          });
        } else {
          // Yang: draw 1, discard 2 -> great when we have >= 2 cards (especially multiple 杀 or high hand)
          const onlyPrecious =
            player.hand.length <= 2 &&
            player.hand.every((c) => c.name === 'tao' || c.name === 'shan');
          if (!onlyPrecious && player.hand.length >= 2) {
            const shaCount = player.hand.filter((c) => c.name === 'sha').length;
            const score = shaCount >= 2 || player.hand.length >= 4 ? 895 : 460;
            candidates.push({
              score,
              response: {
                action: 'use_skill',
                skillId: opt.skillId,
                selectedCardIds: [],
                targetIds: [],
              },
              debugReason: 'skill:chenglue_yang',
            });
          }
        }
        break;
      }

      // -------------------------------------------------------------------
      // 界孙权: 制衡 (zhiheng)
      // -------------------------------------------------------------------
      case 'zhiheng': {
        if (validCards.length === 0) break;
        const handIds = new Set(player.hand.map((c) => c.id));
        const validHandCards = validCards.filter((c) => handIds.has(c.id));
        const validEquipCards = validCards.filter((c) => !handIds.has(c.id));

        // Equipped 白银狮子 while injured should ALWAYS be included in 制衡!
        const injuredBaiyin = validEquipCards.filter(
          (c) => c.name === 'baiyin_shizi' && player.hp < player.maxHp
        );

        // Identify low-value junk cards we want to cycle
        const junkCards = validCards.filter((c) => {
          if (c.name === 'baiyin_shizi' && !handIds.has(c.id) && player.hp < player.maxHp) {
            return true;
          }
          if (!handIds.has(c.id)) return false; // Keep equipped useful gear
          const keep = scoreCardRetention(state, mode, player, c);
          return keep < 62;
        });

        // Check if dumping ALL hand cards (+ injured 白银狮子) is great for the +1 bonus draw!
        const hasUrgentUnplayedHandCard = player.hand.some(
          (c) =>
            (c.name === 'tao' && player.hp < player.maxHp) ||
            c.name === 'wuzhong_shengyou' ||
            c.name === 'shunshou_qianyang' ||
            c.name === 'lebu_sishu' ||
            c.name === 'bingliang_cunduan'
        );
        const preciousKeepersCount = validHandCards.filter(
          (c) =>
            c.name === 'tao' ||
            (c.name === 'jiu' && player.hp <= 1) ||
            c.name === 'wuzhong_shengyou'
        ).length;

        let chosen: CardInstance[] = [];
        let score = 0;

        if (
          validHandCards.length >= 1 &&
          validHandCards.length === player.hand.length &&
          !hasUrgentUnplayedHandCard &&
          (preciousKeepersCount === 0 ||
            (player.hp >= 3 && validHandCards.length <= 2))
        ) {
          // Full-hand 制衡 for +1 bonus card!
          chosen = [...validHandCards, ...injuredBaiyin];
          // Score 440 so we first play our useful tricks/equips/杀, then dump remaining hand for +1!
          score = junkCards.length >= 2 && !hasPhysicalShaPlayable ? 770 : 440;
        } else if (junkCards.length > 0) {
          chosen = junkCards;
          score = junkCards.length >= 2 ? 755 : 430;
        } else if (injuredBaiyin.length > 0) {
          chosen = injuredBaiyin;
          score = 890;
        }

        const deduped = [...new Set(chosen.map((c) => c.id))].slice(
          0,
          opt.maxCards
        );
        if (deduped.length >= opt.minCards && score > 0) {
          candidates.push({
            score,
            response: {
              action: 'use_skill',
              skillId: opt.skillId,
              selectedCardIds: deduped,
              targetIds: [],
            },
            debugReason: 'skill:zhiheng',
          });
        }
        break;
      }

      // -------------------------------------------------------------------
      // 界黄盖: 苦肉 (kurou) — NEVER suicide!
      // -------------------------------------------------------------------
      case 'kurou': {
        const sortedCosts = sortByLowestRetention(state, mode, player, validCards);
        const taoCards = player.hand.filter((c) => c.name === 'tao');
        const injuredBaiyin = validCards.find(
          (c) =>
            c.name === 'baiyin_shizi' &&
            player.equips.armor?.id === c.id &&
            player.hp < player.maxHp
        );

        let costCard: CardInstance | undefined = injuredBaiyin;
        let safeToKurou = false;

        if (player.hp >= 2) {
          // Safe at HP >= 2; avoid discarding our only 桃 at HP === 2 if alternatives exist
          costCard =
            costCard ??
            sortedCosts.find(
              (c) => !(player.hp === 2 && c.name === 'tao' && taoCards.length <= 1)
            ) ??
            (player.hp >= 3 ? sortedCosts[0] : undefined);
          // At HP === 2, still trigger 苦肉 unless we already have huge hand and zero heal
          safeToKurou =
            Boolean(costCard) &&
            !(player.hp === 2 && player.hand.length >= 6 && taoCards.length === 0);
        } else if (player.hp === 1) {
          // At 1 HP: ONLY use 苦肉 if holding a 桃 we DON'T discard, OR discarding equipped 白银狮子!
          if (injuredBaiyin) {
            costCard = injuredBaiyin;
            safeToKurou = true;
          } else if (taoCards.length >= 1) {
            const nonOnlyTao = sortedCosts.find(
              (c) => c.name !== 'tao' || taoCards.length >= 2
            );
            if (nonOnlyTao) {
              costCard = nonOnlyTao;
              safeToKurou = true;
            }
          }
        }

        if (safeToKurou && costCard) {
          candidates.push({
            score: player.hp >= 3 ? 925 : 890,
            response: {
              action: 'use_skill',
              skillId: opt.skillId,
              selectedCardIds: [costCard.id],
              targetIds: [],
            },
            debugReason: 'skill:kurou',
          });
        }
        break;
      }

      // -------------------------------------------------------------------
      // 界关羽: 义绝 (yijue) & 武圣 (wusheng)
      // -------------------------------------------------------------------
      case 'yijue': {
        const bestEnemy = pickBestEnemyTarget(
          state,
          mode,
          player.playerId,
          opt.validTargetIds,
          (e) => scoreEnemyThreat(state, e) + (e.hand.length > 0 ? 30 : -100)
        );
        if (!bestEnemy || bestEnemy.hand.length === 0) break;

        const sortedCosts = sortByLowestRetention(state, mode, player, validCards);
        const cheapCost = sortedCosts.find(
          (c) => scoreCardRetention(state, mode, player, c) < 90
        );
        const hasFollowUp =
          player.hand.length >= 2 &&
          (player.hand.some((c) => c.name === 'sha' && c.id !== cheapCost?.id) ||
            player.hand.some(
              (c) => getSuitColor(c.suit) === 'red' && c.id !== cheapCost?.id
            ));

        if (cheapCost && (hasFollowUp || player.hand.length >= 3)) {
          candidates.push({
            score: 825,
            response: {
              action: 'use_skill',
              skillId: opt.skillId,
              selectedCardIds: [cheapCost.id],
              targetIds: [bestEnemy.playerId],
            },
            debugReason: 'skill:yijue',
          });
        }
        break;
      }

      case 'wusheng': {
        if (opt.viewAsCardName !== 'sha') break;
        const bestEnemy = pickBestEnemyTarget(
          state,
          mode,
          player.playerId,
          opt.validTargetIds,
          (e) => {
            let s = scoreEnemyThreat(state, e);
            if (isYijueBlackDebuffed(state, e)) s += 50;
            if (e.equips.armor?.name === 'tengjia' && !ignoresTargetArmor(player, e)) {
              s -= 150; // Normal 杀 blocked by 藤甲
            }
            return s;
          }
        );
        if (!bestEnemy) break;
        if (
          willShaBeNullifiedByArmor(state, player, bestEnemy, 'red', 'normal')
        ) {
          break;
        }

        // Prefer heart cards when enemy is 义绝 black-debuffed (+1 dmg!), else lowest-value red card
        const yijueTarget = isYijueBlackDebuffed(state, bestEnemy);
        const usableRed = validCards.filter((c) => {
          // Don't convert 桃 or 无中 into 杀 unless lethal!
          if ((c.name === 'tao' || c.name === 'wuzhong_shengyou') && bestEnemy.hp > 1) {
            return false;
          }
          // Don't convert our only 闪 at 1 HP unless lethal
          if (
            c.name === 'shan' &&
            player.hp <= 1 &&
            player.hand.filter((h) => h.name === 'shan').length <= 1 &&
            bestEnemy.hp > 1
          ) {
            return false;
          }
          return true;
        });
        if (usableRed.length === 0) break;

        usableRed.sort((a, b) => {
          if (yijueTarget) {
            const ah = a.suit === 'heart' ? 1 : 0;
            const bh = b.suit === 'heart' ? 1 : 0;
            if (ah !== bh) return bh - ah;
          }
          return (
            scoreCardRetention(state, mode, player, a) -
            scoreCardRetention(state, mode, player, b)
          );
        });

        const chosen = usableRed[0];
        const score =
          (yijueTarget && chosen.suit === 'heart' ? 575 : 495) +
          (player.drunk ? 75 : 0) +
          (bestEnemy.hp <= 1 ? 35 : 0);

        const hasMultipleWushengOpts =
          request.usableSkills.filter((s) => s.skillId === 'wusheng').length > 1;

        candidates.push({
          score,
          response: {
            action: 'use_skill',
            skillId: opt.skillId,
            selectedCardIds: [chosen.id],
            targetIds: [bestEnemy.playerId],
            ...(hasMultipleWushengOpts ? {} : { viewAsCardName: opt.viewAsCardName }),
          },
          debugReason: 'skill:wusheng_sha',
        });
        break;
      }

      // -------------------------------------------------------------------
      // 界周瑜: 反间 (fanjian)
      // -------------------------------------------------------------------
      case 'fanjian': {
        const bestEnemy = pickBestEnemyTarget(
          state,
          mode,
          player.playerId,
          opt.validTargetIds,
          (e) => scoreEnemyThreat(state, e) + e.hand.length * 8
        );
        if (!bestEnemy) break;

        // Pick lowest-value hand card to give (NEVER give 桃, 酒, or 无中生有!)
        const safeGifts = validCards.filter(
          (c) =>
            c.name !== 'tao' &&
            c.name !== 'jiu' &&
            c.name !== 'wuzhong_shengyou'
        );
        const sortedGifts = sortByLowestRetention(
          state,
          mode,
          player,
          safeGifts
        );
        const gift = sortedGifts[0];
        if (gift && (player.hand.length >= 2 || bestEnemy.hp <= 1)) {
          candidates.push({
            score: 745,
            response: {
              action: 'use_skill',
              skillId: opt.skillId,
              selectedCardIds: [gift.id],
              targetIds: [bestEnemy.playerId],
            },
            debugReason: 'skill:fanjian',
          });
        }
        break;
      }

      // -------------------------------------------------------------------
      // 界孙尚香: 结姻 (jieyin)
      // -------------------------------------------------------------------
      case 'jieyin': {
        const handIds = new Set(player.hand.map((c) => c.id));
        const validHand = sortByLowestRetention(
          state,
          mode,
          player,
          validCards.filter((c) => handIds.has(c.id))
        );
        // Check allies first (heal injured ally or self)
        const allyTarget = opt.validTargetIds
          .map((id) => state.playerMap.get(id))
          .find(
            (p): p is PlayerState =>
              Boolean(p) &&
              mode.getRelation(state, player.playerId, p!.playerId) === 'ally' &&
              (p!.hp < p!.maxHp || player.hp < player.maxHp)
          );
        // On male enemy: ONLY beneficial when self.hp < enemy.hp (we heal 1 HP!)
        const enemyTarget = opt.validTargetIds
          .map((id) => state.playerMap.get(id))
          .find(
            (p): p is PlayerState =>
              Boolean(p) &&
              mode.getRelation(state, player.playerId, p!.playerId) === 'enemy' &&
              player.hp < p!.hp &&
              player.hp < player.maxHp
          );

        const target = allyTarget ?? enemyTarget;
        if (!target) break;

        // Avoid gifting an armor/horse equip to an enemy; prefer discarding a low-value hand card!
        const nonEquipHand = validHand.filter(
          (c) => c.category !== 'equip' && c.name !== 'tao'
        );
        const cost =
          nonEquipHand[0] ??
          validHand.find((c) => c.name !== 'tao') ??
          (player.hp <= 1 ? validHand[0] : undefined);

        if (cost && opt.minCards <= 1) {
          const score =
            player.hp <= 1 ? 1050 : player.hp === 2 ? 915 : 680;
          candidates.push({
            score,
            response: {
              action: 'use_skill',
              skillId: opt.skillId,
              selectedCardIds: opt.minCards === 0 ? [] : [cost.id],
              targetIds: [target.playerId],
            },
            debugReason: 'skill:jieyin',
          });
        }
        break;
      }

      // -------------------------------------------------------------------
      // SP赵云: 龙胆 (longdan — 闪 as 杀 in play phase)
      // -------------------------------------------------------------------
      case 'longdan': {
        if (opt.viewAsCardName !== 'sha') break;
        const bestEnemy = pickBestEnemyTarget(
          state,
          mode,
          player.playerId,
          opt.validTargetIds
        );
        if (!bestEnemy) break;

        const shanInHand = validCards.length;
        // Keep last 闪 at 1 HP unless enemy is at 1 HP (lethal)
        if (player.hp <= 1 && shanInHand <= 1 && bestEnemy.hp > 1) break;

        // Filter cards that won't be nullified by armor
        const usable = validCards.filter(
          (c) =>
            !willShaBeNullifiedByArmor(
              state,
              player,
              bestEnemy,
              getSuitColor(c.suit),
              'normal'
            )
        );
        if (usable.length === 0) break;

        // With 冲阵, using 闪 as 杀 steals 1 hand card from enemy!
        const bonus = bestEnemy.hand.length > 0 ? 45 : 0;
        const base =
          shanInHand >= 2 || bestEnemy.hp <= 1 || player.drunk ? 515 : 445;

        candidates.push({
          score: base + bonus + (player.drunk ? 70 : 0),
          response: {
            action: 'use_skill',
            skillId: opt.skillId,
            selectedCardIds: [usable[0].id],
            targetIds: [bestEnemy.playerId],
            viewAsCardName: opt.viewAsCardName,
          },
          debugReason: 'skill:longdan_sha',
        });
        break;
      }

      // -------------------------------------------------------------------
      // 神赵云: 龙魂 (longhun — heart 桃 / diamond 火杀 in play phase)
      // -------------------------------------------------------------------
      case 'longhun': {
        if (opt.viewAsCardName === 'tao' && player.hp < player.maxHp) {
          const hearts = sortByLowestRetention(
            state,
            mode,
            player,
            validCards.filter((c) => c.suit === 'heart')
          );
          if (hearts.length < opt.minCards) break;

          const missingHp = player.maxHp - player.hp;
          const wantTwo =
            missingHp >= 2 && opt.maxCards >= 2 && hearts.length >= 2;
          const pickCount = Math.max(
            opt.minCards,
            Math.min(opt.maxCards, wantTwo ? 2 : 1)
          );
          candidates.push({
            score: player.hp <= 1 ? 1160 : 960,
            response: {
              action: 'use_skill',
              skillId: opt.skillId,
              selectedCardIds: hearts.slice(0, pickCount).map((c) => c.id),
              targetIds: [],
              viewAsCardName: 'tao',
            },
            debugReason: `skill:longhun_tao_${pickCount}`,
          });
        } else if (opt.viewAsCardName === 'sha') {
          const bestEnemy = pickBestEnemyTarget(
            state,
            mode,
            player.playerId,
            opt.validTargetIds,
            (e) =>
              scoreEnemyThreat(state, e) +
              (e.equips.armor?.name === 'tengjia' ? 50 : 0) +
              (e.chained ? 25 : 0)
          );
          if (!bestEnemy) break;

          const diamonds = sortByLowestRetention(
            state,
            mode,
            player,
            validCards.filter((c) => c.suit === 'diamond')
          );
          if (diamonds.length < opt.minCards) break;

          // Prefer 2-card diamond 火杀 (+1 fire dmg!) when affordable or lethal or vs 藤甲
          const affordableTwo =
            opt.maxCards >= 2 &&
            diamonds.length >= 2 &&
            (player.hand.length >= 3 ||
              bestEnemy.hp <= 2 ||
              bestEnemy.equips.armor?.name === 'tengjia' ||
              player.drunk);
          const pickCount = Math.max(
            opt.minCards,
            Math.min(opt.maxCards, affordableTwo ? 2 : 1)
          );
          const chosen = diamonds.slice(0, pickCount);

          // Avoid spending precious 桃/无中 as 1-card fire 杀 unless lethal
          if (
            bestEnemy.hp > 2 &&
            chosen.some((c) => c.name === 'tao' || c.name === 'wuzhong_shengyou')
          ) {
            break;
          }

          let score = pickCount === 2 ? 585 : 510;
          if (player.drunk) score += 75;
          if (bestEnemy.equips.armor?.name === 'tengjia') score += 55;
          if (bestEnemy.hp <= pickCount) score += 45;

          candidates.push({
            score,
            response: {
              action: 'use_skill',
              skillId: opt.skillId,
              selectedCardIds: chosen.map((c) => c.id),
              targetIds: [bestEnemy.playerId],
              viewAsCardName: 'sha',
            },
            debugReason: `skill:longhun_firesha_${pickCount}`,
          });
        }
        break;
      }

      // -------------------------------------------------------------------
      // 武器转化技: 朱雀羽扇 (zhuque_yushan) & 丈八蛇矛 (zhangba_shemao)
      // -------------------------------------------------------------------
      case 'zhuque_yushan': {
        const bestEnemy = pickBestEnemyTarget(
          state,
          mode,
          player.playerId,
          opt.validTargetIds,
          (e) =>
            scoreEnemyThreat(state, e) +
            (e.equips.armor?.name === 'tengjia' ? 60 : 0) +
            (e.chained ? 25 : 0)
        );
        if (!bestEnemy) break;

        const usable = validCards.filter(
          (c) =>
            !willShaBeNullifiedByArmor(
              state,
              player,
              bestEnemy,
              getSuitColor(c.suit),
              'fire'
            )
        );
        if (usable.length === 0) break;

        const chosen = usable[0];
        const liuzanBonus =
          player.generalId === 'liuzan'
            ? getLiuzanLastColor(state, player, memory) === getSuitColor(chosen.suit)
              ? -30
              : 65
            : 0;
        candidates.push({
          score:
            545 +
            (bestEnemy.equips.armor?.name === 'tengjia' ? 60 : 0) +
            (player.drunk ? 70 : 0) +
            liuzanBonus,
          response: {
            action: 'use_skill',
            skillId: opt.skillId,
            selectedCardIds: [chosen.id],
            targetIds: [bestEnemy.playerId],
            viewAsCardName: opt.viewAsCardName,
          },
          debugReason: 'weapon:zhuque_firesha',
        });
        break;
      }

      case 'zhangba_shemao': {
        // Only use 丈八蛇矛 when we have excess/junk cards OR drunk OR lethal (don't burn 桃+闪 for 1 dmg!)
        const bestEnemy = pickBestEnemyTarget(
          state,
          mode,
          player.playerId,
          opt.validTargetIds
        );
        if (!bestEnemy) break;

        const sorted = sortByLowestRetention(state, mode, player, validCards);
        if (sorted.length < 2) break;

        // Avoid turning 2 black cards into black 杀 against 仁王盾!
        let pair: [CardInstance, CardInstance] | null = null;
        for (let i = 0; i < sorted.length && !pair; i++) {
          for (let j = i + 1; j < sorted.length; j++) {
            const c1 = sorted[i];
            const c2 = sorted[j];
            const col1 = getSuitColor(c1.suit);
            const col2 = getSuitColor(c2.suit);
            const vColor = col1 === col2 ? col1 : 'none';
            if (!willShaBeNullifiedByArmor(state, player, bestEnemy, vColor, 'normal')) {
              pair = [c1, c2];
              break;
            }
          }
        }
        if (!pair) break;

        const combinedKeep =
          scoreCardRetention(state, mode, player, pair[0]) +
          scoreCardRetention(state, mode, player, pair[1]);
        const worthSpending =
          bestEnemy.hp <= 1 ||
          player.drunk ||
          player.hand.length > maxHand + 1 ||
          combinedKeep < 115;

        if (worthSpending) {
          candidates.push({
            score: 465 + (player.drunk ? 80 : 0) + (bestEnemy.hp <= 1 ? 55 : 0),
            response: {
              action: 'use_skill',
              skillId: opt.skillId,
              selectedCardIds: [pair[0].id, pair[1].id],
              targetIds: [bestEnemy.playerId],
              viewAsCardName: opt.viewAsCardName,
            },
            debugReason: 'weapon:zhangba_sha',
          });
        }
        break;
      }

      default:
        break;
    }
  }

  return candidates;
}

// ============================================================================
// 2. Skill-Specific `choose_option` Heuristics (all 18 generals + equips)
// ============================================================================

export function handleSkillChooseOption(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  request: ChooseOptionRequest
): { optionId: string; cancelled?: boolean } | null {
  const reason = request.reason.toLowerCase();
  const prompt = `${request.titleZh ?? ''} ${request.promptText}`.toLowerCase();
  const yesId = findYesOptionId(request);
  const noId = findNoOptionId(request);
  const enemies = getEnemies(state, mode, player.playerId);

  const sayYes = () => (yesId ? { optionId: yesId } : null);
  const sayNo = () =>
    noId
      ? { optionId: noId }
      : request.cancellable
        ? { optionId: '', cancelled: true }
        : null;

  // --- Always-positive triggers ---
  if (
    reason.includes('tieqi') ||
    reason.includes('jianxiong') ||
    reason.includes('tiandu') ||
    reason.includes('xiaoji') ||
    reason.includes('fenyin') ||
    reason.includes('bagua_zhen') ||
    reason.includes('zhuque_yushan')
  ) {
    return sayYes();
  }

  // --- 许攸 恃才: YES for basics/normal tricks/injured 白银狮子, NO for keeping 乐/兵 or strong equips! ---
  if (reason.includes('shicai')) {
    const keepInPlaceNames = [
      '乐不思蜀',
      '兵粮寸断',
      '八卦阵',
      '仁王盾',
      '藤甲',
      '绝影',
      '的卢',
      '爪黄飞电',
      '骅骝',
      '诸葛连弩',
      '青釭剑',
    ];
    if (keepInPlaceNames.some((name) => request.promptText.includes(name))) {
      return sayNo();
    }
    if (request.promptText.includes('白银狮子') && player.hp >= player.maxHp) {
      return sayNo();
    }
    return sayYes();
  }

  // --- 界徐盛 破军 / SP赵云 冲阵 / 界司马懿 反馈 / 雌雄双股剑 / 麒麟弓 / 界张辽 突袭 ---
  if (
    reason.includes('pojun') ||
    reason.includes('chongzhen') ||
    reason.includes('fankui') ||
    reason.includes('tuxi') ||
    reason.includes('qilin_gong') ||
    reason === 'cixiong_shuanggujian'
  ) {
    return sayYes();
  }

  // --- 谋黄忠 烈弓 ---
  if (reason.includes('liegong')) {
    const recorded = getLiegongRecordedSuits(player);
    // Always activate if >= 2 suits recorded (extra damage + dodge block), or low-HP enemy, or if mark isn't readable
    if (
      recorded.length === 0 ||
      recorded.length >= 2 ||
      enemies.some((e) => e.hp <= 2 || e.hand.length <= 2) ||
      player.hand.length <= 1
    ) {
      return sayYes();
    }
    // If only 1 suit recorded and we still have other cards to build a bigger burst later
    return sayYes();
  }

  // --- 神甘宁 劫营 (transfer 营 at end phase) ---
  if (reason.includes('jieying')) {
    const hasDefense =
      player.hand.some((c) => c.name === 'shan' || c.name === 'tao' || c.name === 'jiu') ||
      Boolean(player.equips.armor);
    const enemyHasLebu = enemies.some((e) =>
      e.judgeZone.some((j) => j.asName === 'lebu_sishu')
    );
    if (enemyHasLebu || player.hp >= 2 || hasDefense) {
      return sayYes();
    }
    return sayNo();
  }

  // --- 界郭嘉 遗计 (draw 2 = YES; give cards to enemy in 1v1 = NO!) ---
  if (reason.includes('yiji')) {
    const isDistributePrompt =
      reason.includes('give') ||
      reason.includes('dist') ||
      prompt.includes('分配') ||
      prompt.includes('交给');
    if (isDistributePrompt) {
      const allies = getAllies(state, mode, player.playerId);
      return allies.length > 0 ? sayYes() : sayNo();
    }
    return sayYes();
  }

  // --- 界关羽 义绝 (heal target after red reveal -> NO for enemy!) ---
  if (reason.includes('yijue')) {
    if (prompt.includes('回复') || reason.includes('heal') || reason.includes('recover')) {
      return sayNo();
    }
    return sayYes();
  }

  // --- 界吕布 利驭 ---
  if (reason.includes('liyu')) {
    const aliveCount = state.players.filter((p) => p.alive).length;
    if (aliveCount <= 2) {
      // In 1v1, no third player exists -> free steal with zero duel risk!
      return sayYes();
    }
    const shaCount = estimateAvailableShaCount(player);
    return shaCount >= 1 ? sayYes() : sayNo();
  }

  // --- 界周瑜 反间 (target response: discard suit vs lose 1 HP) ---
  if (reason.includes('fanjian')) {
    const discardOpt = findEnabledOptionId(
      request,
      (o) =>
        o.id.includes('discard') ||
        o.id.includes('show') ||
        o.labelZh.includes('弃置') ||
        o.labelZh.includes('展示')
    );
    const loseHpOpt = findEnabledOptionId(
      request,
      (o) =>
        o.id.includes('lose') ||
        o.id.includes('hp') ||
        o.labelZh.includes('失去')
    );

    if (discardOpt && loseHpOpt) {
      // Try to detect which suit was given from promptText
      let givenSuit: Suit | null = null;
      for (const s of ALL_SUITS) {
        if (
          request.promptText.includes(SUIT_SYMBOL[s]) ||
          request.promptText.includes(SUIT_NAME_ZH[s])
        ) {
          givenSuit = s;
          break;
        }
      }

      if (player.hp <= 1 && !player.hand.some((c) => c.name === 'tao' || c.name === 'jiu')) {
        return { optionId: discardOpt };
      }

      if (givenSuit) {
        // 反间 discards ALL cards of `givenSuit` from BOTH hand AND equip zone!
        const matchingCards = [
          ...player.hand,
          ...getPlayerEquipList(player),
        ].filter((c) => c.suit === givenSuit);
        const losesVitalTao = matchingCards.some(
          (c) => c.name === 'tao' && player.hp <= 2
        );
        const losesKeyEquip = matchingCards.some(
          (c) =>
            c.name === 'bagua_zhen' ||
            c.name === 'renwang_dun' ||
            c.subType === 'plus_horse'
        );
        const totalValue = matchingCards.reduce(
          (sum, c) => sum + scoreCardRetention(state, mode, player, c),
          0
        );
        if (
          player.hp >= 3 &&
          (matchingCards.length >= 3 ||
            losesVitalTao ||
            (losesKeyEquip && matchingCards.length >= 2) ||
            totalValue >= 210)
        ) {
          return { optionId: loseHpOpt };
        }
        return { optionId: discardOpt };
      }

      // Fallback if suit not in prompt text
      return player.hp >= 3 && player.hand.length >= 4
        ? { optionId: loseHpOpt }
        : { optionId: discardOpt };
    }
  }

  // --- 界孙尚香 结姻 mode choice (discard hand vs put equip) ---
  if (reason.includes('jieyin')) {
    const discardHandOpt = findEnabledOptionId(
      request,
      (o) => o.id.includes('discard') || o.labelZh.includes('弃置')
    );
    if (discardHandOpt) return { optionId: discardHandOpt };
  }

  // --- 雌雄双股剑 target choice ('discard' vs 'let_draw') ---
  if (reason === 'cixiong_shuanggujian_choice') {
    const discardOpt = findEnabledOptionId(request, (o) => o.id === 'discard');
    const letDrawOpt = findEnabledOptionId(request, (o) => o.id === 'let_draw');
    if (discardOpt && letDrawOpt) {
      const hasJunk = player.hand.some(
        (c) => scoreCardRetention(state, mode, player, c) < 58
      );
      return hasJunk || player.hand.length >= 4
        ? { optionId: discardOpt }
        : { optionId: letDrawOpt };
    }
  }

  // --- 贯石斧 (discard 2 cards to force hit) ---
  if (reason.includes('guanshi_fu')) {
    const lowEnemy = enemies.some((e) => e.hp <= 1);
    const totalCards = player.hand.length + getPlayerEquipCount(player) - 1;
    const hasEnoughJunk =
      totalCards >= 4 ||
      player.generalId === 'jie_sunshangxiang' ||
      (player.equips.armor?.name === 'baiyin_shizi' && player.hp < player.maxHp);
    if (lowEnemy || player.drunk || hasEnoughJunk) {
      return sayYes();
    }
    return sayNo();
  }

  // --- 寒冰剑 (prevent 1 damage to discard 2 enemy cards) ---
  if (reason.includes('hanbing_jian')) {
    // Prefer preventing 1 dmg against 卖血 generals or healthy armored foes; deal damage for lethal or burst!
    const lethalTarget = enemies.some((e) => e.hp <= 1);
    if (lethalTarget || player.drunk) return sayNo();

    const goodTarget = enemies.some(
      (e) =>
        (isMaixueGeneral(e) ||
          Boolean(e.equips.armor) ||
          e.equips.weapon?.name === 'zhuge_liannu') &&
        e.hand.length + getPlayerEquipCount(e) >= 2
    );
    return goodTarget ? sayYes() : sayNo();
  }

  // --- 界司马懿 鬼才 optional yes/no gate ---
  if (reason.includes('guicai')) {
    // Allow proceeding to the card prompt where exact judge card decision happens
    return sayYes();
  }

  return null;
}

// ============================================================================
// 3. Skill-Specific `card_picker` Heuristics (破军 / 魄袭 / 利驭 / 麒麟弓)
// ============================================================================

export function handleSkillCardPicker(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  request: CardPickerRequest
): { selectedPickIds: string[]; cancelled?: boolean } | null {
  const reason = request.reason;

  // --- 界徐盛: 破军 (exile up to target.hp cards to strip 闪 and enable +1 dmg!) ---
  if (reason === 'pojun') {
    const allHandItems: { item: CardPickerItem; owner?: PlayerState }[] = [];
    const allEquipItems: { item: CardPickerItem; owner?: PlayerState }[] = [];

    for (const sec of request.sections) {
      const owner = sec.ownerPlayerId
        ? state.playerMap.get(sec.ownerPlayerId)
        : undefined;
      for (const item of sec.items) {
        if (item.disabled) continue;
        if (sec.zone === 'hand') allHandItems.push({ item, owner });
        else if (sec.zone === 'equip') allEquipItems.push({ item, owner });
      }
    }

    const totalAvail = allHandItems.length + allEquipItems.length;
    if (totalAvail < request.minSelect) return null;

    const target = allHandItems[0]?.owner ?? allEquipItems[0]?.owner;
    const selfHandCount = player.hand.length;
    const selfEquipCount = getPlayerEquipCount(player);
    const targetEquipCount = target ? getPlayerEquipCount(target) : allEquipItems.length;

    // Sort equips: prioritize stripping harmful armors/+1 horse; avoid 白银狮子 if enemy injured!
    allEquipItems.sort((a, b) => {
      const scoreEq = (entry: { item: CardPickerItem; owner?: PlayerState }) => {
        const name = entry.item.card?.name;
        if (!name) return 50;
        if (name === 'baiyin_shizi' && entry.owner && entry.owner.hp < entry.owner.maxHp) {
          return -50;
        }
        if (name === 'bagua_zhen' || name === 'renwang_dun' || name === 'tengjia') {
          return 100;
        }
        if (entry.item.card && scoreEquipValue(state, mode, player, entry.item.card) >= 80) {
          return 85;
        }
        return 65;
      };
      return scoreEq(b) - scoreEq(a);
    });

    const picked: string[] = [];
    const maxPick = Math.min(request.maxSelect, totalAvail);

    // Step 1: Strip enemy equips first if target has MORE equips than self (unlocks +1 破军 damage!)
    let eqIdx = 0;
    const neededEquipStrips = Math.max(0, targetEquipCount - selfEquipCount);
    while (
      eqIdx < allEquipItems.length &&
      picked.length < maxPick &&
      eqIdx < neededEquipStrips
    ) {
      const candidate = allEquipItems[eqIdx++];
      if (
        candidate.item.card?.name === 'baiyin_shizi' &&
        target &&
        target.hp < target.maxHp &&
        allHandItems.length > 0
      ) {
        continue;
      }
      picked.push(candidate.item.pickId);
    }

    // Step 2: Strip as many enemy hand cards as possible (strips 闪 & ensures targetHand <= selfHand!)
    let handIdx = 0;
    while (handIdx < allHandItems.length && picked.length < maxPick) {
      picked.push(allHandItems[handIdx++].item.pickId);
    }

    // Step 3: Fill remaining slots with non-injured-白银狮子 equips (or any equip to reach minSelect)
    for (const eq of allEquipItems) {
      if (picked.length >= maxPick) break;
      if (picked.includes(eq.item.pickId)) continue;
      if (
        eq.item.card?.name === 'baiyin_shizi' &&
        target &&
        target.hp < target.maxHp &&
        picked.length >= request.minSelect
      ) {
        continue;
      }
      // Don't bother exiling enemy equips if we already satisfy equip count <= self and stripped all hand
      if (
        target &&
        targetEquipCount - (picked.length - handIdx) <= selfEquipCount &&
        eq.item.card?.name !== 'bagua_zhen' &&
        eq.item.card?.name !== 'renwang_dun' &&
        eq.item.card?.name !== 'tengjia' &&
        picked.length >= request.minSelect
      ) {
        continue;
      }
      picked.push(eq.item.pickId);
    }

    void selfHandCount;
    return { selectedPickIds: picked };
  }

  // --- 神甘宁: 魄袭 (exact 16-mask 4-suit optimizer avoiding 0-self maxHp loss!) ---
  if (reason === 'poxi') {
    const selfBySuit = new Map<Suit, { pickId: string; card: CardInstance; keep: number }>();
    const enemyBySuit = new Map<Suit, { pickId: string; card: CardInstance; value: number }>();
    let enemyPlayer: PlayerState | undefined;

    for (const sec of request.sections) {
      const isSelf = sec.ownerPlayerId === player.playerId;
      if (!isSelf && sec.ownerPlayerId) {
        enemyPlayer = state.playerMap.get(sec.ownerPlayerId);
      }
      for (const item of sec.items) {
        if (item.disabled || !item.faceUp || !item.card) continue;
        const suit = item.card.suit;
        if (isSelf) {
          const keep = scoreCardRetention(state, mode, player, item.card);
          const prev = selfBySuit.get(suit);
          if (!prev || keep < prev.keep) {
            selfBySuit.set(suit, { pickId: item.pickId, card: item.card, keep });
          }
        } else {
          const val = scoreCardRetention(
            state,
            mode,
            enemyPlayer ?? player,
            item.card
          );
          const prev = enemyBySuit.get(suit);
          if (!prev || val > prev.value) {
            enemyBySuit.set(suit, { pickId: item.pickId, card: item.card, value: val });
          }
        }
      }
    }

    const maxHand = aiModifiers.getMaxHandCards(state, player);
    const hasUnplayedBurst = player.hand.some(
      (c) =>
        (c.name === 'tao' && player.hp < player.maxHp) ||
        c.name === 'wuzhong_shengyou' ||
        c.name === 'sha' ||
        c.name === 'shunshou_qianyang' ||
        c.name === 'lebu_sishu'
    );

    let bestMask = -1;
    let bestScore = Number.NEGATIVE_INFINITY;
    let bestPickIds: string[] = [];

    // Enumerate all 16 choices (bit i = 1 -> self card for suit i; bit i = 0 -> enemy card)
    for (let mask = 0; mask < 16; mask++) {
      const picks: string[] = [];
      let selfCount = 0;
      let selfKeepSum = 0;
      let enemyValSum = 0;
      let valid = true;

      for (let i = 0; i < 4; i++) {
        const suit = ALL_SUITS[i];
        const useSelf = ((mask >> i) & 1) === 1;
        if (useSelf) {
          const entry = selfBySuit.get(suit);
          if (!entry) {
            valid = false;
            break;
          }
          picks.push(entry.pickId);
          selfCount++;
          selfKeepSum += entry.keep;
        } else {
          const entry = enemyBySuit.get(suit);
          if (!entry) {
            valid = false;
            break;
          }
          picks.push(entry.pickId);
          enemyValSum += entry.value;
        }
      }

      if (!valid || picks.length < request.minSelect || picks.length > request.maxSelect) {
        continue;
      }

      let score = enemyValSum - selfKeepSum;

      if (selfCount === 0) {
        // 0 self cards -> lose 1 maxHp! Avoid unless lethal setup & safe maxHp!
        const lethalSetup =
          player.maxHp >= 4 &&
          enemyPlayer !== undefined &&
          enemyPlayer.hp <= 2 &&
          player.hand.some((c) => c.name === 'sha' || c.name === 'juedou');
        if (player.maxHp <= 2) {
          score -= 1000;
        } else if (lethalSetup) {
          score -= 20;
        } else {
          score -= 260;
        }
      } else if (selfCount === 1) {
        // 1 self, 3 enemy -> ends play phase & maxHand -1
        score += 85;
        if (hasUnplayedBurst) score -= 75;
        if (player.hand.length - 1 > maxHand - 1) score -= 20;
      } else if (selfCount === 2) {
        // 2 self, 2 enemy -> clean zero-penalty swing!
        score += 50;
      } else if (selfCount === 3) {
        // 3 self, 1 enemy -> recover 1 HP!
        if (player.hp < player.maxHp) {
          score += player.hp <= 2 ? 170 : 120;
        } else {
          score -= 90;
        }
      } else if (selfCount === 4) {
        // 4 self, 0 enemy -> draw 4 cards!
        score = 260 - selfKeepSum;
      }

      if (score > bestScore) {
        bestScore = score;
        bestMask = mask;
        bestPickIds = picks;
      }
    }

    if (bestMask === -1) {
      return request.cancellable
        ? { selectedPickIds: [], cancelled: true }
        : null;
    }

    // Cancel if every valid combination is net negative and cancellable
    if (bestScore < -15 && request.cancellable) {
      return { selectedPickIds: [], cancelled: true };
    }

    return { selectedPickIds: bestPickIds };
  }

  // --- 麒麟弓 (discard enemy horse: prioritize +1 defensive horse!) ---
  if (reason === 'qilin') {
    const items: CardPickerItem[] = [];
    for (const sec of request.sections) {
      for (const it of sec.items) {
        if (!it.disabled) items.push(it);
      }
    }
    if (items.length === 0) return null;
    items.sort((a, b) => {
      const sa = a.card?.subType === 'plus_horse' ? 100 : 50;
      const sb = b.card?.subType === 'plus_horse' ? 100 : 50;
      return sb - sa;
    });
    return {
      selectedPickIds: items.slice(0, request.minSelect).map((i) => i.pickId),
    };
  }

  return null;
}

// ============================================================================
// 4. Skill-Specific `use_or_play_card` Heuristics (鬼才 / 铁骑 / 火攻 / 龙魂 / 龙胆 / 武圣)
// ============================================================================

export function handleSkillUseOrPlayCard(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  request: UseOrPlayCardRequest
): {
  cardId?: string;
  skillId?: string;
  selectedCardIds?: string[];
  viewAsCardName?: UseOrPlayCardRequest['usableViewAsSkills'][number]['viewAsCardName'];
  cancelled?: boolean;
} | null {
  const validCards: CardInstance[] = [];
  for (const id of request.validCardIds) {
    const found = findCardOnPlayer(player, id);
    if (found) validCards.push(found.card);
  }

  // --- 界司马懿: 鬼才 (smart judge card replacement!) ---
  if (request.reason === 'guicai') {
    const judgeCard = request.context?.judgeCard;
    const targetId = request.context?.targetPlayerId;
    if (!judgeCard || !targetId || validCards.length === 0) {
      return request.cancellable ? { cancelled: true } : null;
    }

    const rel = mode.getRelation(state, player.playerId, targetId);
    const isFriendly = rel === 'self' || rel === 'ally';
    const judgeEntry = state.processingCards.find((e) => e.card.id === judgeCard.id);
    const processingLabels = state.processingCards
      .map((e) => `${e.labelZh ?? ''} ${e.virtualName ?? ''}`)
      .join(' ');
    const prompt = `${request.promptText} ${judgeEntry?.labelZh ?? ''} ${processingLabels}`;
    const trickName =
      request.context?.cardName ??
      state.processingCards.find(
        (e) =>
          e.virtualName === 'lebu_sishu' ||
          e.virtualName === 'bingliang_cunduan' ||
          e.virtualName === 'shandian'
      )?.virtualName;

    const sorted = sortByLowestRetention(state, mode, player, validCards);
    const pickCheapest = (
      pred: (c: CardInstance) => boolean,
      maxAllowedKeep = 85
    ): CardInstance | undefined =>
      sorted.find(
        (c) => pred(c) && scoreCardRetention(state, mode, player, c) <= maxAllowedKeep
      );

    // 1. 乐不思蜀: heart = safe, non-heart = skip play phase!
    if (trickName === 'lebu_sishu' || prompt.includes('乐不思蜀') || prompt.includes('lebu_sishu')) {
      if (isFriendly && judgeCard.suit !== 'heart') {
        const heart = pickCheapest((c) => c.suit === 'heart', 95);
        if (heart) return { cardId: heart.id };
      } else if (!isFriendly && judgeCard.suit === 'heart') {
        const nonHeart = pickCheapest((c) => c.suit !== 'heart', 82);
        if (nonHeart) return { cardId: nonHeart.id };
      }
      return request.cancellable ? { cancelled: true } : null;
    }

    // 2. 兵粮寸断: club = safe, non-club = skip draw phase!
    if (trickName === 'bingliang_cunduan' || prompt.includes('兵粮寸断') || prompt.includes('bingliang_cunduan')) {
      if (isFriendly && judgeCard.suit !== 'club') {
        const club = pickCheapest((c) => c.suit === 'club', 88);
        if (club) return { cardId: club.id };
      } else if (!isFriendly && judgeCard.suit === 'club') {
        const nonClub = pickCheapest((c) => c.suit !== 'club', 80);
        if (nonClub) return { cardId: nonClub.id };
      }
      return request.cancellable ? { cancelled: true } : null;
    }

    // 3. 闪电: spade 2..9 = 3 thunder dmg!
    if (trickName === 'shandian' || prompt.includes('闪电') || prompt.includes('shandian')) {
      const isLightningHit = (c: CardInstance) =>
        c.suit === 'spade' && c.rank >= 2 && c.rank <= 9;
      if (isFriendly && isLightningHit(judgeCard)) {
        // Emergency save from 3 thunder dmg!
        const safe = pickCheapest((c) => !isLightningHit(c), 200);
        if (safe) return { cardId: safe.id };
      } else if (!isFriendly && !isLightningHit(judgeCard)) {
        // Drop 3 thunder dmg on enemy!
        const nuke = pickCheapest((c) => isLightningHit(c), 120);
        if (nuke) return { cardId: nuke.id };
      }
      return request.cancellable ? { cancelled: true } : null;
    }

    // 4. 八卦阵: red = free 闪, black = miss
    if (trickName === 'bagua_zhen' || prompt.includes('八卦阵') || prompt.includes('bagua_zhen')) {
      const isRed = getSuitColor(judgeCard.suit) === 'red';
      if (isFriendly && !isRed) {
        const red = pickCheapest((c) => getSuitColor(c.suit) === 'red', 76);
        if (red) return { cardId: red.id };
      } else if (!isFriendly && isRed) {
        const black = pickCheapest((c) => getSuitColor(c.suit) === 'black', 66);
        if (black) return { cardId: black.id };
      }
      return request.cancellable ? { cancelled: true } : null;
    }

    return request.cancellable ? { cancelled: true } : null;
  }

  // --- 界马超 铁骑 responder discard ---
  if (request.reason === 'tieqi_discard') {
    if (validCards.length === 0) {
      return request.cancellable ? { cancelled: true } : null;
    }
    const sorted = sortByLowestRetention(state, mode, player, validCards);
    const hasBagua = player.equips.armor?.name === 'bagua_zhen';
    const shanCards = player.hand.filter((c) => c.name === 'shan');

    // Only discard if we actually have a 闪 remaining (or 八卦阵) to dodge after discarding!
    for (const candidate of sorted) {
      const remainingShans = shanCards.filter((s) => s.id !== candidate.id).length;
      if (remainingShans >= 1 || hasBagua) {
        if (candidate.name === 'tao' && player.hp > 1) continue;
        return { cardId: candidate.id };
      }
    }
    return request.cancellable ? { cancelled: true } : null;
  }

  // --- 火攻 matching-suit discard ---
  if (request.reason === 'huogong_discard') {
    if (validCards.length === 0) {
      return request.cancellable ? { cancelled: true } : null;
    }
    const target = request.context?.targetPlayerId
      ? state.playerMap.get(request.context.targetPlayerId)
      : undefined;
    const isLethal =
      Boolean(target) &&
      (target!.hp <= 1 ||
        (target!.hp <= 2 && target!.equips.armor?.name === 'tengjia'));
    const sorted = sortByLowestRetention(state, mode, player, validCards);
    const pick = sorted[0];
    // Don't discard our only 桃 at low HP unless lethal
    if (pick.name === 'tao' && player.hp <= 2 && !isLethal && request.cancellable) {
      return { cancelled: true };
    }
    return { cardId: pick.id };
  }

  // --- 青龙偃月刀追杀 ---
  if (request.reason === 'sha' && request.context?.cardName === 'qinglong_yanyuedao') {
    const target = request.context?.targetPlayerId
      ? state.playerMap.get(request.context.targetPlayerId)
      : undefined;
    const hittablePhysical = validCards.filter(
      (c) =>
        !target ||
        !willShaBeNullifiedByArmor(
          state,
          player,
          target,
          getSuitColor(c.suit),
          c.element
        )
    );
    if (hittablePhysical.length > 0) {
      const sorted = sortByLowestRetention(state, mode, player, hittablePhysical);
      return { cardId: sorted[0].id };
    }
    // Check cheap ViewAs 杀 (武圣 / 龙胆 / 龙魂 diamond)
    for (const skillOpt of request.usableViewAsSkills) {
      if (skillOpt.skillId === 'zhangba_shemao' && (!target || target.hp > 1)) {
        continue;
      }
      const res = pickResponseViewAsOption(state, mode, player, skillOpt, request);
      if (res) return res;
    }
    return request.cancellable ? { cancelled: true } : null;
  }

  return null;
}

/**
 * Smart selector for ViewAs skills during `use_or_play_card` responses
 * (神赵云 龙魂, SP赵云 龙胆, 界关羽 武圣, 丈八蛇矛).
 */
export function pickResponseViewAsOption(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  skillOpt: UsableSkillOption,
  request: UseOrPlayCardRequest
): {
  skillId: string;
  selectedCardIds: string[];
  viewAsCardName?: UsableSkillOption['viewAsCardName'];
} | null {
  const validCards = getValidCardsForOption(player, skillOpt);
  if (validCards.length < skillOpt.minCards) return null;

  // --- 神赵云 龙魂 ---
  if (skillOpt.skillId === 'longhun') {
    const bySuit = groupCardsBySuit(validCards);
    for (const [, suitCards] of bySuit.entries()) {
      if (suitCards.length < skillOpt.minCards) continue;
      const sorted = sortByLowestRetention(state, mode, player, suitCards);

      let desiredCount = 1;
      if (request.reason === 'peach_save') {
        const victim = request.context?.targetPlayerId
          ? state.playerMap.get(request.context.targetPlayerId)
          : player;
        const needed = victim ? Math.max(1, 1 - victim.hp) : 1;
        desiredCount = needed >= 2 && sorted.length >= 2 ? 2 : 1;
      } else if (request.reason === 'shan' || request.reason === 'nullification') {
        // 2-card 龙魂 闪/无懈 discards 1 card from current active turn player!
        const activePlayer = state.playerMap.get(state.turn.activePlayerId);
        const activeIsEnemyWithCards =
          activePlayer &&
          mode.getRelation(state, player.playerId, activePlayer.playerId) === 'enemy' &&
          activePlayer.hand.length + getPlayerEquipCount(activePlayer) > 0;
        const canAffordTwo =
          sorted.length >= 2 &&
          player.hand.length >= 3 &&
          scoreCardRetention(state, mode, player, sorted[1]) < 95;
        desiredCount = activeIsEnemyWithCards && canAffordTwo ? 2 : 1;
      }

      const count = Math.max(
        skillOpt.minCards,
        Math.min(skillOpt.maxCards, desiredCount, sorted.length)
      );
      return {
        skillId: skillOpt.skillId,
        selectedCardIds: sorted.slice(0, count).map((c) => c.id),
        viewAsCardName: skillOpt.viewAsCardName,
      };
    }
    return null;
  }

  // --- SP赵云 龙胆 / 界关羽 武圣 / 丈八蛇矛 ---
  if (skillOpt.sameSuitRequired) {
    const bySuit = groupCardsBySuit(validCards);
    let bestGroup: CardInstance[] | null = null;
    let bestCost = Number.POSITIVE_INFINITY;
    for (const suitCards of bySuit.values()) {
      if (suitCards.length < skillOpt.minCards) continue;
      const sorted = sortByLowestRetention(state, mode, player, suitCards);
      const picked = sorted.slice(0, skillOpt.minCards);
      const cost = picked.reduce(
        (s, c) => s + scoreCardRetention(state, mode, player, c),
        0
      );
      if (cost < bestCost) {
        bestCost = cost;
        bestGroup = picked;
      }
    }
    if (!bestGroup) return null;
    return {
      skillId: skillOpt.skillId,
      selectedCardIds: bestGroup.map((c) => c.id),
      viewAsCardName: skillOpt.viewAsCardName,
    };
  }

  const sorted = sortByLowestRetention(state, mode, player, validCards);
  // Don't burn 桃 via 武圣/丈八 for a non-lethal 1-damage response when healthy
  const filtered =
    player.hp >= 2 && request.reason !== 'peach_save'
      ? sorted.filter((c) => c.name !== 'tao')
      : sorted;
  const pool = filtered.length >= skillOpt.minCards ? filtered : sorted;

  // For 丈八蛇矛 in response: don't burn 2 precious cards when HP >= 3 for 1 damage
  if (skillOpt.skillId === 'zhangba_shemao' && player.hp >= 3 && request.cancellable) {
    const cost2 =
      scoreCardRetention(state, mode, player, pool[0]) +
      scoreCardRetention(state, mode, player, pool[1]);
    if (cost2 >= 185) return null;
  }

  return {
    skillId: skillOpt.skillId,
    selectedCardIds: pool.slice(0, skillOpt.minCards).map((c) => c.id),
    viewAsCardName: skillOpt.viewAsCardName,
  };
}

// ============================================================================
// 5. Skill-Specific `choose_cards` Heuristics (成略 / 义绝 / 遗计)
// ============================================================================

export function handleSkillChooseCards(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  request: ChooseCardsRequest
): { selectedCardIds: string[]; cancelled?: boolean } | null {
  const prompt = request.promptText;
  const validCards: CardInstance[] = [];
  for (const id of request.validCardIds) {
    const found = findCardOnPlayer(player, id);
    if (found) validCards.push(found.card);
  }
  if (validCards.length < request.minCount) return null;

  // --- 许攸 成略 discard: discard suit(s) that match remaining 杀/tricks in hand! ---
  if (prompt.includes('成略')) {
    const count = request.minCount;
    const suitSynergy = new Map<Suit, number>();
    for (const c of player.hand) {
      let syn = 0;
      if (c.name === 'sha') syn = 45;
      else if (c.name === 'shunshou_qianyang' || c.name === 'bingliang_cunduan') syn = 25;
      else syn = 6;
      suitSynergy.set(c.suit, (suitSynergy.get(c.suit) ?? 0) + syn);
    }

    const scored = validCards.map((c) => {
      // Synergy from OTHER cards of the same suit remaining in hand
      const selfWeight = c.name === 'sha' ? 45 : 6;
      const otherSuitValue = Math.max(0, (suitSynergy.get(c.suit) ?? 0) - selfWeight);
      const keep = scoreCardRetention(state, mode, player, c);
      // Higher discardScore = better card to discard
      return { card: c, discardScore: otherSuitValue - keep };
    });

    scored.sort((a, b) => b.discardScore - a.discardScore);
    return {
      selectedCardIds: scored.slice(0, count).map((s) => s.card.id),
    };
  }

  // --- 界郭嘉 遗计 distribute cards: NEVER give cards to enemies in 1v1! ---
  if (request.reason === 'give_cards' || prompt.includes('遗计')) {
    const allies = getAllies(state, mode, player.playerId);
    if (allies.length === 0 && request.cancellable) {
      return { selectedCardIds: [], cancelled: true };
    }
  }

  // --- 界关羽 义绝 target show_card: show cheap red card to avoid hand-lock! ---
  if (request.reason === 'show_card' && prompt.includes('义绝')) {
    const reds = sortByLowestRetention(
      state,
      mode,
      player,
      validCards.filter((c) => getSuitColor(c.suit) === 'red')
    );
    const blacks = sortByLowestRetention(
      state,
      mode,
      player,
      validCards.filter((c) => getSuitColor(c.suit) === 'black')
    );
    const cheapRed = reds.find((c) => c.name !== 'tao' && c.name !== 'wuzhong_shengyou');
    if (cheapRed) {
      return { selectedCardIds: [cheapRed.id] };
    }
    if (blacks.length > 0) {
      return { selectedCardIds: [blacks[0].id] };
    }
    if (reds.length > 0) {
      return { selectedCardIds: [reds[0].id] };
    }
  }

  return null;
}

// ============================================================================
// 6. Skill-Specific `choose_target` Heuristics (突袭 / 劫营 / 遗计 / 借刀)
// ============================================================================

export function handleSkillChooseTarget(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  request: ChooseTargetRequest
): { targetIds: string[]; cancelled?: boolean } | null {
  const reason = request.reason.toLowerCase();
  const enemies = request.validTargetIds
    .map((id) => state.playerMap.get(id))
    .filter(
      (p): p is PlayerState =>
        Boolean(p) &&
        mode.getRelation(state, player.playerId, p!.playerId) === 'enemy'
    );
  const allies = request.validTargetIds
    .map((id) => state.playerMap.get(id))
    .filter(
      (p): p is PlayerState =>
        Boolean(p) &&
        mode.getRelation(state, player.playerId, p!.playerId) === 'ally'
    );

  // --- 界张辽 突袭: steal from as many enemies with hand cards as allowed! ---
  if (reason.includes('tuxi')) {
    const enemiesWithHand = enemies
      .filter((e) => e.hand.length > 0)
      .sort((a, b) => {
        // Prioritize enemies with low hand (strip last 闪) or high threat
        const sa = scoreEnemyThreat(state, a) + (a.hand.length <= 2 ? 25 : 0);
        const sb = scoreEnemyThreat(state, b) + (b.hand.length <= 2 ? 25 : 0);
        return sb - sa;
      });
    if (enemiesWithHand.length >= request.minTargets) {
      return {
        targetIds: enemiesWithHand
          .slice(0, Math.min(request.maxTargets, enemiesWithHand.length))
          .map((e) => e.playerId),
      };
    }
    return request.cancellable ? { targetIds: [], cancelled: true } : null;
  }

  // --- 神甘宁 劫营 target transfer ---
  if (reason.includes('jieying')) {
    const hasDefense =
      player.hand.some((c) => c.name === 'shan' || c.name === 'tao' || c.name === 'jiu') ||
      Boolean(player.equips.armor);
    if (player.hp <= 1 && !hasDefense && request.cancellable) {
      const anyLebu = enemies.some((e) =>
        e.judgeZone.some((j) => j.asName === 'lebu_sishu')
      );
      if (!anyLebu) return { targetIds: [], cancelled: true };
    }
    if (enemies.length >= request.minTargets) {
      enemies.sort((a, b) => {
        const sa =
          a.hand.length * 14 +
          (a.judgeZone.some((j) => j.asName === 'lebu_sishu') ? 60 : 0) +
          scoreEnemyThreat(state, a);
        const sb =
          b.hand.length * 14 +
          (b.judgeZone.some((j) => j.asName === 'lebu_sishu') ? 60 : 0) +
          scoreEnemyThreat(state, b);
        return sb - sa;
      });
      return {
        targetIds: enemies.slice(0, request.minTargets).map((e) => e.playerId),
      };
    }
    return request.cancellable ? { targetIds: [], cancelled: true } : null;
  }

  // --- 界郭嘉 遗计 distribute target: ONLY pick allies; cancel if only enemies! ---
  if (reason.includes('yiji')) {
    if (allies.length >= request.minTargets) {
      allies.sort((a, b) => a.hp - b.hp || a.hand.length - b.hand.length);
      return {
        targetIds: allies.slice(0, request.minTargets).map((a) => a.playerId),
      };
    }
    return request.cancellable ? { targetIds: [], cancelled: true } : null;
  }

  // --- 借刀杀人 slash target: ALWAYS pick enemy over ally/self ---
  if (reason === 'jiedao_slash_target') {
    if (enemies.length >= request.minTargets) {
      enemies.sort((a, b) => scoreEnemyThreat(state, b) - scoreEnemyThreat(state, a));
      return {
        targetIds: enemies.slice(0, request.minTargets).map((e) => e.playerId),
      };
    }
  }

  return null;
}
