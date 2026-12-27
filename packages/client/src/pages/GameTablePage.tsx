import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  KINGDOM_NAME_ZH,
  getGeneralMeta,
  getSuitColor,
  type CardCategory,
  type CardInstance,
  type CardName,
  type ClientGameState,
  type DamageElement,
  type JudgeCardView,
  type PublicPlayerView,
  type Suit,
} from '@sgs/shared';
import { getKingdomTheme } from '../components/common/kingdomTheme';
import { sfxSynth } from '../assets/sfxSynth';
import { ActionBar } from '../components/board/ActionBar';
import { CenterStage, CentralDiscardZone } from '../components/board/CenterStage';
import { HandCardRail } from '../components/board/HandCardRail';
import { OpponentSeat, type OpponentCombatHint } from '../components/board/OpponentSeat';
import { PlayerHud, type HandSortMode } from '../components/board/PlayerHud';
import { FxOverlay } from '../components/fx/FxOverlay';
import { OrientationGuard } from '../components/layout/OrientationGuard';
import { SeatRing, getPlayerAnchorCoord } from '../components/layout/SeatRing';
import { CardPickerModal } from '../components/modals/CardPickerModal';
import { GameOverModal } from '../components/modals/GameOverModal';
import { GeneralDraftModal } from '../components/modals/GeneralDraftModal';
import { PlayerDetailModal } from '../components/modals/PlayerDetailModal';
import { useViewport } from '../hooks/useViewport';
import { wsClient } from '../net/wsClient';
import {
  buildCancelResponse,
  buildConfirmResponse,
  derivePromptInteraction,
  useGameStore,
} from '../store/useGameStore';

const CATEGORY_ORDER: Record<CardCategory, number> = {
  basic: 0,
  trick: 1,
  equip: 2,
};

const SUIT_ORDER: Record<Suit, number> = {
  spade: 0,
  heart: 1,
  club: 2,
  diamond: 3,
};

const SORT_CYCLE: HandSortMode[] = ['default', 'category', 'suit', 'rank'];

function sortHandCards(cards: CardInstance[], mode: HandSortMode): CardInstance[] {
  if (mode === 'default') return cards;
  const copy = [...cards];
  if (mode === 'category') {
    copy.sort(
      (a, b) =>
        CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] ||
        a.name.localeCompare(b.name) ||
        a.rank - b.rank
    );
  } else if (mode === 'suit') {
    copy.sort(
      (a, b) =>
        SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit] ||
        a.rank - b.rank
    );
  } else if (mode === 'rank') {
    copy.sort(
      (a, b) =>
        a.rank - b.rank || SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]
    );
  }
  return copy;
}

const DELAYED_TRICK_NAMES = new Set<CardName>([
  'lebu_sishu',
  'bingliang_cunduan',
  'shandian',
]);

function getResolvingJudgesForPlayer(
  gameState: ClientGameState | null,
  playerId: string
): JudgeCardView[] {
  if (!gameState || gameState.phase !== 'judge' || !playerId) return [];
  const items: JudgeCardView[] = [];
  for (const p of gameState.processingCards) {
    if (
      p.fromPlayerId === playerId &&
      p.virtualName &&
      DELAYED_TRICK_NAMES.has(p.virtualName)
    ) {
      items.push({
        card: p.card,
        asName: p.virtualName,
      });
    }
  }
  return items;
}

