import React, { useEffect } from 'react';
import { getGeneralMeta, type PublicPlayerView } from '@sgs/shared';
import { useGameStore } from '../../store/useGameStore';
import { CardView } from '../common/CardView';
import { getPlayerAnchorCoord } from '../layout/SeatRing';

interface FxOverlayProps {
  players: PublicPlayerView[];
  selfPlayerId: string;
  compact?: boolean;
  large?: boolean;
}

const LINE_COLORS = {
  red: '#e5483d',
  gold: '#e6c87a',
  blue: '#5899e2',
  purple: '#b374f0',
};

const JUDGE_REASON_ZH: Record<string, string> = {
  lebu_sishu: '乐不思蜀',
  bingliang_cunduan: '兵粮寸断',
  shandian: '闪电',
  bagua_zhen: '八卦阵',
  tieqi: '铁骑',
};

const DRAW_PILE_COORD = { x: 86, y: 5 };
const DRAW_PILE_BOTTOM_COORD = { x: 86, y: 9 };
const DISCARD_PILE_COORD = { x: 91, y: 6 };
const CENTER_ARENA_COORD = { x: 50, y: 52 };

type FlightStyle = React.CSSProperties & {
  '--fx-dx': string;
  '--fx-dy': string;
  '--fx-rot': string;
  '--fx-scale-end': string;
  '--fx-dur': string;
};

function makeFlightStyle(
  from: { x: number; y: number },
  to: { x: number; y: number },
  opts?: { rotDeg?: number; scaleEnd?: number; durMs?: number; delayMs?: number }
): FlightStyle {
  return {
    left: `${from.x}%`,
    top: `${from.y}%`,
    animationDelay: opts?.delayMs ? `${opts.delayMs}ms` : undefined,
    '--fx-dx': `${to.x - from.x}vw`,
    '--fx-dy': `${to.y - from.y}vh`,
    '--fx-rot': `${opts?.rotDeg ?? 0}deg`,
    '--fx-scale-end': `${opts?.scaleEnd ?? 0.94}`,
    '--fx-dur': `${opts?.durMs ?? 680}ms`,
  };
}

