import React, { useEffect, useRef, useState } from 'react';
import {
  CARD_DEFS,
  MAX_CHAT_TEXT_LENGTH,
  QUICK_CHAT_PRESETS,
  SUIT_SYMBOL,
  formatRank,
  getCardDisplayName,
  getGeneralMeta,
  getSuitColor,
  type CardInstance,
  type PublicPlayerView,
  type SkillMeta,
  type UsableSkillOption,
} from '@sgs/shared';
import {
  ArrowUpDown,
  Bot,
  Flag,
  Layers,
  Link2,
  MessageCircleMore,
  ScrollText,
  Send,
  Settings,
  Shield,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { sfxSynth } from '../../assets/sfxSynth';
import { getSkillOptionKey } from '../../store/useGameStore';
import { GeneralPortrait } from '../common/GeneralPortrait';
import { SkillMarkBadges } from '../common/SkillMarkBadges';

export type HandSortMode = 'default' | 'category' | 'suit' | 'rank';

const SORT_LABEL: Record<HandSortMode, string> = {
  default: '牌序',
  category: '按类',
  suit: '花色',
  rank: '点数',
};

interface PlayerHudProps {
  selfPlayer: PublicPlayerView;
  isActiveTurn: boolean;
  isValidTarget: boolean;
  targetOrderIndex: number;
  usableSkills: UsableSkillOption[];
  activeSkillKey: string | null;
  selectableEquipIds: Set<string>;
  selectedCardIds: string[];
  selectedCardId: string | null;
  audioMuted: boolean;
  logOpen: boolean;
  sortMode: HandSortMode;
  autoPassWuxieActive?: boolean;
  compact?: boolean;
  large?: boolean;
  onSelectTarget: (playerId: string) => void;
  onToggleSkill: (skillId: string) => void;
  onToggleEquipCard: (cardId: string) => void;
  onCycleSort: () => void;
  onToggleLog: () => void;
  onToggleTrustee: () => void;
  onToggleAudio: () => void;
  onSurrender: () => void;
  onSendChat: (text: string, presetId?: string) => void;
  onClearAutoPassWuxie?: () => void;
  onInspectSkillChange?: (
    skill: { nameZh: string; typeLabel: string; descriptionZh: string } | null
  ) => void;
  handRailSlot: React.ReactNode;
}

const DELAYED_BADGE: Record<string, { char: string; cls: string }> = {
  lebu_sishu: { char: '乐', cls: 'bg-[#7d2a49] text-[#ffdce8] border-[#e885a9]/70' },
  bingliang_cunduan: { char: '兵', cls: 'bg-[#5c4820] text-[#fff0c2] border-[#d9b85b]/70' },
  shandian: { char: '电', cls: 'bg-[#352b73] text-[#e1dcff] border-[#9b8cf5]/70' },
};

const SelfEquipOverlayRow: React.FC<{
  icon?: React.ReactNode;
  slotTag?: string;
  card: CardInstance;
  selectable: boolean;
  selected: boolean;
  compact?: boolean;
  large?: boolean;
  halfWidth?: boolean;
  onClick?: () => void;
}> = ({
  icon,
  slotTag,
  card,
  selectable,
  selected,
  compact = false,
  large = false,
  halfWidth = false,
  onClick,
}) => {
  const def = CARD_DEFS[card.name];
  const color = getSuitColor(card.suit);
  const rangeStr = def.attackRange ? `${def.attackRange}` : undefined;

  return (
    <button
      type="button"
      disabled={!selectable}
      onClick={(e) => {
        e.stopPropagation();
        if (selectable && onClick) onClick();
      }}
      title={`${def.labelZh} (${SUIT_SYMBOL[card.suit]}${formatRank(card.rank)})\n${def.descriptionZh}`}
      className={`flex w-full min-w-0 items-center rounded-[3px] border text-left transition ${
        halfWidth ? 'gap-0.5 px-1' : 'gap-1'
      } ${
        compact
          ? halfWidth
            ? 'h-[16px] text-[8px]'
            : 'h-[16px] px-1 text-[8.5px]'
          : large
            ? halfWidth
              ? 'h-[24px] text-[10.5px]'
              : 'h-[25px] px-1.5 text-xs'
            : halfWidth
              ? 'h-[21px] text-[9.5px]'
              : 'h-[22px] px-1.5 text-[11px]'
      } ${
        selected
          ? 'border-[#ffe28a] bg-[#4a3518]/95 text-[#ffe699] ring-1 ring-[#ffe28a]'
          : selectable
            ? 'cursor-pointer border-[#e6c87a] bg-[#2f2213]/95 text-[#fff2d6] hover:border-[#ffe599]'
            : 'cursor-default border-[#a9864b]/55 bg-[#140f0a]/90 text-[#f2e4c7]'
      }`}
    >
      {icon && !halfWidth && <span className="shrink-0 text-[#e6c87a]">{icon}</span>}
      {slotTag && (
        <span
          className={`shrink-0 font-mono font-bold ${
            halfWidth ? 'text-[8.5px]' : 'text-[9.5px]'
          } ${slotTag === '+1' ? 'text-[#9bd1ff]' : 'text-[#ff9b8f]'}`}
        >
          {slotTag}
        </span>
      )}
      <span
        className={`shrink-0 font-mono font-bold ${
          halfWidth ? 'text-[9px]' : large ? 'text-[11px]' : 'text-[10px]'
        } ${
          color === 'red' ? 'text-[#ff6a62]' : 'text-[#ded7c8]'
        }`}
      >
        {SUIT_SYMBOL[card.suit]}
        {formatRank(card.rank)}
      </span>
      <span className="min-w-0 truncate font-serif font-semibold">{def.labelZh}</span>
      {rangeStr && (
        <span className="ml-auto shrink-0 font-mono text-[10px] font-bold text-[#f3d485]">
          {rangeStr}
        </span>
      )}
    </button>
  );
};

/**
 * Authentic Shousha bottom player HUD matching the user's reference screenshot:
 * - Far-left vertical button column: 「牌序」 / 「记录」 / circular utility menu (托管/静音/认输)
 * - Center-bottom wide adaptive HandCardRail flush to bottom edge
 * - Just left of bottom-right self portrait: Shousha skill buttons + stacked handCount/handLimit
 * - Bottom-right vertical self general portrait card WITH 4 equip slots overlaid inside lower half!
 */
export const PlayerHud: React.FC<PlayerHudProps> = ({
  selfPlayer,
  isActiveTurn,
  isValidTarget,
  targetOrderIndex,
  usableSkills,
  activeSkillKey,
  selectableEquipIds,
  selectedCardIds,
  selectedCardId,
  audioMuted,
  logOpen,
  sortMode,
  autoPassWuxieActive = false,
  compact = false,
  large = false,
  onSelectTarget,
  onToggleSkill,
  onToggleEquipCard,
  onCycleSort,
  onToggleLog,
  onToggleTrustee,
  onToggleAudio,
  onSurrender,
  onSendChat,
  onClearAutoPassWuxie,
  onInspectSkillChange,
  handRailSlot,
}) => {
  const [inspectSkill, setInspectSkill] = useState<{
    nameZh: string;
    typeLabel: string;
    descriptionZh: string;
  } | null>(null);
  const updateInspectSkill = (
    next:
      | { nameZh: string; typeLabel: string; descriptionZh: string }
      | null
      | ((
          prev: { nameZh: string; typeLabel: string; descriptionZh: string } | null
        ) => { nameZh: string; typeLabel: string; descriptionZh: string } | null)
  ) => {
    const value = typeof next === 'function' ? next(inspectSkill) : next;
    setInspectSkill(value);
    if (onInspectSkillChange) {
      onInspectSkillChange(value);
    }
  };
  const [menuOpen, setMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatText, setChatText] = useState('');
  const [confirmSurrender, setConfirmSurrender] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const chatRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const surrenderTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!menuOpen && !chatOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuOpen && menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
        setConfirmSurrender(false);
      }
      if (chatOpen && chatRef.current && !chatRef.current.contains(target)) {
        setChatOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        if (chatOpen) setChatOpen(false);
        if (menuOpen) {
          setMenuOpen(false);
          setConfirmSurrender(false);
        }
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [menuOpen, chatOpen]);

  useEffect(() => {
    if (chatOpen) {
      window.setTimeout(() => chatInputRef.current?.focus(), 40);
    }
  }, [chatOpen]);

  const submitCustomChat = () => {
    const clean = chatText.trim();
    if (!clean) return;
    sfxSynth.play('ui_click');
    onSendChat(clean);
    setChatText('');
    setChatOpen(false);
  };

  useEffect(() => {
    return () => {
      if (surrenderTimerRef.current !== null) {
        window.clearTimeout(surrenderTimerRef.current);
      }
    };
  }, []);

  const meta = selfPlayer.generalId ? getGeneralMeta(selfPlayer.generalId) : null;
  const isSelectedTarget = targetOrderIndex >= 0;

  const usableBySkillId = new Map<string, UsableSkillOption[]>();
  for (const opt of usableSkills) {
    const list = usableBySkillId.get(opt.skillId) ?? [];
    list.push(opt);
    usableBySkillId.set(opt.skillId, list);
  }
  const generalSkillMetas: SkillMeta[] = meta?.skills ?? [];
  const generalSkillIds = new Set(generalSkillMetas.map((s) => s.id));
  const extraUsableSkills = usableSkills.filter((s) => !generalSkillIds.has(s.skillId));

  const hpRatio = selfPlayer.maxHp > 0 ? selfPlayer.hp / selfPlayer.maxHp : 0;
  const hpOrbColor =
    hpRatio > 0.5
      ? 'from-[#7af08b] to-[#1a8a3e] border-[#b6ffc0]'
      : hpRatio > 0.25
        ? 'from-[#ffd56b] to-[#b56c10] border-[#ffe8a3]'
        : 'from-[#ff7e75] to-[#991a14] border-[#ffb8b2]';

  const renderEquipOverlay = (
    card: CardInstance | null,
    icon: React.ReactNode,
    slotTag?: string,
    halfWidth = false
  ) => {
    if (!card) return null;
    const selectable = selectableEquipIds.has(card.id);
    const selected =
      selectedCardId === card.id || selectedCardIds.includes(card.id);
    return (
      <SelfEquipOverlayRow
        key={card.id}
        icon={icon}
        slotTag={slotTag}
        card={card}
        selectable={selectable}
        selected={selected}
        compact={compact}
        large={large}
        halfWidth={halfWidth}
        onClick={() => {
          sfxSynth.play('ui_click');
          onToggleEquipCard(card.id);
        }}
      />
    );
  };

  return (
    <div
      className={`relative z-20 flex w-full shrink-0 items-end justify-between bg-gradient-to-t from-[#0f0b07]/95 via-[#18120c]/75 to-transparent ${
        compact
          ? 'h-[108px] px-1.5 pb-1'
          : large
            ? 'h-[222px] px-4 pb-2'
            : 'h-[192px] px-3 pb-1.5'
      }`}
    >
      {/* FAR-LEFT: Authentic Shousha Vertical Column (牌序 / 记录 / Settings Circle) */}
      <div
        className={`relative flex shrink-0 flex-col items-center justify-end ${
          compact
            ? 'w-[50px] gap-1 pb-0.5'
            : large
              ? 'w-[76px] gap-2 pb-1.5'
              : 'w-[68px] gap-1.5 pb-1'
        }`}
      >
        {autoPassWuxieActive && onClearAutoPassWuxie && (
          <button
            type="button"
            onClick={() => {
              sfxSynth.play('ui_click');
              onClearAutoPassWuxie();
            }}
            title="本回合将自动跳过无懈可击询问，点击立即恢复询问"
            className="w-full rounded border border-amber-400/75 bg-[#33220d]/95 px-1 py-0.5 text-center text-[9.5px] font-bold text-amber-200 shadow hover:border-amber-300"
          >
            免无懈 ×
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            sfxSynth.play('ui_click');
            onCycleSort();
          }}
          title="切换手牌排序（默认 / 按类 / 花色 / 点数）"
          className={`sgs-shousha-side-btn flex w-full items-center justify-center gap-1 rounded-md font-serif font-bold text-[#f3dfb4] transition active:scale-95 ${
            compact ? 'py-1 text-[10px]' : large ? 'py-2 text-sm' : 'py-1.5 text-xs'
          }`}
        >
          <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-[#e6c87a]" />
          <span>{SORT_LABEL[sortMode]}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            sfxSynth.play('ui_click');
            onToggleLog();
          }}
          title="查看出牌记录与对局战报"
          className={`sgs-shousha-side-btn flex w-full items-center justify-center gap-1 rounded-md font-serif font-bold transition active:scale-95 ${
            compact ? 'py-1 text-[10px]' : large ? 'py-2 text-sm' : 'py-1.5 text-xs'
          } ${logOpen ? 'border-[#ffe28a] text-[#ffe599]' : 'text-[#f3dfb4]'}`}
        >
          <ScrollText className="h-3.5 w-3.5 shrink-0 text-[#e6c87a]" />
          <span>记录</span>
        </button>

        {/* Bottom-left Shousha speech-bubble quick chat + utility circle menu */}
        <div
          className={`flex items-center justify-center ${
            compact ? 'flex-row gap-1' : 'flex-col gap-1.5'
          }`}
        >
          {/* Quick Chat / Taunt Bubble Button (matching Shousha bottom-left golden speech bubble) */}
          <div ref={chatRef} className="relative">
            <button
              type="button"
              onClick={() => {
                sfxSynth.play('ui_click');
                setMenuOpen(false);
                setConfirmSurrender(false);
                setChatOpen((o) => !o);
              }}
              title="快捷喊话 / 嘲讽气泡"
              aria-label="快捷聊天"
              className={`sgs-shousha-side-btn flex items-center justify-center rounded-full transition active:scale-95 ${
                compact ? 'h-6 w-6' : large ? 'h-10 w-10' : 'h-9 w-9'
              } ${
                chatOpen
                  ? 'border-[#ffe28a] text-[#ffe89e] shadow-[0_0_12px_rgba(255,214,102,0.65)]'
                  : 'border-[#d6af5e] text-[#f7d982]'
              }`}
            >
              <MessageCircleMore className={compact ? 'h-3.5 w-3.5' : 'h-5 w-5'} />
            </button>

            {chatOpen && (
              <div
                className={`absolute z-50 flex flex-col gap-2 rounded-xl sgs-panel p-2.5 ${
                  compact
                    ? 'bottom-9 left-0 w-[268px]'
                    : 'bottom-12 left-0 w-[290px]'
                }`}
              >
                <div className="flex items-center justify-between border-b border-sgs-gold/25 pb-1">
                  <span className="font-serif text-xs font-bold tracking-wider text-[#ffe599]">
                    快捷喊话
                  </span>
                  <span className="text-[10px] text-sgs-parchment/55">点击即发</span>
                </div>
                <div
                  className={`grid grid-cols-1 gap-1 overflow-y-auto sgs-scroll ${
                    compact ? 'max-h-[126px]' : 'max-h-[210px]'
                  }`}
                >
                  {QUICK_CHAT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        sfxSynth.play('ui_click');
                        onSendChat(preset.text, preset.id);
                        setChatOpen(false);
                      }}
                      className="rounded-md border border-[#a9864b]/40 bg-[#2a1f15]/85 px-2.5 py-1.5 text-left text-xs text-[#f6e7c6] transition hover:border-[#f2d07e] hover:bg-[#3d2d1d] hover:text-[#ffe9a8] active:scale-[0.98]"
                    >
                      {preset.text}
                    </button>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitCustomChat();
                  }}
                  className="flex items-center gap-1.5 border-t border-sgs-gold/25 pt-1.5"
                >
                  <input
                    ref={chatInputRef}
                    type="text"
                    value={chatText}
                    maxLength={MAX_CHAT_TEXT_LENGTH}
                    onChange={(e) => setChatText(e.target.value)}
                    placeholder="输入自定义短语…"
                    className="min-w-0 flex-1 rounded-md border border-[#a9864b]/55 bg-[#150f0a] px-2 py-1 text-xs text-[#f7ecd7] placeholder:text-[#a89474]/65 focus:border-[#f2d07e] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!chatText.trim()}
                    aria-label="发送"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#e6c87a]/80 bg-gradient-to-b from-[#7a5826] to-[#422c10] text-[#fff0c2] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </form>
              </div>
            )}
          </div>

          {/* Bottom-left circular utility button (trustee / mute / surrender) */}
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                sfxSynth.play('ui_click');
                setChatOpen(false);
                setMenuOpen((o) => !o);
              }}
              title="托管 / 音效 / 认输"
              className={`sgs-shousha-side-btn flex items-center justify-center rounded-full transition active:scale-95 ${
                compact ? 'h-6 w-6' : large ? 'h-10 w-10' : 'h-9 w-9'
              } ${selfPlayer.trustee ? 'border-amber-400 text-amber-300' : 'text-[#f3d485]'}`}
            >
              {selfPlayer.trustee ? (
                <Bot className={compact ? 'h-3.5 w-3.5' : 'h-5 w-5'} />
              ) : (
                <Settings className={compact ? 'h-3.5 w-3.5' : 'h-5 w-5'} />
              )}
            </button>

            {menuOpen && (
              <div
                className={`absolute z-50 flex w-36 flex-col gap-1 rounded-xl sgs-panel p-2 ${
                  compact ? 'bottom-9 left-0' : 'bottom-12 left-0'
                }`}
              >
              <button
                type="button"
                onClick={() => {
                  sfxSynth.play('ui_click');
                  onToggleTrustee();
                  setMenuOpen(false);
                }}
                className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  selfPlayer.trustee
                    ? 'bg-amber-700/80 text-white'
                    : 'bg-white/5 text-sgs-parchment hover:bg-white/15'
                }`}
              >
                <Bot className="h-3.5 w-3.5" />
                <span>{selfPlayer.trustee ? '取消 AI 托管' : '开启 AI 托管'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleAudio();
                }}
                className="flex items-center gap-2 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-sgs-parchment hover:bg-white/15"
              >
                {audioMuted ? (
                  <VolumeX className="h-3.5 w-3.5 text-[#ff827a]" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-[#f3d485]" />
                )}
                <span>{audioMuted ? '取消静音' : '关闭音效'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!confirmSurrender) {
                    setConfirmSurrender(true);
                    if (surrenderTimerRef.current !== null) {
                      window.clearTimeout(surrenderTimerRef.current);
                    }
                    surrenderTimerRef.current = window.setTimeout(
                      () => setConfirmSurrender(false),
                      3000
                    );
                  } else {
                    setConfirmSurrender(false);
                    setMenuOpen(false);
                    onSurrender();
                  }
                }}
                className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  confirmSurrender
                    ? 'bg-[#c92820] text-white animate-pulse'
                    : 'bg-white/5 text-[#ffaba6] hover:bg-[#8a1f1b]/60'
                }`}
              >
                <Flag className="h-3.5 w-3.5" />
                <span>{confirmSurrender ? '再点确认认输' : '投降认输'}</span>
              </button>
            </div>
          )}
          </div>
        </div>
      </div>

      {/* CENTER: Wide Adaptive Hand Card Rail */}
      <div className="relative flex h-full min-w-0 flex-1 items-end px-1">
        {/* Desktop inline skill detail tooltip popover (compact renders top-level via onInspectSkillChange so ActionBar never clips it!) */}
        {!onInspectSkillChange && inspectSkill && (
          <div className="pointer-events-none absolute -top-36 right-2 z-50 w-80 sm:w-96 max-w-[94%] rounded-xl sgs-panel p-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-sgs-gold/25 pb-1.5">
              <span className="font-serif text-base font-bold text-[#ffe599]">
                【{inspectSkill.nameZh}】
              </span>
              <span className="rounded bg-sgs-gold/25 px-2 py-0.5 text-[11px] font-semibold text-[#ffe599]">
                {inspectSkill.typeLabel}
              </span>
            </div>
            <p className="mt-2 text-xs sm:text-[13px] leading-relaxed text-[#f7ecd7]">
              {inspectSkill.descriptionZh}
            </p>
          </div>
        )}
        {handRailSlot}
      </div>

      {/* RIGHT-ADJACENT TO HAND RAIL: Prominent Shousha Skill Plaques + Hand/Limit Counter */}
      <div
        className={`flex shrink-0 flex-col items-end justify-end pb-1 pr-2 ${
          compact
            ? 'w-[86px] gap-1'
            : large
              ? 'w-[196px] gap-2'
              : 'w-[164px] gap-1.5'
        }`}
      >
        {/* Delayed judge icons & self status badges */}
        {(selfPlayer.judgeZone.length > 0 ||
          selfPlayer.chained ||
          selfPlayer.drunk ||
          selfPlayer.sealedNonLocked ||
          selfPlayer.dying) && (
          <div className="flex flex-wrap items-center justify-end gap-1">
            {selfPlayer.judgeZone.map((j, idx) => {
              const badge = DELAYED_BADGE[j.asName] ?? {
                char: '判',
                cls: 'bg-purple-800 text-white border-purple-400/50',
              };
              const cardLabel = getCardDisplayName(j.card.name, j.card.element);
              return (
                <span
                  key={`${j.card.id}_${idx}`}
                  title={`${CARD_DEFS[j.asName]?.labelZh ?? j.asName} (${SUIT_SYMBOL[j.card.suit]}${formatRank(j.card.rank)} ${cardLabel})`}
                  className={`inline-flex h-5 w-5 items-center justify-center rounded border font-serif text-[11px] font-bold shadow ${badge.cls}`}
                >
                  {badge.char}
                </span>
              );
            })}
            {selfPlayer.chained && (
              <span className="inline-flex items-center gap-0.5 rounded border border-sgs-gold/60 bg-[#251a33]/90 px-1 text-[9px] font-bold text-[#f3d485]">
                <Link2 className="h-2.5 w-2.5 text-[#c084fc]" />
                连环
              </span>
            )}
            {selfPlayer.drunk && (
              <span className="rounded border border-[#ff92a6]/70 bg-[#8a192e]/95 px-1 text-[9px] font-bold text-[#ffe3e8]">
                酒
              </span>
            )}
            {selfPlayer.sealedNonLocked && (
              <span className="rounded border border-purple-300/60 bg-[#3a284d]/95 px-1 text-[9px] font-bold text-purple-100">
                封技
              </span>
            )}
            {selfPlayer.dying && (
              <span className="animate-pulse rounded bg-[#d92d25] px-1 text-[9px] font-bold text-white">
                濒死
              </span>
            )}
          </div>
        )}

        {/* Shousha golden skill buttons right above hand/limit */}
        <div
          className={`flex w-full flex-wrap justify-end gap-1.5 overflow-y-auto sgs-scroll ${
            compact ? 'max-h-[72px]' : large ? 'max-h-[144px]' : 'max-h-[120px]'
          }`}
        >
          {generalSkillMetas.flatMap((skill) => {
            const variants = usableBySkillId.get(skill.id) ?? [];
            const runtime = selfPlayer.skills.find((s) => s.skillId === skill.id);
            const isSealed = Boolean(runtime?.sealed);

            const typeLabel =
              skill.type === 'locked'
                ? '锁定技'
                : skill.type === 'viewAs'
                  ? '转化技'
                  : skill.type === 'active'
                    ? '主动技'
                    : '触发技';

            const switchTag =
              runtime?.switchState === 'yang'
                ? '阳'
                : runtime?.switchState === 'yin'
                  ? '阴'
                  : null;

            if (variants.length > 0 && !isSealed) {
              return variants.map((variant) => {
                const optKey = getSkillOptionKey(variant);
                const isActive = activeSkillKey === optKey;
                const baseLabel = variant.labelZh || skill.nameZh;
                const displayLabel =
                  switchTag && !baseLabel.includes(switchTag)
                    ? `${baseLabel}·${switchTag}`
                    : baseLabel;
                return (
                  <button
                    key={optKey}
                    type="button"
                    onMouseEnter={() =>
                      updateInspectSkill({
                        nameZh: baseLabel,
                        typeLabel,
                        descriptionZh: variant.hintZh || skill.descriptionZh,
                      })
                    }
                    onMouseLeave={() => updateInspectSkill(null)}
                    onClick={() => {
                      sfxSynth.play('ui_click');
                      onToggleSkill(optKey);
                    }}
                    className={`rounded-md border font-serif font-extrabold tracking-wider transition ${
                      compact
                        ? 'px-2 py-0.5 text-[10px]'
                        : large
                          ? 'min-w-[82px] px-3.5 py-2 text-[15px]'
                          : 'min-w-[70px] px-3 py-1.5 text-sm'
                    } ${
                      isActive
                        ? 'border-[#ffe599] bg-gradient-to-b from-[#cc362d] to-[#7d1915] text-[#fff6df] shadow-[0_0_14px_rgba(255,214,102,0.85)]'
                        : 'cursor-pointer border-[#f2d07e] bg-gradient-to-b from-[#7a5826] via-[#543a16] to-[#36240d] text-[#ffefba] shadow-gold-glow hover:brightness-115'
                    }`}
                  >
                    {displayLabel}
                  </button>
                );
              });
            }

            return [
              <button
                key={skill.id}
                type="button"
                onMouseEnter={() =>
                  updateInspectSkill({
                    nameZh: skill.nameZh,
                    typeLabel,
                    descriptionZh: skill.descriptionZh,
                  })
                }
                onMouseLeave={() => updateInspectSkill(null)}
                onClick={() =>
                  updateInspectSkill((prev) =>
                    prev?.nameZh === skill.nameZh
                      ? null
                      : {
                          nameZh: skill.nameZh,
                          typeLabel,
                          descriptionZh: skill.descriptionZh,
                        }
                  )
                }
                className={`rounded-md border font-serif font-bold tracking-wider transition ${
                  compact
                    ? 'px-1.5 py-0.5 text-[10px]'
                    : large
                      ? 'min-w-[82px] px-3.5 py-2 text-[15px]'
                      : 'min-w-[70px] px-3 py-1.5 text-sm'
                } ${
                  isSealed
                    ? 'border-purple-400/40 bg-[#1e1724]/90 text-purple-300/50 line-through'
                    : 'border-[#a8864c]/75 bg-gradient-to-b from-[#332518]/95 to-[#1f160e]/95 text-[#f0dab0] hover:border-[#f0cf7d] hover:text-[#ffe599]'
                }`}
              >
                {skill.nameZh}
                {switchTag ? `·${switchTag}` : ''}
              </button>,
            ];
          })}

          {extraUsableSkills.map((skill) => {
            const optKey = getSkillOptionKey(skill);
            const isActive = activeSkillKey === optKey;
            return (
              <button
                key={optKey}
                type="button"
                onMouseEnter={() =>
                  updateInspectSkill({
                    nameZh: skill.labelZh,
                    typeLabel: skill.mode === 'viewAs' ? '装备转化' : '主动',
                    descriptionZh: skill.hintZh ?? `发动「${skill.labelZh}」`,
                  })
                }
                onMouseLeave={() => updateInspectSkill(null)}
                onClick={() => {
                  sfxSynth.play('ui_click');
                  onToggleSkill(optKey);
                }}
                className={`rounded-md border font-serif font-bold transition ${
                  compact
                    ? 'px-2 py-0.5 text-[10px]'
                    : large
                      ? 'px-3.5 py-2 text-[15px]'
                      : 'px-3 py-1.5 text-sm'
                } ${
                  isActive
                    ? 'border-[#ffe599] bg-gradient-to-b from-[#2c7a52] to-[#1a4d33] text-white shadow-gold-glow'
                    : 'cursor-pointer border-[#65c492] bg-[#183324]/95 text-[#a7f5cb] hover:border-[#ffe599]'
                }`}
              >
                {skill.labelZh}
              </button>
            );
          })}
        </div>

        {/* Iconic Shousha Hand / Limit Counter (e.g. [叠牌] 12/8) */}
        <div
          title={`当前手牌 ${selfPlayer.handCount} 张 / 手牌上限 ${selfPlayer.handLimit} 张 · 攻击范围 ${selfPlayer.attackRange}`}
          className={`flex items-center gap-1.5 rounded-md border border-[#b59150]/75 bg-[#1a130c]/95 shadow ${
            compact ? 'px-2 py-0.5' : large ? 'px-3 py-1' : 'px-2.5 py-0.5'
          }`}
        >
          <Layers className={large ? 'h-4 w-4 text-[#f3d485]' : 'h-3.5 w-3.5 text-[#f3d485]'} />
          <span
            className={`font-mono font-black tracking-tight ${
              compact ? 'text-xs' : large ? 'text-lg' : 'text-base'
            } ${
              selfPlayer.handCount > selfPlayer.handLimit
                ? 'text-[#ff8f87]'
                : 'text-[#fff4d4]'
            }`}
          >
            {selfPlayer.handCount}/{selfPlayer.handLimit}
          </span>
        </div>
      </div>

      {/* BOTTOM-RIGHT: Authentic Shousha Vertical Self General Card WITH INTEGRATED EQUIP OVERLAY! */}
      <div
        role={isValidTarget ? 'button' : undefined}
        tabIndex={isValidTarget ? 0 : undefined}
        onClick={isValidTarget ? () => onSelectTarget(selfPlayer.playerId) : undefined}
        className={`relative shrink-0 overflow-hidden rounded-[9px] border-2 bg-[#1a140e] shadow-[0_6px_24px_rgba(0,0,0,0.82)] transition-all ${
          compact
            ? 'w-[136px] h-[98px]'
            : large
              ? 'w-[214px] h-[212px]'
              : 'w-[184px] h-[182px]'
        } ${
          isSelectedTarget
            ? 'border-[#ff5a52] shadow-crimson-glow ring-2 ring-[#ff7870]/80 cursor-pointer'
            : isValidTarget
              ? 'border-[#ffe28a] shadow-gold-strong ring-2 ring-[#f3c65d]/75 cursor-pointer'
              : isActiveTurn
                ? 'sgs-shousha-active-glow'
                : 'border-[#b89452]'
        }`}
      >
        {/* Full-bleed self general portrait */}
        <GeneralPortrait
          generalId={selfPlayer.generalId}
          kingdom={selfPlayer.kingdom}
          dead={!selfPlayer.alive}
          compact={compact}
          large={large}
          shoushaOverlay
          className="h-full w-full"
        />

        {/* Top-right Shousha circular role seal (先 / 后) matching reference screenshot! */}
        {(selfPlayer.role === 'duelist_a' || selfPlayer.role === 'duelist_b') && (
          <div
            title={
              selfPlayer.role === 'duelist_a'
                ? '本局先手（起手 4 张）'
                : '本局后手（起手 5 张，含后手补偿）'
            }
            className={`pointer-events-none absolute right-1.5 top-1.5 z-20 flex items-center justify-center rounded-full border-2 font-serif font-black shadow-[0_2px_8px_rgba(0,0,0,0.8)] ${
              compact
                ? 'h-5 w-5 text-[10px]'
                : large
                  ? 'h-8 w-8 text-sm'
                  : 'h-7 w-7 text-xs'
            } ${
              selfPlayer.role === 'duelist_a'
                ? 'border-[#ffe699] bg-gradient-to-b from-[#d99726] via-[#b83226] to-[#731814] text-[#fff6db]'
                : 'border-[#96f0be] bg-gradient-to-b from-[#2f8c58] to-[#1a5233] text-[#ecfff4]'
            }`}
          >
            {selfPlayer.role === 'duelist_a' ? '先' : '后'}
          </div>
        )}

        {/* Left vertical HP orb + numeric hp/maxHp */}
        <div
          className={`pointer-events-none absolute z-20 flex flex-col items-center gap-0.5 rounded bg-black/80 border border-[#c8a253]/55 ${
            compact ? 'left-1 bottom-1 w-[30px] px-0.5 py-0.5' : 'left-1.5 bottom-1.5 px-1 py-1'
          }`}
        >
          <span
            className={`rounded-full border bg-gradient-to-br shadow ${
              compact ? 'h-3 w-3' : large ? 'h-4 w-4' : 'h-3.5 w-3.5'
            } ${hpOrbColor}`}
          />
          <span
            className={`font-mono font-black leading-none text-[#fff2cc] ${
              compact ? 'text-[9px]' : large ? 'text-[11px]' : 'text-[10px]'
            }`}
          >
            {Math.max(0, selfPlayer.hp)}/{selfPlayer.maxHp}
          </span>
        </div>

        {/* LOWER-HALF INTEGRATED EQUIP & MARKS OVERLAY (strictly right of HP badge — zero overlap!) */}
        <div
          className={`absolute z-20 flex flex-col gap-[2px] ${
            compact
              ? 'bottom-1 right-1 left-[38px]'
              : large
                ? 'bottom-1.5 right-1.5 left-[38px] gap-[2.5px]'
                : 'bottom-1.5 right-1.5 left-[34px] gap-[2.5px]'
          }`}
        >
          {/* Active marks & exile counters tucked cleanly above equips (like 「镇边 ♥♦♣♠」!) */}
          {(selfPlayer.marks.length > 0 ||
            selfPlayer.exiles.some((e) => e.count > 0)) && (
            <div className="rounded bg-[#120d09]/85 px-1 py-[1px] border border-[#b68f4c]/40">
              <SkillMarkBadges
                marks={selfPlayer.marks}
                exiles={selfPlayer.exiles}
                compact
              />
            </div>
          )}

          {/* 4 Equip slots right inside bottom-right general card */}
          {renderEquipOverlay(
            selfPlayer.equips.weapon,
            <Swords className="h-2.5 w-2.5" />
          )}
          {renderEquipOverlay(
            selfPlayer.equips.armor,
            <Shield className="h-2.5 w-2.5" />
          )}
          {(selfPlayer.equips.plusHorse || selfPlayer.equips.minusHorse) && (() => {
            const bothHorses = Boolean(
              selfPlayer.equips.plusHorse && selfPlayer.equips.minusHorse
            );
            return (
              <div
                className={
                  bothHorses
                    ? 'grid grid-cols-2 gap-[2px]'
                    : 'flex flex-col gap-[2px]'
                }
              >
                {renderEquipOverlay(
                  selfPlayer.equips.plusHorse,
                  <span className="text-[8px]">马</span>,
                  '+1',
                  bothHorses
                )}
                {renderEquipOverlay(
                  selfPlayer.equips.minusHorse,
                  <span className="text-[8px]">马</span>,
                  '-1',
                  bothHorses
                )}
              </div>
            );
          })()}
        </div>

        {isValidTarget && (
          <div className="pointer-events-none absolute inset-x-1 top-1/2 z-30 -translate-y-1/2 rounded bg-[#c92820]/92 py-0.5 text-center text-[10px] font-bold text-white shadow">
            {isSelectedTarget ? (
              `目标 ${targetOrderIndex + 1}`
            ) : (
              <span className="inline-flex items-center gap-0.5">
                <Sparkles className="h-2.5 w-2.5" /> 选择自己
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
