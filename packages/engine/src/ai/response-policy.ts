import {
  getSuitColor,
  type CardInstance,
  type CardPickerItem,
  type CardPickerRequest,
  type CardPickerResponse,
  type ChooseCardsRequest,
  type ChooseCardsResponse,
  type ChooseGeneralRequest,
  type ChooseGeneralResponse,
  type ChooseOptionRequest,
  type ChooseOptionResponse,
  type ChooseTargetRequest,
  type ChooseTargetResponse,
  type GeneralId,
  type MulliganRequest,
  type MulliganResponse,
  type Suit,
  type UseOrPlayCardRequest,
  type UseOrPlayCardResponse,
} from '@sgs/shared';
import {
  findCardOnPlayer,
  nextRandom,
  type GameState,
  type PlayerState,
} from '../core/GameState.js';
import type { GameModePlugin } from '../modes/types.js';
import {
  getAllies,
  getEnemies,
  isMaixueGeneral,
  scoreCardPickupValue,
  scoreCardRetention,
  scoreEnemyThreat,
  scoreEquipValue,
} from './card-evaluator.js';
import {
  handleSkillCardPicker,
  handleSkillChooseCards,
  handleSkillChooseOption,
  handleSkillChooseTarget,
  handleSkillUseOrPlayCard,
  pickResponseViewAsOption,
} from './skill-heuristics.js';

// ============================================================================
// 1v1 General Strength Ratings (with randomized jitter for replay variety)
// ============================================================================

const GENERAL_TIER_SCORE: Record<GeneralId, number> = {
  // Star 6 (high burst / card engines)
  shen_ganning: 96,
  xuyou: 95,
  jie_xusheng: 95,
  mou_huangzhong: 94,
  liuzan: 93,
  shen_zhaoyun: 92,
  // Classic 12
  jie_sunquan: 93,
  jie_huanggai: 91,
  jie_machao: 89,
  jie_guanyu: 88,
  sp_zhaoyun: 87,
  jie_zhouyu: 86,
  jie_lvbu: 85,
  jie_zhangliao: 85,
  jie_caocao: 84,
  jie_guojia: 83,
  jie_simayi: 82,
  jie_sunshangxiang: 82,
  blank: 10,
};

const BENEFICIAL_TRICKS = new Set([
  'wuzhong_shengyou',
  'taoyuan_jieyi',
  'wugu_fengdeng',
]);

// ============================================================================
// 1. `use_or_play_card` Policy (闪 / 杀 / 濒死求桃酒 / 无懈 / 鬼才 / 火攻 / 铁骑)
// ============================================================================

function countTotalResponsesAvailable(
  player: PlayerState,
  request: UseOrPlayCardRequest
): number {
  let count = request.validCardIds.length;
  for (const skillOpt of request.usableViewAsSkills) {
    if (skillOpt.minCards <= 0) continue;
    // Estimate non-overlapping uses from cards not already in validCardIds
    const extraCards = skillOpt.validCardIds.filter(
      (id) => !request.validCardIds.includes(id)
    );
    count += Math.floor(extraCards.length / skillOpt.minCards);
  }
  return count;
}