export const FxOverlay: React.FC<FxOverlayProps> = ({
  players,
  selfPlayerId,
  compact = false,
  large = false,
}) => {
  const fxQueue = useGameStore((s) => s.fxQueue);
  const chatBubbles = useGameStore((s) => s.chatBubbles);
  const pruneExpiredFx = useGameStore((s) => s.pruneExpiredFx);
  const pruneExpiredChats = useGameStore((s) => s.pruneExpiredChats);

  useEffect(() => {
    if (fxQueue.length === 0 && chatBubbles.length === 0) return;
    const id = window.setInterval(() => {
      pruneExpiredFx();
      pruneExpiredChats();
    }, 250);
    return () => window.clearInterval(id);
  }, [fxQueue.length, chatBubbles.length, pruneExpiredFx, pruneExpiredChats]);

  if (fxQueue.length === 0 && chatBubbles.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
      {/* SVG Layer for directional attack lines & card targeting arcs */}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          <marker
            id="sgs-arrow-red"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#f25749" />
          </marker>
          <marker
            id="sgs-arrow-gold"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#e6c87a" />
          </marker>
          <marker
            id="sgs-arrow-blue"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#63a4eb" />
          </marker>
          <marker
            id="sgs-arrow-purple"
            viewBox="0 0 10 10"
            refX="7"
            refY="5"
            markerWidth="4.5"
            markerHeight="4.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#b374f0" />
          </marker>
        </defs>

        {fxQueue.map(({ event }) => {
          if (event.type === 'line_target') {
            const from = getPlayerAnchorCoord(players, selfPlayerId, event.fromPlayerId);
            const colorKey = event.color ?? 'gold';
            const stroke = LINE_COLORS[colorKey];
            return event.toPlayerIds.map((toId) => {
              const to = getPlayerAnchorCoord(players, selfPlayerId, toId);
              if (toId === event.fromPlayerId) return null;
              const mx = (from.x + to.x) / 2 + (from.y - to.y) * 0.08;
              const my = (from.y + to.y) / 2;
              return (
                <path
                  key={`${event.id}_${toId}`}
                  d={`M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`}
                  fill="none"
                  stroke={stroke}
                  strokeWidth="0.65"
                  strokeLinecap="round"
                  markerEnd={`url(#sgs-arrow-${colorKey})`}
                  className="animate-fx-line"
                  style={{ filter: `drop-shadow(0 0 3px ${stroke})` }}
                />
              );
            });
          }

          if (event.type === 'card_use' && event.targetIds.length > 0) {
            // Skip duplicate arrow if a matching line_target event already exists for this card use
            const hasDedicatedLine = fxQueue.some(
              ({ event: other }) =>
                other.type === 'line_target' &&
                other.fromPlayerId === event.playerId &&
                Math.abs(other.timestamp - event.timestamp) <= 120
            );
            if (hasDedicatedLine) return null;

            const from = getPlayerAnchorCoord(players, selfPlayerId, event.playerId);
            const cardName = event.virtualName ?? event.card.name;
            const elem = event.virtualElement ?? event.card.element;
            const colorKey =
              cardName === 'sha'
                ? elem === 'thunder'
                  ? 'purple'
                  : 'red'
                : 'gold';
            const stroke = LINE_COLORS[colorKey];
            return event.targetIds.map((toId) => {
              if (toId === event.playerId) return null;
              const to = getPlayerAnchorCoord(players, selfPlayerId, toId);
              const mx = (from.x + to.x) / 2 - (from.y - to.y) * 0.06;
              const my = (from.y + to.y) / 2;
              return (
                <path
                  key={`${event.id}_cu_${toId}`}
                  d={`M ${from.x} ${from.y} Q ${mx} ${my} ${to.x} ${to.y}`}
                  fill="none"
                  stroke={stroke}
                  strokeWidth="0.55"
                  strokeLinecap="round"
                  markerEnd={`url(#sgs-arrow-${colorKey})`}
                  className="animate-fx-line"
                  style={{ filter: `drop-shadow(0 0 3px ${stroke})` }}
                />
              );
            });
          }

          return null;
        })}
      </svg>

      {/* HTML Flying Cards, 3D Judge Flip & Floating Effects Layer */}
      {fxQueue.map(({ event }) => {
        if (event.type === 'draw_cards') {
          const from = event.fromBottom ? DRAW_PILE_BOTTOM_COORD : DRAW_PILE_COORD;
          const to = getPlayerAnchorCoord(players, selfPlayerId, event.playerId);
          const count = Math.min(Math.max(1, event.count), 4);
          return (
            <React.Fragment key={event.id}>
              {Array.from({ length: count }, (_, idx) => {
                const spread = (idx - (count - 1) / 2) * 1.4;
                const dest = { x: to.x + spread, y: to.y };
                const rot = (idx - (count - 1) / 2) * 7;
                return (
                  <div
                    key={`${event.id}_draw_${idx}`}
                    style={makeFlightStyle(from, dest, {
                      rotDeg: rot,
                      scaleEnd: compact ? 0.65 : 0.78,
                      durMs: 650,
                      delayMs: idx * 95,
                    })}
                    className="animate-fx-card-fly absolute z-10"
                  >
                    <CardView faceDown size="xs" />
                  </div>
                );
              })}
            </React.Fragment>
          );
        }

        if (event.type === 'card_use') {
          const from = getPlayerAnchorCoord(players, selfPlayerId, event.playerId);
          const isSelf = event.playerId === selfPlayerId;
          const jitter = ((event.timestamp % 7) - 3) * 1.2;
          const dest = {
            x: CENTER_ARENA_COORD.x + jitter,
            y: compact ? 48 : CENTER_ARENA_COORD.y,
          };
          return (
            <div
              key={`${event.id}_fly`}
              style={makeFlightStyle(from, dest, {
                rotDeg: isSelf ? jitter * 1.4 : -jitter * 1.4,
                scaleEnd: compact ? 0.85 : 1.04,
                durMs: 680,
              })}
              className="animate-fx-card-fly absolute z-20"
            >
              <CardView
                card={event.card}
                virtualName={event.virtualName}
                virtualElement={event.virtualElement}
                size="xs"
              />
            </div>
          );
        }

        if (event.type === 'discard_cards') {
          const from = getPlayerAnchorCoord(players, selfPlayerId, event.playerId);
          const cards = event.cards.slice(0, 4);
          if (cards.length === 0) return null;
          return (
            <React.Fragment key={event.id}>
              {cards.map((card, idx) => (
                <div
                  key={`${event.id}_disc_${card.id}_${idx}`}
                  style={makeFlightStyle(from, DISCARD_PILE_COORD, {
                    rotDeg: -10 + idx * 7,
                    scaleEnd: compact ? 0.56 : 0.68,
                    durMs: 620,
                    delayMs: idx * 75,
                  })}
                  className="animate-fx-card-fly absolute z-10"
                >
                  <CardView card={card} size="xs" />
                </div>
              ))}
            </React.Fragment>
          );
        }

        if (event.type === 'damage') {
          const pos = getPlayerAnchorCoord(players, selfPlayerId, event.toPlayerId);
          const elemStyle =
            event.element === 'fire'
              ? {
                  text: 'text-[#ff7b3b]',
                  badge: '火',
                  ring: 'border-[#ff6a2b]',
                }
              : event.element === 'thunder'
                ? {
                    text: 'text-[#c084fc]',
                    badge: '雷',
                    ring: 'border-[#a855f7]',
                  }
                : {
                    text: 'text-[#ff4d45]',
                    badge: '',
                    ring: 'border-[#e03830]',
                  };
          return (
            <React.Fragment key={event.id}>
              <div
                style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                className={`animate-fx-ring absolute h-20 w-20 rounded-full border-4 ${elemStyle.ring}`}
              />
              <div
                style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                className="animate-fx-float absolute z-30 flex items-center gap-1 whitespace-nowrap font-serif font-extrabold drop-shadow-[0_3px_8px_rgba(0,0,0,0.95)]"
              >
                {elemStyle.badge && (
                  <span className="rounded bg-black/75 px-1.5 py-0.5 text-sm text-sgs-gold-bright">
                    {elemStyle.badge}
                  </span>
                )}
                <span className={`text-3xl sm:text-4xl ${elemStyle.text}`}>
                  -{event.amount}
                </span>
                {event.chained && (
                  <span className="rounded bg-[#2b1e40]/90 px-1.5 py-0.5 text-xs text-sgs-gold-bright">
                    连环
                  </span>
                )}
              </div>
            </React.Fragment>
          );
        }

        if (event.type === 'heal') {
          const pos = getPlayerAnchorCoord(players, selfPlayerId, event.playerId);
          return (
            <div
              key={event.id}
              style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
              className="animate-fx-float absolute z-30 whitespace-nowrap font-serif text-3xl font-extrabold text-[#4de08f] drop-shadow-[0_3px_8px_rgba(0,0,0,0.95)]"
            >
              +{event.amount}
            </div>
          );
        }

        if (event.type === 'chain_toggle') {
          const pos = getPlayerAnchorCoord(players, selfPlayerId, event.playerId);
          return (
            <div
              key={event.id}
              style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
              className="animate-fx-float absolute z-30 whitespace-nowrap rounded-full border border-sgs-gold/80 bg-[#1a1410]/95 px-3 py-1 font-serif text-sm font-bold text-sgs-gold-bright shadow-gold-glow"
            >
              {event.chained ? '⛓ 横置连环' : '⛓ 解除连环'}
            </div>
          );
        }

        if (event.type === 'skill_trigger') {
          const meta = getGeneralMeta(event.generalId);
          return (
            <div
              key={event.id}
              style={{ left: '50%', top: compact ? '38%' : '41%' }}
              className="animate-fx-banner absolute z-30 flex items-center gap-3 rounded-lg border-y-2 border-sgs-gold/85 bg-gradient-to-r from-transparent via-[#1c130d]/95 to-transparent px-10 py-2.5 shadow-gold-strong"
            >
              <span className="rounded-sm border border-sgs-gold/50 bg-[#b52b27]/90 px-2 py-0.5 font-serif text-xs font-bold text-[#fff4db]">
                {meta.nameZh}
              </span>
              <span className="font-serif text-2xl font-extrabold tracking-[0.22em] text-sgs-gold-bright drop-shadow-[0_2px_10px_rgba(230,200,122,0.55)]">
                {event.skillNameZh}
              </span>
            </div>
          );
        }

        if (event.type === 'judge_result') {
          const reasonLabel = JUDGE_REASON_ZH[event.reason] ?? event.reason;
          const cardSize = compact ? 'xs' : 'sm';
          const boxClass = compact
            ? 'h-[78px] w-[56px]'
            : 'h-[102px] w-[72px]';
          return (
            <div
              key={event.id}
              style={{ left: '50%', top: compact ? '46%' : '45%' }}
              className="animate-fx-judge-panel absolute z-40 flex flex-col items-center gap-1.5 rounded-xl border border-[#d6b260]/80 bg-[#140e09]/90 px-4 py-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.88)] backdrop-blur-[2px]"
            >
              <div className="flex items-center gap-1.5 font-serif text-[11px] font-bold tracking-widest text-[#ffe599]">
                <span>判定牌</span>
                {event.modifiedByPlayerId && (
                  <span className="rounded border border-[#c084fc]/70 bg-[#3a2059]/95 px-1 py-0 text-[9px] text-[#f0dbff]">
                    改判
                  </span>
                )}
              </div>
              <div className={`relative ${boxClass}`}>
                {/* Back face shrinks to 0px wide at 18% and disappears completely */}
                <div className="animate-fx-judge-back absolute inset-0">
                  <CardView faceDown size={cardSize} />
                </div>
                {/* Front face unfolds forward from 18% -> 30% (never mirrored!) */}
                <div className="animate-fx-judge-front absolute inset-0">
                  <CardView
                    card={event.card}
                    size={cardSize}
                    className="ring-2 ring-[#ffe28a]/90 shadow-gold-strong"
                  />
                </div>
              </div>
              <div
                className={`animate-fx-judge-stamp flex items-center gap-1.5 whitespace-nowrap rounded-md border px-3 py-0.5 font-serif text-xs font-bold shadow-card ${
                  event.success
                    ? 'border-[#5ee69c]/80 bg-[#18472f]/95 text-[#e7fff1]'
                    : 'border-[#f0756e]/80 bg-[#661916]/95 text-[#ffeceb]'
                }`}
              >
                <span>
                  {reasonLabel} · {event.success ? '生效' : '未生效'}
                </span>
              </div>
            </div>
          );
        }

        if (event.type === 'banner') {
          const toneStyle =
            event.tone === 'warning'
              ? 'border-[#e29b2e] text-[#ffe1a8]'
              : event.tone === 'victory'
                ? 'border-sgs-gold-bright text-sgs-gold-bright'
                : 'border-sgs-gold/60 text-sgs-parchment';
          return (
            <div
              key={event.id}
              style={{ left: '50%', top: '33%' }}
              className={`animate-fx-banner absolute z-30 rounded-md border bg-[#16110d]/90 px-6 py-1.5 font-serif text-base font-bold tracking-wider shadow-card ${toneStyle}`}
            >
              {event.textZh}
            </div>
          );
        }

        if (event.type === 'death') {
          const meta = getGeneralMeta(event.generalId);
          return (
            <div
              key={event.id}
              style={{ left: '50%', top: '42%' }}
              className="animate-fx-banner absolute z-30 rounded-lg border-2 border-sgs-crimson bg-[#1e0c0b]/95 px-8 py-3 font-serif text-xl font-extrabold tracking-[0.2em] text-[#ff948e] shadow-crimson-glow"
            >
              {meta.nameZh} 阵亡
            </div>
          );
        }

        return null;
      })}

      {/* Quick Chat / Taunt Speech Bubbles anchored cleanly beside speakers */}
      {chatBubbles.map((bubble) => {
        const isSelf = bubble.playerId === selfPlayerId;
        if (isSelf) {
          return (
            <div
              key={bubble.id}
              style={{
                right: compact ? '10px' : '16px',
                bottom: compact ? '118px' : large ? '242px' : '212px',
              }}
              className="animate-fx-chat-bubble absolute z-50 max-w-[230px] sm:max-w-[270px]"
            >
              <div className="relative rounded-xl border-2 border-[#e6c87a]/90 bg-[#fff6df]/95 px-3 py-1.5 text-xs sm:text-[13px] font-bold leading-snug text-[#2c1e12] shadow-[0_6px_18px_rgba(0,0,0,0.6)]">
                {bubble.text}
                <span className="absolute -bottom-[7px] right-8 h-3 w-3 rotate-45 border-b-2 border-r-2 border-[#e6c87a]/90 bg-[#fff6df]/95" />
              </div>
            </div>
          );
        }

        const coord = getPlayerAnchorCoord(players, selfPlayerId, bubble.playerId);
        const onRightHalf = coord.x > 66;
        const onLeftHalf = coord.x < 34;

        let posStyle: React.CSSProperties;
        let tailClass: string;
        if (coord.y <= 20) {
          // Top row opponent (e.g. 1v1 opponent at center top): place bubble right beside portrait
          posStyle = {
            left: `min(calc(100% - 220px), ${coord.x + (compact ? 11 : 9)}%)`,
            top: compact ? '26px' : large ? '62px' : '48px',
          };
          tailClass =
            'top-3 -left-[7px] border-b-2 border-l-2';
        } else if (onRightHalf) {
          posStyle = {
            right: `${Math.max(12, 100 - coord.x + 8)}%`,
            top: `${coord.y}%`,
            transform: 'translateY(-50%)',
          };
          tailClass =
            'top-1/2 -right-[7px] -translate-y-1/2 border-t-2 border-r-2';
        } else if (onLeftHalf) {
          posStyle = {
            left: `${Math.max(12, coord.x + 8)}%`,
            top: `${coord.y}%`,
            transform: 'translateY(-50%)',
          };
          tailClass =
            'top-1/2 -left-[7px] -translate-y-1/2 border-b-2 border-l-2';
        } else {
          posStyle = {
            left: `${coord.x}%`,
            top: `${Math.min(58, coord.y + 12)}%`,
            transform: 'translateX(-50%)',
          };
          tailClass =
            '-top-[7px] left-1/2 -translate-x-1/2 border-t-2 border-l-2';
        }

        return (
          <div
            key={bubble.id}
            style={posStyle}
            className="animate-fx-chat-bubble absolute z-50 max-w-[210px] sm:max-w-[250px]"
          >
            <div className="relative rounded-xl border-2 border-[#d4aa54]/90 bg-[#f6ebd0]/95 px-3 py-1.5 text-xs sm:text-[13px] font-bold leading-snug text-[#261a10] shadow-[0_6px_18px_rgba(0,0,0,0.62)]">
              <div className="mb-0.5 text-[10px] font-semibold text-[#8c5e24]">
                {bubble.nickname}
              </div>
              {bubble.text}
              <span
                className={`absolute h-3 w-3 rotate-45 border-[#d4aa54]/90 bg-[#f6ebd0]/95 ${tailClass}`}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
