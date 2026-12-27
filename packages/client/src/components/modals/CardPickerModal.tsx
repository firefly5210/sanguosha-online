import React, { useEffect, useMemo, useState } from 'react';
import {
  SUIT_SYMBOL,
  type CardPickerRequest,
  type Suit,
} from '@sgs/shared';
import { Check, X } from 'lucide-react';
import { sfxSynth } from '../../assets/sfxSynth';
import { CardView } from '../common/CardView';

interface CardPickerModalProps {
  request: CardPickerRequest;
  deadlineMs: number | null;
  totalMs: number | null;
  selectedPickIds: string[];
  compact?: boolean;
  onTogglePick: (pickId: string) => void;
  onInstantPick?: (pickId: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

const ALL_SUITS: Suit[] = ['spade', 'heart', 'club', 'diamond'];

/**
 * Shousha-style translucent centered battlefield card picker tray (for 拆/顺/五谷/破军/魄袭).
 * Anchored in the upper/middle battlefield WITHOUT blacking out the bottom hand rail & seats.
 */
export const CardPickerModal: React.FC<CardPickerModalProps> = ({
  request,
  deadlineMs,
  totalMs,
  selectedPickIds,
  compact = false,
  onTogglePick,
  onInstantPick,
  onConfirm,
  onCancel,
}) => {
  const [remainingMs, setRemainingMs] = useState(request.timeoutMs);

  useEffect(() => {
    if (!deadlineMs) return;
    const tick = () => setRemainingMs(Math.max(0, deadlineMs - Date.now()));
    tick();
    const id = window.setInterval(tick, 120);
    return () => window.clearInterval(id);
  }, [deadlineMs]);

  const allItems = useMemo(
    () => request.sections.flatMap((s) => s.items),
    [request.sections]
  );

  const selectedSuits = useMemo(() => {
    const set = new Set<Suit>();
    for (const pid of selectedPickIds) {
      const item = allItems.find((i) => i.pickId === pid);
      if (item?.faceUp && item.card) {
        set.add(item.card.suit);
      }
    }
    return set;
  }, [allItems, selectedPickIds]);

  const isReadOnlyPeek = request.maxSelect === 0;
  const canInstantPick = request.minSelect === 1 && request.maxSelect === 1;

  const countOk =
    selectedPickIds.length >= request.minSelect &&
    selectedPickIds.length <= request.maxSelect;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (request.cancellable || isReadOnlyPeek)) {
        e.stopImmediatePropagation();
        sfxSynth.play('ui_click');
        if (isReadOnlyPeek) onConfirm();
        else onCancel();
      } else if (e.key === 'Enter' && countOk) {
        e.preventDefault();
        e.stopImmediatePropagation();
        sfxSynth.play('ui_click');
        onConfirm();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [countOk, isReadOnlyPeek, onCancel, onConfirm, request.cancellable]);

  const secondsLeft = Math.ceil(remainingMs / 1000);
  const ratio =
    totalMs && totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 top-10 z-40 flex items-center justify-center p-3 ${
        compact ? 'bottom-[120px]' : 'bottom-[196px]'
      }`}
    >
      <div className="pointer-events-auto sgs-panel flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-sgs-gold/30 bg-[#221911]/95 px-4 py-2.5">
          <div>
            <h3 className="font-serif text-sm sm:text-base font-bold text-[#f3d485]">
              {request.titleZh}
            </h3>
            <p className="text-[11px] text-sgs-parchment/80">{request.promptText}</p>
          </div>
          <div className="flex items-center gap-2">
            {!isReadOnlyPeek && (
              <span className="rounded border border-sgs-gold/45 bg-black/45 px-2 py-0.5 text-xs text-sgs-parchment">
                已选 <strong className="text-[#ffe599]">{selectedPickIds.length}</strong> /{' '}
                {request.minSelect === request.maxSelect
                  ? request.maxSelect
                  : `${request.minSelect}~${request.maxSelect}`}
              </span>
            )}
            <span className="rounded bg-black/50 px-2 py-0.5 font-mono text-xs font-bold text-[#f3d485]">
              {secondsLeft}s
            </span>
          </div>
        </div>

        {/* Countdown bar */}
        <div className="h-1 w-full bg-black/60">
          <div
            style={{ width: `${ratio * 100}%` }}
            className="h-full bg-gradient-to-r from-[#c7983e] via-[#f4d786] to-[#d9a646] transition-[width] duration-100"
          />
        </div>

        {/* Distinct Suit Tracker (e.g., 神甘宁 魄袭 4-suit requirement) */}
        {request.distinctSuits && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sgs-gold/20 bg-[#1c1510]/90 px-4 py-1.5 text-xs">
            <span className="text-[#f3d485]">
              花色去重要求：所选牌的花色必须各不相同
            </span>
            <div className="flex items-center gap-1.5">
              {ALL_SUITS.map((suit) => {
                const picked = selectedSuits.has(suit);
                const isRed = suit === 'heart' || suit === 'diamond';
                return (
                  <span
                    key={suit}
                    className={`inline-flex h-6 w-6 items-center justify-center rounded border text-sm font-bold transition ${
                      picked
                        ? 'border-[#ffe28a] bg-[#f3e6cc] shadow-gold-glow scale-110'
                        : 'border-sgs-border/50 bg-[#120e0b] opacity-45'
                    } ${isRed ? 'text-[#c22520]' : picked ? 'text-[#1a1715]' : 'text-sgs-parchment'}`}
                  >
                    {SUIT_SYMBOL[suit]}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* Sections */}
        <div className="sgs-scroll flex-1 space-y-2.5 overflow-y-auto p-3.5">
          {request.sections.map((section) => (
            <div
              key={section.sectionId}
              className="rounded-xl border border-sgs-gold/25 bg-[#17110c]/88 p-2.5"
            >
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-serif text-xs font-bold tracking-wider text-[#f3d485]">
                  {section.labelZh}
                </span>
                <span className="text-[11px] text-sgs-parchment/55">
                  {section.items.length} 张
                </span>
              </div>

              {section.items.length === 0 ? (
                <div className="py-2 text-center text-xs text-sgs-parchment/40">
                  此区域无牌
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {section.items.map((item, idx) => {
                    const isSelected = selectedPickIds.includes(item.pickId);
                    const suitConflict = Boolean(
                      request.distinctSuits &&
                        !isSelected &&
                        item.faceUp &&
                        item.card &&
                        selectedSuits.has(item.card.suit)
                    );
                    const isDisabled = Boolean(
                      !isReadOnlyPeek && (item.disabled || suitConflict)
                    );

                    return (
                      <CardView
                        key={item.pickId}
                        card={item.faceUp ? item.card : undefined}
                        faceDown={!item.faceUp}
                        size="sm"
                        playable={!isReadOnlyPeek && !isDisabled}
                        selected={isSelected}
                        disabled={isDisabled}
                        dimmed={suitConflict}
                        badgeText={!item.faceUp ? `暗牌 ${idx + 1}` : undefined}
                        onClick={
                          isReadOnlyPeek
                            ? undefined
                            : () => {
                                if (!isDisabled || isSelected) {
                                  sfxSynth.play('ui_click');
                                  onTogglePick(item.pickId);
                                }
                              }
                        }
                        onDoubleClick={
                          !isReadOnlyPeek && canInstantPick && !isDisabled && onInstantPick
                            ? () => {
                                sfxSynth.play('card_play');
                                onInstantPick(item.pickId);
                              }
                            : undefined
                        }
                      />
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Footer Buttons */}
        <div className="flex items-center justify-between gap-2 border-t border-sgs-gold/25 bg-[#1a130d]/95 px-4 py-2.5">
          <span className="text-[11px] text-sgs-parchment/55">
            {isReadOnlyPeek
              ? '仅观看手牌（点击右侧关闭）'
              : canInstantPick
                ? '提示：双击卡牌可直接确认'
                : ''}
          </span>
          <div className="flex items-center gap-2">
            {request.cancellable && !isReadOnlyPeek && (
              <button
                type="button"
                onClick={() => {
                  sfxSynth.play('ui_click');
                  onCancel();
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[#a58652] bg-[#2a1f16] px-4 py-1.5 font-serif text-xs font-semibold text-[#f3e6cc] hover:border-[#ffe28a]"
              >
                <X className="h-3.5 w-3.5" />
                <span>取消</span>
              </button>
            )}
            <button
              type="button"
              disabled={!countOk}
              onClick={() => {
                sfxSynth.play('ui_click');
                onConfirm();
              }}
              className={`inline-flex items-center gap-1.5 rounded-md border px-5 py-1.5 font-serif text-sm font-bold transition ${
                countOk
                  ? 'border-[#ffe28a] bg-gradient-to-b from-[#e0b34c] to-[#9b7329] text-[#1a120a] shadow-gold-glow hover:brightness-110'
                  : 'cursor-not-allowed border-sgs-border/40 bg-[#231d17] text-sgs-parchment/35'
              }`}
            >
              <Check className="h-4 w-4" />
              <span>{isReadOnlyPeek ? '已阅 · 关闭' : '确认选择'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
