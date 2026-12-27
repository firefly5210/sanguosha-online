import React, { useState } from 'react';
import {
  CARD_DEFS,
  KINGDOM_NAME_ZH,
  SUIT_SYMBOL,
  formatRank,
  getGeneralMeta,
  getSuitColor,
  type CardInstance,
  type JudgeCardView,
  type PublicPlayerView,
} from '@sgs/shared';
import { Bot, Link2, Shield, Sparkles, Swords, WifiOff } from 'lucide-react';
import { GeneralPortrait } from '../common/GeneralPortrait';
import { SkillMarkBadges } from '../common/SkillMarkBadges';
import { getKingdomTheme } from '../common/kingdomTheme';
import { JudgeZoneStrip } from './JudgeZoneStrip';

export interface OpponentCombatHint {
  text: string;
  tone: 'danger' | 'warn' | 'info';
}

interface OpponentSeatProps {
  player: PublicPlayerView;
  resolvingJudges?: JudgeCardView[];
  isActiveTurn: boolean;
  thinkingLabelZh?: string | null;
  isValidTarget: boolean;
  targetOrderIndex: number; // -1 if not selected, >= 0 if selected
  distanceFromSelf?: number | null;
  combatHint?: OpponentCombatHint | null;
  compact?: boolean;
  mediumShort?: boolean;
  large?: boolean;
  onSelectTarget: (playerId: string) => void;
  onInspectPlayer?: (player: PublicPlayerView | null) => void;
  onOpenDetail?: (player: PublicPlayerView) => void;
}

/** Vertical Shousha jade magatamas (matches the green orbs along the left edge in reference). */
const VerticalHpOrbs: React.FC<{
  hp: number;
  maxHp: number;
  compact?: boolean;
  mediumShort?: boolean;
  large?: boolean;
}> = ({
  hp,
  maxHp,
  compact = false,
  mediumShort = false,
  large = false,
}) => {
  const safeHp = Math.max(0, hp);
  const ratio = maxHp > 0 ? safeHp / maxHp : 0;
  const fillClass =
    ratio > 0.5
      ? 'from-[#7af08b] via-[#2ec75b] to-[#147a34] border-[#b6ffc0]'
      : ratio > 0.25
        ? 'from-[#ffd56b] via-[#e39724] to-[#8c520d] border-[#ffe8a3]'
        : 'from-[#ff7e75] via-[#d92f27] to-[#7a1410] border-[#ffb8b2]';

  if (compact) {
    return (
      <div className="flex items-center gap-0.5 rounded bg-black/80 px-1 py-[1px] border border-sgs-gold/55 shadow">
        <span className={`h-2.5 w-2.5 rounded-full border bg-gradient-to-br ${fillClass}`} />
        <span className="font-mono text-[9px] font-bold leading-none text-[#ffe699]">
          {safeHp}/{maxHp}
        </span>
      </div>
    );
  }

  if (maxHp > 5) {
    return (
      <div className="flex flex-col items-center gap-0.5 rounded bg-black/75 px-1 py-0.5 border border-sgs-gold/50">
        <span
          className={`rounded-full border bg-gradient-to-br shadow ${large ? 'h-4 w-4' : 'h-3.5 w-3.5'} ${fillClass}`}
        />
        <span className={`font-mono font-bold leading-none text-[#ffe699] ${large ? 'text-[11px]' : 'text-[10px]'}`}>
          {safeHp}/{maxHp}
        </span>
      </div>
    );
  }

  return (
    <div className={`flex flex-col items-center ${mediumShort ? 'gap-[2px]' : 'gap-[3px]'}`}>
      {Array.from({ length: maxHp }, (_, idx) => {
        const filled = idx < safeHp;
        return (
          <span
            key={idx}
            className={`rounded-full border shadow-sm ${
              mediumShort ? 'h-2.5 w-2.5' : large ? 'h-4 w-4' : 'h-3.5 w-3.5'
            } ${
              filled
                ? `bg-gradient-to-br ${fillClass}`
                : 'border-[#5a4e42] bg-[#1e1813]/85'
            }`}
          />
        );
      })}
    </div>
  );
};

