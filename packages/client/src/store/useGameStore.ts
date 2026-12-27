import { create } from 'zustand';
import type {
  CardInstance,
  ClientGameState,
  FxEvent,
  GeneralId,
  InteractionRequest,
  InteractionResponse,
  PlayableCardOption,
  RoomState,
  UsableSkillOption,
  VictoryResult,
} from '@sgs/shared';
import { sfxSynth } from '../assets/sfxSynth';
import { cardVoice } from '../assets/cardVoice';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

export interface ActiveFxItem {
  event: FxEvent;
  createdAt: number;
  expiresAt: number;
}

export interface ChatBubbleItem {
  id: string;
  playerId: string;
  nickname: string;
  text: string;
  presetId?: string;
  createdAt: number;
  expiresAt: number;
}

export interface SessionInfo {
  playerId: string | null;
  sessionToken: string | null;
  nickname: string;
}

export function getSkillOptionKey(
  skill: Pick<UsableSkillOption, 'skillId' | 'viewAsCardName' | 'labelZh'>
): string {
  return `${skill.skillId}::${skill.viewAsCardName ?? ''}::${skill.labelZh}`;
}

export interface LocalSelectionState {
  /** Single selected cardId when playing/responding with a normal card. */
  selectedCardId: string | null;
  /** Multiple selected cardIds for skills or choose_cards prompts. */
  selectedCardIds: string[];
  /** Selected target playerIds (order preserved). */
  selectedTargetIds: string[];
  /** Active skill option key (skillId or skillId::viewAsCardName) when user toggled a skill button. */
  activeSkillKey: string | null;
  /** Selected pickIds inside CardPickerModal. */
  selectedPickIds: string[];
  /** Selected generalId preview inside GeneralDraftModal. */
  selectedGeneralId: GeneralId | null;
}

const EMPTY_SELECTION: LocalSelectionState = {
  selectedCardId: null,
  selectedCardIds: [],
  selectedTargetIds: [],
  activeSkillKey: null,
  selectedPickIds: [],
  selectedGeneralId: null,
};

function loadInitialNickname(): string {
  try {
    const raw = localStorage.getItem('sgs_session');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SessionInfo>;
      if (typeof parsed.nickname === 'string' && parsed.nickname.trim()) {
        return parsed.nickname.trim();
      }
    }
  } catch {
    // ignore
  }
  const suffix = Math.floor(100 + Math.random() * 900);
  return `主公${suffix}`;
}

function loadInitialSession(): SessionInfo {
  try {
    const raw = localStorage.getItem('sgs_session');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SessionInfo>;
      return {
        playerId: typeof parsed.playerId === 'string' ? parsed.playerId : null,
        sessionToken: typeof parsed.sessionToken === 'string' ? parsed.sessionToken : null,
        nickname:
          typeof parsed.nickname === 'string' && parsed.nickname.trim()
            ? parsed.nickname.trim()
            : loadInitialNickname(),
      };
    }
  } catch {
    // ignore
  }
  return {
    playerId: null,
    sessionToken: null,
    nickname: loadInitialNickname(),
  };
}

function readInviteRoomCode(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('room')?.trim().toUpperCase();
  return code && code.length >= 3 ? code : null;
}

export interface GameStoreState {
  connectionStatus: ConnectionStatus;
  session: SessionInfo;
  inviteRoomCode: string | null;
  roomState: RoomState | null;
  gameState: ClientGameState | null;
  pendingPrompt: InteractionRequest | null;
  promptDeadlineMs: number | null;
  promptTotalMs: number | null;
  selection: LocalSelectionState;
  gameOverResult: VictoryResult | null;
  fxQueue: ActiveFxItem[];
  chatBubbles: ChatBubbleItem[];
  logOpen: boolean;
  audioMuted: boolean;
  cardVoiceEnabled: boolean;
  toasts: ToastItem[];

  // Connection & Session actions
  setConnectionStatus: (status: ConnectionStatus) => void;
  setNickname: (nickname: string) => void;
  setSessionAssigned: (playerId: string, sessionToken: string, nickname: string) => void;
  clearInviteRoomCode: () => void;

  // Room & Game state actions
  setRoomState: (room: RoomState | null) => void;
  setGameState: (state: ClientGameState | null) => void;
  setGameOver: (result: VictoryResult, finalState: ClientGameState) => void;
  prepareNewMatch: () => void;
  clearRoomAndGame: () => void;

