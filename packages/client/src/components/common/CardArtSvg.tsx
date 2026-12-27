import React from 'react';
import type { CardName, DamageElement } from '@sgs/shared';

interface CardArtSvgProps {
  name: CardName;
  element?: DamageElement;
  className?: string;
}

const INK = '#221c16';
const INK_MID = '#4a3d30';
const INK_SOFT = '#786754';
const PAPER_HI = '#ece5d5';
const CRIMSON = '#9e211b';
const FIRE = '#c94318';
const THUNDER = '#4a3a9c';
const JADE = '#2c6e51';
const INDIGO = '#284a75';

/**
 * Hand-kill (手杀) inspired ink-sketch / woodblock style vector artwork for all 41
 * Junzheng cards (plus fire & thunder Slash variants).
 */
export const CardArtSvg: React.FC<CardArtSvgProps> = ({
  name,
  element,
  className = 'h-full w-full',
}) => {
  return (
    <svg
      viewBox="0 0 80 80"
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {renderCardArt(name, element)}
    </svg>
  );
};

function renderCardArt(name: CardName, element?: DamageElement): React.ReactNode {
  switch (name) {
    // ======================================================================
    // Basic Cards (4 + fire/thunder variants)
    // ======================================================================
    case 'sha':
      if (element === 'fire') {
        return (
          <g>
            {/* Fiery ink flame vortex behind broad blade */}
            <path
              d="M14 64 C16 40, 26 26, 40 10 C38 26, 48 24, 52 14 C60 28, 66 44, 62 66 C52 72, 26 72, 14 64 Z"
              fill={FIRE}
              opacity="0.28"
            />
            <path
              d="M20 62 C24 44, 34 32, 42 18 C43 30, 50 30, 55 24 C60 36, 58 54, 52 64 Z"
              fill={CRIMSON}
              opacity="0.35"
            />
            <path
              d="M12 66 C26 42, 44 26, 68 12 C62 32, 46 50, 22 68 Z"
              fill={INK}
            />
            <path
              d="M22 60 C36 44, 48 32, 62 18"
              stroke={PAPER_HI}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            <path
              d="M10 70 L24 56"
              stroke={FIRE}
              strokeWidth="4"
              strokeLinecap="round"
            />
            <path
              d="M18 52 L28 62"
              stroke={INK}
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          </g>
        );
      }
      if (element === 'thunder') {
        return (
          <g>
            <circle cx="40" cy="42" r="28" fill={THUNDER} opacity="0.16" />
            <path
              d="M46 6 L24 38 L39 38 L28 74 L58 34 L42 34 Z"
              fill={THUNDER}
              opacity="0.88"
            />
            <path
              d="M14 64 C28 42, 44 28, 66 14 C59 32, 46 48, 22 68 Z"
              fill={INK}
            />
            <path
              d="M24 58 L58 22"
              stroke={PAPER_HI}
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d="M15 24 L27 30 L21 40 M64 46 L53 52 L60 62"
              stroke={THUNDER}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        );
      }
      return (
        <g>
          {/* Classic sweeping ink saber & motion arc like Shousha */}
          <path
            d="M8 58 C24 22, 50 12, 74 20 C56 26, 36 40, 22 66 Z"
            fill={CRIMSON}
            opacity="0.22"
          />
          <path
            d="M14 66 C26 42, 44 24, 69 12 C62 32, 48 49, 25 68 Z"
            fill={INK}
          />
          <path
            d="M26 60 C38 45, 50 32, 64 19"
            stroke={PAPER_HI}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M11 71 L24 58"
            stroke={INK_MID}
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          <path
            d="M19 52 L31 64"
            stroke={CRIMSON}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M14 26 Q34 14 54 14"
            stroke={INK}
            strokeWidth="1.6"
            strokeDasharray="4 3"
          />
        </g>
      );

    case 'shan':
      return (
        <g>
          {/* Swirling dodge wind & silk cloak curves */}
          <path
            d="M12 52 C14 24, 42 12, 64 24 C48 22, 32 32, 30 48 C28 58, 38 66, 56 64 C36 74, 10 66, 12 52 Z"
            fill={INDIGO}
            opacity="0.24"
          />
          <path
            d="M16 56 C20 30, 44 18, 66 24"
            stroke={INK}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M12 42 C24 20, 48 10, 68 15"
            stroke={INDIGO}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M24 64 C38 56, 52 44, 68 38"
            stroke={INK_MID}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M36 32 L54 32 L46 44 L58 44 L36 60"
            stroke={INK}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );

    case 'tao':
      return (
        <g>
          {/* Twin ink-shaded celestial peaches with leaves like screenshot */}
          <path
            d="M14 20 Q40 24 68 18"
            stroke={INK_MID}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M28 22 C18 10, 10 18, 22 28 Z"
            fill={JADE}
            opacity="0.72"
            stroke={INK}
            strokeWidth="1.3"
          />
          <path
            d="M52 21 C64 10, 72 19, 57 29 Z"
            fill={JADE}
            opacity="0.72"
            stroke={INK}
            strokeWidth="1.3"
          />
          {/* Back peach */}
          <path
            d="M46 28 C58 28, 66 40, 62 54 C59 63, 49 69, 44 70 C38 66, 32 58, 32 46 C32 34, 38 28, 46 28 Z"
            fill={PAPER_HI}
            stroke={INK}
            strokeWidth="2"
          />
          {/* Front peach */}
          <path
            d="M34 26 C46 26, 54 38, 50 53 C47 63, 37 69, 31 71 C24 67, 16 58, 16 45 C16 33, 24 26, 34 26 Z"
            fill="#dfb2a3"
            stroke={INK}
            strokeWidth="2.2"
          />
          <path
            d="M34 30 C30 42, 30 56, 32 68"
            stroke={INK_MID}
            strokeWidth="1.4"
            opacity="0.7"
          />
          <circle cx="26" cy="40" r="4" fill={CRIMSON} opacity="0.25" />
        </g>
      );

    case 'jiu':
      return (
        <g>
          {/* Ceramic Chinese wine jug with cloth stopper */}
          <ellipse cx="40" cy="68" rx="18" ry="5" fill={INK} opacity="0.22" />
          <path
            d="M31 20 L49 20 L47 28 C58 34, 62 48, 56 62 C52 68, 28 68, 24 62 C18 48, 22 34, 33 28 Z"
            fill={INK_MID}
            stroke={INK}
            strokeWidth="2.2"
          />
          <path
            d="M27 16 L53 16 L50 22 L30 22 Z"
            fill={CRIMSON}
            stroke={INK}
            strokeWidth="1.8"
          />
          <rect
            x="31"
            y="38"
            width="18"
            height="18"
            transform="rotate(45 40 47)"
            fill={PAPER_HI}
            stroke={INK}
            strokeWidth="1.6"
          />
          <circle cx="40" cy="47" r="3.2" fill={CRIMSON} />
          <path
            d="M22 28 Q14 22 18 14 M58 28 Q66 22 62 14"
            stroke={INK_SOFT}
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </g>
      );

    // ======================================================================
    // Normal Tricks (12)
    // ======================================================================
    case 'guohe_chaiqiao':
      return (
        <g>
          {/* Broken arch bridge over river waves */}
          <path
            d="M8 50 Q26 26 37 36 M45 36 Q56 26 72 50"
            stroke={INK}
            strokeWidth="4.2"
            strokeLinecap="round"
          />
          <path d="M16 42 L16 56 M28 34 L28 48 M52 34 L52 48 M64 42 L64 56" stroke={INK_MID} strokeWidth="2.2" />
          <path d="M36 22 L42 30 M44 20 L39 28" stroke={CRIMSON} strokeWidth="2.2" strokeLinecap="round" />
          <path
            d="M8 62 Q18 56 28 62 T48 62 T68 62 M12 70 Q22 64 32 70 T52 70 T72 70"
            stroke={INDIGO}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </g>
      );

    case 'shunshou_qianyang':
      return (
        <g>
          {/* Tethered sheep silhouette & leading rope */}
          <path d="M10 34 Q24 44 36 38" stroke={INK_MID} strokeWidth="2.2" strokeDasharray="3 2" />
          <circle cx="14" cy="34" r="4" fill={INK} />
          <ellipse cx="48" cy="46" rx="18" ry="12" fill={PAPER_HI} stroke={INK} strokeWidth="2.2" />
          <circle cx="32" cy="38" r="7" fill={PAPER_HI} stroke={INK} strokeWidth="2.2" />
          <path d="M29 31 C24 24, 34 22, 35 30" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M38 57 L36 70 M44 58 L44 70 M54 58 L54 70 M60 56 L62 70" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );

    case 'wuzhong_shengyou':
      return (
        <g>
          {/* Auspicious treasure scroll rising from clouds */}
          <path
            d="M16 58 C12 50, 22 44, 30 48 C34 42, 46 42, 50 48 C58 44, 68 50, 64 58 Z"
            fill={INDIGO}
            opacity="0.22"
            stroke={INK}
            strokeWidth="1.6"
          />
          <rect x="24" y="22" width="32" height="24" rx="2" fill={PAPER_HI} stroke={INK} strokeWidth="2.2" />
          <path d="M20 22 L20 46 M60 22 L60 46" stroke={INK} strokeWidth="3.4" strokeLinecap="round" />
          <path d="M40 10 L40 18 M28 14 L32 20 M52 14 L48 20" stroke={CRIMSON} strokeWidth="2" strokeLinecap="round" />
          <circle cx="40" cy="34" r="6" fill={CRIMSON} opacity="0.3" stroke={INK} strokeWidth="1.5" />
        </g>
      );

    case 'juedou':
      return (
        <g>
          {/* Crossed Jian swords with duel clash */}
          <path d="M16 64 L62 16" stroke={INK} strokeWidth="4.2" strokeLinecap="round" />
          <path d="M64 64 L18 16" stroke={INK} strokeWidth="4.2" strokeLinecap="round" />
          <path d="M18 52 L28 62 M62 52 L52 62" stroke={CRIMSON} strokeWidth="3" strokeLinecap="round" />
          <path d="M40 24 L40 12 M26 38 L16 38 M54 38 L64 38" stroke={CRIMSON} strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="40" cy="40" r="5" fill={PAPER_HI} stroke={CRIMSON} strokeWidth="2" />
        </g>
      );

    case 'jiedao_sharen':
      return (
        <g>
          {/* Grasped ornate curved blade */}
          <path d="M14 54 C24 38, 42 22, 68 14 C62 30, 48 44, 28 56 Z" fill={INK} />
          <path d="M24 50 L60 22" stroke={PAPER_HI} strokeWidth="1.8" />
          <path d="M16 56 L30 66 L38 58 L24 48 Z" fill={INK_MID} stroke={INK} strokeWidth="1.8" />
          <path d="M46 54 C54 54, 62 58, 66 66" stroke={CRIMSON} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M60 56 L68 67 L56 67" stroke={CRIMSON} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );

    case 'nanman_ruqin':
      return (
        <g>
          {/* Armored war elephant silhouette + tusks */}
          <path
            d="M16 64 L16 40 C16 24, 30 18, 44 20 C56 22, 62 30, 62 42 L62 64 L52 64 L52 50 L36 50 L36 64 L26 64 L26 52 L16 52 Z"
            fill={INK}
          />
          <path
            d="M58 38 C68 42, 72 52, 66 62 C62 66, 58 62, 60 56 C62 50, 58 46, 52 46"
            stroke={INK}
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path d="M56 44 C64 46, 70 40, 72 32" stroke={PAPER_HI} strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="52" cy="31" r="2.2" fill={PAPER_HI} />
          <path d="M24 14 L30 24 M38 12 L40 22" stroke={CRIMSON} strokeWidth="2.2" strokeLinecap="round" />
        </g>
      );

    case 'wanjian_qifa':
      return (
        <g>
          {/* Rain of diagonal arrows */}
          {[
            [14, 16, 46, 48],
            [30, 10, 64, 44],
            [10, 34, 42, 66],
            [28, 28, 62, 62],
            [44, 14, 70, 40],
          ].map(([x1, y1, x2, y2], idx) => (
            <g key={idx}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
              <path
                d={`M ${x2 - 6} ${y2} L ${x2} ${y2} L ${x2} ${y2 - 6}`}
                stroke={CRIMSON}
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          ))}
        </g>
      );

    case 'taoyuan_jieyi':
      return (
        <g>
          {/* Blossoming peach branch over three wine cups */}
          <path d="M10 24 Q38 14 70 22" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
          {[22, 42, 60].map((cx, i) => (
            <g key={i}>
              <circle cx={cx} cy={18 + (i % 2) * 5} r="4.5" fill={CRIMSON} opacity="0.45" stroke={INK} strokeWidth="1.2" />
              <path
                d={`M ${cx - 8} 44 L ${cx + 8} 44 L ${cx + 5} 56 L ${cx - 5} 56 Z`}
                fill={PAPER_HI}
                stroke={INK}
                strokeWidth="1.8"
              />
              <path d={`M ${cx} 56 L ${cx} 66 M ${cx - 5} 66 L ${cx + 5} 66`} stroke={INK} strokeWidth="2" strokeLinecap="round" />
            </g>
          ))}
        </g>
      );

    case 'wugu_fengdeng':
      return (
        <g>
          {/* Golden grain sheaves & harvest bowl */}
          <path d="M20 50 L60 50 L54 68 L26 68 Z" fill={INK_MID} stroke={INK} strokeWidth="2.2" />
          <path d="M40 50 L40 16 M32 50 Q24 30 18 20 M48 50 Q56 30 62 20" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
          {[
            [40, 20], [36, 28], [44, 28], [24, 28], [56, 28], [28, 38], [52, 38],
          ].map(([cx, cy], idx) => (
            <ellipse key={idx} cx={cx} cy={cy} rx="3.2" ry="5" fill="#b88935" stroke={INK} strokeWidth="1.2" />
          ))}
        </g>
      );

    case 'huogong':
      return (
        <g>
          {/* Roaring fire attack flames */}
          <path
            d="M40 10 C28 24, 16 36, 18 54 C20 66, 30 70, 40 70 C52 70, 62 64, 62 50 C62 34, 52 24, 48 16 C46 24, 42 26, 40 10 Z"
            fill={FIRE}
            opacity="0.72"
            stroke={INK}
            strokeWidth="2.2"
          />
          <path
            d="M40 30 C32 40, 28 48, 30 58 C32 64, 36 66, 40 66 C46 66, 50 62, 50 54 C50 44, 44 38, 40 30 Z"
            fill={PAPER_HI}
            stroke={CRIMSON}
            strokeWidth="1.6"
          />
        </g>
      );

    case 'tiesuo_lianhuan':
      return (
        <g>
          {/* Heavy interlocked iron chain links */}
          <rect x="14" y="42" width="26" height="14" rx="7" transform="rotate(-35 27 49)" stroke={INK} strokeWidth="4.2" />
          <rect x="28" y="30" width="26" height="14" rx="7" transform="rotate(-35 41 37)" stroke={INK_MID} strokeWidth="4.2" />
          <rect x="42" y="18" width="26" height="14" rx="7" transform="rotate(-35 55 25)" stroke={INK} strokeWidth="4.2" />
          <path d="M12 64 L68 16" stroke={PAPER_HI} strokeWidth="1.2" strokeDasharray="3 5" opacity="0.6" />
        </g>
      );

    case 'wuxie_keji':
      return (
        <g>
          {/* Fierce antique bronze Taotie / guardian ward crest */}
          <path
            d="M40 10 L64 20 L60 52 C58 62, 50 69, 40 72 C30 69, 22 62, 20 52 L16 20 Z"
            fill={INK_MID}
            stroke={INK}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M40 16 L58 24 L55 49 C53 57, 47 63, 40 65 C33 63, 27 57, 25 49 L22 24 Z"
            fill={PAPER_HI}
            opacity="0.22"
            stroke={INK}
            strokeWidth="1.4"
          />
          {/* Stylized Taotie horns & fierce slanted brows */}
          <path d="M24 26 C28 18, 35 19, 38 26 M56 26 C52 18, 45 19, 42 26" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M26 34 L36 37 L28 40 Z M54 34 L44 37 L52 40 Z" fill={PAPER_HI} stroke={INK} strokeWidth="1.2" />
          <path d="M40 28 L40 48" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
          {/* Fang-rimmed seal mouth & ward ring */}
          <path d="M28 49 Q40 44 52 49 Q48 58 40 59 Q32 58 28 49 Z" fill={INK} />
          <path d="M33 49 L35 55 L37 49 M43 49 L45 55 L47 49" stroke={PAPER_HI} strokeWidth="1.5" strokeLinejoin="round" />
        </g>
      );

    // ======================================================================
    // Delayed Tricks (3)
    // ======================================================================
    case 'lebu_sishu':
      return (
        <g>
          {/* Banquet lute / pipa & wine cup */}
          <ellipse cx="42" cy="52" rx="14" ry="18" fill={PAPER_HI} stroke={INK} strokeWidth="2.4" />
          <path d="M42 34 L42 12 M36 14 L48 14" stroke={INK} strokeWidth="3.2" strokeLinecap="round" />
          <line x1="39" y1="16" x2="39" y2="62" stroke={INK_MID} strokeWidth="1.2" />
          <line x1="45" y1="16" x2="45" y2="62" stroke={INK_MID} strokeWidth="1.2" />
          <circle cx="22" cy="28" r="5" fill={CRIMSON} opacity="0.5" />
        </g>
      );

    case 'bingliang_cunduan':
      return (
        <g>
          {/* Broken supply cart wheel & grain sack */}
          <circle cx="32" cy="52" r="16" stroke={INK} strokeWidth="3.2" />
          <path d="M32 36 L32 68 M16 52 L48 52 M21 41 L43 63 M43 41 L21 63" stroke={INK_MID} strokeWidth="2" />
          <path d="M44 26 L64 26 L66 46 L42 46 Z" fill={PAPER_HI} stroke={INK} strokeWidth="2" />
          <path d="M48 18 L60 54" stroke={CRIMSON} strokeWidth="3" strokeLinecap="round" />
        </g>
      );

    case 'shandian':
      return (
        <g>
          {/* Storm clouds + massive forked lightning */}
          <path
            d="M16 30 C14 20, 26 14, 34 18 C40 10, 56 12, 58 22 C66 22, 68 32, 60 34 L20 34 Z"
            fill={INK_MID}
            stroke={INK}
            strokeWidth="2"
          />
          <path
            d="M44 30 L28 50 L40 50 L32 72 L56 44 L43 44 Z"
            fill={THUNDER}
            stroke={INK}
            strokeWidth="1.8"
          />
        </g>
      );

    // ======================================================================
    // Weapons (11)
    // ======================================================================
    case 'zhuge_liannu':
      return (
        <g>
          {/* Repeating crossbow (matching screenshot) */}
          <path d="M16 62 L64 20" stroke={INK} strokeWidth="4.4" strokeLinecap="round" />
          <path d="M24 20 C42 22, 56 36, 62 56" stroke={INK} strokeWidth="3.4" strokeLinecap="round" />
          <path d="M24 20 L62 56" stroke={INK_SOFT} strokeWidth="1.6" />
          <rect x="30" y="28" width="18" height="12" transform="rotate(-42 39 34)" fill={INK_MID} stroke={INK} strokeWidth="1.8" />
          <path d="M56 14 L68 16 L64 26" stroke={CRIMSON} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );

    case 'cixiong_shuanggujian':
      return (
        <g>
          <path d="M20 66 L56 14" stroke={INK} strokeWidth="3.8" strokeLinecap="round" />
          <path d="M30 68 L66 18" stroke={INK_MID} strokeWidth="3.8" strokeLinecap="round" />
          <path d="M18 54 L28 60 M28 58 L38 64" stroke={CRIMSON} strokeWidth="2.8" strokeLinecap="round" />
        </g>
      );

    case 'qinggang_jian':
      return (
        <g>
          <path d="M18 68 L64 12 L58 28 L24 68 Z" fill={INK} />
          <path d="M24 62 L60 18" stroke={PAPER_HI} strokeWidth="2" />
          <path d="M14 54 L30 66" stroke={INDIGO} strokeWidth="3.6" strokeLinecap="round" />
          <circle cx="16" cy="68" r="3" fill={INK} />
        </g>
      );

    case 'qinglong_yanyuedao':
      return (
        <g>
          {/* Iconic Green Dragon Crescent Blade */}
          <path d="M16 70 L52 34" stroke={INK_MID} strokeWidth="3.8" strokeLinecap="round" />
          <path
            d="M46 38 C52 24, 62 12, 70 10 C68 26, 60 40, 48 44 Z"
            fill={INK}
          />
          <path d="M52 34 C58 24, 64 18, 68 14" stroke={PAPER_HI} strokeWidth="1.8" />
          <path d="M44 40 Q38 48 46 52" stroke={CRIMSON} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );

    case 'zhangba_shemao':
      return (
        <g>
          {/* Wavy serpent-blade spear */}
          <path d="M14 70 L42 42" stroke={INK_MID} strokeWidth="3.6" strokeLinecap="round" />
          <path
            d="M42 42 Q44 34 50 32 Q56 30 56 22 Q56 16 66 12"
            stroke={INK}
            strokeWidth="4.4"
            strokeLinecap="round"
          />
          <path d="M36 44 Q42 52 36 58" stroke={CRIMSON} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );

    case 'guanshi_fu':
      return (
        <g>
          {/* Heavy stone-splitting battle axe */}
          <path d="M18 68 L60 18" stroke={INK_MID} strokeWidth="4.2" strokeLinecap="round" />
          <path
            d="M44 26 C58 22, 68 34, 66 50 C56 46, 46 40, 40 32 Z"
            fill={INK}
          />
          <path d="M58 28 C64 34, 64 42, 62 47" stroke={PAPER_HI} strokeWidth="2" />
        </g>
      );

    case 'fangtian_huaji':
      return (
        <g>
          {/* Twin-crescent Sky Halberd */}
          <path d="M16 70 L64 14" stroke={INK} strokeWidth="3.6" strokeLinecap="round" />
          <path d="M42 26 C32 22, 26 32, 34 42 C38 36, 42 32, 46 28 Z" fill={INK} />
          <path d="M50 34 C62 34, 66 44, 56 52 C52 46, 50 40, 48 36 Z" fill={INK} />
          <path d="M38 44 Q32 54 40 60" stroke={CRIMSON} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );

    case 'qilin_gong':
      return (
        <g>
          {/* Recurve war bow & arrow */}
          <path d="M22 14 C56 16, 62 56, 26 68" stroke={INK} strokeWidth="4" strokeLinecap="round" />
          <line x1="22" y1="14" x2="26" y2="68" stroke={INK_SOFT} strokeWidth="1.6" />
          <line x1="16" y1="42" x2="66" y2="38" stroke={INK_MID} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M58 33 L68 38 L59 44" stroke={CRIMSON} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );

    case 'guding_dao':
      return (
        <g>
          {/* Ancient heavy ring-pommel saber */}
          <path d="M18 64 C32 46, 48 30, 68 14 C64 34, 50 52, 26 68 Z" fill={INK} />
          <path d="M26 58 L62 22" stroke={PAPER_HI} strokeWidth="2" />
          <circle cx="14" cy="68" r="4.5" stroke={INK} strokeWidth="2.4" />
        </g>
      );

    case 'zhuque_yushan':
      return (
        <g>
          {/* Phoenix feather fan with embers */}
          <path
            d="M24 62 C14 40, 26 14, 58 14 C64 38, 50 56, 24 62 Z"
            fill={PAPER_HI}
            stroke={INK}
            strokeWidth="2.2"
          />
          <path d="M16 70 L30 56 M28 54 L52 22 M30 56 L42 20 M32 56 L56 34" stroke={INK_MID} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M46 18 C54 14, 62 20, 56 28" stroke={FIRE} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );

    case 'hanbing_jian':
      return (
        <g>
          {/* Frost-edged Ice Jian sword */}
          <path d="M18 66 L64 14 L56 32 L24 66 Z" fill={INDIGO} opacity="0.85" stroke={INK} strokeWidth="1.8" />
          <path d="M24 60 L60 19" stroke={PAPER_HI} strokeWidth="2.2" />
          <path d="M14 54 L28 66" stroke={INK} strokeWidth="3.2" strokeLinecap="round" />
          <path d="M26 24 L34 24 M30 20 L30 28 M56 48 L64 48 M60 44 L60 52" stroke={INDIGO} strokeWidth="1.8" strokeLinecap="round" />
        </g>
      );

    // ======================================================================
    // Armors (4)
    // ======================================================================
    case 'bagua_zhen':
      return (
        <g>
          {/* Taiji & Eight Trigrams */}
          <circle cx="40" cy="40" r="18" fill={PAPER_HI} stroke={INK} strokeWidth="2.2" />
          <path d="M40 22 A18 18 0 0 1 40 58 A9 9 0 0 1 40 40 A9 9 0 0 0 40 22 Z" fill={INK} />
          <circle cx="40" cy="31" r="2.6" fill={INK} />
          <circle cx="40" cy="49" r="2.6" fill={PAPER_HI} />
          <polygon
            points="40,10 61,19 70,40 61,61 40,70 19,61 10,40 19,19"
            stroke={INK_MID}
            strokeWidth="2"
            strokeDasharray="6 4"
          />
        </g>
      );

    case 'renwang_dun':
      return (
        <g>
          {/* Heavy studded bronze round shield */}
          <circle cx="40" cy="42" r="25" fill={INK_MID} stroke={INK} strokeWidth="2.8" />
          <circle cx="40" cy="42" r="17" fill={PAPER_HI} opacity="0.25" stroke={INK} strokeWidth="1.8" />
          <circle cx="40" cy="42" r="6" fill={INK} />
          {[0, 60, 120, 180, 240, 300].map((deg) => {
            const rad = (deg * Math.PI) / 180;
            return (
              <circle
                key={deg}
                cx={40 + Math.cos(rad) * 20}
                cy={42 + Math.sin(rad) * 20}
                r="2.2"
                fill={PAPER_HI}
              />
            );
          })}
        </g>
      );

    case 'tengjia':
      return (
        <g>
          {/* Woven rattan lamellar armor breastplate (matching screenshot!) */}
          <path
            d="M24 16 L32 22 L48 22 L56 16 L66 28 L58 38 L56 66 L24 66 L22 38 L14 28 Z"
            fill={INK_MID}
            stroke={INK}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path d="M24 32 L56 32 M24 42 L56 42 M24 52 L56 52 M40 22 L40 66" stroke={INK} strokeWidth="1.6" />
          <path d="M26 26 L54 58 M54 26 L26 58" stroke={PAPER_HI} strokeWidth="1.1" opacity="0.35" />
        </g>
      );

    case 'baiyin_shizi':
      return (
        <g>
          {/* Silver lion helmet */}
          <path
            d="M18 52 C18 26, 28 16, 40 16 C52 16, 62 26, 62 52 L56 64 L24 64 Z"
            fill={PAPER_HI}
            stroke={INK}
            strokeWidth="2.4"
          />
          <path d="M26 16 L40 8 L54 16" stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />
          <circle cx="32" cy="38" r="3" fill={INK} />
          <circle cx="48" cy="38" r="3" fill={INK} />
          <path d="M32 50 Q40 44 48 50 L40 56 Z" fill={INK_MID} />
        </g>
      );

    // ======================================================================
    // +1 Defensive & -1 Offensive Horses (7)
    // ======================================================================
    case 'jueying':
    case 'dilu':
    case 'zhuahuang_feidian':
    case 'hualiu':
      return (
        <g>
          {/* Defensive +1 Warhorse */}
          <path
            d="M18 64 L22 44 C24 34, 34 30, 44 30 L50 18 L60 22 L54 34 C60 40, 62 48, 60 64 L52 64 L52 48 L32 48 L28 64 Z"
            fill={INK}
          />
          <path d="M48 18 C42 14, 34 18, 32 28" stroke={INDIGO} strokeWidth="3" strokeLinecap="round" />
          <circle cx="53" cy="24" r="1.8" fill={PAPER_HI} />
          <text x="12" y="24" fill={INDIGO} fontSize="14" fontWeight="900" fontFamily="monospace">
            +1
          </text>
        </g>
      );

    case 'chitu':
    case 'dawan':
    case 'zixing':
      return (
        <g>
          {/* Charging Offensive -1 Warhorse */}
          <path
            d="M14 58 L24 40 C28 32, 38 30, 48 28 L56 16 L66 22 L58 34 C64 42, 66 50, 68 62 L58 62 L52 46 L34 46 L24 62 Z"
            fill={name === 'chitu' ? CRIMSON : INK}
          />
          <path d="M10 34 L22 34 M8 42 L18 42" stroke={CRIMSON} strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="58" cy="23" r="1.8" fill={PAPER_HI} />
          <text x="12" y="24" fill={CRIMSON} fontSize="14" fontWeight="900" fontFamily="monospace">
            -1
          </text>
        </g>
      );
  }
}