const MiniEquipStrip: React.FC<{
  icon: React.ReactNode;
  card: CardInstance;
  extra?: string;
  compact?: boolean;
  large?: boolean;
}> = ({ icon, card, extra, compact = false, large = false }) => {
  const def = CARD_DEFS[card.name];
  const color = getSuitColor(card.suit);
  return (
    <div
      title={`${def.labelZh} (${SUIT_SYMBOL[card.suit]}${formatRank(card.rank)})\n${def.descriptionZh}`}
      className={`flex items-center rounded-[3px] border border-[#b68f4c]/55 bg-[#120d09]/90 leading-none text-[#f4e6c8] ${
        compact
          ? 'h-[14px] gap-0.5 px-1 text-[8px]'
          : large
            ? 'gap-1 px-1.5 py-[2px] text-[11px]'
            : 'gap-1 px-1.5 py-[1.5px] text-[10px]'
      }`}
    >
      <span className="shrink-0 text-[#e6c87a]">{icon}</span>
      <span
        className={`shrink-0 font-mono font-bold ${
          compact ? 'text-[7.5px]' : large ? 'text-[10.5px]' : 'text-[9.5px]'
        } ${
          color === 'red' ? 'text-[#ff6a62]' : 'text-[#ded7c8]'
        }`}
      >
        {SUIT_SYMBOL[card.suit]}
        {formatRank(card.rank)}
      </span>
      <span className="min-w-0 truncate font-serif font-medium">{def.labelZh}</span>
      {extra && (
        <span className={`ml-auto shrink-0 font-mono font-bold text-[#e6c87a] ${compact ? 'text-[7.5px]' : 'text-[9.5px]'}`}>
          {extra}
        </span>
      )}
    </div>
  );
};

/**
 * Authentic Shousha vertical opponent portrait card (matching reference screenshot):
 * - Slim vertical full-bleed general portrait
 * - Top-left vertical kingdom badge & vertical general name
 * - Left vertical emerald magatama HP orbs
 * - Bottom-left stacked card badge + bold hand count
 * - Lower-half compact equip rows overlay
 * - Emerald-green active turn outer glow + bottom "◇ 出牌 思考中..." status pill
 * - Hover / tap skill detail popover (usable during mulligan & mid-game!)
 */
