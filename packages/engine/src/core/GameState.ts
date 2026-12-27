import type {
  CardInstance,
  CardName,
  DiscardCardEntry,
  GameLogCategory,
  GameLogEntry,
  GameModeId,
  Gender,
  GeneralId,
  Kingdom,
  PlayerMarkView,
  RoleId,
  RoomConfig,
  Suit,
  TurnPhase,
  VictoryResult,
  VirtualCard,
  EngineMatchConfig,
} from '@sgs/shared';

export interface ExilePile {
  tag: string;
  labelZh: string;
  cards: CardInstance[];
  /** Empty array = hidden to all; 'all' = visible to all; string[] = visible to listed playerIds. */
  visibleTo: string[] | 'all';
}

export interface JudgeEntry {
  card: CardInstance;
  asName: CardName;
  sourcePlayerId?: string;
}

export interface PlayerMark {
  key: string;
  labelZh: string;
  value: number | string | string[] | boolean;
  /** Defaults to true (shown in PublicPlayerView). */
  public?: boolean;
}

export interface EquipSlots {
  weapon: CardInstance | null;
  armor: CardInstance | null;
  plusHorse: CardInstance | null;
  minusHorse: CardInstance | null;
}

export interface PlayerState {
  playerId: string;
  seatIndex: number;
  nickname: string;
  isAi: boolean;
  connected: boolean;
  trustee: boolean;
  alive: boolean;
  generalId: GeneralId | null;
  kingdom: Kingdom | null;
  gender: Gender | null;
  role?: RoleId;
  hp: number;
  maxHp: number;
  hand: CardInstance[];
  equips: EquipSlots;
  judgeZone: JudgeEntry[];
  exiles: ExilePile[];
  chained: boolean;
  flipped: boolean;
  drunk: boolean;
  dying: boolean;
  /** Persistent marks across turns. */
  marks: Record<string, PlayerMark>;
  /** Switch state for switch skills (e.g. 许攸 成略: 'yang' | 'yin'). */
  switchStates: Record<string, 'yang' | 'yin'>;
  /** Extra dynamically granted skill IDs beyond the general's innate skills. */
  extraSkills: string[];
  /** Remaining free mulligans at match start. */
  mulligansRemaining: number;
  /** Cleared at the end of every turn. */
  turnFlags: Record<string, unknown>;
  /** Cleared at the end of every phase. */
  phaseFlags: Record<string, unknown>;
}

export interface ProcessingCardEntry {
  card: CardInstance;
  virtualName?: CardName;
  virtualElement?: CardInstance['element'];
  fromPlayerId?: string;
  toPlayerIds?: string[];
  labelZh?: string;
}

export interface TurnState {
  turnNumber: number;
  activePlayerId: string;
  phase: TurnPhase;
  slashUsedCount: number;
  jiuUsedCount: number;
  skipPhases: Set<TurnPhase>;
  endPlayPhase: boolean;
  endTurnEarly: boolean;
  flags: Record<string, unknown>;
}

export interface CardUseContext {
  useId: string;
  userId: string;
  virtualCard: VirtualCard;
  targets: string[];
  /** Physical cards that entered processing for this card use. */
  sourceCards: CardInstance[];
  /** True for 铁索连环 recast. */
  isRecast?: boolean;
  /** Does not consume or check play-phase slash limit (e.g. 青龙偃月刀, 借刀杀人, 成略). */
  ignoreSlashLimit?: boolean;
  /** Bypasses attack range / distance checks (e.g. 青龙偃月刀追杀). */
  ignoreDistance?: boolean;
  /** Global primary damage bonus for this card (e.g. drunk +1, 2-card 龙魂火杀 +1). */
  extraDamage: number;
  /** Per-target primary damage bonus (e.g. 谋黄忠 烈弓). */
  extraDamageByTarget: Map<string, number>;
  /** Extra heal amount (e.g. 2-card 龙魂桃 +1). */
  extraHeal: number;
  /** Targets that cannot respond to this card (e.g. 铁骑, 诈降红杀). */
  unrespondableTargets: Set<string>;
  /** Per-target forbidden dodge suits (e.g. 谋黄忠 烈弓). */
  forbiddenDodgeSuitsByTarget: Map<string, Set<Suit>>;
  /** Per-target required 闪 count (default 1; 界吕布 无双 -> 2). */
  requiredShanCountByTarget: Map<string, number>;
  /** Targets whose armor is ignored by this card (青釭剑). */
  ignoreArmorTargets: Set<string>;
  /** Targets for whom this card has been nullified/cancelled (仁王盾, 藤甲, 无懈可击). */
  nullifiedTargets: Set<string>;
  /** General extensibility bag for skills. */
  extraData: Record<string, unknown>;
}

export interface GameState {
  gameId: string;
  mode: GameModeId;
  roomConfig: RoomConfig;
  roundNumber: number;
  players: PlayerState[];
  playerMap: Map<string, PlayerState>;
  drawPile: CardInstance[];
  discardPile: CardInstance[];
  /** Synchronized metadata for cards currently in discardPile (oldest -> newest). */
  discardHistory: DiscardCardEntry[];
  /** Recent table plays/equips/discards kept visible on the central play area. */
  recentTableCards: DiscardCardEntry[];
  processingCards: ProcessingCardEntry[];
  turn: TurnState;
  /** Temporary hand peek permissions: viewerId -> Set<targetPlayerId>. */
  tempHandPeek: Map<string, Set<string>>;
  logs: GameLogEntry[];
  nextLogId: number;
  nextFxId: number;
  nextRequestSeq: number;
  nextUseSeq: number;
  startedAt: number;
  victory: VictoryResult | null;
  aborted: boolean;
  rngState: number;
}