  // Prompt & Selection actions
  setPendingPrompt: (request: InteractionRequest | null) => void;
  clearPromptById: (requestId: string) => void;
  resetSelection: () => void;
  togglePlayCard: (cardId: string) => void;
  toggleSkillMode: (skillId: string) => void;
  toggleMultiCard: (cardId: string) => void;
  toggleTarget: (playerId: string) => void;
  togglePickItem: (pickId: string) => void;
  setSelectedGeneral: (generalId: GeneralId | null) => void;

  // FX, Audio & UI actions
  pushFxEvents: (events: FxEvent[]) => void;
  pruneExpiredFx: () => void;
  pushChatMessage: (msg: {
    id: string;
    playerId: string;
    nickname: string;
    text: string;
    presetId?: string;
    timestamp: number;
  }) => void;
  pruneExpiredChats: () => void;
  setLogOpen: (open: boolean) => void;
  toggleLogOpen: () => void;
  toggleAudioMuted: () => void;
  toggleCardVoiceEnabled: () => void;
  pushToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
}

function getFxDurationMs(event: FxEvent): number {
  switch (event.type) {
    case 'skill_trigger':
      return 1900;
    case 'banner':
      return 2000;
    case 'judge_result':
      return 2500;
    case 'death':
      return 2200;
    case 'line_target':
      return 1100;
    case 'damage':
    case 'heal':
      return 1500;
    case 'chain_toggle':
      return 1100;
    case 'card_use':
      return 1150;
    case 'draw_cards':
      return 1250;
    case 'discard_cards':
      return 1250;
    default:
      return 1200;
  }
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  connectionStatus: 'connecting',
  session: loadInitialSession(),
  inviteRoomCode: readInviteRoomCode(),
  roomState: null,
  gameState: null,
  pendingPrompt: null,
  promptDeadlineMs: null,
  promptTotalMs: null,
  selection: { ...EMPTY_SELECTION },
  gameOverResult: null,
  fxQueue: [],
  chatBubbles: [],
  logOpen: false,
  audioMuted: sfxSynth.isMuted(),
  cardVoiceEnabled: cardVoice.isEnabled(),
  toasts: [],

  setConnectionStatus: (status) => set({ connectionStatus: status }),

  setNickname: (nickname) =>
    set((state) => {
      const next = { ...state.session, nickname };
      try {
        localStorage.setItem('sgs_session', JSON.stringify(next));
      } catch {
        // ignore
      }
      return { session: next };
    }),

  setSessionAssigned: (playerId, sessionToken, nickname) =>
    set(() => {
      const next: SessionInfo = { playerId, sessionToken, nickname };
      try {
        localStorage.setItem('sgs_session', JSON.stringify(next));
      } catch {
        // ignore
      }
      return { session: next };
    }),

  clearInviteRoomCode: () => set({ inviteRoomCode: null }),

  setRoomState: (room) =>
    set((state) => {
      if (!room) {
        return {
          roomState: null,
          gameState: null,
          pendingPrompt: null,
          promptDeadlineMs: null,
          promptTotalMs: null,
          selection: { ...EMPTY_SELECTION },
          gameOverResult: null,
        };
      }
      // If returning to lobby (e.g. PLAY_AGAIN), reset active match artifacts
      if (room.phase === 'waiting') {
        return {
          roomState: room,
          gameState: null,
          pendingPrompt: null,
          promptDeadlineMs: null,
          promptTotalMs: null,
          selection: { ...EMPTY_SELECTION },
          gameOverResult: null,
          fxQueue: [],
          chatBubbles: [],
        };
      }
      return {
        roomState: room,
        gameOverResult: room.phase === 'finished' ? state.gameOverResult : null,
      };
    }),

  setGameState: (gameState) =>
    set((state) => ({
      gameState,
      gameOverResult: gameState?.victory ?? state.gameOverResult,
    })),

  setGameOver: (result, finalState) =>
    set({
      gameState: finalState,
      gameOverResult: result,
      pendingPrompt: null,
      promptDeadlineMs: null,
      promptTotalMs: null,
      selection: { ...EMPTY_SELECTION },
    }),

  prepareNewMatch: () =>
    set({
      gameState: null,
      pendingPrompt: null,
      promptDeadlineMs: null,
      promptTotalMs: null,
      selection: { ...EMPTY_SELECTION },
      gameOverResult: null,
      fxQueue: [],
      chatBubbles: [],
    }),

  clearRoomAndGame: () =>
    set({
      roomState: null,
      gameState: null,
      pendingPrompt: null,
      promptDeadlineMs: null,
      promptTotalMs: null,
      selection: { ...EMPTY_SELECTION },
      gameOverResult: null,
      fxQueue: [],
      chatBubbles: [],
    }),

  setPendingPrompt: (request) =>
    set(() => {
      if (!request) {
        return {
          pendingPrompt: null,
          promptDeadlineMs: null,
          promptTotalMs: null,
          selection: { ...EMPTY_SELECTION },
        };
      }

      const initialSelection: LocalSelectionState = { ...EMPTY_SELECTION };
      // Auto-select sole target when choose_target requires exactly 1 of 1
      if (
        request.kind === 'choose_target' &&
        request.minTargets === 1 &&
        request.maxTargets === 1 &&
        request.validTargetIds.length === 1
      ) {
        initialSelection.selectedTargetIds = [request.validTargetIds[0]];
      }

      return {
        pendingPrompt: request,
        promptDeadlineMs: Date.now() + Math.max(1000, request.timeoutMs),
        promptTotalMs: Math.max(1000, request.timeoutMs),
        selection: initialSelection,
      };
    }),

  clearPromptById: (requestId) =>
    set((state) => {
      if (state.pendingPrompt?.requestId !== requestId) return state;
      return {
        pendingPrompt: null,
        promptDeadlineMs: null,
        promptTotalMs: null,
        selection: { ...EMPTY_SELECTION },
      };
    }),

  resetSelection: () => set({ selection: { ...EMPTY_SELECTION } }),

  togglePlayCard: (cardId) =>
    set((state) => {
      const prompt = state.pendingPrompt;
      if (!prompt) return state;

      // If currently in skill mode during play_phase or use_or_play_card, route to multi-card picker
      if (state.selection.activeSkillKey) {
        const skills =
          prompt.kind === 'play_phase'
            ? prompt.usableSkills
            : prompt.kind === 'use_or_play_card'
              ? prompt.usableViewAsSkills
              : [];
        const skill = skills.find(
          (s) => getSkillOptionKey(s) === state.selection.activeSkillKey
        );
        if (skill) {
          return {
            selection: toggleCardForSkill(state.selection, skill, cardId, state.gameState),
          };
        }
      }

      if (prompt.kind === 'play_phase') {
        const opt = prompt.playableCards.find((c) => c.cardId === cardId);
        if (!opt) return state;
        if (state.selection.selectedCardId === cardId) {
          return { selection: { ...EMPTY_SELECTION } };
        }
        // Auto-select sole target for single-target cards in 1v1 for snappy ergonomics
        const autoTargets =
          opt.needsTarget &&
          !opt.canRecast &&
          opt.minTargets === 1 &&
          opt.maxTargets === 1 &&
          opt.validTargetIds.length === 1
            ? [opt.validTargetIds[0]]
            : [];
        return {
          selection: {
            ...EMPTY_SELECTION,
            selectedCardId: cardId,
            selectedTargetIds: autoTargets,
          },
        };
      }

      if (prompt.kind === 'use_or_play_card') {
        if (!prompt.validCardIds.includes(cardId)) return state;
        if (state.selection.selectedCardId === cardId) {
          return { selection: { ...EMPTY_SELECTION } };
        }
        return {
          selection: {
            ...EMPTY_SELECTION,
            selectedCardId: cardId,
          },
        };
      }

      if (prompt.kind === 'choose_cards') {
        if (!prompt.validCardIds.includes(cardId)) return state;
        const exists = state.selection.selectedCardIds.includes(cardId);
        if (exists) {
          return {
            selection: {
              ...state.selection,
              selectedCardIds: state.selection.selectedCardIds.filter((id) => id !== cardId),
            },
          };
        }
        // Check suit constraints if needed
        const nextIds = [...state.selection.selectedCardIds];
        if (prompt.maxCount === 1) {
          return {
            selection: {
              ...state.selection,
              selectedCardIds: [cardId],
            },
          };
        }
        if (nextIds.length >= prompt.maxCount) return state;

        const allOwnCards = getOwnSelectableCards(state.gameState);
        const clickedCard = allOwnCards.find((c) => c.id === cardId);
        if (clickedCard && nextIds.length > 0) {
          const pickedCards = nextIds
            .map((id) => allOwnCards.find((c) => c.id === id))
            .filter((c): c is CardInstance => Boolean(c));
          if (
            prompt.sameSuitRequired &&
            pickedCards.some((c) => c.suit !== clickedCard.suit)
          ) {
            return {
              selection: {
                ...state.selection,
                selectedCardIds: [cardId],
              },
            };
          }
          if (
            prompt.distinctSuitsRequired &&
            pickedCards.some((c) => c.suit === clickedCard.suit)
          ) {
            return state;
          }
        }

        nextIds.push(cardId);
        return {
          selection: {
            ...state.selection,
            selectedCardIds: nextIds,
          },
        };
      }

      return state;
    }),

  toggleSkillMode: (skillKey) =>
    set((state) => {
      const prompt = state.pendingPrompt;
      if (!prompt) return state;

      if (state.selection.activeSkillKey === skillKey) {
        return { selection: { ...EMPTY_SELECTION } };
      }

      const skills =
        prompt.kind === 'play_phase'
          ? prompt.usableSkills
          : prompt.kind === 'use_or_play_card'
            ? prompt.usableViewAsSkills
            : [];
      const skill = skills.find(
        (s) => getSkillOptionKey(s) === skillKey || s.skillId === skillKey
      );
      if (!skill) return state;

      const autoTargets =
        skill.minTargets === 1 &&
        skill.maxTargets === 1 &&
        skill.validTargetIds.length === 1
          ? [skill.validTargetIds[0]]
          : [];

      const autoCards =
        skill.minCards === 1 &&
        skill.maxCards === 1 &&
        skill.validCardIds.length === 1
          ? [skill.validCardIds[0]]
          : [];

      return {
        selection: {
          ...EMPTY_SELECTION,
          activeSkillKey: getSkillOptionKey(skill),
          selectedCardIds: autoCards,
          selectedTargetIds: autoTargets,
        },
      };
    }),

  toggleMultiCard: (cardId) => {
    get().togglePlayCard(cardId);
  },

  toggleTarget: (playerId) =>
    set((state) => {
      const prompt = state.pendingPrompt;
      if (!prompt) return state;

      let validTargetIds: string[] = [];
      let maxTargets = 0;

      if (prompt.kind === 'choose_target') {
        validTargetIds = prompt.validTargetIds;
        maxTargets = prompt.maxTargets;
      } else if (prompt.kind === 'play_phase') {
        if (state.selection.activeSkillKey) {
          const skill = prompt.usableSkills.find(
            (s) => getSkillOptionKey(s) === state.selection.activeSkillKey
          );
          if (skill) {
            validTargetIds = skill.validTargetIds;
            maxTargets = skill.maxTargets;
          }
        } else if (state.selection.selectedCardId) {
          const opt = prompt.playableCards.find(
            (c) => c.cardId === state.selection.selectedCardId
          );
          if (opt) {
            validTargetIds = opt.validTargetIds;
            maxTargets = opt.maxTargets;
          }
        }
      }

      if (maxTargets <= 0 || !validTargetIds.includes(playerId)) return state;

      const current = state.selection.selectedTargetIds;
      if (current.includes(playerId)) {
        return {
          selection: {
            ...state.selection,
            selectedTargetIds: current.filter((id) => id !== playerId),
          },
        };
      }

      if (maxTargets === 1) {
        return {
          selection: {
            ...state.selection,
            selectedTargetIds: [playerId],
          },
        };
      }

      if (current.length >= maxTargets) {
        // Slide window to keep selection responsive
        return {
          selection: {
            ...state.selection,
            selectedTargetIds: [...current.slice(1), playerId],
          },
        };
      }

      return {
        selection: {
          ...state.selection,
          selectedTargetIds: [...current, playerId],
        },
      };
    }),

  togglePickItem: (pickId) =>
    set((state) => {
      const prompt = state.pendingPrompt;
      if (!prompt || prompt.kind !== 'card_picker') return state;

      const allItems = prompt.sections.flatMap((s) => s.items);
      const item = allItems.find((i) => i.pickId === pickId);
      if (!item || item.disabled) return state;

      const current = state.selection.selectedPickIds;
      if (current.includes(pickId)) {
        return {
          selection: {
            ...state.selection,
            selectedPickIds: current.filter((id) => id !== pickId),
          },
        };
      }

      if (prompt.maxSelect === 1) {
        return {
          selection: {
            ...state.selection,
            selectedPickIds: [pickId],
          },
        };
      }

      if (current.length >= prompt.maxSelect) return state;

      // Enforce pairwise distinct suits when required (e.g. 神甘宁 魄袭)
      if (prompt.distinctSuits && item.faceUp && item.card) {
        const pickedSuits = new Set(
          current
            .map((id) => allItems.find((i) => i.pickId === id))
            .filter((i) => i?.faceUp && i.card)
            .map((i) => i!.card!.suit)
        );
        if (pickedSuits.has(item.card.suit)) {
          return state;
        }
      }

      return {
        selection: {
          ...state.selection,
          selectedPickIds: [...current, pickId],
        },
      };
    }),

  setSelectedGeneral: (generalId) =>
    set((state) => ({
      selection: {
        ...state.selection,
        selectedGeneralId: generalId,
      },
    })),

  pushFxEvents: (events) =>
    set((state) => {
      const now = Date.now();
      const additions: ActiveFxItem[] = events.map((event) => ({
        event,
        createdAt: now,
        expiresAt: now + getFxDurationMs(event),
      }));
      const kept = state.fxQueue.filter((item) => item.expiresAt > now);
      return { fxQueue: [...kept, ...additions].slice(-24) };
    }),

  pruneExpiredFx: () =>
    set((state) => {
      const now = Date.now();
      const next = state.fxQueue.filter((item) => item.expiresAt > now);
      if (next.length === state.fxQueue.length) return state;
      return { fxQueue: next };
    }),

  pushChatMessage: (msg) =>
    set((state) => {
      const now = Date.now();
      const nextBubble: ChatBubbleItem = {
        id: msg.id,
        playerId: msg.playerId,
        nickname: msg.nickname,
        text: msg.text,
        presetId: msg.presetId,
        createdAt: now,
        expiresAt: now + 4200,
      };
      // Replace any existing bubble from the same speaker so bubbles never stack awkwardly
      const kept = state.chatBubbles.filter(
        (b) => b.expiresAt > now && b.playerId !== msg.playerId
      );
      return { chatBubbles: [...kept, nextBubble].slice(-12) };
    }),

  pruneExpiredChats: () =>
    set((state) => {
      const now = Date.now();
      const next = state.chatBubbles.filter((b) => b.expiresAt > now);
      if (next.length === state.chatBubbles.length) return state;
      return { chatBubbles: next };
    }),

  setLogOpen: (open) => set({ logOpen: open }),
  toggleLogOpen: () => set((state) => ({ logOpen: !state.logOpen })),

  toggleAudioMuted: () => {
    const muted = sfxSynth.toggleMute();
    set({ audioMuted: muted });
  },

  toggleCardVoiceEnabled: () => {
    const enabled = cardVoice.toggleEnabled();
    set({ cardVoiceEnabled: enabled });
  },

  pushToast: (message, tone = 'info') => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({
      toasts: [...state.toasts.slice(-3), { id, message, tone }],
    }));
    window.setTimeout(() => {
      get().dismissToast(id);
    }, 3600);
  },

  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
}));

