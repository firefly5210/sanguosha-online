import type { CardInstance, CardName, DamageElement } from './card.js';
import type { Gender, GeneralId, Kingdom } from './general.js';
import type { GameModeId, RoleId } from './room.js';

export type TurnPhase = 'start' | 'judge' | 'draw' | 'play' | 'discard' | 'end';

export const TURN_PHASE_NAME_ZH: Record<TurnPhase, string> = {
  start: '准备阶段',
  judge: '判定阶段',
  draw: '摸牌阶段',
  play: '出牌阶段',
  discard: '弃牌阶段',
  end: '结束阶段',
};

export interface EquipSlotsView {
  weapon: CardInstance | null;
  armor: CardInstance | null;
  plusHorse: CardInstance | null;
  minusHorse: CardInstance | null;
}

export interface JudgeCardView {
  card: CardInstance;
  asName: CardName;
}

export interface ExilePileView {
  tag: string;
  labelZh: string;
  count: number;
  /** Populated ONLY when the viewer is permitted to inspect these exiled cards. */
  cards?: CardInstance[];
}

export interface SkillStateView {
  skillId: string;
  usable?: boolean;
  usedThisTurn?: number;
  sealed?: boolean;
  switchState?: 'yang' | 'yin';
}

export interface PlayerMarkView {
  key: string;
  labelZh: string;
  value: number | string | string[] | boolean;
}

export type PlayerRelation = 'self' | 'ally' | 'enemy' | 'unknown';

export interface PublicPlayerView {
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
  relation: PlayerRelation;
  hp: number;
  maxHp: number;
  handCount: number;
  handLimit: number;
  chained: boolean;
  flipped: boolean;
  drunk: boolean;
  dying: boolean;
  equips: EquipSlotsView;
  judgeZone: JudgeCardView[];
  exiles: ExilePileView[];
  marks: PlayerMarkView[];
  skills: SkillStateView[];
  sealedNonLocked: boolean;
  attackRange: number;
}

export interface PrivatePlayerView {
  playerId: string;
  hand: CardInstance[];
  /** Authorized visible hands of other players (e.g. 2v2 ally or temporary peek). */
  knownOtherHands?: Record<string, CardInstance[]>;
  mulligansRemaining: number;
}

export interface ProcessingCardView {
  card: CardInstance;
  virtualName?: CardName;
  virtualElement?: DamageElement;
  fromPlayerId?: string;
  toPlayerIds?: string[];
  labelZh?: string;
}

export interface DiscardCardEntry {
  card: CardInstance;
  fromPlayerId?: string;
  fromLabelZh?: string;
  toLabelZh?: string;
  actionZh?: string;
  virtualName?: CardName;
  virtualElement?: DamageElement;
  roundNumber: number;
}

export type GameLogCategory =
  | 'system'
  | 'action'
  | 'damage'
  | 'skill'
  | 'judge'
  | 'death';

export interface GameLogEntry {
  id: number;
  timestamp: number;
  text: string;
  category: GameLogCategory;
}

export interface VictoryResult {
  winnerPlayerIds: string[];
  winnerLabelZh: string;
  reasonZh: string;
  rounds: number;
  durationMs: number;
}

export interface ClientGameState {
  gameId: string;
  mode: GameModeId;
  roundNumber: number;
  activePlayerId: string;
  phase: TurnPhase;
  drawPileCount: number;
  discardPileCount: number;
  topDiscardCards: CardInstance[];
  /** Full public discard pile entries (oldest -> newest) with actor & action metadata. */
  discardHistory: DiscardCardEntry[];
  /** Recent played/equipped/discarded cards for center table visual clarity. */
  recentTableCards?: DiscardCardEntry[];
  processingCards: ProcessingCardView[];
  /** Player currently thinking on a prompt (e.g. AI or opponent), for Shousha status badge. */
  thinkingPlayerId?: string | null;
  thinkingLabelZh?: string | null;
  players: PublicPlayerView[];
  self: PrivatePlayerView;
  logs: GameLogEntry[];
  victory: VictoryResult | null;
}

export interface AssetManifest {
  /** Map of generalId -> URL (e.g. "/assets/custom/generals/jie_xusheng.jpg"). */
  generals: Record<string, string>;
  /** Map of cardName -> URL (e.g. "/assets/custom/cards/sha.png"). */
  cards?: Record<string, string>;
  /** Map of "<generalId>_<skillId>" or "<generalId>_die" -> audio URL list for rotation. */
  audio: Record<string, string[]>;
}