export const OpponentSeat: React.FC<OpponentSeatProps> = ({
  player,
  resolvingJudges = [],
  isActiveTurn,
  thinkingLabelZh,
  isValidTarget,
  targetOrderIndex,
  distanceFromSelf = null,
  combatHint = null,
  compact = false,
  mediumShort = false,
  large = false,
  onSelectTarget,
  onInspectPlayer,
  onOpenDetail,
}) => {
  const [inspectOpen, setInspectOpen] = useState(false);
  const setInspect = (next: boolean) => {
    setInspectOpen(next);
    if (onInspectPlayer) {
      onInspectPlayer(next ? player : null);
    }
  };
  const meta = player.generalId ? getGeneralMeta(player.generalId) : null;
  const theme = getKingdomTheme(player.kingdom);
  const isSelectedTarget = targetOrderIndex >= 0;

  const hasEquips = Boolean(
    player.equips.weapon ||
      player.equips.armor ||
      player.equips.plusHorse ||
      player.equips.minusHorse
  );

  const statusText =
    thinkingLabelZh ?? (isActiveTurn && player.alive ? '行动中...' : null);

  return (
    <div
      className="relative flex flex-col items-center"
      onMouseEnter={() => setInspect(true)}
      onMouseLeave={() => setInspect(false)}
    >
      {/* Top nickname & delayed judge strip floating cleanly above card */}
      <div
        className={`mb-0.5 flex items-center gap-1 rounded-full border border-[#a9864c]/60 bg-[#1a130c]/90 shadow ${
          compact ? 'px-1.5 py-0 text-[9.5px] leading-[15px]' : 'px-2 py-[1px] text-[10px]'
        }`}
      >
        {player.isAi && <Bot className="h-2.5 w-2.5 shrink-0 text-[#e6c87a]" />}
        <span className={`truncate font-medium text-[#f5e7ca] ${compact ? 'max-w-[74px]' : 'max-w-[92px]'}`}>
          {player.nickname}
        </span>
        {!player.connected && !player.isAi && (
          <WifiOff className="h-3 w-3 text-[#ff736a]" aria-label="断线" />
        )}
        {player.trustee && !player.isAi && (
          <span className="rounded bg-amber-800/80 px-1 text-[8px] text-amber-100">
            托管
          </span>
        )}
        {onOpenDetail && (
          <button
            type="button"
            title="查看武将技能与装备详情"
            aria-label={`查看 ${player.nickname} 详情`}
            onClick={(e) => {
              e.stopPropagation();
              onOpenDetail(player);
            }}
            className="ml-0.5 rounded border border-[#e6c87a]/70 bg-[#2d2113] px-1 text-[9px] font-bold leading-[14px] text-[#ffe599] hover:border-[#ffe599] hover:bg-[#42301a]"
          >
            详
          </button>
        )}
        {compact &&
          (player.marks.length > 0 ||
            player.exiles.some((e) => e.count > 0)) && (
            <SkillMarkBadges
              marks={player.marks}
              exiles={player.exiles}
              compact
            />
          )}
      </div>

      {/* Vertical Shousha Portrait Shell */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          if (isValidTarget) {
            onSelectTarget(player.playerId);
          } else if (onOpenDetail) {
            onOpenDetail(player);
          } else {
            setInspect(!inspectOpen);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (isValidTarget) onSelectTarget(player.playerId);
            else if (onOpenDetail) onOpenDetail(player);
            else setInspect(!inspectOpen);
          }
        }}
        className={`relative rounded-[9px] p-[2px] transition-all duration-200 ${
          compact
            ? 'w-[148px] h-[102px]'
            : mediumShort
              ? 'w-[138px] h-[170px]'
              : large
                ? 'w-[196px] h-[250px]'
                : 'w-[164px] h-[206px]'
        } ${
          theme.isGod && player.alive && !isActiveTurn && !isValidTarget
            ? 'shen-border-shimmer'
            : ''
        } ${isValidTarget ? 'cursor-pointer hover:scale-[1.04]' : 'cursor-pointer'}`}
      >
        {/* Shousha diamond delayed-trick badges (`乐` / `兵` / `电`) floating right beside opponent portrait */}
        {(player.judgeZone.length > 0 || resolvingJudges.length > 0) && (
          <div
            className={`pointer-events-auto absolute z-30 ${
              compact ? 'right-full mr-2 top-2' : 'right-full mr-2.5 top-3'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <JudgeZoneStrip
              judgeZone={player.judgeZone}
              resolvingJudges={resolvingJudges}
              compact={compact}
              direction="column"
            />
          </div>
        )}
        <div
          className={`relative flex h-full w-full flex-col overflow-hidden rounded-[7px] border-2 bg-[#1a140e] shadow-[0_6px_18px_rgba(0,0,0,0.7)] transition-all ${
            isSelectedTarget
              ? 'border-[#ff5a52] shadow-crimson-glow ring-2 ring-[#ff7870]/80'
              : isValidTarget
                ? 'border-[#ffe184] shadow-gold-strong ring-2 ring-[#f3c65d]/75'
                : isActiveTurn && player.alive
                  ? 'sgs-shousha-active-glow'
                  : 'border-[#9e7d45]/85'
          } ${player.flipped ? 'rotate-180' : ''}`}
        >
          {/* Full-bleed portrait with top-left vertical kingdom + name & bottom-right stamp */}
          <GeneralPortrait
            generalId={player.generalId}
            kingdom={player.kingdom}
            dead={!player.alive}
            compact={compact}
            large={large}
            shoushaOverlay
            hideVersionStamp={hasEquips}
            className="h-full w-full"
          />

          {/* Left vertical HP magatama orbs below vertical name (on compact, tucked cleanly top-right below role seal!) */}
          {!compact && (
            <div
              className={`pointer-events-none absolute left-1.5 z-20 ${
                mediumShort ? 'bottom-8' : large ? 'bottom-10' : 'bottom-9'
              }`}
            >
              <VerticalHpOrbs
                hp={player.hp}
                maxHp={player.maxHp}
                mediumShort={mediumShort}
                large={large}
              />
            </div>
          )}

          {/* Top-right Shousha circular role seal (先 / 后) + compact HP pill + combat badges */}
          <div className="pointer-events-none absolute right-1.5 top-1.5 z-20 flex flex-col items-end gap-1">
            {(player.role === 'duelist_a' || player.role === 'duelist_b') && (
              <span
                title={player.role === 'duelist_a' ? '本局先手（起手 4 张）' : '本局后手（起手 5 张）'}
                className={`flex items-center justify-center rounded-full border-2 font-serif font-black shadow-[0_2px_8px_rgba(0,0,0,0.8)] ${
                  compact
                    ? 'h-5 w-5 text-[10px]'
                    : large
                      ? 'h-8 w-8 text-sm'
                      : 'h-7 w-7 text-xs'
                } ${
                  player.role === 'duelist_a'
                    ? 'border-[#ffe699] bg-gradient-to-b from-[#d99726] via-[#b83226] to-[#731814] text-[#fff6db]'
                    : 'border-[#96f0be] bg-gradient-to-b from-[#2f8c58] to-[#1a5233] text-[#ecfff4]'
                }`}
              >
                {player.role === 'duelist_a' ? '先' : '后'}
              </span>
            )}
            {compact && (
              <VerticalHpOrbs hp={player.hp} maxHp={player.maxHp} compact />
            )}
            {player.drunk && (
              <span className="rounded border border-[#ff92a6]/70 bg-[#8a192e]/95 px-1 text-[9px] font-bold text-[#ffe3e8] shadow">
                酒
              </span>
            )}
            {player.sealedNonLocked && (
              <span className="rounded border border-purple-300/60 bg-[#3a284d]/95 px-1 text-[9px] font-bold text-purple-100 shadow">
                封技
              </span>
            )}
            {player.dying && (
              <span className="animate-pulse rounded bg-[#d92d25] px-1 text-[9px] font-bold text-white shadow">
                濒死
              </span>
            )}
          </div>

          {/* Iron chain ribbon across middle */}
          {player.chained && (
            <div className="pointer-events-none absolute inset-x-0 top-1/2 z-20 flex -translate-y-1/2 items-center justify-center gap-0.5 border-y border-[#e6c87a]/70 bg-[#171024]/90 py-0.5 text-[10px] font-bold text-[#f3d485]">
              <Link2 className="h-3 w-3 text-[#c084fc]" />
              <span>连环</span>
            </div>
          )}

          {/* Lower-right compact equip stack + marks overlay (clears bottom-left hand counter badge!) */}
          {(hasEquips || (!compact && (player.marks.length > 0 || player.exiles.some((e) => e.count > 0)))) && (
            <div
              className={`pointer-events-none absolute bottom-1 right-1 z-20 flex flex-col ${
                compact
                  ? 'left-[32px] gap-[1px]'
                  : large
                    ? 'left-[40px] gap-[2px]'
                    : 'left-[36px] gap-[2px]'
              }`}
            >
              {!compact && (player.marks.length > 0 || player.exiles.some((e) => e.count > 0)) && (
                <div className="rounded bg-[#120d09]/85 px-1 py-[1px]">
                  <SkillMarkBadges
                    marks={player.marks}
                    exiles={player.exiles}
                    compact
                  />
                </div>
              )}
              {player.equips.weapon && (
                <MiniEquipStrip
                  icon={<Swords className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />}
                  card={player.equips.weapon}
                  extra={String(CARD_DEFS[player.equips.weapon.name].attackRange ?? 1)}
                  compact={compact}
                  large={large}
                />
              )}
              {player.equips.armor && (
                <MiniEquipStrip
                  icon={<Shield className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />}
                  card={player.equips.armor}
                  compact={compact}
                  large={large}
                />
              )}
              {(player.equips.plusHorse || player.equips.minusHorse) && (
                <div
                  className={
                    player.equips.plusHorse && player.equips.minusHorse
                      ? 'grid grid-cols-2 gap-[2px]'
                      : 'flex flex-wrap items-center gap-0.5'
                  }
                >
                  {player.equips.plusHorse && (
                    <span
                      title={`+1 ${CARD_DEFS[player.equips.plusHorse.name].labelZh} (${SUIT_SYMBOL[player.equips.plusHorse.suit]}${formatRank(player.equips.plusHorse.rank)})`}
                      className={`inline-flex min-w-0 items-center gap-0.5 truncate rounded-[3px] border border-[#b68f4c]/50 bg-[#120d09]/90 px-1 font-bold text-[#9bd1ff] ${
                        compact ? 'h-[14px] text-[7.5px] leading-none' : 'text-[8.5px]'
                      }`}
                    >
                      <span className="shrink-0">+1</span>
                      <span
                        className={`shrink-0 font-mono ${
                          getSuitColor(player.equips.plusHorse.suit) === 'red'
                            ? 'text-[#ff6a62]'
                            : 'text-[#ded7c8]'
                        }`}
                      >
                        {SUIT_SYMBOL[player.equips.plusHorse.suit]}
                        {formatRank(player.equips.plusHorse.rank)}
                      </span>
                      <span className="truncate font-serif text-[#f4e6c8]">
                        {CARD_DEFS[player.equips.plusHorse.name].labelZh}
                      </span>
                    </span>
                  )}
                  {player.equips.minusHorse && (
                    <span
                      title={`-1 ${CARD_DEFS[player.equips.minusHorse.name].labelZh} (${SUIT_SYMBOL[player.equips.minusHorse.suit]}${formatRank(player.equips.minusHorse.rank)})`}
                      className={`inline-flex min-w-0 items-center gap-0.5 truncate rounded-[3px] border border-[#b68f4c]/50 bg-[#120d09]/90 px-1 font-bold text-[#ff9b8f] ${
                        compact ? 'h-[14px] text-[7.5px] leading-none' : 'text-[8.5px]'
                      }`}
                    >
                      <span className="shrink-0">-1</span>
                      <span
                        className={`shrink-0 font-mono ${
                          getSuitColor(player.equips.minusHorse.suit) === 'red'
                            ? 'text-[#ff6a62]'
                            : 'text-[#ded7c8]'
                        }`}
                      >
                        {SUIT_SYMBOL[player.equips.minusHorse.suit]}
                        {formatRank(player.equips.minusHorse.rank)}
                      </span>
                      <span className="truncate font-serif text-[#f4e6c8]">
                        {CARD_DEFS[player.equips.minusHorse.name].labelZh}
                      </span>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Bottom-left Shousha hand card counter badge (like [5] in screenshot!) */}
          <div
            title={`手牌 ${player.handCount} / 上限 ${player.handLimit}`}
            className={`pointer-events-none absolute bottom-1.5 left-1.5 z-30 flex items-center justify-center rounded-[4px] border border-[#e6c87a]/85 bg-gradient-to-b from-[#3b2b1a] to-[#1a120b] font-mono font-extrabold text-[#fff4d4] shadow-[0_2px_6px_rgba(0,0,0,0.85)] ${
              compact
                ? 'h-6 min-w-[22px] px-1 text-xs'
                : large
                  ? 'h-8 min-w-[30px] px-1.5 text-base'
                  : 'h-7 min-w-[26px] px-1.5 text-sm'
            }`}
          >
            {player.handCount}
          </div>
        </div>

        {/* Target lock indicator (tucked below role seal so it never covers 先/后 or nickname!) */}
        {isValidTarget && (
          <div
            className={`pointer-events-none absolute -right-2 z-40 flex items-center gap-0.5 rounded-full border font-bold shadow-lg whitespace-nowrap ${
              compact ? 'top-[28px] px-1.5 py-[1px] text-[9.5px]' : 'top-[36px] px-2 py-0.5 text-[11px]'
            } ${
              isSelectedTarget
                ? 'border-[#ffb5b0] bg-[#c92820] text-white shadow-crimson-glow'
                : 'border-[#ffe28a] bg-[#24180d] text-[#ffe28a] shadow-gold-glow'
            }`}
          >
            {isSelectedTarget ? (
              <span>目标 {targetOrderIndex + 1}</span>
            ) : (
              <>
                <Sparkles className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
                <span>可选</span>
              </>
            )}
          </div>
        )}

        {/* Shousha live combat preview badge (armor immunity warning / burst damage estimate) */}
        {combatHint && player.alive && (
          <div
            className={`pointer-events-none absolute -bottom-2.5 left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-full border px-2 py-[1px] text-[10px] font-bold shadow-lg ${
              combatHint.tone === 'warn'
                ? 'border-[#ffcf70] bg-[#4a2b0d]/95 text-[#ffe6a3]'
                : combatHint.tone === 'danger'
                  ? 'border-[#ff8a80] bg-[#7a1612]/95 text-[#ffeceb]'
                  : 'border-[#9bd1ff] bg-[#142a40]/95 text-[#dcefff]'
            }`}
          >
            {combatHint.text}
          </div>
        )}
      </div>

      {/* Shousha bottom action / thinking pill (on compact, tucked beside portrait so it never covers center cards!) */}
      {statusText && player.alive && (
        <div
          className={`flex items-center gap-1 rounded-full border border-[#6be078]/75 bg-[#131d14]/90 px-2 py-[2px] text-[9.5px] font-semibold text-[#c5ffcb] shadow-md whitespace-nowrap ${
            compact
              ? 'pointer-events-none absolute left-full top-1/2 ml-1.5 -translate-y-1/2 z-30'
              : 'mt-1 text-[10px] px-2.5'
          }`}
        >
          <span className="inline-block h-1.5 w-1.5 rotate-45 bg-[#6ef07c]" />
          <span>{statusText}</span>
        </div>
      )}

      {/* Opponent General Skill Inspector Popover (when not lifted to GameTablePage top-level) */}
      {!onInspectPlayer && inspectOpen && meta && !isValidTarget && (
        <div
          className={`${
            compact
              ? 'pointer-events-auto fixed left-1/2 top-[34px] -translate-x-1/2 z-[60] w-[min(90vw,340px)]'
              : 'pointer-events-none absolute top-full mt-2 left-1/2 -translate-x-1/2 sm:left-full sm:top-5 sm:mt-0 sm:ml-3 sm:translate-x-0 z-50 w-[min(86vw,320px)] sm:w-80'
          } rounded-xl sgs-panel p-3 text-left`}
          onClick={compact ? () => setInspect(false) : undefined}
        >
          <div className="flex items-center justify-between gap-2 border-b border-sgs-gold/30 pb-2">
            <div className="flex items-center gap-2">
              <span className={`rounded border px-1.5 py-0.5 font-serif text-xs font-bold ${theme.badgeBg}`}>
                {KINGDOM_NAME_ZH[meta.kingdom]}
              </span>
              <span className="font-serif text-base font-bold text-[#ffe599]">
                {meta.nameZh}
              </span>
            </div>
            <span className="font-mono text-xs font-semibold text-[#9ff2ab]">
              体力 {player.hp}/{player.maxHp}
            </span>
          </div>
          <div className="mt-2.5 space-y-2">
            {meta.skills.map((sk) => (
              <div key={sk.id} className="text-xs leading-relaxed text-[#f5ead4]">
                <span className="font-serif font-bold text-[#ffe599]">
                  【{sk.nameZh}】
                </span>
                {sk.descriptionZh}
              </div>
            ))}
          </div>
          <div className="mt-2.5 flex items-center justify-between border-t border-sgs-gold/20 pt-1.5 text-[11px] text-sgs-parchment/70">
            <span>手牌 {player.handCount}/{player.handLimit}</span>
            {distanceFromSelf !== null && (
              <span className="text-[#ffe599] font-semibold">
                距离 {distanceFromSelf}
              </span>
            )}
            <span>攻击范围 {player.attackRange}</span>
          </div>
        </div>
      )}
    </div>
  );
};