// ============================================================================
// Pure Selection & Response Validation Helpers
// ============================================================================

export function getOwnSelectableCards(gameState: ClientGameState | null): CardInstance[] {
  if (!gameState) return [];
  const hand = gameState.self.hand;
  const selfPub = gameState.players.find((p) => p.playerId === gameState.self.playerId);
  const equips: CardInstance[] = [];
  if (selfPub) {
    if (selfPub.equips.weapon) equips.push(selfPub.equips.weapon);
    if (selfPub.equips.armor) equips.push(selfPub.equips.armor);
    if (selfPub.equips.plusHorse) equips.push(selfPub.equips.plusHorse);
    if (selfPub.equips.minusHorse) equips.push(selfPub.equips.minusHorse);
  }
  return [...hand, ...equips];
}

function toggleCardForSkill(
  selection: LocalSelectionState,
  skill: UsableSkillOption,
  cardId: string,
  gameState: ClientGameState | null
): LocalSelectionState {
  if (!skill.validCardIds.includes(cardId)) return selection;

  const current = selection.selectedCardIds;
  if (current.includes(cardId)) {
    return {
      ...selection,
      selectedCardIds: current.filter((id) => id !== cardId),
    };
  }

  if (skill.maxCards === 1) {
    return {
      ...selection,
      selectedCardIds: [cardId],
    };
  }

  if (skill.sameSuitRequired && current.length > 0) {
    const allOwn = getOwnSelectableCards(gameState);
    const clicked = allOwn.find((c) => c.id === cardId);
    const first = allOwn.find((c) => c.id === current[0]);
    if (clicked && first && clicked.suit !== first.suit) {
      // Switch suit cleanly
      return {
        ...selection,
        selectedCardIds: [cardId],
      };
    }
  }

  if (current.length >= skill.maxCards) return selection;

  return {
    ...selection,
    selectedCardIds: [...current, cardId],
  };
}

