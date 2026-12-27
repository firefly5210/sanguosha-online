import React, { useEffect, useRef, useState } from 'react';
import type { CardInstance } from '@sgs/shared';
import { sfxSynth } from '../../assets/sfxSynth';
import { CARD_DIMENSIONS, CardView } from '../common/CardView';

interface HandCardRailProps {
  cards: CardInstance[];
  selectableCardIds: Set<string>;
  selectedCardId: string | null;
  selectedCardIds: string[];
  hasActivePrompt: boolean;
  compact?: boolean;
  large?: boolean;
  onCardClick: (cardId: string) => void;
  onCardDoubleClick?: (cardId: string) => void;
}

export const HandCardRail: React.FC<HandCardRailProps> = ({
  cards,
  selectableCardIds,
  selectedCardId,
  selectedCardIds,
  hasActivePrompt,
  compact = false,
  large = false,
  onCardClick,
  onCardDoubleClick,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(520);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0) {
        setContainerWidth(el.clientWidth);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const useSmallCards = compact || containerWidth < 460;
  const cardSize = useSmallCards ? 'sm' : large && containerWidth >= 620 ? 'lg' : 'md';
  const cardWidth = CARD_DIMENSIONS[cardSize].width;

  const count = cards.length;
  const horizontalPadding = 8;
  const available = Math.max(cardWidth, containerWidth - horizontalPadding);
  const desiredGap = useSmallCards ? 2 : 3;

  let marginLeftPx = desiredGap;
  if (count > 1) {
    const totalUncompressed = count * cardWidth + (count - 1) * desiredGap;
    if (totalUncompressed > available) {
      const step = Math.max(22, (available - cardWidth) / (count - 1));
      marginLeftPx = step - cardWidth;
    }
  }

  return (
    <div
      ref={containerRef}
      className={`relative flex w-full items-end justify-center overflow-visible px-1 ${
        compact ? 'h-[100px]' : large ? 'h-[168px]' : 'h-[150px]'
      }`}
    >
      {cards.length === 0 ? (
        <div className="mb-8 rounded-lg border border-[#a98952]/40 bg-[#1a130c]/75 px-4 py-1.5 font-serif text-xs text-sgs-parchment/55">
          空城（暂无手牌）
        </div>
      ) : (
        <div
          className={`flex max-w-full items-end justify-center ${
            compact ? 'scale-[0.93] origin-bottom' : ''
          }`}
        >
          {cards.map((card, idx) => {
            const isSelected =
              selectedCardId === card.id || selectedCardIds.includes(card.id);
            const isSelectable = selectableCardIds.has(card.id);
            const isDimmed = hasActivePrompt && !isSelectable && !isSelected;

            return (
              <div
                key={card.id}
                style={{
                  marginLeft: idx === 0 ? 0 : `${marginLeftPx}px`,
                  zIndex: isSelected ? 40 : idx + 1,
                }}
                className="relative shrink-0 transition-[margin] duration-150 hover:z-30"
              >
                <CardView
                  card={card}
                  size={cardSize}
                  playable={isSelectable}
                  selected={isSelected}
                  dimmed={isDimmed}
                  disabled={hasActivePrompt && !isSelectable && !isSelected}
                  onClick={() => {
                    if (isSelectable || isSelected) {
                      sfxSynth.play('ui_click');
                      onCardClick(card.id);
                    }
                  }}
                  onDoubleClick={() => {
                    if (isSelectable && onCardDoubleClick) {
                      onCardDoubleClick(card.id);
                    }
                  }}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
