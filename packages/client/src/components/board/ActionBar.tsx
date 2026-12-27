import React, { useEffect, useState } from 'react';
import type { InteractionRequest, RoleId } from '@sgs/shared';
import { Check, RefreshCw, SkipForward, Sparkles, X } from 'lucide-react';
import { sfxSynth } from '../../assets/sfxSynth';
import type { PromptInteractionDerived } from '../../store/useGameStore';

interface ActionBarProps {
  prompt: InteractionRequest | null;
  selfRole?: RoleId;
  deadlineMs: number | null;
  totalMs: number | null;
  derived: PromptInteractionDerived;
  waitingText: string;
  compact?: boolean;
  onConfirm: () => void;
  onRecast: () => void;
  onCancel: () => void;
  onEndPlayPhase: () => void;
  onChooseOption: (optionId: string) => void;
  onMulligan: (redraw: boolean) => void;
  onSkipWuxieThisTurn?: () => void;
}

/**
 * Authentic Shousha inline action bar floating cleanly right ABOVE the hand card rail.
 * Handles play_phase, use_or_play_card, choose_cards, choose_target, choose_option
 * (skill yes/no & multi-choice), and opening mulligan (手气卡) with ZERO fullscreen
 * backdrop so the battlefield, opponent general, and hand remain 100% visible.
 */
