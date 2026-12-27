import React, { useEffect, useState } from 'react';
import type { MulliganRequest } from '@sgs/shared';
import { Check, RefreshCw, Sparkles } from 'lucide-react';
import { sfxSynth } from '../../assets/sfxSynth';
import { CardView } from '../common/CardView';

interface MulliganBarProps {
  request: MulliganRequest;
  deadlineMs: number | null;
  totalMs: number | null;
  onRespond: (redraw: boolean) => void;
}

export const MulliganBar: React.FC<MulliganBarProps> = ({
  request,
  deadlineMs,
  totalMs,
  onRespond,
}) => {
  const [remainingMs, setRemainingMs] = useState(request.timeoutMs);

  useEffect(() => {
    if (!deadlineMs) return;
    const tick = () => setRemainingMs(Math.max(0, deadlineMs - Date.now()));
    tick();
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [deadlineMs]);

  const secondsLeft = Math.ceil(remainingMs / 1000);
  const ratio =
    totalMs && totalMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalMs)) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm">
      <div className="sgs-panel flex w-full max-w-2xl flex-col items-center gap-4 rounded-2xl p-4 sm:p-5">
        <div className="flex w-full items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-sgs-gold-bright" />
            <div>
              <h3 className="font-serif text-base sm:text-lg font-bold text-sgs-gold-bright">
                开局手气卡
              </h3>
              <p className="text-xs text-sgs-parchment/75">
                {request.promptText || '可免费重抽全部起始手牌，或保留当前手牌开战'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded border border-sgs-gold/50 bg-[#241b13] px-2 py-0.5 text-xs text-sgs-gold-bright">
              剩余手气卡：<strong>{request.remainingCount}</strong>
            </span>
            <span className="rounded bg-black/50 px-2 py-0.5 font-mono text-xs font-bold text-sgs-gold-bright">
              {secondsLeft}s
            </span>
          </div>
        </div>

        {/* Countdown bar */}
        <div className="h-1 w-full overflow-hidden rounded-full bg-black/55">
          <div
            style={{ width: `${ratio * 100}%` }}
            className="h-full bg-gradient-to-r from-sgs-gold to-sgs-gold-bright transition-[width] duration-100"
          />
        </div>

        {/* Current Hand Preview */}
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 py-1">
          {request.currentHand.map((card) => (
            <div key={card.id} className="animate-card-pop">
              <CardView card={card} size="md" />
            </div>
          ))}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={request.remainingCount <= 0}
            onClick={() => {
              sfxSynth.play('card_play');
              onRespond(true);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-5 py-2 font-serif text-sm font-bold transition ${
              request.remainingCount > 0
                ? 'border-sgs-gold-bright bg-gradient-to-b from-[#d4aa54] to-[#9b7229] text-[#1a120a] shadow-gold-glow hover:brightness-110 active:scale-95'
                : 'cursor-not-allowed border-sgs-border/40 bg-[#221b15] text-sgs-parchment/35'
            }`}
          >
            <RefreshCw className="h-4 w-4" />
            <span>手气卡换牌 ({request.remainingCount})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sfxSynth.play('ui_click');
              onRespond(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sgs-jade/80 bg-gradient-to-b from-[#2f8f5b] to-[#1f623e] px-5 py-2 font-serif text-sm font-bold text-[#ebfff4] shadow transition hover:brightness-110 active:scale-95"
          >
            <Check className="h-4 w-4" />
            <span>保留手牌</span>
          </button>
        </div>
      </div>
    </div>
  );
};