export interface PromptInteractionDerived {
  activePlayableCard: PlayableCardOption | null;
  activeSkill: UsableSkillOption | null;
  selectableCardIds: Set<string>;
  selectableEquipIds: Set<string>;
  validTargetIds: Set<string>;
  canConfirm: boolean;
  canRecast: boolean;
  canCancel: boolean;
  canEndPlayPhase: boolean;
  confirmLabel: string;
}

export function derivePromptInteraction(
  prompt: InteractionRequest | null,
  selection: LocalSelectionState,
  gameState: ClientGameState | null
): PromptInteractionDerived {
  const empty: PromptInteractionDerived = {
    activePlayableCard: null,
    activeSkill: null,
    selectableCardIds: new Set(),
    selectableEquipIds: new Set(),
    validTargetIds: new Set(),
    canConfirm: false,
    canRecast: false,
    canCancel: false,
    canEndPlayPhase: false,
    confirmLabel: '确定',
  };
  if (!prompt) return empty;

  const ownCards = getOwnSelectableCards(gameState);
  const handIdSet = new Set(gameState?.self.hand.map((c) => c.id) ?? []);

  if (prompt.kind === 'play_phase') {
    if (selection.activeSkillKey) {
      const skill =
        prompt.usableSkills.find(
          (s) => getSkillOptionKey(s) === selection.activeSkillKey
        ) ?? null;
      if (skill) {
        let validIds = skill.validCardIds;
        if (skill.sameSuitRequired && selection.selectedCardIds.length > 0) {
          const first = ownCards.find((c) => c.id === selection.selectedCardIds[0]);
          if (first) {
            validIds = validIds.filter((id) => {
              const c = ownCards.find((x) => x.id === id);
              return !c || c.suit === first.suit;
            });
          }
        }
        const selectableCardIds = new Set(validIds.filter((id) => handIdSet.has(id)));
        const selectableEquipIds = new Set(
          skill.allowEquipCards ? validIds.filter((id) => !handIdSet.has(id)) : []
        );
        const cardsOk =
          selection.selectedCardIds.length >= skill.minCards &&
          selection.selectedCardIds.length <= skill.maxCards;
        const targetsOk =
          selection.selectedTargetIds.length >= skill.minTargets &&
          selection.selectedTargetIds.length <= skill.maxTargets;
        return {
          activePlayableCard: null,
          activeSkill: skill,
          selectableCardIds,
          selectableEquipIds,
          validTargetIds: new Set(skill.maxTargets > 0 ? skill.validTargetIds : []),
          canConfirm: cardsOk && targetsOk,
          canRecast: false,
          canCancel: true,
          canEndPlayPhase: true,
          confirmLabel: `发动「${skill.labelZh}」`,
        };
      }
    }

    const activeCard =
      prompt.playableCards.find((c) => c.cardId === selection.selectedCardId) ?? null;
    const selectableCardIds = new Set(prompt.playableCards.map((c) => c.cardId));

    let canConfirm = false;
    let canRecast = false;
    const validTargetIds = new Set<string>();

    if (activeCard) {
      canRecast = Boolean(activeCard.canRecast);
      if (activeCard.needsTarget) {
        activeCard.validTargetIds.forEach((id) => validTargetIds.add(id));
        canConfirm =
          selection.selectedTargetIds.length >= activeCard.minTargets &&
          selection.selectedTargetIds.length <= activeCard.maxTargets;
      } else {
        canConfirm = true;
      }
    }

    return {
      activePlayableCard: activeCard,
      activeSkill: null,
      selectableCardIds,
      selectableEquipIds: new Set(),
      validTargetIds,
      canConfirm,
      canRecast,
      canCancel: Boolean(activeCard),
      canEndPlayPhase: true,
      confirmLabel: activeCard ? '使用' : '确定',
    };
  }

  if (prompt.kind === 'use_or_play_card') {
    if (selection.activeSkillKey) {
      const skill =
        prompt.usableViewAsSkills.find(
          (s) => getSkillOptionKey(s) === selection.activeSkillKey
        ) ?? null;
      if (skill) {
        let validIds = skill.validCardIds;
        if (skill.sameSuitRequired && selection.selectedCardIds.length > 0) {
          const first = ownCards.find((c) => c.id === selection.selectedCardIds[0]);
          if (first) {
            validIds = validIds.filter((id) => {
              const c = ownCards.find((x) => x.id === id);
              return !c || c.suit === first.suit;
            });
          }
        }
        const selectableCardIds = new Set(
          validIds.filter((id) => handIdSet.has(id))
        );
        const selectableEquipIds = new Set(
          skill.allowEquipCards
            ? validIds.filter((id) => !handIdSet.has(id))
            : []
        );
        const cardsOk =
          selection.selectedCardIds.length >= skill.minCards &&
          selection.selectedCardIds.length <= skill.maxCards;
        return {
          ...empty,
          activeSkill: skill,
          selectableCardIds,
          selectableEquipIds,
          canConfirm: cardsOk,
          canCancel: true,
          confirmLabel: `发动「${skill.labelZh}」`,
        };
      }
    }

    const selectableCardIds = new Set(
      prompt.validCardIds.filter((id) => handIdSet.has(id))
    );
    const selectableEquipIds = new Set(
      prompt.validCardIds.filter((id) => !handIdSet.has(id))
    );
    const isDiscardResponse =
      prompt.reason === 'huogong_discard' || prompt.reason === 'tieqi_discard';
    return {
      ...empty,
      selectableCardIds,
      selectableEquipIds,
      canConfirm: Boolean(
        selection.selectedCardId && prompt.validCardIds.includes(selection.selectedCardId)
      ),
      canCancel: prompt.cancellable,
      confirmLabel: isDiscardResponse
        ? '弃置'
        : prompt.usage === 'play'
          ? '打出'
          : '使用',
    };
  }

  if (prompt.kind === 'choose_cards') {
    const allowHand = prompt.zones.includes('hand');
    const allowEquip = prompt.zones.includes('equip');
    const pickedCards = selection.selectedCardIds
      .map((id) => ownCards.find((c) => c.id === id))
      .filter((c): c is CardInstance => Boolean(c));
    const pickedSuits = new Set(pickedCards.map((c) => c.suit));

    let validIds = prompt.validCardIds;
    if (pickedCards.length > 0) {
      if (prompt.sameSuitRequired) {
        const requiredSuit = pickedCards[0].suit;
        validIds = validIds.filter((id) => {
          if (selection.selectedCardIds.includes(id)) return true;
          const c = ownCards.find((x) => x.id === id);
          return !c || c.suit === requiredSuit;
        });
      } else if (prompt.distinctSuitsRequired) {
        validIds = validIds.filter((id) => {
          if (selection.selectedCardIds.includes(id)) return true;
          const c = ownCards.find((x) => x.id === id);
          return !c || !pickedSuits.has(c.suit);
        });
      }
    }

    const selectableCardIds = new Set(
      allowHand ? validIds.filter((id) => handIdSet.has(id)) : []
    );
    const selectableEquipIds = new Set(
      allowEquip ? validIds.filter((id) => !handIdSet.has(id)) : []
    );
    const countOk =
      selection.selectedCardIds.length >= prompt.minCount &&
      selection.selectedCardIds.length <= prompt.maxCount;
    const suitRuleOk =
      (!prompt.sameSuitRequired || pickedSuits.size <= 1) &&
      (!prompt.distinctSuitsRequired || pickedSuits.size === pickedCards.length);
    return {
      ...empty,
      selectableCardIds,
      selectableEquipIds,
      canConfirm: countOk && suitRuleOk,
      canCancel: prompt.cancellable,
      confirmLabel:
        prompt.reason === 'discard_phase' || prompt.reason === 'discard_cost'
          ? `弃置 (${selection.selectedCardIds.length}/${prompt.minCount})`
          : `确定 (${selection.selectedCardIds.length}/${prompt.maxCount})`,
    };
  }

  if (prompt.kind === 'choose_target') {
    const countOk =
      selection.selectedTargetIds.length >= prompt.minTargets &&
      selection.selectedTargetIds.length <= prompt.maxTargets;
    return {
      ...empty,
      validTargetIds: new Set(prompt.validTargetIds),
      canConfirm: countOk,
      canCancel: prompt.cancellable,
      confirmLabel: `确认目标 (${selection.selectedTargetIds.length}/${prompt.maxTargets})`,
    };
  }

  return {
    ...empty,
    canCancel: prompt.cancellable,
  };
}

