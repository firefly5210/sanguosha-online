import React, { useEffect, useMemo, useState } from 'react';
import {
  CARD_DEFS,
  SUIT_SYMBOL,
  type CardPickerItem,
  type CardPickerRequest,
  type EquipSlot,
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

const EQUIP_SLOTS: { slot: EquipSlot; labelZh: string }[] = [
  { slot: 'weapon', labelZh: '武器牌' },
  { slot: 'armor', labelZh: '防具牌' },
  { slot: 'plusHorse', labelZh: '+1马' },
  { slot: 'minusHorse', labelZh: '-1马' },
];

const JUDGE_SLOT_COUNT = 3;

const VerticalZoneHeader: React.FC<{ label: string; compact?: boolean }> = ({
  label,
  compact = false,
}) => (
  <div
    className={`flex shrink-0 flex-col items-center justify-center rounded-md border border-[#b59867]/75 bg-gradient-to-b from-[#d8caa8]/95 via-[#c2b28f]/95 to-[#a39474]/95 font-serif font-extrabold leading-none text-[#24190e] shadow-inner ${
      compact
        ? 'w-[18px] py-0.5 text-[9.5px] gap-[1px]'
        : 'w-[26px] py-1.5 text-[12px] gap-[2px]'
    }`}
  >
    {label.split('').map((ch, i) => (
      <span key={i}>{ch}</span>
    ))}
  </div>
);

const EmptyZoneSlot: React.FC<{
  line1: string;
  line2?: string;
  muted?: boolean;
  compact?: boolean;
}> = ({ line1, line2, muted = false, compact = false }) => (
  <div
    className={`flex shrink-0 flex-col items-center justify-center rounded-[5px] border text-center font-serif leading-tight select-none ${
      compact
        ? 'h-[78px] w-[56px] text-[9.5px] px-0.5'
        : 'h-[102px] w-[72px] text-[12px] px-1'
    } ${
      muted
        ? 'border-[#6f6659]/45 bg-[#2a2520]/85 text-[#9a9080]/70'
        : 'border-[#9a8b6d]/60 bg-[#3d3730]/90 text-[#d8cbb0]/85'
    }`}
  >
    <span className="font-bold">{line1}</span>
    {line2 && <span className={`mt-0.5 font-semibold opacity-90 ${compact ? 'text-[8.5px]' : 'text-[10px]'}`}>{line2}</span>}
  </div>
);

/**
 * Authentic Shousha Card Picker (matching Screenshot 8 `过河拆桥`).
 * - For single-target dismantle/snatch/feedback/pojun/hanbing/qilin pickers:
 *   always displays ALL 3 opponent zones in the iconic 2-row tray:
 *   Row 1: [手牌] full-width card backs row
 *   Row 2: [装备牌] 4 fixed slots (武器牌 / 防具牌 / +1马 / -1马)
 *        + [延时锦囊牌] 3 fixed slots (单张牌 / 延时锦囊)
 * - For multi-player / processing / read-only peek (五谷 / 魄袭 / 观手牌):
 *   renders clean Shousha dark translucent section rows.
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

  const ownerIds = useMemo(
    () =>
      new Set(
        request.sections
          .map((s) => s.ownerPlayerId)
          .filter((id): id is string => Boolean(id))
      ),
    [request.sections]
  );

  const isShoushaAllZonesMode =
    !request.distinctSuits &&
    !isReadOnlyPeek &&
    request.reason !== 'wugu' &&
    request.reason !== 'poxi' &&
    !request.sections.some((s) => s.zone === 'processing') &&
    ownerIds.size <= 1;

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

  const cardSize = compact ? 'xs' : 'sm';

  const renderItemCard = (item: CardPickerItem, idx: number) => {
    const isSelected = selectedPickIds.includes(item.pickId);
    const suitConflict = Boolean(
      request.distinctSuits &&
        !isSelected &&
        item.faceUp &&
        item.card &&
        selectedSuits.has(item.card.suit)
    );
    const isDisabled = Boolean(!isReadOnlyPeek && (item.disabled || suitConflict));

    return (
      <CardView
        key={item.pickId}
        card={item.faceUp ? item.card : undefined}
        faceDown={!item.faceUp}
        size={cardSize}
        playable={!isReadOnlyPeek && !isDisabled}
        selected={isSelected}
        disabled={isDisabled}
        dimmed={suitConflict}
        badgeText={!item.faceUp && !isShoushaAllZonesMode ? `暗牌 ${idx + 1}` : undefined}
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
  };

  // Extract hand / equip / judge sections for Shousha all-zones mode
  const handSection = request.sections.find((s) => s.zone === 'hand');
  const equipSection = request.sections.find((s) => s.zone === 'equip');
  const judgeSection = request.sections.find((s) => s.zone === 'judge');

  const equipBySlot = useMemo(() => {
    const map = new Map<EquipSlot, CardPickerItem>();
    for (const item of equipSection?.items ?? []) {
      if (item.card) {
        const slot = CARD_DEFS[item.card.name]?.equipSlot;
        if (slot) map.set(slot, item);
      }
    }
    return map;
  }, [equipSection]);

  const judgeItems = judgeSection?.items ?? [];

  return (
    <div
      style={
        compact
          ? {
              top: 'max(24px, env(safe-area-inset-top))',
              bottom: 'max(112px, calc(env(safe-area-inset-bottom) + 112px))',
            }
          : undefined
      }
      className={`pointer-events-none fixed inset-x-0 z-40 flex flex-col items-center justify-center ${
        compact ? 'px-2' : 'top-10 bottom-[206px] px-4'
      }`}
    >
      {/* Top Shousha curved gold-title banner (matches "过河拆桥▾"!) */}
      <div
        className={`pointer-events-auto relative flex flex-col overflow-hidden rounded-xl border border-[#b59457]/70 bg-[#17130f]/95 shadow-[0_14px_40px_rgba(0,0,0,0.85)] backdrop-blur-[3px] ${
          isShoushaAllZonesMode
            ? compact
              ? 'max-h-full w-full max-w-[700px]'
              : 'max-h-full w-full max-w-[780px]'
            : 'max-h-full w-full max-w-2xl'
        }`}
      >
        {/* Banner Title Bar */}
        <div
          className={`relative flex items-center justify-between gap-2 border-b border-[#b59457]/45 bg-gradient-to-b from-[#2b2218]/95 to-[#18130e]/95 ${
            compact ? 'px-3 py-1' : 'px-4 py-1.5'
          }`}
        >
          <div className="flex items-center gap-2">
            {!isReadOnlyPeek && (
              <span className="rounded border border-sgs-gold/40 bg-black/45 px-1.5 py-0.5 text-[10.5px] text-sgs-parchment/90 whitespace-nowrap">
                已选 <strong className="text-[#ffe599]">{selectedPickIds.length}</strong>/
                {request.minSelect === request.maxSelect
                  ? request.maxSelect
                  : `${request.minSelect}~${request.maxSelect}`}
              </span>
            )}
          </div>

          <div className={`flex items-center justify-center gap-2 text-center ${compact ? 'flex-row' : 'flex-col gap-0'}`}>
            <h3
              className={`font-serif font-black tracking-[0.18em] text-[#ffe599] drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] whitespace-nowrap ${
                compact ? 'text-[14px]' : 'text-[20px]'
              }`}
            >
              {request.titleZh}
              <span className="ml-0.5 inline-block text-[10px] text-[#e6c87a]/90">▾</span>
            </h3>
            <p className={`text-[#ede0c5]/80 truncate ${compact ? 'text-[10px] max-w-[300px]' : 'text-[11px]'}`}>
              {request.promptText}
            </p>
          </div>

          <span className="rounded bg-black/50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#f3d485] whitespace-nowrap">
            {secondsLeft}s
          </span>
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
                        ? 'scale-110 border-[#ffe28a] bg-[#f3e6cc] shadow-gold-glow'
                        : 'border-sgs-border/50 bg-[#120e0b] opacity-45'
                    } ${
                      isRed
                        ? 'text-[#c22520]'
                        : picked
                          ? 'text-[#1a1715]'
                          : 'text-sgs-parchment'
                    }`}
                  >
                    {SUIT_SYMBOL[suit]}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* BODY: Shousha All-Zones 2-Row Tray vs Multi-Section Picker */}
        <div
          className={`sgs-scroll flex-1 overflow-y-auto ${
            compact ? 'space-y-1 p-1.5' : 'space-y-2.5 p-3'
          }`}
        >
          {isShoushaAllZonesMode ? (
            <>
              {/* ROW 1: 手牌 (Single-row Shousha tray with horizontal scroll/overlap so Row 2 装备/延时锦囊 ALWAYS stays visible!) */}
              <div className="flex items-stretch gap-1.5">
                <VerticalZoneHeader label="手牌" compact={compact} />
                <div
                  className={`flex flex-1 flex-nowrap items-center overflow-x-auto overflow-y-visible sgs-scroll rounded-md border border-[#968366]/55 bg-[#2e2922]/85 ${
                    compact ? 'min-h-[82px] px-1.5 pt-1.5 pb-0.5' : 'min-h-[118px] px-2.5 pt-3 pb-1.5'
                  }`}
                >
                  {handSection && handSection.items.length > 0 ? (
                    handSection.items.map((item, idx) => {
                      const count = handSection.items.length;
                      const overlapClass =
                        idx === 0
                          ? ''
                          : count > 10
                            ? compact
                              ? '-ml-[18px]'
                              : '-ml-[22px]'
                            : count > 7
                              ? compact
                                ? '-ml-[8px]'
                                : '-ml-[10px]'
                              : compact
                                ? 'ml-1.5'
                                : 'ml-2';
                      return (
                        <div
                          key={item.pickId}
                          className={`shrink-0 ${overlapClass}`}
                          style={{ zIndex: idx + 1 }}
                        >
                          {renderItemCard(item, idx)}
                        </div>
                      );
                    })
                  ) : (
                    <span className="px-3 font-serif text-xs text-[#e2d4b8]/55">
                      {handSection ? '无手牌' : '不可选区域'}
                    </span>
                  )}
                </div>
              </div>

              {/* ROW 2: 装备牌 (4 fixed slots) + 延时锦囊牌 (3 fixed slots) side-by-side */}
              <div
                className={`flex items-stretch overflow-x-auto sgs-scroll pb-0.5 ${
                  compact ? 'flex-nowrap gap-1.5' : 'flex-nowrap gap-2.5'
                }`}
              >
                {/* Equipment Zone: 武器牌 / 防具牌 / +1马 / -1马 */}
                <div className="flex items-stretch gap-1.5">
                  <VerticalZoneHeader label="装备牌" compact={compact} />
                  <div className={`flex items-center ${compact ? 'gap-1.5' : 'gap-2'}`}>
                    {EQUIP_SLOTS.map(({ slot, labelZh }) => {
                      const item = equipBySlot.get(slot);
                      if (item) {
                        return (
                          <div key={slot} className="shrink-0">
                            {renderItemCard(item, 0)}
                          </div>
                        );
                      }
                      const outOfScope =
                        !equipSection ||
                        (request.reason === 'qilin' &&
                          slot !== 'plusHorse' &&
                          slot !== 'minusHorse');
                      return (
                        <EmptyZoneSlot
                          key={slot}
                          line1={labelZh}
                          line2={outOfScope ? '不可选' : undefined}
                          muted={outOfScope}
                          compact={compact}
                        />
                      );
                    })}
                  </div>
                </div>

                {/* Delayed Trick / Judgement Zone: 3 fixed slots */}
                <div className="flex items-stretch gap-1.5">
                  <VerticalZoneHeader label="延时锦囊牌" compact={compact} />
                  <div className={`flex items-center ${compact ? 'gap-1.5' : 'gap-2'}`}>
                    {Array.from(
                      { length: Math.max(JUDGE_SLOT_COUNT, judgeItems.length) },
                      (_, idx) => {
                        const item = judgeItems[idx];
                        if (item) {
                          return (
                            <div key={item.pickId} className="shrink-0">
                              {renderItemCard(item, idx)}
                            </div>
                          );
                        }
                        const outOfScope = !judgeSection;
                        return (
                          <EmptyZoneSlot
                            key={`judge_empty_${idx}`}
                            line1="单张牌"
                            line2={outOfScope ? '不可选' : '延时锦囊'}
                            muted={outOfScope}
                            compact={compact}
                          />
                        );
                      }
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            request.sections.map((section) => (
              <div
                key={section.sectionId}
                className="flex items-stretch gap-1.5 rounded-lg border border-sgs-gold/25 bg-[#201912]/85 p-2"
              >
                <VerticalZoneHeader
                  label={
                    section.zone === 'hand'
                      ? '手牌'
                      : section.zone === 'equip'
                        ? '装备'
                        : section.zone === 'judge'
                          ? '判定'
                          : '牌堆'
                  }
                  compact={compact}
                />
                <div className="flex flex-1 flex-col gap-1">
                  <div className="flex items-center justify-between px-1">
                    <span className="font-serif text-xs font-bold tracking-wider text-[#f3d485]">
                      {section.labelZh}
                    </span>
                    <span className="text-[11px] text-sgs-parchment/55">
                      {section.items.length} 张
                    </span>
                  </div>
                  {section.items.length === 0 ? (
                    <div className="py-2 text-center text-xs text-sgs-parchment/45">
                      此区域无牌
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 px-1 pb-0.5">
                      {section.items.map((item, idx) => renderItemCard(item, idx))}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Countdown + Confirm/Cancel */}
        <div
          className={`border-t border-[#b59457]/35 bg-[#18130e]/95 ${
            compact ? 'px-2.5 py-1' : 'px-3 py-1.5'
          }`}
        >
          <div className={`${compact ? 'mb-1 h-[4px]' : 'mb-1.5 h-[5px]'} w-full overflow-hidden rounded-full border border-[#4a3420]/90 bg-[#0d0a07]/85`}>
            <div
              style={{ width: `${ratio * 100}%` }}
              className="sgs-shousha-progress-fill h-full transition-[width] duration-100 ease-linear"
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-sgs-parchment/65">
              {isReadOnlyPeek
                ? '仅观看手牌（点击右侧关闭）'
                : canInstantPick
                  ? '点击选择并确认，或双击直接选取'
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
                  className="sgs-shousha-btn-olive inline-flex items-center gap-1 rounded-[5px] px-3.5 py-1 font-serif text-xs font-bold"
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
                className={`inline-flex items-center gap-1 rounded-[5px] px-4 py-1 font-serif text-xs font-bold transition ${
                  countOk
                    ? 'sgs-shousha-btn-confirm-ready'
                    : 'cursor-not-allowed sgs-shousha-btn-confirm-disabled opacity-65'
                }`}
              >
                <Check className="h-3.5 w-3.5" />
                <span>{isReadOnlyPeek ? '已阅 · 关闭' : '确定'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
