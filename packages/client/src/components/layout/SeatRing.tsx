import React from 'react';
import type { PublicPlayerView } from '@sgs/shared';

export interface SeatCoord {
  /** Horizontal percentage [0..100] */
  x: number;
  /** Vertical percentage [0..100] */
  y: number;
}

/**
 * Pre-built 2..8 player coordinate table for Shousha vertical opponent seats.
 * Self anchors at bottom-right { x: 89, y: 82 } matching native Shousha UI.
 */
export const SEAT_LAYOUTS: Record<number, SeatCoord[]> = {
  2: [{ x: 50, y: 14 }],
  3: [
    { x: 64, y: 14 },
    { x: 14, y: 38 },
  ],
  4: [
    { x: 88, y: 38 },
    { x: 50, y: 12 },
    { x: 12, y: 38 },
  ],
  5: [
    { x: 88, y: 40 },
    { x: 68, y: 12 },
    { x: 32, y: 12 },
    { x: 12, y: 40 },
  ],
  6: [
    { x: 89, y: 42 },
    { x: 74, y: 12 },
    { x: 50, y: 10 },
    { x: 26, y: 12 },
    { x: 11, y: 42 },
  ],
  7: [
    { x: 90, y: 44 },
    { x: 78, y: 14 },
    { x: 58, y: 10 },
    { x: 42, y: 10 },
    { x: 22, y: 14 },
    { x: 10, y: 44 },
  ],
  8: [
    { x: 90, y: 44 },
    { x: 82, y: 16 },
    { x: 65, y: 10 },
    { x: 50, y: 9 },
    { x: 35, y: 10 },
    { x: 18, y: 16 },
    { x: 10, y: 44 },
  ],
};

/** Self general vertical card sits in bottom-right in native Shousha layout. */
export const SELF_ANCHOR_COORD: SeatCoord = { x: 89, y: 82 };

export function getOrderedOpponents(
  players: PublicPlayerView[],
  selfPlayerId: string
): PublicPlayerView[] {
  const sorted = [...players].sort((a, b) => a.seatIndex - b.seatIndex);
  const selfIdx = sorted.findIndex((p) => p.playerId === selfPlayerId);
  if (selfIdx === -1) return sorted;
  const result: PublicPlayerView[] = [];
  for (let offset = 1; offset < sorted.length; offset++) {
    result.push(sorted[(selfIdx + offset) % sorted.length]);
  }
  return result;
}

export function getPlayerAnchorCoord(
  players: PublicPlayerView[],
  selfPlayerId: string,
  targetPlayerId: string
): SeatCoord {
  if (targetPlayerId === selfPlayerId) {
    return SELF_ANCHOR_COORD;
  }
  const opponents = getOrderedOpponents(players, selfPlayerId);
  const oppIdx = opponents.findIndex((p) => p.playerId === targetPlayerId);
  const total = Math.max(2, Math.min(8, players.length));
  const layout = SEAT_LAYOUTS[total] ?? SEAT_LAYOUTS[2];
  if (oppIdx === -1 || !layout[oppIdx]) {
    return { x: 50, y: 16 };
  }
  return layout[oppIdx];
}

interface SeatRingProps {
  players: PublicPlayerView[];
  selfPlayerId: string;
  compact?: boolean;
  renderOpponent: (
    player: PublicPlayerView,
    index: number,
    totalPlayers: number
  ) => React.ReactNode;
}

export const SeatRing: React.FC<SeatRingProps> = ({
  players,
  selfPlayerId,
  compact = false,
  renderOpponent,
}) => {
  const opponents = getOrderedOpponents(players, selfPlayerId);
  const total = Math.max(2, Math.min(8, players.length));
  const layout = SEAT_LAYOUTS[total] ?? SEAT_LAYOUTS[2];

  return (
    <div className="pointer-events-none absolute inset-0 z-10">
      {opponents.map((player, idx) => {
        const coord = layout[idx] ?? { x: 50, y: 14 };
        const isTopRow = coord.y <= 20;
        const topCss = isTopRow
          ? compact
            ? '4px'
            : '10px'
          : `${coord.y}%`;
        return (
          <div
            key={player.playerId}
            style={{
              left: `${coord.x}%`,
              top: topCss,
            }}
            className={`pointer-events-auto absolute -translate-x-1/2 ${
              isTopRow ? '' : '-translate-y-1/2'
            }`}
          >
            {renderOpponent(player, idx, players.length)}
          </div>
        );
      })}
    </div>
  );
};