export function buildConfirmResponse(
  prompt: InteractionRequest,
  selection: LocalSelectionState
): InteractionResponse | null {
  switch (prompt.kind) {
    case 'play_phase': {
      if (selection.activeSkillKey) {
        const skill = prompt.usableSkills.find(
          (s) => getSkillOptionKey(s) === selection.activeSkillKey
        );
        if (!skill) return null;
        return {
          kind: 'play_phase',
          requestId: prompt.requestId,
          action: 'use_skill',
          skillId: skill.skillId,
          selectedCardIds: [...selection.selectedCardIds],
          targetIds: [...selection.selectedTargetIds],
          viewAsCardName: skill.viewAsCardName,
        };
      }
      if (!selection.selectedCardId) return null;
      return {
        kind: 'play_phase',
        requestId: prompt.requestId,
        action: 'use_card',
        cardId: selection.selectedCardId,
        targetIds: [...selection.selectedTargetIds],
      };
    }

    case 'use_or_play_card': {
      if (selection.activeSkillKey) {
        const skill = prompt.usableViewAsSkills.find(
          (s) => getSkillOptionKey(s) === selection.activeSkillKey
        );
        if (!skill) return null;
        return {
          kind: 'use_or_play_card',
          requestId: prompt.requestId,
          skillId: skill.skillId,
          selectedCardIds: [...selection.selectedCardIds],
          viewAsCardName: skill.viewAsCardName,
        };
      }
      if (!selection.selectedCardId) return null;
      return {
        kind: 'use_or_play_card',
        requestId: prompt.requestId,
        cardId: selection.selectedCardId,
      };
    }

    case 'choose_cards':
      return {
        kind: 'choose_cards',
        requestId: prompt.requestId,
        selectedCardIds: [...selection.selectedCardIds],
      };

    case 'choose_target':
      return {
        kind: 'choose_target',
        requestId: prompt.requestId,
        targetIds: [...selection.selectedTargetIds],
      };

    case 'card_picker':
      return {
        kind: 'card_picker',
        requestId: prompt.requestId,
        selectedPickIds: [...selection.selectedPickIds],
      };

    case 'choose_general':
      if (!selection.selectedGeneralId) return null;
      return {
        kind: 'choose_general',
        requestId: prompt.requestId,
        generalId: selection.selectedGeneralId,
      };

    default:
      return null;
  }
}

