import React, { useEffect, useState } from 'react';
import { getGeneralMeta, type GeneralId, type Kingdom } from '@sgs/shared';
import { assetManager } from '../../assets/assetManager';
import { getKingdomTheme } from './kingdomTheme';

interface GeneralPortraitProps {
  generalId: GeneralId | null;
  kingdom?: Kingdom | null;
  className?: string;
  compact?: boolean;
  large?: boolean;
  dead?: boolean;
  showTitle?: boolean;
  /** Render Shousha-style top-left vertical kingdom badge + vertical general name & corner group mark. */
  shoushaOverlay?: boolean;
  /** Hide bottom-right version stamp (e.g. when equipment rows occupy the lower edge). */
  hideVersionStamp?: boolean;
}

function getVersionStamp(generalId: GeneralId | null): string | null {
  if (!generalId || generalId === 'blank') return null;
  if (generalId.startsWith('shen_')) return '神';
  if (generalId.startsWith('mou_')) return '谋';
  if (generalId.startsWith('sp_')) return 'SP';
  if (generalId.startsWith('jie_')) return '界';
  return null;
}

/**
 * Rich bespoke Guofeng painterly SVG artwork for the 6 classic generals when no
 * custom or bundled JPG portrait is present.
 */
const BespokeGuofengArt: React.FC<{ generalId: GeneralId | null; kingdom: Kingdom }> = ({
  generalId,
  kingdom,
}) => {
  const theme = getKingdomTheme(kingdom);
  switch (generalId) {
    case 'jie_guojia':
      return (
        <svg viewBox="0 0 120 160" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="bg-gj" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#172c4d" />
              <stop offset="55%" stopColor="#1e3c63" />
              <stop offset="100%" stopColor="#0d1726" />
            </linearGradient>
          </defs>
          <rect width="120" height="160" fill="url(#bg-gj)" />
          <circle cx="84" cy="34" r="24" fill="#d9ecff" opacity="0.14" />
          {/* Snow petals & starlight */}
          {[
            [24, 24], [94, 48], [32, 66], [88, 86], [20, 102], [72, 20],
          ].map(([cx, cy], i) => (
            <circle key={i} cx={cx} cy={cy} r={i % 2 === 0 ? 2 : 1.3} fill="#e8f4ff" opacity="0.7" />
          ))}
          {/* Scholar silhouette & crane-embroidered collar */}
          <path d="M40 58 C40 40, 80 40, 80 58 C80 72, 72 80, 60 80 C48 80, 40 72, 40 58 Z" fill="#e5d5c0" opacity="0.9" />
          <path d="M36 52 C38 30, 82 30, 84 52 C74 42, 46 42, 36 52 Z" fill="#121824" />
          <path d="M52 28 L68 28 L64 40 L56 40 Z" fill="#c9a557" />
          <path d="M18 160 L30 92 L60 80 L90 92 L102 160 Z" fill="#1b3a66" stroke="#c8a862" strokeWidth="1.4" />
          <path d="M46 84 L60 112 L74 84" fill="none" stroke="#e8d49b" strokeWidth="2.4" />
          {/* Jade goblet */}
          <path d="M74 96 L88 96 L84 108 L78 108 Z" fill="#89d6b3" stroke="#e6c87a" strokeWidth="1.2" />
        </svg>
      );

    case 'jie_simayi':
      return (
        <svg viewBox="0 0 120 160" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="bg-smy" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1b1433" />
              <stop offset="55%" stopColor="#1a2447" />
              <stop offset="100%" stopColor="#0c0a17" />
            </linearGradient>
          </defs>
          <rect width="120" height="160" fill="url(#bg-smy)" />
          {/* Ghostly violet lightning */}
          <path d="M96 14 L76 42 L88 42 L74 74" stroke="#b388ff" strokeWidth="2.4" fill="none" opacity="0.85" />
          <path d="M22 22 L34 46 L26 48 L36 68" stroke="#7c6cff" strokeWidth="1.8" fill="none" opacity="0.55" />
          {/* Chancellor hat & robe silhouette */}
          <path d="M42 58 C42 42, 78 42, 78 58 C78 72, 70 80, 60 80 C50 80, 42 72, 42 58 Z" fill="#decbb5" opacity="0.88" />
          <path d="M36 46 L84 46 L76 28 L44 28 Z" fill="#14111f" stroke="#c8a253" strokeWidth="1.4" />
          <path d="M16 160 L28 90 L60 78 L92 90 L104 160 Z" fill="#1a1d36" stroke="#a88442" strokeWidth="1.6" />
          <path d="M44 82 L60 116 L76 82" fill="none" stroke="#9b72f2" strokeWidth="2.2" />
          <circle cx="88" cy="106" r="10" fill="#a855f7" opacity="0.35" />
        </svg>
      );

    case 'jie_lvbu':
      return (
        <svg viewBox="0 0 120 160" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="bg-lb" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4f1814" />
              <stop offset="50%" stopColor="#381b15" />
              <stop offset="100%" stopColor="#140c0a" />
            </linearGradient>
          </defs>
          <rect width="120" height="160" fill="url(#bg-lb)" />
          {/* Iconic Twin Pheasant Feathers */}
          <path d="M54 32 C34 10, 14 8, 6 24" stroke="#e6c87a" strokeWidth="3.2" fill="none" strokeLinecap="round" />
          <path d="M66 32 C86 10, 106 8, 114 24" stroke="#e6c87a" strokeWidth="3.2" fill="none" strokeLinecap="round" />
          {/* Sky Halberd behind */}
          <path d="M98 18 L86 146" stroke="#c8a253" strokeWidth="3" />
          <path d="M96 28 C108 30, 110 42, 96 46 Z" fill="#e6c87a" />
          {/* Golden Crown & Crimson Beast Armor */}
          <path d="M46 34 L60 22 L74 34 L70 44 L50 44 Z" fill="#d9aa4e" stroke="#4d3111" strokeWidth="1.4" />
          <path d="M42 58 C42 42, 78 42, 78 58 C78 72, 70 80, 60 80 C50 80, 42 72, 42 58 Z" fill="#e2c2a2" />
          <path d="M12 160 L24 88 L60 78 L96 88 L108 160 Z" fill="#2b1e1b" stroke="#e6c87a" strokeWidth="1.8" />
          <path d="M22 92 L48 112 L60 98 L72 112 L98 92" fill="none" stroke="#c6322b" strokeWidth="5" />
        </svg>
      );

    case 'jie_guanyu':
      return (
        <svg viewBox="0 0 120 160" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="bg-gy" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1b422e" />
              <stop offset="55%" stopColor="#2e2a18" />
              <stop offset="100%" stopColor="#120e0b" />
            </linearGradient>
          </defs>
          <rect width="120" height="160" fill="url(#bg-gy)" />
          <circle cx="60" cy="48" r="34" fill="#e6c87a" opacity="0.14" />
          {/* Green Dragon Blade */}
          <path d="M92 14 C104 30, 102 52, 90 66 L86 148" stroke="#d8b668" strokeWidth="3.5" fill="none" />
          {/* Green War Hood + Red Face + Magnificent Beard */}
          <path d="M38 48 C38 24, 82 24, 82 48 L86 64 L34 64 Z" fill="#1e613e" stroke="#d6ae58" strokeWidth="1.4" />
          <path d="M44 54 C44 42, 76 42, 76 54 C76 68, 68 76, 60 76 C52 76, 44 68, 44 54 Z" fill="#c96b52" />
          <path d="M48 68 C50 96, 56 114, 60 122 C64 114, 70 96, 72 68 Z" fill="#141210" />
          <path d="M16 160 L26 88 L60 78 L94 88 L104 160 Z" fill="#1c5938" stroke="#e2ba62" strokeWidth="1.8" />
        </svg>
      );

    case 'jie_zhouyu':
      return (
        <svg viewBox="0 0 120 160" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="bg-zy" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#421c18" />
              <stop offset="50%" stopColor="#26382f" />
              <stop offset="100%" stopColor="#120e0c" />
            </linearGradient>
          </defs>
          <rect width="120" height="160" fill="url(#bg-zy)" />
          {/* Red Cliffs flames */}
          <path d="M6 120 C20 88, 30 96, 42 74 C50 96, 76 82, 114 114 L114 160 L6 160 Z" fill="#c9441e" opacity="0.28" />
          {/* Aristocratic white-jade & crimson commander */}
          <path d="M44 56 C44 40, 76 40, 76 56 C76 70, 68 78, 60 78 C52 78, 44 70, 44 56 Z" fill="#ebd5be" />
          <path d="M40 48 C44 26, 76 26, 80 48" fill="#191614" />
          <path d="M52 24 L68 24 L64 38 L56 38 Z" fill="#e6c87a" />
          <path d="M16 160 L28 90 L60 80 L92 90 L104 160 Z" fill="#e6dfd1" stroke="#b52b27" strokeWidth="1.8" />
          <path d="M28 90 L60 116 L92 90" fill="none" stroke="#b52b27" strokeWidth="4" />
        </svg>
      );

    case 'jie_sunshangxiang':
      return (
        <svg viewBox="0 0 120 160" className="h-full w-full" preserveAspectRatio="xMidYMid slice">
          <defs>
            <linearGradient id="bg-ssx" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4f1c24" />
              <stop offset="55%" stopColor="#264032" />
              <stop offset="100%" stopColor="#140e0e" />
            </linearGradient>
          </defs>
          <rect width="120" height="160" fill="url(#bg-ssx)" />
          {/* Recurve bow */}
          <path d="M90 22 C110 50, 108 88, 86 116" stroke="#e6c87a" strokeWidth="3.2" fill="none" />
          <line x1="90" y1="22" x2="86" y2="116" stroke="#f5e6cc" strokeWidth="1" opacity="0.6" />
          {/* Fluttering petals */}
          <circle cx="24" cy="30" r="3" fill="#ff9fb0" opacity="0.6" />
          <circle cx="96" cy="36" r="2.5" fill="#ff9fb0" opacity="0.5" />
          {/* Warrior Princess silhouette */}
          <path d="M44 56 C44 40, 76 40, 76 56 C76 70, 68 78, 60 78 C52 78, 44 70, 44 56 Z" fill="#f0d9c6" />
          <path d="M36 56 C38 26, 82 26, 84 56 C74 44, 46 44, 36 56 Z" fill="#1a1414" />
          <circle cx="42" cy="34" r="7" fill="#1a1414" stroke="#e6c87a" strokeWidth="1.3" />
          <circle cx="78" cy="34" r="7" fill="#1a1414" stroke="#e6c87a" strokeWidth="1.3" />
          <path d="M20 160 L32 90 L60 80 L88 90 L100 160 Z" fill="#9c222a" stroke="#e6c87a" strokeWidth="1.6" />
          <path d="M46 84 L60 108 L74 84" fill="none" stroke="#48a878" strokeWidth="3" />
        </svg>
      );

    default:
      return (
        <div
          className="relative flex h-full w-full items-center justify-center"
          style={{ background: theme.gradientBg }}
        >
          <span
            className="font-serif text-5xl font-bold opacity-20"
            style={{ color: theme.isGod ? '#e6c87a' : theme.accentHex }}
          >
            {theme.labelZh}
          </span>
        </div>
      );
  }
};

