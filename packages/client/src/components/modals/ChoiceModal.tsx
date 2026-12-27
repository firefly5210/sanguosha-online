import React, { useEffect, useState } from 'react';
import type { ChooseOptionRequest } from '@sgs/shared';
import { Sparkles, X } from 'lucide-react';
import { sfxSynth } from '../../assets/sfxSynth';

interface ChoiceModalProps {
  request: ChooseOptionRequest;
  deadlineMs: number | null;
  totalMs: number | null;
  onChoose: (optionId: string) => void;
  onCancel: () => void;
}

export const ChoiceModal: React.FC<ChoiceModalProps> = ({
  request,
  deadlineMs,
  totalMs,
  onChoose,
  onCancel,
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/68 p-3 backdrop-blur-sm">
      <div className="sgs-panel flex w-full max-w-md flex-col overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-sgs-gold/30 bg-[#18130e] px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-sgs-gold-bright" />
            <h3 className="font-serif text-base font-bold text-sgs-gold-bright">
              {request.titleZh || '抉择'}
            </h3>
          </div>
          <span className="rounded bg-black/50 px-2 py-0.5 font-mono text-xs font-bold text-sgs-gold-bright">
            {secondsLeft}s
          </span>
        </div>

        <div className="h-1 w-full bg-black/60">
          <div
            style={{ width: `${ratio * 100}%` }}
            className="h-full bg-gradient-to-r from-sgs-gold to-sgs-gold-bright transition-[width] duration-100"
          />
        </div>

        <div className="p-4">
          <p className="mb-3.5 text-center text-sm leading-relaxed text-sgs-parchment/90">
            {request.promptText}
          </p>

          <div className="flex flex-col gap-2">
            {request.options.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={opt.disabled}
                onClick={() => {
                  sfxSynth.play('ui_click');
                  onChoose(opt.id);
                }}
                className={`flex flex-col items-start rounded-xl border px-4 py-2.5 text-left transition ${
                  opt.disabled
                    ? 'cursor-not-allowed border-sgs-border/35 bg-[#1b1612]/60 opacity-45'
                    : 'border-sgs-gold/55 bg-gradient-to-r from-[#281e15] to-[#1e1711] hover:border-sgs-gold-bright hover:from-[#382a1c] hover:shadow-gold-glow active:scale-[0.99]'
                }`}
              >
                <span className="font-serif text-sm font-bold text-sgs-gold-bright">
                  {opt.labelZh}
                </span>
                {opt.descriptionZh && (
                  <span className="mt-0.5 text-xs text-sgs-parchment/75">
                    {opt.descriptionZh}
                  </span>
                )}
              </button>
            ))}
          </div>

          {request.cancellable && (
            <button
              type="button"
              onClick={() => {
                sfxSynth.play('ui_click');
                onCancel();
              }}
              className="mt-3 flex w-full items-center justify-center gap-1 rounded-lg border border-sgs-border/60 bg-[#1a1410] py-2 text-xs text-sgs-parchment/75 hover:border-sgs-gold/60 hover:text-sgs-parchment"
            >
              <X className="h-3.5 w-3.5" />
              <span>取消</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