export function handleUseOrPlayCardResponse(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  request: UseOrPlayCardRequest
): UseOrPlayCardResponse {
  // 0. Skill-specific response overrides (鬼才 / 铁骑 / 火攻 / 青龙偃月刀)
  const skillDecision = handleSkillUseOrPlayCard(state, mode, player, request);
  if (skillDecision) {
    return {
      kind: 'use_or_play_card',
      requestId: request.requestId,
      ...skillDecision,
    };
  }

  const validPhysical: CardInstance[] = [];
  for (const id of request.validCardIds) {
    const found = findCardOnPlayer(player, id);
    if (found) validPhysical.push(found.card);
  }
  validPhysical.sort(
    (a, b) =>
      scoreCardRetention(state, mode, player, a) -
      scoreCardRetention(state, mode, player, b)
  );

  // 1. Dying rescue (`peach_save`): ALWAYS save self/ally, NEVER save enemy!
  if (request.reason === 'peach_save') {
    const victimId = request.context?.targetPlayerId ?? player.playerId;
    const rel = mode.getRelation(state, player.playerId, victimId);
    if (rel === 'enemy') {
      return {
        kind: 'use_or_play_card',
        requestId: request.requestId,
        cancelled: true,
      };
    }

    // When saving self and holding both 酒 and 桃, prefer 酒 first (酒 can only save self)
    if (victimId === player.playerId) {
      const jiu = validPhysical.find((c) => c.name === 'jiu');
      if (jiu) {
        return {
          kind: 'use_or_play_card',
          requestId: request.requestId,
          cardId: jiu.id,
        };
      }
    }

    const tao = validPhysical.find((c) => c.name === 'tao');
    if (tao) {
      return {
        kind: 'use_or_play_card',
        requestId: request.requestId,
        cardId: tao.id,
      };
    }

    // Try ViewAs rescue (e.g. 神赵云 龙魂 红桃桃)
    for (const skillOpt of request.usableViewAsSkills) {
      const chosen = pickResponseViewAsOption(state, mode, player, skillOpt, request);
      if (chosen) {
        return {
          kind: 'use_or_play_card',
          requestId: request.requestId,
          ...chosen,
        };
      }
    }

    return {
      kind: 'use_or_play_card',
      requestId: request.requestId,
      cancelled: true,
    };
  }

  // 2. Nullification (`nullification`): smart trick evaluation
  if (request.reason === 'nullification') {
    const shouldNullify = evaluateShouldNullify(state, mode, player, request);
    if (!shouldNullify && request.cancellable) {
      return {
        kind: 'use_or_play_card',
        requestId: request.requestId,
        cancelled: true,
      };
    }

    // Prefer physical 无懈可击 first
    if (validPhysical.length > 0) {
      return {
        kind: 'use_or_play_card',
        requestId: request.requestId,
        cardId: validPhysical[0].id,
      };
    }

    for (const skillOpt of request.usableViewAsSkills) {
      const chosen = pickResponseViewAsOption(state, mode, player, skillOpt, request);
      if (chosen) {
        return {
          kind: 'use_or_play_card',
          requestId: request.requestId,
          ...chosen,
        };
      }
    }

    return {
      kind: 'use_or_play_card',
      requestId: request.requestId,
      cancelled: true,
    };
  }

  // 3. Dodge (`shan`) response
  if (request.reason === 'shan') {
    const needed = request.context?.needCount ?? 1;
    // Against 界吕布 无双 (need 2 闪): don't waste 1 闪 if we don't have 2 total!
    if (needed > 1 && countTotalResponsesAvailable(player, request) < needed) {
      return {
        kind: 'use_or_play_card',
        requestId: request.requestId,
        cancelled: true,
      };
    }

    const attacker = request.context?.sourcePlayerId
      ? state.playerMap.get(request.context.sourcePlayerId)
      : undefined;
    const incomingDangerous =
      Boolean(attacker?.drunk) ||
      attacker?.generalId === 'jie_xusheng' ||
      attacker?.generalId === 'mou_huangzhong' ||
      attacker?.generalId === 'shen_zhaoyun' ||
      (request.context?.damageAmount ?? 1) >= 2 ||
      player.hp <= 2;

    // 卖血 generals (界郭嘉/界曹操) at high HP facing a single plain non-dangerous hit may intentionally tank it
    if (
      request.cancellable &&
      !incomingDangerous &&
      player.hp >= 3 &&
      validPhysical.length <= 1 &&
      (player.generalId === 'jie_guojia' ||
        (player.generalId === 'jie_caocao' &&
          request.context?.cardName === 'wanjian_qifa'))
    ) {
      return {
        kind: 'use_or_play_card',
        requestId: request.requestId,
        cancelled: true,
      };
    }

    // SP赵云: if attacker is enemy with hand cards & we have 杀, 龙胆 triggers 冲阵 steal!
    if (
      player.generalId === 'sp_zhaoyun' &&
      attacker &&
      mode.getRelation(state, player.playerId, attacker.playerId) === 'enemy' &&
      attacker.hand.length > 0
    ) {
      const longdanOpt = request.usableViewAsSkills.find(
        (s) => s.skillId === 'longdan'
      );
      if (longdanOpt) {
        const chosen = pickResponseViewAsOption(
          state,
          mode,
          player,
          longdanOpt,
          request
        );
        if (chosen) {
          return {
            kind: 'use_or_play_card',
            requestId: request.requestId,
            ...chosen,
          };
        }
      }
    }

    if (validPhysical.length > 0) {
      return {
        kind: 'use_or_play_card',
        requestId: request.requestId,
        cardId: validPhysical[0].id,
      };
    }

    for (const skillOpt of request.usableViewAsSkills) {
      const chosen = pickResponseViewAsOption(state, mode, player, skillOpt, request);
      if (chosen) {
        return {
          kind: 'use_or_play_card',
          requestId: request.requestId,
          ...chosen,
        };
      }
    }

    return {
      kind: 'use_or_play_card',
      requestId: request.requestId,
      cancelled: true,
    };
  }

  // 4. Slash (`sha`) response (南蛮入侵 / 决斗 / 借刀杀人)
  if (request.reason === 'sha') {
    const needed = request.context?.needCount ?? 1;

    // 借刀杀人: if forced to slash an ally, decline and hand over weapon instead
    if (request.context?.cardName === 'jiedao_sharen') {
      const slashTargetId = request.context.targetPlayerId;
      if (
        slashTargetId &&
        mode.getRelation(state, player.playerId, slashTargetId) === 'ally' &&
        request.cancellable
      ) {
        return {
          kind: 'use_or_play_card',
          requestId: request.requestId,
          cancelled: true,
        };
      }
    }

    // 决斗 vs 界吕布 无双: don't waste 1 杀 if we need 2 and only have 1!
    if (
      request.context?.cardName === 'juedou' &&
      needed > 1 &&
      countTotalResponsesAvailable(player, request) < needed
    ) {
      return {
        kind: 'use_or_play_card',
        requestId: request.requestId,
        cancelled: true,
      };
    }

    // 界曹操 at >= 3 HP on 南蛮入侵 with 0-1 precious 杀: can take 1 dmg to obtain 南蛮入侵 + draw 1!
    if (
      request.cancellable &&
      request.context?.cardName === 'nanman_ruqin' &&
      player.generalId === 'jie_caocao' &&
      player.hp >= 3 &&
      validPhysical.length === 0
    ) {
      return {
        kind: 'use_or_play_card',
        requestId: request.requestId,
        cancelled: true,
      };
    }

    if (validPhysical.length > 0) {
      return {
        kind: 'use_or_play_card',
        requestId: request.requestId,
        cardId: validPhysical[0].id,
      };
    }

    for (const skillOpt of request.usableViewAsSkills) {
      const chosen = pickResponseViewAsOption(state, mode, player, skillOpt, request);
      if (chosen) {
        return {
          kind: 'use_or_play_card',
          requestId: request.requestId,
          ...chosen,
        };
      }
    }

    return {
      kind: 'use_or_play_card',
      requestId: request.requestId,
      cancelled: true,
    };
  }

  // Generic fallback for any custom use_or_play_card prompt
  if (validPhysical.length > 0) {
    return {
      kind: 'use_or_play_card',
      requestId: request.requestId,
      cardId: validPhysical[0].id,
    };
  }
  for (const skillOpt of request.usableViewAsSkills) {
    const chosen = pickResponseViewAsOption(state, mode, player, skillOpt, request);
    if (chosen) {
      return {
        kind: 'use_or_play_card',
        requestId: request.requestId,
        ...chosen,
      };
    }
  }
  return {
    kind: 'use_or_play_card',
    requestId: request.requestId,
    cancelled: true,
  };
}

