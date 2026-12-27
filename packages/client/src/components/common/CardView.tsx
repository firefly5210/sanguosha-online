import React, { useEffect, useState } from 'react';
import {
  CARD_DEFS,
  SUIT_SYMBOL,
  formatRank,
  getCardDisplayName,
  getSuitColor,
  type CardInstance,
  type CardName,
  type DamageElement,
} from '@sgs/shared';
import { assetManager } from '../../assets/assetManager';
import { CardArtSvg } from './CardArtSvg';

interface CardViewProps {
  card?: CardInstance;
  faceDown?: boolean;
  virtualName?: CardName;
  virtualElement?: DamageElement;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  playable?: boolean;
  selected?: boolean;
  disabled?: boolean;
  dimmed?: boolean;
  badgeText?: string;
  /** Shousha-style translucent banner overlaid across the lower-middle of face-up cards (e.g. "苏越 重铸", "界大乔 对 孙权"). */
  centerStamp?: string;
  onClick?: () => void;
  onDoubleClick?: () => void;
  className?: string;
  style?: React.CSSProperties;
}

export const CARD_DIMENSIONS: Record<
  NonNullable<CardViewProps['size']>,
  { width: number; height: number }
> = {
  xs: { width: 56, height: 78 },
  sm: { width: 72, height: 102 },
  md: { width: 98, height: 138 },
  lg: { width: 112, height: 158 },
};

const SIZE_CLASSES: Record<NonNullable<CardViewProps['size']>, string> = {
  xs: 'w-[56px] h-[78px] rounded-[4px]',
  sm: 'w-[72px] h-[102px] rounded-[5px]',
  md: 'w-[98px] h-[138px] rounded-[6px]',
  lg: 'w-[112px] h-[158px] rounded-[7px]',
};

/** Traditional calligraphy glyphs for iconic basic cards matching Shousha reference. */
function getShoushaCardTitle(name: CardName, element?: DamageElement): string {
  if (name === 'sha') {
    if (element === 'fire') return '火殺';
    if (element === 'thunder') return '雷殺';
    return '殺';
  }
  if (name === 'shan') return '閃';
  return getCardDisplayName(name, element);
}

function getSubTag(category: CardInstance['category'], subType: CardInstance['subType']): string | null {
  if (category === 'basic') return null;
  if (subType === 'delayed_trick') return '延时锦囊';
  if (category === 'trick') return '锦囊';
  return '装备';
}

