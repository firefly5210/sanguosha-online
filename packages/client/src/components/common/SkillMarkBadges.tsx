import React from 'react';
import {
  SUIT_SYMBOL,
  getCardDisplayName,
  type ExilePileView,
  type PlayerMarkView,
  type Suit,
} from '@sgs/shared';

interface SkillMarkBadgesProps {
  marks: PlayerMarkView[];
  exiles: ExilePileView[];
  compact?: boolean;
}

const SUIT_KEYS: Suit[] = ['spade', 'heart', 'club', 'diamond'];

const SYMBOL_TO_SUIT: Record<string, Suit> = {
  '♠': 'spade',
  '♥': 'heart',
  '♣': 'club',
  '♦': 'diamond',
  spade: 'spade',
  heart: 'heart',
  club: 'club',
  diamond: 'diamond',
};

function parseSuitList(val: unknown): Suit[] | null {
  if (Array.isArray(val) && val.length > 0) {
    const suits: Suit[] = [];
    for (const item of val) {
      const mapped = typeof item === 'string' ? SYMBOL_TO_SUIT[item.toLowerCase()] ?? SYMBOL_TO_SUIT[item] : undefined;
      if (!mapped) return null;
      suits.push(mapped);
    }
    return suits;
  }
  if (typeof val === 'string' && val.length > 0) {
    const chars = [...val];
    if (chars.every((ch) => ch in SYMBOL_TO_SUIT)) {
      return chars.map((ch) => SYMBOL_TO_SUIT[ch]);
    }
  }
  return null;
}

function renderSuitPill(suitStr: string, idx: number, compact = false) {
  const lower = suitStr.toLowerCase() as Suit;
  if (!SUIT_KEYS.includes(lower)) return null;
  const isRed = lower === 'heart' || lower === 'diamond';
  return (
    <span
      key={`${lower}_${idx}`}
      className={`inline-flex items-center justify-center rounded-sm bg-[#f3e6cc] font-bold leading-none ${
        compact ? 'h-2.5 w-2.5 text-[8px]' : 'h-3.5 w-3.5 text-[10px]'
      } ${isRed ? 'text-[#b5221e]' : 'text-[#1c1917]'}`}
    >
      {SUIT_SYMBOL[lower]}
    </span>
  );
}

export const SkillMarkBadges: React.FC<SkillMarkBadgesProps> = ({
  marks,
  exiles,
  compact = false,
}) => {
  if (marks.length === 0 && exiles.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center ${compact ? 'gap-0.5' : 'gap-1'}`}>
      {/* Marks: 烈弓花色, 劫营, 成略花色, 奋音色, 诈降, etc. */}
      {marks.map((mark) => {
        const val = mark.value;
        // Suit list (supports both ['spade','heart'] and '♠♥♣♦' for 谋黄忠 烈弓 / 许攸 成略!)
        const parsedSuits = parseSuitList(val);
        if (parsedSuits && parsedSuits.length > 0) {
          return (
            <div
              key={mark.key}
              className={`inline-flex items-center gap-0.5 rounded border border-sgs-gold/55 bg-[#1b140e]/90 text-sgs-gold-bright shadow-sm leading-none ${
                compact ? 'px-1 py-[1px] text-[8px]' : 'px-1 py-0.5 text-[10px]'
              }`}
              title={`${mark.labelZh}: ${parsedSuits.map((s) => SUIT_SYMBOL[s]).join(' ')}`}
            >
              <span className="font-serif font-semibold">{mark.labelZh}</span>
              <span className="flex items-center gap-0.5">
                {parsedSuits.map((s, idx) => renderSuitPill(s, idx, compact))}
              </span>
            </div>
          );
        }

        // Boolean mark (e.g., 神甘宁 劫营 "营")
        if (typeof val === 'boolean') {
          if (!val) return null;
          return (
            <span
              key={mark.key}
              className={`inline-flex items-center rounded border border-[#e6c87a]/70 bg-gradient-to-r from-[#5a2b82]/90 to-[#8f6722]/90 font-serif font-bold leading-none text-[#fff5dc] shadow ${
                compact ? 'px-1 py-[1px] text-[8px]' : 'px-1.5 py-0.5 text-[10px]'
              }`}
              title={mark.labelZh}
            >
              {mark.labelZh}
            </span>
          );
        }

        // Yang / Yin state or FenYin color
        const strVal = Array.isArray(val) ? val.join('/') : String(val);
        const isYang = strVal === 'yang' || strVal === '阳';
        const isYin = strVal === 'yin' || strVal === '阴';
        const isRed = strVal === 'red' || strVal === '红';
        const isBlack = strVal === 'black' || strVal === '黑';

        let pillClass =
          'border-sgs-gold/50 bg-[#231b15]/95 text-sgs-gold-bright';
        let displayVal = strVal;
        if (isYang) {
          pillClass = 'border-[#f0cb75] bg-[#694814]/90 text-[#fff1c9]';
          displayVal = '阳';
        } else if (isYin) {
          pillClass = 'border-[#7c94d8] bg-[#1e2845]/90 text-[#dce6ff]';
          displayVal = '阴';
        } else if (isRed) {
          pillClass = 'border-[#e66960] bg-[#6e1c18]/90 text-[#ffd9d6]';
          displayVal = '红';
        } else if (isBlack) {
          pillClass = 'border-[#9a9a9a] bg-[#242424]/95 text-[#e5e5e5]';
          displayVal = '黑';
        }

        return (
          <span
            key={mark.key}
            className={`inline-flex items-center gap-0.5 rounded border font-medium leading-none shadow-sm ${
              compact ? 'px-1 py-[1px] text-[8px]' : 'px-1.5 py-0.5 text-[10px]'
            } ${pillClass}`}
            title={`${mark.labelZh}: ${displayVal}`}
          >
            <span className="font-serif">{mark.labelZh}</span>
            <span className="font-bold">{displayVal}</span>
          </span>
        );
      })}

      {/* Exile piles: e.g. 界徐盛 破军盖牌 */}
      {exiles
        .filter((e) => e.count > 0)
        .map((exile) => {
          const previewTitle = exile.cards
            ? `${exile.labelZh} (${exile.count}张): ${exile.cards
                .map((c) => getCardDisplayName(c.name, c.element))
                .join('、')}`
            : `${exile.labelZh}: 扣置 ${exile.count} 张牌（回合结束归还）`;
          return (
            <span
              key={exile.tag}
              title={previewTitle}
              className={`inline-flex items-center rounded border border-[#d48b3b]/70 bg-[#3a2011]/95 font-semibold leading-none text-[#ffd399] shadow-sm ${
                compact ? 'gap-0.5 px-1 py-[1px] text-[8px]' : 'gap-1 px-1.5 py-0.5 text-[10px]'
              }`}
            >
              <span className="font-serif">{exile.labelZh}</span>
              <span className={`rounded bg-black/45 font-mono text-sgs-gold-bright ${compact ? 'px-0.5 text-[7.5px]' : 'px-1 text-[9px]'}`}>
                ×{exile.count}
              </span>
            </span>
          );
        })}
    </div>
  );
};
