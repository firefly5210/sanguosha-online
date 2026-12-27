import React from 'react';
import { getGeneralMeta, type ClientGameState, type VictoryResult } from '@sgs/shared';
import { Clock, Home, RotateCcw, Settings2, Swords, Trophy } from 'lucide-react';
import { sfxSynth } from '../../assets/sfxSynth';

interface GameOverModalProps {
  result: VictoryResult;
  finalState: ClientGameState;
  selfPlayerId: string | null;
  isHost: boolean;
  onPlayAgain: () => void;
  onReturnToRoom: () => void;
  onReturnLobby: () => void;
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export const GameOverModal: React.FC<GameOverModalProps> = ({
  result,
  finalState,
  selfPlayerId,
  isHost,
  onPlayAgain,
  onReturnToRoom,
  onReturnLobby,
}) => {
  const effectiveSelfId = selfPlayerId ?? finalState.self.playerId;
  const didWin = Boolean(
    effectiveSelfId && result.winnerPlayerIds.includes(effectiveSelfId)
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div
        className={`sgs-panel relative flex w-full max-w-lg flex-col items-center overflow-hidden rounded-2xl border-2 p-6 text-center ${
          didWin
            ? 'border-sgs-gold-bright shadow-gold-strong'
            : 'border-sgs-crimson/80 shadow-crimson-glow'
        }`}
      >
        {/* Top Banner Icon */}
        <div
          className={`mb-3 flex h-16 w-16 items-center justify-center rounded-full border-2 ${
            didWin
              ? 'border-sgs-gold-bright bg-gradient-to-b from-[#4f3a18] to-[#23190c] text-sgs-gold-bright shadow-gold-glow'
              : 'border-sgs-crimson bg-gradient-to-b from-[#4a1615] to-[#1e0b0a] text-[#ff837c]'
          }`}
        >
          {didWin ? <Trophy className="h-8 w-8" /> : <Swords className="h-8 w-8" />}
        </div>

        <h2
          className={`font-serif text-3xl font-extrabold tracking-[0.22em] ${
            didWin ? 'text-sgs-gold-bright' : 'text-[#f27871]'
          }`}
        >
          {didWin ? '大获全胜' : '败北退场'}
        </h2>
        <p className="mt-1.5 font-serif text-sm text-sgs-parchment/90">
          {result.winnerLabelZh}
        </p>
        <p className="mt-1 text-xs text-sgs-parchment/65">{result.reasonZh}</p>

        {/* Match Stats */}
        <div className="mt-4 flex items-center justify-center gap-4 rounded-xl border border-sgs-gold/25 bg-[#14100c]/90 px-5 py-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            <Swords className="h-3.5 w-3.5 text-sgs-gold" />
            <span className="text-sgs-parchment/70">回合轮数</span>
            <strong className="font-mono text-sm text-sgs-gold-bright">
              {result.rounds}
            </strong>
          </div>
          <span className="h-4 w-px bg-sgs-gold/25" />
          <div className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-sgs-gold" />
            <span className="text-sgs-parchment/70">对局时长</span>
            <strong className="font-mono text-sm text-sgs-gold-bright">
              {formatDuration(result.durationMs)}
            </strong>
          </div>
        </div>

        {/* Final Roster Summary */}
        <div className="mt-4 w-full space-y-1.5">
          {finalState.players.map((p) => {
            const won = result.winnerPlayerIds.includes(p.playerId);
            const gName = p.generalId ? getGeneralMeta(p.generalId).nameZh : '未选将';
            return (
              <div
                key={p.playerId}
                className={`flex items-center justify-between rounded-lg border px-3 py-1.5 text-xs ${
                  won
                    ? 'border-sgs-gold/50 bg-[#251d13]'
                    : 'border-sgs-border/40 bg-[#17120e]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded px-1.5 py-0.5 font-serif text-[10px] font-bold ${
                      won
                        ? 'bg-sgs-gold/25 text-sgs-gold-bright'
                        : 'bg-sgs-crimson/25 text-[#f08b85]'
                    }`}
                  >
                    {won ? '胜' : '败'}
                  </span>
                  <span className="font-serif font-bold text-sgs-parchment">{gName}</span>
                  <span className="text-sgs-parchment/60">({p.nickname})</span>
                </div>
                <span className="font-mono text-sgs-parchment/75">
                  HP {Math.max(0, p.hp)}/{p.maxHp}
                </span>
              </div>
            );
          })}
        </div>

        {/* Action Buttons */}
        <div className="mt-5 flex w-full flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              sfxSynth.play('ui_click');
              onPlayAgain();
            }}
            className="inline-flex flex-1 min-w-[120px] items-center justify-center gap-1.5 rounded-lg border border-sgs-gold-bright bg-gradient-to-b from-[#d8af57] to-[#9b7329] px-4 py-2.5 font-serif text-sm font-bold text-[#1a120a] shadow-gold-glow transition hover:brightness-110 active:scale-95"
          >
            <RotateCcw className="h-4 w-4" />
            <span>再来一局</span>
          </button>

          {isHost && (
            <button
              type="button"
              onClick={() => {
                sfxSynth.play('ui_click');
                onReturnToRoom();
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sgs-gold/70 bg-[#2a2016] px-3.5 py-2.5 font-serif text-sm font-semibold text-sgs-gold-bright transition hover:border-sgs-gold-bright hover:bg-[#382b1d] active:scale-95"
            >
              <Settings2 className="h-4 w-4" />
              <span>返回备战室</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              sfxSynth.play('ui_click');
              onReturnLobby();
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sgs-border bg-[#241b15] px-3.5 py-2.5 font-serif text-sm font-semibold text-sgs-parchment transition hover:border-sgs-gold hover:text-sgs-gold-bright active:scale-95"
          >
            <Home className="h-4 w-4" />
            <span>离开房间</span>
          </button>
        </div>
      </div>
    </div>
  );
};
