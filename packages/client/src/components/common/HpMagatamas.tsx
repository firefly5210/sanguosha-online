import React from 'react';

interface HpMagatamasProps {
  hp: number;
  maxHp: number;
  size?: 'sm' | 'md';
  vertical?: boolean;
}

function getHpColor(hp: number, maxHp: number): { fill: string; stroke: string; glow: string } {
  const ratio = maxHp > 0 ? hp / maxHp : 0;
  if (hp <= 1 || ratio <= 0.28) {
    return {
      fill: '#d63b33',
      stroke: '#ff968f',
      glow: 'drop-shadow(0 0 4px rgba(214,59,51,0.75))',
    };
  }
  if (ratio <= 0.55) {
    return {
      fill: '#e29b2e',
      stroke: '#ffd584',
      glow: 'drop-shadow(0 0 4px rgba(226,155,46,0.6))',
    };
  }
  return {
    fill: '#3bb273',
    stroke: '#8ef0ba',
    glow: 'drop-shadow(0 0 4px rgba(59,178,115,0.65))',
  };
}

const MagatamaIcon: React.FC<{
  filled: boolean;
  color: { fill: string; stroke: string; glow: string };
  px: number;
}> = ({ filled, color, px }) => (
  <svg
    width={px}
    height={px}
    viewBox="0 0 24 24"
    style={{ filter: filled ? color.glow : undefined }}
    className="shrink-0 transition-transform duration-300"
  >
    {/* Classic curved jade magatama / 勾玉 silhouette */}
    <path
      d="M14.2 3.2C8.9 3.2 4.8 7.3 4.8 12.6c0 4.8 3.6 8.3 8.1 8.3 2.8 0 4.8-1.4 4.8-3.4 0-1.6-1.2-2.7-2.7-2.7-1.2 0-1.9.7-2.8.7-1.4 0-2.5-1.2-2.5-2.9 0-2.4 1.9-4.2 4.5-4.2 2.4 0 4.3-1.1 4.3-2.9 0-1.5-1.7-2.3-4.3-2.3z"
      fill={filled ? color.fill : 'rgba(28, 22, 18, 0.85)'}
      stroke={filled ? color.stroke : 'rgba(138, 114, 72, 0.45)'}
      strokeWidth="1.6"
    />
    {filled && <circle cx="13.5" cy="7.2" r="1.4" fill="rgba(255,255,255,0.6)" />}
  </svg>
);

export const HpMagatamas: React.FC<HpMagatamasProps> = ({
  hp,
  maxHp,
  size = 'sm',
  vertical = false,
}) => {
  const safeMax = Math.max(0, maxHp);
  const safeHp = Math.max(0, hp);
  const color = getHpColor(safeHp, safeMax);
  const px = size === 'md' ? 16 : 13;

  // Compact numeric form when maxHp > 5 (e.g., 神甘宁 3/6)
  if (safeMax > 5) {
    return (
      <div className="inline-flex items-center gap-1 rounded bg-[#110f0d]/80 px-1.5 py-0.5 border border-sgs-gold/30">
        <MagatamaIcon filled={safeHp > 0} color={color} px={px} />
        <span
          className="font-mono text-xs font-bold leading-none"
          style={{ color: color.fill }}
        >
          {safeHp}/{safeMax}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center gap-0.5 ${vertical ? 'flex-col' : 'flex-row'}`}
      title={`体力 ${safeHp}/${safeMax}`}
    >
      {Array.from({ length: safeMax }).map((_, i) => (
        <MagatamaIcon key={i} filled={i < safeHp} color={color} px={px} />
      ))}
    </div>
  );
};
