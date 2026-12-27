import type {
  C2SMessage,
  FxEvent,
  InteractionResponse,
  RoomConfig,
  S2CMessage,
} from '@sgs/shared';
import { assetManager } from '../assets/assetManager';
import { cardVoice } from '../assets/cardVoice';
import { sfxSynth } from '../assets/sfxSynth';
import { useGameStore } from '../store/useGameStore';

const ACTIVE_ROOM_KEY = 'sgs_active_room';

interface PersistedRoom {
  roomId: string;
  savedAt: number;
}

function saveActiveRoom(roomId: string | null): void {
  try {
    if (!roomId) {
      localStorage.removeItem(ACTIVE_ROOM_KEY);
    } else {
      const data: PersistedRoom = { roomId, savedAt: Date.now() };
      localStorage.setItem(ACTIVE_ROOM_KEY, JSON.stringify(data));
    }
  } catch {
    // Ignore storage error
  }
}

function loadActiveRoom(): string | null {
  try {
    const raw = localStorage.getItem(ACTIVE_ROOM_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedRoom>;
    if (
      typeof parsed.roomId === 'string' &&
      typeof parsed.savedAt === 'number' &&
      Date.now() - parsed.savedAt < 4 * 60 * 60 * 1000
    ) {
      return parsed.roomId;
    }
  } catch {
    // Ignore
  }
  return null;
}

function triggerFxAudio(events: FxEvent[]): void {
  for (const ev of events) {
    switch (ev.type) {
      case 'skill_trigger':
        assetManager.playVoiceOrSfx(
          ev.voiceKey ?? `${ev.generalId}_${ev.skillId}`,
          'skill'
        );
        break;
      case 'death':
        assetManager.playVoiceOrSfx(ev.voiceKey ?? `${ev.generalId}_die`, 'death_gong');
        break;
      case 'damage': {
        const heavy = ev.amount >= 2;
        if (ev.element === 'fire') sfxSynth.play(heavy ? 'fire_heavy' : 'fire');
        else if (ev.element === 'thunder')
          sfxSynth.play(heavy ? 'thunder_heavy' : 'thunder');
        else sfxSynth.play(heavy ? 'damage_heavy' : 'damage');
        if (ev.chained) sfxSynth.play('chain');
        break;
      }
      case 'heal':
        sfxSynth.play('peach');
        break;
      case 'chain_toggle':
        sfxSynth.play('chain');
        break;
      case 'judge_result':
        sfxSynth.play('judge');
        break;
      case 'card_use': {
        const cardName = ev.virtualName ?? ev.card.name;
        const elem = ev.virtualElement ?? ev.card.element;
        if (cardName === 'sha') {
          if (elem === 'fire') sfxSynth.play('fire');
          else if (elem === 'thunder') sfxSynth.play('thunder');
          else sfxSynth.play('slash');
        } else if (cardName === 'shan') {
          sfxSynth.play('dodge');
        } else if (cardName === 'tao') {
          sfxSynth.play('card_play');
        } else if (cardName === 'jiu') {
          sfxSynth.play('wine');
        } else {
          sfxSynth.play('card_play');
        }
        cardVoice.announceCardUse(cardName, elem);
        break;
      }
      default:
        break;
    }
  }
}

class WsClient {
  private ws: WebSocket | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private outboundQueue: C2SMessage[] = [];
  private manualClose = false;
  private pendingRejoinRoomId: string | null = null;
  private lastHelloSessionToken: string | null = null;
  private started = false;

  public connect(): void {
    if (this.started && this.ws && this.ws.readyState <= WebSocket.OPEN) {
      return;
    }
    this.started = true;
    this.manualClose = false;
    this.openSocket();
  }

  public disconnect(): void {
    this.manualClose = true;
    this.clearTimers();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    useGameStore.getState().setConnectionStatus('disconnected');
  }

  private getWsUrl(): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws`;
  }

  private openSocket(): void {
    this.clearTimers();
    const store = useGameStore.getState();
    store.setConnectionStatus(
      this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting'
    );

    const url = this.getWsUrl();
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      const current = useGameStore.getState();
      current.setConnectionStatus('connected');

      // Determine if we should auto-rejoin an active room (also allow when reopening the SAME ?room= invite link)
      const savedRoom = loadActiveRoom();
      const inviteCode = current.inviteRoomCode;
      const roomToRejoin =
        current.roomState?.roomId ??
        (!inviteCode || inviteCode === savedRoom ? savedRoom : null);
      if (roomToRejoin && current.session.sessionToken) {
        this.pendingRejoinRoomId = roomToRejoin;
      }

      // Authenticate / attach session
      this.lastHelloSessionToken = current.session.sessionToken ?? null;
      this.sendRaw({
        type: 'HELLO',
        sessionToken: current.session.sessionToken ?? undefined,
        nickname: current.session.nickname,
      });

      // Flush any queued messages
      if (this.outboundQueue.length > 0) {
        const queued = [...this.outboundQueue];
        this.outboundQueue = [];
        for (const msg of queued) {
          this.sendRaw(msg);
        }
      }

      this.startHeartbeat();
    };

    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      try {
        const msg = JSON.parse(event.data) as S2CMessage;
        this.handleMessage(msg);
      } catch {
        // Ignore malformed server payload
      }
    };

    ws.onerror = () => {
      // onclose handles reconnect cleanly
    };

    ws.onclose = (ev) => {
      if (this.ws === ws) {
        this.ws = null;
      }
      this.clearHeartbeat();
      if (this.manualClose) return;

      // 4001 = Session resumed on another browser tab/connection.
      // Stop auto-reconnecting to prevent two tabs infinitely kicking each other!
      if (ev.code === 4001) {
        const s = useGameStore.getState();
        s.setConnectionStatus('disconnected');
        s.pushToast('该会话已在其他标签页打开，当前页面已断开（刷新可接管）', 'warning');
        return;
      }

      useGameStore.getState().setConnectionStatus('reconnecting');
      const delay = Math.min(
        15000,
        1000 * Math.pow(2, this.reconnectAttempt) + Math.floor(Math.random() * 400)
      );
      this.reconnectAttempt += 1;
      this.reconnectTimer = window.setTimeout(() => {
        this.openSocket();
      }, delay);
    };
  }

  private startHeartbeat(): void {
    this.clearHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.sendRaw({ type: 'PING', ts: Date.now() });
      }
    }, 25000);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private sendRaw(msg: C2SMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public send(msg: C2SMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else {
      this.outboundQueue.push(msg);
      if (!this.ws && !this.manualClose) {
        this.openSocket();
      }
    }
  }

  private handleMessage(msg: S2CMessage): void {
    const store = useGameStore.getState();

    switch (msg.type) {
      case 'PING':
        this.sendRaw({ type: 'PONG', ts: msg.ts });
        break;

      case 'PONG':
        break;

      case 'SESSION_ASSIGNED': {
        const previousToken = this.lastHelloSessionToken;
        this.lastHelloSessionToken = null;
        const sessionResetByServer = Boolean(
          previousToken && previousToken !== msg.sessionToken
        );

        store.setSessionAssigned(msg.playerId, msg.sessionToken, msg.nickname);

        if (sessionResetByServer) {
          // Server restarted or old session expired — avoid doomed REJOIN_ROOM toast
          this.pendingRejoinRoomId = null;
          saveActiveRoom(null);
          if (store.roomState || store.gameState) {
            store.clearRoomAndGame();
            store.pushToast('服务器会话已更新，请重新创建或加入房间', 'warning');
          }
          break;
        }

        if (this.pendingRejoinRoomId) {
          const roomId = this.pendingRejoinRoomId;
          this.pendingRejoinRoomId = null;
          this.sendRaw({
            type: 'REJOIN_ROOM',
            roomId,
            sessionToken: msg.sessionToken,
          });
        }
        break;
      }

      case 'ROOM_STATE':
        saveActiveRoom(msg.room.roomId);
        store.setRoomState(msg.room);
        break;

      case 'ROOM_CLOSED':
        saveActiveRoom(null);
        store.clearRoomAndGame();
        store.pushToast(msg.reason || '房间已关闭', 'warning');
        break;

      case 'GAME_STARTED':
        store.prepareNewMatch();
        store.pushToast('对局开始！请选择武将', 'success');
        break;

      case 'GAME_STATE':
        store.setGameState(msg.state);
        break;

      case 'PROMPT_REQUEST':
        store.setPendingPrompt(msg.request);
        break;

      case 'PROMPT_CLEAR':
        store.clearPromptById(msg.requestId);
        break;

      case 'PROMPT_ERROR':
        store.pushToast(msg.message || '操作不合法，请重新选择', 'error');
        break;

      case 'FX_EVENTS':
        if (msg.events.length > 0) {
          store.pushFxEvents(msg.events);
          triggerFxAudio(msg.events);
        }
        break;

      case 'GAME_OVER': {
        store.setGameOver(msg.result, msg.finalState);
        const selfId = store.session.playerId ?? msg.finalState.self.playerId;
        const won = Boolean(selfId && msg.result.winnerPlayerIds.includes(selfId));
        sfxSynth.play(won ? 'victory' : 'defeat');
        cardVoice.announceOutcome(won ? 'victory' : 'defeat');
        break;
      }

      case 'CHAT_MESSAGE':
        store.pushChatMessage(msg);
        sfxSynth.play('chat');
        break;

      case 'ERROR': {
        const lowerCode = (msg.code || '').toUpperCase();
        if (
          lowerCode.includes('NOT_FOUND') ||
          lowerCode.includes('ROOM') ||
          lowerCode.includes('REJOIN')
        ) {
          if (!store.roomState) {
            saveActiveRoom(null);
          }
        }
        store.pushToast(msg.message || '发生未知错误', 'error');
        break;
      }
    }
  }

  // ============================================================================
  // High-level Action Helpers
  // ============================================================================

  public createRoom(nickname: string, vsAi = false, config?: Partial<RoomConfig>): void {
    const cleanName = nickname.trim() || '主公';
    useGameStore.getState().setNickname(cleanName);
    this.pendingRejoinRoomId = null;
    this.send({ type: 'CREATE_ROOM', nickname: cleanName, vsAi, config });
  }

  public joinRoom(roomId: string, nickname: string): void {
    const cleanName = nickname.trim() || '主公';
    const cleanRoom = roomId.trim().toUpperCase();
    if (!cleanRoom) {
      useGameStore.getState().pushToast('请输入房间号', 'warning');
      return;
    }
    useGameStore.getState().setNickname(cleanName);
    this.pendingRejoinRoomId = null;
    this.send({ type: 'JOIN_ROOM', roomId: cleanRoom, nickname: cleanName });
  }

  public leaveRoom(): void {
    saveActiveRoom(null);
    this.pendingRejoinRoomId = null;
    this.send({ type: 'LEAVE_ROOM' });
    useGameStore.getState().clearRoomAndGame();
  }

  public updateRoomConfig(config: Partial<RoomConfig>): void {
    this.send({ type: 'UPDATE_ROOM_CONFIG', config });
  }

  public addAi(seatIndex?: number): void {
    this.send({ type: 'ADD_AI', seatIndex });
  }

  public removeAi(seatIndex: number): void {
    this.send({ type: 'REMOVE_AI', seatIndex });
  }

  public kickSeat(seatIndex: number): void {
    this.send({ type: 'KICK_SEAT', seatIndex });
  }

  public setReady(ready: boolean): void {
    this.send({ type: 'SET_READY', ready });
  }

  public startGame(): void {
    this.send({ type: 'START_GAME' });
  }

  public playAgain(): void {
    this.send({ type: 'PLAY_AGAIN' });
  }

  public returnToRoom(): void {
    this.send({ type: 'RETURN_TO_ROOM' });
  }

  public surrender(): void {
    this.send({ type: 'SURRENDER' });
  }

  public setTrustee(enabled: boolean): void {
    this.send({ type: 'SET_TRUSTEE', enabled });
  }

  public sendPromptResponse(response: InteractionResponse): void {
    this.send({ type: 'PROMPT_RESPONSE', response });
  }

  public sendPromptCancel(requestId: string): void {
    this.send({ type: 'PROMPT_CANCEL', requestId });
  }

  public sendChat(text: string, presetId?: string): void {
    this.send({ type: 'SEND_CHAT', text, presetId });
  }
}

export const wsClient = new WsClient();