export function createInitialGameState(config: EngineMatchConfig): GameState {
  const sortedSeats = [...config.players].sort((a, b) => a.seatIndex - b.seatIndex);
  const players: PlayerState[] = sortedSeats.map((seat) => ({
    playerId: seat.playerId,
    seatIndex: seat.seatIndex,
    nickname: seat.nickname,
    isAi: seat.isAi,
    connected: true,
    trustee: false,
    alive: true,
    generalId: null,
    kingdom: null,
    gender: null,
    hp: 4,
    maxHp: 4,
    hand: [],
    equips: {
      weapon: null,
      armor: null,
      plusHorse: null,
      minusHorse: null,
    },
    judgeZone: [],
    exiles: [],
    chained: false,
    flipped: false,
    drunk: false,
    dying: false,
    marks: {},
    switchStates: {},
    extraSkills: [],
    mulligansRemaining: Math.max(0, config.roomConfig.mulliganCount ?? 0),
    turnFlags: {},
    phaseFlags: {},
  }));

  const playerMap = new Map<string, PlayerState>();
  for (const p of players) {
    playerMap.set(p.playerId, p);
  }

  const initialSeed =
    typeof config.seed === 'number'
      ? config.seed >>> 0
      : ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0) || 1;

  return {
    gameId: config.gameId,
    mode: config.roomConfig.mode,
    roomConfig: { ...config.roomConfig },
    roundNumber: 0,
    players,
    playerMap,
    drawPile: [],
    discardPile: [],
    discardHistory: [],
    recentTableCards: [],
    processingCards: [],
    turn: {
      turnNumber: 0,
      activePlayerId: players[0]?.playerId ?? '',
      phase: 'start',
      slashUsedCount: 0,
      jiuUsedCount: 0,
      skipPhases: new Set<TurnPhase>(),
      endPlayPhase: false,
      endTurnEarly: false,
      flags: {},
    },
    tempHandPeek: new Map(),
    logs: [],
    nextLogId: 1,
    nextFxId: 1,
    nextRequestSeq: 1,
    nextUseSeq: 1,
    startedAt: Date.now(),
    victory: null,
    aborted: false,
    rngState: initialSeed || 1,
  };
}

/** Deterministic Mulberry32 PRNG step returning a float in [0, 1). */
export function nextRandom(state: GameState): number {
  let t = (state.rngState += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function appendLog(
  state: GameState,
  text: string,
  category: GameLogCategory = 'action'
): GameLogEntry {
  const entry: GameLogEntry = {
    id: state.nextLogId++,
    timestamp: Date.now(),
    text,
    category,
  };
  state.logs.push(entry);
  if (state.logs.length > 300) {
    state.logs.splice(0, state.logs.length - 300);
  }
  return entry;
}

export function getPlayerEquipList(player: PlayerState): CardInstance[] {
  const result: CardInstance[] = [];
  if (player.equips.weapon) result.push(player.equips.weapon);
  if (player.equips.armor) result.push(player.equips.armor);
  if (player.equips.plusHorse) result.push(player.equips.plusHorse);
  if (player.equips.minusHorse) result.push(player.equips.minusHorse);
  return result;
}

export function getPlayerAllCards(
  player: PlayerState,
  includeJudge = false
): CardInstance[] {
  const cards = [...player.hand, ...getPlayerEquipList(player)];
  if (includeJudge) {
    for (const j of player.judgeZone) {
      cards.push(j.card);
    }
  }
  return cards;
}

export function findCardOnPlayer(
  player: PlayerState,
  cardId: string
): { card: CardInstance; zone: 'hand' | 'equip' | 'judge' } | null {
  const handCard = player.hand.find((c) => c.id === cardId);
  if (handCard) return { card: handCard, zone: 'hand' };
  const equipCard = getPlayerEquipList(player).find((c) => c.id === cardId);
  if (equipCard) return { card: equipCard, zone: 'equip' };
  const judgeEntry = player.judgeZone.find((j) => j.card.id === cardId);
  if (judgeEntry) return { card: judgeEntry.card, zone: 'judge' };
  return null;
}

export function getPublicMarks(player: PlayerState): PlayerMarkView[] {
  const views: PlayerMarkView[] = [];
  for (const mark of Object.values(player.marks)) {
    if (mark.public === false) continue;
    views.push({
      key: mark.key,
      labelZh: mark.labelZh,
      value: Array.isArray(mark.value) ? [...mark.value] : mark.value,
    });
  }
  return views;
}

export function createCardUseContext(
  state: GameState,
  userId: string,
  virtualCard: VirtualCard,
  targets: string[],
  options?: {
    isRecast?: boolean;
    ignoreSlashLimit?: boolean;
    ignoreDistance?: boolean;
    extraDamage?: number;
  }
): CardUseContext {
  return {
    useId: `use_${state.nextUseSeq++}`,
    userId,
    virtualCard,
    targets: [...targets],
    sourceCards: [...virtualCard.sourceCards],
    isRecast: options?.isRecast,
    ignoreSlashLimit: options?.ignoreSlashLimit,
    ignoreDistance: options?.ignoreDistance,
    extraDamage: options?.extraDamage ?? 0,
    extraDamageByTarget: new Map(),
    extraHeal: 0,
    unrespondableTargets: new Set(),
    forbiddenDodgeSuitsByTarget: new Map(),
    requiredShanCountByTarget: new Map(),
    ignoreArmorTargets: new Set(),
    nullifiedTargets: new Set(),
    extraData: {},
  };
}