export const CardView: React.FC<CardViewProps> = ({
  card,
  faceDown = false,
  virtualName,
  virtualElement,
  size = 'md',
  playable = false,
  selected = false,
  disabled = false,
  dimmed = false,
  badgeText,
  centerStamp,
  onClick,
  onDoubleClick,
  className = '',
  style,
}) => {
  const [, setTick] = useState(0);

  useEffect(() => {
    return assetManager.subscribe(() => setTick((n) => n + 1));
  }, []);

  const sizeClass = SIZE_CLASSES[size];

  if (faceDown || !card) {
    return (
      <button
        type="button"
        disabled={disabled || !onClick}
        onClick={onClick}
        onDoubleClick={!disabled ? onDoubleClick : undefined}
        style={style}
        className={`relative flex flex-col items-center justify-center overflow-hidden border transition-all duration-150 ${sizeClass} ${
          selected
            ? '-translate-y-2 border-2 border-[#ffe28a] shadow-gold-strong ring-2 ring-[#ffe28a]/80'
            : playable
              ? 'border-[#d8b468] hover:-translate-y-1 hover:border-[#ffe599] shadow-card'
              : 'border-[#7c6137] shadow-card'
        } ${disabled ? 'cursor-not-allowed opacity-50' : onClick ? 'cursor-pointer' : 'cursor-default'} ${className}`}
      >
        <div className="absolute inset-0 bg-gradient-to-br from-[#c6ab73] via-[#9c7f49] to-[#685028]" />
        <div className="pointer-events-none absolute inset-0 opacity-30 bg-[radial-gradient(circle_at_50%_45%,rgba(255,244,200,0.85),transparent_68%)]" />
        <div className="pointer-events-none absolute inset-[3px] rounded-[2px] border border-[#f5e1a4]/55" />
        <div className="pointer-events-none absolute inset-[5px] rounded-[1px] border border-[#4a3517]/35" />
        <div className="relative z-10 flex flex-col items-center justify-center px-0.5 text-center leading-none">
          <span
            className={`font-serif font-black tracking-widest text-[#fff3cb] drop-shadow-[0_1px_2px_rgba(40,26,8,0.95)] ${
              size === 'xs' ? 'text-[10px]' : size === 'sm' ? 'text-[13px]' : 'text-[16px]'
            }`}
          >
            三国殺
          </span>
        </div>
        {badgeText && (
          <span className="relative z-10 mt-1 rounded bg-[#1d140c]/85 px-1 text-[9px] text-[#f5dfb0] border border-[#d6b368]/45">
            {badgeText}
          </span>
        )}
      </button>
    );
  }

  const displayNameKey = virtualName ?? card.name;
  const displayElement = virtualElement ?? card.element;
  const isConverted = Boolean(
    (virtualName && virtualName !== card.name) ||
      (virtualElement && virtualElement !== (card.element ?? 'normal'))
  );
  const def = CARD_DEFS[displayNameKey];
  const fullLabel = getCardDisplayName(displayNameKey, displayElement);
  const shoushaTitle = getShoushaCardTitle(displayNameKey, displayElement);
  const suitColor = getSuitColor(card.suit);
  const subTag = getSubTag(def.category, def.subType);
  const customCardUrl = assetManager.getCardArtUrl(displayNameKey, displayElement);

  let footerNote: string | null = null;
  if (def.attackRange) footerNote = `范围 ${def.attackRange}`;
  else if (def.horseModifier === 1) footerNote = '+1 防御马';
  else if (def.horseModifier === -1) footerNote = '-1 进攻马';

  const titleColor =
    displayNameKey === 'sha' && displayElement === 'fire'
      ? 'text-[#a32612]'
      : displayNameKey === 'sha' && displayElement === 'thunder'
        ? 'text-[#392a85]'
        : 'text-[#1c1610]';

  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick && !disabled ? 0 : undefined}
      onClick={!disabled ? onClick : undefined}
      onDoubleClick={!disabled ? onDoubleClick : undefined}
      onKeyDown={(e) => {
        if (onClick && !disabled && e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      title={`${fullLabel} (${SUIT_SYMBOL[card.suit]}${formatRank(card.rank)})\n${def.descriptionZh}`}
      style={style}
      className={`group relative flex flex-col overflow-hidden border text-left transition-all duration-150 ${sizeClass} bg-gradient-to-b from-[#dfd8c9] via-[#cdc4b1] to-[#b8ad97] ${
        selected
          ? `z-30 ${
              size === 'xs'
                ? '-translate-y-1.5'
                : size === 'sm'
                  ? '-translate-y-2.5'
                  : '-translate-y-4'
            } border-2 border-[#ffe28a] shadow-[0_0_18px_rgba(255,214,102,0.85)] ring-2 ring-[#f3c65d]/75`
          : playable
            ? `border-[#8d744c] ${size === 'sm' ? 'sgs-card-hover-sm' : 'sgs-card-hover-md'} shadow-[0_3px_10px_rgba(0,0,0,0.55)] cursor-pointer`
            : 'border-[#4a3e30] shadow-[0_3px_8px_rgba(0,0,0,0.5)]'
      } ${dimmed && !selected ? 'brightness-[0.52] saturate-[0.65]' : ''} ${
        disabled ? 'cursor-not-allowed opacity-60' : onClick ? 'cursor-pointer' : ''
      } ${className}`}
    >
      {customCardUrl ? (
        <>
          <img
            src={customCardUrl}
            alt={fullLabel}
            draggable={false}
            onError={() => assetManager.markAssetFailed(customCardUrl)}
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/35" />
          {/* Top-left rank & suit corner badge */}
          <div className="relative z-10 m-1 inline-flex w-fit flex-col items-center rounded bg-[#eae3d3]/90 px-1 py-0.5 leading-none shadow-sm">
            <span
              className={`font-sans font-extrabold ${
                suitColor === 'red' ? 'text-[#b5221e]' : 'text-[#181512]'
              } ${size === 'xs' ? 'text-[9px]' : 'text-[11px]'}`}
            >
              {formatRank(card.rank)}
            </span>
            <span
              className={`${
                suitColor === 'red' ? 'text-[#b5221e]' : 'text-[#181512]'
              } ${size === 'xs' ? 'text-[10px]' : 'text-[12px]'} -mt-0.5`}
            >
              {SUIT_SYMBOL[card.suit]}
            </span>
          </div>
        </>
      ) : (
        <>
          {/* Subtle inner parchment ink line */}
          <div className="pointer-events-none absolute inset-[2px] rounded-[3px] border border-[#736249]/35" />

          {/* TOP HEADER: Suit + Rank on left, bold Shousha calligraphy title right next to it (always legible when fanned!) */}
          <div className="relative z-10 flex items-start gap-0.5 px-1 pt-0.5">
            <div
              className={`flex shrink-0 flex-col items-center leading-none pt-0.5 ${
                suitColor === 'red' ? 'text-[#b71e1a]' : 'text-[#171513]'
              }`}
            >
              <span
                className={`font-sans font-black tracking-tighter ${
                  size === 'xs' ? 'text-[10px]' : size === 'sm' ? 'text-[12px]' : 'text-[14px]'
                }`}
              >
                {formatRank(card.rank)}
              </span>
              <span
                className={`-mt-0.5 ${
                  size === 'xs' ? 'text-[10px]' : size === 'sm' ? 'text-[12px]' : 'text-[14px]'
                }`}
              >
                {SUIT_SYMBOL[card.suit]}
              </span>
            </div>

            <div className="flex min-w-0 flex-1 flex-col items-center justify-center pt-0.5 leading-tight">
              <span
                className={`font-serif font-black tracking-tight ${titleColor} ${
                  shoushaTitle.length === 1
                    ? size === 'xs'
                      ? 'text-[16px]'
                      : size === 'sm'
                        ? 'text-[22px]'
                        : 'text-[27px] leading-none'
                    : shoushaTitle.length === 2
                      ? size === 'xs'
                        ? 'text-[11px]'
                        : size === 'sm'
                          ? 'text-[14px]'
                          : 'text-[17px]'
                      : size === 'xs'
                        ? 'text-[9px] leading-[1.05]'
                        : size === 'sm'
                          ? 'text-[11px] leading-[1.1]'
                          : 'text-[12.5px] leading-[1.12]'
                }`}
              >
                {shoushaTitle}
              </span>
              {subTag && size !== 'xs' && (
                <span className="mt-[1px] rounded-[2px] border border-[#6e5c44]/40 bg-[#bfb49d]/85 px-1 text-[8px] font-semibold leading-tight text-[#3d3023]">
                  {subTag}
                </span>
              )}
            </div>
          </div>

          {/* CENTER/LOWER INK ILLUSTRATION */}
          <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center px-1 pb-1">
            <CardArtSvg
              name={displayNameKey}
              element={displayElement}
              className="h-full w-full max-h-[76px] object-contain opacity-90 drop-shadow-[0_1px_1px_rgba(255,255,255,0.28)]"
            />
          </div>

          {/* Bottom equipment range / horse stat strip matching screenshot */}
          {footerNote && size !== 'xs' && !badgeText && !isConverted && (
            <div className="relative z-10 px-1 pb-0.5 text-center font-serif text-[9px] font-bold text-[#3f3122]/85">
              {footerNote}
            </div>
          )}
        </>
      )}

      {/* Shousha translucent center stamp (e.g. "苏越 重铸", "界大乔\n对 孙权") */}
      {centerStamp && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[14%] z-20 flex flex-col items-center justify-center border-y border-[#d2ad62]/50 bg-[#15100c]/85 px-0.5 py-[2.5px]">
          {centerStamp.split('\n').map((line, i) => (
            <span
              key={i}
              className={`block max-w-full truncate text-center font-serif font-bold leading-[1.18] text-[#fff1c9] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] ${
                size === 'xs' ? 'text-[8px]' : 'text-[10px]'
              }`}
            >
              {line}
            </span>
          ))}
        </div>
      )}

      {/* Optional status or virtual-card ribbon */}
      {(badgeText || isConverted) && !centerStamp && (
        <div className="relative z-20 mt-auto truncate bg-[#1a130d]/90 px-1 py-0.5 text-center text-[9px] font-semibold text-[#f3d485]">
          {isConverted
            ? `视为${fullLabel}`
            : badgeText}
        </div>
      )}

      {/* Playable warm-gold bottom highlight */}
      {playable && !selected && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2.5px] bg-gradient-to-r from-transparent via-[#ffda79] to-transparent" />
      )}
    </div>
  );
};
