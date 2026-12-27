import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  TURN_PHASE_NAME_ZH,
  getGeneralMeta,
  type CardCategory,
  type ClientGameState,
  type DiscardCardEntry,
  type GameLogEntry,
} from '@sgs/shared';
import { Archive, Filter, Layers, ScrollText, X } from 'lucide-react';
import { sfxSynth } from '../../assets/sfxSynth';
import { useGameStore } from '../../store/useGameStore';
import { CardView } from '../common/CardView';

interface CenterStageProps {
  gameState: ClientGameState;
  roomId?: string | null;
  compact?: boolean;
  large?: boolean;
  stackTopHud?: boolean;
}

const LOG_COLOR: Record<GameLogEntry['category'], string> = {
  system: 'text-sgs-parchment/65',
  action: 'text-sgs-parchment/95',
  damage: 'text-[#ff8a82] font-medium',
  skill: 'text-[#f3d485] font-medium',
  judge: 'text-[#9bc5ff]',
  death: 'text-[#ff5952] font-bold',
};

function formatClock(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export const CenterStage: React.FC<CenterStageProps> = ({
  gameState,
  roomId,
  compact = false,
  large = false,
}) => {
  const logOpen = useGameStore((s) => s.logOpen);
  const setLogOpen = useGameStore((s) => s.setLogOpen);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const [clockText, setClockText] = useState(formatClock);
  const [discardModalOpen, setDiscardModalOpen] = useState(false);
  const [discardFilter, setDiscardFilter] = useState<'all' | CardCategory>('all');

  useEffect(() => {
    const id = window.setInterval(() => setClockText(formatClock()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (logOpen) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [gameState.logs.length, logOpen]);

  useEffect(() => {
    if (!discardModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setDiscardModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [discardModalOpen]);

  const activePlayer = gameState.players.find(
    (p) => p.playerId === gameState.activePlayerId
  );
  const activeLabel = activePlayer
    ? activePlayer.generalId
      ? getGeneralMeta(activePlayer.generalId).nameZh
      : activePlayer.nickname
    : '—';

  const processing = gameState.processingCards;
  const fullDiscardHistory = useMemo<DiscardCardEntry[]>(() => {
    if (gameState.discardHistory && gameState.discardHistory.length > 0) {
      return [...gameState.discardHistory].reverse();
    }
    return [...gameState.topDiscardCards].reverse().map((card) => ({
      card,
      roundNumber: gameState.roundNumber,
      actionZh: '弃置',
    }));
  }, [gameState.discardHistory, gameState.topDiscardCards, gameState.roundNumber]);

  const filteredDiscardHistory = useMemo(() => {
    if (discardFilter === 'all') return fullDiscardHistory;
    return fullDiscardHistory.filter((e) => e.card.category === discardFilter);
  }, [discardFilter, fullDiscardHistory]);

  // Recent visible table trail (exclude cards already displayed in processingCards)
  const processingIds = new Set(processing.map((p) => p.card.id));
  const recentTrail = useMemo(() => {
    const source = gameState.recentTableCards ?? gameState.discardHistory ?? [];
    return source
      .filter((entry) => !processingIds.has(entry.card.id))
      .slice(compact ? -3 : -6);
  }, [gameState.recentTableCards, gameState.discardHistory, compact, processing]);

  return (
    <>
      {/* TOP-LEFT Shousha Cloud-Scroll Status Bar */}
      <div
        className={`pointer-events-auto absolute left-0 top-0 z-20 flex items-center rounded-br-xl sgs-top-bar ${
          compact ? 'gap-1.5 px-2 py-0.5 text-[10px]' : 'gap-2 px-3 py-1'
        }`}
      >
        <span
          className={`font-serif font-bold tracking-wider text-[#f3d485] ${
            compact ? 'text-[10.5px]' : 'text-xs sm:text-sm'
          }`}
        >
          {compact ? '1v1' : '军争 1v1'}
        </span>
        {roomId && (
          <>
            <span className="h-3 w-px bg-[#b89454]/45" />
            <span className={`font-mono text-[#e8d9be]/85 ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
              {compact ? roomId : `房号 ${roomId}`}
            </span>
          </>
        )}
        <span className="h-3 w-px bg-[#b89454]/45" />
        <span
          className={`truncate text-[#f5e7ca] ${
            compact ? 'max-w-[54px] text-[10px]' : 'max-w-[82px] text-[11px]'
          }`}
        >
          {activeLabel}
        </span>
        <span className="rounded bg-[#b88936]/30 border border-[#e6c87a]/45 px-1.5 py-[0.5px] text-[9.5px] font-semibold text-[#ffe599] whitespace-nowrap">
          {TURN_PHASE_NAME_ZH[gameState.phase]}
        </span>
      </div>

      {/* TOP-RIGHT Shousha Clock, Round, Draw Pile Tile & Clickable Public Discard Pile */}
      <div
        className={`pointer-events-auto absolute right-0 top-0 z-20 flex items-center rounded-bl-xl sgs-top-bar ${
          compact ? 'gap-1.5 px-2 py-0.5' : 'gap-2 px-3 py-1'
        }`}
      >
        {!compact && (
          <span className="hidden sm:inline font-mono text-xs text-[#e8d8ba]/85">
            {clockText}
          </span>
        )}
        <span
          className={`font-serif font-bold text-[#f3d485] whitespace-nowrap ${
            compact ? 'text-[10.5px]' : 'text-xs sm:text-sm'
          }`}
        >
          第{Math.max(1, gameState.roundNumber)}轮
        </span>

        {/* Iconic Shousha stacked draw-pile counter card */}
        <div
          title={`牌堆剩余 ${gameState.drawPileCount} 张`}
          className={`flex items-center gap-1 rounded border border-[#c9a356]/70 bg-gradient-to-b from-[#45321e] to-[#23180e] shadow ${
            compact ? 'px-1.5 py-[1px]' : 'px-2 py-0.5'
          }`}
        >
          <Layers className="h-3 w-3 text-[#f3d485]" />
          <span className={`font-mono font-extrabold text-[#fff2d1] ${compact ? 'text-[10.5px]' : 'text-xs'}`}>
            {gameState.drawPileCount}
          </span>
        </div>

        {/* Clickable Public Discard Pile Button (opens full discard pile inspector!) */}
        <button
          type="button"
          onClick={() => {
            sfxSynth.play('ui_click');
            setDiscardModalOpen(true);
          }}
          title="点击查看全场公开出牌堆 / 弃牌堆"
          className={`inline-flex items-center gap-1 rounded border border-[#d6ae5e]/80 bg-gradient-to-b from-[#543c22] to-[#2c1f12] font-bold text-[#ffe599] shadow transition hover:border-[#ffe599] hover:brightness-110 active:scale-95 ${
            compact ? 'px-1.5 py-[1px] text-[10.5px]' : 'px-2 py-0.5 text-xs'
          }`}
        >
          <Archive className="h-3 w-3 text-[#f3d485]" />
          {!compact && <span>弃牌堆</span>}
          <span className={`rounded bg-black/45 px-1 font-mono text-[#fff4d6] ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
            {gameState.discardPileCount}
          </span>
        </button>
      </div>

      {/* CENTRAL PUBLIC PLAY ZONE: Active Resolving Cards + Recent Played/Discarded Trail */}
      <div
        className={`pointer-events-none absolute inset-x-0 z-10 flex -translate-y-1/2 flex-col items-center justify-center ${
          compact
            ? 'top-[150px] px-4 scale-[0.86]'
            : large
              ? 'top-[58%] px-16'
              : 'top-[63%] px-16'
        }`}
      >
        {processing.length > 0 || recentTrail.length > 0 ? (
          <div className="flex flex-wrap items-end justify-center gap-1.5 sm:gap-2.5">
            {/* Recent played/discarded trail (crisp & visible so AI actions never vanish unseen!) */}
            {recentTrail.map((entry, idx) => (
              <div
                key={`trail_${entry.card.id}_${idx}`}
                className="flex flex-col items-center gap-0.5 opacity-90 transition-all"
              >
                <CardView
                  card={entry.card}
                  virtualName={entry.virtualName}
                  virtualElement={entry.virtualElement}
                  size={compact ? 'xs' : 'sm'}
                  badgeText={entry.actionZh}
                />
                {entry.fromLabelZh && (
                  <span className="max-w-[74px] truncate rounded bg-[#18120c]/95 px-1.5 py-[0.5px] text-[9.5px] font-semibold text-[#f3dfb4] border border-[#b59150]/65 shadow">
                    {entry.fromLabelZh}
                  </span>
                )}
              </div>
            ))}

            {/* Actively resolving processing cards (slightly highlighted in front) */}
            {processing.slice(-5).map((item, idx) => {
              const actor = item.fromPlayerId
                ? gameState.players.find((p) => p.playerId === item.fromPlayerId)
                : null;
              const actorName = actor
                ? actor.generalId
                  ? getGeneralMeta(actor.generalId).nameZh
                  : actor.nickname
                : undefined;
              return (
                <div
                  key={`proc_${item.card.id}_${idx}`}
                  className="animate-card-pop flex flex-col items-center gap-0.5"
                >
                  <div className="rounded-md ring-2 ring-[#ffe184]/85 shadow-[0_0_16px_rgba(255,214,102,0.55)]">
                    <CardView
                      card={item.card}
                      virtualName={item.virtualName}
                      virtualElement={item.virtualElement}
                      size={compact ? 'xs' : 'sm'}
                      badgeText={item.labelZh ?? '结算中'}
                    />
                  </div>
                  {actorName && (
                    <span className="rounded bg-[#261a0e]/95 px-1.5 py-[0.5px] text-[9.5px] font-bold text-[#ffe599] border border-[#f0cc75]/70 shadow">
                      {actorName}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-full border border-[#c8a253]/25 bg-[#1a130c]/40 px-5 py-1 font-serif text-xs sm:text-sm tracking-[0.35em] text-[#f3d485]/45 backdrop-blur-[1px]">
            军 争 天 下
          </div>
        )}
      </div>

      {/* PUBLIC FULL DISCARD PILE MODAL (Everyone can view all discarded/played cards!) */}
      {discardModalOpen && (
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 backdrop-blur-[2px]"
          onClick={() => setDiscardModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="sgs-panel flex max-h-[82dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sgs-gold/30 bg-[#1e160f]/95 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <Archive className="h-4 w-4 text-[#f3d485]" />
                <h3 className="font-serif text-base font-bold text-[#f3d485]">
                  公共弃牌堆 / 出牌历史（共 {gameState.discardPileCount} 张）
                </h3>
                <span className="text-[11px] text-sgs-parchment/60">
                  最新置入在前 · 全场可见
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-sgs-gold/70" />
                {(
                  [
                    { key: 'all', label: '全部' },
                    { key: 'basic', label: '基本' },
                    { key: 'trick', label: '锦囊' },
                    { key: 'equip', label: '装备' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => {
                      sfxSynth.play('ui_click');
                      setDiscardFilter(tab.key);
                    }}
                    className={`rounded border px-2 py-0.5 text-xs font-medium transition ${
                      discardFilter === tab.key
                        ? 'border-[#ffe28a] bg-[#b88936]/30 text-[#ffe599]'
                        : 'border-sgs-border/50 bg-[#1a140f] text-sgs-parchment/70 hover:border-sgs-gold/60'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setDiscardModalOpen(false)}
                  className="ml-1 rounded p-1 text-sgs-parchment/70 hover:bg-white/10 hover:text-white"
                  aria-label="关闭弃牌堆"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="sgs-scroll flex-1 overflow-y-auto p-4">
              {filteredDiscardHistory.length === 0 ? (
                <div className="py-12 text-center font-serif text-sm text-sgs-parchment/50">
                  暂无符合条件的已打出 / 弃置牌
                </div>
              ) : (
                <div className="flex flex-wrap gap-2.5">
                  {filteredDiscardHistory.map((entry, idx) => (
                    <div
                      key={`dh_${entry.card.id}_${idx}`}
                      className="flex flex-col items-center gap-1 rounded-lg border border-sgs-gold/20 bg-[#16100b]/80 p-1.5"
                    >
                      <CardView
                        card={entry.card}
                        virtualName={entry.virtualName}
                        virtualElement={entry.virtualElement}
                        size="sm"
                        badgeText={entry.actionZh}
                      />
                      <div className="flex max-w-[74px] flex-col items-center text-center leading-tight">
                        <span className="max-w-full truncate text-[10px] font-semibold text-[#f3d485]">
                          {entry.fromLabelZh ?? '系统'}
                        </span>
                        <span className="text-[9px] text-sgs-parchment/55">
                          第 {Math.max(1, entry.roundNumber)} 轮
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* BATTLE LOG DRAWER (Toggled by bottom-left 「记录」 button like Shousha!) */}
      {logOpen && (
        <aside
          className={`pointer-events-auto absolute left-20 top-11 z-30 flex w-[270px] sm:w-[320px] flex-col rounded-xl sgs-panel overflow-hidden ${
            compact ? 'bottom-[120px]' : 'bottom-[168px]'
          }`}
        >
          <div className="flex items-center justify-between border-b border-sgs-gold/25 bg-[#1e160f]/95 px-3 py-2">
            <div className="flex items-center gap-1.5">
              <ScrollText className="h-3.5 w-3.5 text-[#f3d485]" />
              <span className="font-serif text-xs font-bold tracking-wider text-[#f3d485]">
                出牌记录 / 战报
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLogOpen(false)}
              className="rounded p-0.5 text-sgs-parchment/60 hover:bg-white/10 hover:text-sgs-parchment"
              aria-label="关闭战报"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="sgs-scroll flex-1 space-y-1.5 overflow-y-auto p-2.5 text-[11px] leading-relaxed">
            {gameState.logs.length === 0 ? (
              <p className="py-6 text-center text-sgs-parchment/40">暂无战报记录</p>
            ) : (
              gameState.logs.slice(-80).map((entry) => (
                <div
                  key={entry.id}
                  className={`border-b border-white/5 pb-1 last:border-b-0 ${LOG_COLOR[entry.category]}`}
                >
                  {entry.text}
                </div>
              ))
            )}
            <div ref={logEndRef} />
          </div>
        </aside>
      )}
    </>
  );
};