function evaluateShouldNullify(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  request: UseOrPlayCardRequest
): boolean {
  const trickName = request.context?.cardName;
  const sourceId = request.context?.sourcePlayerId;
  const targetId = request.context?.targetPlayerId;

  if (!trickName) return false;

  // Nested counter-nullification (`wuxie_keji` targeting another `wuxie_keji`)
  if (trickName === 'wuxie_keji') {
    if (!sourceId) return false;
    const sourceRel = mode.getRelation(state, player.playerId, sourceId);
    // NEVER counter-nullify our own or an ally's 无懈可击!
    if (sourceRel === 'self' || sourceRel === 'ally') return false;
    // Counter-nullify enemy's 无懈可击 if it's our turn (protecting our trick) or we have spare 无懈
    const wuxieCount = request.validCardIds.length;
    return (
      state.turn.activePlayerId === player.playerId ||
      wuxieCount >= 2 ||
      player.hp <= 2
    );
  }

  if (!targetId) return false;
  const targetRel = mode.getRelation(state, player.playerId, targetId);
  const target = state.playerMap.get(targetId);

  // Beneficial tricks: nullify ONLY when target is an ENEMY!
  if (BENEFICIAL_TRICKS.has(trickName)) {
    if (targetRel !== 'enemy') return false;
    if (trickName === 'wuzhong_shengyou') return true;
    if (trickName === 'taoyuan_jieyi' && target && target.hp <= 2) return true;
    return false;
  }

  // Harmful tricks: nullify ONLY when target is SELF or ALLY!
  if (targetRel === 'enemy') return false;

  switch (trickName) {
    case 'lebu_sishu':
      return Boolean(!target || target.hand.length >= 2 || target.hp >= 2);
    case 'bingliang_cunduan':
      return true;
    case 'shunshou_qianyang':
      return true;
    case 'guohe_chaiqiao':
      return Boolean(
        target &&
          (Boolean(target.equips.armor) ||
            Boolean(target.equips.plusHorse) ||
            target.equips.weapon?.name === 'zhuge_liannu' ||
            target.hand.length <= 2)
      );
    case 'juedou': {
      if (!target) return true;
      const hasSha =
        target.playerId === player.playerId &&
        player.hand.some((c) => c.name === 'sha');
      const sourceIsLvbu =
        sourceId && state.playerMap.get(sourceId)?.generalId === 'jie_lvbu';
      return !hasSha || Boolean(sourceIsLvbu) || target.hp <= 2;
    }
    case 'huogong':
      return Boolean(
        target &&
          (target.equips.armor?.name === 'tengjia' ||
            target.chained ||
            target.hp <= 2)
      );
    case 'nanman_ruqin': {
      if (!target) return false;
      if (target.playerId === player.playerId) {
        const hasSha = player.hand.some((c) => c.name === 'sha');
        return !hasSha && (player.hp <= 2 || !isMaixueGeneral(player));
      }
      return target.hp <= 1;
    }
    case 'wanjian_qifa': {
      if (!target) return false;
      if (target.playerId === player.playerId) {
        const hasShan = player.hand.some((c) => c.name === 'shan');
        return !hasShan && (player.hp <= 2 || !isMaixueGeneral(player));
      }
      return target.hp <= 1;
    }
    case 'jiedao_sharen':
      return Boolean(
        target &&
          (target.equips.weapon?.name === 'zhuge_liannu' ||
            target.equips.weapon?.name === 'qinggang_jian')
      );
    case 'shandian': {
      // Only 5% chance to hit unless 界司马懿 is an enemy who can 鬼才 it!
      const enemySimayi = getEnemies(state, mode, player.playerId).some(
        (e) => e.generalId === 'jie_simayi' && e.hand.length > 0
      );
      return Boolean(enemySimayi && target && target.hp <= 3);
    }
    default:
      return false;
  }
}