export const ActionBar: React.FC<ActionBarProps> = ({
  prompt,
  selfRole,
  deadlineMs,
  totalMs,
  derived,
  waitingText,
  compact = false,
  onConfirm,
  onRecast,
  onCancel,
  onEndPlayPhase,
  onChooseOption,
  onMulligan,
  onSkipWuxieThisTurn,
}) => {
  const [remainingMs, setRemainingMs] = useState<number>(0);

  useEffect(() => {
    if (!deadlineMs) {
      setRemainingMs(0);
      return;
    }
    const tick = () => {
      setRemainingMs(Math.max(0, deadlineMs - Date.now()));
    };
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [deadlineMs]);

  // Only draft & multi-zone card_picker render outside ActionBar
  const isModalPrompt =
    prompt &&
    (prompt.kind === 'choose_general' || prompt.kind === 'card_picker');

  if (isModalPrompt) return null;

  const ratio =
    totalMs && totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
  const secondsLeft = Math.ceil(remainingMs / 1000);
  const barColor =
    secondsLeft <= 4
      ? 'from-[#d92f27] to-[#ff6f66]'
      : secondsLeft <= 8
        ? 'from-[#d48b1c] to-[#ffd26a]'
        : 'from-[#c7983e] via-[#f4d786] to-[#d9a646]';

  // Compute contextual prompt helper banner
  let promptBanner = waitingText;
  if (prompt) {
    if (prompt.kind === 'choose_option') {
      promptBanner = prompt.titleZh
        ? `【${prompt.titleZh}】${prompt.promptText}`
        : prompt.promptText;
    } else if (prompt.kind === 'mulligan') {
      const orderPrefix =
        selfRole === 'duelist_a'
          ? '【先手 · 4牌】'
          : selfRole === 'duelist_b'
            ? '【后手 · 5牌】'
            : '';
      promptBanner = `${orderPrefix}开局手气卡（剩余 ${prompt.remainingCount} 次）：可先悬停/点击上方对手武将查看技能再决定换牌`;
    } else if (derived.activeSkill) {
      promptBanner =
        derived.activeSkill.hintZh ??
        `发动「${derived.activeSkill.labelZh}」：请选择牌或目标`;
    } else if (derived.activePlayableCard) {
      if (derived.activePlayableCard.canRecast) {
        promptBanner = '铁索连环：点击「重铸」摸1张牌，或选择 1~2 名角色横置/重置';
      } else if (derived.activePlayableCard.needsTarget) {
        promptBanner = `请选择 ${derived.activePlayableCard.minTargets}${
          derived.activePlayableCard.maxTargets > derived.activePlayableCard.minTargets
            ? `~${derived.activePlayableCard.maxTargets}`
            : ''
        } 名目标后点击确定`;
      } else {
        promptBanner = '点击「确定」立即使用此牌';
      }
    } else {
      promptBanner = prompt.promptText;
    }
  }

  return (
    <div
      className={`pointer-events-none relative z-30 flex flex-col items-center ${
        compact ? 'px-2 pb-1' : 'px-3 pb-1.5'
      }`}
    >
      {/* Classic Shousha sleek golden horizontal timer + action strip directly above hand */}
      <div
        className={`pointer-events-auto flex flex-col items-center rounded-xl border border-[#c8a253]/75 bg-gradient-to-b from-[#2b2016]/95 to-[#19120c]/95 shadow-[0_6px_20px_rgba(0,0,0,0.72)] backdrop-blur-sm ${
          compact ? 'max-w-[92vw] gap-0.5 px-2.5 py-1' : 'max-w-[94vw] gap-1.5 px-4 py-1.5'
        }`}
      >
        {/* Top line: Prompt message + countdown */}
        <div
          className={`flex items-center justify-center gap-1.5 ${
            compact ? 'text-[10.5px] leading-tight flex-wrap' : 'text-xs sm:text-[13px] flex-wrap gap-2'
          }`}
        >
          {prompt?.kind === 'choose_option' || prompt?.kind === 'mulligan' ? (
            <Sparkles className="h-3 w-3 shrink-0 text-[#f5d47f]" />
          ) : null}
          <span
            className={`font-serif font-semibold text-[#f8ecd2] drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)] ${
              compact ? 'line-clamp-2 max-w-[74vw] text-center' : ''
            }`}
          >
            {promptBanner}
          </span>
          {prompt && deadlineMs && (
            <span
              className={`shrink-0 rounded bg-black/55 px-1.5 py-[1px] font-mono font-bold ${
                compact ? 'text-[10.5px]' : 'text-xs'
              } ${
                secondsLeft <= 4
                  ? 'text-[#ff6a62]'
                  : secondsLeft <= 8
                    ? 'text-[#ffd06b]'
                    : 'text-[#f3d485]'
              }`}
            >
              {secondsLeft}s
            </span>
          )}
        </div>

        {/* Countdown Progress Bar (Shousha golden bar) */}
        {prompt && deadlineMs && (
          <div
            className={`w-full overflow-hidden rounded-full border border-[#6e5530]/60 bg-[#0d0a07]/80 ${
              compact
                ? 'h-[3px] min-w-[160px] max-w-[340px]'
                : 'h-[5px] min-w-[240px] max-w-[460px]'
            }`}
          >
            <div
              style={{ width: `${ratio * 100}%` }}
              className={`h-full bg-gradient-to-r transition-[width] duration-100 ease-linear ${barColor}`}
            />
          </div>
        )}

        {/* Action Buttons Row by Prompt Kind */}
        {prompt && prompt.kind === 'choose_option' && (
          <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
            {prompt.options.map((opt, idx) => {
              const isPrimary = idx === 0 && opt.id !== 'no' && opt.id !== 'cancel';
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={opt.disabled}
                  title={opt.descriptionZh}
                  onClick={() => {
                    sfxSynth.play('ui_click');
                    onChooseOption(opt.id);
                  }}
                  className={`inline-flex flex-col items-center rounded-md border px-4 py-1.5 font-serif text-xs sm:text-sm font-bold transition ${
                    opt.disabled
                      ? 'cursor-not-allowed border-sgs-border/40 bg-[#231c16] text-sgs-parchment/35'
                      : isPrimary
                        ? 'border-[#ffe18a] bg-gradient-to-b from-[#e0b34c] via-[#c18d2e] to-[#8f631c] text-[#1a1107] shadow-[0_0_12px_rgba(240,196,92,0.5)] hover:brightness-110 active:scale-95'
                        : 'border-[#b99658] bg-gradient-to-b from-[#3d2e20] to-[#241a12] text-[#f5e7ca] hover:border-[#ffe18a] hover:text-[#ffe18a] active:scale-95'
                  }`}
                >
                  <span>{opt.labelZh}</span>
                  {opt.descriptionZh && (
                    <span
                      className={`text-[10px] font-sans font-normal ${
                        isPrimary ? 'text-[#2c1d0c]/85' : 'text-sgs-parchment/65'
                      }`}
                    >
                      {opt.descriptionZh}
                    </span>
                  )}
                </button>
              );
            })}
            {prompt.cancellable &&
              !prompt.options.some((o) => o.id === 'no' || o.id === 'cancel') && (
                <button
                  type="button"
                  onClick={() => {
                    sfxSynth.play('ui_click');
                    onCancel();
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-[#8e744c] bg-gradient-to-b from-[#33261b] to-[#1f1710] px-3.5 py-1.5 font-serif text-xs font-semibold text-[#e6d8be] transition hover:border-[#e6c87a] active:scale-95"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>取消</span>
                </button>
              )}
          </div>
        )}

        {prompt && prompt.kind === 'mulligan' && (
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-0.5">
            <button
              type="button"
              disabled={prompt.remainingCount <= 0}
              onClick={() => {
                sfxSynth.play('card_play');
                onMulligan(true);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md border px-4 py-1.5 font-serif text-xs sm:text-sm font-bold transition ${
                prompt.remainingCount > 0
                  ? 'border-[#ffe18a] bg-gradient-to-b from-[#e0b34c] via-[#c18d2e] to-[#8f631c] text-[#1a1107] shadow-gold-glow hover:brightness-110 active:scale-95'
                  : 'cursor-not-allowed border-sgs-border/40 bg-[#221b15] text-sgs-parchment/35'
              }`}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>手气卡换牌 ({prompt.remainingCount})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                sfxSynth.play('ui_click');
                onMulligan(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#72d99a] bg-gradient-to-b from-[#2f8c58] to-[#1e5c39] px-4 py-1.5 font-serif text-xs sm:text-sm font-bold text-[#ebfff3] shadow transition hover:brightness-110 active:scale-95"
            >
              <Check className="h-3.5 w-3.5" />
              <span>保留手牌开战</span>
            </button>
          </div>
        )}

        {prompt &&
          prompt.kind !== 'choose_option' &&
          prompt.kind !== 'mulligan' && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
              {/* Primary Confirm */}
              <button
                type="button"
                disabled={!derived.canConfirm}
                onClick={() => {
                  sfxSynth.play('ui_click');
                  onConfirm();
                }}
                className={`inline-flex items-center gap-1 rounded-md border px-4 py-1.5 font-serif text-xs sm:text-sm font-bold transition ${
                  derived.canConfirm
                    ? 'border-[#ffe28a] bg-gradient-to-b from-[#e0b34c] via-[#c18d2e] to-[#8f631c] text-[#1a1107] shadow-[0_0_12px_rgba(240,196,92,0.5)] hover:brightness-110 active:scale-95'
                    : 'cursor-not-allowed border-[#594937]/60 bg-[#251e18] text-sgs-parchment/35'
                }`}
              >
                <Check className="h-3.5 w-3.5" />
                <span>{derived.confirmLabel}</span>
              </button>

              {/* Recast (铁索连环) */}
              {derived.canRecast && (
                <button
                  type="button"
                  onClick={() => {
                    sfxSynth.play('ui_click');
                    onRecast();
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-[#77d4a3] bg-gradient-to-b from-[#2c7a52] to-[#1e5739] px-3.5 py-1.5 font-serif text-xs sm:text-sm font-bold text-[#ebfff3] shadow hover:brightness-110 active:scale-95"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>重铸</span>
                </button>
              )}

              {/* Cancel / Pass */}
              {derived.canCancel && (
                <button
                  type="button"
                  onClick={() => {
                    sfxSynth.play('ui_click');
                    onCancel();
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-[#a58652] bg-gradient-to-b from-[#3d2e20] to-[#241a12] px-3.5 py-1.5 font-serif text-xs sm:text-sm font-semibold text-[#f3e6cc] transition hover:border-[#ffe28a] hover:text-[#ffe28a] active:scale-95"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>
                    {prompt.kind === 'play_phase' ? '取消' : '不出 / 取消'}
                  </span>
                </button>
              )}

              {/* Shousha QOL: Auto-pass remaining 无懈可击 prompts for current turn */}
              {prompt.kind === 'use_or_play_card' &&
                prompt.reason === 'nullification' &&
                prompt.cancellable &&
                onSkipWuxieThisTurn && (
                  <button
                    type="button"
                    onClick={() => {
                      sfxSynth.play('ui_click');
                      onSkipWuxieThisTurn();
                    }}
                    title="本回合内不再弹出无懈可击询问（下一回合自动恢复）"
                    className="inline-flex items-center gap-1 rounded-md border border-[#8e744c]/80 bg-[#211811] px-3 py-1.5 font-serif text-xs font-medium text-[#d8c49e] transition hover:border-amber-400/80 hover:text-amber-200 active:scale-95"
                  >
                    <SkipForward className="h-3 w-3" />
                    <span>本回合跳过无懈</span>
                  </button>
                )}

              {/* End Play Phase */}
              {derived.canEndPlayPhase && (
                <button
                  type="button"
                  onClick={() => {
                    sfxSynth.play('ui_click');
                    onEndPlayPhase();
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-[#e3675f] bg-gradient-to-b from-[#a82b24] to-[#6e1815] px-3.5 py-1.5 font-serif text-xs sm:text-sm font-bold text-[#ffefed] shadow transition hover:brightness-110 active:scale-95"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  <span>结束出牌</span>
                </button>
              )}
            </div>
          )}
      </div>
    </div>
  );
};