export function buildCancelResponse(prompt: InteractionRequest): InteractionResponse {
  switch (prompt.kind) {
    case 'play_phase':
      return {
        kind: 'play_phase',
        requestId: prompt.requestId,
        action: 'end_phase',
      };
    case 'use_or_play_card':
      return {
        kind: 'use_or_play_card',
        requestId: prompt.requestId,
        cancelled: true,
      };
    case 'choose_cards':
      return {
        kind: 'choose_cards',
        requestId: prompt.requestId,
        cancelled: true,
        selectedCardIds: [],
      };
    case 'choose_target':
      return {
        kind: 'choose_target',
        requestId: prompt.requestId,
        cancelled: true,
        targetIds: [],
      };
    case 'choose_option':
      return {
        kind: 'choose_option',
        requestId: prompt.requestId,
        cancelled: true,
        optionId: '',
      };
    case 'card_picker':
      return {
        kind: 'card_picker',
        requestId: prompt.requestId,
        cancelled: true,
        selectedPickIds: [],
      };
    case 'choose_general':
      return {
        kind: 'choose_general',
        requestId: prompt.requestId,
        cancelled: true,
        generalId: prompt.candidateGeneralIds[0] ?? 'blank',
      };
    case 'mulligan':
      return {
        kind: 'mulligan',
        requestId: prompt.requestId,
        redraw: false,
      };
  }
}
