import type { FxEvent } from '../types/fx-event.js';
import type { ClientGameState, VictoryResult } from '../types/game-view.js';
import type { InteractionRequest, InteractionResponse } from '../types/interaction.js';
import type { RoomConfig, RoomState } from '../types/room.js';

// ============================================================================
// Quick Chat Presets (Shousha classic taunts & courtesies)
// ============================================================================

export interface QuickChatPreset {
  id: string;
  text: string;
}

export const QUICK_CHAT_PRESETS: readonly QuickChatPreset[] = [
  { id: 'hurry', text: '快点吧，我等得花儿都谢了！' },
  { id: 'win', text: '抱歉，这一局赢定了！' },
  { id: 'lucky', text: '运气不错嘛~' },
  { id: 'misplay', text: '失误了，失误了' },
  { id: 'good_hand', text: '手牌太好，实在抱歉' },
  { id: 'save', text: '别慌，还能抢救一下！' },
  { id: 'respect', text: '请多指教' },
  { id: 'gg', text: '承让了！' },
] as const;

export const MAX_CHAT_TEXT_LENGTH = 40;

// ============================================================================
// Client -> Server Messages
// ============================================================================

export type C2SMessage =
  // Heartbeat
  | { type: 'PING'; ts: number }
  | { type: 'PONG'; ts: number }
  // Session & Room Lifecycle
  | { type: 'HELLO'; sessionToken?: string; nickname: string }
  | {
      type: 'CREATE_ROOM';
      nickname: string;
      config?: Partial<RoomConfig>;
      /** If true, automatically fills opponent seat(s) with AI and readies for solo practice. */
      vsAi?: boolean;
    }
  | { type: 'JOIN_ROOM'; roomId: string; nickname: string }
  | { type: 'REJOIN_ROOM'; roomId: string; sessionToken: string }
  | { type: 'LEAVE_ROOM' }
  | { type: 'UPDATE_ROOM_CONFIG'; config: Partial<RoomConfig> }
  | { type: 'ADD_AI'; seatIndex?: number }
  | { type: 'REMOVE_AI'; seatIndex: number }
  | { type: 'KICK_SEAT'; seatIndex: number }
  | { type: 'SET_READY'; ready: boolean }
  | { type: 'START_GAME' }
  | { type: 'PLAY_AGAIN' }
  | { type: 'RETURN_TO_ROOM' }
  | { type: 'SURRENDER' }
  // In-game Interaction & Controls
  | { type: 'PROMPT_RESPONSE'; response: InteractionResponse }
  | { type: 'PROMPT_CANCEL'; requestId: string }
  | { type: 'SET_TRUSTEE'; enabled: boolean }
  // Quick Chat / Taunt Bubbles
  | { type: 'SEND_CHAT'; text: string; presetId?: string };

// ============================================================================
// Server -> Client Messages
// ============================================================================

export type S2CMessage =
  // Heartbeat
  | { type: 'PING'; ts: number }
  | { type: 'PONG'; ts: number }
  // Session & Room Lifecycle
  | {
      type: 'SESSION_ASSIGNED';
      playerId: string;
      sessionToken: string;
      nickname: string;
    }
  | { type: 'ROOM_STATE'; room: RoomState }
  | { type: 'ROOM_CLOSED'; reason: string }
  | { type: 'GAME_STARTED'; gameId: string }
  // In-game State, Prompts & FX
  | { type: 'GAME_STATE'; state: ClientGameState }
  | { type: 'PROMPT_REQUEST'; request: InteractionRequest }
  | { type: 'PROMPT_CLEAR'; requestId: string }
  | {
      type: 'PROMPT_ERROR';
      requestId: string;
      code: string;
      message: string;
    }
  | { type: 'FX_EVENTS'; events: FxEvent[] }
  | { type: 'GAME_OVER'; result: VictoryResult; finalState: ClientGameState }
  // Quick Chat / Taunt Bubbles
  | {
      type: 'CHAT_MESSAGE';
      id: string;
      playerId: string;
      nickname: string;
      text: string;
      presetId?: string;
      timestamp: number;
    }
  // General Error
  | { type: 'ERROR'; code: string; message: string };