export const GeneralPortrait: React.FC<GeneralPortraitProps> = ({
  generalId,
  kingdom,
  className = '',
  compact = false,
  large = false,
  dead = false,
  showTitle = false,
  shoushaOverlay = true,
  hideVersionStamp = false,
}) => {
  const [, setManifestTick] = useState(0);

  useEffect(() => {
    return assetManager.subscribe(() => setManifestTick((n) => n + 1));
  }, []);

  const meta = generalId ? getGeneralMeta(generalId) : null;
  const resolvedKingdom = kingdom ?? meta?.kingdom ?? 'qun';
  const theme = getKingdomTheme(resolvedKingdom);
  const portraitUrl = assetManager.getPortraitUrl(generalId);
  const versionStamp = getVersionStamp(generalId);

  return (
    <div
      className={`relative overflow-hidden select-none ${
        dead ? 'grayscale contrast-75 brightness-75' : ''
      } ${className}`}
      style={{ background: theme.gradientBg }}
    >
      {portraitUrl ? (
        <img
          src={portraitUrl}
          alt={meta?.nameZh ?? '武将'}
          onError={() => assetManager.markPortraitFailed(portraitUrl)}
          className="h-full w-full object-cover object-top"
          draggable={false}
        />
      ) : (
        <BespokeGuofengArt generalId={generalId} kingdom={resolvedKingdom} />
      )}

      {/* Subtle Shousha vignette for left vertical text legibility */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0e0a07]/75 via-transparent to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-[#0d0a07]/85 via-[#0d0a07]/30 to-transparent" />

      {/* Shousha Native Top-Left Vertical Kingdom Seal + Vertical General Name */}
      {shoushaOverlay && meta && (
        <div className="pointer-events-none absolute left-1.5 top-1.5 z-20 flex flex-col items-center gap-0.5">
          <div
            className={`flex items-center justify-center rounded-full border font-serif font-extrabold shadow-md ${
              compact
                ? 'h-4 w-4 text-[9px]'
                : large
                  ? 'h-7 w-7 text-[13px]'
                  : 'h-6 w-6 text-xs'
            } ${theme.badgeBg}`}
          >
            {theme.labelZh}
          </div>
          <div
            className={`mt-0.5 flex flex-col items-center font-serif font-bold leading-none text-[#fff6e0] drop-shadow-[0_1px_4px_rgba(0,0,0,1)] ${
              compact
                ? 'text-[10px] space-y-[1px]'
                : large
                  ? 'text-[16px] space-y-[2.5px]'
                  : 'text-[14px] space-y-[2px]'
            }`}
            style={{ textShadow: '0 1px 4px #000, 0 0 8px #000' }}
          >
            {meta.nameZh.split('').map((ch, idx) => (
              <span key={idx}>{ch}</span>
            ))}
          </div>
        </div>
      )}

      {/* Optional Title Ribbon (used in draft/preview when showTitle=true) */}
      {showTitle && meta?.titleZh && (
        <div className="pointer-events-none absolute bottom-1.5 inset-x-1.5 z-20 text-center">
          <span className="inline-block rounded-sm border border-[#e6c87a]/45 bg-[#1b120b]/85 px-1.5 py-[1px] font-serif text-[10px] text-[#f3d485]">
            {meta.titleZh}
          </span>
        </div>
      )}

      {/* Bottom-right Shousha Version Corner Stamp (界 / 谋 / 神 / SP) */}
      {shoushaOverlay && versionStamp && !hideVersionStamp && (
        <div
          className={`pointer-events-none absolute bottom-1.5 right-1.5 z-20 rounded-[3px] border border-[#d6ae5e]/60 bg-[#18120c]/90 font-serif font-bold leading-tight text-[#f0d082] shadow ${
            compact ? 'px-1 py-[0.5px] text-[9px]' : large ? 'px-1.5 py-0.5 text-[11px]' : 'px-1.5 py-[1px] text-[10px]'
          }`}
        >
          {versionStamp}
        </div>
      )}

      {/* Shousha Tilted Vermilion Death Stamp */}
      {dead && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-black/35">
          <div className="rotate-[-12deg] rounded border-2 border-[#d92d25] bg-[#1c0807]/90 px-2 py-1 text-center font-serif text-sm font-black tracking-[0.2em] text-[#ff584f] shadow-[0_0_16px_rgba(217,45,37,0.65)]">
            阵亡
          </div>
        </div>
      )}
    </div>
  );
};
