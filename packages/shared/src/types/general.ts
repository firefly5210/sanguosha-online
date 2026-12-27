export type Kingdom = 'wei' | 'shu' | 'wu' | 'qun' | 'shen';

export type Gender = 'male' | 'female';

export type SkillType =
  | 'active'
  | 'trigger'
  | 'viewAs'
  | 'locked'
  | 'modifier'
  | 'limited';

export type GeneralGroup = 'star' | 'classic';

export const V1_GENERAL_IDS = [
  // Star group (6)
  'jie_xusheng',
  'mou_huangzhong',
  'shen_zhaoyun',
  'shen_ganning',
  'xuyou',
  'liuzan',
  // Classic Jie / SP group (12)
  'jie_sunquan',
  'jie_huanggai',
  'jie_machao',
  'sp_zhaoyun',
  'jie_caocao',
  'jie_zhangliao',
  'jie_guojia',
  'jie_simayi',
  'jie_lvbu',
  'jie_guanyu',
  'jie_zhouyu',
  'jie_sunshangxiang',
] as const;

export type V1GeneralId = (typeof V1_GENERAL_IDS)[number];

export type GeneralId = V1GeneralId | 'blank';

export interface SkillMeta {
  id: string;
  nameZh: string;
  type: SkillType;
  locked?: boolean;
  descriptionZh: string;
}

export interface GeneralMeta {
  id: GeneralId;
  nameZh: string;
  titleZh: string;
  kingdom: Kingdom;
  gender: Gender;
  maxHp: number;
  /** Starting HP if different from maxHp (e.g., 神甘宁 starts at 3/6). */
  initialHp?: number;
  group: GeneralGroup;
  skills: SkillMeta[];
  /** True only for the M1 test-only blank general. */
  isTestOnly?: boolean;
}

export const KINGDOM_NAME_ZH: Record<Kingdom, string> = {
  wei: '魏',
  shu: '蜀',
  wu: '吴',
  qun: '群',
  shen: '神',
};

