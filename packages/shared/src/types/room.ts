export type GameModeId = 'duel-1v1' | 'doudizhu-3p' | 'rank-2v2' | 'identity';

export type DraftMode = 'random5' | 'free_pick';

export type TurnOrderMode = 'random' | 'host_first';

export type RoleId =
  | 'duelist_a'
  | 'duelist_b'
  | 'landlord'
  | 'peasant'
  | 'team_a'
  | 'team_b'
  | 'lord'
  | 'loyalist'
  | 'rebel'
  | 'spy';

export interface RoomConfig {
  mode: GameModeId;
  maxPlayers: number;
  draftMode: DraftMode;
  /** Number of free opening mulligan redraws (0 disables mulligan). */
  mulliganCount: number;
  /** Per-prompt operation countdown in seconds. */
  turnTimeoutSec: number;
  /** How turn order (first/second seat) is assigned at match start. Defaults to 'random'. */
  turnOrderMode?: TurnOrderMode;
  /** Allow blank general for M1 rules testing. */
  enableBlankGenerals?: boolean;
  /** Allow both players to pick the same general in free_pick mode. */
  allowGeneralDuplicates?: boolean;
}

export type SeatStatus = 'empty' | 'human' | 'ai';

export interface SeatInfo {
  seatIndex: number;
  status: SeatStatus;
  playerId: string | null;
  nickname: string | null;
  connected: boolean;
  ready: boolean;
  isHost: boolean;
  isAi: boolean;
  trustee: boolean;
}

export type RoomPhase = 'waiting' | 'drafting' | 'playing' | 'finished';

export interface RoomState {
  roomId: string;
  phase: RoomPhase;
  hostPlayerId: string;
  config: RoomConfig;
  seats: SeatInfo[];
  createdAt: number;
}

export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  mode: 'duel-1v1',
  maxPlayers: 2,
  draftMode: 'random5',
  mulliganCount: 1,
  turnTimeoutSec: 30,
  turnOrderMode: 'random',
  enableBlankGenerals: false,
  allowGeneralDuplicates: false,
};
