import React, { useEffect, useState } from 'react';
import type { InteractionRequest, RoleId } from '@sgs/shared';
import type { PromptInteractionDerived } from '../../store/useGameStore';
import { sfxSynth } from '../../assets/sfxSynth';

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
 * Authentic Shousha floating action bar directly above the hand card rail.
 * Matches Shousha layout:
 * - Play phase idle:           [          ] [  确定  ] [结束出牌]
 * - Recastable card selected:  [   重铸   ] [  确定  ] [  取消  ]
 * - Normal card/skill picked:  [          ] [  确定  ] [  取消  ]
 * - Mulligan:                  [          ] [  换牌  ] [  取消  ]
 * - Choice options:            horizontal row of beveled plaques
 * Followed immediately below by the sleek red-to-amber progress bar & centered prompt text.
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

  const isModalPrompt =
    prompt &&
    (prompt.kind === 'choose_general' || prompt.kind === 'card_picker');

  if (isModalPrompt) return null;

  const ratio =
    totalMs && totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;
  const secondsLeft = Math.ceil(remainingMs / 1000);

  let promptBanner = waitingText;
  if (prompt) {
    if (prompt.kind === 'choose_option') {
      promptBanner = prompt.titleZh
        ? `【${prompt.titleZh}】${prompt.promptText}`
        : prompt.promptText;
    } else if (prompt.kind === 'mulligan') {
      const orderPrefix =
        selfRole === 'duelist_a'
          ? '先手4牌 · '
          : selfRole === 'duelist_b'
            ? '后手5牌 · '
            : '';
      promptBanner = `${orderPrefix}手气卡剩余 ${prompt.remainingCount} 次（可先查看对手技能）`;
    } else if (derived.activeSkill) {
      promptBanner =
        derived.activeSkill.hintZh ??
        `发动「${derived.activeSkill.labelZh}」：请选择牌或目标`;
    } else if (derived.activePlayableCard) {
      if (derived.activePlayableCard.canRecast) {
        promptBanner = '直接重铸，或选择 1 至 2 名角色作为连环目标';
      } else if (derived.activePlayableCard.needsTarget) {
        promptBanner = `请选择 ${derived.activePlayableCard.minTargets}${
          derived.activePlayableCard.maxTargets >
          derived.activePlayableCard.minTargets
            ? `~${derived.activePlayableCard.maxTargets}`
            : ''
        } 名目标后点击确定`;
      } else {
        promptBanner = '点击「确定」立即使用此牌';
      }
    } else if (
      prompt.kind === 'use_or_play_card' &&
      prompt.validCardIds.length === 0 &&
      prompt.usableViewAsSkills.length === 0
    ) {
      promptBanner = `${prompt.promptText}（无可用牌，可稍后点取消伪装）`;
    } else {
      promptBanner = prompt.promptText;
    }
  }

  const showSkipWuxie = Boolean(
    prompt &&
      prompt.kind === 'use_or_play_card' &&
      prompt.reason === 'nullification' &&
      prompt.cancellable &&
      onSkipWuxieThisTurn
  );

  // In play phase: when a card/skill is selected, 取消 takes the right slot (matching Shousha screenshot 5).
  // When nothing is selected, 结束出牌 sits in the right slot (matching Shousha screenshots 1 & 7).
  const isPlayPhase = prompt?.kind === 'play_phase';
  const showPlayCancel = isPlayPhase && derived.canCancel;
  const showEndPlayPhase = isPlayPhase && derived.canEndPlayPhase && !showPlayCancel;

  const confirmSizeClass = compact
    ? 'h-[30px] min-w-[92px] px-4 text-[14px]'
    : 'h-[40px] min-w-[136px] px-7 text-[18px]';
  const sideBtnSizeClass = compact
    ? 'h-[28px] min-w-[66px] px-3 text-[12.5px]'
    : 'h-[34px] min-w-[86px] px-4 text-[15px]';

  // Idle waiting state — light, unobtrusive Shousha status pill above hand
  if (!prompt) {
    return (
      <div
        className={`pointer-events-none relative z-30 flex flex-col items-center ${
          compact ? 'px-2 pb-1' : 'px-3 pb-1.5'
        }`}
      >
        <div
          className={`rounded-full border border-[#c8a253]/35 bg-[#19120c]/75 font-serif text-[#f3e3c2]/90 shadow backdrop-blur-[1px] ${
            compact ? 'px-3 py-[2px] text-[11px]' : 'px-4 py-0.5 text-xs'
          }`}
        >
          {waitingText}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`pointer-events-none relative z-30 flex w-full flex-col items-center ${
        compact ? 'gap-0.5 px-2 pb-1' : 'gap-1 px-4 pb-1.5'
      }`}
    >
      {/* ROW 1: Floating Shousha Action Buttons (NO heavy box!) */}
      {prompt.kind === 'choose_option' ? (
        <div className="pointer-events-auto flex max-w-[94vw] flex-wrap items-center justify-center gap-2">
          {prompt.options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={opt.disabled}
              title={opt.descriptionZh}
              onClick={() => {
                sfxSynth.play('ui_click');
                onChooseOption(opt.id);
              }}
              className={`inline-flex flex-col items-center justify-center rounded-[6px] font-serif font-bold tracking-wider transition active:scale-95 ${
                compact
                  ? 'min-h-[30px] px-3.5 py-0.5 text-[12.5px]'
                  : 'min-h-[38px] px-5 py-1 text-[15px]'
              } ${
                opt.disabled
                  ? 'cursor-not-allowed sgs-shousha-btn-confirm-disabled opacity-60'
                  : 'sgs-shousha-btn-choice'
              }`}
            >
              <span>{opt.labelZh}</span>
              {opt.descriptionZh && (
                <span className="font-sans text-[10px] font-normal text-[#f7ecc5]/85">
                  {opt.descriptionZh}
                </span>
              )}
            </button>
          ))}
          {prompt.cancellable &&
            !prompt.options.some((o) => o.id === 'no' || o.id === 'cancel') && (
              <button
                type="button"
                onClick={() => {
                  sfxSynth.play('ui_click');
                  onCancel();
                }}
                className={`sgs-shousha-btn-olive inline-flex items-center justify-center rounded-[6px] font-serif font-bold tracking-widest transition active:scale-95 ${sideBtnSizeClass}`}
              >
                取消
              </button>
            )}
        </div>
      ) : prompt.kind === 'mulligan' ? (
        <div className="pointer-events-auto grid w-full max-w-[540px] grid-cols-[1fr_auto_1fr] items-center gap-2.5 sm:gap-4">
          <div />
          <button
            type="button"
            disabled={prompt.remainingCount <= 0}
            onClick={() => {
              sfxSynth.play('card_play');
              onMulligan(true);
            }}
            className={`inline-flex items-center justify-center rounded-[6px] font-serif font-extrabold tracking-[0.18em] transition active:scale-95 ${confirmSizeClass} ${
              prompt.remainingCount > 0
                ? 'sgs-shousha-btn-confirm-ready'
                : 'cursor-not-allowed sgs-shousha-btn-confirm-disabled opacity-65'
            }`}
          >
            换牌 ({prompt.remainingCount})
          </button>
          <div className="flex items-center justify-start">
            <button
              type="button"
              onClick={() => {
                sfxSynth.play('ui_click');
                onMulligan(false);
              }}
              className={`sgs-shousha-btn-olive inline-flex items-center justify-center rounded-[6px] font-serif font-bold tracking-[0.14em] transition active:scale-95 ${sideBtnSizeClass}`}
            >
              取消
            </button>
          </div>
        </div>
      ) : (
        <div className="pointer-events-auto grid w-full max-w-[600px] grid-cols-[1fr_auto_1fr] items-center gap-2.5 sm:gap-5">
          {/* LEFT SLOT: 重铸 (for 铁索连环) or 本回合跳过无懈 */}
          <div className="flex items-center justify-end gap-2">
            {derived.canRecast && (
              <button
                type="button"
                onClick={() => {
                  sfxSynth.play('ui_click');
                  onRecast();
                }}
                className={`sgs-shousha-btn-olive inline-flex items-center justify-center rounded-[6px] font-serif font-extrabold tracking-[0.18em] transition active:scale-95 ${sideBtnSizeClass}`}
              >
                重铸
              </button>
            )}
            {showSkipWuxie && (
              <button
                type="button"
                onClick={() => {
                  sfxSynth.play('ui_click');
                  onSkipWuxieThisTurn?.();
                }}
                title="本回合内不再弹出无懈可击询问（下一回合自动恢复）"
                className={`sgs-shousha-btn-olive inline-flex items-center justify-center whitespace-nowrap rounded-[6px] font-serif font-semibold transition active:scale-95 ${
                  compact
                    ? 'h-[28px] px-2 text-[10.5px]'
                    : 'h-[34px] px-3 text-xs'
                }`}
              >
                跳过无懈
              </button>
            )}
          </div>

          {/* CENTER SLOT: 确定 (always rock-solid dead center!) */}
          <button
            type="button"
            disabled={!derived.canConfirm}
            onClick={() => {
              sfxSynth.play('ui_click');
              onConfirm();
            }}
            className={`inline-flex items-center justify-center rounded-[6px] font-serif font-black tracking-[0.22em] transition active:scale-95 ${confirmSizeClass} ${
              derived.canConfirm
                ? 'sgs-shousha-btn-confirm-ready'
                : 'cursor-not-allowed sgs-shousha-btn-confirm-disabled'
            }`}
          >
            {derived.confirmLabel}
          </button>

          {/* RIGHT SLOT: 取消 (when selected or response prompt) OR 结束出牌 (when idle in play phase) */}
          <div className="flex items-center justify-start gap-2">
            {showEndPlayPhase && (
              <button
                type="button"
                onClick={() => {
                  sfxSynth.play('ui_click');
                  onEndPlayPhase();
                }}
                className={`sgs-shousha-btn-end-text inline-flex items-center justify-center whitespace-nowrap rounded-[6px] font-serif font-black tracking-[0.14em] transition active:scale-95 ${
                  compact
                    ? 'h-[28px] px-2.5 text-[12.5px]'
                    : 'h-[34px] px-3.5 text-[15.5px]'
                }`}
              >
                结束出牌
              </button>
            )}
            {(!isPlayPhase && derived.canCancel) || showPlayCancel ? (
              <button
                type="button"
                onClick={() => {
                  sfxSynth.play('ui_click');
                  onCancel();
                }}
                className={`sgs-shousha-btn-olive inline-flex items-center justify-center whitespace-nowrap rounded-[6px] font-serif font-extrabold tracking-[0.18em] transition active:scale-95 ${sideBtnSizeClass}`}
              >
                取消
              </button>
            ) : null}
          </div>
        </div>
      )}

      {/* ROW 2: Authentic Shousha Red-to-Amber Horizontal Timer Bar with Centered Prompt Label */}
      <div
        className={`pointer-events-none relative flex items-center justify-center ${
          compact ? 'w-[min(86vw,440px)]' : 'w-[min(88vw,560px)]'
        }`}
      >
        <div
          className={`relative w-full overflow-hidden rounded-full border border-[#4a3420]/90 bg-[#1a130e]/85 shadow-[0_2px_6px_rgba(0,0,0,0.65)] ${
            compact ? 'h-[11px]' : 'h-[14px]'
          }`}
        >
          {deadlineMs && (
            <div
              style={{ width: `${ratio * 100}%` }}
              className="sgs-shousha-progress-fill h-full transition-[width] duration-100 ease-linear"
            />
          )}
        </div>

        {/* Prompt text crisp over the progress bar (matching screenshots 1, 4, 5, 6, 7!) */}
        <div
          className={`absolute inset-x-0 flex items-center justify-center gap-1.5 px-2 ${
            compact ? 'top-1/2 -translate-y-1/2' : 'top-1/2 -translate-y-1/2'
          }`}
        >
          <span
            className={`truncate font-serif font-bold text-[#fff4d6] ${
              compact ? 'max-w-[78vw] text-[10.5px]' : 'max-w-[500px] text-[12.5px]'
            }`}
            style={{
              textShadow:
                '0 1px 2px #000, 0 -1px 2px #000, 1px 0 2px #000, -1px 0 2px #000, 0 0 6px #000',
            }}
          >
            {promptBanner}
          </span>
          {deadlineMs && (
            <span
              className={`shrink-0 rounded bg-black/75 px-1 font-mono font-bold leading-tight ${
                compact ? 'text-[9.5px]' : 'text-[10.5px]'
              } ${
                secondsLeft <= 4
                  ? 'text-[#ff766e]'
                  : secondsLeft <= 8
                    ? 'text-[#ffd06b]'
                    : 'text-[#ffe699]'
              }`}
            >
              {secondsLeft}s
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
