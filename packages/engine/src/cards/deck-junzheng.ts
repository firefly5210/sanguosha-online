import {
  CARD_DEFS,
  type CardInstance,
  type CardName,
  type DamageElement,
  type Rank,
  type Suit,
} from '@sgs/shared';

export interface CardBlueprint {
  name: CardName;
  suit: Suit;
  rank: Rank;
  element?: DamageElement;
}

/**
 * Complete authentic 160-card Sanguosha Standard (104) + EX (4) + Junzheng (52) deck.
 */
export const JUNZHENG_DECK_BLUEPRINTS: readonly CardBlueprint[] = [
  // ==========================================================================
  // STANDARD + EX (108 cards)
  // ==========================================================================

  // Normal 杀 (30)
  { name: 'sha', suit: 'spade', rank: 7, element: 'normal' },
  { name: 'sha', suit: 'spade', rank: 8, element: 'normal' },
  { name: 'sha', suit: 'spade', rank: 8, element: 'normal' },
  { name: 'sha', suit: 'spade', rank: 9, element: 'normal' },
  { name: 'sha', suit: 'spade', rank: 9, element: 'normal' },
  { name: 'sha', suit: 'spade', rank: 10, element: 'normal' },
  { name: 'sha', suit: 'spade', rank: 10, element: 'normal' },
  { name: 'sha', suit: 'heart', rank: 10, element: 'normal' },
  { name: 'sha', suit: 'heart', rank: 10, element: 'normal' },
  { name: 'sha', suit: 'heart', rank: 11, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 2, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 3, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 4, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 5, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 6, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 7, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 8, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 8, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 9, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 9, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 10, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 10, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 11, element: 'normal' },
  { name: 'sha', suit: 'club', rank: 11, element: 'normal' },
  { name: 'sha', suit: 'diamond', rank: 6, element: 'normal' },
  { name: 'sha', suit: 'diamond', rank: 7, element: 'normal' },
  { name: 'sha', suit: 'diamond', rank: 8, element: 'normal' },
  { name: 'sha', suit: 'diamond', rank: 9, element: 'normal' },
  { name: 'sha', suit: 'diamond', rank: 10, element: 'normal' },
  { name: 'sha', suit: 'diamond', rank: 13, element: 'normal' },

  // Standard 闪 (15)
  { name: 'shan', suit: 'heart', rank: 2 },
  { name: 'shan', suit: 'heart', rank: 2 },
  { name: 'shan', suit: 'heart', rank: 13 },
  { name: 'shan', suit: 'diamond', rank: 2 },
  { name: 'shan', suit: 'diamond', rank: 2 },
  { name: 'shan', suit: 'diamond', rank: 3 },
  { name: 'shan', suit: 'diamond', rank: 4 },
  { name: 'shan', suit: 'diamond', rank: 5 },
  { name: 'shan', suit: 'diamond', rank: 6 },
  { name: 'shan', suit: 'diamond', rank: 7 },
  { name: 'shan', suit: 'diamond', rank: 8 },
  { name: 'shan', suit: 'diamond', rank: 9 },
  { name: 'shan', suit: 'diamond', rank: 10 },
  { name: 'shan', suit: 'diamond', rank: 11 },
  { name: 'shan', suit: 'diamond', rank: 11 },

  // Standard 桃 (8)
  { name: 'tao', suit: 'heart', rank: 3 },
  { name: 'tao', suit: 'heart', rank: 4 },
  { name: 'tao', suit: 'heart', rank: 6 },
  { name: 'tao', suit: 'heart', rank: 7 },
  { name: 'tao', suit: 'heart', rank: 8 },
  { name: 'tao', suit: 'heart', rank: 9 },
  { name: 'tao', suit: 'heart', rank: 12 },
  { name: 'tao', suit: 'diamond', rank: 12 },

  // Standard + EX Normal Tricks (31)
  // 过河拆桥 (6)
  { name: 'guohe_chaiqiao', suit: 'spade', rank: 3 },
  { name: 'guohe_chaiqiao', suit: 'spade', rank: 4 },
  { name: 'guohe_chaiqiao', suit: 'spade', rank: 12 },
  { name: 'guohe_chaiqiao', suit: 'heart', rank: 12 },
  { name: 'guohe_chaiqiao', suit: 'club', rank: 3 },
  { name: 'guohe_chaiqiao', suit: 'club', rank: 4 },

  // 顺手牵羊 (5)
  { name: 'shunshou_qianyang', suit: 'spade', rank: 3 },
  { name: 'shunshou_qianyang', suit: 'spade', rank: 4 },
  { name: 'shunshou_qianyang', suit: 'spade', rank: 11 },
  { name: 'shunshou_qianyang', suit: 'diamond', rank: 3 },
  { name: 'shunshou_qianyang', suit: 'diamond', rank: 4 },

  // 无中生有 (4)
  { name: 'wuzhong_shengyou', suit: 'heart', rank: 7 },
  { name: 'wuzhong_shengyou', suit: 'heart', rank: 8 },
  { name: 'wuzhong_shengyou', suit: 'heart', rank: 9 },
  { name: 'wuzhong_shengyou', suit: 'heart', rank: 11 },

  // 决斗 (3)
  { name: 'juedou', suit: 'spade', rank: 1 },
  { name: 'juedou', suit: 'club', rank: 1 },
  { name: 'juedou', suit: 'diamond', rank: 1 },

  // 借刀杀人 (2)
  { name: 'jiedao_sharen', suit: 'club', rank: 12 },
  { name: 'jiedao_sharen', suit: 'club', rank: 13 },

  // 南蛮入侵 (3)
  { name: 'nanman_ruqin', suit: 'spade', rank: 7 },
  { name: 'nanman_ruqin', suit: 'spade', rank: 13 },
  { name: 'nanman_ruqin', suit: 'club', rank: 7 },

  // 万箭齐发 (1)
  { name: 'wanjian_qifa', suit: 'heart', rank: 1 },

  // 桃园结义 (1)
  { name: 'taoyuan_jieyi', suit: 'heart', rank: 1 },

  // 五谷丰登 (2)
  { name: 'wugu_fengdeng', suit: 'heart', rank: 3 },
  { name: 'wugu_fengdeng', suit: 'heart', rank: 4 },

  // Standard + EX 无懈可击 (4)
  { name: 'wuxie_keji', suit: 'spade', rank: 11 },
  { name: 'wuxie_keji', suit: 'club', rank: 12 },
  { name: 'wuxie_keji', suit: 'club', rank: 13 },
  { name: 'wuxie_keji', suit: 'diamond', rank: 12 }, // EX

  // Standard + EX Delayed Tricks (5)
  { name: 'lebu_sishu', suit: 'spade', rank: 6 },
  { name: 'lebu_sishu', suit: 'heart', rank: 6 },
  { name: 'lebu_sishu', suit: 'club', rank: 6 },
  { name: 'shandian', suit: 'spade', rank: 1 },
  { name: 'shandian', suit: 'heart', rank: 12 }, // EX

  // Standard + EX Weapons (10)
  { name: 'zhuge_liannu', suit: 'club', rank: 1 },
  { name: 'zhuge_liannu', suit: 'diamond', rank: 1 },
  { name: 'cixiong_shuanggujian', suit: 'spade', rank: 2 },
  { name: 'qinggang_jian', suit: 'spade', rank: 6 },
  { name: 'qinglong_yanyuedao', suit: 'spade', rank: 5 },
  { name: 'zhangba_shemao', suit: 'spade', rank: 12 },
  { name: 'guanshi_fu', suit: 'diamond', rank: 5 },
  { name: 'fangtian_huaji', suit: 'diamond', rank: 12 },
  { name: 'qilin_gong', suit: 'heart', rank: 5 },
  { name: 'hanbing_jian', suit: 'spade', rank: 2 }, // EX

  // Standard + EX Armors (3)
  { name: 'bagua_zhen', suit: 'spade', rank: 2 },
  { name: 'bagua_zhen', suit: 'club', rank: 2 },
  { name: 'renwang_dun', suit: 'club', rank: 2 }, // EX

  // Standard Horses (6)
  { name: 'jueying', suit: 'spade', rank: 5 },
  { name: 'dilu', suit: 'club', rank: 5 },
  { name: 'zhuahuang_feidian', suit: 'heart', rank: 13 },
  { name: 'chitu', suit: 'heart', rank: 5 },
  { name: 'dawan', suit: 'spade', rank: 13 },
  { name: 'zixing', suit: 'diamond', rank: 13 },

  // ==========================================================================
  // JUNZHENG EXPANSION (52 cards)
  // ==========================================================================

  // 火杀 (5)
  { name: 'sha', suit: 'heart', rank: 4, element: 'fire' },
  { name: 'sha', suit: 'heart', rank: 7, element: 'fire' },
  { name: 'sha', suit: 'heart', rank: 10, element: 'fire' },
  { name: 'sha', suit: 'diamond', rank: 4, element: 'fire' },
  { name: 'sha', suit: 'diamond', rank: 5, element: 'fire' },

  // 雷杀 (9)
  { name: 'sha', suit: 'spade', rank: 4, element: 'thunder' },
  { name: 'sha', suit: 'spade', rank: 5, element: 'thunder' },
  { name: 'sha', suit: 'spade', rank: 6, element: 'thunder' },
  { name: 'sha', suit: 'spade', rank: 7, element: 'thunder' },
  { name: 'sha', suit: 'spade', rank: 8, element: 'thunder' },
  { name: 'sha', suit: 'club', rank: 5, element: 'thunder' },
  { name: 'sha', suit: 'club', rank: 6, element: 'thunder' },
  { name: 'sha', suit: 'club', rank: 7, element: 'thunder' },
  { name: 'sha', suit: 'club', rank: 8, element: 'thunder' },

  // Junzheng 闪 (9)
  { name: 'shan', suit: 'heart', rank: 8 },
  { name: 'shan', suit: 'heart', rank: 9 },
  { name: 'shan', suit: 'heart', rank: 11 },
  { name: 'shan', suit: 'heart', rank: 12 },
  { name: 'shan', suit: 'diamond', rank: 6 },
  { name: 'shan', suit: 'diamond', rank: 7 },
  { name: 'shan', suit: 'diamond', rank: 8 },
  { name: 'shan', suit: 'diamond', rank: 10 },
  { name: 'shan', suit: 'diamond', rank: 11 },

  // Junzheng 桃 (4)
  { name: 'tao', suit: 'heart', rank: 5 },
  { name: 'tao', suit: 'heart', rank: 6 },
  { name: 'tao', suit: 'diamond', rank: 2 },
  { name: 'tao', suit: 'diamond', rank: 3 },

  // 酒 (5)
  { name: 'jiu', suit: 'spade', rank: 3 },
  { name: 'jiu', suit: 'spade', rank: 9 },
  { name: 'jiu', suit: 'club', rank: 3 },
  { name: 'jiu', suit: 'club', rank: 9 },
  { name: 'jiu', suit: 'diamond', rank: 9 },

  // 火攻 (3)
  { name: 'huogong', suit: 'heart', rank: 2 },
  { name: 'huogong', suit: 'heart', rank: 3 },
  { name: 'huogong', suit: 'diamond', rank: 12 },

  // 铁索连环 (6)
  { name: 'tiesuo_lianhuan', suit: 'spade', rank: 11 },
  { name: 'tiesuo_lianhuan', suit: 'spade', rank: 12 },
  { name: 'tiesuo_lianhuan', suit: 'club', rank: 10 },
  { name: 'tiesuo_lianhuan', suit: 'club', rank: 11 },
  { name: 'tiesuo_lianhuan', suit: 'club', rank: 12 },
  { name: 'tiesuo_lianhuan', suit: 'club', rank: 13 },

  // Junzheng 无懈可击 (3)
  { name: 'wuxie_keji', suit: 'spade', rank: 13 },
  { name: 'wuxie_keji', suit: 'heart', rank: 1 },
  { name: 'wuxie_keji', suit: 'heart', rank: 13 },

  // 兵粮寸断 (2)
  { name: 'bingliang_cunduan', suit: 'spade', rank: 10 },
  { name: 'bingliang_cunduan', suit: 'club', rank: 4 },

  // Junzheng Weapons (2)
  { name: 'guding_dao', suit: 'spade', rank: 1 },
  { name: 'zhuque_yushan', suit: 'diamond', rank: 1 },

  // Junzheng Armors (3)
  { name: 'tengjia', suit: 'spade', rank: 2 },
  { name: 'tengjia', suit: 'club', rank: 2 },
  { name: 'baiyin_shizi', suit: 'club', rank: 1 },

  // Junzheng +1 Horse (1)
  { name: 'hualiu', suit: 'diamond', rank: 13 },
];

export function createCardInstance(
  blueprint: CardBlueprint,
  id: string
): CardInstance {
  const def = CARD_DEFS[blueprint.name];
  return {
    id,
    name: blueprint.name,
    suit: blueprint.suit,
    rank: blueprint.rank,
    category: def.category,
    subType: def.subType,
    ...(blueprint.element ? { element: blueprint.element } : {}),
  };
}

/** Creates a fresh 160-card Junzheng deck with unique deterministic card IDs. */
export function createJunzhengDeck(): CardInstance[] {
  return JUNZHENG_DECK_BLUEPRINTS.map((bp, idx) =>
    createCardInstance(bp, `card_${idx + 1}`)
  );
}