export const ALL_GENERAL_METAS: readonly GeneralMeta[] = [
  // ========================
  // 高爆明星组（6 名）
  // ========================
  {
    id: 'jie_xusheng',
    nameZh: '界徐盛',
    titleZh: '江东的铁壁',
    kingdom: 'wu',
    gender: 'male',
    maxHp: 4,
    group: 'star',
    skills: [
      {
        id: 'pojun',
        nameZh: '破军',
        type: 'trigger',
        descriptionZh:
          '当你使用【杀】指定目标后，你可以扣置其至多X张牌（X为其体力值），回合结束时其获得这些牌；当你使用【杀】对目标造成伤害时，若其手牌数与装备区牌数均不大于你，此伤害+1。',
      },
    ],
  },
  {
    id: 'mou_huangzhong',
    nameZh: '谋黄忠',
    titleZh: '没金饮羽',
    kingdom: 'shu',
    gender: 'male',
    maxHp: 4,
    group: 'star',
    skills: [
      {
        id: 'liegong_mou',
        nameZh: '烈弓',
        type: 'trigger',
        descriptionZh:
          '若你未装备武器，你的【杀】只能当作普通【杀】使用或打出；你使用牌时或成为其他角色使用牌的目标后记录该牌花色（至多4种）；你使用【杀】指定唯一目标后可亮出牌堆顶X张牌（X为已记录花色数-1），每有1张与记录花色相同，此【杀】伤害+1，且目标不能使用记录花色的【闪】响应，结算后清空记录。',
      },
    ],
  },
  {
    id: 'shen_zhaoyun',
    nameZh: '神赵云',
    titleZh: '神威如龙',
    kingdom: 'shen',
    gender: 'male',
    maxHp: 2,
    group: 'star',
    skills: [
      {
        id: 'juejing',
        nameZh: '绝境',
        type: 'locked',
        locked: true,
        descriptionZh: '锁定技，你的手牌上限+2；当你进入或脱离濒死状态时，你摸一张牌。',
      },
      {
        id: 'longhun',
        nameZh: '龙魂',
        type: 'viewAs',
        descriptionZh:
          '你可以将至多两张同花色的牌转化使用或打出：红桃当【桃】、方块当火【杀】、梅花当【闪】、黑桃当【无懈可击】。若以此法使用了两张牌，则伤害/回复+1（火【杀】/【桃】）或弃置当前回合角色一张牌（【闪】/【无懈可击】）。',
      },
    ],
  },
  {
    id: 'shen_ganning',
    nameZh: '神甘宁',
    titleZh: '江表虎臣',
    kingdom: 'shen',
    gender: 'male',
    maxHp: 6,
    initialHp: 3,
    group: 'star',
    skills: [
      {
        id: 'poxi',
        nameZh: '魄袭',
        type: 'active',
        descriptionZh:
          '出牌阶段限一次，你可以观看一名其他角色的手牌，然后可弃置你与其手里共计四张不同花色的牌：若弃置你的牌为0张，减1点体力上限；1张，结束出牌阶段且本回合手牌上限-1；3张，回复1点体力；4张，摸四张牌。',
      },
      {
        id: 'jieying',
        nameZh: '劫营',
        type: 'trigger',
        descriptionZh:
          '游戏开始时你获得“营”标记；结束阶段你可将“营”移给一名其他角色。有“营”者摸牌阶段+1牌、出牌阶段+1【杀】次数、手牌上限+1；有“营”的其他角色结束阶段弃置“营”，你获得其所有手牌并收回“营”。',
      },
    ],
  },
  {
    id: 'xuyou',
    nameZh: '许攸',
    titleZh: '恃才傲物',
    kingdom: 'wei',
    gender: 'male',
    maxHp: 3,
    group: 'star',
    skills: [
      {
        id: 'chenglue',
        nameZh: '成略',
        type: 'active',
        descriptionZh:
          '转换技，出牌阶段限一次，阳：摸一张牌然后弃置两张手牌；阴：摸两张牌然后弃置一张手牌。本回合你使用与所弃牌花色相同的牌无距离和次数限制。',
      },
      {
        id: 'shicai',
        nameZh: '恃才',
        type: 'trigger',
        descriptionZh:
          '当你每回合首次使用一种类别的牌结算结束后，你可以将之置于牌堆顶，然后摸一张牌。',
      },
      {
        id: 'cunmu',
        nameZh: '寸目',
        type: 'locked',
        locked: true,
        descriptionZh: '锁定技，当你摸牌时，改为从牌堆底摸牌。',
      },
    ],
  },
  {
    id: 'liuzan',
    nameZh: '留赞',
    titleZh: '灵魂歌王',
    kingdom: 'wu',
    gender: 'male',
    maxHp: 4,
    group: 'star',
    skills: [
      {
        id: 'fenyin',
        nameZh: '奋音',
        type: 'trigger',
        descriptionZh:
          '你的回合内，当你使用牌时，若此牌与你本回合使用的上一张牌颜色不同，你可以摸一张牌。',
      },
    ],
  },

  // ========================
  // 核心界 / SP 组（12 名）
  // ========================
  {
    id: 'jie_sunquan',
    nameZh: '界孙权',
    titleZh: '年轻的贤君',
    kingdom: 'wu',
    gender: 'male',
    maxHp: 4,
    group: 'classic',
    skills: [
      {
        id: 'zhiheng',
        nameZh: '制衡',
        type: 'active',
        descriptionZh:
          '出牌阶段限一次，你可以弃置任意张牌并摸等量的牌；若你以此法弃置了所有手牌，你多摸一张牌。',
      },
    ],
  },
  {
    id: 'jie_huanggai',
    nameZh: '界黄盖',
    titleZh: '轻身为国',
    kingdom: 'wu',
    gender: 'male',
    maxHp: 4,
    group: 'classic',
    skills: [
      {
        id: 'kurou',
        nameZh: '苦肉',
        type: 'active',
        descriptionZh: '出牌阶段限一次，你可以弃置一张牌，然后失去1点体力。',
      },
      {
        id: 'zhaxiang',
        nameZh: '诈降',
        type: 'locked',
        locked: true,
        descriptionZh:
          '锁定技，每当你失去1点体力后，你摸三张牌；若此时在你的出牌阶段，本回合你使用红色【杀】无距离限制且不可被【闪】响应，且你可以多使用一张【杀】。',
      },
    ],
  },
  {
    id: 'jie_machao',
    nameZh: '界马超',
    titleZh: '一骑当千',
    kingdom: 'shu',
    gender: 'male',
    maxHp: 4,
    group: 'classic',
    skills: [
      {
        id: 'mashu',
        nameZh: '马术',
        type: 'locked',
        locked: true,
        descriptionZh: '锁定技，你计算与其他角色的距离-1。',
      },
      {
        id: 'tieqi',
        nameZh: '铁骑',
        type: 'trigger',
        descriptionZh:
          '当你使用【杀】指定目标后，你可以令其本回合所有非锁定技失效，然后进行判定：除非其弃置一张与判定结果花色相同的牌，否则不能使用【闪】响应此【杀】。',
      },
    ],
  },
  {
    id: 'sp_zhaoyun',
    nameZh: 'SP赵云',
    titleZh: '白马先锋',
    kingdom: 'qun',
    gender: 'male',
    maxHp: 3,
    group: 'classic',
    skills: [
      {
        id: 'longdan',
        nameZh: '龙胆',
        type: 'viewAs',
        descriptionZh: '你可以将【杀】当【闪】、【闪】当【杀】使用或打出。',
      },
      {
        id: 'chongzhen',
        nameZh: '冲阵',
        type: 'trigger',
        descriptionZh: '每当你发动“龙胆”使用或打出一张手牌时，你可以立即获得对方的一张手牌。',
      },
    ],
  },
  {
    id: 'jie_caocao',
    nameZh: '界曹操',
    titleZh: '魏武帝',
    kingdom: 'wei',
    gender: 'male',
    maxHp: 4,
    group: 'classic',
    skills: [
      {
        id: 'jianxiong',
        nameZh: '奸雄',
        type: 'trigger',
        descriptionZh: '当你受到伤害后，你可以获得对你造成伤害的牌，并摸一张牌。',
      },
    ],
  },
  {
    id: 'jie_zhangliao',
    nameZh: '界张辽',
    titleZh: '前将军',
    kingdom: 'wei',
    gender: 'male',
    maxHp: 4,
    group: 'classic',
    skills: [
      {
        id: 'tuxi',
        nameZh: '突袭',
        type: 'trigger',
        descriptionZh: '摸牌阶段，你可以少摸任意张牌，然后获得等量其他角色的各一张手牌。',
      },
    ],
  },
  {
    id: 'jie_guojia',
    nameZh: '界郭嘉',
    titleZh: '早终的先知',
    kingdom: 'wei',
    gender: 'male',
    maxHp: 3,
    group: 'classic',
    skills: [
      {
        id: 'tiandu',
        nameZh: '天妒',
        type: 'trigger',
        descriptionZh: '当你的判定牌生效后，你可以获得之。',
      },
      {
        id: 'yiji',
        nameZh: '遗计',
        type: 'trigger',
        descriptionZh: '当你受到1点伤害后，你可以摸两张牌，然后可将至多两张手牌任意分配给其他角色。',
      },
    ],
  },
  {
    id: 'jie_simayi',
    nameZh: '界司马懿',
    titleZh: '狼顾之鬼',
    kingdom: 'wei',
    gender: 'male',
    maxHp: 3,
    group: 'classic',
    skills: [
      {
        id: 'fankui',
        nameZh: '反馈',
        type: 'trigger',
        descriptionZh: '当你受到1点伤害后，你可以获得伤害来源的一张牌。',
      },
      {
        id: 'guicai',
        nameZh: '鬼才',
        type: 'trigger',
        descriptionZh: '当一名角色的判定牌生效前，你可以打出一张牌代替之。',
      },
    ],
  },
  {
    id: 'jie_lvbu',
    nameZh: '界吕布',
    titleZh: '武的化身',
    kingdom: 'qun',
    gender: 'male',
    maxHp: 5,
    group: 'classic',
    skills: [
      {
        id: 'wushuang',
        nameZh: '无双',
        type: 'locked',
        locked: true,
        descriptionZh:
          '锁定技，你使用【杀】指定目标后，目标须连续使用两张【闪】抵消；与你【决斗】的角色每次须连续打出两张【杀】。',
      },
      {
        id: 'liyu',
        nameZh: '利驭',
        type: 'trigger',
        descriptionZh:
          '当你使用【杀】对其他角色造成伤害后，你可以获得其区域内一张牌：若为装备牌，令其摸一张牌；否则视为你对由其指定的另一名角色使用一张【决斗】。',
      },
    ],
  },
  {
    id: 'jie_guanyu',
    nameZh: '界关羽',
    titleZh: '美髯公',
    kingdom: 'shu',
    gender: 'male',
    maxHp: 4,
    group: 'classic',
    skills: [
      {
        id: 'wusheng',
        nameZh: '武圣',
        type: 'viewAs',
        descriptionZh: '你可以将一张红色牌当【杀】使用或打出；你使用方块【杀】无距离限制。',
      },
      {
        id: 'yijue',
        nameZh: '义绝',
        type: 'active',
        descriptionZh:
          '出牌阶段限一次，你可以弃置一张牌并令一名其他角色展示一张手牌：若为黑色，本回合其非锁定技失效、不能使用或打出手牌且你对其使用红桃【杀】伤害+1；若为红色，你获得之且可令其回复1点体力。',
      },
    ],
  },
  {
    id: 'jie_zhouyu',
    nameZh: '界周瑜',
    titleZh: '大都督',
    kingdom: 'wu',
    gender: 'male',
    maxHp: 3,
    group: 'classic',
    skills: [
      {
        id: 'yingzi',
        nameZh: '英姿',
        type: 'locked',
        locked: true,
        descriptionZh: '锁定技，摸牌阶段你多摸一张牌；你的手牌上限等于你的体力上限。',
      },
      {
        id: 'fanjian',
        nameZh: '反间',
        type: 'active',
        descriptionZh:
          '出牌阶段限一次，你可以展示一张手牌并交给一名其他角色，其选择一项：展示所有手牌并弃置所有此花色的牌；或失去1点体力。',
      },
    ],
  },
  {
    id: 'jie_sunshangxiang',
    nameZh: '界孙尚香',
    titleZh: '弓腰姬',
    kingdom: 'wu',
    gender: 'female',
    maxHp: 3,
    group: 'classic',
    skills: [
      {
        id: 'jieyin',
        nameZh: '结姻',
        type: 'active',
        descriptionZh:
          '出牌阶段限一次，你可以弃置一张手牌或将一张装备牌置入一名男性角色的装备区，令你与其中体力值较高者摸一张牌，体力值较低者回复1点体力。',
      },
      {
        id: 'xiaoji',
        nameZh: '枭姬',
        type: 'trigger',
        descriptionZh: '当你失去装备区里的一张牌后，你可以摸两张牌。',
      },
    ],
  },
];

export const BLANK_GENERAL_META: GeneralMeta = {
  id: 'blank',
  nameZh: '白板武将',
  titleZh: '军争演武',
  kingdom: 'qun',
  gender: 'male',
  maxHp: 4,
  group: 'classic',
  skills: [],
  isTestOnly: true,
};

export const GENERAL_META_MAP: Record<GeneralId, GeneralMeta> = [
  ...ALL_GENERAL_METAS,
  BLANK_GENERAL_META,
].reduce(
  (acc, meta) => {
    acc[meta.id] = meta;
    return acc;
  },
  {} as Record<GeneralId, GeneralMeta>
);

export function getGeneralMeta(id: GeneralId): GeneralMeta {
  return GENERAL_META_MAP[id];
}
