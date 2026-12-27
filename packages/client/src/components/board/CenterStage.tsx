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

export interface CentralDiscardZoneProps {
  gameState: ClientGameState;
  compact?: boolean;
  /** Hide the expanded 五谷 row while the player's own interactive card_picker modal is open. */
  hideWuguOverlay?: boolean;
}

/**
 * Shousha central battlefield zone showing cards currently resolving AND cards
 * that just entered the discard pile / table (e.g. "苏越 重铸", "界大乔 对 孙权").
 * When 五谷丰登 reveals cards into `processingCards`, displays them directly as
 * an enlarged frameless horizontal row (with a top-right temporary collapse button)
 * so players clearly see every card available when deciding 无懈可击 or waiting.
 */
export const CentralDiscardZone: React.FC<CentralDiscardZoneProps> = ({
  gameState,
  compact = false,
  hideWuguOverlay = false,
}) => {
  const [wuguCollapsed, setWuguCollapsed] = useState(false);

  const processing = gameState.processingCards;
  const wuguCards = useMemo(
    () =>
      processing.filter(
        (p) => p.labelZh === '五谷丰登' && p.virtualName !== 'wugu_fengdeng'
      ),
    [processing]
  );
  const wuguKey = useMemo(
    () => wuguCards.map((c) => c.card.id).join(','),
    [wuguCards]
  );

  // Auto-expand whenever a new 五谷丰登 pool appears (reset when cleared)
  const prevWuguLenRef = useRef(0);
  useEffect(() => {
    if (prevWuguLenRef.current === 0 && wuguCards.length > 0) {
      setWuguCollapsed(false);
    }
    prevWuguLenRef.current = wuguCards.length;
  }, [wuguCards.length, wuguKey]);

  const processingIds = useMemo(
    () => new Set(processing.map((p) => p.card.id)),
    [processing]
  );

  // Show cards that just entered discard pile / table (keep up to 6 on desktop, 4 on compact)
  const recentTrail = useMemo(() => {
    const source = gameState.recentTableCards ?? gameState.discardHistory ?? [];
    return source
      .filter((entry) => !processingIds.has(entry.card.id))
      .slice(compact ? -4 : -6);
  }, [gameState.recentTableCards, gameState.discardHistory, compact, processingIds]);

  const showExpandedWugu = wuguCards.length > 0 && !hideWuguOverlay && !wuguCollapsed;

  const formatEntryStamp = (entry: DiscardCardEntry): string => {
    if (entry.fromLabelZh && entry.toLabelZh) {
      return `${entry.fromLabelZh}\n对 ${entry.toLabelZh}`;
    }
    if (entry.fromLabelZh && entry.actionZh) {
      return `${entry.fromLabelZh}\n${entry.actionZh}`;
    }
    return entry.actionZh ?? entry.fromLabelZh ?? '弃置';
  };

  return (
    <div
      className={`pointer-events-none relative flex w-full flex-1 min-h-0 items-center justify-center ${
        compact ? 'px-4 py-1' : 'px-16 py-2'
      }`}
    >
      {/* Frameless enlarged 五谷丰登 revealed row with top-right collapse/expand toggle */}
      {wuguCards.length > 0 && !hideWuguOverlay && (
        <div className="pointer-events-auto absolute inset-x-0 top-1/2 z-30 flex -translate-y-1/2 flex-col items-center justify-center px-3">
          {showExpandedWugu ? (
            <div className={`relative flex max-w-[94vw] flex-col items-center ${compact ? 'gap-0.5' : 'gap-1.5'}`}>
              {/* Top-right compact collapse toggle (no outer heavy modal box!) */}
              <div className="flex w-full items-center justify-between gap-3 px-1">
                <span
                  className={`rounded-full border border-[#e6c87a]/70 bg-[#1a120a]/85 font-serif font-bold tracking-widest text-[#ffe599] shadow ${
                    compact ? 'px-2 py-0 text-[10px] leading-[18px]' : 'px-2.5 py-0.5 text-[11px]'
                  }`}
                >
                  五谷丰登 · 余 {wuguCards.length} 张
                </span>
                <button
                  type="button"
                  onClick={() => {
                    sfxSynth.play('ui_click');
                    setWuguCollapsed(true);
                  }}
                  aria-label="收起五谷丰登"
                  className={`rounded-full border border-[#d6b260]/75 bg-[#20160d]/90 font-serif font-bold text-[#ffe599] shadow transition hover:border-[#ffe599] hover:bg-[#332415] active:scale-95 ${
                    compact ? 'px-2 py-0 text-[10px] leading-[18px]' : 'px-2.5 py-0.5 text-[11px]'
                  }`}
                >
                  收起
                </button>
              </div>
              <div
                className={`sgs-scroll flex max-w-[92vw] items-center justify-center overflow-x-auto ${
                  compact ? 'gap-1.5 px-1 py-0.5' : 'gap-3 px-2 py-1.5'
                }`}
              >
                {wuguCards.map((item, idx) => (
                  <div
                    key={`wugu_${item.card.id}_${idx}`}
                    className="animate-card-pop shrink-0 rounded-md ring-2 ring-[#ffe184]/90 shadow-[0_8px_22px_rgba(0,0,0,0.75)]"
                  >
                    <CardView
                      card={item.card}
                      size={compact ? 'xs' : 'md'}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                sfxSynth.play('ui_click');
                setWuguCollapsed(false);
              }}
              aria-label="展开五谷丰登"
              className="rounded-full border border-[#ffe28a]/85 bg-[#2a1d0d]/90 px-3 py-1 font-serif text-xs font-bold text-[#ffe89e] shadow-gold-glow transition hover:brightness-110 active:scale-95"
            >
              展开五谷 ({wuguCards.length})
            </button>
          )}
        </div>
      )}

      {processing.length > 0 || recentTrail.length > 0 ? (
        <div
          className={`flex max-w-full flex-wrap items-center justify-center transition-opacity ${
            showExpandedWugu ? 'opacity-20' : 'opacity-100'
          } ${
            compact ? 'gap-1.5' : 'gap-2.5'
          }`}
        >
          {recentTrail.map((entry, idx) => (
            <div
              key={`trail_${entry.card.id}_${idx}`}
              className="flex flex-col items-center transition-all"
            >
              <CardView
                card={entry.card}
                virtualName={entry.virtualName}
                virtualElement={entry.virtualElement}
                size={compact ? 'xs' : 'sm'}
                centerStamp={formatEntryStamp(entry)}
              />
            </div>
          ))}

          {processing.slice(-5).map((item, idx) => {
            const actor = item.fromPlayerId
              ? gameState.players.find((p) => p.playerId === item.fromPlayerId)
              : null;
            const actorName = actor
              ? actor.generalId
                ? getGeneralMeta(actor.generalId).nameZh
                : actor.nickname
              : undefined;
            const rawTargets = item.toPlayerIds ?? [];
            const nonSelfTargets = rawTargets.filter(
              (id) => id !== item.fromPlayerId
            );
            const primaryTargetId =
              rawTargets.length > 1
                ? (nonSelfTargets[0] ?? rawTargets[0])
                : nonSelfTargets[0];
            const firstTarget = primaryTargetId
              ? gameState.players.find((p) => p.playerId === primaryTargetId)
              : null;
            const firstTargetName = firstTarget
              ? firstTarget.generalId
                ? getGeneralMeta(firstTarget.generalId).nameZh
                : firstTarget.nickname
              : undefined;
            const targetName =
              rawTargets.length > 1
                ? `${firstTargetName ?? '多人'}等${rawTargets.length}人`
                : firstTargetName;
            const stamp =
              actorName && targetName
                ? `${actorName}\n对 ${targetName}`
                : actorName
                  ? `${actorName}\n${item.labelZh ?? '结算中'}`
                  : item.labelZh ?? '结算中';
            return (
              <div
                key={`proc_${item.card.id}_${idx}`}
                className="animate-card-pop flex flex-col items-center"
              >
                <div className="rounded-md ring-2 ring-[#ffe184]/90 shadow-[0_0_16px_rgba(255,214,102,0.58)]">
                  <CardView
                    card={item.card}
                    virtualName={item.virtualName}
                    virtualElement={item.virtualElement}
                    size={compact ? 'xs' : 'sm'}
                    centerStamp={stamp}
                  />
                </div>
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
  );
};

export const CenterStage: React.FC<CenterStageProps> = ({
  gameState,
  roomId,
  compact = false,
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
          className={`inline-flex items-center gap-1 rounded border border-[#d6ae5e]/85 bg-gradient-to-b from-[#543c22] to-[#2c1f12] font-bold text-[#ffe599] shadow transition hover:border-[#ffe599] hover:brightness-110 active:scale-95 ${
            compact ? 'px-1.5 py-[1px] text-[10px]' : 'px-2.5 py-0.5 text-xs'
          }`}
        >
          <Archive className="h-3 w-3 text-[#f3d485]" />
          <span>{compact ? '弃牌' : '弃牌堆'}</span>
          <span className={`rounded bg-black/45 px-1 font-mono text-[#fff4d6] ${compact ? 'text-[10px]' : 'text-[11px]'}`}>
            {gameState.discardPileCount}
          </span>
          {!compact && (
            <span className="text-[10px] font-normal text-[#f5dfb0]/80">查看</span>
          )}
        </button>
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
            compact ? 'bottom-[116px]' : 'bottom-[210px]'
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
