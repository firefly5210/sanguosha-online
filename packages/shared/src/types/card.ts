export type Suit = 'spade' | 'heart' | 'club' | 'diamond';

export type CardColor = 'red' | 'black';

export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;

export type DamageElement = 'normal' | 'fire' | 'thunder';

export type CardCategory = 'basic' | 'trick' | 'equip';

export type CardSubType =
  | 'basic'
  | 'normal_trick'
  | 'delayed_trick'
  | 'weapon'
  | 'armor'
  | 'plus_horse'
  | 'minus_horse';

export type EquipSlot = 'weapon' | 'armor' | 'plusHorse' | 'minusHorse';

export type BasicCardName = 'sha' | 'shan' | 'tao' | 'jiu';

export type NormalTrickCardName =
  | 'guohe_chaiqiao'
  | 'shunshou_qianyang'
  | 'wuzhong_shengyou'
  | 'juedou'
  | 'jiedao_sharen'
  | 'nanman_ruqin'
  | 'wanjian_qifa'
  | 'taoyuan_jieyi'
  | 'wugu_fengdeng'
  | 'huogong'
  | 'tiesuo_lianhuan'
  | 'wuxie_keji';

export type DelayedTrickCardName =
  | 'lebu_sishu'
  | 'bingliang_cunduan'
  | 'shandian';

export type WeaponCardName =
  | 'zhuge_liannu'
  | 'cixiong_shuanggujian'
  | 'qinggang_jian'
  | 'qinglong_yanyuedao'
  | 'zhangba_shemao'
  | 'guanshi_fu'
  | 'fangtian_huaji'
  | 'qilin_gong'
  | 'guding_dao'
  | 'zhuque_yushan'
  | 'hanbing_jian';

export type ArmorCardName =
  | 'bagua_zhen'
  | 'renwang_dun'
  | 'tengjia'
  | 'baiyin_shizi';

export type PlusHorseCardName =
  | 'jueying'
  | 'dilu'
  | 'zhuahuang_feidian'
  | 'hualiu';

export type MinusHorseCardName = 'chitu' | 'dawan' | 'zixing';

export type CardName =
  | BasicCardName
  | NormalTrickCardName
  | DelayedTrickCardName
  | WeaponCardName
  | ArmorCardName
  | PlusHorseCardName
  | MinusHorseCardName;

export type CardZone =
  | 'draw_pile'
  | 'discard_pile'
  | 'processing'
  | 'hand'
  | 'equip'
  | 'judge'
  | 'exile'
  | 'removed';

export interface CardDef {
  name: CardName;
  labelZh: string;
  category: CardCategory;
  subType: CardSubType;
  equipSlot?: EquipSlot;
  attackRange?: number;
  horseModifier?: 1 | -1;
  descriptionZh: string;
}

export interface CardInstance {
  id: string;
  name: CardName;
  suit: Suit;
  rank: Rank;
  category: CardCategory;
  subType: CardSubType;
  /** Applicable to 'sha' (normal / fire / thunder). */
  element?: DamageElement;
}

export interface VirtualCard {
  name: CardName;
  element?: DamageElement;
  suit?: Suit | 'none';
  color?: CardColor | 'none';
  rank?: Rank;
  sourceCards: CardInstance[];
  skillId?: string;
}

export const SUIT_SYMBOL: Record<Suit, string> = {
  spade: '♠',
  heart: '♥',
  club: '♣',
  diamond: '♦',
};

export const SUIT_NAME_ZH: Record<Suit, string> = {
  spade: '黑桃',
  heart: '红桃',
  club: '梅花',
  diamond: '方块',
};

export function getSuitColor(suit: Suit): CardColor {
  return suit === 'heart' || suit === 'diamond' ? 'red' : 'black';
}

export function formatRank(rank: Rank): string {
  switch (rank) {
    case 1:
      return 'A';
    case 11:
      return 'J';
    case 12:
      return 'Q';
    case 13:
      return 'K';
    default:
      return String(rank);
  }
}

export function isSlashCard(
  card: Pick<CardInstance, 'name'> | Pick<VirtualCard, 'name'>
): boolean {
  return card.name === 'sha';
}