// ============================================================================
// 2. `choose_cards` Policy (Discard phase retention hierarchy & constraints)
// ============================================================================

export function handleChooseCardsResponse(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  request: ChooseCardsRequest
): ChooseCardsResponse {
  const skillDecision = handleSkillChooseCards(state, mode, player, request);
  if (skillDecision) {
    return {
      kind: 'choose_cards',
      requestId: request.requestId,
      ...skillDecision,
    };
  }

  const validCards: CardInstance[] = [];
  for (const id of request.validCardIds) {
    const found = findCardOnPlayer(player, id);
    if (found) validCards.push(found.card);
  }

  if (validCards.length < request.minCount) {
    return {
      kind: 'choose_cards',
      requestId: request.requestId,
      cancelled: request.cancellable ? true : undefined,
      selectedCardIds: [],
    };
  }

  // Sort ascending by retention score (discard lowest-value cards first)
  const sortedAsc = [...validCards].sort(
    (a, b) =>
      scoreCardRetention(state, mode, player, a) -
      scoreCardRetention(state, mode, player, b)
  );

  // For `show_card` (e.g. 火攻 target), prefer showing a black card against red-heavy generals (关羽/神赵云)
  if (request.reason === 'show_card') {
    const active = state.playerMap.get(state.turn.activePlayerId);
    if (
      active &&
      (active.generalId === 'jie_guanyu' || active.generalId === 'shen_zhaoyun')
    ) {
      const black = sortedAsc.find((c) => getSuitColor(c.suit) === 'black');
      if (black && request.minCount === 1) {
        return {
          kind: 'choose_cards',
          requestId: request.requestId,
          selectedCardIds: [black.id],
        };
      }
    }
  }

  // Respect sameSuitRequired
  if (request.sameSuitRequired) {
    const bySuit = new Map<Suit, CardInstance[]>();
    for (const c of sortedAsc) {
      const arr = bySuit.get(c.suit) ?? [];
      arr.push(c);
      bySuit.set(c.suit, arr);
    }
    let bestGroup: CardInstance[] | null = null;
    let bestCost = Number.POSITIVE_INFINITY;
    for (const arr of bySuit.values()) {
      if (arr.length < request.minCount) continue;
      const slice = arr.slice(0, request.minCount);
      const cost = slice.reduce(
        (s, c) => s + scoreCardRetention(state, mode, player, c),
        0
      );
      if (cost < bestCost) {
        bestCost = cost;
        bestGroup = slice;
      }
    }
    if (bestGroup) {
      return {
        kind: 'choose_cards',
        requestId: request.requestId,
        selectedCardIds: bestGroup.map((c) => c.id),
      };
    }
    return {
      kind: 'choose_cards',
      requestId: request.requestId,
      cancelled: request.cancellable ? true : undefined,
      selectedCardIds: [],
    };
  }

  // Respect distinctSuitsRequired
  if (request.distinctSuitsRequired) {
    const picked: CardInstance[] = [];
    const seen = new Set<Suit>();
    for (const c of sortedAsc) {
      if (seen.has(c.suit)) continue;
      seen.add(c.suit);
      picked.push(c);
      if (picked.length >= request.minCount) break;
    }
    if (picked.length >= request.minCount) {
      return {
        kind: 'choose_cards',
        requestId: request.requestId,
        selectedCardIds: picked.map((c) => c.id),
      };
    }
    return {
      kind: 'choose_cards',
      requestId: request.requestId,
      cancelled: request.cancellable ? true : undefined,
      selectedCardIds: [],
    };
  }

  return {
    kind: 'choose_cards',
    requestId: request.requestId,
    selectedCardIds: sortedAsc.slice(0, request.minCount).map((c) => c.id),
  };
}