export const GameTablePage: React.FC = () => {
  const viewport = useViewport();
  const isCompact = viewport.isShort;
  const isMediumShort = viewport.isMediumShort;
  const isLarge = viewport.isLargeDesktop;
  const stackTopHud = viewport.isShort || viewport.width < 1080;

  const [sortMode, setSortMode] = useState<HandSortMode>('default');
  const [autoPassWuxieTurnKey, setAutoPassWuxieTurnKey] = useState<string | null>(null);
  const [inspectedSkill, setInspectedSkill] = useState<{
    nameZh: string;
    typeLabel: string;
    descriptionZh: string;
  } | null>(null);
  const [inspectedOpponent, setInspectedOpponent] =
    useState<PublicPlayerView | null>(null);
  const [detailPlayerId, setDetailPlayerId] = useState<string | null>(null);
  const lastAutoPassedReqIdRef = useRef<string | null>(null);

  const roomState = useGameStore((s) => s.roomState);
  const gameState = useGameStore((s) => s.gameState);
  const session = useGameStore((s) => s.session);
  const pendingPrompt = useGameStore((s) => s.pendingPrompt);
  const promptDeadlineMs = useGameStore((s) => s.promptDeadlineMs);
  const promptTotalMs = useGameStore((s) => s.promptTotalMs);
  const selection = useGameStore((s) => s.selection);
  const gameOverResult = useGameStore((s) => s.gameOverResult);
  const audioMuted = useGameStore((s) => s.audioMuted);
  const cardVoiceEnabled = useGameStore((s) => s.cardVoiceEnabled);
  const logOpen = useGameStore((s) => s.logOpen);

  const togglePlayCard = useGameStore((s) => s.togglePlayCard);
  const toggleSkillMode = useGameStore((s) => s.toggleSkillMode);
  const toggleTarget = useGameStore((s) => s.toggleTarget);
  const togglePickItem = useGameStore((s) => s.togglePickItem);
  const setSelectedGeneral = useGameStore((s) => s.setSelectedGeneral);
  const resetSelection = useGameStore((s) => s.resetSelection);
  const toggleAudioMuted = useGameStore((s) => s.toggleAudioMuted);
  const toggleCardVoiceEnabled = useGameStore((s) => s.toggleCardVoiceEnabled);
  const toggleLogOpen = useGameStore((s) => s.toggleLogOpen);
  const setLogOpen = useGameStore((s) => s.setLogOpen);

  const derived = useMemo(
    () => derivePromptInteraction(pendingPrompt, selection, gameState),
    [pendingPrompt, selection, gameState]
  );

  const selfPlayerId = gameState?.self.playerId ?? session.playerId ?? '';
  const selfPlayer =
    gameState?.players.find((p) => p.playerId === selfPlayerId) ?? null;
  const isHost = Boolean(
    session.playerId && roomState?.hostPlayerId === session.playerId
  );

  const sortedHand = useMemo(
    () => sortHandCards(gameState?.self.hand ?? [], sortMode),
    [gameState?.self.hand, sortMode]
  );

  const usableSkills = useMemo(() => {
    if (!pendingPrompt) return [];
    if (pendingPrompt.kind === 'play_phase') return pendingPrompt.usableSkills;
    if (pendingPrompt.kind === 'use_or_play_card') {
      return pendingPrompt.usableViewAsSkills;
    }
    return [];
  }, [pendingPrompt]);

  // Waiting banner text when no prompt is active for self
  const waitingText = useMemo(() => {
    if (!gameState) return '正在准备牌桌与点将…';
    if (gameOverResult) return '对局已结束';
    if (gameState.players.some((p) => p.generalId === null)) {
      return '已选定武将 · 等待对手选将揭晓…';
    }
    if (gameState.roundNumber === 0) {
      return '已锁定起手手牌 · 等待对手手气卡确认…';
    }
    if (
      gameState.thinkingPlayerId &&
      gameState.thinkingPlayerId !== selfPlayerId &&
      gameState.thinkingLabelZh
    ) {
      const thinker = gameState.players.find(
        (p) => p.playerId === gameState.thinkingPlayerId
      );
      const tName = thinker
        ? thinker.generalId
          ? getGeneralMeta(thinker.generalId).nameZh
          : thinker.nickname
        : '对手';
      return `${tName}：${gameState.thinkingLabelZh}`;
    }
    const active = gameState.players.find(
      (p) => p.playerId === gameState.activePlayerId
    );
    if (!active) return '等待对局响应…';
    if (active.playerId === selfPlayerId) {
      return '正在结算你的操作…';
    }
    const name = active.generalId
      ? getGeneralMeta(active.generalId).nameZh
      : active.nickname;
    return `等待 ${name} 行动中…`;
  }, [gameOverResult, gameState, selfPlayerId]);

  const handleConfirm = () => {
    if (!pendingPrompt || !derived.canConfirm) return;
    const response = buildConfirmResponse(pendingPrompt, selection);
    if (!response) return;
    wsClient.sendPromptResponse(response);
  };

  const handleRecast = () => {
    if (
      !pendingPrompt ||
      pendingPrompt.kind !== 'play_phase' ||
      !selection.selectedCardId
    ) {
      return;
    }
    wsClient.sendPromptResponse({
      kind: 'play_phase',
      requestId: pendingPrompt.requestId,
      action: 'recast_card',
      cardId: selection.selectedCardId,
    });
  };

  const handleCancel = () => {
    if (!pendingPrompt) return;
    if (pendingPrompt.kind === 'play_phase') {
      resetSelection();
      return;
    }
    if (selection.activeSkillKey) {
      resetSelection();
      return;
    }
    if (!pendingPrompt.cancellable) return;
    wsClient.sendPromptResponse(buildCancelResponse(pendingPrompt));
  };

  const handleEndPlayPhase = () => {
    if (!pendingPrompt || pendingPrompt.kind !== 'play_phase') return;
    wsClient.sendPromptResponse({
      kind: 'play_phase',
      requestId: pendingPrompt.requestId,
      action: 'end_phase',
    });
  };

  const handleChooseOption = (optionId: string) => {
    if (!pendingPrompt || pendingPrompt.kind !== 'choose_option') return;
    wsClient.sendPromptResponse({
      kind: 'choose_option',
      requestId: pendingPrompt.requestId,
      optionId,
    });
  };

  const handleMulligan = (redraw: boolean) => {
    if (!pendingPrompt || pendingPrompt.kind !== 'mulligan') return;
    wsClient.sendPromptResponse({
      kind: 'mulligan',
      requestId: pendingPrompt.requestId,
      redraw,
    });
  };

  useEffect(() => {
    setInspectedSkill(null);
    setInspectedOpponent(null);
    setDetailPlayerId(null);
  }, [gameState?.gameId]);

  useEffect(() => {
    if (
      pendingPrompt?.kind === 'card_picker' ||
      pendingPrompt?.kind === 'choose_general'
    ) {
      setInspectedSkill(null);
      setInspectedOpponent(null);
    }
  }, [pendingPrompt?.kind]);

  const currentTurnKey = gameState
    ? `${gameState.gameId}:${gameState.roundNumber}:${gameState.activePlayerId}`
    : null;
  const autoPassWuxieActive = Boolean(
    currentTurnKey && autoPassWuxieTurnKey === currentTurnKey
  );

  // Auto-reset skip-wuxie preference whenever turn changes
  useEffect(() => {
    if (autoPassWuxieTurnKey && autoPassWuxieTurnKey !== currentTurnKey) {
      setAutoPassWuxieTurnKey(null);
    }
  }, [autoPassWuxieTurnKey, currentTurnKey]);

  // If user enabled "本回合跳过无懈", automatically decline cancellable nullification prompts this turn
  useEffect(() => {
    if (
      !autoPassWuxieActive ||
      !pendingPrompt ||
      pendingPrompt.kind !== 'use_or_play_card' ||
      pendingPrompt.reason !== 'nullification' ||
      !pendingPrompt.cancellable
    ) {
      return;
    }
    if (lastAutoPassedReqIdRef.current === pendingPrompt.requestId) return;
    lastAutoPassedReqIdRef.current = pendingPrompt.requestId;
    wsClient.sendPromptResponse(buildCancelResponse(pendingPrompt));
  }, [autoPassWuxieActive, pendingPrompt]);

  const handleSkipWuxieThisTurn = () => {
    if (!currentTurnKey || !pendingPrompt) return;
    setAutoPassWuxieTurnKey(currentTurnKey);
    lastAutoPassedReqIdRef.current = pendingPrompt.requestId;
    wsClient.sendPromptResponse(buildCancelResponse(pendingPrompt));
  };

  const handleCardDoubleClick = (cardId: string) => {
    if (!pendingPrompt) return;
    if (pendingPrompt.kind === 'play_phase' && !selection.activeSkillKey) {
      const opt = pendingPrompt.playableCards.find((c) => c.cardId === cardId);
      if (!opt || opt.canRecast) return;
      if (!opt.needsTarget) {
        wsClient.sendPromptResponse({
          kind: 'play_phase',
          requestId: pendingPrompt.requestId,
          action: 'use_card',
          cardId,
          targetIds: [],
        });
      } else if (
        opt.minTargets === 1 &&
        opt.maxTargets === 1 &&
        opt.validTargetIds.length === 1
      ) {
        wsClient.sendPromptResponse({
          kind: 'play_phase',
          requestId: pendingPrompt.requestId,
          action: 'use_card',
          cardId,
          targetIds: [opt.validTargetIds[0]],
        });
      }
    } else if (
      pendingPrompt.kind === 'use_or_play_card' &&
      !selection.activeSkillKey &&
      pendingPrompt.validCardIds.includes(cardId)
    ) {
      wsClient.sendPromptResponse({
        kind: 'use_or_play_card',
        requestId: pendingPrompt.requestId,
        cardId,
      });
    } else if (
      pendingPrompt.kind === 'choose_cards' &&
      pendingPrompt.minCount === 1 &&
      pendingPrompt.maxCount === 1 &&
      pendingPrompt.validCardIds.includes(cardId)
    ) {
      sfxSynth.play('ui_click');
      wsClient.sendPromptResponse({
        kind: 'choose_cards',
        requestId: pendingPrompt.requestId,
        selectedCardIds: [cardId],
      });
    }
  };

  // Compute live Shousha combat preview badge (armor immunity / burst damage estimate) when targeting with 杀
  const getCombatHintForTarget = (target: PublicPlayerView): OpponentCombatHint | null => {
    if (!gameState || !selfPlayer || !pendingPrompt || pendingPrompt.kind !== 'play_phase') {
      return null;
    }
    if (!derived.validTargetIds.has(target.playerId)) return null;

    let isSha = false;
    let color: 'red' | 'black' | 'none' = 'none';
    let element: DamageElement = 'normal';
    let extraDmg = 0;

    if (derived.activeSkill?.viewAsCardName === 'sha') {
      isSha = true;
      element = derived.activeSkill.viewAsElement ?? 'normal';
      if (derived.activeSkill.skillId === 'wusheng') {
        color = 'red';
      } else if (derived.activeSkill.skillId === 'longhun') {
        color = 'red';
        element = 'fire';
        if (selection.selectedCardIds.length === 2) extraDmg += 1;
      } else if (selection.selectedCardIds.length > 0) {
        const picked = selection.selectedCardIds
          .map((id) => gameState.self.hand.find((c) => c.id === id))
          .filter((c): c is CardInstance => Boolean(c));
        const colors = new Set(picked.map((c) => getSuitColor(c.suit)));
        color = colors.size === 1 ? (colors.has('red') ? 'red' : 'black') : 'none';
      }
    } else if (derived.activePlayableCard) {
      const card = gameState.self.hand.find(
        (c) => c.id === derived.activePlayableCard?.cardId
      );
      if (card?.name === 'sha') {
        isSha = true;
        color = getSuitColor(card.suit);
        element = card.element ?? 'normal';
      }
    }

    if (!isSha) return null;

    // 谋黄忠【烈弓】: unarmed 【杀】 is coerced to normal element
    if (selfPlayer.generalId === 'mou_huangzhong' && !selfPlayer.equips.weapon) {
      element = 'normal';
    }

    const ignoresArmor = selfPlayer.equips.weapon?.name === 'qinggang_jian';
    const targetArmor = target.equips.armor?.name;

    if (!ignoresArmor && targetArmor === 'renwang_dun' && color === 'black') {
      return { text: '⚠ 仁王盾免疫黑杀', tone: 'warn' };
    }
    if (
      !ignoresArmor &&
      targetArmor === 'tengjia' &&
      element === 'normal' &&
      selfPlayer.equips.weapon?.name !== 'zhuque_yushan'
    ) {
      return { text: '⚠ 藤甲免疫普通杀', tone: 'warn' };
    }

    let dmg = 1 + extraDmg;
    if (selfPlayer.drunk) dmg += 1;
    if (selfPlayer.equips.weapon?.name === 'guding_dao' && target.handCount === 0) {
      dmg += 1;
    }
    if (selfPlayer.generalId === 'jie_xusheng') {
      const selfEquipCnt = [
        selfPlayer.equips.weapon,
        selfPlayer.equips.armor,
        selfPlayer.equips.plusHorse,
        selfPlayer.equips.minusHorse,
      ].filter(Boolean).length;
      const targetEquipCnt = [
        target.equips.weapon,
        target.equips.armor,
        target.equips.plusHorse,
        target.equips.minusHorse,
      ].filter(Boolean).length;
      if (target.handCount <= Math.max(0, selfPlayer.handCount - 1) && targetEquipCnt <= selfEquipCnt) {
        dmg += 1;
      }
    }
    if (!ignoresArmor && targetArmor === 'tengjia' && element === 'fire') {
      dmg += 1;
    }
    if (!ignoresArmor && targetArmor === 'baiyin_shizi' && dmg > 1) {
      return { text: '白银狮子限 1 伤', tone: 'info' };
    }
    if (dmg >= 2) {
      return { text: `预计 ${dmg} 伤`, tone: 'danger' };
    }
    return null;
  };

  // Compute live distance from self to any target player (for opponent tooltip / range clarity)
  const computeDistanceTo = (target: PublicPlayerView): number | null => {
    if (!gameState || !selfPlayer || target.playerId === selfPlayer.playerId) return null;
    const alive = gameState.players.filter((p) => p.alive);
    const n = alive.length;
    if (n <= 1) return null;
    const fromIdx = alive.findIndex((p) => p.playerId === selfPlayer.playerId);
    const toIdx = alive.findIndex((p) => p.playerId === target.playerId);
    if (fromIdx === -1 || toIdx === -1) return null;
    const cw = (toIdx - fromIdx + n) % n;
    const ccw = (fromIdx - toIdx + n) % n;
    let dist = Math.min(cw, ccw);
    if (selfPlayer.equips.minusHorse) dist -= 1;
    if (selfPlayer.generalId === 'jie_machao') dist -= 1;
    if (target.equips.plusHorse) dist += 1;
    return Math.max(1, dist);
  };

  // PC Shousha keyboard ergonomics: Enter confirms active action, Escape cancels / closes log
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    if (e.key === 'Escape') {
      if (logOpen) {
        setLogOpen(false);
        return;
      }
      if (
        pendingPrompt &&
        pendingPrompt.kind !== 'choose_general' &&
        pendingPrompt.kind !== 'card_picker' &&
        derived.canCancel
      ) {
        sfxSynth.play('ui_click');
        handleCancel();
      }
    } else if (e.key === 'Enter') {
      // Do not double-trigger when focus is already on an explicit HTML button (e.g. 结束出牌/牌序)
      if (e.target instanceof HTMLButtonElement) return;
      if (
        pendingPrompt &&
        pendingPrompt.kind !== 'choose_general' &&
        pendingPrompt.kind !== 'card_picker' &&
        pendingPrompt.kind !== 'choose_option' &&
        pendingPrompt.kind !== 'mulligan' &&
        derived.canConfirm
      ) {
        e.preventDefault();
        sfxSynth.play('ui_click');
        handleConfirm();
      }
    }
  };

  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const handleCycleSort = () => {
    setSortMode((curr) => {
      const nextIdx = (SORT_CYCLE.indexOf(curr) + 1) % SORT_CYCLE.length;
      return SORT_CYCLE[nextIdx];
    });
  };

  return (
    <div className="sgs-table-surface fixed inset-0 overflow-hidden select-none">
      <div className="sgs-safe-pad relative flex h-full w-full flex-col overflow-hidden">
      <OrientationGuard />

      {/* Upper Battlefield Area: SeatRing + CenterStage + Inline ActionBar */}
      <div className="relative flex flex-1 min-h-0 flex-col justify-end overflow-hidden">
        {gameState ? (
          <>
            <SeatRing
              players={gameState.players}
              selfPlayerId={selfPlayerId}
              compact={isCompact}
              renderOpponent={(player, _idx, total) => (
                <OpponentSeat
                  player={player}
                  resolvingJudges={getResolvingJudgesForPlayer(
                    gameState,
                    player.playerId
                  )}
                  isActiveTurn={gameState.activePlayerId === player.playerId}
                  thinkingLabelZh={
                    gameState.thinkingPlayerId === player.playerId
                      ? gameState.thinkingLabelZh
                      : null
                  }
                  isValidTarget={derived.validTargetIds.has(player.playerId)}
                  targetOrderIndex={selection.selectedTargetIds.indexOf(
                    player.playerId
                  )}
                  distanceFromSelf={computeDistanceTo(player)}
                  combatHint={getCombatHintForTarget(player)}
                  compact={isCompact || total >= 5}
                  mediumShort={isMediumShort}
                  large={isLarge && total < 5}
                  onSelectTarget={(pid) => {
                    sfxSynth.play('ui_click');
                    toggleTarget(pid);
                  }}
                  onInspectPlayer={(p) => {
                    if (p) setInspectedSkill(null);
                    setInspectedOpponent(p);
                  }}
                  onOpenDetail={(p) => {
                    sfxSynth.play('ui_click');
                    setInspectedSkill(null);
                    setInspectedOpponent(null);
                    setDetailPlayerId(p.playerId);
                  }}
                />
              )}
            />
            <CenterStage
              gameState={gameState}
              roomId={roomState?.roomId}
              compact={isCompact || isMediumShort}
              large={isLarge}
              stackTopHud={stackTopHud}
            />
            {/* Flex-safe band below the top opponent row: guarantees newly discarded/played cards never collide with portrait or ActionBar! */}
            <div
              className={`pointer-events-none shrink-0 ${
                isCompact
                  ? 'h-[120px]'
                  : isMediumShort
                    ? 'h-[202px]'
                    : isLarge
                      ? 'h-[282px]'
                      : 'h-[238px]'
              }`}
            />
            <CentralDiscardZone
              gameState={gameState}
              compact={isCompact || isMediumShort}
              hideWuguOverlay={
                pendingPrompt?.kind === 'card_picker' &&
                pendingPrompt.reason === 'wugu'
              }
            />
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <div className="h-10 w-10 animate-spin rounded-full border-2 border-sgs-gold/30 border-t-sgs-gold-bright" />
            <p className="font-serif text-sm tracking-widest text-[#f3d485]">
              {waitingText}
            </p>
          </div>
        )}

        {/* Shousha Inline Action Bar right ABOVE Hand Card Rail (incl. choose_option & mulligan!) */}
        <ActionBar
          prompt={pendingPrompt}
          selfRole={selfPlayer?.role}
          deadlineMs={promptDeadlineMs}
          totalMs={promptTotalMs}
          derived={derived}
          waitingText={waitingText}
          compact={isCompact}
          onConfirm={handleConfirm}
          onRecast={handleRecast}
          onCancel={handleCancel}
          onEndPlayPhase={handleEndPlayPhase}
          onChooseOption={handleChooseOption}
          onMulligan={handleMulligan}
          onSkipWuxieThisTurn={handleSkipWuxieThisTurn}
        />
      </div>

      {/* Bottom Shousha Self HUD: Left 牌序/记录 | Center Hand | Right-Adjacent Skills | Bottom-Right Portrait+Equips */}
      {gameState && selfPlayer && (
        <PlayerHud
          selfPlayer={selfPlayer}
          isActiveTurn={gameState.activePlayerId === selfPlayer.playerId}
          isValidTarget={derived.validTargetIds.has(selfPlayer.playerId)}
          targetOrderIndex={selection.selectedTargetIds.indexOf(
            selfPlayer.playerId
          )}
          usableSkills={usableSkills}
          activeSkillKey={selection.activeSkillKey}
          selectableEquipIds={derived.selectableEquipIds}
          selectedCardIds={selection.selectedCardIds}
          selectedCardId={selection.selectedCardId}
          audioMuted={audioMuted}
          cardVoiceEnabled={cardVoiceEnabled}
          resolvingJudges={getResolvingJudgesForPlayer(gameState, selfPlayerId)}
          logOpen={logOpen}
          sortMode={sortMode}
          autoPassWuxieActive={autoPassWuxieActive}
          compact={isCompact}
          large={isLarge}
          onSelectTarget={(pid) => {
            sfxSynth.play('ui_click');
            toggleTarget(pid);
          }}
          onToggleSkill={toggleSkillMode}
          onToggleEquipCard={togglePlayCard}
          onCycleSort={handleCycleSort}
          onToggleLog={toggleLogOpen}
          onToggleTrustee={() => wsClient.setTrustee(!selfPlayer.trustee)}
          onToggleAudio={toggleAudioMuted}
          onToggleCardVoice={toggleCardVoiceEnabled}
          onSurrender={() => wsClient.surrender()}
          onSendChat={(text, presetId) => wsClient.sendChat(text, presetId)}
          onClearAutoPassWuxie={() => setAutoPassWuxieTurnKey(null)}
          onOpenSelfDetail={() => {
            setInspectedSkill(null);
            setInspectedOpponent(null);
            setDetailPlayerId(selfPlayer.playerId);
          }}
          onInspectSkillChange={(sk) => {
            if (sk) setInspectedOpponent(null);
            setInspectedSkill(sk);
          }}
          handRailSlot={
            <HandCardRail
              cards={sortedHand}
              selectableCardIds={derived.selectableCardIds}
              selectedCardId={selection.selectedCardId}
              selectedCardIds={selection.selectedCardIds}
              compact={isCompact}
              large={isLarge}
              hasActivePrompt={Boolean(
                pendingPrompt &&
                  (pendingPrompt.kind === 'play_phase' ||
                    pendingPrompt.kind === 'use_or_play_card' ||
                    pendingPrompt.kind === 'choose_cards')
              )}
              onCardClick={togglePlayCard}
              onCardDoubleClick={handleCardDoubleClick}
            />
          }
        />
      )}

      {/* Top-level Skill Detail Floating Card — Shousha Screenshot 3: anchored RIGHT ABOVE self skill buttons/portrait! */}
      {inspectedSkill && (() => {
        const badgeChar = inspectedSkill.typeLabel.slice(0, 1) || '技';
        return (
          <div
            className={`fixed z-[60] rounded-lg border border-[#b89452]/75 bg-[#1b1712]/95 shadow-[0_10px_28px_rgba(0,0,0,0.85)] backdrop-blur-[2px] ${
              isCompact
                ? 'right-2 bottom-[118px] w-[min(300px,46vw)] max-h-[calc(100dvh-132px)] overflow-y-auto sgs-scroll p-2.5 pointer-events-auto'
                : `pointer-events-none right-3 w-[300px] sm:w-[320px] max-w-[44vw] max-h-[calc(100dvh-260px)] overflow-y-auto sgs-scroll p-3.5 ${
                    isLarge ? 'bottom-[242px]' : 'bottom-[212px]'
                  }`
            }`}
            onClick={isCompact ? () => setInspectedSkill(null) : undefined}
          >
            <div className="flex items-center gap-2 border-b border-sgs-gold/25 pb-1.5">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] border border-[#ffe28a]/80 bg-gradient-to-b from-[#d9a63a] to-[#8c5e14] font-serif text-[11px] font-black text-[#1c1306] shadow">
                {badgeChar}
              </span>
              <span className="font-serif text-[15px] font-bold text-[#ffe599]">
                {inspectedSkill.nameZh}
              </span>
              <span className="ml-auto rounded bg-sgs-gold/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#f3dfb4]">
                {inspectedSkill.typeLabel}
              </span>
            </div>
            <p
              className={`mt-2 leading-relaxed text-[#f7ecd7] ${
                isCompact ? 'text-[11px]' : 'text-[12.5px]'
              }`}
            >
              {inspectedSkill.descriptionZh}
            </p>
            {isCompact && (
              <div className="mt-1.5 text-right text-[10px] text-sgs-parchment/50">
                点击关闭
              </div>
            )}
          </div>
        );
      })()}

      {/* Top-level Opponent General Skill Inspector — anchored beside opponent seat without blocking central discard cards! */}
      {inspectedOpponent?.generalId && (() => {
        const oppMeta = getGeneralMeta(inspectedOpponent.generalId);
        const oppTheme = getKingdomTheme(oppMeta.kingdom);
        const oppDist = computeDistanceTo(inspectedOpponent);
        const oppCoord = gameState
          ? getPlayerAnchorCoord(
              gameState.players,
              gameState.self.playerId,
              inspectedOpponent.playerId
            )
          : { x: 50, y: 14 };
        const desktopAnchorStyle: React.CSSProperties | undefined = isCompact
          ? undefined
          : oppCoord.x >= 68
            ? {
                right: `calc(${100 - oppCoord.x}% + 96px)`,
                top: `clamp(16px, ${oppCoord.y - 10}%, calc(100dvh - 300px))`,
              }
            : oppCoord.x <= 32
              ? {
                  left: `calc(${oppCoord.x}% + 96px)`,
                  top: `clamp(16px, ${oppCoord.y - 10}%, calc(100dvh - 300px))`,
                }
              : {
                  left: `calc(${oppCoord.x}% + 104px)`,
                  top: oppCoord.y <= 20 ? '32px' : `${Math.max(12, oppCoord.y - 8)}%`,
                };
        return (
          <div
            style={desktopAnchorStyle}
            className={`fixed z-[60] rounded-lg border border-[#b89452]/75 bg-[#1b1712]/95 shadow-[0_10px_28px_rgba(0,0,0,0.85)] backdrop-blur-[2px] text-left ${
              isCompact
                ? 'left-2 top-[32px] w-[min(280px,42vw)] max-h-[calc(100dvh-152px)] overflow-y-auto sgs-scroll p-2.5 pointer-events-auto'
                : 'w-[280px] lg:w-[310px] max-w-[34vw] max-h-[calc(100dvh-260px)] overflow-y-auto sgs-scroll p-3 pointer-events-none'
            }`}
            onClick={isCompact ? () => setInspectedOpponent(null) : undefined}
          >
            <div className="flex items-center justify-between gap-2 border-b border-sgs-gold/30 pb-1.5">
              <div className="flex items-center gap-2">
                <span className={`rounded border px-1.5 py-0.5 font-serif text-xs font-bold ${oppTheme.badgeBg}`}>
                  {KINGDOM_NAME_ZH[oppMeta.kingdom]}
                </span>
                <span className="font-serif text-[15px] font-bold text-[#ffe599]">
                  {oppMeta.nameZh}
                </span>
              </div>
              <span className="font-mono text-xs font-semibold text-[#9ff2ab]">
                {inspectedOpponent.hp}/{inspectedOpponent.maxHp}
              </span>
            </div>
            <div className="mt-2 space-y-1.5">
              {oppMeta.skills.map((sk) => (
                <div
                  key={sk.id}
                  className={`leading-relaxed text-[#f5ead4] ${
                    isCompact ? 'text-[11px]' : 'text-xs'
                  }`}
                >
                  <span className="font-serif font-bold text-[#ffe599]">
                    【{sk.nameZh}】
                  </span>
                  {sk.descriptionZh}
                </div>
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-sgs-gold/20 pt-1.5 text-[10.5px] text-sgs-parchment/70">
              <span>手牌 {inspectedOpponent.handCount}/{inspectedOpponent.handLimit}</span>
              {oppDist !== null && (
                <span className="font-semibold text-[#ffe599]">距离 {oppDist}</span>
              )}
              <span>范围 {inspectedOpponent.attackRange}</span>
            </div>
            {isCompact && (
              <div className="mt-1 text-right text-[10px] text-sgs-parchment/50">
                点击关闭
              </div>
            )}
          </div>
        );
      })()}

      {/* Visual & Audio FX Overlay */}
      {gameState && (
        <FxOverlay
          players={gameState.players}
          selfPlayerId={selfPlayerId}
          compact={isCompact}
          large={isLarge}
        />
      )}

      {/* Modal 1: General Draft */}
      {pendingPrompt?.kind === 'choose_general' && (
        <GeneralDraftModal
          request={pendingPrompt}
          selfRole={selfPlayer?.role}
          deadlineMs={promptDeadlineMs}
          totalMs={promptTotalMs}
          selectedGeneralId={selection.selectedGeneralId}
          onSelect={setSelectedGeneral}
          onConfirm={(generalId) =>
            wsClient.sendPromptResponse({
              kind: 'choose_general',
              requestId: pendingPrompt.requestId,
              generalId,
            })
          }
        />
      )}

      {/* Translucent Center Tray: Multi-zone Card Picker (拆/顺/五谷/破军/魄袭) */}
      {pendingPrompt?.kind === 'card_picker' && (
        <CardPickerModal
          request={pendingPrompt}
          deadlineMs={promptDeadlineMs}
          totalMs={promptTotalMs}
          selectedPickIds={selection.selectedPickIds}
          compact={isCompact}
          onTogglePick={togglePickItem}
          onInstantPick={(pickId) =>
            wsClient.sendPromptResponse({
              kind: 'card_picker',
              requestId: pendingPrompt.requestId,
              selectedPickIds: [pickId],
            })
          }
          onConfirm={() =>
            wsClient.sendPromptResponse({
              kind: 'card_picker',
              requestId: pendingPrompt.requestId,
              selectedPickIds: [...selection.selectedPickIds],
            })
          }
          onCancel={() =>
            wsClient.sendPromptResponse(buildCancelResponse(pendingPrompt))
          }
        />
      )}

      {/* Modal 2: Game Over Victory / Defeat */}
      {gameOverResult && gameState && (
        <GameOverModal
          result={gameOverResult}
          finalState={gameState}
          selfPlayerId={selfPlayerId}
          isHost={isHost}
          onPlayAgain={() => wsClient.playAgain()}
          onReturnToRoom={() => wsClient.returnToRoom()}
          onReturnLobby={() => wsClient.leaveRoom()}
        />
      )}

      {/* Unified Click-to-Inspect Player Detail Modal (Skills + Full Equip Descriptions + Judge Zone) */}
      {detailPlayerId &&
        gameState &&
        (() => {
          const target = gameState.players.find(
            (p) => p.playerId === detailPlayerId
          );
          if (!target) return null;
          return (
            <PlayerDetailModal
              player={target}
              resolvingJudges={getResolvingJudgesForPlayer(
                gameState,
                target.playerId
              )}
              isSelf={target.playerId === selfPlayerId}
              distanceFromSelf={computeDistanceTo(target)}
              onClose={() => setDetailPlayerId(null)}
            />
          );
        })()}
      </div>
    </div>
  );
};