export const CARD_DEFS: Record<CardName, CardDef> = {
  // Basic (4; sha supports normal/fire/thunder via element)
  sha: {
    name: 'sha',
    labelZh: '杀',
    category: 'basic',
    subType: 'basic',
    descriptionZh:
      '出牌阶段对攻击范围内一名其他角色使用，除非目标使用【闪】抵消，否则对其造成1点伤害（火杀/雷杀造成对应属性伤害）。',
  },
  shan: {
    name: 'shan',
    labelZh: '闪',
    category: 'basic',
    subType: 'basic',
    descriptionZh: '当你成为【杀】的目标时使用，抵消该【杀】的效果。',
  },
  tao: {
    name: 'tao',
    labelZh: '桃',
    category: 'basic',
    subType: 'basic',
    descriptionZh: '出牌阶段对自己使用，或任一角色濒死时对其使用，目标回复1点体力。',
  },
  jiu: {
    name: 'jiu',
    labelZh: '酒',
    category: 'basic',
    subType: 'basic',
    descriptionZh:
      '出牌阶段限一次，令你本回合下一张【杀】基础伤害+1；或你濒死时对自己使用，回复1点体力。',
  },

  // Normal Tricks (12)
  guohe_chaiqiao: {
    name: 'guohe_chaiqiao',
    labelZh: '过河拆桥',
    category: 'trick',
    subType: 'normal_trick',
    descriptionZh: '出牌阶段对区域内有牌的一名其他角色使用，弃置其区域内的一张牌。',
  },
  shunshou_qianyang: {
    name: 'shunshou_qianyang',
    labelZh: '顺手牵羊',
    category: 'trick',
    subType: 'normal_trick',
    descriptionZh: '出牌阶段对距离为1且区域内有牌的一名其他角色使用，获得其区域内的一张牌。',
  },
  wuzhong_shengyou: {
    name: 'wuzhong_shengyou',
    labelZh: '无中生有',
    category: 'trick',
    subType: 'normal_trick',
    descriptionZh: '出牌阶段对自己使用，摸两张牌。',
  },
  juedou: {
    name: 'juedou',
    labelZh: '决斗',
    category: 'trick',
    subType: 'normal_trick',
    descriptionZh:
      '出牌阶段对一名其他角色使用，由目标开始轮流打出一张【杀】，首先不出【杀】的角色受到对方造成的1点伤害。',
  },
  jiedao_sharen: {
    name: 'jiedao_sharen',
    labelZh: '借刀杀人',
    category: 'trick',
    subType: 'normal_trick',
    descriptionZh:
      '出牌阶段对装备区有武器的一名其他角色使用，令其对你指定的其攻击范围内另一名角色使用一张【杀】，否则将其武器交给你。',
  },
  nanman_ruqin: {
    name: 'nanman_ruqin',
    labelZh: '南蛮入侵',
    category: 'trick',
    subType: 'normal_trick',
    descriptionZh:
      '出牌阶段对所有其他角色使用，目标须打出一张【杀】，否则受到你造成的1点伤害。',
  },
  wanjian_qifa: {
    name: 'wanjian_qifa',
    labelZh: '万箭齐发',
    category: 'trick',
    subType: 'normal_trick',
    descriptionZh:
      '出牌阶段对所有其他角色使用，目标须打出一张【闪】，否则受到你造成的1点伤害。',
  },
  taoyuan_jieyi: {
    name: 'taoyuan_jieyi',
    labelZh: '桃园结义',
    category: 'trick',
    subType: 'normal_trick',
    descriptionZh: '出牌阶段对所有角色使用，已受伤的目标各回复1点体力。',
  },
  wugu_fengdeng: {
    name: 'wugu_fengdeng',
    labelZh: '五谷丰登',
    category: 'trick',
    subType: 'normal_trick',
    descriptionZh:
      '出牌阶段对所有角色使用，从牌堆顶亮出存活角色数的牌，按顺位每人挑选并获得其中一张。',
  },
  huogong: {
    name: 'huogong',
    labelZh: '火攻',
    category: 'trick',
    subType: 'normal_trick',
    descriptionZh:
      '出牌阶段对有手牌的一名角色使用，目标展示一张手牌，若你弃置一张相同花色的手牌，则对其造成1点火焰伤害。',
  },
  tiesuo_lianhuan: {
    name: 'tiesuo_lianhuan',
    labelZh: '铁索连环',
    category: 'trick',
    subType: 'normal_trick',
    descriptionZh:
      '出牌阶段可重铸（置入弃牌堆并摸一张牌），或选择1~2名角色横置/重置其武将牌；横置角色受属性伤害时会顺位传导。',
  },
  wuxie_keji: {
    name: 'wuxie_keji',
    labelZh: '无懈可击',
    category: 'trick',
    subType: 'normal_trick',
    descriptionZh: '目标锦囊牌生效前使用，抵消该锦囊牌对一名目标的效果（可相互嵌套抵消）。',
  },

  // Delayed Tricks (3)
  lebu_sishu: {
    name: 'lebu_sishu',
    labelZh: '乐不思蜀',
    category: 'trick',
    subType: 'delayed_trick',
    descriptionZh:
      '置入一名其他角色判定区，其判定阶段进行判定：若结果不为红桃，跳过本回合出牌阶段。',
  },
  bingliang_cunduan: {
    name: 'bingliang_cunduan',
    labelZh: '兵粮寸断',
    category: 'trick',
    subType: 'delayed_trick',
    descriptionZh:
      '置入距离为1的一名其他角色判定区，其判定阶段进行判定：若结果不为梅花，跳过本回合摸牌阶段。',
  },
  shandian: {
    name: 'shandian',
    labelZh: '闪电',
    category: 'trick',
    subType: 'delayed_trick',
    descriptionZh:
      '置入自己判定区，判定阶段若判定结果为黑桃2~9，受到3点雷电伤害并弃置，否则传给下家。',
  },

  // Weapons (11)
  zhuge_liannu: {
    name: 'zhuge_liannu',
    labelZh: '诸葛连弩',
    category: 'equip',
    subType: 'weapon',
    equipSlot: 'weapon',
    attackRange: 1,
    descriptionZh: '攻击范围1。锁定技，出牌阶段你使用【杀】无次数限制。',
  },
  cixiong_shuanggujian: {
    name: 'cixiong_shuanggujian',
    labelZh: '雌雄双股剑',
    category: 'equip',
    subType: 'weapon',
    equipSlot: 'weapon',
    attackRange: 2,
    descriptionZh:
      '攻击范围2。当你使用【杀】指定一名异性角色为目标后，可令其选择：弃置一张手牌，或令你摸一张牌。',
  },
  qinggang_jian: {
    name: 'qinggang_jian',
    labelZh: '青釭剑',
    category: 'equip',
    subType: 'weapon',
    equipSlot: 'weapon',
    attackRange: 2,
    descriptionZh: '攻击范围2。锁定技，当你使用【杀】指定目标后，无视目标防具。',
  },
  qinglong_yanyuedao: {
    name: 'qinglong_yanyuedao',
    labelZh: '青龙偃月刀',
    category: 'equip',
    subType: 'weapon',
    equipSlot: 'weapon',
    attackRange: 3,
    descriptionZh:
      '攻击范围3。当你使用的【杀】被目标【闪】抵消时，你可以对其再使用一张【杀】（无距离限制）。',
  },
  zhangba_shemao: {
    name: 'zhangba_shemao',
    labelZh: '丈八蛇矛',
    category: 'equip',
    subType: 'weapon',
    equipSlot: 'weapon',
    attackRange: 3,
    descriptionZh: '攻击范围3。你可以将两张手牌当一张普通【杀】使用或打出。',
  },
  guanshi_fu: {
    name: 'guanshi_fu',
    labelZh: '贯石斧',
    category: 'equip',
    subType: 'weapon',
    equipSlot: 'weapon',
    attackRange: 3,
    descriptionZh:
      '攻击范围3。当你使用的【杀】被目标【闪】抵消时，你可以弃置两张牌（不含贯石斧），令此【杀】依然造成伤害。',
  },
  fangtian_huaji: {
    name: 'fangtian_huaji',
    labelZh: '方天画戟',
    category: 'equip',
    subType: 'weapon',
    equipSlot: 'weapon',
    attackRange: 4,
    descriptionZh:
      '攻击范围4。若你使用的【杀】是你最后一张手牌，你可以为此【杀】额外指定至多两个目标。',
  },
  qilin_gong: {
    name: 'qilin_gong',
    labelZh: '麒麟弓',
    category: 'equip',
    subType: 'weapon',
    equipSlot: 'weapon',
    attackRange: 5,
    descriptionZh:
      '攻击范围5。当你使用【杀】对目标造成伤害时，你可以弃置其装备区里的一张坐骑牌。',
  },
  guding_dao: {
    name: 'guding_dao',
    labelZh: '古锭刀',
    category: 'equip',
    subType: 'weapon',
    equipSlot: 'weapon',
    attackRange: 2,
    descriptionZh:
      '攻击范围2。锁定技，当你使用【杀】对没有手牌的目标造成伤害时，此伤害+1。',
  },
  zhuque_yushan: {
    name: 'zhuque_yushan',
    labelZh: '朱雀羽扇',
    category: 'equip',
    subType: 'weapon',
    equipSlot: 'weapon',
    attackRange: 4,
    descriptionZh: '攻击范围4。你可以将一张普通【杀】当火【杀】使用。',
  },
  hanbing_jian: {
    name: 'hanbing_jian',
    labelZh: '寒冰剑',
    category: 'equip',
    subType: 'weapon',
    equipSlot: 'weapon',
    attackRange: 2,
    descriptionZh:
      '攻击范围2。当你使用【杀】对目标造成伤害时，若目标有牌，你可以防止此伤害，改为依次弃置其至多两张牌。',
  },

  // Armors (4)
  bagua_zhen: {
    name: 'bagua_zhen',
    labelZh: '八卦阵',
    category: 'equip',
    subType: 'armor',
    equipSlot: 'armor',
    descriptionZh:
      '当你需要使用或打出【闪】时，你可以进行判定：若结果为红色，视为你使用或打出了一张【闪】。',
  },
  renwang_dun: {
    name: 'renwang_dun',
    labelZh: '仁王盾',
    category: 'equip',
    subType: 'armor',
    equipSlot: 'armor',
    descriptionZh: '锁定技，黑色的【杀】对你无效。',
  },
  tengjia: {
    name: 'tengjia',
    labelZh: '藤甲',
    category: 'equip',
    subType: 'armor',
    equipSlot: 'armor',
    descriptionZh:
      '锁定技，【南蛮入侵】、【万箭齐发】和普通【杀】对你无效；当你受到火焰伤害时，此伤害+1。',
  },
  baiyin_shizi: {
    name: 'baiyin_shizi',
    labelZh: '白银狮子',
    category: 'equip',
    subType: 'armor',
    equipSlot: 'armor',
    descriptionZh:
      '锁定技，当你受到超过1点的伤害时，防止多余伤害；当你失去装备区里的【白银狮子】后，你回复1点体力。',
  },

  // +1 Defensive Horses (4)
  jueying: {
    name: 'jueying',
    labelZh: '绝影',
    category: 'equip',
    subType: 'plus_horse',
    equipSlot: 'plusHorse',
    horseModifier: 1,
    descriptionZh: '防御马（+1）。锁定技，其他角色计算与你的距离+1。',
  },
  dilu: {
    name: 'dilu',
    labelZh: '的卢',
    category: 'equip',
    subType: 'plus_horse',
    equipSlot: 'plusHorse',
    horseModifier: 1,
    descriptionZh: '防御马（+1）。锁定技，其他角色计算与你的距离+1。',
  },
  zhuahuang_feidian: {
    name: 'zhuahuang_feidian',
    labelZh: '爪黄飞电',
    category: 'equip',
    subType: 'plus_horse',
    equipSlot: 'plusHorse',
    horseModifier: 1,
    descriptionZh: '防御马（+1）。锁定技，其他角色计算与你的距离+1。',
  },
  hualiu: {
    name: 'hualiu',
    labelZh: '骅骝',
    category: 'equip',
    subType: 'plus_horse',
    equipSlot: 'plusHorse',
    horseModifier: 1,
    descriptionZh: '防御马（+1）。锁定技，其他角色计算与你的距离+1。',
  },

  // -1 Offensive Horses (3)
  chitu: {
    name: 'chitu',
    labelZh: '赤兔',
    category: 'equip',
    subType: 'minus_horse',
    equipSlot: 'minusHorse',
    horseModifier: -1,
    descriptionZh: '进攻马（-1）。锁定技，你计算与其他角色的距离-1。',
  },
  dawan: {
    name: 'dawan',
    labelZh: '大宛',
    category: 'equip',
    subType: 'minus_horse',
    equipSlot: 'minusHorse',
    horseModifier: -1,
    descriptionZh: '进攻马（-1）。锁定技，你计算与其他角色的距离-1。',
  },
  zixing: {
    name: 'zixing',
    labelZh: '紫骍',
    category: 'equip',
    subType: 'minus_horse',
    equipSlot: 'minusHorse',
    horseModifier: -1,
    descriptionZh: '进攻马（-1）。锁定技，你计算与其他角色的距离-1。',
  },
};

export function getCardDisplayName(
  name: CardName,
  element?: DamageElement
): string {
  if (name === 'sha') {
    if (element === 'fire') return '火杀';
    if (element === 'thunder') return '雷杀';
    return '杀';
  }
  return CARD_DEFS[name].labelZh;
}