// ============================================================================
// 3. `choose_target` Policy
// ============================================================================

export function handleChooseTargetResponse(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  request: ChooseTargetRequest
): ChooseTargetResponse {
  const skillDecision = handleSkillChooseTarget(state, mode, player, request);
  if (skillDecision) {
    return {
      kind: 'choose_target',
      requestId: request.requestId,
      ...skillDecision,
    };
  }

  const enemies = request.validTargetIds
    .map((id) => state.playerMap.get(id))
    .filter(
      (p): p is PlayerState =>
        Boolean(p) &&
        mode.getRelation(state, player.playerId, p!.playerId) === 'enemy'
    )
    .sort((a, b) => scoreEnemyThreat(state, b) - scoreEnemyThreat(state, a));

  if (enemies.length >= request.minTargets) {
    return {
      kind: 'choose_target',
      requestId: request.requestId,
      targetIds: enemies.slice(0, request.minTargets).map((e) => e.playerId),
    };
  }

  if (request.cancellable) {
    return {
      kind: 'choose_target',
      requestId: request.requestId,
      cancelled: true,
      targetIds: [],
    };
  }

  return {
    kind: 'choose_target',
    requestId: request.requestId,
    targetIds: request.validTargetIds.slice(0, request.minTargets),
  };
}

// ============================================================================
// 4. `choose_option` Policy
// ============================================================================

