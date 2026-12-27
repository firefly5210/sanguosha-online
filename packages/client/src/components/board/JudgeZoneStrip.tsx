import React from 'react';
import {
  CARD_DEFS,
  SUIT_SYMBOL,
  formatRank,
  getCardDisplayName,
  type JudgeCardView,
} from '@sgs/shared';

interface JudgeZoneStripProps {
  judgeZone: JudgeCardView[];
  /** Delayed tricks currently popped from judgeZone into processingCards during judge phase (e.g. while asking 无懈可击). */
  resolvingJudges?: JudgeCardView[];
  compact?: boolean;
  /** Render direction: vertical column beside portrait (Shousha style) or horizontal row. */
  direction?: 'column' | 'row';
  className?: string;
}

const DELAYED_STYLE: Record<
  string,
  { char: string; bg: string; border: string; text: string; ruleZh: string }
> = {
  lebu_sishu: {
    char: '乐',
    bg: 'bg-gradient-to-br from-[#d94bc9] via-[#942188] to-[#571150]',
    border: 'border-[#ffbff0]',
    text: 'text-[#fff0fb]',
    ruleZh: '判定阶段非红桃跳过出牌阶段',
  },
  bingliang_cunduan: {
    char: '兵',
    bg: 'bg-gradient-to-br from-[#e0a832] via-[#996512] to-[#593807]',
    border: 'border-[#ffe8a3]',
    text: 'text-[#fff7de]',
    ruleZh: '判定阶段非梅花跳过摸牌阶段',
  },
  shandian: {
    char: '电',
    bg: 'bg-gradient-to-br from-[#6b5cf2] via-[#3a2ca8] to-[#1e1661]',
    border: 'border-[#c4bdff]',
    text: 'text-[#f2f0ff]',
    ruleZh: '判定阶段黑桃2~9受3点雷电伤害',
  },
};

/**
 * Authentic Shousha diamond-shaped delayed-trick badges (`乐` / `兵` / `电`)
 * anchored right beside a hero portrait. Includes resolving delayed tricks
 * during judge phase so badges never vanish while prompting 无懈可击!
 */
export const JudgeZoneStrip: React.FC<JudgeZoneStripProps> = ({
  judgeZone,
  resolvingJudges = [],
  compact = false,
  direction = 'column',
  className = '',
}) => {
  const existingIds = new Set(judgeZone.map((j) => j.card.id));
  const combined: Array<{ item: JudgeCardView; resolving: boolean }> = [
    ...resolvingJudges
      .filter((r) => !existingIds.has(r.card.id))
      .map((item) => ({ item, resolving: true })),
    ...judgeZone.map((item) => ({ item, resolving: false })),
  ];

  if (combined.length === 0) return null;

  return (
    <div
      className={`flex items-center justify-center ${
        direction === 'column'
          ? compact
            ? 'flex-col gap-2'
            : 'flex-col gap-2.5'
          : compact
            ? 'flex-row gap-2'
            : 'flex-row gap-2.5'
      } ${className}`}
    >
      {combined.map(({ item, resolving }, idx) => {
        const meta = DELAYED_STYLE[item.asName] ?? {
          char: '判',
          bg: 'bg-gradient-to-br from-[#8c6ec4] to-[#3f2c66]',
          border: 'border-purple-200',
          text: 'text-white',
          ruleZh: '延时锦囊判定牌',
        };
        const label = CARD_DEFS[item.asName]?.labelZh ?? item.asName;
        const cardLabel = getCardDisplayName(item.card.name, item.card.element);
        const tooltip = `${label}${resolving ? '（结算中）' : ''} · ${SUIT_SYMBOL[item.card.suit]}${formatRank(item.card.rank)} ${cardLabel}\n${meta.ruleZh}`;

        return (
          <div
            key={`${item.card.id}_${idx}`}
            title={tooltip}
            aria-label={tooltip}
            className={`group relative flex items-center justify-center ${
              compact ? 'h-[24px] w-[24px]' : 'h-[30px] w-[30px]'
            }`}
          >
            {/* Outer subtle pulse halo when actively resolving in judge phase */}
            {resolving && (
              <span
                className="pointer-events-none absolute inset-[-3px] rotate-45 animate-ping rounded-[5px] border-2 border-[#ffe28a]/85 opacity-75"
              />
            )}
            {/* Rotated diamond badge matching Shousha's glowing `乐` icon */}
            <div
              className={`flex h-full w-full rotate-45 items-center justify-center rounded-[5px] border-2 shadow-[0_0_12px_rgba(0,0,0,0.75)] ${meta.bg} ${
                resolving
                  ? 'border-[#ffe699] shadow-[0_0_16px_rgba(255,216,102,0.9)]'
                  : meta.border
              }`}
            >
              <span
                className={`-rotate-45 font-serif font-black leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] ${meta.text} ${
                  compact ? 'text-[11px]' : 'text-[14px]'
                }`}
              >
                {meta.char}
              </span>
            </div>
            {resolving && (
              <span className="pointer-events-none absolute -bottom-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-[#2a1d0d]/95 px-1 text-[8px] font-bold leading-tight text-[#ffe699] border border-[#ffe28a]/70 shadow">
                判定中
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
};