export function handleChooseOptionResponse(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  request: ChooseOptionRequest
): ChooseOptionResponse {
  const skillDecision = handleSkillChooseOption(state, mode, player, request);
  if (skillDecision) {
    return {
      kind: 'choose_option',
      requestId: request.requestId,
      ...skillDecision,
    };
  }

  const enabled = request.options.filter((o) => !o.disabled);
  const chosen = enabled[0] ?? request.options[0];
  return {
    kind: 'choose_option',
    requestId: request.requestId,
    optionId: chosen?.id ?? '',
  };
}

// ============================================================================
// 5. `card_picker` Policy (五谷丰登 / 过河拆桥 / 顺手牵羊 / 反馈 / 寒冰 / 破军 / 魄袭)
// ============================================================================

export function handleCardPickerResponse(
  state: GameState,
  mode: GameModePlugin,
  player: PlayerState,
  request: CardPickerRequest
): CardPickerResponse {
  const skillDecision = handleSkillCardPicker(state, mode, player, request);
  if (skillDecision) {
    return {
      kind: 'card_picker',
      requestId: request.requestId,
      ...skillDecision,
    };
  }

  // 五谷丰登: pick highest pickup value card!
  if (request.reason === 'wugu') {
    const scored: { item: CardPickerItem; score: number }[] = [];
    for (const sec of request.sections) {
      for (const item of sec.items) {
        if (item.disabled) continue;
        const val =
          item.faceUp && item.card
            ? scoreCardPickupValue(state, mode, player, item.card)
            : 40;
        scored.push({ item, score: val });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return {
      kind: 'card_picker',
      requestId: request.requestId,
      selectedPickIds: scored
        .slice(0, request.minSelect)
        .map((s) => s.item.pickId),
    };
  }

  // General cross-zone picker (拆 / 顺 / 反馈 / 寒冰 / 利驭 / custom)
  const isSnatch =
    request.reason === 'snatch' || request.reason === 'feedback';
  const hasFireDamage = player.hand.some(
    (c) =>
      (c.name === 'sha' && c.element === 'fire') ||
      c.name === 'huogong' ||
      (c.name === 'sha' && player.equips.weapon?.name === 'zhuque_yushan')
  );
  const hasBlackSha = player.hand.some(
    (c) => c.name === 'sha' && getSuitColor(c.suit) === 'black'
  );

  const scoredItems: { item: CardPickerItem; score: number }[] = [];

  for (const sec of request.sections) {
    const owner = sec.ownerPlayerId
      ? state.playerMap.get(sec.ownerPlayerId)
      : undefined;
    const rel = sec.ownerPlayerId
      ? mode.getRelation(state, player.playerId, sec.ownerPlayerId)
      : 'unknown';

    for (const item of sec.items) {
      if (item.disabled) continue;
      let score = 50;

      if (rel === 'self' || rel === 'ally') {
        if (sec.zone === 'judge') {
          score = 130; // Remove harmful 乐/兵/电 from self/ally!
        } else if (
          sec.zone === 'equip' &&
          item.card?.name === 'baiyin_shizi' &&
          owner &&
          owner.hp < owner.maxHp
        ) {
          score = 80; // Heal injured ally!
        } else {
          score = -180;
        }
      } else if (rel === 'enemy') {
        if (sec.zone === 'judge') {
          // NEVER strip our own 乐/兵 off an enemy!
          score = -220;
        } else if (sec.zone === 'equip' && item.faceUp && item.card) {
          const name = item.card.name;
          if (name === 'tengjia') {
            score = hasFireDamage ? 22 : 102;
          } else if (name === 'renwang_dun') {
            score = hasBlackSha ? 115 : 92;
          } else if (name === 'bagua_zhen') {
            score = 98;
          } else if (item.card.subType === 'plus_horse') {
            score = 94;
          } else if (name === 'zhuge_liannu') {
            score = 90;
          } else if (name === 'baiyin_shizi') {
            score = owner && owner.hp < owner.maxHp ? -35 : isSnatch ? 78 : 60;
          } else {
            score = Math.max(55, scoreEquipValue(state, mode, player, item.card) * 0.85);
          }

          // Don't feed 界孙尚香 枭姬 (+2 cards) unless she has 0 hand cards or lethal!
          if (owner?.generalId === 'jie_sunshangxiang' && owner.hand.length > 0) {
            score -= 65;
          }
        } else if (sec.zone === 'hand') {
          if (item.faceUp && item.card) {
            score = scoreCardRetention(state, mode, owner ?? player, item.card);
          } else {
            score = owner && owner.hand.length <= 2 ? 96 : 76;
          }
          // 界吕布 利驭 in 1v1: prefer hand card (no enemy draw!) over ordinary equip
          if (
            player.generalId === 'jie_lvbu' &&
            request.titleZh.includes('利驭') &&
            state.players.filter((p) => p.alive).length <= 2
          ) {
            score += 20;
          }
        }
      } else if (item.faceUp && item.card) {
        score = scoreCardPickupValue(state, mode, player, item.card);
      }

      scoredItems.push({ item, score });
    }
  }

  scoredItems.sort((a, b) => b.score - a.score);

  if (request.distinctSuits) {
    const picked: string[] = [];
    const seen = new Set<Suit>();
    for (const entry of scoredItems) {
      if (entry.item.faceUp && entry.item.card) {
        if (seen.has(entry.item.card.suit)) continue;
        seen.add(entry.item.card.suit);
      }
      picked.push(entry.item.pickId);
      if (picked.length >= request.minSelect) break;
    }
    if (picked.length < request.minSelect && request.cancellable) {
      return {
        kind: 'card_picker',
        requestId: request.requestId,
        cancelled: true,
        selectedPickIds: [],
      };
    }
    return {
      kind: 'card_picker',
      requestId: request.requestId,
      selectedPickIds: picked,
    };
  }

  return {
    kind: 'card_picker',
    requestId: request.requestId,
    selectedPickIds: scoredItems
      .slice(0, request.minSelect)
      .map((s) => s.item.pickId),
  };
}

// ============================================================================
// 6. `choose_general` Policy (Strong 1v1 ranking + seeded variety)
// ============================================================================

export function handleChooseGeneralResponse(
  state: GameState,
  request: ChooseGeneralRequest
): ChooseGeneralResponse {
  const taken = new Set(
    state.roomConfig.allowGeneralDuplicates
      ? []
      : (request.alreadyPickedByOthers ?? [])
  );
  const available = request.candidateGeneralIds.filter((id) => !taken.has(id));
  const pool =
    available.length > 0 ? available : [...request.candidateGeneralIds];
  const nonBlank = pool.filter((id) => id !== 'blank');
  const candidates = nonBlank.length > 0 ? nonBlank : pool;

  let bestId: GeneralId = candidates[0];
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const gid of candidates) {
    const base = GENERAL_TIER_SCORE[gid] ?? 80;
    // Seeded jitter keeps strong general bias while ensuring all 18 generals appear across matches!
    const score = base + nextRandom(state) * 34;
    if (score > bestScore) {
      bestScore = score;
      bestId = gid;
    }
  }

  return {
    kind: 'choose_general',
    requestId: request.requestId,
    generalId: bestId,
  };
}

// ============================================================================
// 7. `mulligan` Policy (Redraw weak opening hands, keep strong hands)
// ============================================================================

export function handleMulliganResponse(
  state: GameState,
  player: PlayerState,
  request: MulliganRequest
): MulliganResponse {
  if (request.remainingCount <= 0) {
    return {
      kind: 'mulligan',
      requestId: request.requestId,
      redraw: false,
    };
  }

  const hand = request.currentHand;
  let score = 0;
  let hasAttack = false;
  let hasDefense = false;
  let shaCount = 0;
  let shanCount = 0;
  let equipCount = 0;
  let redCount = 0;
  let blackCount = 0;
  const suitCounts = new Map<Suit, number>();

  for (const c of hand) {
    if (getSuitColor(c.suit) === 'red') redCount++;
    else blackCount++;
    suitCounts.set(c.suit, (suitCounts.get(c.suit) ?? 0) + 1);

    switch (c.name) {
      case 'tao':
        score += 36;
        hasDefense = true;
        break;
      case 'wuzhong_shengyou':
        score += 38;
        break;
      case 'lebu_sishu':
        score += 28;
        break;
      case 'shunshou_qianyang':
        score += 26;
        break;
      case 'bingliang_cunduan':
        score += 22;
        break;
      case 'guohe_chaiqiao':
        score += 18;
        break;
      case 'wuxie_keji':
        score += 18;
        hasDefense = true;
        break;
      case 'jiu':
        score += 20;
        hasDefense = true;
        break;
      case 'shan':
        shanCount++;
        hasDefense = true;
        score += shanCount <= 2 ? 16 : 6;
        break;
      case 'sha':
        shaCount++;
        hasAttack = true;
        score +=
          shaCount <= 2
            ? c.element === 'fire' || c.element === 'thunder'
              ? 18
              : 14
            : 5;
        break;
      case 'nanman_ruqin':
      case 'wanjian_qifa':
      case 'juedou':
      case 'huogong':
        hasAttack = true;
        score += 15;
        break;
      case 'bagua_zhen':
      case 'renwang_dun':
      case 'baiyin_shizi':
        equipCount++;
        hasDefense = true;
        score += 18;
        break;
      default:
        if (c.category === 'equip') {
          equipCount++;
          score += c.subType === 'plus_horse' ? 18 : 9;
        } else {
          score += 6;
        }
        break;
    }
  }

  // General synergies
  if (player.generalId === 'liuzan' && redCount > 0 && blackCount > 0) {
    score += 16;
  }
  if (player.generalId === 'shen_zhaoyun') {
    for (const cnt of suitCounts.values()) {
      if (cnt >= 2) score += 14;
    }
  }
  if (player.generalId === 'jie_sunshangxiang') {
    score += equipCount * 10;
  }
  if (player.generalId === 'jie_guanyu') {
    score += redCount * 6;
  }

  // Terrible opening hands (all equips, zero attack & zero defense)
  const allEquips = equipCount >= hand.length && player.generalId !== 'jie_sunshangxiang';
  const threshold = hand.length >= 5 ? 72 : 60;
  const shouldRedraw =
    allEquips || (!hasAttack && !hasDefense && score < threshold + 15) || score < threshold;

  void state;
  return {
    kind: 'mulligan',
    requestId: request.requestId,
    redraw: shouldRedraw,
  };
}
